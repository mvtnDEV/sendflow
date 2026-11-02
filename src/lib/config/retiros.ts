// ─────────────────────────────────────────────────────────────────────────────
// Retiros: viajes a buscar los pedidos de las tiendas (se cobran por retiro).
// Un retiro = un punto de retiro distinto en un mismo día.
// ─────────────────────────────────────────────────────────────────────────────
import { SENBY_STORE_ID, TIENDAS_FRET_ACTIVAS } from "./operadores";

/**
 * Tiendas que comparten el mismo punto de retiro: se retiran en un solo viaje,
 * así que el mismo día cuentan como UN retiro. Los nombres se comparan sin
 * distinguir mayúsculas ni acentos. Toda tienda que no esté aquí es su propio punto.
 */
export const GRUPOS_RETIRO: { punto: string; tiendas: string[] }[] = [
  {
    punto: "Bess / Cormann / Eco pañal / Protec",
    tiendas: ["comercial bess", "cormann", "eco panal", "protec"],
  },
];

/** Notas que deja el escaneo de bodega al recepcionar (app del conductor y web). */
export const NOTAS_ESCANEO = [
  "Recepcionado en bodega vía escaneo batch",
  "Recepcionado en bodega (batch web)",
];

/** Senby no se escanea (se recepciona solo al crearse): su retiro es el día en que entran sus pedidos. */
export const TIENDA_RETIRO_POR_CREACION = SENBY_STORE_ID;

/** Fret retira por su cuenta: esas tiendas no generan retiro propio. */
export const TIENDAS_SIN_RETIRO = new Set<string>(TIENDAS_FRET_ACTIVAS);

function normalizar(t: string): string {
  return t
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** Punto de retiro de una tienda: el del grupo si pertenece a uno, si no su propio nombre. */
export function puntoDeRetiro(storeName: string): string {
  const n = normalizar(storeName);
  const grupo = GRUPOS_RETIRO.find((g) =>
    g.tiendas.some((t) => n === normalizar(t) || n.startsWith(normalizar(t))),
  );
  return grupo ? grupo.punto : storeName.trim();
}
