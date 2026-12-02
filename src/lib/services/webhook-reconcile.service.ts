// ── Avisos pendientes a la tienda ──
// Un aviso está pendiente cuando ningún webhook exitoso informó el estado ACTUAL del pedido
// (porque falló en sus 3 intentos o porque ese camino no lo envió).

export const ESTADOS_AVISABLES = ['IN_TRANSIT', 'DELIVERED', 'INCIDENT', 'CANCELLED'] as const

// Un "en camino" que sale apenas se crea el pedido no es confiable: Senby responde OK
// pero todavía está registrando el pedido y no aplica el estado. Se envía otra vez.
const MARGEN_REGISTRO_MS = 3 * 60 * 1000

export interface PedidoAviso {
  id:              string
  storeId:         string
  status:          string
  createdAt:       Date
  /** createdBy del último evento del historial. */
  ultimoCambioPor: string | null
}

export interface AvisoEnviado {
  orderId:   string
  success:   boolean
  createdAt: Date
  payload:   unknown
}

export interface AvisoPendiente {
  orderId:        string
  storeId:        string
  status:         string
  previousStatus: string
}

/** Franja en la que Senby respondió OK pero no aplicó los avisos (ej: los recibió en ráfaga). */
export interface FranjaIgnorada {
  desde: Date
  hasta: Date
}

/**
 * Devuelve los pendientes con los cierres primero y los "en camino" al final.
 * Los avisos exitosos dentro de `franjaIgnorada` no cuentan como confirmados.
 */
export function pendientesDeAviso(
  pedidos: PedidoAviso[],
  avisos: AvisoEnviado[],
  franjaIgnorada?: FranjaIgnorada,
): AvisoPendiente[] {
  const creados = new Map(pedidos.map(p => [p.id, p.createdAt.getTime()]))
  const confirmados = new Set<string>()
  for (const a of avisos) {
    if (!a.success) continue
    const t = a.createdAt.getTime()
    if (franjaIgnorada && t >= franjaIgnorada.desde.getTime() && t <= franjaIgnorada.hasta.getTime()) continue
    const estado = (a.payload as any)?.data?.status
    const creado = creados.get(a.orderId)
    if (estado === 'IN_TRANSIT' && creado !== undefined && a.createdAt.getTime() - creado < MARGEN_REGISTRO_MS) continue
    confirmados.add(`${a.orderId}:${estado}`)
  }

  return pedidos
    .filter(p => (ESTADOS_AVISABLES as readonly string[]).includes(p.status))
    // Las limpiezas hechas por SQL (ej: duplicados anulados) no se le informan a la tienda
    .filter(p => !p.ultimoCambioPor?.startsWith('limpieza'))
    .filter(p => !confirmados.has(`${p.id}:${p.status}`))
    .sort((a, b) => Number(a.status === 'IN_TRANSIT') - Number(b.status === 'IN_TRANSIT'))
    .map(p => ({
      orderId:        p.id,
      storeId:        p.storeId,
      status:         p.status,
      previousStatus: p.status === 'IN_TRANSIT' ? 'RECEIVED' : 'IN_TRANSIT',
    }))
}
