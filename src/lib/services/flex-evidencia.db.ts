import { prisma } from '@/lib/db/prisma'
import { evidenciaSinCerrar, type InformeNow, type PedidoFlex } from './flex-regla.service'

/** Guarda lo que informó Now en un pedido Flex, sin cambiar su estado. */
export async function guardarEvidenciaFlex(
  pedido: PedidoFlex & { id: string },
  informe: InformeNow,
  createdBy: string,
): Promise<void> {
  const cambio = evidenciaSinCerrar(pedido, informe)
  if (!cambio) return

  await prisma.order.update({
    where: { id: pedido.id },
    data: {
      ...cambio.data,
      ...(cambio.nota && {
        events: { create: { status: pedido.status as any, note: cambio.nota, createdBy } },
      }),
    },
  })
}
