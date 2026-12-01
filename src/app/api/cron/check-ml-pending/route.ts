export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store"; // nunca usar la caché de datos de Next con APIs externas (ML)
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { Prisma } from "@prisma/client";
import { checkMLShipmentStatus } from "@/lib/integrations/mercadolibre-status";
import { classifyFlex, closeFlexNotDelivered } from "@/lib/services/flex-close.service";
import { notifyWebhooks } from "@/lib/services/webhook.service";
import { noEntregadoSegunML } from "@/lib/services/flex-regla.service";

export async function GET(req: NextRequest) {
  const authHeader = req.headers.get("authorization");
  if (authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }

  const pendientes = await prisma.order.findMany({
    where: {
      platform: "MERCADOLIBRE",
      pendingNowEvidence: { not: Prisma.JsonNull },
      status: { notIn: ["DELIVERED", "CANCELLED"] },
    },
    select: {
      id: true,
      orderNumber: true,
      status: true,
      inTransitAt: true,
      mlShippedAt: true,
      pendingNowEvidence: true,
    },
  });

  console.log(
    `[Cron ML] Revisando ${pendientes.length} pedidos pendientes de confirmación ML`,
  );

  const results = [];

  for (const order of pendientes) {
    const mlCheck = await checkMLShipmentStatus(order.id);
    const now = new Date();

    if (!mlCheck) {
      await prisma.order.update({
        where: { id: order.id },
        data: { pendingNowCheckedAt: now },
      });
      results.push({ orderNumber: order.orderNumber, status: "no_response" });
      continue;
    }

    const flexOutcome = classifyFlex({
      shipmentStatus: mlCheck.shipmentStatus,
      shipmentSubstatus: mlCheck.shipmentSubstatus,
    });

    if (mlCheck.isDelivered) {
      const pending = order.pendingNowEvidence as any;
      await prisma.order.update({
        where: { id: order.id },
        data: {
          status: "DELIVERED",
          deliveredAt: now,
          mlShippedAt: order.mlShippedAt ?? order.inTransitAt ?? now,
          ...(pending?.images?.[0] && { evidencePhoto1: pending.images[0] }),
          ...(pending?.images?.[1] && { evidencePhoto2: pending.images[1] }),
          ...(pending?.evidenceNote && { evidenceNote: pending.evidenceNote }),
          pendingNowEvidence: Prisma.JsonNull,
          pendingNowCheckedAt: now,
          events: {
            create: {
              status: "DELIVERED",
              note: `ML Flex confirmó entrega · ${pending?.evidenceNote ?? ""}`,
              createdBy: "ml-cron-check",
            },
          },
        },
      });
      await notifyWebhooks(order.id, "DELIVERED", order.status).catch((err) =>
        console.error("[Cron ML] Error avisando:", order.orderNumber, err),
      );
      console.log(
        "[Cron ML] Confirmado y cerrado como DELIVERED:",
        order.orderNumber,
      );
      results.push({
        orderNumber: order.orderNumber,
        status: "closed_delivered",
      });
    } else if (flexOutcome === "cancelled" || flexOutcome === "rescheduled") {
      // Flex canceló o reprogramó → en Moovex se cierra como NO ENTREGADO, no como
      // Cancelado ("Cancelado" queda para cancelaciones nuestras o de la tienda).
      // La función compartida además levanta la alerta y avisa por webhook.
      await closeFlexNotDelivered({
        orderId: order.id,
        outcome: flexOutcome,
        source: "ml-cron-check",
        substatus: mlCheck.shipmentSubstatus,
      });
      results.push({
        orderNumber: order.orderNumber,
        status: `closed_incident_${flexOutcome}`,
      });
    } else {
      if (noEntregadoSegunML(mlCheck.shipmentStatus, mlCheck.shipmentSubstatus)) {
        await prisma.order.update({
          where: { id: order.id },
          data: {
            status: "INCIDENT",
            pendingNowEvidence: Prisma.JsonNull,
            pendingNowCheckedAt: now,
            events: {
              create: {
                status: "INCIDENT",
                note: `ML Flex no pudo entregar · ${mlCheck.shipmentStatus ?? ""} · ${mlCheck.shipmentSubstatus ?? ""}`,
                createdBy: "ml-cron-check",
              },
            },
          },
        });
        await notifyWebhooks(order.id, "INCIDENT", order.status).catch((err) =>
          console.error("[Cron ML] Error avisando:", order.orderNumber, err),
        );
        console.log(
          "[Cron ML] Cerrado como INCIDENT:",
          order.orderNumber,
          "|",
          mlCheck.shipmentStatus,
          mlCheck.shipmentSubstatus,
        );
        results.push({
          orderNumber: order.orderNumber,
          status: "closed_incident",
          mlStatus: mlCheck.shipmentStatus,
        });
      } else {
        await prisma.order.update({
          where: { id: order.id },
          data: { pendingNowCheckedAt: now },
        });
        results.push({
          orderNumber: order.orderNumber,
          status: "still_waiting",
          mlStatus: mlCheck.shipmentStatus,
        });
      }
    }
  }

  return NextResponse.json({ ok: true, checked: pendientes.length, results });
}
