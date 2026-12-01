// ── Regla Flex ──
// Un pedido de Mercado Libre pasa a entregado, no entregado o cancelado SOLO según
// Mercado Libre. Lo que informen Now, el panel, la app o la API queda como evidencia.

export const MENSAJE_SOLO_ML = 'Los pedidos Flex se cierran solo según Mercado Libre'

const CIERRES  = ['DELIVERED', 'INCIDENT', 'CANCELLED']
const ABIERTOS = ['PENDING', 'RECEIVED', 'DISPATCHED', 'PICKED_UP', 'IN_TRANSIT']

const TEXTO: Record<string, string> = {
  DELIVERED: 'entregado',
  INCIDENT:  'no entregado',
  CANCELLED: 'cancelado',
}

export function cierreSoloPorMercadoLibre(platform: string, nuevoEstado: string): boolean {
  return platform === 'MERCADOLIBRE' && CIERRES.includes(nuevoEstado)
}

export interface PedidoFlex {
  status:             string
  evidencePhoto1:     string | null
  evidenceNote:       string | null
  pendingNowEvidence: unknown
}

export interface InformeNow {
  estado:       string
  images:       string[]
  evidenceNote: string | null
}

/**
 * Qué guardar cuando Now informa el cierre de un pedido Flex. Nunca incluye el estado.
 * Devuelve null si no hay nada nuevo (la revisión con Now repite el mismo informe).
 */
export function evidenciaSinCerrar(
  pedido: PedidoFlex,
  informe: InformeNow,
  ahora: Date = new Date(),
): { data: Record<string, unknown>; nota: string | null } | null {
  // Un intento fallido no debe pisar la evidencia de una entrega
  if (pedido.status === 'DELIVERED' && informe.estado !== 'DELIVERED') return null

  const data: Record<string, unknown> = {}
  let nota: string | null = null
  const abierto = ABIERTOS.includes(pedido.status)
  // El webhook de Now no autentica a quien llama: solo se aceptan enlaces https
  const images = (Array.isArray(informe.images) ? informe.images : []).filter(
    (f) => typeof f === 'string' && f.startsWith('https://'),
  )
  const [foto1, foto2] = images

  // En un pedido ya cerrado solo se completa lo que falta, nunca se reemplaza
  if (foto1 && foto1 !== pedido.evidencePhoto1 && (abierto || !pedido.evidencePhoto1)) {
    data.evidencePhoto1 = foto1
    if (foto2) data.evidencePhoto2 = foto2
  }
  if (
    informe.evidenceNote &&
    informe.evidenceNote !== pedido.evidenceNote &&
    (abierto || !pedido.evidenceNote)
  ) {
    data.evidenceNote = informe.evidenceNote
  }

  // Abierto: se deja en espera para que check-ml-pending lo cierre según Mercado Libre
  if (abierto) {
    const previo = pedido.pendingNowEvidence as
      | { attemptedStatus?: string; evidenceNote?: string | null; images?: string[] }
      | null
    const igual =
      !!previo &&
      previo.attemptedStatus === informe.estado &&
      previo.evidenceNote === informe.evidenceNote &&
      JSON.stringify(previo.images ?? []) === JSON.stringify(images)

    if (!igual) {
      data.pendingNowEvidence = {
        images,
        evidenceNote:      informe.evidenceNote,
        attemptedStatus:   informe.estado,
        receivedFromNowAt: ahora.toISOString(),
      }
      data.pendingNowCheckedAt = ahora
      if (previo?.attemptedStatus !== informe.estado) {
        nota = `Envios Now informa "${TEXTO[informe.estado] ?? informe.estado}" · se espera a Mercado Libre para cerrar`
      }
    }
  }

  return Object.keys(data).length > 0 ? { data, nota } : null
}

const NO_ENTREGADO_STATUSES = ['not_delivered', 'returning', 'returned', 'lost', 'damaged']
const NO_ENTREGADO_SUBSTATUS = [
  'receiver_absent',
  'address_problem',
  'first_attempt_failed',
  'second_attempt_failed',
  'out_of_delivery_hours',
  'refused_delivery',
]

/**
 * ¿El estado de Mercado Libre indica que no se pudo entregar (ausente, dirección, etc.)?
 * Vale igual para todas las tiendas.
 */
export function noEntregadoSegunML(status: string | null, substatus: string | null): boolean {
  return (
    NO_ENTREGADO_STATUSES.includes(status ?? '') ||
    NO_ENTREGADO_SUBSTATUS.includes(substatus ?? '')
  )
}
