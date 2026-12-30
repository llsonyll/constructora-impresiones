import { useEffect, useMemo, useState } from 'react'
import { Hash, LayoutGrid, MapPin, Printer, Replace, ScanBarcode, Search, Tag } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { normalizeCode } from '@/features/locations/api'
import BarcodeScanner from '@/components/BarcodeScanner'
import { money } from '@/lib/format'
import { rankBy } from '@/lib/search'
import { useProductMatcher } from '@/hooks/use-product-search'
import { useLabelQueue } from '@/features/labels/queue'
import { type InventoryProduct, useCategories, useInventory } from './api'
import CategoryOptions from './CategoryOptions'
import ProductEditor from './ProductEditor'
import StockLabel from '@/components/StockLabel'

type Filter = 'todos' | 'sin_precio' | 'revisar' | 'stock_bajo' | 'negativo' | 'sin_ubicacion' | 'inactivos' | 'recientes'

const DAY_MS = 24 * 60 * 60 * 1000
// Filas que se dibujan de una vez (el celular se pone lento con cientos); "Ver más" agrega otras tantas.
const PAGE = 60

const FILTERS: { id: Filter; label: string; test: (p: InventoryProduct) => boolean }[] = [
  { id: 'todos', label: 'Todos', test: () => true },
  { id: 'sin_precio', label: 'Sin precio', test: p => p.price == null },
  { id: 'revisar', label: 'Por revisar', test: p => p.needs_review },
  { id: 'stock_bajo', label: 'Stock bajo', test: p => p.active && p.track_stock && p.stock <= p.min_stock },
  // Se vendió más de lo que había en el sistema: el stock no es real y hay que contarlo.
  { id: 'negativo', label: 'Stock negativo (para contar)', test: p => p.track_stock && p.stock < 0 },
  // Los servicios (copias, impresiones) no ocupan lugar en la tienda.
  { id: 'sin_ubicacion', label: 'Sin ubicación', test: p => p.track_stock && !p.locations.length },
  { id: 'inactivos', label: 'Inactivos', test: p => !p.active },
  // Incluye cambios de stock por ventas/ajustes, no solo ediciones.
  { id: 'recientes', label: 'Recientes (24 h)', test: p => Date.now() - Date.parse(p.updated_at) < DAY_MS },
]

export const margin = (p: Pick<InventoryProduct, 'price' | 'cost'>) =>
  p.price && p.cost != null ? (p.price - p.cost) / p.price : null

export default function InventoryPage() {
  const { data: products = [], isLoading, error } = useInventory()
  const { data: categories = [] } = useCategories()
  // ?estado=sin_ubicacion (enlace desde Ubicaciones) abre la lista ya filtrada.
  const [params] = useSearchParams()
  const [filter, setFilter] = useState<Filter>(() => FILTERS.find(f => f.id === params.get('estado'))?.id ?? 'todos')
  const [category, setCategory] = useState<number | ''>('')
  const [query, setQuery] = useState('')
  const [editingId, setEditingId] = useState<string | 'new' | null>(null)
  // Se busca en los datos de la query para que el editor vea el stock actualizado tras un ajuste.
  const editing = editingId === 'new' ? 'new' : products.find(p => p.id === editingId) ?? null
  // Productos guardados en esta sesión: se quedan arriba y resaltados aunque ya no cumplan el filtro
  // (p. ej. al ponerle precio a uno de "Sin precio"), para no perderlos de vista.
  const [scanning, setScanning] = useState(false)
  // Código escaneado que no está en el inventario: se abre el alta con el código ya puesto.
  const [newBarcode, setNewBarcode] = useState('')
  // Búsqueda sin resultados → "Crear «…»" abre el alta con ese nombre.
  const [newName, setNewName] = useState('')
  const [savedIds, setSavedIds] = useState<string[]>([])
  const labels = useLabelQueue().length

  const byCode = (code: string) => products.find(p => p.barcode === code || p.sku.toLowerCase() === code.toLowerCase())

  /** Código escaneado o tecleado por un lector USB (Enter): abre el producto si existe; si no, ofrece crearlo. */
  function findByCode(raw: string) {
    const code = raw.trim()
    if (!code) return
    const hit = byCode(code)
    if (hit) {
      // Sin filtros, para que la fila quede visible detrás del editor.
      setQuery(code); setFilter('todos'); setCategory('')
      setEditingId(hit.id)
    } else {
      setNewBarcode(code); setNewName('')
      setEditingId('new')
      toast.warning(`El código ${code} no está en el inventario: completa los datos para crearlo`, { duration: 4000 })
    }
  }

  const counts = useMemo(
    () => Object.fromEntries(FILTERS.map(f => [f.id, products.filter(f.test).length])) as Record<Filter, number>,
    [products])

  // Nombre, marca, SKU, otros nombres y sinónimos ("cintillo" encuentra "AMARRA…"): ver lib/search.ts.
  const textScore = useProductMatcher(query)
  const rows = useMemo(() => {
    const q = query.trim().toLowerCase()
    const test = FILTERS.find(f => f.id === filter)!.test
    // "E2-N5", "e2n5" o "E4": también lista lo que está en esa ubicación (o mueble).
    const loc = /^[a-z]\d/i.test(q) ? normalizeCode(q) : null
    /** 0 = no coincide; más alto = mejor (código exacto, luego el texto). */
    const score = (p: InventoryProduct) => !q ? 1
      : p.barcode === q || p.sku.toLowerCase() === q ? 100
      : (textScore?.(p) ?? 0) || ((p.barcode?.includes(q) ?? false)
          || (loc != null && p.locations.some(l => l.code === loc || l.code.startsWith(`${loc}-`))) ? 1 : 0)
    const inCategory = (p: InventoryProduct) => category === '' || p.category_id === category
    const pinned = savedIds.map(id => products.find(p => p.id === id)).filter((p): p is InventoryProduct => !!p && inCategory(p) && score(p) > 0)
    let rest = products.filter(p => !savedIds.includes(p.id) && test(p) && inCategory(p))
    if (filter === 'recientes') rest.sort((a, b) => b.updated_at.localeCompare(a.updated_at))
    rest = rankBy(rest, score)   // al buscar, lo que mejor coincide primero (a igual puntaje, el orden de arriba)
    return [...pinned, ...rest]
  }, [products, filter, category, query, savedIds, textScore])

  /** Enter en el buscador: un texto con resultados a la vista no es un código (no abre el alta). */
  function onSearchEnter(input: HTMLInputElement) {
    if (byCode(query.trim()) || !rows.length) return findByCode(query)
    // En el celular se cierra el teclado para ver los resultados; en la PC el foco se queda para el lector.
    if (matchMedia('(pointer: coarse)').matches) input.blur()
  }

  function onSaved(id: string, name: string) {
    setSavedIds(ids => [id, ...ids.filter(x => x !== id)])
    toast.success(`Guardado: ${name}`, { duration: 8000, action: { label: 'Abrir', onClick: () => setEditingId(id) } })
    setEditingId(null)
  }

  function newProduct() { setNewBarcode(''); setNewName(''); setEditingId('new') }

  const catName = (id: number | null) => categories.find(c => c.id === id)?.name ?? '—'

  const [limit, setLimit] = useState(PAGE)
  useEffect(() => { setLimit(PAGE) }, [filter, category, query])
  const shown = rows.slice(0, limit)
  const filtersOn = (filter !== 'todos' ? 1 : 0) + (category !== '' ? 1 : 0)

  return (
    <div className="mx-auto max-w-5xl space-y-3 p-3 pb-[calc(6rem+env(safe-area-inset-bottom))] md:p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-lg font-semibold">Inventario</h1>
        <div className="grid grid-cols-3 gap-1.5 max-md:w-full md:flex md:gap-2">
          <Link to="/inventario/surtido" className="flex min-h-12 flex-col items-center justify-center rounded-lg border bg-tarjeta px-1 text-xs leading-tight md:flex-row md:gap-1 md:px-3 md:text-sm"><LayoutGrid aria-hidden className="size-5 text-tinta-suave" />Surtido</Link>
          <Link to="/inventario/precios" className="flex min-h-12 flex-col items-center justify-center rounded-lg border bg-tarjeta px-1 text-xs leading-tight md:flex-row md:gap-1 md:px-3 md:text-sm"><Tag aria-hidden className="size-5 text-tinta-suave" />Inventariar</Link>
          <Link to="/inventario/ubicaciones" className="flex min-h-12 flex-col items-center justify-center rounded-lg border bg-tarjeta px-1 text-xs leading-tight md:flex-row md:gap-1 md:px-3 md:text-sm"><MapPin aria-hidden className="size-5 text-tinta-suave" />Ubicaciones</Link>
          <Link to="/inventario/conteo" className="flex min-h-12 flex-col items-center justify-center rounded-lg border bg-tarjeta px-1 text-xs leading-tight md:flex-row md:gap-1 md:px-3 md:text-sm"><Hash aria-hidden className="size-5 text-tinta-suave" />Conteo</Link>
          <Link to="/inventario/sinonimos" className="flex min-h-12 flex-col items-center justify-center rounded-lg border bg-tarjeta px-1 text-xs leading-tight md:flex-row md:gap-1 md:px-3 md:text-sm"><Replace aria-hidden className="size-5 text-tinta-suave" />Sinónimos</Link>
          <Link to="/inventario/etiquetas" className="relative flex min-h-12 flex-col items-center justify-center rounded-lg border bg-tarjeta px-1 text-xs leading-tight md:flex-row md:gap-1 md:px-3 md:text-sm"><Printer aria-hidden className="size-5 text-tinta-suave" />Etiquetas
            {labels > 0 && <span className="absolute -top-1.5 -right-1.5 grid min-w-5 place-items-center rounded-full bg-marca-solido px-1 text-[11px] font-semibold leading-5 text-white" aria-label={`${labels} en la lista`}>{labels}</span>}
          </Link>
        </div>
        <button onClick={newProduct} className="min-h-11 rounded-lg bg-marca-solido px-3 text-sm text-white max-md:hidden">+ Nuevo producto</button>
      </div>

      {/* Buscador fijo bajo la barra superior: siempre a mano al bajar por la lista. */}
      <div className="sticky top-below-header z-[5] -mx-3 space-y-2 bg-fondo px-3 py-2 md:mx-0 md:px-0">
        <div className="flex gap-2">
          <div className="relative min-w-0 flex-1">
            <span aria-hidden className="pointer-events-none absolute inset-y-0 left-3 grid place-items-center text-tinta-tenue"><Search className="size-5" /></span>
            <input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Nombre, código o ubicación"
                   onKeyDown={e => e.key === 'Enter' && onSearchEnter(e.currentTarget)} enterKeyHint="search"
                   autoCorrect="off" autoCapitalize="none" spellCheck={false} aria-label="Buscar producto"
                   className="min-h-12 w-full rounded-lg border bg-tarjeta pl-10 pr-11 text-base [&::-webkit-search-cancel-button]:hidden" />
            {query && (
              <button onClick={() => setQuery('')} className="absolute inset-y-0 right-0 grid w-11 place-items-center text-tinta-suave" aria-label="Limpiar búsqueda">✕</button>
            )}
          </div>
          <button onClick={() => setScanning(true)} className="grid min-h-12 w-12 shrink-0 place-items-center rounded-lg border bg-tarjeta text-xl text-marca-700" aria-label="Buscar por código de barras"><ScanBarcode className="mx-auto size-6" /></button>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <select value={filter} onChange={e => setFilter(e.target.value as Filter)} aria-label="Estado"
                  className={`min-h-11 w-full min-w-0 rounded-lg border px-2 text-sm ${filter !== 'todos' ? 'border-marca-700 bg-marca-50 font-medium text-marca-900' : 'bg-tarjeta'}`}>
            {FILTERS.map(f => <option key={f.id} value={f.id}>{f.label} ({counts[f.id] ?? 0})</option>)}
          </select>
          <select value={category} onChange={e => setCategory(e.target.value ? Number(e.target.value) : '')} aria-label="Categoría"
                  className={`min-h-11 w-full min-w-0 rounded-lg border px-2 text-sm ${category !== '' ? 'border-marca-700 bg-marca-50 font-medium text-marca-900' : 'bg-tarjeta'}`}>
            <option value="">Todas las categorías</option>
            <CategoryOptions categories={categories} />
          </select>
        </div>
        <div className="flex items-center gap-2 text-xs text-tinta-suave">
          <span className="mr-auto">{rows.length} de {products.length} productos</span>
          {filtersOn > 0 && <button onClick={() => { setFilter('todos'); setCategory('') }} className="min-h-8 underline">Quitar filtros</button>}
        </div>
      </div>

      {isLoading && <p className="text-tinta-suave">Cargando…</p>}
      {error && <p className="text-rojo-600">Error: {(error as Error).message}</p>}

      <ul className="divide-y overflow-hidden rounded-lg bg-tarjeta shadow">
        <li className="hidden gap-3 bg-relleno-suave px-3 py-2 text-xs uppercase text-tinta-suave md:grid md:grid-cols-[1fr_9rem_6rem_6rem_5rem_4rem]">
          <span>Producto</span><span>Categoría</span><span className="text-right">Stock</span><span className="text-right">Precio</span>
          <span className="text-right">Costo</span><span className="text-right">Margen</span>
        </li>
        {shown.map(p => {
          const m = margin(p)
          const saved = savedIds.includes(p.id)
          return (
            <li key={p.id}>
              <button onClick={() => setEditingId(p.id)}
                      className={`grid w-full grid-cols-[1fr_auto] items-center gap-x-3 px-3 py-2.5 text-left active:bg-relleno md:grid-cols-[1fr_9rem_6rem_6rem_5rem_4rem] md:hover:bg-relleno
                                  ${saved ? 'bg-listo-50' : ''}`}>
                <div className="min-w-0">
                  <div className="line-clamp-2 text-sm font-medium break-words">{p.name}</div>
                  <div className="flex flex-wrap items-center gap-x-1.5 text-xs text-tinta-suave">
                    <span className="truncate">{p.sku}{p.brand && ` · ${p.brand}`}</span>
                    {p.locations[0] && <span className="font-mono text-tinta-2"><MapPin className="inline size-3.5 align-[-0.15em]" />{p.locations[0].code}{p.locations.length > 1 && ` +${p.locations.length - 1}`}</span>}
                    {saved && <span className="rounded bg-listo-100 px-1 text-listo-800">✓ guardado</span>}
                    {!p.active && <span className="rounded bg-relleno-fuerte px-1">inactivo</span>}
                    {p.needs_review && <span className="rounded bg-relleno-fuerte px-1 text-tinta-2">revisar</span>}
                  </div>
                </div>
                <span className="truncate text-sm text-tinta-3 max-md:hidden">{catName(p.category_id)}</span>
                {/* En el celular precio y stock van apilados a la derecha; en escritorio, en sus columnas. */}
                <div className="flex flex-col items-end md:contents">
                  <div className={`text-sm tabular-nums md:order-1 md:text-right ${p.track_stock ? 'text-tinta-suave md:text-tinta' : 'text-tinta-tenue'}`}>
                    {p.track_stock ? <StockLabel product={p} /> : 'servicio'}
                  </div>
                  <div className="font-semibold tabular-nums max-md:-order-1 md:order-2 md:text-right md:font-normal">
                    {p.price != null ? money(p.price) : <span className="text-sm font-normal text-tinta-tenue">sin precio</span>}
                  </div>
                  <div className="text-right tabular-nums max-md:hidden md:order-3">{p.cost != null ? money(p.cost) : '—'}</div>
                  <div className={`text-right tabular-nums max-md:hidden md:order-4 ${m != null && m < 0.15 ? 'text-rojo-600' : ''}`}>
                    {m != null ? `${Math.round(m * 100)}%` : '—'}
                  </div>
                </div>
              </button>
            </li>
          )
        })}
        {!isLoading && !rows.length && (
          <li className="space-y-3 p-6 text-center text-sm text-tinta-suave">
            <p>Sin resultados{query.trim() && <> para «{query.trim()}»</>}.</p>
            {query.trim() && (
              <button onClick={() => { setNewName(query.trim()); setNewBarcode(''); setEditingId('new') }}
                      className="min-h-11 rounded-lg border border-dashed px-4 text-marca-800">+ Crear «{query.trim()}»</button>
            )}
          </li>
        )}
      </ul>
      {rows.length > limit && (
        <button onClick={() => setLimit(l => l + PAGE)} className="min-h-11 w-full rounded-lg border bg-tarjeta text-sm">
          Ver más ({rows.length - limit} restantes)
        </button>
      )}
      {savedIds.length > 0 && (
        <p className="text-xs text-tinta-suave">
          {savedIds.length} guardado{savedIds.length > 1 ? 's' : ''} en esta sesión arriba{' '}
          <button onClick={() => setSavedIds([])} className="py-3 underline">quitar resaltado</button>
        </p>
      )}

      {/* Botón flotante para agregar desde el celular (en escritorio está arriba). */}
      <button onClick={newProduct} aria-label="Nuevo producto"
              className="fixed right-4 bottom-safe-4 z-20 flex min-h-14 items-center gap-2 rounded-full bg-marca-solido px-5 text-white shadow-lg md:hidden">
        <span className="text-2xl leading-none">+</span><span className="text-sm font-medium">Nuevo</span>
      </button>


      {scanning && <BarcodeScanner title="Buscar producto" onClose={() => setScanning(false)}
                                   onDetected={c => { setScanning(false); findByCode(c) }} />}

      {editing && <ProductEditor product={editing === 'new' ? null : editing} key={`${editingId}-${newBarcode}-${newName}`}
                                 initialBarcode={editing === 'new' ? newBarcode : undefined}
                                 initialName={editing === 'new' ? newName : undefined}
                                 onClose={() => setEditingId(null)} onSaved={onSaved} />}
    </div>
  )
}
