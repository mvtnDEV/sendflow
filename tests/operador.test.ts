import { test } from "node:test";
import assert from "node:assert/strict";
import {
  categoriaOperador,
  conciliarConNow,
  esSabadoChile,
  mesChile,
  resumenOperador,
} from "../src/lib/services/operador.service";
import { SENBY_STORE_ID } from "../src/lib/config/operadores";

// 2026-12-12 es sábado, 2026-12-11 es viernes.
const SABADO = new Date("2026-12-12T15:00:00Z");
const VIERNES = new Date("2026-12-11T15:00:00Z");
const OTRA = "otra-tienda";

test("urbano entre semana = Urbano", () => {
  assert.equal(categoriaOperador({ comuna: "Providencia", storeId: OTRA, fecha: VIERNES }), "URBANO");
});

test("urbano entregado en sábado = Sábados", () => {
  assert.equal(categoriaOperador({ comuna: "Las Condes", storeId: OTRA, fecha: SABADO }), "SABADO");
});

test("rural en sábado sigue siendo Rural (no baja a 2100)", () => {
  assert.equal(categoriaOperador({ comuna: "Melipilla", storeId: OTRA, fecha: SABADO }), "RURAL");
});

test("Colina y Padre Hurtado son rurales", () => {
  assert.equal(categoriaOperador({ comuna: "Colina", storeId: OTRA, fecha: VIERNES }), "RURAL");
  assert.equal(categoriaOperador({ comuna: "Padre Hurtado", storeId: OTRA, fecha: VIERNES }), "RURAL");
});

test("rural de Senby = Rural Senby, también en sábado", () => {
  assert.equal(categoriaOperador({ comuna: "Lampa", storeId: SENBY_STORE_ID, fecha: VIERNES }), "RURAL_SENBY");
  assert.equal(categoriaOperador({ comuna: "Lampa", storeId: SENBY_STORE_ID, fecha: SABADO }), "RURAL_SENBY");
});

test("urbano de Senby no es Rural Senby", () => {
  assert.equal(categoriaOperador({ comuna: "Ñuñoa", storeId: SENBY_STORE_ID, fecha: VIERNES }), "URBANO");
});

test("la comuna se normaliza: tildes, mayúsculas y espacios", () => {
  assert.equal(categoriaOperador({ comuna: "  PEÑAFLOR ", storeId: OTRA, fecha: VIERNES }), "RURAL");
  assert.equal(categoriaOperador({ comuna: "Til Til", storeId: OTRA, fecha: VIERNES }), "RURAL");
  assert.equal(categoriaOperador({ comuna: "Tiltil", storeId: OTRA, fecha: VIERNES }), "RURAL");
});

test("el sábado se mide en hora de Chile, no en UTC", () => {
  // Sábado 12-dic 22:30 en Chile (UTC-3) ya es domingo 01:30 UTC
  assert.equal(esSabadoChile(new Date("2026-12-13T01:30:00Z")), true);
  // Sábado 12-dic 00:30 en Chile ya es 03:30 UTC del mismo día; el viernes 23:30 Chile es sábado 02:30 UTC
  assert.equal(esSabadoChile(new Date("2026-12-12T02:30:00Z")), false);
});

test("el mes se mide en hora de Chile", () => {
  // 1-ene 01:00 UTC = 31-dic 22:00 en Chile
  assert.equal(mesChile(new Date("2027-01-01T01:00:00Z")), "2026-12");
  assert.equal(mesChile(new Date("2027-01-01T04:00:00Z")), "2027-01");
});

test("resumen: cantidades, precios, neto, IVA y total", () => {
  const r = resumenOperador([
    { comuna: "Providencia", storeId: OTRA, fecha: VIERNES },
    { comuna: "Providencia", storeId: OTRA, fecha: VIERNES },
    { comuna: "Las Condes", storeId: OTRA, fecha: SABADO },
    { comuna: "Melipilla", storeId: OTRA, fecha: SABADO },
    { comuna: "Lampa", storeId: SENBY_STORE_ID, fecha: VIERNES },
  ]);
  const por = Object.fromEntries(r.categorias.map((c) => [c.categoria, c]));
  assert.equal(por.URBANO.cantidad, 2);
  assert.equal(por.URBANO.subtotal, 3800);
  assert.equal(por.SABADO.subtotal, 2100);
  assert.equal(por.RURAL.subtotal, 2600);
  assert.equal(por.RURAL_SENBY.subtotal, 2400);
  assert.equal(r.neto, 3800 + 2100 + 2600 + 2400);
  assert.equal(r.iva, Math.round(r.neto * 0.19));
  assert.equal(r.total, r.neto + r.iva);
});

test("San José de Maipo y Buin son rurales (Now las cobra a 2600)", () => {
  assert.equal(categoriaOperador({ comuna: "San José de Maipo", storeId: OTRA, fecha: VIERNES }), "RURAL");
  assert.equal(categoriaOperador({ comuna: "Buin", storeId: OTRA, fecha: VIERNES }), "RURAL");
});

test("conciliar: calza por ID externo, por código de Now (packs) y detecta las diferencias", () => {
  const sf = [
    { id: "a", orderNumber: "#111", externalId: "hash-senby" },
    { id: "b", orderNumber: "#222", externalId: "750001" },
    { id: "c", orderNumber: "#333", externalId: "750001" }, // pack: misma guía de Now que #222
    { id: "d", orderNumber: "#444", externalId: null },     // Now no lo cobró
  ];
  const now = [
    { codigo: "760000", idExterno: "111", precio: 1900, comuna: "x", fecha: "" },
    { codigo: "750001", idExterno: "222", precio: 1900, comuna: "x", fecha: "" },
    { codigo: "749999", idExterno: "", precio: 1900, comuna: "y", fecha: "" }, // cargado a mano, SendFlow no lo tiene
  ];
  const r = conciliarConNow(sf, now);
  assert.deepEqual(r.soloSendflowIds, ["d"]);
  assert.deepEqual(r.soloNow.map((f) => f.codigo), ["749999"]);
  assert.equal(r.coinciden, 3);
});
