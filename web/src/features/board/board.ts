/**
 * Tablero: tipos y reglas puras (orden, vencidos, filtros, aviso del menú). Sin React ni Supabase, para probarlas
 * con `npm test`. Las fechas son `YYYY-MM-DD` locales (hora de Lima en la tienda), como en la Agenda.
 */

export type CardKind = 'nota' | 'tarea' | 'falta' | 'vuelto' | 'reponer' | 'contar' | 'recibir' | 'cotizar' | 'orden' | 'comprobante'
export type CardStatus = 'pendiente' | 'en_curso' | 'hecho'
export type Visibility = 'equipo' | 'personal'

export const STATUSES: CardStatus[] = ['pendiente', 'en_curso', 'hecho']
export const STATUS_LABEL: Record<CardStatus, string> = { pendiente: 'Pendiente', en_curso: 'En curso', hecho: 'Hecho' }

export interface Card {
  id: string
  kind: CardKind
  title: string
  details: string | null
  status: CardStatus
  visibility: Visibility
  assignee_id: string | null
  urgent: boolean
  due_date: string | null
  person: string | null
  amount: number | null
  product_id: string | null
  qty: number | null
  location_id: number | null
  location_code: string | null
  provider_id: string | null
  provider_name: string | null
  purchase_order_id: string | null
  po_number: number | null
  po_status: string | null
  document_id: string | null
  /** Cotización (COT-000012) o boleta / factura registrada (EB01-125). */
  doc_label: string | null
  doc_type: string | null
  /** Total del comprobante o la cotización (una boleta puede cubrir varias ventas). */
  doc_total: number | null
  /** «Emitir comprobante»: venta, tipo pedido, DNI o RUC, y WhatsApp del cliente. */
  sale_id: string | null
  sale_number: number | null
  sale_total: number | null
  receipt_type: 'boleta' | 'factura' | null
  customer_doc: string | null
  phone: string | null
  need_id: number | null
  need_status: string | null
  need_po_number: number | null
  created_by: string | null
  created_at: string
  done_at: string | null
  done_by: string | null
}

/** Pendiente o en curso, con fecha pasada. */
export const isOverdue = (c: Pick<Card, 'status' | 'due_date'>, today: string) =>
  c.status !== 'hecho' && c.due_date != null && c.due_date < today

/**
 * Orden dentro de una columna. Abiertas: urgentes, luego vencidas, luego por fecha (las sin fecha al final) y las más
 * nuevas primero. Hechas: la última que se terminó arriba.
 */
export function compareCards(a: Card, b: Card, today: string) {
  if (a.status === 'hecho' && b.status === 'hecho') return (b.done_at ?? '').localeCompare(a.done_at ?? '')
  return Number(b.urgent) - Number(a.urgent)
    || Number(isOverdue(b, today)) - Number(isOverdue(a, today))
    || (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999')
    || b.created_at.localeCompare(a.created_at)
}

/** Para quién se muestra: todo, lo mío (asignado a mí o a cualquiera), lo de cualquiera, o lo de una persona. */
export type WhoFilter = 'todos' | 'mias' | 'libres' | `u:${string}`

export interface Filters { who: WhoFilter; kind: CardKind | '' }

export function matches(c: Card, f: Filters, me: string) {
  if (f.kind && c.kind !== f.kind) return false
  switch (f.who) {
    case 'todos': return true
    case 'mias': return c.assignee_id === me || c.assignee_id == null
    case 'libres': return c.assignee_id == null
    default: return c.assignee_id === f.who.slice(2)
  }
}

/** Columnas del tablero ya filtradas y ordenadas. */
export function columns(cards: Card[], f: Filters, me: string, today: string): Record<CardStatus, Card[]> {
  const out: Record<CardStatus, Card[]> = { pendiente: [], en_curso: [], hecho: [] }
  for (const c of cards) if (matches(c, f, me)) out[c.status].push(c)
  for (const s of STATUSES) out[s].sort((a, b) => compareCards(a, b, today))
  return out
}

/** Aviso del menú: lo abierto asignado a mí; rojo si algo es urgente o está vencido. */
export function myAlerts(cards: Card[], me: string, today: string) {
  const mine = cards.filter(c => c.status !== 'hecho' && c.assignee_id === me)
  return { count: mine.length, red: mine.some(c => c.urgent || isOverdue(c, today)) }
}

/** Cantidad sin ceros de más ("2", "1.5"). */
export const fmtQty = (n: number) => String(Number(n.toFixed(3)))
