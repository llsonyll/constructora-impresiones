import { useMemo, useState } from 'react'
import { Camera, MapPin, Pencil, StickyNote } from 'lucide-react'
import { money } from '@/lib/format'
import ProductImage from '@/components/ProductImage'
import { friendlyError, type InventoryProduct, useInventory, usePatchProduct } from '@/features/inventory/api'
import ProductEditor, { suggestPrice } from '@/features/inventory/ProductEditor'
import type { ReceiptLine } from './api'
import ReceivedItemSheet from './ReceivedItemSheet'
import { friendlyLocationError, useLocations, useMoveToLocation } from '@/features/locations/api'
import { placementItems } from '@/features/locations/restock'

const LOW_MARGIN = 0.15
const margin = (price: number | null, cost: number) => (price ? (price - cost) / price : null)
const pct = (n: number) => `${Math.round(n * 100)}%`

/**
 * Tras recibir: costo anterior → nuevo y margen con el precio actual. Los que quedan con margen bajo
 * (o sin precio) salen primero, con el campo de precio ya abierto y una sugerencia de costo +35%; en los demás
 * el precio se cambia tocándolo.
 * Cada renglón abre su detalle para anotar dónde se guardó lo recibido, una descripción y la foto.
 */
export default function ReceiptSummary({ lines, onDone, reopened = false }: {
  lines: ReceiptLine[]; onDone: () => void
  /** Abierto otra vez desde una orden ya recibida: el stock y el precio son los de ahora. */
  reopened?: boolean
}) {
  const patch = usePatchProduct()
  const { data: products = [] } = useInventory()
  const byId = useMemo(() => new Map(products.map(p => [p.id, p])), [products])
  const [prices, setPrices] = useState<Record<string, string>>({})
  const [saved, setSaved] = useState<Record<string, number>>({})
  const [error, setError] = useState('')
  // Productos cuya cantidad recibida ya se sumó a una ubicación (para no sumarla dos veces).
  // Reabierto: no se sabe si lo recibido ya se sumó antes del corte; si el producto ya tiene ubicación no se vuelve
  // a ofrecer "+N aquí" (la cantidad se corrige a mano en la ubicación).
  const [placed, setPlaced] = useState<Set<string>>(() => new Set(
    reopened ? lines.filter(l => (byId.get(l.product_id)?.locations.length ?? 0) > 0).map(l => l.product_id) : []))
  const [detail, setDetail] = useState<string | null>(null)
  const [editing, setEditing] = useState<string | null>(null)

  // Ubicar todo lo recibido de una vez (move_to_location, sin origen: solo suma al destino; el stock ya entró).
  const { data: locations = [] } = useLocations()
  const depot = locations.find(l => l.furniture_type === 'deposito' && l.active)
  const move = useMoveToLocation()
  const [placeMsg, setPlaceMsg] = useState<{ text: string; ok: boolean } | null>(null)
  const toPlace = lines.filter(l => !placed.has(l.product_id) && byId.has(l.product_id) && Number(l.qty) > 0)
  async function placeAll(mode: 'principal' | 'deposito') {
    if (!depot) return
    const items = placementItems(toPlace.map(l => ({ product_id: l.product_id, qty: Number(l.qty) })), byId, mode, depot.id)
    setPlaceMsg(null)
    try {
      await move.mutateAsync(items)
      setPlaced(s => new Set([...s, ...items.map(i => i.product_id)]))
      const toDepot = items.filter(i => i.to_location_id === depot.id).length
      setPlaceMsg({ ok: true, text: mode === 'deposito'
        ? `✓ ${items.length} producto${items.length === 1 ? '' : 's'} sumados a ${depot.code}.`
        : `✓ ${items.length - toDepot} sumados a su ubicación principal${toDepot ? ` y ${toDepot} (sin ubicación o con la principal en el depósito) a ${depot.code}` : ''}.` })
    } catch (e) { setPlaceMsg({ ok: false, text: friendlyLocationError(e) }) }
  }

  const priceOf = (l: ReceiptLine) => saved[l.product_id] ?? l.price
  const needsAttention = (l: ReceiptLine) => { const m = margin(priceOf(l), l.new_cost); return m == null || m < LOW_MARGIN }
  const sorted = [...lines].sort((a, b) => Number(needsAttention(b)) - Number(needsAttention(a)))
  const pending = Object.entries(prices).filter(([id, v]) => {
    const n = Number(v.replace(',', '.'))
    return v.trim() !== '' && n > 0 && n !== priceOf(lines.find(l => l.product_id === id)!)
  })

  async function savePrices() {
    setError('')
    for (const [id, v] of pending) {
      const price = Number(v.replace(',', '.'))
      try {
        // Con precio el producto se puede vender: se activa (los recién creados desde la orden estaban inactivos).
        await patch.mutateAsync({ id, price, active: true })
        setSaved(s => ({ ...s, [id]: price }))
        closePrice(id)
      } catch (e) { setError(friendlyError(e)); return }
    }
  }

  const closePrice = (id: string) => setPrices(p => { const n = { ...p }; delete n[id]; return n })

  const attention = lines.filter(needsAttention).length
  const unplaced = lines.filter(l => byId.get(l.product_id)?.locations.length === 0).length
  const detailLine = lines.find(l => l.product_id === detail)
  const detailProduct = detail ? byId.get(detail) : undefined
  const editingProduct = editing ? byId.get(editing) : undefined

  return (
    <div className="space-y-3">
      <div className="rounded-lg bg-listo-50 p-3 text-sm text-listo-900">
        {reopened
          ? <>Revisión de lo recibido en esta orden ({lines.length} producto{lines.length === 1 ? '' : 's'}): stock y precios actuales.</>
          : <>✓ Mercadería recibida: entró el stock de {lines.length} producto{lines.length === 1 ? '' : 's'} y se actualizaron los costos.</>}
        {attention > 0 && <> <strong>{attention}</strong> quedan sin precio o con margen menor a {pct(LOW_MARGIN)}: revísalos abajo.</>}
        {unplaced > 0 && <> <strong>{unplaced}</strong> no tienen ubicación: toca «Ubicar» para anotar dónde los guardaste.</>}
      </div>
      {!reopened && depot && toPlace.length > 1 && (
        <div className="space-y-2 rounded-lg border bg-tarjeta p-3 text-sm">
          <p>¿Dónde guardaste lo que llegó? Suma lo recibido a la cantidad de la ubicación, de toda la orden a la vez:</p>
          <div className="flex flex-wrap gap-2">
            <button onClick={() => placeAll('principal')} disabled={move.isPending}
                    className="min-h-11 flex-1 rounded-lg border border-marca-300 bg-marca-50 px-3 text-marca-900 disabled:opacity-50">
              Cada uno a su ubicación <span className="text-xs">(sin ubicación → {depot.code})</span>
            </button>
            <button onClick={() => placeAll('deposito')} disabled={move.isPending}
                    className="min-h-11 flex-1 rounded-lg border px-3 disabled:opacity-50">Todo al depósito {depot.code}</button>
          </div>
          <p className="text-xs text-tinta-suave">O producto por producto, tocando su ubicación abajo.</p>
        </div>
      )}
      {placeMsg && <p role="status" className={`rounded-lg p-2 text-sm ${placeMsg.ok ? 'bg-listo-50 text-listo-800' : 'bg-rojo-50 text-rojo-700'}`}>{placeMsg.text}</p>}
      <ul className="divide-y rounded-lg bg-tarjeta shadow">
        {sorted.map(l => {
          const price = priceOf(l)
          const m = margin(price, l.new_cost)
          const changed = l.old_cost != null && Math.abs(l.new_cost - l.old_cost) >= 0.005
          const warn = needsAttention(l)
          const sug = suggestPrice(l.new_cost, 0.35)
          const p = byId.get(l.product_id)
          const draft = prices[l.product_id]
          const editingPrice = warn || draft !== undefined
          const draftPrice = Number((draft ?? '').replace(',', '.'))
          const draftMargin = draftPrice > 0 ? margin(draftPrice, l.new_cost) : null
          return (
            <li key={l.product_id} className={`space-y-2 p-3 ${warn ? 'bg-aviso-50' : ''}`}>
              <div className="flex gap-2">
                <button onClick={() => p && setDetail(l.product_id)} disabled={!p} aria-label={`Foto y detalle de ${l.name}`}
                        className="size-12 shrink-0 overflow-hidden rounded-lg">
                  <ProductImage path={p?.image_path} size="sm" className="size-full" />
                </button>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium">{l.name}</div>
                  <div className="text-xs text-tinta-suave">
                    +{Number(l.qty)} {l.unit} · stock {Number(l.stock)} · costo{' '}
                    {changed && <><s>{money(l.old_cost!)}</s> → </>}
                    <span className={changed ? (l.new_cost > l.old_cost! ? 'text-rojo-600' : 'text-listo-700') : ''}>{money(l.new_cost)}</span>
                    {l.old_cost == null && ' (nuevo)'}
                  </div>
                  {p && <PlacementLine product={p} placed={placed.has(l.product_id)} onOpen={() => setDetail(l.product_id)} />}
                </div>
                <div className="text-right text-sm">
                  {editingPrice
                    ? <div className="tabular-nums">{price != null ? money(price) : <span className="text-tinta-tenue">sin precio</span>}</div>
                    : (
                      <button onClick={() => setPrices(s => ({ ...s, [l.product_id]: String(price ?? '') }))}
                              aria-label={`Cambiar precio de ${l.name}`}
                              className="inline-flex min-h-11 items-center gap-1.5 rounded border bg-tarjeta px-2 tabular-nums">
                        {money(price!)}<Pencil className="size-3.5 shrink-0 text-tinta-suave" aria-hidden />
                      </button>
                    )}
                  <div className={`text-xs ${m != null && m >= LOW_MARGIN ? 'text-tinta-suave' : 'font-medium text-rojo-600'}`}>
                    {m != null ? `margen ${pct(m)}` : '—'}
                    {saved[l.product_id] != null && <span className="ml-1 text-listo-700">✓</span>}
                  </div>
                </div>
              </div>
              {editingPrice && (
                <div className="flex flex-wrap items-center gap-2">
                  <input inputMode="decimal" placeholder="Nuevo precio" value={draft ?? ''} autoFocus={!warn}
                         onChange={e => setPrices(p => ({ ...p, [l.product_id]: e.target.value }))}
                         className="min-h-11 w-32 rounded border px-2 text-base tabular-nums" aria-label={`Precio ${l.name}`} />
                  <button onClick={() => setPrices(p => ({ ...p, [l.product_id]: sug.toFixed(2) }))}
                          className="min-h-11 rounded border bg-tarjeta px-3 text-xs">Costo +35% → {money(sug)}</button>
                  {!warn && <button onClick={() => closePrice(l.product_id)} className="min-h-11 px-2 text-xs text-tinta-3 underline">Cancelar</button>}
                  {draftMargin != null && (
                    <span className={`text-xs ${draftMargin < LOW_MARGIN ? 'font-medium text-rojo-600' : 'text-tinta-suave'}`}>margen nuevo {pct(draftMargin)}</span>
                  )}
                </div>
              )}
            </li>
          )
        })}
      </ul>
      {error && <p className="text-sm text-rojo-600">{error}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        {pending.length > 0 && (
          <button onClick={savePrices} disabled={patch.isPending} className="min-h-11 rounded bg-marca-solido px-4 text-sm text-white disabled:opacity-50">
            {patch.isPending ? 'Guardando…' : `Guardar ${pending.length} precio${pending.length === 1 ? '' : 's'}`}
          </button>
        )}
        <button onClick={onDone} className="min-h-11 rounded border bg-tarjeta px-4 text-sm">Listo</button>
      </div>
      {detailLine && detailProduct && (
        <ReceivedItemSheet line={detailLine} product={detailProduct} onClose={() => setDetail(null)}
                           onEdit={() => { setDetail(null); setEditing(detailProduct.id) }}
                           received={{
                             qty: Number(detailLine.qty), placed: placed.has(detailProduct.id),
                             onPlaced: () => setPlaced(s => new Set(s).add(detailProduct.id)),
                           }} />
      )}
      {editingProduct && (
        <ProductEditor product={editingProduct} key={editingProduct.id}
                       onClose={() => setEditing(null)} onSaved={() => setEditing(null)} />
      )}
    </div>
  )
}

/** Ubicaciones (la principal primero) e indicadores de nota y foto; todo abre el detalle del producto. */
function PlacementLine({ product: p, placed, onOpen }: { product: InventoryProduct; placed: boolean; onOpen: () => void }) {
  const none = p.locations.length === 0
  return (
    <button onClick={onOpen}
            className={`mt-1 flex min-h-9 max-w-full items-center gap-1.5 rounded border px-2 text-xs ${none ? 'border-marca-300 bg-marca-50 text-marca-900' : 'bg-tarjeta text-tinta-2'}`}>
      <MapPin className="size-3.5 shrink-0" aria-hidden />
      <span className="truncate">
        {none ? 'Ubicar' : p.locations.map(l => l.code).join(' · ')}
        {placed && <span className="ml-1 text-listo-700">✓</span>}
      </span>
      {p.notes && <StickyNote className="size-3.5 shrink-0 text-tinta-suave" aria-label="Tiene notas" />}
      {!p.image_path && <Camera className="size-3.5 shrink-0 text-tinta-tenue" aria-label="Sin foto" />}
      <span className="shrink-0 text-tinta-suave underline">detalle</span>
    </button>
  )
}
