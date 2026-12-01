import { test } from "node:test";
import assert from "node:assert/strict";
import {
  cierreSoloPorMercadoLibre,
  evidenciaSinCerrar,
  type PedidoFlex,
} from "../src/lib/services/flex-regla.service";

const AHORA = new Date("2026-12-01T15:00:00Z");
const pedido = (over: Partial<PedidoFlex> = {}): PedidoFlex => ({
  status: "IN_TRANSIT",
  evidencePhoto1: null,
  evidenceNote: null,
  pendingNowEvidence: null,
  ...over,
});
const informe = (estado = "DELIVERED") => ({
  estado,
  images: ["foto.jpg", "foto2.jpg"],
  evidenceNote: "Recibió: Ana",
});

for (const estado of ["DELIVERED", "INCIDENT", "CANCELLED"]) {
  test(`un pedido Flex solo pasa a ${estado} por Mercado Libre`, () => {
    assert.equal(cierreSoloPorMercadoLibre("MERCADOLIBRE", estado), true);
    assert.equal(cierreSoloPorMercadoLibre("MANUAL", estado), false);
  });
}

test("recepcionar y salir a ruta siguen permitidos en Flex", () => {
  assert.equal(cierreSoloPorMercadoLibre("MERCADOLIBRE", "RECEIVED"), false);
  assert.equal(cierreSoloPorMercadoLibre("MERCADOLIBRE", "IN_TRANSIT"), false);
});

test("lo que informa Now queda como evidencia sin cambiar el estado", () => {
  const r = evidenciaSinCerrar(pedido(), informe(), AHORA)!;
  assert.equal(r.data.evidencePhoto1, "foto.jpg");
  assert.equal(r.data.evidencePhoto2, "foto2.jpg");
  assert.equal(r.data.evidenceNote, "Recibió: Ana");
  assert.equal("status" in r.data, false);
  assert.equal("deliveredAt" in r.data, false);
  assert.match(r.nota!, /entregado.*Mercado Libre/);
});

test("en un pedido abierto queda anotado que se espera a Mercado Libre", () => {
  const r = evidenciaSinCerrar(pedido(), informe("INCIDENT"), AHORA)!;
  assert.deepEqual(r.data.pendingNowEvidence, {
    images: ["foto.jpg", "foto2.jpg"],
    evidenceNote: "Recibió: Ana",
    attemptedStatus: "INCIDENT",
    receivedFromNowAt: AHORA.toISOString(),
  });
});

test("el mismo informe repetido no vuelve a escribir ni llena el historial", () => {
  const primero = evidenciaSinCerrar(pedido(), informe(), AHORA)!;
  const despues = pedido({ ...(primero.data as Partial<PedidoFlex>) });
  assert.equal(evidenciaSinCerrar(despues, informe(), AHORA), null);
});

test("si Mercado Libre ya cerró el pedido, la foto se agrega sin dejarlo en espera", () => {
  const r = evidenciaSinCerrar(pedido({ status: "DELIVERED" }), informe(), AHORA)!;
  assert.equal(r.data.evidencePhoto1, "foto.jpg");
  assert.equal("pendingNowEvidence" in r.data, false);
  assert.equal(r.nota, null);
});

test("un intento fallido de Now no pisa la evidencia de un entregado", () => {
  const entregado = pedido({ status: "DELIVERED", evidencePhoto1: "buena.jpg" });
  assert.equal(evidenciaSinCerrar(entregado, informe("INCIDENT"), AHORA), null);
});
