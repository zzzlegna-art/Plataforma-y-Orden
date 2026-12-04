import type { OrderLineView } from "./selectors";

/** Avance real del pedido, incluidos los seriales internos de los repuestos.
 * No usar OrderView.assigned: anticipa los repuestos aún no asignados.
 * No usar este cálculo para bloquear la confirmación: esta asigna los repuestos. */
export const orderAssignmentProgress = (
  lines: readonly Pick<OrderLineView, "item" | "serializados">[],
) => {
  const total = lines.reduce((sum, line) => sum + line.item.quantity, 0);
  const assigned = lines.reduce(
    (sum, line) => sum + Math.min(line.item.quantity, Math.max(0, line.serializados)),
    0,
  );
  const pending = Math.max(0, total - assigned);
  const percent = total > 0 ? (pending === 0 ? 100 : Math.min(99, Math.floor(assigned / total * 100))) : 0;
  return { total, assigned, pending, percent };
};
