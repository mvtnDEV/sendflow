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

// ─────────────────────────────────────────────────────────────────────────────
// Tarifas que le pagamos al operador (Envios Now). Precio NETO por pedido (sin IVA).
// ─────────────────────────────────────────────────────────────────────────────

export type CategoriaOperador = "URBANO" | "RURAL" | "RURAL_SENBY" | "SABADO";

export const TARIFAS_OPERADOR: Record<CategoriaOperador, number> = {
  URBANO: 1900,
  RURAL: 2600,
  RURAL_SENBY: 2400,
  SABADO: 2100, // solo urbanos entregados en sábado; los rurales siguen a su tarifa
};

export const ETIQUETAS_OPERADOR: Record<CategoriaOperador, string> = {
  URBANO: "Urbano",
  RURAL: "Rural",
  RURAL_SENBY: "Rural Senby",
  SABADO: "Sábados",
};

/** Comunas rurales para el operador (incluye Colina y Padre Hurtado), sin tildes y en minúscula. */
export const COMUNAS_RURALES_OPERADOR = new Set<string>([
  "paine",
  "pirque",
  "til til",
  "tiltil",
  "melipilla",
  "penaflor",
  "isla de maipo",
  "lampa",
  "colina",
  "padre hurtado",
  "san jose de maipo", // Now las cobra como rural (noviembre 2026)
  "buin",
]);

export const IVA_OPERADOR = 0.19;
