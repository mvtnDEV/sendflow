import { test } from "node:test";
import assert from "node:assert/strict";
import { pedidosDeEntrega, type CriterioEntrega } from "../src/lib/services/enviosnow-match.service";

type P = { orderNumber: string; externalId: string | null };

/** Busca en memoria igual que la base: por número de pedido o por externalId. */
const base = (pedidos: P[]) => async (c: CriterioEntrega) =>
  pedidos.filter((p) =>
    "numeros" in c ? c.numeros.includes(p.orderNumber) : p.externalId === c.externalId,
  );

const numeros = (r: P[]) => r.map((p) => p.orderNumber);

test("caso real: la entrega de #751122 no toca al pedido cuyo ID de Now es 751122", async () => {
  const buscar = base([
    { orderNumber: "#751122", externalId: "760001" },
    { orderNumber: "#643594", externalId: "751122" },
  ]);
  const r = await pedidosDeEntrega({ externalId: "751122", nowId: "760001" }, buscar);
  assert.deepEqual(numeros(r), ["#751122"]);
});

test("tampoco lo toca cuando el pedido dueño del número no guarda ID de Now (Senby)", async () => {
  const buscar = base([
    { orderNumber: "#747614", externalId: "ffe141df513747ed8f15842ccba5b7d0" },
    { orderNumber: "#818589", externalId: "747614" },
  ]);
  const r = await pedidosDeEntrega({ externalId: "747614", nowId: "760002" }, buscar);
  assert.deepEqual(numeros(r), ["#747614"]);
});

test("sin coincidencia por número, se busca por el ID de Now (todo el pack)", async () => {
  const buscar = base([
    { orderNumber: "#100001", externalId: "760003" },
    { orderNumber: "#100002", externalId: "760003" },
  ]);
  const r = await pedidosDeEntrega({ externalId: "999999", nowId: "760003" }, buscar);
  assert.deepEqual(numeros(r), ["#100001", "#100002"]);
});

test("un número de 6 dígitos desconocido nunca se compara con los ID de Now guardados", async () => {
  const buscar = base([{ orderNumber: "#643594", externalId: "751122" }]);
  const r = await pedidosDeEntrega({ externalId: "751122", nowId: "760004" }, buscar);
  assert.deepEqual(r, []);
});

test("un ID de cliente (largo) cargado a mano en Now sigue encontrando su pedido", async () => {
  const buscar = base([{ orderNumber: "#100001", externalId: "48658987202" }]);
  const r = await pedidosDeEntrega({ externalId: "48658987202", nowId: "760005" }, buscar);
  assert.deepEqual(numeros(r), ["#100001"]);
});

test("si Now solo manda su ID, se busca por él", async () => {
  const buscar = base([{ orderNumber: "#100001", externalId: "760006" }]);
  const r = await pedidosDeEntrega({ externalId: null, nowId: "760006" }, buscar);
  assert.deepEqual(numeros(r), ["#100001"]);
});
