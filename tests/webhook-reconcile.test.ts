import { test } from "node:test";
import assert from "node:assert/strict";
import { pendientesDeAviso } from "../src/lib/services/webhook-reconcile.service";

const CREADO = new Date("2026-11-30T17:48:00Z");
const alos = (segundos: number) => new Date(CREADO.getTime() + segundos * 1000);

const pedido = (id: string, status: string, ultimoCambioPor: string | null = "enviosnow-sync") => ({
  id,
  storeId: "senby",
  status,
  createdAt: CREADO,
  ultimoCambioPor,
});
const aviso = (orderId: string, status: string, success = true, segundos = 3600) => ({
  orderId,
  success,
  createdAt: alos(segundos),
  payload: { data: { status } },
});

test("un entregado que nunca se avisó queda pendiente", () => {
  assert.deepEqual(pendientesDeAviso([pedido("a", "DELIVERED")], []), [
    { orderId: "a", storeId: "senby", status: "DELIVERED", previousStatus: "IN_TRANSIT" },
  ]);
});

test("haber avisado 'en camino' no cuenta como aviso de la entrega", () => {
  const r = pendientesDeAviso([pedido("a", "DELIVERED")], [aviso("a", "IN_TRANSIT")]);
  assert.equal(r.length, 1);
});

test("un aviso fallido sigue pendiente", () => {
  const r = pendientesDeAviso([pedido("a", "DELIVERED")], [aviso("a", "DELIVERED", false)]);
  assert.equal(r.length, 1);
});

test("si la tienda ya confirmó el estado actual, no se reenvía", () => {
  const r = pendientesDeAviso(
    [pedido("a", "DELIVERED")],
    [aviso("a", "DELIVERED", false), aviso("a", "DELIVERED")],
  );
  assert.deepEqual(r, []);
});

test("un 'en camino' enviado apenas se creó el pedido se vuelve a enviar", () => {
  // Senby responde OK pero aún está registrando el pedido y no aplica el estado
  const r = pendientesDeAviso(
    [pedido("a", "IN_TRANSIT", "auto-now")],
    [aviso("a", "IN_TRANSIT", true, 2)],
  );
  assert.deepEqual(r.map((p) => p.orderId), ["a"]);
});

test("un 'en camino' enviado minutos después de crear el pedido ya vale", () => {
  const r = pendientesDeAviso(
    [pedido("a", "IN_TRANSIT", "auto-now")],
    [aviso("a", "IN_TRANSIT", true, 2), aviso("a", "IN_TRANSIT", true, 300)],
  );
  assert.deepEqual(r, []);
});

test("una entrega avisada pronto no se repite", () => {
  const r = pendientesDeAviso([pedido("a", "DELIVERED")], [aviso("a", "DELIVERED", true, 2)]);
  assert.deepEqual(r, []);
});

test("los cierres se envían antes que los 'en camino'", () => {
  const r = pendientesDeAviso(
    [pedido("a", "IN_TRANSIT", "auto-now"), pedido("b", "DELIVERED"), pedido("c", "INCIDENT")],
    [],
  );
  assert.deepEqual(r.map((p) => p.orderId), ["b", "c", "a"]);
});

test("no se reenvían los pedidos cerrados por limpiezas manuales", () => {
  const r = pendientesDeAviso(
    [pedido("a", "CANCELLED", "limpieza-dup"), pedido("b", "DELIVERED", "limpieza-oct")],
    [],
  );
  assert.deepEqual(r, []);
});

test("pendiente y recepcionado no se avisan; en camino parte desde recepcionado", () => {
  const r = pendientesDeAviso(
    [pedido("a", "PENDING"), pedido("b", "RECEIVED"), pedido("c", "IN_TRANSIT", "auto-now")],
    [],
  );
  assert.deepEqual(r.map((p) => [p.orderId, p.previousStatus]), [["c", "RECEIVED"]]);
});
