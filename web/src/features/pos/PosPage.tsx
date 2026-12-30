import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { BookOpen, FileText, MapPin, Maximize2, Plus, Printer, ReceiptText, ScanBarcode, TriangleAlert, Undo2 } from 'lucide-react'
import { toast } from 'sonner'
import { useLiveQuery } from 'dexie-react-hooks'
import BarcodeScanner from '@/components/BarcodeScanner'
import { localDb } from '@/db/local'
import { useAuth } from '@/features/auth/AuthProvider'
import QuickCreateSheet from '@/features/inventory/QuickCreateSheet'
import PrintJobsPanel from '@/features/print/PrintJobsPanel'
import NewServiceSheet, { type ServicePrefill } from '@/features/print/NewServiceSheet'
import { usePrintAgent } from '@/features/print/usePrintAgent'
import { describirJob } from '@/features/print/core'
import CajaIcon from '@/components/CajaIcon'
import { CAJAS, CAJA_LABEL, CAJA_THEME, bumpUsage, cajaOf, readUsage, useCajaPref } from '@/lib/caja'
import { chip, chipColors, segmentIdle } from '@/lib/chip'
import { normalizeCode } from '@/features/locations/api'
import ProductImage from '@/components/ProductImage'
import { igvBreakdown, money } from '@/lib/format'
import { useOverlay } from '@/lib/overlay'
import { useProductMatcher } from '@/hooks/use-product-search'
import type { Caja, CartLine, Category, PaymentMethod, PendingSale, Product } from '@/types/domain'
import { useCarts } from './useCart'
import SwipeRow from './SwipeRow'
import { checkout } from './checkout'
import { useServerDown } from './sync'
import QtyPad from './QtyPad'
import LinePriceInput, { LineTotalInput } from './LinePriceInput'
import { lineSubtotal, listPrice, parsePrice } from './linePrice'
import QtyInput from './QtyInput'
import PresentationPicker, { type PickedLine } from './PresentationPicker'
import ProductDetailSheet from './ProductDetailSheet'
import ReturnSheet from './ReturnSheet'
import { ticketKind } from './returns'
import { inTicket, overStock, stockWarning } from './stock'
import type { QuoteFromTicket } from '@/features/documents/QuoteEditorPage'
import { useTicketera, type FormatoImpresion } from '@/features/ticketera/TicketeraProvider'
import TicketeraAviso from '@/features/ticketera/TicketeraAviso'
import { impresionVenta, numeroDeVenta } from '@/features/ticketera/desde'
import { describeReceipt, fmtPhone, formOf } from '@/features/board/comprobante'
import ReceiptRequestSheet from './ReceiptRequestSheet'
import Aviso from '@/components/Aviso'
import StockLabel from '@/components/StockLabel'
import { stockLevel } from '@/lib/stockLevel'

const METHODS: { id: PaymentMethod; label: string }[] = [
  { id: 'efectivo', label: 'Efectivo' }, { id: 'yape', label: 'Yape' },
  { id: 'plin', label: 'Plin' }, { id: 'tarjeta', label: 'Tarjeta' },
]

export default function PosPage() {
  const { profile } = useAuth()
  const navigate = useNavigate()
  // Alta de productos desde la caja: por ahora solo admin/almacén (RLS de products igual lo exige).
  const canCreate = profile?.role === 'admin' || profile?.role === 'almacen'
  // Servicios de copias (fotocopia, impresión, otros): también el cajero, vía RPC create_copy_service.
  const canCreateService = profile?.role === 'admin' || profile?.role === 'cajero'
  const isAdmin = profile?.role === 'admin'
  const [query, setQuery] = useState('')
  const [method, setMethod] = useState<PaymentMethod>('efectivo')
  const [customDesc, setCustomDesc] = useState('')
  const [customPrice, setCustomPrice] = useState('')
  const [scanning, setScanning] = useState(false)
  const [creating, setCreating] = useState<{ barcode?: string; name?: string } | null>(null)
  const [ticketOpen, setTicketOpen] = useState(false)
  const [online, setOnline] = useState(navigator.onLine)
  const [paying, setPaying] = useState(false)
  const [printOpen, setPrintOpen] = useState(false)
  const [caja, setCaja] = useCajaPref()
  const [category, setCategory] = useState<number | null>(null)
  // Caja Copias: dos secciones, servicios (fotocopias, impresiones) y librería (artículos con stock).
  const [modulo, setModulo] = useState<'servicios' | 'libreria'>('servicios')
  const [newService, setNewService] = useState<{ prefill: ServicePrefill; fromPanel: boolean } | null>(null)
  const [padFor, setPadFor] = useState<Product | null>(null)
  const [presFor, setPresFor] = useState<Product | null>(null)
  const [detailFor, setDetailFor] = useState<Product | null>(null)
  const [returnOpen, setReturnOpen] = useState(false)
  const [receiptOpen, setReceiptOpen] = useState(false)
  const agent = usePrintAgent()
  const ticketera = useTicketera()
  // Bloqueo síncrono contra el doble toque: el estado `paying` recién se aplica en el siguiente render.
  const payingRef = useRef(false)
  // Un id por ticket: si el cobro se reintenta, se reutiliza y no se duplica la venta.
  const saleIdRef = useRef<Record<Caja, string | null>>({ ferreteria: null, copias: null })
  // Un ticket por caja: se puede atender a alguien en copias sin perder el ticket de ferretería a medias.
  // Viven en CartsProvider: otras pantallas (Ubicaciones) también agregan a ellos.
  const carts = useCarts()
  const { lines, total, dispatch, quote, receipt } = carts[caja]
  // Cambio: el ticket lleva lo que el cliente devuelve (en negativo) y lo que se lleva; se cobra la diferencia.
  const kind = ticketKind(lines)
  const returned = lines.filter(l => l.returns_item_id != null)
  const blockedReturn = kind === 'devolucion' && !isAdmin
  const theme = CAJA_THEME[caja]
  // En el celular el ticket es una hoja a pantalla completa: "atrás" la cierra. En escritorio es una columna fija.
  useOverlay(() => setTicketOpen(false), ticketOpen && !matchMedia('(min-width: 768px)').matches)

  const products = useLiveQuery(() => localDb.products.toArray(), [], [])
  const categories = useLiveQuery(() => localDb.categories.toArray(), [], [] as Category[])
  const catMap = useMemo(() => new Map(categories.map(c => [c.id, c])), [categories])
  const [usage, setUsage] = useState(readUsage)
  const pendingCount = useLiveQuery(() => localDb.outbox.count(), [], 0)
  const errorCount = useLiveQuery(() => localDb.outbox.where('status').equals('error').count(), [], 0)
  const serverDown = useServerDown()

  useEffect(() => {
    const up = () => setOnline(true), down = () => setOnline(false)
    window.addEventListener('online', up); window.addEventListener('offline', down)
    return () => { window.removeEventListener('online', up); window.removeEventListener('offline', down) }
  }, [])
  useEffect(() => { if (!agent.ultimoNuevo) return; const t = setTimeout(agent.descartarAviso, 8000); return () => clearTimeout(t) }, [agent.ultimoNuevo])

  const inCaja = useMemo(() => products.filter(p => cajaOf(p, catMap) === caja), [products, catMap, caja])
  // Categorías de esta caja que tienen productos, en orden alfabético.
  const cajaCats = useMemo(() => {
    const ids = new Set(inCaja.map(p => p.category_id))
    return categories.filter(c => c.caja === caja && ids.has(c.id)).sort((a, b) => a.name.localeCompare(b.name))
  }, [categories, inCaja, caja])
  useEffect(() => { setCategory(null) }, [caja])
  const libreriaId = categories.find(c => c.name === 'Librería')?.id
  const enCopias = caja === 'copias'
  const countLibreria = enCopias ? inCaja.filter(p => p.category_id === libreriaId).length : 0

  // Nombre, marca, SKU, otros nombres y sinónimos ("cintillo" encuentra "AMARRA…"): ver lib/search.ts.
  const textScore = useProductMatcher(query)
  /** Puntaje de búsqueda (0 = no coincide): código exacto primero, luego el texto; "E2-N5" / "e2n5" lista esa ubicación. */
  const scoreOf = (p: Product, q: string) => p.sku.toLowerCase() === q || p.barcode === q ? 100
    : (textScore?.(p) ?? 0)
      || ((/^[a-z]\d/.test(q) && (p.locations?.some(c => { const n = normalizeCode(q); return c === n || c.startsWith(`${n}-`) }) ?? false)) ? 1 : 0)

  // Sin búsqueda: lo más usado en este equipo primero (servicios antes que productos en copias).
  // Al buscar: primero lo que mejor coincide (en el nombre antes que por sinónimo) y, a igual coincidencia, lo más usado.
  const results = useMemo(() => {
    const q = query.trim().toLowerCase()
    // En Copias la sección elige qué se ve; al buscar se busca en toda la caja.
    const pool = enCopias
      ? (q ? inCaja : inCaja.filter(p => (p.category_id === libreriaId) === (modulo === 'libreria')))
      : category == null ? inCaja : inCaja.filter(p => p.category_id === category)
    const found = pool.map(p => ({ p, s: q ? scoreOf(p, q) : 0 })).filter(x => !q || x.s > 0)
    const sorted = found.sort((a, b) => b.s - a.s || (usage[b.p.id] ?? 0) - (usage[a.p.id] ?? 0)
      || Number(a.p.track_stock) - Number(b.p.track_stock) || a.p.name.localeCompare(b.p.name)).map(x => x.p)
    return sorted.slice(0, q || category != null ? 60 : 36)
  }, [inCaja, query, category, usage, enCopias, modulo, libreriaId, textScore])

  // Coincidencias en la otra caja: se ofrecen para cambiar de caja sin perder la búsqueda.
  const otherCaja: Caja = caja === 'ferreteria' ? 'copias' : 'ferreteria'
  const otherMatches = useMemo(() => {
    const q = query.trim().toLowerCase()
    return q.length >= 2 ? products.filter(p => cajaOf(p, catMap) === otherCaja && scoreOf(p, q) > 0).length : 0
  }, [products, catMap, otherCaja, query, textScore])

  const used = (id: string) => { bumpUsage(id); setUsage(readUsage()) }

  /** Agrega al ticket de la caja del producto (si es de la otra caja, cambia a ella y avisa). */
  function add(p: Product, qty = 1) {
    const target = cajaOf(p, catMap)
    const warn = stockWarning(p, inTicket(carts[target].lines, p.id), qty)
    if (qty === 1) carts[target].dispatch({ type: 'addProduct', product: p })
    else carts[target].dispatch({ type: 'addLine', product_id: p.id, description: p.name, qty, unit_price: p.price })
    used(p.id)
    // Un solo aviso a la vez (id fijo): tocar rápido varios productos no apila mensajes.
    const undo = { label: 'Deshacer', onClick: () => carts[target].dispatch({ type: 'undoAdd', product_id: p.id, unit_price: p.price, qty }) }
    if (target !== caja) { setCaja(target); toast.warning(`${p.name} es de ${CAJA_LABEL[target]}: cambiaste a esa caja`, { id: 'pos', action: undo }) }
    else if (warn) toast.warning(warn, { id: 'pos', action: undo })
    else toast(`+${qty} ${p.name}`, { id: 'pos', action: undo })
  }

  /** Unidad y/o presentaciones elegidas (docena, ciento, bolsa…): una línea por cada una. */
  function addPicked(p: Product, picked: PickedLine[]) {
    const target = cajaOf(p, catMap)
    const warn = stockWarning(p, inTicket(carts[target].lines, p.id), picked.reduce((s, l) => s + l.qty * (l.factor ?? 1), 0))
    for (const l of picked) carts[target].dispatch({ type: 'addLine', product_id: p.id, description: l.description, qty: l.qty, unit_price: l.unit_price, factor: l.factor })
    used(p.id)
    const undo = { label: 'Deshacer', onClick: () => { for (const l of picked) carts[target].dispatch({ type: 'undoAdd', product_id: p.id, unit_price: l.unit_price, qty: l.qty, factor: l.factor }) } }
    const text = picked.map(l => `+${l.qty} ${l.label}`).join(', ')
    if (target !== caja) { setCaja(target); toast.warning(`${p.name} es de ${CAJA_LABEL[target]}: cambiaste a esa caja`, { id: 'pos', action: undo }) }
    else if (warn) toast.warning(warn, { id: 'pos', action: undo })
    else toast(`${text} · ${p.name}`, { id: 'pos', action: undo })
  }

  /** Tocar una tarjeta: con presentaciones se elige cuál; los servicios (copias, impresiones) piden cantidad; el resto suma 1. */
  const tap = (p: Product) => (p.presentations?.length ? setPresFor(p) : p.track_stock === false ? setPadFor(p) : add(p))

  const byCode = (code: string) => products.find(p => p.barcode === code || p.sku.toLowerCase() === code.toLowerCase())

  /** Enter en el buscador: un código (lector USB) se procesa; un texto con resultados a la vista no es un código. */
  function onSearchEnter(input: HTMLInputElement) {
    const q = query.trim()
    if (!q) return
    if (byCode(q) || !(results.length || otherMatches)) return handleCode(q)
    // En el celular se cierra el teclado para ver los resultados; en la PC el foco se queda para el lector.
    if (matchMedia('(pointer: coarse)').matches) input.blur()
  }

  /** Código escaneado o tecleado por un lector USB: agrega si existe; si no, ofrece crearlo. */
  function handleCode(code: string) {
    const exact = byCode(code)
    if (exact) { tap(exact); setQuery(''); return }
    if (canCreate && online) setCreating({ barcode: code })
    else {
      setCustomDesc(`Código ${code}`); setTicketOpen(true)
      toast.warning(online ? 'No está en el catálogo: agrégalo como ítem libre' : 'Sin internet: agrégalo como ítem libre', { id: 'pos' })
    }
  }

  async function pay() {
    if (!lines.length || payingRef.current || blockedReturn) return
    payingRef.current = true
    setPaying(true)
    const ids = saleIdRef.current
    ids[caja] ??= crypto.randomUUID()
    try {
      // Ticket cargado desde una cotización: la venta lleva su cliente y queda enlazada a ella.
      const extra = quote ? { quote_id: quote.id, customer_name: quote.customer_name ?? undefined, customer_doc: quote.customer_doc ?? undefined } : {}
      // Boleta o factura pedida para emitir después: sus datos de cliente van en la venta y, al sincronizar, a su tarjeta.
      const withReceipt = !!receipt && kind === 'venta'
      const sale = await checkout(lines, caja, method, withReceipt ? {
        ...extra, receipt_request: receipt,
        customer_name: receipt.customer_name ?? extra.customer_name, customer_doc: receipt.customer_doc ?? extra.customer_doc,
      } : extra, ids[caja]!)
      ids[caja] = null
      dispatch({ type: 'clear' })
      setTicketOpen(false)
      const msg = (kind === 'venta' ? `Venta registrada en ${CAJA_LABEL[caja]}` : kind === 'cambio' ? 'Cambio registrado' : 'Devolución registrada')
        + (withReceipt ? ' · 🧾 comprobante en el Tablero' : '')
      // Con la ticketera imprimiendo sola, solo se informa; si no, el aviso ofrece el ticket (ticketera o PDF).
      const auto = ticketera.activa && !!ticketera.ajustes?.alCobrar
      if (auto) void printSale(sale, true, '80mm')
      toast.success(auto ? `${msg} · 🖨️ ticket a la ticketera` : msg, { id: 'pos', action: auto ? undefined : {
        label: ticketera.formato === 'a4' ? 'Imprimir A4' : 'Ticket', onClick: () => void printSale(sale, false) } })
    } catch {
      toast.error('No se pudo registrar la venta. Intenta de nuevo.', { id: 'pos' })
    } finally {
      payingRef.current = false
      setPaying(false)
    }
  }

  /** Ticket de una venta recién cobrada: espera unos segundos su número (si hay internet) y lo imprime. */
  async function printSale(sale: PendingSale, silencioso: boolean, formato?: FormatoImpresion) {
    const number = await numeroDeVenta(sale.id)
    await ticketera.imprimir({ ...impresionVenta({ ...sale, number }, ticketera.negocio, profile?.full_name), silencioso }, formato)
  }

  /** Quitar una línea (✕ o deslizando): con Deshacer, porque deslizar sin querer es fácil. */
  function removeLine(l: CartLine) {
    dispatch({ type: 'remove', key: l.key })
    const undo = () => l.product_id
      ? dispatch({ type: 'addLine', product_id: l.product_id, description: l.description, qty: l.qty, unit_price: l.unit_price, factor: l.factor })
      : dispatch({ type: 'addCustom', description: l.description, qty: l.qty, unit_price: l.unit_price })
    toast(`Quitado: ${l.description}`, { id: 'pos', action: { label: 'Deshacer', onClick: undo } })
  }

  const count = lines.length
  const countOf = (c: Caja) => carts[c].lines.length

  return (
    <div className="grid gap-4 p-3 pb-[calc(6rem+env(safe-area-inset-bottom))] md:grid-cols-[1fr_22rem] md:p-4 md:pb-4">
      {/* min-w-0: sin esto la fila de categorías estira la página más allá del ancho del celular. */}
      <section className="min-w-0">
        {/* Caja: cada una con su ticket, su catálogo y su color. */}
        <div role="tablist" aria-label="Caja" className="mb-3 grid grid-cols-2 gap-1 rounded-xl bg-relleno-fuerte p-1">
          {CAJAS.map(c => (
            <button key={c} role="tab" aria-selected={caja === c} onClick={() => setCaja(c)}
                    className={`flex min-h-12 items-center justify-center gap-2 rounded-lg px-2 text-sm font-medium
                                ${caja === c ? `${CAJA_THEME[c].solid} text-white shadow` : segmentIdle}`}>
              <CajaIcon caja={c} />{CAJA_LABEL[c]}
              {countOf(c) > 0 && (
                <span className={`rounded-full px-1.5 text-xs ${caja === c ? 'bg-contador' : 'bg-tarjeta'}`}>{countOf(c)}</span>
              )}
            </button>
          ))}
        </div>
        <div className="mb-3 flex gap-2">
          <input value={query} onChange={e => setQuery(e.target.value)}
                 onKeyDown={e => e.key === 'Enter' && onSearchEnter(e.currentTarget)}
                 enterKeyHint="search" autoCorrect="off" autoCapitalize="none" spellCheck={false}
                 aria-label={`Buscar en ${CAJA_LABEL[caja]}`} placeholder={`Buscar en ${CAJA_LABEL[caja]}…`} className="min-w-0 flex-1 rounded-lg border p-3 text-base" />
          {query && <button onClick={() => setQuery('')} className="grid min-w-11 shrink-0 place-items-center rounded-lg border bg-tarjeta" aria-label="Limpiar búsqueda">✕</button>}
          <button onClick={() => setScanning(true)} className={`min-w-12 shrink-0 rounded-lg border bg-tarjeta px-4 ${theme.text}`} aria-label="Escanear código"><ScanBarcode className="mx-auto size-6" /></button>
          {(caja === 'copias' || agent.pendientes.length > 0) && <button onClick={() => setPrintOpen(true)} aria-label={`Trabajos de impresión (${agent.pendientes.length} pendientes)`}
                  className="relative min-w-12 shrink-0 rounded-lg border bg-tarjeta px-3">
            <Printer className="mx-auto size-6" />
            {agent.pendientes.length > 0 && (
              <span className="absolute -top-1.5 -right-1.5 grid min-w-5 place-items-center rounded-full bg-rojo-solido px-1 text-xs text-white">{agent.pendientes.length}</span>
            )}
          </button>}
        </div>
        {enCopias && (
          <div role="tablist" aria-label="Sección" className="mb-3 grid grid-cols-2 gap-2">
            {([['servicios', 'Copias e impresiones', Printer], ['libreria', 'Librería', BookOpen]] as const).map(([id, label, Icon]) => (
              <button key={id} role="tab" aria-selected={modulo === id} onClick={() => { setModulo(id); setQuery('') }}
                      className={`flex min-h-12 items-center justify-center gap-2 rounded-lg border-2 px-2 text-sm font-medium
                                  ${modulo === id ? `${theme.border} ${theme.soft} ${theme.text}` : `border-transparent bg-tarjeta text-tinta-3 ${theme.idle}`}`}>
                <Icon className="size-5" />{label}
                {id === 'libreria' && <span className="text-xs font-normal opacity-70">{countLibreria}</span>}
              </button>
            ))}
          </div>
        )}
        {!enCopias && cajaCats.length > 1 && (
          <div className="-mx-3 mb-3 flex gap-2 overflow-x-auto px-3 pb-1 md:mx-0 md:flex-wrap md:px-0">
            {[{ id: null as number | null, name: 'Todo' }, ...cajaCats].map(c => (
              <button key={c.id ?? 'todo'} onClick={() => setCategory(c.id)} aria-pressed={category === c.id}
                      className={`shrink-0 ${chip(category === c.id, theme.tone)}`}>
                {c.name}
              </button>
            ))}
          </div>
        )}
        {agent.ultimoNuevo && (
          <div role="status" className="mb-3 flex items-center gap-2 rounded-lg bg-flotante p-2 pl-3 text-sm text-white">
            <span className="min-w-0 flex-1"><Printer className="mr-1 inline size-4 align-[-0.15em]" />Nuevo trabajo: {describirJob(agent.ultimoNuevo)}</span>
            <button onClick={() => { agent.descartarAviso(); setPrintOpen(true) }} className="min-h-11 rounded bg-marca-solido px-3">Asignar</button>
            <button onClick={agent.descartarAviso} className="grid size-11 place-items-center" aria-label="Cerrar aviso">✕</button>
          </div>
        )}
        {!online && <Aviso className="mb-2">Sin internet: las ventas se guardan en el equipo y se envían al reconectar.</Aviso>}
        {online && serverDown && pendingCount - errorCount > 0 && <Aviso className="mb-2">El servidor no responde: las ventas se guardan en el equipo y se envían solas cuando vuelva. Puedes seguir cobrando.</Aviso>}

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
          {results.map(p => {
            const service = p.track_stock === false
            // Los productos siempre llevan recuadro de foto (genérico si no tienen); los servicios, solo si tienen.
            const withImg = !!p.image_path || !service
            // Tocar la tarjeta agrega (como siempre); el botón de la esquina abre el detalle sin agregar.
            return (
              <div key={p.id} className="relative">
                <button onClick={() => tap(p)}
                        className={`size-full overflow-hidden rounded-lg border bg-tarjeta text-left active:bg-relleno-suave ${service ? `border-l-4 ${theme.border}` : ''}`}>
                  {withImg && <ProductImage path={p.image_path} className="aspect-[4/3] w-full" />}
                  <div className={service ? 'p-3' : 'p-2.5'}>
                    <div className={`line-clamp-2 font-medium ${service ? 'text-base' : 'text-sm'} ${withImg ? '' : 'pr-8'}`}>{p.name}</div>
                    <div className="mt-1 flex justify-between text-sm">
                      <span className="font-semibold">{money(p.price)}</span>
                      {p.track_stock === false
                        ? <span className="text-tinta-suave">por {p.unit}</span>
                        : <StockLabel product={p} className={stockLevel(p) === 'normal' ? 'text-tinta-suave' : ''} />}
                    </div>
                    {!!p.presentations?.length && (
                      <div className="mt-0.5 truncate text-xs text-tinta-suave">{p.presentations.map(pr => `${pr.name} ${money(pr.price)}`).join(' · ')}</div>
                    )}
                    {p.locations?.[0] && <div className="mt-0.5 font-mono text-xs text-tinta-suave"><MapPin className="inline size-3.5 align-[-0.15em]" /> {p.locations[0]}</div>}
                  </div>
                </button>
                <button onClick={() => setDetailFor(p)} aria-label={`Ver detalle de ${p.name}`} title="Ver detalle"
                        className="absolute top-0 right-0 grid size-11 place-items-center">
                  <span className="grid size-8 place-items-center rounded-full border bg-tarjeta/90 text-tinta-2 shadow-sm"><Maximize2 className="size-4" /></span>
                </button>
              </div>
            )
          })}
          {query.trim().length >= 2 && canCreate && online && !results.some(p => p.name.toLowerCase() === query.trim().toLowerCase()) && (
            <button onClick={() => setCreating({ name: query.trim() })}
                    className="grid min-h-24 place-items-center rounded-lg border border-dashed bg-tarjeta p-3 text-sm text-marca-800">
              + Crear «{query.trim()}»
            </button>
          )}
          {enCopias && !query.trim() && modulo === 'servicios' && canCreateService && online && (
            <button onClick={() => setNewService({ prefill: {}, fromPanel: false })}
                    className={`grid min-h-24 place-items-center rounded-lg border border-dashed bg-tarjeta p-3 text-sm ${theme.text}`}>
              <span><Plus className="mx-auto mb-1 size-5" />Nuevo servicio</span>
            </button>
          )}
          {enCopias && !query.trim() && modulo === 'libreria' && canCreate && online && (
            <button onClick={() => setCreating({})}
                    className={`grid min-h-24 place-items-center rounded-lg border border-dashed bg-tarjeta p-3 text-sm ${theme.text}`}>
              <span><Plus className="mx-auto mb-1 size-5" />Nuevo artículo</span>
            </button>
          )}
          {enCopias && !query.trim() && modulo === 'libreria' && !results.length && (
            <p className="col-span-full text-sm text-tinta-suave">
              Todavía no hay artículos de librería con precio.{canCreate ? ' Agrégalos con “Nuevo artículo” o en Inventario.' : ' Pide al administrador que los cargue; mientras, usa “ítem libre”.'}
            </p>
          )}
          {!results.length && !(canCreate && online) && !(enCopias && !query.trim()) && <p className="col-span-full text-tinta-suave">Sin resultados. Usa “ítem libre” en el ticket.</p>}
        </div>
        {otherMatches > 0 && (
          <button onClick={() => setCaja(otherCaja)} className="mt-3 min-h-11 w-full rounded-lg border border-dashed bg-tarjeta px-3 text-sm text-tinta-3">
            {otherMatches} resultado{otherMatches === 1 ? '' : 's'} en <CajaIcon caja={otherCaja} /> {CAJA_LABEL[otherCaja]} →
          </button>
        )}
      </section>

      {/* Ticket: columna fija en escritorio; en el celular, hoja a pantalla completa que se abre desde la barra inferior. */}
      <aside className={`${ticketOpen ? 'fixed inset-0 z-30 flex flex-col' : 'hidden'} gap-3 bg-tarjeta
                         px-safe-3 pt-[calc(0.75rem+env(safe-area-inset-top))] pb-safe-4
                         md:static md:flex md:flex-col md:max-h-[calc(100vh-2rem)] md:rounded-xl md:p-4 md:shadow md:sticky md:top-4`}>
        <div className="flex items-center">
          <h2 className="flex-1 font-semibold">
            Ticket <span className={`ml-1 rounded px-2 py-0.5 text-xs ${theme.soft} ${theme.text}`}><CajaIcon caja={caja} /> {CAJA_LABEL[caja]}</span>
            {pendingCount - errorCount > 0 && <span className="ml-2 rounded bg-relleno-fuerte px-2 text-xs font-medium text-tinta-2">{pendingCount - errorCount} por sincronizar</span>}
              {errorCount > 0 && <span className="ml-2 rounded bg-rojo-100 px-2 text-xs text-rojo-700">{errorCount} con error</span>}
          </h2>
          <button onClick={() => setTicketOpen(false)} className="-mr-2 grid size-11 place-items-center text-xl md:hidden" aria-label="Cerrar ticket">✕</button>
        </div>
        {quote && (
          <div className="flex items-center gap-2 rounded-lg bg-relleno py-1 pl-3 text-sm">
            <FileText className="size-4 shrink-0 text-tinta-suave" />
            <span className="min-w-0 flex-1 truncate">Cotización <b className="font-mono">{quote.label}</b>{quote.customer_name && ` · ${quote.customer_name}`}</span>
            <button onClick={() => carts[caja].setQuote(null)} aria-label="Desvincular la cotización" title="Cobrar sin enlazar a la cotización"
                    className="grid size-11 shrink-0 place-items-center text-tinta-suave">✕</button>
          </div>
        )}
        {returned.length > 0 && (
          <div className="flex items-center gap-2 rounded-lg bg-rojo-50 py-1 pl-3 text-sm text-rojo-900">
            <Undo2 className="size-4 shrink-0" />
            <span className="min-w-0 flex-1">
              {kind === 'cambio' ? 'Cambio' : 'Devolución'} de la venta <b className="font-mono">#{returned[0].returns_sale_number}</b>
              {kind === 'devolucion' && <span className="block text-xs">Agrega lo que se lleva el cliente{isAdmin ? ', o devuelve el dinero' : ''}.</span>}
            </span>
            <button onClick={() => setReturnOpen(true)} className="min-h-11 shrink-0 px-2 text-xs underline">Editar</button>
          </div>
        )}
        <div className="flex-1 overflow-y-auto overscroll-contain min-h-0 space-y-3">
        <ul className="divide-y">
          {lines.map(l => l.returns_item_id != null ? (
            <li key={l.key} className="flex items-center gap-1.5 py-1 text-sm text-rojo-800">
              <Undo2 className="size-4 shrink-0" aria-label="Devuelto" />
              <span className="min-w-0 flex-1 break-words">{l.description}</span>
              <span className="shrink-0 tabular-nums">{l.qty}</span>
              <span className="w-16 shrink-0 text-right tabular-nums">{money(l.qty * l.unit_price)}</span>
              <button aria-label="Quitar lo devuelto" onClick={() => dispatch({ type: 'remove', key: l.key })} className="-mr-2 grid size-11 shrink-0 place-items-center text-tinta-suave">✕</button>
            </li>
          ) : (
            (() => {
              // Más de lo que hay en el sistema: se cobra igual, pero queda a la vista (y el producto, para contar).
              const p = l.product_id ? products.find(x => x.id === l.product_id) : undefined
              return (
                <SwipeRow key={l.key} onRemove={() => removeLine(l)} className="flex gap-2.5 py-2 text-sm">
                  <ProductImage path={p?.image_path} size="xs" className="size-12 shrink-0 rounded-md" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start">
                      <span className="min-w-0 flex-1 break-words font-medium">{l.description}
                        {p && overStock(p, inTicket(lines, p.id)) && (
                          <span className="mt-1 block w-fit rounded-md border border-aviso-600 bg-aviso-100 text-aviso-900 px-1.5 py-0.5 text-xs font-medium"><TriangleAlert aria-hidden className="mr-1 inline size-3.5 align-[-0.15em]" />Sin stock suficiente en el sistema (hay {Math.max(p.stock, 0)} {p.unit})</span>
                        )}
                      </span>
                      <button aria-label="Quitar" onClick={() => removeLine(l)} className="-mt-2.5 -mr-2 grid size-11 shrink-0 place-items-center text-tinta-suave">✕</button>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center rounded-lg border">
                        <button className="grid size-11 place-items-center text-lg" onClick={() => dispatch({ type: 'setQty', key: l.key, qty: l.qty - 1 })} aria-label="Menos">−</button>
                        <QtyInput qty={l.qty} description={l.description} onChange={qty => dispatch({ type: 'setQty', key: l.key, qty })} />
                        <button className="grid size-11 place-items-center text-lg" onClick={() => dispatch({ type: 'setQty', key: l.key, qty: l.qty + 1 })} aria-label="Más">+</button>
                      </div>
                      <div className="flex flex-col items-end">
                        <LineTotalInput total={lineSubtotal(l)} description={l.description}
                                        onChange={total => dispatch({ type: 'setTotal', key: l.key, total })} />
                        <LinePriceInput price={l.unit_price} list={listPrice(p, l.factor)} description={l.description}
                                        onChange={unit_price => dispatch({ type: 'setPrice', key: l.key, unit_price })} />
                      </div>
                    </div>
                  </div>
                </SwipeRow>
              )
            })()
          ))}
          {!lines.length && <li className="py-4 text-center text-sm text-tinta-suave">Ticket vacío</li>}
        </ul>

        <form className="flex gap-1" onSubmit={e => {
          e.preventDefault()
          const price = parsePrice(customPrice)
          if (!customDesc.trim()) return
          // Sin precio no se agrega (entraba a S/ 0.00); si de verdad es gratis, se escribe 0.
          if (price == null) { toast.warning('Escribe el precio del ítem libre', { id: 'pos' }); return }
          dispatch({ type: 'addCustom', description: customDesc, qty: 1, unit_price: price })
          setCustomDesc(''); setCustomPrice('')
        }}>
          <input value={customDesc} onChange={e => setCustomDesc(e.target.value)} placeholder="Ítem libre" className="min-h-11 min-w-0 flex-1 rounded border px-2 text-base md:text-sm" />
          <input value={customPrice} onChange={e => setCustomPrice(e.target.value)} placeholder="S/" inputMode="decimal" className="min-h-11 w-20 rounded border px-2 text-base md:text-sm" />
          <button className="min-w-11 rounded border px-3 text-sm" aria-label="Agregar ítem libre">+</button>
        </form>
        {!returned.length && (
          <button onClick={() => setReturnOpen(true)} disabled={!online} title={online ? undefined : 'Necesitas internet para buscar la venta'}
                  className="flex min-h-11 w-full items-center justify-center gap-1.5 rounded-lg border text-sm text-tinta-2 disabled:opacity-50">
            <Undo2 className="size-4" />Cambio o devolución
          </button>
        )}

        {/* Boleta o factura para emitir después en SOL: queda como tarjeta en el tablero (solo ventas, no cambios). */}
        {kind === 'venta' && lines.length > 0 && (receipt ? (
          <div className="flex items-center gap-2 rounded-lg bg-marca-50 py-1 pl-3 text-sm text-marca-900">
            <ReceiptText className="size-4 shrink-0" />
            <button onClick={() => setReceiptOpen(true)} className="min-h-11 min-w-0 flex-1 text-left">
              <span className="block truncate">{describeReceipt(receipt)}</span>
              {receipt.phone && <span className="block text-xs">💬 {fmtPhone(receipt.phone)}</span>}
            </button>
            <button onClick={() => carts[caja].setReceipt(null)} aria-label="Quitar el comprobante pedido"
                    className="grid size-11 shrink-0 place-items-center text-marca-700">✕</button>
          </div>
        ) : (
          <button onClick={() => setReceiptOpen(true)}
                  className="flex min-h-11 w-full items-center justify-center gap-1.5 rounded-lg border text-sm text-tinta-2">
            <ReceiptText className="size-4" />Boleta o factura (emitir después)
          </button>
        ))}
        </div>

        <div className="space-y-3 border-t border-borde-tenue pt-3">
        {total < 0 && <p className="text-xs text-tinta-suave">¿Cómo se le devuelve el dinero?</p>}
        <div className="flex flex-wrap gap-1">
          {METHODS.map(m => (
            <button key={m.id} onClick={() => setMethod(m.id)}
                    className={`min-h-11 flex-1 rounded border px-3 text-sm ${chipColors(method === m.id, theme.tone)}`}>{m.label}</button>
          ))}
        </div>

        <dl className="space-y-0.5 text-sm text-tinta-suave">
          <div className="flex justify-between"><dt>Op. gravada</dt><dd>{money(igvBreakdown(total).base)}</dd></div>
          <div className="flex justify-between"><dt>IGV (18%)</dt><dd>{money(igvBreakdown(total).igv)}</dd></div>
        </dl>
        <div className="flex items-baseline justify-between text-lg font-semibold">
          <span>Total</span><span>{money(total)}</span>
        </div>
        <TicketeraAviso />
        {blockedReturn && <p className="text-xs text-rojo-700">Solo el administrador registra devoluciones de dinero sin cambio.</p>}
        <button disabled={!lines.length || paying || blockedReturn} onClick={pay} aria-busy={paying}
                className={`w-full rounded-lg p-3 font-medium text-white disabled:opacity-40 ${total < 0 ? 'bg-rojo-solido-2' : theme.solid}`}>
          {paying ? 'Registrando…'
            : total < 0 ? `Devolver ${money(-total)} al cliente`
            : kind === 'cambio' ? (total === 0 ? 'Registrar cambio (sin diferencia)' : `Cobrar diferencia ${money(total)}`)
            : `Cobrar ${money(total)}`}
        </button>
        {lines.length > 0 && kind === 'venta' && !quote && online && (
          <button onClick={() => navigate('/documentos/cotizacion/nueva', { state: { fromTicket: {
                    // Línea por presentación: sin unidad aparte (la descripción ya dice "· Docena").
                    caja, lines: lines.map(({ key: _k, ...l }) => ({ ...l, unit: (l.factor ?? 1) !== 1 ? '' : (l.product_id && products.find(p => p.id === l.product_id)?.unit) || 'und' })),
                  } satisfies QuoteFromTicket } })}
                  className="flex min-h-11 w-full items-center justify-center gap-1.5 rounded-lg border text-sm text-tinta-2">
            <FileText className="size-4" />Cotizar este ticket
          </button>
        )}
        </div>
      </aside>

      {/* Barra inferior (solo celular) */}
      {!ticketOpen && (
        <button onClick={() => setTicketOpen(true)}
                className={`fixed inset-x-3 bottom-safe-3 z-20 flex items-center justify-between rounded-xl p-4 text-white shadow-lg md:hidden ${theme.solid}`}>
          <span className="flex items-center gap-2"><CajaIcon caja={caja} /> {count ? `${count} ítem${count === 1 ? '' : 's'}` : 'Ticket vacío'}</span>
          <span className="font-semibold">{money(total)} →</span>
        </button>
      )}


      {printOpen && (
        <PrintJobsPanel agent={agent} products={products} onClose={() => setPrintOpen(false)}
                        hidden={!!newService}
                        onNewService={canCreateService && online ? prefill => setNewService({ prefill, fromPanel: true }) : undefined}
                        onAdd={(printLines, resto) => {
                          // Las impresiones siempre van a la caja de copias.
                          for (const l of printLines) { carts.copias.dispatch({ type: 'addLine', ...l }); used(l.product_id) }
                          setCaja('copias')
                          toast(resto > 0 ? `Agregado al ticket · quedan ${resto} hoja${resto === 1 ? '' : 's'} pendiente${resto === 1 ? '' : 's'}` : 'Agregado al ticket', { id: 'pos' })
                        }} />
      )}

      {padFor && (
        <QtyPad product={padFor} accent={CAJA_THEME[cajaOf(padFor, catMap)].solid} onClose={() => setPadFor(null)}
                onAdd={qty => { add(padFor, qty); setPadFor(null) }} />
      )}

      {presFor && (
        <PresentationPicker product={presFor} accent={CAJA_THEME[cajaOf(presFor, catMap)].solid} onClose={() => setPresFor(null)}
                            onAdd={picked => { addPicked(presFor, picked); setPresFor(null) }} />
      )}

      {detailFor && (
        <ProductDetailSheet product={detailFor} category={detailFor.category_id != null ? catMap.get(detailFor.category_id)?.name : undefined}
                            accent={CAJA_THEME[cajaOf(detailFor, catMap)].solid} onClose={() => setDetailFor(null)}
                            inTicket={carts[cajaOf(detailFor, catMap)].lines.filter(l => l.product_id === detailFor.id && l.returns_item_id == null).reduce((s, l) => s + l.qty * (l.factor ?? 1), 0)}
                            onAdd={picked => { addPicked(detailFor, picked); setDetailFor(null) }} />
      )}

      {newService && (
        <NewServiceSheet prefill={newService.prefill} onClose={() => setNewService(null)}
                         onCreated={async p => {
                           await localDb.products.put(p)   // disponible al instante (y offline) sin esperar al refresco
                           toast.success(`Servicio creado: ${p.name} (${money(p.price)} / ${p.unit})`, { id: 'pos' })
                           if (!newService.fromPanel) { setCaja('copias'); setModulo('servicios') }
                           setNewService(null)
                         }} />
      )}

      {returnOpen && (
        <ReturnSheet current={returned} saleNumber={returned[0]?.returns_sale_number} onClose={() => setReturnOpen(false)}
                     onAdd={(sale, rl) => {
                       carts[sale.caja].dispatch({ type: 'setReturns', lines: rl })
                       setReturnOpen(false)
                       if (sale.caja !== caja) setCaja(sale.caja)
                       if (rl.length) toast(`Devolución en el ticket de ${CAJA_LABEL[sale.caja]}: agrega lo que se lleva el cliente`, { id: 'pos' })
                     }} />
      )}

      {receiptOpen && (
        <ReceiptRequestSheet total={total} editing={!!receipt} onClose={() => setReceiptOpen(false)}
                             initial={formOf(receipt ?? (quote?.customer_doc ? { customer_doc: quote.customer_doc, customer_name: quote.customer_name } : null))}
                             onSave={r => { carts[caja].setReceipt(r); setReceiptOpen(false) }}
                             onRemove={() => { carts[caja].setReceipt(null); setReceiptOpen(false) }} />
      )}

      {scanning && <BarcodeScanner onClose={() => setScanning(false)} onDetected={c => { setScanning(false); handleCode(c) }} />}

      {creating && (
        <QuickCreateSheet initialBarcode={creating.barcode} initialName={creating.name} requirePrice
                          initialCategory={category ?? (enCopias ? libreriaId : null)}
                          onClose={() => setCreating(null)}
                          onCreated={async p => {
                            setCreating(null); setQuery('')
                            const product: Product = { ...p, price: p.price! }
                            await localDb.products.put(product)  // disponible offline sin esperar al próximo refresco
                            add(product)
                          }} />
      )}
    </div>
  )
}
