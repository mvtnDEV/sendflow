// ── Alta de pedidos por API sin duplicar ──
// La tienda puede enviar el mismo pedido varias veces (ej: varios clics en "integrar").
// Con el mismo ID de cliente se devuelve el pedido que ya existe, aunque esté entregado
// o no entregado: si luego se entrega, ese mismo pedido se actualiza.

export interface PedidoRegistrado {
  id:        string
  status:    string
  createdAt: Date
}

export interface DepsPedidoApi<T extends PedidoRegistrado> {
  /** Pedido no anulado de la tienda con ese ID de cliente. */
  buscarActivo(idCliente: string): Promise<T | null>
  crear(): Promise<T>
  /** Vuelve a intentar el envío al operador de un pedido que no alcanzó a salir. */
  reintentarDespacho(pedido: T): Promise<void>
  ahora?: () => Date
}

// Antes de esto el primer envío puede estar todavía en curso
const ESPERA_REINTENTO_MS = 60 * 1000

export async function registrarPedidoApi<T extends PedidoRegistrado>(
  idCliente: string | null,
  deps: DepsPedidoApi<T>,
): Promise<{ pedido: T; duplicado: boolean }> {
  if (idCliente) {
    const existente = await deps.buscarActivo(idCliente)
    if (existente) {
      const ahora = deps.ahora?.() ?? new Date()
      const sinSalir = existente.status === 'PENDING' || existente.status === 'RECEIVED'
      if (sinSalir && ahora.getTime() - existente.createdAt.getTime() > ESPERA_REINTENTO_MS) {
        await deps.reintentarDespacho(existente)
      }
      return { pedido: existente, duplicado: true }
    }
  }

  try {
    return { pedido: await deps.crear(), duplicado: false }
  } catch (err) {
    // Dos envíos simultáneos: el índice único frena el segundo; se devuelve el que ganó
    if (idCliente && (err as { code?: string })?.code === 'P2002') {
      const ganador = await deps.buscarActivo(idCliente)
      if (ganador) return { pedido: ganador, duplicado: true }
    }
    throw err
  }
}

/** ID de cliente utilizable para no duplicar: externalId, o notes solo si parece un identificador. */
export function idDeCliente(externalId: unknown, notes: unknown): string | null {
  const propio = String(externalId ?? '').trim()
  if (propio) return propio
  const nota = typeof notes === 'string' ? notes.trim() : ''
  return /^(?=.*\d)[A-Za-z0-9_-]{8,}$/.test(nota) ? nota : null
}

/**
 * La tienda de la API key manda: el cuerpo no puede apuntar a otra (si no, una key podría
 * crear pedidos ajenos o recibir los datos de un pedido existente de otra tienda).
 */
export function tiendaDeLaSolicitud(
  tiendaKey: string | null,
  tiendaCuerpo: unknown,
): { permitida: boolean; storeId: string | null } {
  const pedida = typeof tiendaCuerpo === 'string' && tiendaCuerpo ? tiendaCuerpo : null
  if (tiendaKey && pedida && pedida !== tiendaKey) return { permitida: false, storeId: null }
  return { permitida: true, storeId: tiendaKey ?? pedida }
}
