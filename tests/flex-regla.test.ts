import { test } from "node:test";
import assert from "node:assert/strict";
import {
  cierreSoloPorMercadoLibre,
  evidenciaSinCerrar,
  noEntregadoSegunML,
  type PedidoFlex,
} from "../src/lib/services/flex-regla.service";

const AHORA = new Date("2026-12-01T15:00:00Z");
const FOTO = "https://now/foto.jpg";
const FOTO2 = "https://now/foto2.jpg";
const pedido = (over: Partial<PedidoFlex> = {}): PedidoFlex => ({
  status: "IN_TRANSIT",
  evidencePhoto1: null,
  evidenceNote: null,
  pendingNowEvidence: null,
  ...over,
});
const informe = (estado = "DELIVERED") => ({
  estado,
  images: [FOTO, FOTO2],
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
  assert.equal(r.data.evidencePhoto1, FOTO);
  assert.equal(r.data.evidencePhoto2, FOTO2);
  assert.equal(r.data.evidenceNote, "Recibió: Ana");
  assert.equal("status" in r.data, false);
  assert.equal("deliveredAt" in r.data, false);
  assert.match(r.nota!, /entregado.*Mercado Libre/);
});

test("en un pedido abierto queda anotado que se espera a Mercado Libre", () => {
  const r = evidenciaSinCerrar(pedido(), informe("INCIDENT"), AHORA)!;
  assert.deepEqual(r.data.pendingNowEvidence, {
    images: [FOTO, FOTO2],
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
  assert.equal(r.data.evidencePhoto1, FOTO);
  assert.equal("pendingNowEvidence" in r.data, false);
  assert.equal(r.nota, null);
});

test("un intento fallido de Now no pisa la evidencia de un entregado", () => {
  const entregado = pedido({ status: "DELIVERED", evidencePhoto1: "https://now/buena.jpg" });
  assert.equal(evidenciaSinCerrar(entregado, informe("INCIDENT"), AHORA), null);
});

test("en un pedido ya cerrado no se reemplaza la evidencia que existe", () => {
  const cerrado = pedido({
    status: "DELIVERED",
    evidencePhoto1: "https://now/original.jpg",
    evidenceNote: "Recibió: Original",
  });
  assert.equal(evidenciaSinCerrar(cerrado, informe(), AHORA), null);
});

test("en un pedido cerrado solo se completa lo que falta", () => {
  const cerrado = pedido({ status: "DELIVERED", evidenceNote: "Recibió: Original" });
  const r = evidenciaSinCerrar(cerrado, informe(), AHORA)!;
  assert.deepEqual(r.data, { evidencePhoto1: FOTO, evidencePhoto2: FOTO2 });
});

test("solo se aceptan fotos que sean enlaces https", () => {
  const raro = {
    estado: "DELIVERED",
    images: ["javascript:alert(1)", 5, null, FOTO] as unknown as string[],
    evidenceNote: null,
  };
  const r = evidenciaSinCerrar(pedido(), raro, AHORA)!;
  assert.equal(r.data.evidencePhoto1, FOTO);
  assert.equal("evidencePhoto2" in r.data, false);
});

test("un informe sin lista de fotos no falla", () => {
  const raro = { estado: "DELIVERED", images: "foto" as unknown as string[], evidenceNote: null };
  const r = evidenciaSinCerrar(pedido(), raro, AHORA)!;
  assert.equal("evidencePhoto1" in r.data, false);
});

test("Mercado Libre marca no entregado con los mismos estados en todas las tiendas", () => {
  assert.equal(noEntregadoSegunML("not_delivered", null), true);
  assert.equal(noEntregadoSegunML("shipped", "receiver_absent"), true);
  assert.equal(noEntregadoSegunML("returning", null), true);
  assert.equal(noEntregadoSegunML("shipped", "out_for_delivery"), false);
  assert.equal(noEntregadoSegunML(null, null), false);
});
