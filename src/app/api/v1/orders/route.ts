export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store"; // nunca usar la caché de datos de Next con APIs externas (ML)
export const maxDuration = 60;
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { verifyApiKey } from "@/lib/utils/api-auth";
import { createOrder } from "@/lib/services/order.service";
import { despachoAutomaticoNow } from "@/lib/services/now-dispatch.service";
import {
  idDeCliente,
  registrarPedidoApi,
  tiendaDeLaSolicitud,
} from "@/lib/services/pedido-api.service";
import { TIENDAS_PRESERVAN_EXTERNAL_ID, vaANowAutomatico } from "@/lib/config/operadores";

const ENVIAME_STORE_ID = "cmovuegdk000051ctcljm2ort";

function parsearDireccion(addressLine: string): {
  addressStreet: string;
  addressComuna: string;
  addressRegion: string;
} {
  if (!addressLine)
    return { addressStreet: "", addressComuna: "", addressRegion: "" };
  const partes = addressLine.split(",").map((p) => p.trim());
  const filtradas = partes.filter((p) => p.toLowerCase() !== "chile");
  if (filtradas.length >= 3) {
    return {
      addressStreet: filtradas[0],
      addressComuna: filtradas[1],
      addressRegion: filtradas[2],
    };
  } else if (filtradas.length === 2) {
    return {
      addressStreet: filtradas[0],
      addressComuna: filtradas[1],
      addressRegion: "Región Metropolitana",
    };
  } else {
    return {
      addressStreet: filtradas[0] ?? addressLine,
      addressComuna: "",
      addressRegion: "Región Metropolitana",
    };
  }
}

export async function POST(req: NextRequest) {
  const apiKey = await verifyApiKey(req);
  if (!apiKey)
    return NextResponse.json(
      { ok: false, error: "API Key inválida o no enviada" },
      { status: 401 },
    );

  const body = await req.json().catch(() => null);
  if (!body)
    return NextResponse.json(
      { ok: false, error: "Body inválido" },
      { status: 400 },
    );

  const {
    customerName,
    customerPhone,
    customerEmail,
    addressStreet,
    addressComuna,
    addressRegion,
    addressNotes,
    address,
    notes,
    bultos,
    externalId,
    storeId,
    subStoreName,
  } = body;

  if (!customerName)
    return NextResponse.json(
      { ok: false, error: "customerName es requerido" },
      { status: 400 },
    );

  let resolvedStreet = addressStreet;
  let resolvedComuna = addressComuna;
  let resolvedRegion = addressRegion;

  if (address && !addressStreet) {
    const parsed = parsearDireccion(address);
    resolvedStreet = parsed.addressStreet;
    resolvedComuna = parsed.addressComuna;
    resolvedRegion = parsed.addressRegion;
  }

  if (!resolvedStreet)
    return NextResponse.json(
      { ok: false, error: "addressStreet o address es requerido" },
      { status: 400 },
    );
  if (!resolvedComuna)
    return NextResponse.json(
      { ok: false, error: "addressComuna requerido" },
      { status: 400 },
    );
  if (!resolvedRegion) resolvedRegion = "Región Metropolitana";

  const tienda = tiendaDeLaSolicitud(apiKey.storeId, storeId);
  if (!tienda.permitida)
    return NextResponse.json(
      { ok: false, error: "La API Key no tiene acceso a esa tienda" },
      { status: 403 },
    );

  let resolvedStoreId = tienda.storeId || ENVIAME_STORE_ID;
  if (!resolvedStoreId) {
    const firstStore = await prisma.store.findFirst({
      where: { isActive: true },
      select: { id: true },
    });
    if (!firstStore)
      return NextResponse.json(
        { ok: false, error: "No hay tiendas disponibles" },
        { status: 400 },
      );
    resolvedStoreId = firstStore.id;
  }

  // ── Senby pide que su externalId llegue como externalId en Moovex ──
  // sourceId queda null — el ID de Senby va directo a externalId.
  // En esas tiendas el mismo ID no se crea dos veces.
  const sinDuplicar = TIENDAS_PRESERVAN_EXTERNAL_ID.has(resolvedStoreId);
  const idCliente = sinDuplicar ? idDeCliente(externalId, notes) : null;
  const resolvedExternalId = sinDuplicar ? idCliente : externalId || notes;

  const campos = {
    id: true,
    orderNumber: true,
    qrCode: true,
    status: true,
    createdAt: true,
    storeId: true,
    subStoreName: true,
  } as const;

  // ── Despacho automático (Senby): RECEIVED → Now → IN_TRANSIT ──
  const despachar = async (
    order: { id: string; orderNumber: string; storeId: string; subStoreName: string | null; createdAt: Date },
    reintento: boolean,
  ) => {
    if (!vaANowAutomatico(order)) return;
    try {
      const auto = await despachoAutomaticoNow([order.id], "auto-now", { reintento });
      if (auto.errores.length > 0) {
        console.warn(
          "[API v1] Now rechazó el pedido, queda RECEIVED:",
          order.orderNumber,
          auto.errores[0].error,
        );
      }
    } catch (autoErr) {
      // El pedido ya quedó creado: no fallar la respuesta a Senby por esto
      console.error("[API v1] Error en despacho automático:", order.orderNumber, autoErr);
    }
  };

  try {
    const { pedido, duplicado } = await registrarPedidoApi(idCliente, {
      buscarActivo: (id) =>
        prisma.order.findFirst({
          where: { storeId: resolvedStoreId, externalId: id, status: { not: "CANCELLED" } },
          orderBy: { createdAt: "asc" },
          select: campos,
        }),
      crear: async () => {
        const order = await createOrder({
          storeId: resolvedStoreId,
          platform: "MANUAL",
          customerName,
          customerPhone,
          customerEmail,
          addressStreet: resolvedStreet,
          addressComuna: resolvedComuna,
          addressRegion: resolvedRegion,
          addressNotes: addressNotes || undefined,
          bultos: bultos ?? 1,
          sourceId: undefined, // ← siempre null para Senby
          // Se guarda al crear (antes del despacho) para que el webhook a Senby lleve su ID
          externalId: resolvedExternalId ? String(resolvedExternalId) : undefined,
          // CAMBIO y RETIRO están reservados al formulario de SendFlow: definen
          // tarifa fija en Facturación y no se pueden fijar desde la API
          subStoreName:
            subStoreName && !["CAMBIO", "RETIRO"].includes(String(subStoreName).toUpperCase())
              ? subStoreName
              : undefined,
          createdBy: "api",
        });
        await despachar(order, false);
        return order;
      },
      reintentarDespacho: (order) => despachar(order, true),
    });

    if (duplicado) {
      console.log("[API v1] Pedido repetido, se devuelve el existente:", pedido.orderNumber);
    }
    const actual = await prisma.order.findUnique({
      where: { id: pedido.id },
      select: { status: true },
    });

    return NextResponse.json(
      {
        ok: true,
        duplicated: duplicado,
        data: {
          id: pedido.id,
          orderNumber: pedido.orderNumber,
          qrCode: pedido.qrCode,
          status: actual?.status ?? pedido.status,
          // ── Sin labelUrl — Senby usa sus propias etiquetas ──
          createdAt: pedido.createdAt,
        },
      },
      { status: 201 },
    );
  } catch (err: any) {
    console.error("[API v1] Error creando pedido:", err);
    return NextResponse.json(
      { ok: false, error: err.message ?? "Error interno" },
      { status: 500 },
    );
  }
}

export async function GET(req: NextRequest) {
  const apiKey = await verifyApiKey(req);
  if (!apiKey)
    return NextResponse.json(
      { ok: false, error: "API Key inválida o no enviada" },
      { status: 401 },
    );

  const searchParams = req.nextUrl.searchParams;
  const status = searchParams.get("status") ?? undefined;
  const date = searchParams.get("date") ?? undefined;
  const externalId = searchParams.get("externalId") ?? undefined;
  const subStoreName = searchParams.get("subStoreName") ?? undefined;
  const dateFrom = searchParams.get("dateFrom") ?? undefined;
  const dateTo = searchParams.get("dateTo") ?? undefined;
  const page = Number(searchParams.get("page") ?? 1);
  const pageSize = Math.min(Number(searchParams.get("pageSize") ?? 20), 100);
  const skip = (page - 1) * pageSize;

  const where: any = {};
  if (apiKey.storeId) where.storeId = apiKey.storeId;
  if (status) where.status = status;
  if (externalId) where.externalId = externalId; // ← buscar por externalId real
  if (subStoreName) where.subStoreName = subStoreName;

  if (date) {
    const d = new Date(date);
    where.createdAt = {
      gte: new Date(d.setHours(0, 0, 0, 0)),
      lte: new Date(d.setHours(23, 59, 59, 999)),
    };
  } else if (dateFrom || dateTo) {
    where.createdAt = {
      ...(dateFrom && { gte: new Date(dateFrom) }),
      ...(dateTo && { lte: new Date(dateTo + "T23:59:59") }),
    };
  }

  const [items, total] = await Promise.all([
    prisma.order.findMany({
      where,
      skip,
      take: pageSize,
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        orderNumber: true,
        externalId: true,
        sourceId: true,
        subStoreName: true,
        status: true,
        customerName: true,
        customerPhone: true,
        addressStreet: true,
        addressComuna: true,
        addressRegion: true,
        bultos: true,
        createdAt: true,
        receivedAt: true,
        inTransitAt: true,
        deliveredAt: true,
        store: { select: { name: true } },
      },
    }),
    prisma.order.count({ where }),
  ]);

  return NextResponse.json({
    ok: true,
    data: {
      items: items.map((o) => ({
        ...o,
        storeName: o.store.name,
        sourceId: null, // ← siempre null para Senby
        externalId: o.externalId, // ← ID de Senby
      })),
      total,
      page,
      pageSize,
      totalPages: Math.ceil(total / pageSize),
    },
  });
}
