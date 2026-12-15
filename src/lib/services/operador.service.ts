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

// ─── Conciliación con el Excel de Now ────────────────────────────────────────

export type FilaNow = { codigo: string; idExterno: string; precio: number; comuna: string; fecha: string };
export type PedidoConciliar = { id: string; orderNumber: string; externalId: string | null };

const clave = (s: unknown) => String(s ?? "").replace(/[^0-9a-z]/gi, "").toLowerCase();

/**
 * Cruza los pedidos de SendFlow con las filas del Excel de Now.
 * Un pedido calza si su número de pedido es el "ID EXTERNO" de Now, o si su
 * externalId (ID de Now) es el "CÓDIGO" de Now (así calzan también los packs de ML).
 */
export function conciliarConNow(sendflow: PedidoConciliar[], now: FilaNow[]) {
  const porExterno = new Set(now.map((f) => clave(f.idExterno)).filter(Boolean));
  const porCodigo = new Set(now.map((f) => clave(f.codigo)).filter(Boolean));

  const enNow = (p: PedidoConciliar) =>
    porExterno.has(clave(p.orderNumber)) || (!!p.externalId && porCodigo.has(clave(p.externalId)));

  const soloSendflowIds = sendflow.filter((p) => !enNow(p)).map((p) => p.id);

  const numerosSf = new Set(sendflow.map((p) => clave(p.orderNumber)));
  const codigosSf = new Set(sendflow.map((p) => clave(p.externalId)).filter(Boolean));
  const soloNow = now.filter((f) => !numerosSf.has(clave(f.idExterno)) && !codigosSf.has(clave(f.codigo)));

  return { soloSendflowIds, soloNow, coinciden: sendflow.length - soloSendflowIds.length };
}
