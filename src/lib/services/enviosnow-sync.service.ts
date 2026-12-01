import { estadoDesdeNow } from '../integrations/enviosnow-estados'
import { mapWithConcurrency } from '../utils/concurrency'
import { cierreSoloPorMercadoLibre } from './flex-regla.service'

// ── Conciliación con Envios Now ──
// Cierra en SendFlow lo que Now ya cerró y SIEMPRE avisa a la tienda (Senby).
// El aviso es obligatorio aquí: una vez cerrado el pedido, el webhook de Now que
// llegue después se ignora por prioridad de estado y nadie más avisaría.

export interface EntregaNow {
  status?:          string
  state?:           string
  images?:          string[]
  receiverName?:    string
  receiverRut?:     string
  deliveryComment?: string
}

export interface CambioNow {
  status:          string
  deliveredAt?:    Date
  evidencePhoto1?: string
  evidencePhoto2?: string
  evidenceNote?:   string
  /** Nota del historial interno (no se envía a la tienda). */
  nota:            string
}

export interface PedidoSync {
  id:          string
  storeId:     string
  orderNumber: string
  externalId:  string | null
  status:      string
  platform:    string
  evidencePhoto1:     string | null
  evidenceNote:       string | null
  pendingNowEvidence: unknown
}

export interface DepsSync {
  /** null si Now no conoce el pedido. */
  consultar(p: PedidoSync): Promise<EntregaNow | null>
  /** Aplica el cambio solo si sigue en p.status; false si otro proceso lo cambió antes. */
  cambiarEstado(p: PedidoSync, cambio: CambioNow): Promise<boolean>
  /** Pedidos Flex: guarda lo que informa Now sin cambiar el estado. */
  guardarEvidencia(p: PedidoSync, cambio: CambioNow): Promise<void>
  avisar(
    updates: { orderId: string; storeId: string; previousStatus: string }[],
    estado: string,
  ): Promise<void>
}

export interface ResultadoSync {
  total:          number
  updated:        number
  noChanges:      number
  errors:         number
  avisosFallidos: number
  details:        { orderNumber: string; [k: string]: unknown }[]
}

const TEXTOS_INTERNOS = /^(sincronizado|actualizado) desde envios now$/i

/** Quita de la nota de evidencia los textos internos que no debe ver la tienda. */
export function limpiarNotaEvidencia(nota: string | null): string | null {
  if (!nota) return null
  const partes = nota.split('·').map(p => p.trim()).filter(p => p && !TEXTOS_INTERNOS.test(p))
  return partes.join(' · ') || null
}

function armarCambio(estado: string, data: EntregaNow): CambioNow {
  const receptor = data.receiverName || null
  const rut      = data.receiverRut && data.receiverRut !== 'No da rut' ? data.receiverRut : null
  const evidencia = [
    receptor ? `Recibió: ${receptor}` : null,
    rut      ? `RUT: ${rut}`          : null,
  ].filter(Boolean).join(' · ')
  const comentario = data.deliveryComment || 'Sincronizado desde Envios Now'

  return {
    status: estado,
    ...(estado === 'DELIVERED' && { deliveredAt: new Date() }),
    ...(data.images?.[0] && { evidencePhoto1: data.images[0] }),
    ...(data.images?.[1] && { evidencePhoto2: data.images[1] }),
    ...(evidencia && { evidenceNote: evidencia }),
    nota: `Sync Now · ${comentario}${receptor ? ` · Recibió: ${receptor}` : ''}`,
  }
}

export async function sincronizarConNow(
  pedidos: PedidoSync[],
  deps: DepsSync,
  opts: { tanda?: number; concurrencia?: number } = {},
): Promise<ResultadoSync> {
  const { tanda = 50, concurrencia = 5 } = opts
  const r: ResultadoSync = {
    total: pedidos.length, updated: 0, noChanges: 0, errors: 0, avisosFallidos: 0, details: [],
  }

  // Por tandas: si la función se corta por tiempo, lo ya cerrado ya quedó avisado.
  for (let i = 0; i < pedidos.length; i += tanda) {
    const porEstado = new Map<string, { orderId: string; storeId: string; previousStatus: string }[]>()

    await mapWithConcurrency(pedidos.slice(i, i + tanda), concurrencia, async p => {
      try {
        const data = await deps.consultar(p)
        if (!data) {
          r.errors++
          r.details.push({ orderNumber: p.orderNumber, error: 'No encontrado en Now' })
          return
        }
        const estado = estadoDesdeNow(data.status ?? data.state)
        // Flex: solo Mercado Libre lo cierra
        if (estado && cierreSoloPorMercadoLibre(p.platform, estado)) {
          await deps.guardarEvidencia(p, armarCambio(estado, data))
          r.noChanges++
          return
        }
        // Un "no entregado" solo avanza si Now termina entregándolo
        const aplica = p.status !== 'INCIDENT' || estado === 'DELIVERED'
        if (!estado || !aplica || !(await deps.cambiarEstado(p, armarCambio(estado, data)))) {
          r.noChanges++
          return
        }
        r.updated++
        r.details.push({ orderNumber: p.orderNumber, newStatus: estado, action: 'actualizado' })
        const lista = porEstado.get(estado) ?? []
        lista.push({ orderId: p.id, storeId: p.storeId, previousStatus: p.status })
        porEstado.set(estado, lista)
      } catch (err: any) {
        r.errors++
        r.details.push({ orderNumber: p.orderNumber, error: err?.message ?? String(err) })
      }
    })

    for (const [estado, updates] of porEstado) {
      try {
        await deps.avisar(updates, estado)
      } catch (err) {
        // No se corta la corrida: /api/cron/reenviar-webhooks reintenta estos avisos.
        r.avisosFallidos += updates.length
        console.error('[Sync Now] Error avisando', estado, err)
      }
    }
  }

  return r
}
