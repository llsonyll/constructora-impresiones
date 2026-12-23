// Una boleta o factura de SOL para varias ventas (el cliente volvió, compró algo más y pide un solo comprobante).
// Las ventas no se juntan en el sistema: solo se suman sus ítems y totales para llenar SOL y registrar el comprobante.
// Puro (sin Supabase ni React): se prueba en variasVentas.test.ts.

/** Tope de ventas por comprobante (el mismo de `register_sol_receipt`). */
export const MAX_VENTAS = 20

interface Item { qty: number; returns_item_id?: number | null; returned_qty?: number }
interface Venta {
  id: string
  number: number | null
  total: number
  sold_at: string
  status: 'completada' | 'anulada'
  items: Item[]
  pending?: boolean
  receipt?: unknown
  returns_sale_id?: string | null
}

/** La venta con los ítems de las otras a continuación (en ese orden) y el total de todas. */
export function juntarVentas<V extends { total: number; items: unknown[] }>(venta: V, otras: readonly V[]): V {
  if (!otras.length) return venta
  return {
    ...venta,
    items: [venta, ...otras].flatMap(v => v.items),
    total: Math.round([venta, ...otras].reduce((s, v) => s + v.total * 100, 0)) / 100,
  }
}

/**
 * Ventas que se pueden sumar al comprobante de `venta`: sincronizadas, vigentes, sin comprobante y sin cambios ni
 * devoluciones (en SOL eso es nota de crédito). Las más recientes primero.
 */
export function ventasParaIncluir<V extends Venta>(ventas: readonly V[], venta: Pick<Venta, 'id'>, incluidas: readonly string[] = []): V[] {
  return ventas
    .filter(v => v.id !== venta.id && !incluidas.includes(v.id) && v.status === 'completada' && !v.pending && !v.receipt
      && v.number != null && v.returns_sale_id == null
      && !v.items.some(i => i.returns_item_id != null || (i.returned_qty ?? 0) > 0))
    .sort((a, b) => b.sold_at.localeCompare(a.sold_at))
}

/** «venta #12», «ventas #12 y #15», «ventas #12, #15 y #18». */
export function etiquetaVentas(numeros: readonly (number | null)[]): string {
  const n = numeros.map(x => `#${x ?? '—'}`)
  return n.length < 2 ? `venta ${n[0] ?? ''}`.trim() : `ventas ${n.slice(0, -1).join(', ')} y ${n[n.length - 1]}`
}
