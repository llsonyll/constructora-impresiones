import { createContext, useContext, useEffect, useMemo, useReducer, useState, type ReactNode } from 'react'
import type { Caja, CartLine, Product } from '@/types/domain'
import { round2 } from '@/lib/format'
import type { ReceiptRequest } from '@/features/board/comprobante'
import { sameLine, setLinePrice, setLineTotal } from './linePrice'

type Action =
  | { type: 'addProduct'; product: Product }
  | { type: 'addCustom'; description: string; qty: number; unit_price: number }
  | { type: 'addLine'; product_id: string; description: string; qty: number; unit_price: number; factor?: number }
  | { type: 'setQty'; key: string; qty: number }
  | { type: 'setPrice'; key: string; unit_price: number }
  | { type: 'setTotal'; key: string; total: number }
  | { type: 'undoAdd'; product_id: string; unit_price: number; qty: number; factor?: number }
  | { type: 'remove'; key: string }
  | { type: 'setReturns'; lines: Omit<CartLine, 'key'>[] }
  | { type: 'clear' }

function reducer(state: CartLine[], a: Action): CartLine[] {
  switch (a.type) {
    case 'addProduct': {
      const existing = state.find(l => sameLine(l, a.product.id, a.product.price))
      if (existing) return state.map(l => l === existing ? { ...l, qty: l.qty + 1 } : l)
      return [...state, { key: crypto.randomUUID(), product_id: a.product.id,
        description: a.product.name, qty: 1, unit_price: a.product.price }]
    }
    // Producto con cantidad y precio dados (impresiones del agente, presentaciones): se suma a la línea igual.
    case 'addLine': {
      const existing = state.find(l => sameLine(l, a.product_id, a.unit_price, a.factor))
      if (existing) return state.map(l => l === existing ? { ...l, qty: l.qty + a.qty } : l)
      return [...state, { key: crypto.randomUUID(), product_id: a.product_id, description: a.description, qty: a.qty,
        unit_price: a.unit_price, ...(a.factor != null && a.factor !== 1 ? { factor: a.factor } : {}) }]
    }
    case 'addCustom':
      return [...state, { key: crypto.randomUUID(), product_id: null,
        description: a.description, qty: a.qty, unit_price: a.unit_price }]
    case 'setQty':
      return a.qty <= 0 ? state.filter(l => l.key !== a.key)
                        : state.map(l => l.key === a.key ? { ...l, qty: a.qty } : l)
    // Se cobró a otro precio que el del catálogo: solo esta venta, el catálogo no cambia.
    case 'setPrice': return setLinePrice(state, a.key, a.unit_price)
    // Se cobró un total redondo por la línea (3 por S/ 2.00): el precio por unidad sale de dividir.
    case 'setTotal': return setLineTotal(state, a.key, a.total)
    // "Deshacer" del aviso: resta lo que se acaba de sumar (y quita la línea si queda en 0).
    case 'undoAdd': {
      const line = state.find(l => sameLine(l, a.product_id, a.unit_price, a.factor))
      if (!line) return state
      return line.qty - a.qty <= 0 ? state.filter(l => l !== line)
                                   : state.map(l => l === line ? { ...l, qty: round2(l.qty - a.qty) } : l)
    }
    case 'remove': return state.filter(l => l.key !== a.key)
    // Cambio: reemplaza lo devuelto (de una sola venta) y lo deja al inicio del ticket.
    case 'setReturns':
      return [...a.lines.map(l => ({ ...l, key: crypto.randomUUID() })), ...state.filter(l => l.returns_item_id == null)]
    case 'clear': return []
  }
}

export type CartAction = Action

/** Cotización que se está cobrando en un ticket: al cobrar, la venta queda enlazada a ella (y lleva sus datos de cliente). */
export interface TicketQuote { id: string; label: string; customer_name: string | null; customer_doc: string | null }

export interface Cart {
  lines: CartLine[]; total: number; dispatch: (a: Action) => void
  quote: TicketQuote | null; setQuote: (q: TicketQuote | null) => void
  /** Boleta o factura que el cliente pidió para emitirla después (tarjeta «Emitir comprobante» al sincronizar). */
  receipt: ReceiptRequest | null; setReceipt: (r: ReceiptRequest | null) => void
}

type Tickets = Record<Caja, CartLine[]>
const KEY = 'pos.tickets'
const QUOTES_KEY = 'pos.quotes'
const RECEIPTS_KEY = 'pos.receipts'
const EMPTY: Tickets = { ferreteria: [], copias: [] }
type Quotes = Record<Caja, TicketQuote | null>
type Receipts = Record<Caja, ReceiptRequest | null>

/** Lo guardado por caja en este equipo (cotización enlazada, comprobante pedido). */
function loadPerCaja<T>(key: string): Record<Caja, T | null> {
  try {
    const q = JSON.parse(localStorage.getItem(key) ?? 'null') as Partial<Record<Caja, T | null>> | null
    return { ferreteria: q?.ferreteria ?? null, copias: q?.copias ?? null }
  } catch { return { ferreteria: null, copias: null } }
}
const loadQuotes = () => loadPerCaja<TicketQuote>(QUOTES_KEY)
const loadReceipts = () => loadPerCaja<ReceiptRequest>(RECEIPTS_KEY)

function loadTickets(): Tickets {
  try {
    const t = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Tickets> | null
    return { ferreteria: t?.ferreteria ?? [], copias: t?.copias ?? [] }
  } catch { return EMPTY }
}

function ticketsReducer(state: Tickets, { caja, action }: { caja: Caja; action: Action }): Tickets {
  return { ...state, [caja]: reducer(state[caja], action) }
}

const CartsCtx = createContext<Record<Caja, Cart> | null>(null)

/**
 * Un ticket por caja, compartido por toda la app (el POS y, p. ej., Ubicaciones agregan al mismo) y guardado
 * en este equipo: cambiar de pantalla o recargar no lo pierde.
 */
export function CartsProvider({ children }: { children: ReactNode }) {
  const [tickets, dispatch] = useReducer(ticketsReducer, undefined, loadTickets)
  const [quotes, setQuotes] = useState<Quotes>(loadQuotes)
  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(tickets)) } catch { /* sin almacenamiento */ } }, [tickets])
  useEffect(() => { try { localStorage.setItem(QUOTES_KEY, JSON.stringify(quotes)) } catch { /* sin almacenamiento */ } }, [quotes])
  const [receipts, setReceipts] = useState<Receipts>(loadReceipts)
  useEffect(() => { try { localStorage.setItem(RECEIPTS_KEY, JSON.stringify(receipts)) } catch { /* sin almacenamiento */ } }, [receipts])
  // Ticket vaciado (cobrado o borrado): ya no corresponde a la cotización ni al comprobante pedido.
  useEffect(() => {
    if ((quotes.ferreteria && !tickets.ferreteria.length) || (quotes.copias && !tickets.copias.length))
      setQuotes(q => ({ ferreteria: tickets.ferreteria.length ? q.ferreteria : null, copias: tickets.copias.length ? q.copias : null }))
    if ((receipts.ferreteria && !tickets.ferreteria.length) || (receipts.copias && !tickets.copias.length))
      setReceipts(r => ({ ferreteria: tickets.ferreteria.length ? r.ferreteria : null, copias: tickets.copias.length ? r.copias : null }))
  }, [tickets, quotes, receipts])
  const carts = useMemo(() => {
    const cart = (caja: Caja): Cart => ({
      lines: tickets[caja],
      total: round2(tickets[caja].reduce((s, l) => s + round2(l.qty * l.unit_price), 0)),
      dispatch: action => dispatch({ caja, action }),
      quote: quotes[caja],
      setQuote: q => setQuotes(s => ({ ...s, [caja]: q })),
      receipt: receipts[caja],
      setReceipt: r => setReceipts(s => ({ ...s, [caja]: r })),
    })
    return { ferreteria: cart('ferreteria'), copias: cart('copias') }
  }, [tickets, quotes, receipts])
  return <CartsCtx.Provider value={carts}>{children}</CartsCtx.Provider>
}

export function useCarts() {
  const carts = useContext(CartsCtx)
  if (!carts) throw new Error('useCarts fuera de CartsProvider')
  return carts
}
