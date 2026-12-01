// ── ¿A qué pedido corresponde una entrega de Envios Now? ──
// Los ID de Now son números de 6 dígitos, igual que los números de pedido de SendFlow.
// Por eso se busca por orden de confianza y NUNCA mezclando campos: comparar el
// externalId que manda Now con el ID de Now guardado en otro pedido cruzaba entregas.

export type CriterioEntrega = { numeros: string[] } | { externalId: string }

/** Un número corto es un número de pedido o un ID de Now, nunca un ID de cliente. */
const NUMERO_CORTO = /^\d{1,7}$/

export async function pedidosDeEntrega<T>(
  entrega: { externalId: string | null; nowId: string | null },
  buscar: (criterio: CriterioEntrega) => Promise<T[]>,
): Promise<T[]> {
  const { externalId, nowId } = entrega

  // 1. El externalId que SendFlow envía a Now es el número de pedido sin '#'
  if (externalId) {
    const porNumero = await buscar({ numeros: [`#${externalId}`, externalId] })
    if (porNumero.length > 0) return porNumero
  }
  // 2. ID propio de Now guardado en el pedido (puede ser todo un pack)
  if (nowId) {
    const porNowId = await buscar({ externalId: nowId })
    if (porNowId.length > 0) return porNowId
  }
  // 3. ID de cliente (largo) de un envío cargado a mano en Now
  if (externalId && !NUMERO_CORTO.test(externalId)) return buscar({ externalId })

  return []
}
