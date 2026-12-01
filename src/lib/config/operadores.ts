// ─────────────────────────────────────────────────────────────────────────────
// Configuración central de operadores logísticos
// ─────────────────────────────────────────────────────────────────────────────

/** Tienda Senby (integra por API con su propio ID en externalId). */
export const SENBY_STORE_ID = "cmpanvuns000053f2gbs46t83";

/**
 * Todas las tiendas despachan con Envios Now (al escanear en bodega).
 * Estas además se despachan solas: al crearse el pedido → RECEIVED → Now → IN_TRANSIT.
 */
export const TIENDAS_AUTO_NOW = new Set<string>([SENBY_STORE_ID]);

/** ¿Se despacha solo a Now al crearse el pedido? */
export function vaANowAutomatico(p: { storeId: string }): boolean {
  return TIENDAS_AUTO_NOW.has(p.storeId);
}

/**
 * Tiendas cuyo externalId es el ID del cliente (ej: Senby) y NUNCA
 * se debe pisar con el ID de Now. El webhook de Now igual encuentra
 * estos pedidos por el número de pedido.
 */
export const TIENDAS_PRESERVAN_EXTERNAL_ID = new Set<string>([SENBY_STORE_ID]);
