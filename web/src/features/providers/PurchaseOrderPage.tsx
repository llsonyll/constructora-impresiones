import { useEffect, useMemo, useRef, useState } from 'react'
import { rankBy, withCode } from '@/lib/search'
import { useProductMatcher } from '@/hooks/use-product-search'
import { FileText, ScanBarcode } from 'lucide-react'
import { toast } from 'sonner'
import { useQueryClient } from '@tanstack/react-query'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import PageHeader from '@/components/PageHeader'
import BarcodeScanner from '@/components/BarcodeScanner'
import { IGV_RATE, money, round2 } from '@/lib/format'
import { type CostEntry, type InventoryProduct, useCostHistory, useInventory } from '@/features/inventory/api'
import QuickCreateSheet from '@/features/inventory/QuickCreateSheet'
import {
  fetchReceiptLines, friendlyPoError, isOpenPo, type PoDraft, poLabel, type ReceiptLine, STATUS_LABEL, STATUS_STYLE, useDeletePurchaseOrder,
  usePurchaseOrder, useProviderList, useReceivePurchaseOrder, useSavePurchaseOrder, useSetPoStatus, useUpdateInvoiceRef, whatsappUrl,
} from './api'
import ReceiptSummary from './ReceiptSummary'
import SendOrderSheet, { type SendKind } from './SendOrderSheet'
import { fetchNeedsByIds, linkNeedsToOrder, needKeys } from '@/features/needs/api'
import { boardKeys, linkCardToOrder } from '@/features/board/api'

// Arriba: abajo está la barra de acciones de la orden.
const flashMsg = (text: string) => toast(text, { id: 'orden', position: 'top-center' })

/**
 * auto: el costo es el propuesto (último costo), no uno escrito; se convierte si se cambia "incluyen IGV".
 * unit_cost vacío = sin costo: la orden se guarda y se envía así (para pedir precios); para recibir hace falta.
 */
interface Line { key: string; product_id: string; qty: string; unit_cost: string; auto?: boolean }
interface Form { provider_id: string; invoice_ref: string; note: string; costs_include_igv: boolean; lines: Line[] }

const num = (s: string) => Number(s.replace(',', '.'))
const valid = (s: string) => s.trim() !== '' && !Number.isNaN(num(s))
const blank = (s: string) => s.trim() === ''
const fmtQty = (n: number) => String(Number(n.toFixed(3)))
const LOW_MARGIN = 0.15
let keySeq = 0
const newKey = () => `l${++keySeq}`

/** Costo que se propone al agregar un producto: el último costo (con IGV), pasado a sin IGV si la orden lo pide. */
function defaultCost(p: InventoryProduct, includeIgv: boolean) {
  if (p.cost == null) return ''
  return String(includeIgv ? p.cost : round4(p.cost / (1 + IGV_RATE)))
}
const round4 = (n: number) => Math.round(n * 10000) / 10000

export default function PurchaseOrderPage() {
  const { id: routeId } = useParams()
  const isNew = routeId === 'nueva'
  const [params] = useSearchParams()
  const navigate = useNavigate()
  // Orden nueva armada desde otra pantalla (Surtido): productos y cantidades; el costo es el último de cada uno.
  const prefill = (useLocation().state as { prefill?: { product_id: string; qty: number }[] } | null)?.prefill
  const qc = useQueryClient()
  // Faltantes con los que se arma esta orden (?faltantes=1,2,3 desde Proveedores → Faltantes): al guardarla quedan enlazados.
  const needIds = useMemo(() => (isNew ? (params.get('faltantes') ?? '').split(',').map(Number).filter(n => n > 0) : []),
                          [isNew, params])
  // Tarjeta «Orden de compra» del tablero (?tarjeta=…): al guardar la orden queda enlazada y se cierra al enviarla.
  const cardId = isNew ? params.get('tarjeta') : null

  const { data: order, isLoading, error: loadError } = usePurchaseOrder(isNew ? undefined : routeId)
  const { data: products = [] } = useInventory()
  const { data: providers = [] } = useProviderList()
  const save = useSavePurchaseOrder()
  const setStatus = useSetPoStatus()
  const receive = useReceivePurchaseOrder()
  const remove = useDeletePurchaseOrder()
  const updateRef = useUpdateInvoiceRef()

  const [form, setForm] = useState<Form | null>(null)
  const [savedSnapshot, setSavedSnapshot] = useState('')
  const [query, setQuery] = useState('')
  const [scanning, setScanning] = useState(false)
  const [creating, setCreating] = useState<{ barcode?: string; name?: string } | null>(null)
  const [receipt, setReceipt] = useState<ReceiptLine[] | null>(null)
  // El resumen se abrió otra vez desde una orden ya recibida (no recién recibida).
  const [reopened, setReopened] = useState(false)
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState('')
  // Tras intentar recibir con costos vacíos, se marcan en rojo.
  const [priceCheck, setPriceCheck] = useState(false)
  // Hoja "Pedir precios" / "Enviar pedido" abierta (con el id de la orden ya guardada).
  const [sending, setSending] = useState<{ kind: SendKind; id: string } | null>(null)
  const searchRef = useRef<HTMLInputElement>(null)

  // Carga inicial del formulario (una sola vez por orden; los refetch no pisan lo que se está editando).
  const loadedFor = useRef<string | null>(null)
  useEffect(() => {
    const key = isNew ? 'nueva' : order?.id
    if (!key || loadedFor.current === key) return
    if (isNew && prefill?.length && !products.length) return   // espera el catálogo para proponer los costos
    loadedFor.current = key
    const f: Form = isNew
      ? {
          provider_id: params.get('proveedor') ?? '', invoice_ref: '', note: '', costs_include_igv: true,
          // Desde Surtido llega la lista de lo que se quiere pedir: los costos se escriben cuando el proveedor da precios.
          lines: (prefill ?? []).map(i => ({ key: newKey(), product_id: i.product_id, qty: fmtQty(i.qty), unit_cost: '' })),
        }
      : {
          provider_id: order!.provider_id, invoice_ref: order!.invoice_ref ?? '', note: order!.note ?? '',
          costs_include_igv: order!.costs_include_igv,
          lines: order!.items.map(i => ({ key: newKey(), product_id: i.product_id, qty: fmtQty(i.qty), unit_cost: i.unit_cost == null ? '' : String(i.unit_cost) })),
        }
    setForm(f); setSavedSnapshot(isNew ? '' : JSON.stringify(strip(f)))
  }, [isNew, order, params, prefill, products])


  // Renglones de los faltantes: su cantidad si está en la unidad del producto; si no (cajas, paquetes…), 1 para revisar.
  const needsLoaded = useRef(false)
  useEffect(() => {
    if (!needIds.length || needsLoaded.current || !form || !products.length) return
    needsLoaded.current = true
    fetchNeedsByIds(needIds).then(needs => {
      const pend = needs.filter(n => n.status === 'pendiente' && n.product_id)
      let review = 0
      setForm(f => {
        if (!f) return f
        const lines = [...f.lines]
        for (const n of pend) {
          const p = products.find(x => x.id === n.product_id)
          if (!p || lines.some(l => l.product_id === p.id)) continue
          const sameUnit = n.qty != null && (!n.unit || n.unit.trim().toLowerCase() === p.unit.toLowerCase())
          if (n.qty != null && !sameUnit) review++
          lines.push({ key: newKey(), product_id: p.id, qty: fmtQty(sameUnit ? n.qty! : 1), unit_cost: defaultCost(p, f.costs_include_igv), auto: true })
        }
        return { ...f, lines }
      })
      flashMsg(`Se agregaron ${pend.length} faltantes${review ? ` · revisa la cantidad de ${review} (venían en otra unidad)` : ''}`)
    }).catch(e => setActionError(friendlyPoError(e)))
  }, [needIds, form, products])

  const status = isNew ? 'borrador' : order?.status ?? 'borrador'
  const editable = isOpenPo(status)
  const dirty = !!form && (isNew ? form.lines.length > 0 || !!form.provider_id && !params.get('proveedor') : JSON.stringify(strip(form)) !== savedSnapshot)

  useEffect(() => {
    if (!dirty) return
    const h = (e: BeforeUnloadEvent) => { e.preventDefault() }
    window.addEventListener('beforeunload', h)
    return () => window.removeEventListener('beforeunload', h)
  }, [dirty])

  const byId = useMemo(() => new Map(products.map(p => [p.id, p])), [products])
  // Servicios (impresiones, fotocopias) no se compran ni llevan stock: no se ofrecen en la orden.
  const purchasable = useMemo(() => products.filter(p => p.track_stock), [products])
  // Última compra de cada producto de la orden (proveedor y fecha), del historial de costos.
  const { data: history = [] } = useCostHistory(form?.lines.map(l => l.product_id) ?? [], 5)
  const lastPurchase = useMemo(() => {
    const m = new Map<string, CostEntry>()
    for (const h of history) if (h.source === 'compra' && h.po_id !== routeId && !m.has(h.product_id)) m.set(h.product_id, h)
    return m
  }, [history, routeId])
  const provider = providers.find(p => p.id === form?.provider_id)

  const textScore = useProductMatcher(query)
  const results = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (q.length < 2) return []
    const byCode = withCode(query, textScore)
    return rankBy(purchasable, p => byCode(p) || (p.barcode?.includes(q) ? 1 : 0)).slice(0, 8)
  }, [purchasable, query, textScore])

  if (!isNew && isLoading) return <p className="p-6 text-tinta-suave">Cargando…</p>
  if (loadError) return <p className="p-6 text-rojo-600">Error: {friendlyPoError(loadError)}</p>
  if (!form) return null

  const update = (patch: Partial<Form>) => setForm(f => f && { ...f, ...patch })
  const updateLine = (key: string, patch: Partial<Line>) =>
    setForm(f => f && { ...f, lines: f.lines.map(l => (l.key === key ? { ...l, ...patch } : l)) })

  /** Los costos propuestos se convierten (con ↔ sin IGV); los escritos a mano se respetan tal cual. */
  function toggleIgv(include: boolean) {
    setForm(f => f && {
      ...f, costs_include_igv: include,
      lines: f.lines.map(l => (l.auto && valid(l.unit_cost)
        ? { ...l, unit_cost: String(round4(include ? num(l.unit_cost) * (1 + IGV_RATE) : num(l.unit_cost) / (1 + IGV_RATE))) }
        : l)),
    })
  }

  function addProduct(p: Pick<InventoryProduct, 'id' | 'name'> & Partial<InventoryProduct>, qty = 1) {
    setForm(f => {
      if (!f) return f
      const existing = f.lines.find(l => l.product_id === p.id)
      if (existing) return { ...f, lines: f.lines.map(l => (l === existing ? { ...l, qty: fmtQty(num(l.qty || '0') + qty) } : l)) }
      const full = byId.get(p.id)
      const cost = full ? defaultCost(full, f.costs_include_igv) : ''
      return { ...f, lines: [...f.lines, { key: newKey(), product_id: p.id, qty: fmtQty(qty), unit_cost: cost, auto: true }] }
    })
    flashMsg(`+${fmtQty(qty)} ${p.name}`)
    setQuery('')
  }

  function handleCode(raw: string) {
    const code = raw.trim()
    if (!code) return
    const hit = purchasable.find(p => p.barcode === code || p.sku.toLowerCase() === code.toLowerCase())
    if (hit) return addProduct(hit)
    if (results.length === 1) return addProduct(results[0])
    if (/^\d{6,}$/.test(code)) setCreating({ barcode: code })
  }

  function addLowStock() {
    if (!form) return
    const inOrder = new Set(form.lines.map(l => l.product_id))
    const low = purchasable.filter(p => p.provider_id === form.provider_id && !inOrder.has(p.id) && p.stock <= p.min_stock)
    if (!low.length) return flashMsg('Ningún producto de este proveedor está bajo el mínimo')
    setForm(f => f && {
      ...f,
      lines: [...f.lines, ...low.map(p => ({
        key: newKey(), product_id: p.id, qty: fmtQty(Math.max(p.min_stock - p.stock, 1)), unit_cost: defaultCost(p, f.costs_include_igv), auto: true,
      }))],
    })
    flashMsg(`Se agregaron ${low.length} productos con stock bajo`)
  }

  const lineSubtotal = (l: Line) => (valid(l.qty) && valid(l.unit_cost) ? round2(num(l.qty) * num(l.unit_cost)) : 0)
  const subtotal = round2(form.lines.reduce((s, l) => s + lineSubtotal(l), 0))
  const total = form.costs_include_igv ? subtotal : round2(subtotal * (1 + IGV_RATE))
  const invalidLines = form.lines.filter(l => !valid(l.qty) || num(l.qty) <= 0 || (!blank(l.unit_cost) && (!valid(l.unit_cost) || num(l.unit_cost) < 0)))
  const unpriced = form.lines.filter(l => blank(l.unit_cost))
  // Con costo de referencia (último costo) para ofrecer "Usar último costo".
  const withRef = unpriced.filter(l => byId.get(l.product_id)?.cost != null)

  function applyLastCosts() {
    setForm(f => f && {
      ...f,
      lines: f.lines.map(l => {
        const p = byId.get(l.product_id)
        return blank(l.unit_cost) && p?.cost != null ? { ...l, unit_cost: defaultCost(p, f.costs_include_igv), auto: true } : l
      }),
    })
  }

  function toDraft(): PoDraft {
    return {
      id: isNew ? undefined : routeId, provider_id: form!.provider_id, invoice_ref: form!.invoice_ref, note: form!.note,
      costs_include_igv: form!.costs_include_igv,
      items: form!.lines.map(l => ({ product_id: l.product_id, qty: num(l.qty), unit_cost: blank(l.unit_cost) ? null : num(l.unit_cost) })),
    }
  }

  /** Guarda si hace falta; devuelve el id de la orden o null si no se pudo. */
  async function persist(): Promise<string | null> {
    setActionError('')
    if (!form!.provider_id) { setActionError('Elige un proveedor.'); return null }
    if (invalidLines.length) { setActionError('Revisa cantidades y costos: hay líneas con datos inválidos.'); return null }
    if (!isNew && !dirty) return routeId!
    try {
      const id = await save.mutateAsync(toDraft())
      setSavedSnapshot(JSON.stringify(strip(form!)))
      if (isNew && needIds.length) {
        await linkNeedsToOrder(needIds, id)
        qc.invalidateQueries({ queryKey: needKeys.all })
      }
      if (isNew && cardId) {
        // La orden ya está guardada: si el enlace falla, solo se avisa.
        await linkCardToOrder(cardId, id).catch(() => flashMsg('La orden se guardó, pero no se pudo enlazar a la tarjeta del tablero'))
        qc.invalidateQueries({ queryKey: boardKeys.all })
      }
      if (isNew) { loadedFor.current = id; navigate(`/proveedores/ordenes/${id}`, { replace: true }) }
      return id
    } catch (e) { setActionError(friendlyPoError(e)); return null }
  }

  async function run(fn: () => Promise<void>) {
    setBusy(true)
    try { await fn() } catch (e) { setActionError(friendlyPoError(e)) } finally { setBusy(false) }
  }

  const onSave = () => run(async () => {
    // Esperando precios y ya están todos: el servidor la pasa a "Precios recibidos" (y al revés si se borra uno).
    const complete = form.lines.length > 0 && unpriced.length === 0
    if (!await persist()) return
    flashMsg(status === 'solicitada' && complete ? 'Precios completos: la orden pasó a «Precios recibidos»'
      : status === 'cotizada' && !complete ? 'Orden guardada · faltan costos: vuelve a «Esperando precios»'
      : 'Orden guardada')
  })

  // PDF para enviar o archivar: guarda antes si hay cambios (la hoja se arma con lo guardado).
  const onPdf = () => run(async () => {
    const id = status === 'recibida' || status === 'cancelada' ? routeId! : await persist()
    if (id) navigate(`/proveedores/ordenes/${id}/pdf`)
  })

  // Pedir precios / enviar pedido: guarda primero (lo que se envía es lo guardado) y abre la hoja de cómo enviarlo.
  const onSend = (kind: SendKind) => run(async () => {
    const id = await persist(); if (id) setSending({ kind, id })
  })

  /** Cambia el estado al enviar; desde borrador se ofrece deshacer (p. ej. si no se llegó a mandar el WhatsApp). */
  async function markSent(kind: SendKind, id: string) {
    const prev = status
    await setStatus.mutateAsync({ id, status: kind === 'precios' ? 'solicitada' : 'enviada' })
    toast(kind === 'precios' ? 'Orden en «Esperando precios»' : 'Orden marcada como «Pedido enviado»', {
      id: 'orden', position: 'top-center',
      action: prev === 'borrador' ? { label: 'Deshacer', onClick: () => setStatus.mutate({ id, status: 'borrador' }) } : undefined,
    })
  }
  const onSentWhatsApp = () => {
    // La hoja se cierra después del toque: un enlace que se saca del documento durante el clic ya no abre WhatsApp.
    const s = sending!; setTimeout(() => setSending(null))
    markSent(s.kind, s.id).catch(e => setActionError(friendlyPoError(e)))
  }
  const onSentPdf = () => run(async () => {
    const s = sending!; setSending(null)
    await markSent(s.kind, s.id)
    navigate(`/proveedores/ordenes/${s.id}/pdf?modo=${s.kind === 'precios' ? 'solicitud' : 'orden'}`)
  })
  const onSentOther = () => run(async () => { const s = sending!; setSending(null); await markSent(s.kind, s.id) })

  const onReceive = () => run(async () => {
    if (!form.lines.length) return setActionError('Agrega al menos un producto.')
    if (unpriced.length) {
      setPriceCheck(true)
      return setActionError(`Faltan los costos de ${unpriced.length} producto${unpriced.length > 1 ? 's' : ''} (en rojo): escríbelos de los precios del proveedor o de la factura antes de recibir.`)
    }
    const units = form.lines.reduce((s, l) => s + (valid(l.qty) ? num(l.qty) : 0), 0)
    if (!confirm(`¿Recibir la mercadería? Entrarán ${fmtQty(units)} unidades de ${form.lines.length} productos al stock y se actualizarán los costos. No se puede deshacer.`)) return
    const id = await persist(); if (!id) return
    setReceipt(await receive.mutateAsync(id)); setReopened(false)
    toast.dismiss()
    window.scrollTo({ top: 0 })
  })

  // Si se cerró el resumen antes de terminar (refresco, corte de internet), se puede volver a él.
  const onReviewReceipt = () => run(async () => {
    setReceipt(await fetchReceiptLines(order!, byId)); setReopened(true)
    toast.dismiss()
    window.scrollTo({ top: 0 })
  })

  const onCancelOrder = () => run(async () => {
    if (!confirm('¿Cancelar esta orden? No mueve stock.')) return
    await setStatus.mutateAsync({ id: routeId!, status: 'cancelada' })
  })

  const onReopen = () => run(async () => { await setStatus.mutateAsync({ id: routeId!, status: 'borrador' }) })

  const onDelete = () => run(async () => {
    if (!confirm('¿Eliminar esta orden definitivamente?')) return
    await remove.mutateAsync(routeId!)
    setSavedSnapshot(JSON.stringify(strip(form)))
    navigate('/proveedores', { replace: true })
  })

  const back = () => { if (!dirty || confirm('Tienes cambios sin guardar. ¿Salir igual?')) navigate(cardId ? '/tablero' : needIds.length ? '/proveedores?tab=faltantes' : '/proveedores') }

  const ref = !isNew && order ? ` (${poLabel(order.number)})` : ''
  const waText = (kind: SendKind) => [
    kind === 'precios'
      ? `Hola${provider?.contact ? ` ${provider.contact}` : ''}, le escribe Ferretería La Constructora. ¿Nos podría pasar precios de lo siguiente?${ref}`
      : `Hola${provider?.contact ? ` ${provider.contact}` : ''}, pedido de Ferretería La Constructora${ref}:`,
    ...form.lines.map(l => { const p = byId.get(l.product_id); return `• ${l.qty} ${p?.unit ?? ''} ${p?.name ?? ''}` }),
    form.note && `Nota: ${form.note}`, 'Gracias.',
  ].filter(Boolean).join('\n')
  const fmtDate = (iso: string) => new Date(iso).toLocaleString('es-PE')
  const shortDate = (iso: string) => new Date(iso).toLocaleDateString('es-PE', { day: '2-digit', month: 'short' })

  return (
    <div className="space-y-3 p-4 pb-[calc(10rem+env(safe-area-inset-bottom))]">
      <PageHeader back={back} backLabel="Proveedores" title={<>
        {isNew ? 'Nueva orden de compra' : order && poLabel(order.number)}
        <span className={`ml-2 rounded px-1.5 align-middle text-xs font-normal ${STATUS_STYLE[status]}`}>{STATUS_LABEL[status]}</span>
        {dirty && <span className="ml-2 align-middle text-xs font-medium text-tinta-2">● sin guardar</span>}
      </>} />

      {receipt ? (
        <ReceiptSummary lines={receipt} reopened={reopened} onDone={() => setReceipt(null)} />
      ) : (
        <>
          {status === 'recibida' && (() => {
            const pendingPrice = form.lines.filter(l => {
              const p = byId.get(l.product_id)
              return p && (p.price == null || (p.cost != null && (p.price - p.cost) / p.price < LOW_MARGIN))
            }).length
            return (
              <div className={`flex flex-wrap items-center gap-2 rounded-lg p-3 text-sm ${pendingPrice ? 'border border-aviso-600 bg-aviso-100 text-aviso-900' : 'bg-tarjeta shadow'}`}>
                <span className="mr-auto">
                  {pendingPrice
                    ? <><b>{pendingPrice}</b> producto{pendingPrice > 1 ? 's' : ''} de esta orden sin precio o con margen menor a {Math.round(LOW_MARGIN * 100)}%.</>
                    : 'Orden recibida.'}
                  {' '}Puedes volver al resumen de la recepción para poner precios de venta y ubicar lo recibido.
                </span>
                <button onClick={onReviewReceipt} disabled={busy}
                        className="min-h-11 rounded bg-marca-solido px-4 text-white disabled:opacity-50">Revisar precios y ubicación</button>
              </div>
            )
          })()}

          {/* Cabecera */}
          <div className="grid gap-3 rounded-lg bg-tarjeta p-3 shadow sm:grid-cols-3">
            <label className="block text-sm sm:col-span-1">
              <span className="mb-1 block text-xs text-tinta-suave">Proveedor</span>
              <select value={form.provider_id} disabled={!editable} onChange={e => update({ provider_id: e.target.value })}
                      className="min-h-11 w-full rounded border px-2 text-base sm:text-sm">
                <option value="">— Elegir —</option>
                {providers.filter(p => p.active || p.id === form.provider_id).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
            <label className="block text-sm">
              <span className="mb-1 block text-xs text-tinta-suave">N° factura / guía</span>
              <input value={form.invoice_ref} onChange={e => update({ invoice_ref: e.target.value })} placeholder="F001-000123"
                     disabled={status === 'cancelada'} className="min-h-11 w-full rounded border px-2 text-base sm:text-sm" />
            </label>
            <label className="block text-sm">
              <span className="mb-1 block text-xs text-tinta-suave">Nota</span>
              <input value={form.note} onChange={e => update({ note: e.target.value })} disabled={!editable}
                     className="min-h-11 w-full rounded border px-2 text-base sm:text-sm" />
            </label>
            <label className="flex min-h-11 items-center gap-2 text-sm sm:col-span-3">
              <input type="checkbox" className="size-5" checked={form.costs_include_igv} disabled={!editable}
                     onChange={e => toggleIgv(e.target.checked)} />
              Los costos de esta orden incluyen IGV
              {!form.costs_include_igv && <span className="text-xs text-tinta-suave">(se sumará 18% al costo del producto)</span>}
            </label>
          </div>

          {/* Agregar productos */}
          {editable && (
            <div className="relative space-y-2">
              <div className="flex gap-2">
                <input ref={searchRef} value={query} onChange={e => setQuery(e.target.value)}
                       onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); handleCode(query) } }}
                       placeholder="Agregar producto: nombre, SKU o código" enterKeyHint="done"
                       className="min-h-11 min-w-0 flex-1 rounded border px-2 text-base" />
                <button onClick={() => setScanning(true)} className="min-h-11 shrink-0 rounded bg-marca-solido px-4 text-white" aria-label="Escanear producto"><ScanBarcode className="mx-auto size-6" /></button>
              </div>
              {query.trim().length >= 2 && (
                <ul className="absolute inset-x-0 top-12 z-10 max-h-80 divide-y overflow-y-auto rounded-lg border bg-elevada shadow-lg">
                  {results.map(p => (
                    <li key={p.id}>
                      <button onClick={() => { addProduct(p); searchRef.current?.focus() }} className="flex w-full items-center gap-2 p-3 text-left hover:bg-relleno">
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm">{p.name}</span>
                          <span className="text-xs text-tinta-suave">{p.sku} · stock {p.stock} {p.unit}{p.cost != null && ` · costo ${money(p.cost)}`}</span>
                        </span>
                      </button>
                    </li>
                  ))}
                  <li>
                    <button onClick={() => setCreating({ name: query.trim() })} className="w-full p-3 text-left text-sm text-marca-800 hover:bg-relleno">
                      + Crear producto «{query.trim()}»
                    </button>
                  </li>
                </ul>
              )}
              {form.provider_id && (
                <button onClick={addLowStock} className="min-h-11 rounded border bg-tarjeta px-3 text-sm">
                  + Agregar los de stock bajo de {provider?.name ?? 'este proveedor'}
                </button>
              )}
            </div>
          )}

          {/* Líneas */}
          <ul className="divide-y rounded-lg bg-tarjeta shadow">
            {form.lines.map(l => {
              const p = byId.get(l.product_id)
              const costWithIgv = valid(l.unit_cost) ? num(l.unit_cost) * (form.costs_include_igv ? 1 : 1 + IGV_RATE) : null
              const m = p?.price && costWithIgv != null ? (p.price - costWithIgv) / p.price : null
              const bad = invalidLines.includes(l)
              const missing = priceCheck && blank(l.unit_cost)
              return (
                <li key={l.key} className="space-y-2 p-3">
                  <div className="flex gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-medium">{p?.name ?? 'Producto'}</div>
                      <div className="text-xs text-tinta-suave">
                        {p?.sku} · stock {p?.stock ?? '—'} {p?.unit}
                        {lastPurchase.has(l.product_id)
                          ? <> · última compra {money(lastPurchase.get(l.product_id)!.cost)}
                              <span className="text-tinta-tenue"> ({lastPurchase.get(l.product_id)!.provider_name ?? '—'}, {new Date(lastPurchase.get(l.product_id)!.created_at).toLocaleDateString('es-PE', { day: '2-digit', month: 'short' })})</span></>
                          : p?.cost != null && <> · costo ref. {money(p.cost)}</>}
                        {p?.price != null
                          ? <> · precio {money(p.price)}{m != null && <span className={m < LOW_MARGIN ? 'font-medium text-rojo-600' : ''}> (margen {Math.round(m * 100)}%)</span>}</>
                          : <span className="font-medium text-tinta-2"> · sin precio</span>}
                      </div>
                    </div>
                    {editable && (
                      <button onClick={() => setForm(f => f && { ...f, lines: f.lines.filter(x => x.key !== l.key) })}
                              className="-mr-2 grid size-11 shrink-0 place-items-center text-tinta-suave" aria-label={`Quitar ${p?.name ?? ''}`}>✕</button>
                    )}
                  </div>
                  <div className="flex flex-wrap items-end gap-2">
                    <label className="text-xs text-tinta-suave">Cantidad
                      <input inputMode="decimal" value={l.qty} disabled={!editable} onChange={e => updateLine(l.key, { qty: e.target.value })}
                             className={`mt-0.5 block min-h-11 w-24 rounded border px-2 text-right text-base tabular-nums ${bad && !(valid(l.qty) && num(l.qty) > 0) ? 'border-rojo-500' : ''}`} />
                    </label>
                    <label className="text-xs text-tinta-suave">Costo unit. {form.costs_include_igv ? '(con IGV)' : '(sin IGV)'}
                      <input inputMode="decimal" value={l.unit_cost} disabled={!editable} placeholder="sin costo"
                             onChange={e => updateLine(l.key, { unit_cost: e.target.value, auto: false })}
                             className={`mt-0.5 block min-h-11 w-28 rounded border px-2 text-right text-base tabular-nums placeholder:text-sm placeholder:text-tinta-suave ${(bad && !blank(l.unit_cost)) || missing ? 'border-rojo-500' : ''}`} />
                    </label>
                    <div className="ml-auto pb-2 text-right text-sm font-medium tabular-nums">{blank(l.unit_cost) ? <span className="font-normal text-tinta-tenue">—</span> : money(lineSubtotal(l))}</div>
                  </div>
                </li>
              )
            })}
            {!form.lines.length && (
              <li className="p-6 text-center text-sm text-tinta-suave">
                {editable ? 'Busca o escanea productos para agregarlos a la orden.' : 'Sin productos'}
              </li>
            )}
          </ul>

          {editable && unpriced.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg bg-marca-50 p-3 text-sm text-marca-900">
              <span className="mr-auto">
                {status === 'solicitada'
                  ? <>Esperando precios{order?.quote_requested_at && ` desde el ${shortDate(order.quote_requested_at)}`}: faltan{' '}
                      <b>{unpriced.length} costo{unpriced.length > 1 ? 's' : ''}</b>. Escríbelos cuando responda el proveedor y guarda;
                      con todos completos la orden pasa a «Precios recibidos». Lo que no te cotice, quítalo de la orden.</>
                  : <>{unpriced.length} producto{unpriced.length > 1 ? 's' : ''} <b>sin costo</b>: puedes pedir precios al proveedor
                      con la lista así y escribir los costos cuando responda. Para recibir hacen falta todos.</>}
              </span>
              {withRef.length > 0 && (
                <button onClick={applyLastCosts} className="min-h-10 rounded border border-marca-700 bg-tarjeta px-3 text-marca-800">
                  Usar último costo ({withRef.length})
                </button>
              )}
            </div>
          )}

          {status === 'solicitada' && dirty && form.lines.length > 0 && unpriced.length === 0 && (
            <p className="rounded-lg bg-marca-50 p-3 text-sm text-marca-900">
              Ya están todos los costos: guarda y la orden pasa a «Precios recibidos».
            </p>
          )}
          {status === 'cotizada' && !dirty && (
            <p className="rounded-lg bg-marca-50 p-3 text-sm text-marca-900">
              Precios recibidos{order?.quoted_at && ` el ${shortDate(order.quoted_at)}`}. Revisa los márgenes; luego envía el pedido,
              o recibe la mercadería si ya la trajeron.
            </p>
          )}

          <dl className="ml-auto max-w-xs space-y-0.5 text-sm">
            {!form.costs_include_igv && <>
              <div className="flex justify-between text-tinta-suave"><dt>Subtotal</dt><dd className="tabular-nums">{money(subtotal)}</dd></div>
              <div className="flex justify-between text-tinta-suave"><dt>IGV (18%)</dt><dd className="tabular-nums">{money(round2(total - subtotal))}</dd></div>
            </>}
            <div className="flex justify-between text-base font-semibold"><dt>Total{unpriced.length > 0 && <span className="text-xs font-normal text-tinta-suave"> (faltan {unpriced.length} costo{unpriced.length > 1 ? 's' : ''})</span>}</dt><dd className="tabular-nums">{money(total)}</dd></div>
          </dl>

          {!isNew && order && (
            <p className="text-xs text-tinta-suave">
              Creada {fmtDate(order.created_at)}
              {order.quote_requested_at && ` · precios pedidos ${fmtDate(order.quote_requested_at)}`}
              {order.quoted_at && ` · precios recibidos ${fmtDate(order.quoted_at)}`}
              {order.ordered_at && ` · pedido enviado ${fmtDate(order.ordered_at)}`}
              {order.received_at && ` · recibida ${fmtDate(order.received_at)}`}
            </p>
          )}
        </>
      )}

      {/* Acciones */}
      {!receipt && (
        <div className="fixed inset-x-main bottom-0 z-20 space-y-2 border-t bg-tarjeta px-safe-3 pt-3 pb-safe-3 shadow">
          {actionError && <p className="text-sm text-rojo-600">{actionError}</p>}
          <div className="flex flex-wrap items-center gap-2">
            <span className="mr-auto text-sm">{form.lines.length} productos · <strong>{money(total)}</strong>
              {unpriced.length > 0 && <span className="font-medium text-tinta-2"> · {unpriced.length} sin costo</span>}</span>
            {form.lines.length > 0 && (!isNew || editable) && (
              <button onClick={onPdf} disabled={busy} className="flex min-h-11 items-center gap-1.5 rounded border px-3 text-sm disabled:opacity-50">
                <FileText className="size-4" />PDF
              </button>
            )}
            {editable && <>
              {(dirty || isNew) && (
                <button onClick={onSave} disabled={busy} className="min-h-11 rounded border px-3 text-sm disabled:opacity-50">Guardar</button>
              )}
              {status === 'borrador' && form.lines.length > 0 && (
                <button onClick={() => onSend('precios')} disabled={busy} className="min-h-11 rounded border px-3 text-sm disabled:opacity-50">Pedir precios</button>
              )}
              {status !== 'enviada' && form.lines.length > 0 && (
                <button onClick={() => onSend('pedido')} disabled={busy}
                        className={`min-h-11 rounded border px-3 text-sm disabled:opacity-50 ${status === 'cotizada' ? 'border-marca-700 text-marca-800' : ''}`}>Enviar pedido</button>
              )}
              <button onClick={onReceive} disabled={busy || !form.lines.length}
                      className="min-h-11 rounded bg-marca-solido px-4 text-sm text-white disabled:opacity-50">
                {receive.isPending ? 'Recibiendo…' : 'Recibir mercadería'}
              </button>
            </>}
            {!isNew && editable && (
              <button onClick={onCancelOrder} disabled={busy} className="min-h-11 px-2 text-sm text-rojo-700 disabled:opacity-50">Cancelar orden</button>
            )}
            {status === 'recibida' && dirty && (
              // Recibida: solo se puede completar el N° de factura/guía.
              <button onClick={() => run(async () => {
                await updateRef.mutateAsync({ id: routeId!, invoice_ref: form.invoice_ref })
                setSavedSnapshot(JSON.stringify(strip(form))); flashMsg('N° de factura guardado')
              })} disabled={busy} className="min-h-11 rounded bg-marca-solido px-4 text-sm text-white disabled:opacity-50">Guardar N° de factura</button>
            )}
            {status === 'cancelada' && <>
              <button onClick={onReopen} disabled={busy} className="min-h-11 rounded border px-3 text-sm">Reabrir</button>
              <button onClick={onDelete} disabled={busy} className="min-h-11 px-2 text-sm text-rojo-700">Eliminar</button>
            </>}
            {status === 'recibida' && <Link to="/inventario" className="flex min-h-11 items-center rounded border px-3 text-sm">Ver inventario</Link>}
          </div>
        </div>
      )}


      {scanning && <BarcodeScanner title="Agregar a la orden" onClose={() => setScanning(false)}
                                   onDetected={c => { setScanning(false); handleCode(c) }} />}

      {sending && (
        <SendOrderSheet kind={sending.kind} providerName={provider?.name}
                        whatsapp={whatsappUrl(provider?.phone ?? null, waText(sending.kind))}
                        onWhatsApp={onSentWhatsApp} onPdf={onSentPdf} onMarkOnly={onSentOther} onClose={() => setSending(null)} />
      )}

      {creating && (
        <QuickCreateSheet initialBarcode={creating.barcode} initialName={creating.name}
                          onClose={() => setCreating(null)}
                          onCreated={p => { setCreating(null); addProduct(p) }} />
      )}
    </div>
  )
}

/** Lo que cuenta para "sin guardar" (sin las claves internas de las líneas). */
function strip(f: Form) {
  return { ...f, lines: f.lines.map(({ product_id, qty, unit_cost }) => ({ product_id, qty, unit_cost })) }
}
