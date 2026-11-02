export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/utils/auth";
import { prisma } from "@/lib/db/prisma";
import {
  NOTAS_ESCANEO,
  TIENDAS_SIN_RETIRO,
  TIENDA_RETIRO_POR_CREACION,
  puntoDeRetiro,
} from "@/lib/config/retiros";

const TZ = "America/Santiago";
const DIA_MS = 24 * 60 * 60 * 1000;

/** Día calendario (YYYY-MM-DD) en hora de Chile. */
function diaChile(d: Date): string {
  return d.toLocaleDateString("en-CA", { timeZone: TZ });
}

interface PuntoDia {
  punto: string;
  pedidos: number;
  tiendas: string[];
}

// GET /api/retiros?mes=YYYY-MM — retiros del mes: puntos de retiro distintos por día
export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!user || user.role !== "SUPER_ADMIN") {
    return NextResponse.json({ ok: false, error: "No autorizado" }, { status: 401 });
  }

  const mes = req.nextUrl.searchParams.get("mes") ?? "";
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(mes)) {
    return NextResponse.json(
      { ok: false, error: "Parámetro mes requerido (YYYY-MM)" },
      { status: 400 },
    );
  }
  const [year, month] = mes.split("-").map(Number);

  // Ventana ancha (±1 día) y el filtro fino se hace por día de Chile, así no
  // depende del horario de verano del momento en que se consulta.
  const desde = new Date(Date.UTC(year, month - 1, 1) - DIA_MS);
  const hasta = new Date(Date.UTC(year, month, 1) + DIA_MS);

  const [escaneados, senby] = await Promise.all([
    prisma.order.findMany({
      where: {
        storeId: { notIn: [...TIENDAS_SIN_RETIRO, TIENDA_RETIRO_POR_CREACION] },
        receivedAt: { gte: desde, lte: hasta },
        events: { some: { note: { in: NOTAS_ESCANEO } } },
      },
      select: { receivedAt: true, store: { select: { name: true } } },
    }),
    prisma.order.findMany({
      where: {
        storeId: TIENDA_RETIRO_POR_CREACION,
        createdAt: { gte: desde, lte: hasta },
      },
      select: { createdAt: true, store: { select: { name: true } } },
    }),
  ]);

  // día → punto → { pedidos, tiendas }
  const porDia = new Map<string, Map<string, { pedidos: number; tiendas: Set<string> }>>();
  const sumar = (fecha: Date, tienda: string) => {
    const dia = diaChile(fecha);
    if (!dia.startsWith(mes)) return;
    const punto = puntoDeRetiro(tienda);
    if (!porDia.has(dia)) porDia.set(dia, new Map());
    const puntos = porDia.get(dia)!;
    if (!puntos.has(punto)) puntos.set(punto, { pedidos: 0, tiendas: new Set() });
    const p = puntos.get(punto)!;
    p.pedidos++;
    p.tiendas.add(tienda);
  };
  escaneados.forEach((o) => o.receivedAt && sumar(o.receivedAt, o.store.name));
  senby.forEach((o) => sumar(o.createdAt, o.store.name));

  const dias = [...porDia.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([dia, puntos]) => {
      const retiros: PuntoDia[] = [...puntos.entries()]
        .map(([punto, v]) => ({ punto, pedidos: v.pedidos, tiendas: [...v.tiendas].sort() }))
        .sort((a, b) => a.punto.localeCompare(b.punto));
      return { dia, retiros, total: retiros.length };
    });

  const resumen = new Map<string, { retiros: number; pedidos: number }>();
  dias.forEach((d) =>
    d.retiros.forEach((r) => {
      const acc = resumen.get(r.punto) ?? { retiros: 0, pedidos: 0 };
      acc.retiros++;
      acc.pedidos += r.pedidos;
      resumen.set(r.punto, acc);
    }),
  );

  return NextResponse.json({
    ok: true,
    data: {
      mes,
      dias,
      porPunto: [...resumen.entries()]
        .map(([punto, v]) => ({ punto, ...v }))
        .sort((a, b) => b.retiros - a.retiros),
      totalRetiros: dias.reduce((a, d) => a + d.total, 0),
      totalPedidos: dias.reduce((a, d) => a + d.retiros.reduce((s, r) => s + r.pedidos, 0), 0),
    },
  });
}
