import { test } from "node:test";
import assert from "node:assert/strict";
import {
  idDeCliente,
  registrarPedidoApi,
  tiendaDeLaSolicitud,
  type DepsPedidoApi,
  type PedidoRegistrado,
} from "../src/lib/services/pedido-api.service";

const AHORA = new Date("2026-12-02T15:00:00Z");
const pedido = (over: Partial<PedidoRegistrado> = {}): PedidoRegistrado => ({
  id: "p1",
  status: "IN_TRANSIT",
  createdAt: new Date(AHORA.getTime() - 10 * 60_000),
  ...over,
});

function entorno(existente: PedidoRegistrado | null = null) {
  const llamadas = { crear: 0, reintentar: [] as string[] };
  let guardado = existente;
  const deps: DepsPedidoApi<PedidoRegistrado> = {
    buscarActivo: async () => guardado,
    crear: async () => {
      llamadas.crear++;
      guardado = pedido({ id: `nuevo${llamadas.crear}`, createdAt: AHORA });
      return guardado;
    },
    reintentarDespacho: async (p) => {
      llamadas.reintentar.push(p.id);
    },
    ahora: () => AHORA,
  };
  return { deps, llamadas };
}

test("la primera vez se crea el pedido", async () => {
  const { deps, llamadas } = entorno();
  const r = await registrarPedidoApi("abc", deps);
  assert.equal(r.duplicado, false);
  assert.equal(llamadas.crear, 1);
});

test("integrar de nuevo el mismo ID devuelve el pedido existente sin crear otro", async () => {
  const { deps, llamadas } = entorno();
  const uno = await registrarPedidoApi("abc", deps);
  const dos = await registrarPedidoApi("abc", deps);
  assert.equal(dos.duplicado, true);
  assert.equal(dos.pedido.id, uno.pedido.id);
  assert.equal(llamadas.crear, 1);
});

for (const status of ["DELIVERED", "INCIDENT"]) {
  test(`un pedido ${status} no se vuelve a crear`, async () => {
    const { deps, llamadas } = entorno(pedido({ status }));
    const r = await registrarPedidoApi("abc", deps);
    assert.equal(r.duplicado, true);
    assert.equal(llamadas.crear, 0);
    assert.deepEqual(llamadas.reintentar, []);
  });
}

test("si el anterior quedó sin salir a ruta, integrar de nuevo reintenta el envío a Now", async () => {
  const { deps, llamadas } = entorno(pedido({ status: "RECEIVED" }));
  await registrarPedidoApi("abc", deps);
  assert.deepEqual(llamadas.reintentar, ["p1"]);
  assert.equal(llamadas.crear, 0);
});

test("no se reintenta un pedido recién creado: todavía se está enviando", async () => {
  const { deps, llamadas } = entorno(
    pedido({ status: "RECEIVED", createdAt: new Date(AHORA.getTime() - 5_000) }),
  );
  await registrarPedidoApi("abc", deps);
  assert.deepEqual(llamadas.reintentar, []);
});

test("dos clics a la vez: si la base rechaza el segundo, se devuelve el primero", async () => {
  const { deps } = entorno();
  const ganador = pedido({ id: "ganador", createdAt: AHORA });
  let consultas = 0;
  deps.buscarActivo = async () => (consultas++ === 0 ? null : ganador);
  deps.crear = async () => {
    throw Object.assign(new Error("unique"), { code: "P2002" });
  };
  const r = await registrarPedidoApi("abc", deps);
  assert.deepEqual([r.duplicado, r.pedido.id], [true, "ganador"]);
});

test("cualquier otro error al crear se informa", async () => {
  const { deps } = entorno();
  deps.crear = async () => {
    throw new Error("fuera de zona");
  };
  await assert.rejects(registrarPedidoApi("abc", deps), /fuera de zona/);
});

test("sin ID de cliente siempre se crea", async () => {
  const { deps, llamadas } = entorno(pedido());
  await registrarPedidoApi(null, deps);
  assert.equal(llamadas.crear, 1);
});

test("el ID sale de externalId, o de notes solo si parece un identificador", () => {
  assert.equal(idDeCliente(" abc ", "otra cosa"), "abc");
  assert.equal(idDeCliente(48658987202, undefined), "48658987202");
  assert.equal(idDeCliente(undefined, "ffe141df513747ed8f15842ccba5b7d0"), "ffe141df513747ed8f15842ccba5b7d0");
  assert.equal(idDeCliente(undefined, "Dejar en conserjería"), null);
  assert.equal(idDeCliente(undefined, "casa"), null);
  assert.equal(idDeCliente("", undefined), null);
});

test("una API key de una tienda no puede operar sobre otra", () => {
  assert.equal(tiendaDeLaSolicitud("tiendaA", "tiendaB").permitida, false);
});

test("la tienda sale de la key; si la key no tiene, del cuerpo", () => {
  assert.deepEqual(tiendaDeLaSolicitud("tiendaA", undefined), { permitida: true, storeId: "tiendaA" });
  assert.deepEqual(tiendaDeLaSolicitud("tiendaA", "tiendaA"), { permitida: true, storeId: "tiendaA" });
  assert.deepEqual(tiendaDeLaSolicitud(null, "tiendaB"), { permitida: true, storeId: "tiendaB" });
  assert.deepEqual(tiendaDeLaSolicitud(null, undefined), { permitida: true, storeId: null });
});
