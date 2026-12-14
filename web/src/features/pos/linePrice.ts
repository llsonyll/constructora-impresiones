// Precio de una línea del ticket cambiado solo para esa venta (se cobró distinto al del catálogo).
// Lógica pura, sin React: la usan el ticket (useCart) y sus pruebas.
import { round2 } from '../../lib/format.ts'

interface Line {
  key: string
  product_id: string | null
  unit_price: number
  qty: number
  factor?: number
  returns_item_id?: number
}

/** Misma línea: mismo producto, precio y presentación (factor; sin dato = unidad base). Lo devuelto va aparte. */
export const sameLine = (l: Pick<Line, 'product_id' | 'unit_price' | 'factor' | 'returns_item_id'>,
                         product_id: string, unit_price: number, factor = 1) =>
  l.returns_item_id == null && l.product_id === product_id && l.unit_price === unit_price && (l.factor ?? 1) === factor

/** «2.50», «2,5», «S/ 2.50» → 2.5. Vacío, negativo o no numérico → null. */
export function parsePrice(text: string): number | null {
  const t = text.replace(/s\/\.?/i, '').replace(',', '.').trim()
  if (!t || !/^\d*\.?\d*$/.test(t)) return null
  const n = Number(t)
  return Number.isFinite(n) && n >= 0 ? round2(n) : null
}

/**
 * Cambia el precio unitario (con IGV) de una línea. Lo devuelto no se toca: se devuelve al precio que pagó.
 * Si con el precio nuevo queda igual a otra línea del mismo producto y presentación, se juntan en una.
 */
export function setLinePrice<L extends Line>(lines: L[], key: string, price: number): L[] {
  const line = lines.find(l => l.key === key)
  if (!line || line.returns_item_id != null || !(price >= 0)) return lines
  const unit_price = round2(price)
  const twin = line.product_id != null
    ? lines.find(l => l !== line && sameLine(l, line.product_id!, unit_price, line.factor))
    : undefined
  if (twin) return lines.filter(l => l !== line).map(l => l === twin ? { ...l, qty: round2(l.qty + line.qty) } : l)
  return lines.map(l => l === line ? { ...l, unit_price } : l)
}

/**
 * Precio del catálogo para la línea: el del producto en su unidad base o el de la presentación (docena, ciento…).
 * null si no se sabe (ítem libre, presentación que ya no existe).
 */
export function listPrice(p: { price: number; presentations?: { qty: number; price: number }[] } | undefined,
                          factor = 1): number | null {
  if (!p) return null
  if (factor === 1) return p.price
  return p.presentations?.find(x => x.qty === factor)?.price ?? null
}
