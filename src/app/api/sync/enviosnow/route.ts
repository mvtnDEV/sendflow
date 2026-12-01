export const dynamic = 'force-dynamic'
export const fetchCache = 'force-no-store' // nunca usar la caché de datos de Next con APIs externas
import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/db/prisma'
import { checkMLShipmentStatus } from '@/lib/integrations/mercadolibre-status'
import { sincronizarConNow, type EntregaNow } from '@/lib/services/enviosnow-sync.service'
import { notifyWebhooksBatch } from '@/lib/services/webhook.service'
import { getSessionUser } from '@/lib/utils/auth'

const API_BASE = 'https://api.enviosnow.cl/api/v1'
const API_KEY  = () => process.env.ENVIOSNOW_API_KEY ?? ''

export const maxDuration = 300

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
  // Obtener todos los pedidos IN_TRANSIT con externalId
  const orders = await prisma.order.findMany({
    where: {
      status:     'IN_TRANSIT',
      externalId: { not: null },
    },
    select:  { id: true, storeId: true, orderNumber: true, externalId: true, platform: true },
    orderBy: { inTransitAt: 'desc' }, // lo más reciente primero, por si se acaba el tiempo
  })
  const flex = new Set(orders.filter(o => o.platform === 'MERCADOLIBRE').map(o => o.id))

  console.log(`[Sync Now] ${orders.length} pedidos IN_TRANSIT a verificar`)

  const results = await sincronizarConNow(orders, {
    // Por externalId en Now (orderNumber sin #); si no está, por ID interno de Now
    consultar: async p =>
      (await pedirEntrega(`externalId/${encodeURIComponent(p.orderNumber.replace('#', ''))}`)) ??
      pedirEntrega(encodeURIComponent(p.externalId ?? '')),

    cambiarSiEnCamino: async (p, { nota, status, ...datos }) => {
      // Flex: igual que el webhook de Now, no se cierra hasta que ML confirme la entrega
      if (flex.has(p.id) && (status === 'DELIVERED' || status === 'INCIDENT')) {
        const ml = await checkMLShipmentStatus(p.id)
        if (!ml?.isDelivered) return false
      }
      return prisma.$transaction(async tx => {
        const { count } = await tx.order.updateMany({
          where: { id: p.id, status: 'IN_TRANSIT' },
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
