import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Undo2 } from 'lucide-react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useQueryClient } from '@tanstack/react-query'
import FilterBar from '@/components/FilterBar'
import PageHeader from '@/components/PageHeader'
import { localDb } from '@/db/local'
import { useAuth } from '@/features/auth/AuthProvider'
import CajaIcon from '@/components/CajaIcon'
import { CAJAS, CAJA_LABEL, CAJA_THEME, saveCajaPref } from '@/lib/caja'
import { money } from '@/lib/format'
import type { Caja, PaymentMethod, Shift } from '@/types/domain'
import {
  type DaySale, FREE_ITEM, NO_CATEGORY, PAYMENT_LABEL, SHIFT_LABEL, dayRange, isChange, salesKeys, todayLocal,
  useCashierNames, useDaySales, useVoidSale,
} from './api'
import { useCarts } from '@/features/pos/useCart'
import ReturnSheet from '@/features/pos/ReturnSheet'
import { remaining, withinReturnWindow } from '@/features/pos/returns'
import { Breakdown, CajaByShift, CajaCard, byCategory, cajaShiftMatrix } from './summary'
import SaleNoteSheet from '@/features/documents/SaleNoteSheet'
import SolReceiptSheet from '@/features/documents/SolReceiptSheet'
import { etiquetaVentas } from '@/features/documents/variasVentas'
import { RECEIPT_LABEL, receiptNumber, type ReceiptType } from '@/features/documents/api'
import { chip, chipSelect, segmentIdle } from '@/lib/chip'
import { cn } from '@/lib/utils'
import { useTicketera } from '@/features/ticketera/TicketeraProvider'
import Imprimir from '@/features/ticketera/Imprimir'
import { impresionVenta } from '@/features/ticketera/desde'
import { useReceiptCards } from '@/features/board/api'
import { RECEIPT_KIND_LABEL } from '@/features/board/comprobante'

const time = (iso: string) => new Date(iso).toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
const RECEIPT_FILTER = { con: 'Con boleta o factura', sin: 'Sin boleta ni factura' } as const
type Vista = 'ventas' | 'cuentas'

/** Suma por medio de pago, de mayor a menor (para cuadrar las dos cajas juntas). */
function byMethod(sales: DaySale[]): [string, number][] {
  const m = new Map<PaymentMethod, number>()
  for (const v of sales) m.set(v.payment_method, (m.get(v.payment_method) ?? 0) + v.total)
  return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => [PAYMENT_LABEL[k], v])
}

/** Las otras ventas que cubre su mismo comprobante. */
const otrasVentas = (s: DaySale) => (s.receipt?.sales ?? []).filter(v => v.id !== s.id).map(v => v.number)
/** « · con #1235» si el comprobante cubre más ventas. */
const conOtras = (s: DaySale) => { const o = otrasVentas(s); return o.length ? ` · con ${o.map(n => `#${n}`).join(', ')}` : '' }

/**
 * Ventas del día en dos pestañas: *Ventas* (la lista, lo que se usa durante el turno: detalle, comprobante, cambio,
 * anulación) y *Cuentas* (totales por caja, medio de pago, turno y categoría, para cuadrar).
 */
export default function TodayPage() {
  const { profile } = useAuth()
  const isAdmin = profile?.role === 'admin'
  const [day, setDay] = useState(todayLocal)
  const [caja, setCaja] = useState<Caja | ''>('')
  const [shift, setShift] = useState<Shift | ''>('')
  const [method, setMethod] = useState<PaymentMethod | ''>('')
  const [cashier, setCashier] = useState('')
  const [showVoided, setShowVoided] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  const [receiptFilter, setReceiptFilter] = useState<'' | 'con' | 'sin'>('')
  const [noteFor, setNoteFor] = useState<DaySale | null>(null)
  const [receiptFor, setReceiptFor] = useState<{ sale: DaySale; tipo?: ReceiptType } | null>(null)
  const [returnFor, setReturnFor] = useState<DaySale | null>(null)
  // La pestaña va en la URL (#/hoy?vista=cuentas): al recargar o volver atrás se queda en la misma.
  const [params, setParams] = useSearchParams()
  const vista: Vista = params.get('vista') === 'cuentas' ? 'cuentas' : 'ventas'
  const setVista = (v: Vista) => setParams(p => { const n = new URLSearchParams(p); if (v === 'ventas') n.delete('vista'); else n.set('vista', v); return n }, { replace: true })
  const navigate = useNavigate()
  const carts = useCarts()
  const ticketera = useTicketera()
  // Ventas con boleta o factura pedida en caja (tarjeta «Emitir comprobante» del tablero).
  const receiptCards = useReceiptCards()

  const qc = useQueryClient()
  const { data: synced = [], isLoading, error } = useDaySales(day)
  const { data: names = {} } = useCashierNames()
  const voidSale = useVoidSale(day)
  const [voidError, setVoidError] = useState('')

  // Ventas que siguen en la cola del equipo (sin internet o sincronizando): también cuentan para el día.
  const outbox = useLiveQuery(() => localDb.outbox.toArray(), [], [])
  const products = useLiveQuery(() => localDb.products.toArray(), [], [])
  const categories = useLiveQuery(() => localDb.categories.toArray(), [], [])
  // Al vaciarse la cola, las ventas ya están en el servidor: recargar.
  useEffect(() => { void qc.invalidateQueries({ queryKey: salesKeys.day(day) }) }, [outbox.length, day, qc])

  const sales = useMemo(() => {
    const { from, to } = dayRange(day)
    const ids = new Set(synced.map(s => s.id))
    const catName = new Map(categories.map(c => [c.id, c.name]))
    const prodCat = new Map(products.map(p => [p.id, p.category_id != null ? catName.get(p.category_id) : undefined]))
    const pending: DaySale[] = outbox
      .filter(s => !ids.has(s.id) && s.sold_at >= from && s.sold_at < to)
      .map(s => ({
        id: s.id, number: null, cashier_id: profile?.id ?? null, caja: s.caja ?? 'ferreteria', shift: s.shift, payment_method: s.payment_method,
        total: s.total, status: 'completada', sold_at: s.sold_at, customer_name: s.customer_name ?? null, customer_doc: s.customer_doc ?? null,
        note: s.note ?? null, pending: true, receipt_request: s.receipt_request,
        items: s.items.map(i => ({
          description: i.description, qty: i.qty, unit_price: i.unit_price, subtotal: Math.round(i.qty * i.unit_price * 100) / 100,
          category: i.product_id == null ? FREE_ITEM : prodCat.get(i.product_id) ?? NO_CATEGORY,
          returns_item_id: i.returns_item_id ?? null,
        })),
      }))
    return [...pending, ...synced].sort((a, b) => b.sold_at.localeCompare(a.sold_at))
  }, [synced, outbox, products, categories, day, profile?.id])

  // Cuentas: todas las ventas vigentes de la caja elegida (los filtros de la lista no las cambian).
  const delDia = sales.filter(s => !caja || s.caja === caja)
  const cuentas = delDia.filter(s => s.status === 'completada')
  const total = cuentas.reduce((s, v) => s + v.total, 0)
  const matrix = cajaShiftMatrix(cuentas)
  const pendingCount = cuentas.filter(v => v.pending).length
  const voidedCount = delDia.length - cuentas.length

  // Lista: además, los filtros de turno, medio de pago, cajero y comprobante.
  const filtered = delDia.filter(s => (!shift || s.shift === shift) && (!method || s.payment_method === method)
    && (!cashier || s.cashier_id === cashier) && (!receiptFilter || (receiptFilter === 'con') === !!s.receipt))
  const valid = filtered.filter(s => s.status === 'completada')
  const voided = filtered.filter(s => s.status === 'anulada')
  const listed = showVoided ? filtered : valid
  const listedTotal = valid.reduce((s, v) => s + v.total, 0)
  const filtersOn = !!(shift || method || cashier || receiptFilter)
  const cashiers = [...new Set(sales.map(s => s.cashier_id).filter((x): x is string => !!x))]
  const isToday = day === todayLocal()
  const porCajero = isAdmin && cashiers.length > 1
  const byCashier = (list: DaySale[]): [string, number][] => {
    const m = new Map<string, number>()
    for (const v of list) { const k = v.cashier_id ? names[v.cashier_id] ?? 'Cajero' : 'Sin cajero'; m.set(k, (m.get(k) ?? 0) + v.total) }
    return [...m.entries()].sort((x, y) => y[1] - x[1])
  }

  async function onVoid(s: DaySale) {
    const otras = otrasVentas(s)
    const sol = s.receipt && `\n\nTiene la ${RECEIPT_LABEL[s.receipt.type].toLowerCase()} ${receiptNumber(s.receipt)} emitida en SOL: ` +
      (otras.length
        ? `también cubre la${otras.length > 1 ? 's' : ''} ${etiquetaVentas(otras)}. En SOL corresponde una nota de crédito solo por esta venta; no la des de baja completa.`
        : 'anúlala también en SOL (comunicación de baja o nota de crédito).')
    const msg = isChange(s)
      ? `¿Anular el cambio #${s.number} (${money(s.total)})? Se deshace: lo devuelto vuelve a quedar vendido y lo que se llevó vuelve al stock.`
      : `¿Anular la venta #${s.number} por ${money(s.total)}? Se repone el stock de los productos.${sol || ''}`
    if (!confirm(msg)) return
    setVoidError('')
    try { await voidSale.mutateAsync(s.id) } catch (e) { setVoidError((e as Error).message) }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-3 p-3 md:p-4">
      <PageHeader title={isToday ? 'Ventas de hoy' : 'Ventas del día'}>
        <input type="date" value={day} max={todayLocal()} onChange={e => e.target.value && setDay(e.target.value)}
               className="min-h-11 rounded border bg-tarjeta px-2 text-base" aria-label="Día" />
        {!isToday && <button onClick={() => setDay(todayLocal())} className="min-h-11 rounded border bg-tarjeta px-3 text-sm">Hoy</button>}
      </PageHeader>

      <div className="flex flex-wrap gap-2">
        {(['', ...CAJAS] as const).map(c => (
          <button key={c} onClick={() => setCaja(c)} className={chip(caja === c, c ? CAJA_THEME[c].tone : 'marca')}>{c ? <><CajaIcon caja={c} /> {CAJA_LABEL[c]}</> : 'Ambas cajas'}</button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-1 rounded-lg bg-relleno-fuerte p-1" role="tablist" aria-label="Vista">
        <button role="tab" aria-selected={vista === 'ventas'} onClick={() => setVista('ventas')}
                className={cn('min-h-11 rounded-md text-sm font-medium', vista === 'ventas' ? 'bg-elegida text-marca-800 shadow' : segmentIdle)}>
          Ventas <span className="text-xs font-normal text-tinta-suave tabular-nums">{cuentas.length}</span>
        </button>
        <button role="tab" aria-selected={vista === 'cuentas'} onClick={() => setVista('cuentas')}
                className={cn('min-h-11 rounded-md text-sm font-medium', vista === 'cuentas' ? 'bg-elegida text-marca-800 shadow' : segmentIdle)}>
          Cuentas <span className="text-xs font-normal text-tinta-suave tabular-nums">{money(total)}</span>
        </button>
      </div>

      {vista === 'cuentas' ? (
        <>
          <div className="text-sm text-tinta-3">
            Total <strong className="text-lg tabular-nums text-tinta">{money(total)}</strong> · {cuentas.length} venta{cuentas.length === 1 ? '' : 's'}
            {pendingCount > 0 && <span className="font-medium text-tinta-2"> · {pendingCount} por sincronizar</span>}
            {voidedCount > 0 && ` · ${voidedCount} anulada${voidedCount === 1 ? '' : 's'}`}
          </div>
          {isLoading && <p className="text-tinta-suave">Cargando…</p>}
          {error && <p className="text-rojo-600">No se pudieron cargar las ventas: {(error as Error).message}</p>}
          <section className={`grid gap-2 ${caja ? 'sm:grid-cols-2' : 'sm:grid-cols-3'}`}>
            {(caja ? [caja] : CAJAS).map(c => <CajaCard key={c} caja={c} sales={cuentas} />)}
            {caja
              ? <Breakdown title="Por categoría" rows={byCategory(cuentas)} />
              : <Breakdown title="Por medio de pago (ambas cajas)" rows={byMethod(cuentas)} />}
          </section>
          <CajaByShift matrix={matrix} />
          {(!caja || porCajero) && (
            <section className={`grid gap-2 ${!caja && porCajero ? 'sm:grid-cols-2' : ''}`}>
              {!caja && <Breakdown title="Por categoría" rows={byCategory(cuentas)} />}
              {porCajero && <Breakdown title="Por cajero" rows={byCashier(cuentas)} />}
            </section>
          )}
        </>
      ) : (
        <>
        {/* Filtros de la lista (la pestaña Cuentas solo depende de la caja). */}
        <FilterBar summary={[shift && SHIFT_LABEL[shift], method && PAYMENT_LABEL[method],
                             cashier && (names[cashier] ?? 'Cajero'), receiptFilter && RECEIPT_FILTER[receiptFilter],
                             showVoided && 'con anuladas'].filter(Boolean).join(' · ')}
                   onReset={() => { setShift(''); setMethod(''); setCashier(''); setReceiptFilter(''); setShowVoided(false) }}>
          <div className="flex flex-wrap gap-2">
            {(['', 'manana', 'tarde'] as const).map(s => (
              <button key={s} onClick={() => setShift(s)} className={chip(shift === s)}>{s ? SHIFT_LABEL[s] : 'Ambos turnos'}</button>
            ))}
            <select value={method} onChange={e => setMethod(e.target.value as PaymentMethod | '')} aria-label="Medio de pago"
                    className={chipSelect}>
              <option value="">Todo medio de pago</option>
              {Object.entries(PAYMENT_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            <select value={receiptFilter} onChange={e => setReceiptFilter(e.target.value as '' | 'con' | 'sin')} aria-label="Comprobante"
                    className={chipSelect}>
              <option value="">Con y sin comprobante</option>
              {Object.entries(RECEIPT_FILTER).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            {isAdmin && cashiers.length > 1 && (
              <select value={cashier} onChange={e => setCashier(e.target.value)} aria-label="Cajero"
                      className={chipSelect}>
                <option value="">Todos los cajeros</option>
                {cashiers.map(id => <option key={id} value={id}>{names[id] ?? 'Cajero'}</option>)}
              </select>
            )}
            {voided.length > 0 && (
              <label className="flex min-h-11 items-center gap-2 text-sm">
                <input type="checkbox" className="size-5" checked={showVoided} onChange={e => setShowVoided(e.target.checked)} />
                Ver anuladas
              </label>
            )}
          </div>
        </FilterBar>

        <div className="text-sm text-tinta-3">
          {filtersOn ? 'Con estos filtros: ' : ''}<strong className="tabular-nums text-tinta">{money(listedTotal)}</strong>
          {' · '}{valid.length} venta{valid.length === 1 ? '' : 's'}
          {valid.some(v => v.pending) && <span className="font-medium text-tinta-2"> · {valid.filter(v => v.pending).length} por sincronizar</span>}
        </div>
        {isLoading && <p className="text-tinta-suave">Cargando…</p>}
        {error && <p className="text-rojo-600">No se pudieron cargar las ventas: {(error as Error).message}</p>}
        {voidError && <p className="text-rojo-600">No se pudo anular: {voidError}</p>}

        <ul className="divide-y rounded-lg bg-tarjeta shadow">
          {listed.map(s => {
            const isOpen = open === s.id
            const anulada = s.status === 'anulada'
            return (
              <li key={s.id}>
                <button onClick={() => setOpen(isOpen ? null : s.id)} aria-expanded={isOpen}
                        className="flex w-full items-center gap-3 p-3 text-left hover:bg-relleno">
                  <span className="w-12 shrink-0 tabular-nums text-tinta-suave">{time(s.sold_at)}</span>
                  <div className={`min-w-0 flex-1 ${anulada ? 'text-tinta-tenue' : ''}`}>
                    <div className={`truncate text-sm ${anulada ? 'line-through' : ''}`}>{s.items.map(i => `${i.qty}× ${i.description}`).join(', ')}</div>
                    <div className="text-xs text-tinta-suave">
                      {s.number != null ? `#${s.number}` : <span className="font-medium text-tinta-2">⏳ por sincronizar</span>}
                      {' · '}<CajaIcon caja={s.caja} /> {PAYMENT_LABEL[s.payment_method]} · {SHIFT_LABEL[s.shift]}
                      {isAdmin && s.cashier_id && ` · ${names[s.cashier_id] ?? 'Cajero'}`}
                      {s.receipt && <span className="ml-1 whitespace-nowrap rounded bg-relleno-fuerte px-1 text-tinta-2">{RECEIPT_LABEL[s.receipt.type]} {receiptNumber(s.receipt)}{conOtras(s)}</span>}
                      {!s.receipt && !anulada && receiptCards.has(s.id) && (
                        <span className="ml-1 whitespace-nowrap rounded bg-marca-100 px-1 text-marca-800">
                          🧾 {receiptCards.get(s.id)!.receipt_type ? RECEIPT_KIND_LABEL[receiptCards.get(s.id)!.receipt_type!] : 'Comprobante'} por emitir
                        </span>
                      )}
                      {s.pending && s.receipt_request && (
                        <span className="ml-1 whitespace-nowrap rounded bg-marca-100 px-1 text-marca-800">🧾 {RECEIPT_KIND_LABEL[s.receipt_request.receipt_type]} por emitir</span>
                      )}
                      {isChange(s) && <span className="ml-1 whitespace-nowrap rounded bg-rojo-100 px-1 text-rojo-800"><Undo2 className="inline size-3 align-[-0.1em]" /> {s.items.some(i => i.qty > 0) ? 'cambio' : 'devolución'}</span>}
                      {s.items.some(i => (i.returned_qty ?? 0) > 0) && <span className="ml-1 whitespace-nowrap rounded bg-relleno px-1 text-tinta-3">con devolución</span>}
                      {anulada && <span className="ml-1 rounded bg-relleno-fuerte px-1 text-tinta-3">anulada</span>}
                    </div>
                  </div>
                  <span className={`shrink-0 font-semibold tabular-nums ${anulada ? 'text-tinta-tenue line-through' : ''}`}>{money(s.total)}</span>
                </button>
                {isOpen && (
                  <div className="space-y-2 border-t bg-relleno-suave px-3 py-2 text-sm">
                    <table className="w-full">
                      <tbody>
                        {s.items.map((i, n) => (
                          <tr key={n} className={i.qty < 0 ? 'text-rojo-800' : ''}>
                            <td className="py-0.5">
                              {i.qty < 0 && <Undo2 className="mr-1 inline size-3.5 align-[-0.15em]" aria-label="Devuelto" />}{i.description}
                              {(i.returned_qty ?? 0) > 0 && <span className="ml-1 text-xs text-rojo-700">({i.returned_qty} devuelto{i.returned_qty === 1 ? '' : 's'})</span>}
                            </td>
                            <td className="w-24 text-right tabular-nums text-tinta-suave">{i.qty} × {money(i.unit_price)}</td>
                            <td className="w-20 text-right tabular-nums">{money(i.subtotal)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {(s.customer_name || s.note) && <p className="text-tinta-suave">{[s.customer_name, s.note].filter(Boolean).join(' · ')}</p>}
                    <Imprimir impresion={() => impresionVenta(s, ticketera.negocio, s.cashier_id ? names[s.cashier_id] : null)} />
                    {!anulada && (s.pending
                      ? <p className="text-xs text-tinta-suave">La nota de venta y la boleta o factura se pueden registrar cuando la venta se sincronice.</p>
                      : (
                        <div className="flex flex-wrap justify-end gap-2">
                          <div className="mr-auto flex flex-wrap gap-2">
                            <button onClick={() => setNoteFor(s)} className="min-h-11 rounded border bg-tarjeta px-3">Nota de venta</button>
                            {/* Un cambio no va a SOL tal cual: allí es nota de crédito por lo devuelto y boleta por lo nuevo. */}
                            {/* Boleta y factura van por separado: la factura exige cliente y empieza por él. */}
                            {!isChange(s) && (s.receipt ? (
                              <button onClick={() => setReceiptFor({ sale: s })} className="min-h-11 rounded border bg-tarjeta px-3">
                                {RECEIPT_LABEL[s.receipt.type]} {receiptNumber(s.receipt)}{conOtras(s)}
                              </button>
                            ) : (['boleta', 'factura'] as const).map(t => {
                              const pedida = (receiptCards.get(s.id)?.receipt_type ?? null) === t
                              return (
                                <button key={t} onClick={() => setReceiptFor({ sale: s, tipo: t })}
                                        className={`min-h-11 rounded border px-3 ${pedida ? 'border-marca-700 bg-marca-100 text-marca-800' : 'bg-tarjeta'}`}>
                                  {pedida && '🧾 '}{RECEIPT_LABEL[t]} SOL
                                </button>
                              )
                            }))}
                            {withinReturnWindow(s.sold_at) && s.items.some(i => i.qty > 0 && remaining({ qty: i.qty, returned_qty: i.returned_qty ?? 0 }) > 0) && (
                              <button onClick={() => setReturnFor(s)} className="flex min-h-11 items-center gap-1.5 rounded border bg-tarjeta px-3">
                                <Undo2 className="size-4" />Cambio / devolución
                              </button>
                            )}
                          </div>
                          {isChange(s) && (
                            <p className="w-full text-xs text-tinta-suave">
                              Si la venta original tenía boleta o factura, en SOL corresponde una nota de crédito por lo devuelto y,
                              si se llevó otro producto, su boleta o factura.
                            </p>
                          )}
                          {isAdmin && (
                            <button onClick={() => onVoid(s)} disabled={voidSale.isPending}
                                    className="min-h-11 rounded border border-rojo-300 px-3 text-rojo-700 disabled:opacity-50">Anular venta</button>
                          )}
                        </div>
                      ))}
                  </div>
                )}
              </li>
            )
          })}
          {!isLoading && !listed.length && (
            <li className="p-6 text-center text-tinta-suave">{filtersOn ? 'Ninguna venta con estos filtros.' : `No hay ventas ${isToday ? 'hoy' : 'ese día'}.`}</li>
          )}
        </ul>
        </>
      )}
      {noteFor && <SaleNoteSheet sale={noteFor} onClose={() => setNoteFor(null)} />}
      {receiptFor && (
        <SolReceiptSheet sale={receiptFor.sale} tipo={receiptFor.tipo} request={receiptCards.get(receiptFor.sale.id)} onClose={() => setReceiptFor(null)} />
      )}
      {returnFor && (
        <ReturnSheet saleNumber={returnFor.number ?? undefined} current={carts[returnFor.caja].lines}
                     onClose={() => setReturnFor(null)}
                     onAdd={(sale, rl) => {
                       // Lo devuelto pasa al ticket de su caja; en Ventas se agrega lo que se lleva y se cobra.
                       carts[sale.caja].dispatch({ type: 'setReturns', lines: rl })
                       saveCajaPref(sale.caja)
                       setReturnFor(null)
                       navigate('/ventas')
                     }} />
      )}
    </div>
  )
}
