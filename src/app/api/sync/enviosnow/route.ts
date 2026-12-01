export const dynamic = 'force-dynamic'
export const fetchCache = 'force-no-store' // nunca usar la caché de datos de Next con APIs externas
import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/db/prisma'
import { guardarEvidenciaFlex } from '@/lib/services/flex-evidencia.db'
import { sincronizarConNow, type EntregaNow } from '@/lib/services/enviosnow-sync.service'
import { notifyWebhooksBatch } from '@/lib/services/webhook.service'
import { getSessionUser } from '@/lib/utils/auth'

const API_BASE = 'https://api.enviosnow.cl/api/v1'
const API_KEY  = () => process.env.ENVIOSNOW_API_KEY ?? ''

export const maxDuration = 300

// Los "no entregado" se siguen revisando estos días por si Now termina entregándolos
const DIAS_REVISION_NO_ENTREGADOS = 10

// Vercel Cron llama por GET con `Authorization: Bearer CRON_SECRET`.
export async function GET(req: NextRequest) {
  return sincronizar(req)
}

export async function POST(req: NextRequest) {
  return sincronizar(req)
}

async function pedirEntrega(ruta: string): Promise<EntregaNow | null> {
  const res = await fetch(`${API_BASE}/delivery/${ruta}`, {
    headers: { 'X-API-Key': API_KEY() },
    signal:  AbortSignal.timeout(10_000),
  })
  return res.ok ? res.json() : null
}

async function sincronizar(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET
  const esCron     = !!cronSecret && req.headers.get('authorization') === `Bearer ${cronSecret}`

  if (!esCron) {
    const user = await getSessionUser()
    if (!user || user.role !== 'SUPER_ADMIN') {
      return NextResponse.json({ ok: false, error: 'No autorizado' }, { status: 401 })
    }
  }
  // Pedidos en camino, y los "no entregado" recientes
  const desde = new Date(Date.now() - DIAS_REVISION_NO_ENTREGADOS * 24 * 60 * 60 * 1000)
  const orders = await prisma.order.findMany({
    where: {
      externalId: { not: null },
      OR: [
        { status: 'IN_TRANSIT' },
        { status: 'INCIDENT', inTransitAt: { gte: desde } },
      ],
    },
    select:  {
      id: true, storeId: true, orderNumber: true, externalId: true, platform: true, status: true,
      evidencePhoto1: true, evidenceNote: true, pendingNowEvidence: true,
    },
    // En camino primero y lo más reciente antes, por si se acaba el tiempo
    orderBy: [{ status: 'asc' }, { inTransitAt: 'desc' }],
  })

  console.log(`[Sync Now] ${orders.length} pedidos a verificar`)

  const results = await sincronizarConNow(orders, {
    // Por externalId en Now (orderNumber sin #); si no está, por ID interno de Now
    consultar: async p =>
      (await pedirEntrega(`externalId/${encodeURIComponent(p.orderNumber.replace('#', ''))}`)) ??
      pedirEntrega(encodeURIComponent(p.externalId ?? '')),

    guardarEvidencia: (p, cambio) =>
      guardarEvidenciaFlex(
        p,
        {
          estado:       cambio.status,
          images:       [cambio.evidencePhoto1, cambio.evidencePhoto2].filter((f): f is string => !!f),
          evidenceNote: cambio.evidenceNote ?? null,
        },
        'enviosnow-sync',
      ),

    cambiarEstado: async (p, { nota, status, ...datos }) => {
      return prisma.$transaction(async tx => {
        const { count } = await tx.order.updateMany({
          where: { id: p.id, status: p.status as any },
          data:  { ...datos, status: status as any },
        })
        if (count === 0) return false
        await tx.orderEvent.create({
          data: { orderId: p.id, status: status as any, note: nota, createdBy: 'enviosnow-sync' },
        })
        return true
      })
    },

    avisar: (updates, estado) => notifyWebhooksBatch(updates, estado),
  })

  console.log('[Sync Now] Resultados:', JSON.stringify(results))
  return NextResponse.json({ ok: true, results })
}
