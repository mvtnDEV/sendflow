export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/utils/auth";
import { prisma } from "@/lib/db/prisma";
import {
  categoriaOperador,
  mesChile,
  resumenOperador,
} from "@/lib/services/operador.service";
import { ETIQUETAS_OPERADOR, TARIFAS_OPERADOR } from "@/lib/config/operadores";
import { FLEX_CLOSE_SOURCES } from "@/lib/services/flex-close.service";

const DIA_MS = 24 * 60 * 60 * 1000;

/**
 * Cuánto le debemos al operador (Envios Now) en un mes.
 * Solo cuentan los pedidos realmente cargados a Now: escaneados por la app de
 * Moovex conductor o recepcionados/enviados de forma manual (receivedAt o
 * inTransitAt). Si lo único que hay es un deliveredAt puesto por alguno de los
 * caminos que cierran pedidos de ML Flex solo con el tracking de ML
 * (FLEX_CLOSE_SOURCES: webhook, check-ml-shipped, check-ml-pending, flex-sweep),
 * el pedido no cuenta: ese reparto lo hizo el courier de ML, no Now. Las
 * incidencias no se pagan. Solo tiendas activas (igual que Facturación).
 */
export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!user || user.role !== "SUPER_ADMIN") {
    return NextResponse.json({ ok: false, error: "No autorizado" }, { status: 401 });
  }

  const mes = req.nextUrl.searchParams.get("mes");
  if (!mes || !/^\d{4}-\d{2}$/.test(mes)) {
    return NextResponse.json({ ok: false, error: "Parámetro mes requerido (YYYY-MM)" }, { status: 400 });
  }

  const [y, m] = mes.split("-").map(Number);
  // Ventana UTC con 1 día de holgura por lado; el mes exacto se filtra en hora de Chile.
  const desde = new Date(Date.UTC(y, m - 1, 1) - DIA_MS);
  const hasta = new Date(Date.UTC(y, m, 1) + DIA_MS);
  const enVentana = { gte: desde, lt: hasta };

  const orders = await prisma.order.findMany({
    where: {
      store: { isActive: true }, // igual que Facturación
      status: { in: ["RECEIVED", "IN_TRANSIT", "DELIVERED"] },
      OR: [{ receivedAt: enVentana }, { inTransitAt: enVentana }, { deliveredAt: enVentana }],
    },
    select: {
      id: true,
      orderNumber: true,
      externalId: true,
      customerName: true,
      addressComuna: true,
      storeId: true,
      status: true,
      receivedAt: true,
      inTransitAt: true,
      deliveredAt: true,
      store: { select: { name: true } },
      events: { select: { status: true, createdBy: true } },
    },
  });

  function fechaReal(o: (typeof orders)[number]): Date | null {
    if (o.receivedAt) return o.receivedAt;
    if (o.inTransitAt) return o.inTransitAt;
    if (o.deliveredAt) {
      const cerradoSoloPorMLFlex = o.events.some(
        (e) => e.status === "DELIVERED" && FLEX_CLOSE_SOURCES.includes(e.createdBy ?? ""),
      );
      return cerradoSoloPorMLFlex ? null : o.deliveredAt;
    }
    return null;
  }

  const pedidos = orders
    .map((o) => ({ o, fecha: fechaReal(o) }))
    .filter((x): x is { o: (typeof orders)[number]; fecha: Date } => !!x.fecha && mesChile(x.fecha) === mes)
    .sort((a, b) => a.fecha.getTime() - b.fecha.getTime());

  const resumen = resumenOperador(
    pedidos.map(({ o, fecha }) => ({ comuna: o.addressComuna, storeId: o.storeId, fecha })),
  );

  const detalle = pedidos.map(({ o, fecha }) => {
    const categoria = categoriaOperador({ comuna: o.addressComuna, storeId: o.storeId, fecha });
    return {
      id: o.id,
      orderNumber: o.orderNumber,
      externalId: o.externalId,
      customerName: o.customerName,
      comuna: o.addressComuna,
      tienda: o.store.name,
      status: o.status,
      fecha,
      categoria,
      etiqueta: ETIQUETAS_OPERADOR[categoria],
      tarifa: TARIFAS_OPERADOR[categoria],
    };
  });

  return NextResponse.json({ ok: true, data: { mes, ...resumen, detalle } });
}
