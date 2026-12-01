import { test } from "node:test";
import assert from "node:assert/strict";
import {
  sincronizarConNow,
  limpiarNotaEvidencia,
  type CambioNow,
  type DepsSync,
  type EntregaNow,
} from "../src/lib/services/enviosnow-sync.service";

const pedido = (n: number) => ({
  id: `id${n}`,
  storeId: "senby",
  orderNumber: `#10000${n}`,
  externalId: `uuid${n}`,
  status: "IN_TRANSIT",
  platform: "MANUAL",
  evidencePhoto1: null,
  evidenceNote: null,
  pendingNowEvidence: null,
});

/** Dobles en memoria de la base, de Now y del aviso a la tienda. */
function entorno(entregas: Record<string, EntregaNow | null | Error>, yaCambiados: string[] = []) {
  const cambios: { id: string; cambio: CambioNow }[] = [];
  const avisos: { ids: string[]; estado: string; previos: string[] }[] = [];
  const evidencias: { id: string; cambio: CambioNow }[] = [];
  const deps: DepsSync = {
    guardarEvidencia: async (p, cambio) => {
      evidencias.push({ id: p.id, cambio });
    },
    consultar: async (p) => {
      const e = entregas[p.id];
      if (e instanceof Error) throw e;
      return e ?? null;
    },
    cambiarEstado: async (p, cambio) => {
      if (yaCambiados.includes(p.id)) return false;
      cambios.push({ id: p.id, cambio });
      return true;
    },
    avisar: async (updates, estado) => {
      avisos.push({
        ids: updates.map((u) => u.orderId).sort(),
        estado,
        previos: updates.map((u) => u.previousStatus),
      });
    },
  };
  return { deps, cambios, avisos, evidencias };
}

test("un pedido entregado en Now se cierra y se avisa a la tienda", async () => {
  const { deps, cambios, avisos } = entorno({ id1: { status: "delivered" } });

  const r = await sincronizarConNow([pedido(1)], deps);

  assert.equal(cambios[0].cambio.status, "DELIVERED");
  assert.deepEqual(avisos, [{ ids: ["id1"], estado: "DELIVERED", previos: ["IN_TRANSIT"] }]);
  assert.equal(r.updated, 1);
});

test("cada estado se avisa por separado", async () => {
  const { deps, avisos } = entorno({
    id1: { status: "entregado" },
    id2: { state: "no entregado" },
  });

  await sincronizarConNow([pedido(1), pedido(2)], deps);

  assert.deepEqual(
    avisos.map((a) => [a.estado, a.ids]).sort(),
    [["DELIVERED", ["id1"]], ["INCIDENT", ["id2"]]],
  );
});

test("si el webhook de Now ya cerró el pedido, no se vuelve a avisar", async () => {
  const { deps, avisos } = entorno({ id1: { status: "delivered" } }, ["id1"]);

  const r = await sincronizarConNow([pedido(1)], deps);

  assert.deepEqual(avisos, []);
  assert.equal(r.updated, 0);
});

test("un estado sin cambio no toca el pedido ni avisa", async () => {
  const { deps, cambios, avisos } = entorno({ id1: { status: "in_transit" } });

  const r = await sincronizarConNow([pedido(1)], deps);

  assert.deepEqual(cambios, []);
  assert.deepEqual(avisos, []);
  assert.equal(r.noChanges, 1);
});

test("un pedido que falla o no existe en Now no frena a los demás", async () => {
  const { deps, avisos } = entorno({
    id1: new Error("timeout"),
    id2: null,
    id3: { status: "delivered" },
  });

  const r = await sincronizarConNow([pedido(1), pedido(2), pedido(3)], deps);

  assert.equal(r.errors, 2);
  assert.deepEqual(avisos[0].ids, ["id3"]);
});

test("si el aviso falla, la sincronización sigue y lo informa", async (t) => {
  t.mock.method(console, "error", () => {}); // el error simulado se registra a propósito
  const { deps, cambios } = entorno({ id1: { status: "delivered" }, id2: { status: "delivered" } });
  deps.avisar = async () => {
    throw new Error("tienda caída");
  };

  const r = await sincronizarConNow([pedido(1), pedido(2)], deps, { tanda: 1 });

  assert.equal(cambios.length, 2);
  assert.equal(r.avisosFallidos, 2);
});

test("se avisa por tandas, sin esperar a revisar todos los pedidos", async () => {
  const { deps, avisos } = entorno({ id1: { status: "delivered" }, id2: { status: "delivered" } });

  await sincronizarConNow([pedido(1), pedido(2)], deps, { tanda: 1 });

  assert.deepEqual(avisos.map((a) => a.ids), [["id1"], ["id2"]]);
});

test("guarda receptor y fotos, sin textos internos en la nota que ve la tienda", async () => {
  const { deps, cambios } = entorno({
    id1: { status: "delivered", receiverName: "Ana", receiverRut: "1-9", images: ["a.jpg", "b.jpg"] },
    id2: { status: "delivered", receiverRut: "No da rut" },
  });

  await sincronizarConNow([pedido(1), pedido(2)], deps);

  const uno = cambios.find((c) => c.id === "id1")!.cambio;
  assert.equal(uno.evidenceNote, "Recibió: Ana · RUT: 1-9");
  assert.equal(uno.evidencePhoto1, "a.jpg");
  assert.equal(uno.evidencePhoto2, "b.jpg");
  assert.ok(uno.deliveredAt instanceof Date);
  assert.equal(cambios.find((c) => c.id === "id2")!.cambio.evidenceNote, undefined);
});

test("limpia los textos internos que ya quedaron guardados", () => {
  assert.equal(
    limpiarNotaEvidencia("Sincronizado desde Envios Now · Recibió: Ana · RUT: 1-9"),
    "Recibió: Ana · RUT: 1-9",
  );
  assert.equal(limpiarNotaEvidencia("Sincronizado desde Envios Now"), null);
  assert.equal(limpiarNotaEvidencia("Dejado en conserjería"), "Dejado en conserjería");
  assert.equal(limpiarNotaEvidencia(null), null);
});

test("un no entregado que Now termina entregando pasa a entregado y se avisa", async () => {
  const { deps, avisos } = entorno({ id1: { status: "delivered" } });

  await sincronizarConNow([{ ...pedido(1), status: "INCIDENT" }], deps);

  assert.deepEqual(avisos, [{ ids: ["id1"], estado: "DELIVERED", previos: ["INCIDENT"] }]);
});

test("un no entregado solo puede cambiar a entregado", async () => {
  const { deps, cambios } = entorno({
    id1: { status: "no entregado" },
    id2: { status: "cancelled" },
  });

  await sincronizarConNow([1, 2].map((n) => ({ ...pedido(n), status: "INCIDENT" })), deps);

  assert.deepEqual(cambios, []);
});

for (const estado of ["delivered", "no entregado", "cancelled"]) {
  test(`un pedido Flex que Now informa "${estado}" no se cierra: solo guarda evidencia`, async () => {
    const { deps, cambios, avisos, evidencias } = entorno({ id1: { status: estado, images: ["a.jpg"] } });

    const r = await sincronizarConNow([{ ...pedido(1), platform: "MERCADOLIBRE" }], deps);

    assert.deepEqual(cambios, []);
    assert.deepEqual(avisos, []);
    assert.equal(r.updated, 0);
    assert.equal(evidencias[0].cambio.evidencePhoto1, "a.jpg");
  });
}
