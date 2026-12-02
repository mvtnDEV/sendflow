export const dynamic = 'force-dynamic'
export const fetchCache = 'force-no-store'
export const maxDuration = 300

import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/db/prisma'
import { SENBY_STORE_ID } from '@/lib/config/operadores'
import { notifyWebhooksBatch } from '@/lib/services/webhook.service'
import { ESTADOS_AVISABLES, pendientesDeAviso, type FranjaIgnorada } from '@/lib/services/webhook-reconcile.service'
import { getSessionUser } from '@/lib/utils/auth'

const DIA          = 24 * 60 * 60 * 1000
const DIAS_DEFECTO = 3
// Margen para no chocar con un aviso que todavía está en curso
const GRACIA_MS    = 5 * 60 * 1000
// Se envía por tandas y no se empieza otra pasado este tiempo: así cabe en maxDuration
// aun si Senby no responde (una tanda tarda como máximo unos 110 s)
const TANDA          = 30
const PRESUPUESTO_MS = 150 * 1000

/**
 * GET /api/cron/reenviar-webhooks — cada 5 minutos (ver vercel.json).
 *
 * Envía a Senby el estado actual de los pedidos que nunca lo confirmaron, incluido
 * el "en camino" que salió demasiado pronto tras crear el pedido.
 *   ?dias=3     antigüedad máxima del último cambio (1 a 60)
 *   ?dryRun=1   solo lista los pendientes, sin enviar
 *   ?ignorarDesde=2026-12-01T01:55:30Z&ignorarHasta=2026-12-01T01:55:40Z
 *               vuelve a enviar los avisos que Senby recibió en esa franja (hora UTC)
 *               y no aplicó. Va con ?dias=N que cubra los pedidos.
 *   ?estado=DELIVERED   solo reenvía los pedidos que hoy están en ese estado
 *   ?pedidos=137223,143644   solo reenvía esos números de pedido (con o sin #)
 * Desde el navegador (SUPER_ADMIN) solo lista; para enviar hay que agregar ?enviar=1.
 */
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET
  const esCron = !!secret && req.headers.get('authorization') === `Bearer ${secret}`

  if (!esCron) {
    const user = await getSessionUser()
    if (!user || user.role !== 'SUPER_ADMIN') {
      return NextResponse.json({ ok: false, error: 'No autorizado' }, { status: 401 })
    }
  }

  const params = req.nextUrl.searchParams
  const dias   = Math.min(Math.max(Number(params.get('dias')) || DIAS_DEFECTO, 1), 60)
  const dryRun = esCron ? params.get('dryRun') === '1' : params.get('enviar') !== '1'
  const ahora  = Date.now()

  const desde = new Date(params.get('ignorarDesde') ?? '')
  const hasta = new Date(params.get('ignorarHasta') ?? '')
  const franja: FranjaIgnorada | undefined =
    !isNaN(desde.getTime()) && !isNaN(hasta.getTime()) && desde <= hasta ? { desde, hasta } : undefined
  if ((params.get('ignorarDesde') || params.get('ignorarHasta')) && !franja) {
    return NextResponse.json({ ok: false, error: 'Franja inválida: use ignorarDesde y ignorarHasta en formato ISO (UTC)' }, { status: 400 })
  }

  const orders = await prisma.order.findMany({
    where: {
      storeId:   SENBY_STORE_ID,
      status:    { in: [...ESTADOS_AVISABLES] },
      updatedAt: { gte: new Date(ahora - dias * DIA), lte: new Date(ahora - GRACIA_MS) },
    },
    select: {
      id: true, storeId: true, status: true, orderNumber: true, createdAt: true,
      events: { orderBy: { createdAt: 'desc' }, take: 1, select: { createdBy: true } },
    },
    orderBy: { updatedAt: 'asc' },
  })

  const avisos = await prisma.webhookEvent.findMany({
    where:  { orderId: { in: orders.map(o => o.id) }, success: true },
    select: { orderId: true, success: true, createdAt: true, payload: true },
  })

  const estado = params.get('estado')
  if (estado && !(ESTADOS_AVISABLES as readonly string[]).includes(estado)) {
    return NextResponse.json({ ok: false, error: `estado debe ser uno de: ${ESTADOS_AVISABLES.join(', ')}` }, { status: 400 })
  }

  const soloPedidos = new Set(
    (params.get('pedidos') ?? '').split(',').map(n => n.trim().replace(/^#/, '')).filter(Boolean),
  )
  const numerosPorId = new Map(orders.map(o => [o.id, o.orderNumber]))

  const pendientes = pendientesDeAviso(
    orders.map(o => ({ ...o, ultimoCambioPor: o.events[0]?.createdBy ?? null })),
    avisos,
    franja,
  )
    .filter(p => !estado || p.status === estado)
    .filter(p => soloPedidos.size === 0 || soloPedidos.has((numerosPorId.get(p.orderId) ?? '').replace(/^#/, '')))
  const porEstado: Record<string, number> = {}
  for (const p of pendientes) porEstado[p.status] = (porEstado[p.status] ?? 0) + 1

  if (dryRun) {
    const numeros = numerosPorId
    return NextResponse.json({
      ok: true, dryRun, dias, revisados: orders.length, pendientes: pendientes.length, porEstado,
      pedidos: pendientes.slice(0, 500).map(p => `${numeros.get(p.orderId)} ${p.status}`),
    })
  }

  let enviados = 0
  while (enviados < pendientes.length && Date.now() - ahora < PRESUPUESTO_MS) {
    const tanda = pendientes.slice(enviados, enviados + TANDA)
    for (const estado of Array.from(new Set(tanda.map(p => p.status)))) {
      await notifyWebhooksBatch(tanda.filter(p => p.status === estado), estado)
    }
    enviados += tanda.length
  }

  const resumen = { dias, revisados: orders.length, pendientes: pendientes.length, porEstado, enviadosEnEstaCorrida: enviados }
  console.log('[Reenvio webhooks]', JSON.stringify(resumen))
  return NextResponse.json({ ok: true, ...resumen })
}
