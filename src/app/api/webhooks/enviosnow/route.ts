export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { idsPorShippingId } from "@/lib/db/ml-shipping";
import { Prisma } from "@prisma/client";
import { estadoDesdeNow } from "@/lib/integrations/enviosnow-estados";
import { pedidosDeEntrega } from "@/lib/services/enviosnow-match.service";
import { checkMLShipmentStatus } from "@/lib/integrations/mercadolibre-status";

const STATUS_PRIORITY: Record<string, number> = {
  PENDING: 0,
  RECEIVED: 1,
  IN_TRANSIT: 2,
  DELIVERED: 3,
  INCIDENT: 4,
  CANCELLED: 5,
};

export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.text();
    console.log("[EnviosNow] Webhook recibido:", rawBody.length, "bytes");
    let body: any;
    try {
      body = JSON.parse(rawBody);
    } catch {
      return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
    }

    let deliveries: any[] = [];
    if (Array.isArray(body)) deliveries = body;
    else if (Array.isArray(body?.data)) deliveries = body.data;
    else if (body?.data && typeof body.data === "object")
      deliveries = [body.data];
    else if (typeof body === "object") deliveries = [body];

    const results: any[] = [];

    for (const delivery of deliveries) {
      const externalId = delivery.externalId ?? delivery.external_id ?? null;
      const nowId = delivery.id ? String(delivery.id) : null;
      const state = delivery.state ?? delivery.status ?? null;

      console.log(
        "[EnviosNow] externalId:",
        externalId,
        "| nowId:",
        nowId,
        "| state:",
        state,
      );

      if ((!externalId && !nowId) || !state) {
        results.push({ status: "skipped_no_id_or_state" });
        continue;
      }

      const newStatus = estadoDesdeNow(state);
      if (!newStatus) {
        console.warn("[EnviosNow] Estado desconocido, se ignora:", state, "| externalId:", externalId);
        results.push({ externalId, nowId, state, status: "unknown_state" });
        continue;
      }

      const extId = String(externalId ?? nowId);
      // Primero por número de pedido; solo si no hay, por el ID de Now (ver enviosnow-match).
      // Puede devolver varios: un pack de ML (varias ventas) es UN solo envío en Now,
      // así que un webhook debe actualizar TODAS las ventas del pack
      const encontrados = await pedidosDeEntrega(
        { externalId: externalId ? String(externalId) : null, nowId },
        (criterio) =>
          prisma.order.findMany({
            where:
              "numeros" in criterio
                ? { orderNumber: { in: criterio.numeros } }
                : { externalId: criterio.externalId },
            select: {
              id: true,
              orderNumber: true,
              status: true,
              platform: true,
              rawPayload: true,
            },
          }),
      );

      // Sumar hermanas del pack que no tengan el ID de Now (por si alguna quedó sin propagar)
      const ordenes = [...encontrados];
      const vistos = new Set(ordenes.map((o) => o.id));
      for (const o of encontrados) {
        const shipId = (o.rawPayload as any)?.shipping?.id;
        if (o.platform !== "MERCADOLIBRE" || !shipId) continue;
        const hermanasIds = await idsPorShippingId(String(shipId), {
          excluir: [...vistos],
        });
        if (hermanasIds.length === 0) continue;
        const hermanas = await prisma.order.findMany({
          where: { id: { in: hermanasIds } },
          select: {
            id: true,
            orderNumber: true,
            status: true,
            platform: true,
            rawPayload: true,
          },
        });
        for (const h of hermanas) {
          vistos.add(h.id);
          ordenes.push(h);
        }
      }

      console.log(
        "[EnviosNow] Pedidos:",
        ordenes.length
          ? ordenes.map((o) => o.orderNumber).join(", ")
          : "NO ENCONTRADO",
        "| extId buscado:",
        extId,
      );

      if (ordenes.length === 0) {
        console.warn("[EnviosNow] NO ENCONTRADO — el pedido no se actualizó:", { externalId, nowId, state });
        results.push({ externalId, nowId, status: "not_found" });
        continue;
      }

      const now = new Date();
      const images = delivery.images ?? [];
      const note =
        delivery.deliveryComment ||
        delivery.commentary ||
        "Actualizado desde Envios Now";
      const receiverName = delivery.receiverName || null;
      const receiverRut =
        delivery.receiverRut && delivery.receiverRut !== "No da rut"
          ? delivery.receiverRut
          : null;
      const evidenceNote =
        [
          receiverName ? `Recibió: ${receiverName}` : null,
          receiverRut ? `RUT: ${receiverRut}` : null,
        ]
          .filter(Boolean)
          .join(" · ") || null;

      for (const order of ordenes) {
        const isDeliveredFromIncident =
          newStatus === "DELIVERED" && order.status === "INCIDENT";
        if (
          !isDeliveredFromIncident &&
          (STATUS_PRIORITY[newStatus] ?? 0) <=
            (STATUS_PRIORITY[order.status] ?? 0)
        ) {
          results.push({
            orderNumber: order.orderNumber,
            status: "skipped",
            reason: "lower_priority",
          });
          continue;
        }

        // ── Flex: esperar que ML confirme la entrega antes de cerrar ──
        if (
          order.platform === "MERCADOLIBRE" &&
          (newStatus === "DELIVERED" || newStatus === "INCIDENT")
        ) {
          const mlCheck = await checkMLShipmentStatus(order.id);
          if (!mlCheck || !mlCheck.isDelivered) {
            await prisma.order.update({
              where: { id: order.id },
              data: {
                pendingNowEvidence: {
                  images,
                  evidenceNote,
                  attemptedStatus: newStatus,
                  receivedFromNowAt: now.toISOString(),
                },
                pendingNowCheckedAt: now,
              },
            });
            console.log(
              "[EnviosNow] ML Flex aún no confirma, esperando:",
              order.orderNumber,
            );
            results.push({
              orderNumber: order.orderNumber,
              status: "waiting_ml_confirmation",
              mlShipmentStatus: mlCheck?.shipmentStatus ?? null,
            });
            continue;
          }
          console.log(
            "[EnviosNow] ML Flex confirma entrega, cerrando:",
            order.orderNumber,
          );
        }

        const esFlexEntregado =
          order.platform === "MERCADOLIBRE" && newStatus === "DELIVERED";
        const previousStatus = order.status;

        await prisma.order.update({
          where: { id: order.id },
          data: {
            status: newStatus as any,
            ...(newStatus === "DELIVERED" && { deliveredAt: now }),
            ...(images?.[0] && { evidencePhoto1: images[0] }),
            ...(images?.[1] && { evidencePhoto2: images[1] }),
            evidenceNote,
            pendingNowEvidence: Prisma.JsonNull,
            pendingNowCheckedAt: null,
            events: {
              create: {
                status: newStatus as any,
                note: `Envios Now · ${note}${receiverName ? ` · Recibió: ${receiverName}` : ""}`,
                createdBy: "enviosnow-webhook",
              },
            },
          },
        });

        if (esFlexEntregado) {
          const current = await prisma.order.findUnique({
            where: { id: order.id },
            select: { mlShippedAt: true, inTransitAt: true },
          });
          if (!current?.mlShippedAt) {
            await prisma.order.update({
              where: { id: order.id },
              data: { mlShippedAt: current?.inTransitAt ?? now },
            });
          }
        }

        try {
          const { notifyWebhooks } =
            await import("@/lib/services/webhook.service");
          await notifyWebhooks(order.id, newStatus, previousStatus);
        } catch (err) {
          console.error("[EnviosNow] Error notificando webhook:", err);
        }

        console.log(
          "[EnviosNow] Actualizado:",
          order.orderNumber,
          "->",
          newStatus,
        );
        results.push({
          orderNumber: order.orderNumber,
          status: "updated",
          newStatus,
        });
      }
    }

    console.log("[EnviosNow] Resultados:", JSON.stringify(results));
    return NextResponse.json({ received: true, results });
  } catch (err) {
    console.error("[EnviosNow] Error:", err);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}
