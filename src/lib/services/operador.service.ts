import {
  COMUNAS_RURALES_OPERADOR,
  ETIQUETAS_OPERADOR,
  IVA_OPERADOR,
  SENBY_STORE_ID,
  TARIFAS_OPERADOR,
  type CategoriaOperador,
} from "../config/operadores";

const TZ = "America/Santiago";

function normalizarComuna(comuna: string): string {
  return comuna
    .toLowerCase()
    .trim()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\s+/g, " ");
}

/** ¿Es sábado en Chile a esa hora? */
export function esSabadoChile(fecha: Date): boolean {
  const dia = new Intl.DateTimeFormat("en-US", { timeZone: TZ, weekday: "short" }).format(fecha);
  return dia === "Sat";
}

/** Mes (YYYY-MM) de esa fecha en hora de Chile. */
export function mesChile(fecha: Date): string {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit" }).format(fecha);
  return p.slice(0, 7);
}

export type PedidoOperador = { comuna: string; storeId: string; fecha: Date };

/**
 * Categoría de pago al operador:
 * 1) comuna rural → Rural Senby (tienda Senby) o Rural. Aplica también en sábado.
 * 2) urbano entregado en sábado → Sábados.
 * 3) el resto → Urbano.
 */
export function categoriaOperador(p: PedidoOperador): CategoriaOperador {
  if (COMUNAS_RURALES_OPERADOR.has(normalizarComuna(p.comuna))) {
    return p.storeId === SENBY_STORE_ID ? "RURAL_SENBY" : "RURAL";
  }
  return esSabadoChile(p.fecha) ? "SABADO" : "URBANO";
}

export const ORDEN_CATEGORIAS: CategoriaOperador[] = ["URBANO", "SABADO", "RURAL", "RURAL_SENBY"];

export function resumenOperador(pedidos: PedidoOperador[]) {
  const cantidades: Record<CategoriaOperador, number> = { URBANO: 0, RURAL: 0, RURAL_SENBY: 0, SABADO: 0 };
  for (const p of pedidos) cantidades[categoriaOperador(p)]++;

  const categorias = ORDEN_CATEGORIAS.map((categoria) => ({
    categoria,
    etiqueta: ETIQUETAS_OPERADOR[categoria],
    cantidad: cantidades[categoria],
    tarifa: TARIFAS_OPERADOR[categoria],
    subtotal: cantidades[categoria] * TARIFAS_OPERADOR[categoria],
  }));
  const neto = categorias.reduce((s, c) => s + c.subtotal, 0);
  const iva = Math.round(neto * IVA_OPERADOR);
  return { categorias, total_pedidos: pedidos.length, neto, iva, total: neto + iva };
}
