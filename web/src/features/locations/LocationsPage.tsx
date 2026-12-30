import { useEffect, useMemo, useRef, useState } from 'react'
import { rankBy, withCode } from '@/lib/search'
import { useProductMatcher } from '@/hooks/use-product-search'
import { ClipboardList, MapPin, ScanBarcode } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import PageHeader from '@/components/PageHeader'
import BarcodeScanner from '@/components/BarcodeScanner'
import Sheet from '@/components/Sheet'
import { type InventoryProduct, useInventory } from '@/features/inventory/api'
import QuickCreateSheet from '@/features/inventory/QuickCreateSheet'
import type { Location } from '@/types/domain'
import { FURNITURE_LABEL, depotIds, findByCode, friendlyLocationError, isSingleLevel, matchesText, normalizeCode, useLocations, useProductLocation } from './api'
import LocationForm from './LocationForm'
import FurnitureForm from './FurnitureForm'
import LevelSheet from './LevelSheet'
import ProductPreviewSheet from './ProductPreviewSheet'
import { restockCandidates } from './restock'
import { useAuth } from '@/features/auth/AuthProvider'
import ProductImage from '@/components/ProductImage'
import { money } from '@/lib/format'
import { chip } from '@/lib/chip'

/**
 * Ubicaciones por mueble: cuadrícula con cuántos productos hay en cada casillero. Al tocar uno se ven sus
 * productos y se pueden meter más escaneando uno tras otro (carga inicial: pararse frente a la repisa y escanear).
 * El cajero la ve en solo lectura (buscar dónde está algo y agregarlo al ticket); admin y almacén la editan (RLS igual).
 */
export default function LocationsPage() {
  const { profile } = useAuth()
  const canEdit = profile?.role === 'admin' || profile?.role === 'almacen'
  const { data: locations = [], isLoading } = useLocations()
  const { data: products = [] } = useInventory()
  const [showInactive, setShowInactive] = useState(false)
  const [furniture, setFurniture] = useState<string | null>(null)
  const [selected, setSelected] = useState<number | null>(null)
  const [form, setForm] = useState<Location | 'new' | null>(null)
  const [editFurniture, setEditFurniture] = useState<{ furniture: string; body: string | null } | null>(null)
  const [editLevel, setEditLevel] = useState<{ furniture: string; body: string | null; level: number } | null>(null)
  const [jump, setJump] = useState('')
  const [jumpError, setJumpError] = useState('')
  // ?ir=E2-N5 (al volver de Contar casillero o desde un aviso): abre esa ubicación.
  const [params, setParams] = useSearchParams()
  const goTo = params.get('ir')
  useEffect(() => {
    if (!goTo || !locations.length) return
    const hit = findByCode(locations, normalizeCode(goTo))
    if (hit) { setFurniture(hit.furniture); setSelected(hit.id); if (!hit.active) setShowInactive(true) }
    setParams(p => { p.delete('ir'); return p }, { replace: true })
  }, [goTo, locations, setParams])

  // Productos por ubicación (de la lista de inventario: un solo origen de datos, se refresca al asignar).
  const byLocation = useMemo(() => {
    const m = new Map<number, InventoryProduct[]>()
    for (const p of products) for (const l of p.locations) m.set(l.location_id, [...(m.get(l.location_id) ?? []), p])
    return m
  }, [products])
  const unplaced = products.filter(p => p.track_stock && !p.locations.length).length
  // Vendidos sin stock: su stock no es real. Se cuentan con «Contar este casillero» (o en Inventario si no tienen ubicación).
  const negative = products.filter(p => p.track_stock && p.stock < 0).length
  const toRestock = useMemo(() => restockCandidates(products, depotIds(locations)).length, [products, locations])
  const hasNegative = (id: number) => (byLocation.get(id) ?? []).some(p => p.track_stock && p.stock < 0)

  const visible = locations.filter(l => showInactive || l.active)
  const furnitures = [...new Set(visible.map(l => l.furniture))]
  const current = furniture && furnitures.includes(furniture) ? furniture : furnitures[0] ?? null
  const inFurniture = visible.filter(l => l.furniture === current)
  const bodies = [...new Set(inFurniture.map(l => l.body))]
  const sel = locations.find(l => l.id === selected) ?? null
  // Al saltar a un mueble (Ir a…, recién creado) su botón queda a la vista en la fila desplazable.
  useEffect(() => {
    document.querySelector(`[data-furniture="${current}"]`)?.scrollIntoView({ inline: 'center', block: 'nearest' })
  }, [current])

  function onJump(e: React.FormEvent) {
    e.preventDefault()
    const code = normalizeCode(jump.trim())
    // Por código o, si no, por tipo o descripción ("deposito" → D1).
    const hit = findByCode(locations, code) ?? locations.find(l => l.active && matchesText(l, jump))
    if (!hit) { setJumpError(`No existe la ubicación ${code}`); return }
    setJumpError(''); setJump(''); setFurniture(hit.furniture); setSelected(hit.id)
    if (!hit.active) setShowInactive(true)
  }

  return (
    <div className="mx-auto max-w-3xl space-y-3 p-3 pb-[calc(2rem+env(safe-area-inset-bottom))] md:p-4">
      <PageHeader title="Ubicaciones" back={canEdit ? '/inventario' : undefined} backLabel="Inventario">
        {canEdit && <button onClick={() => setForm('new')} className="min-h-11 rounded-lg bg-marca-solido px-3 text-sm text-white">+ Ubicación</button>}
      </PageHeader>

      <form onSubmit={onJump} className="flex gap-2">
        <input value={jump} onChange={e => { setJump(e.target.value); setJumpError('') }} placeholder="Ir a… (p. ej. E2-N5)"
               aria-label="Ir a ubicación" autoCapitalize="characters" className="min-h-11 min-w-0 flex-1 rounded-lg border bg-tarjeta px-3 text-base" />
        <button className="min-h-11 rounded-lg border bg-tarjeta px-4 text-sm">Ir</button>
      </form>
      {jumpError && <p className="text-sm text-rojo-600">{jumpError}</p>}

      {canEdit && unplaced > 0 && (
        <Link to="/inventario?estado=sin_ubicacion" className="flex min-h-11 items-center justify-between rounded-lg border bg-tarjeta px-3 text-sm text-tinta-2">
          <span><b>{unplaced}</b> productos sin ubicación</span><span>Ver →</span>
        </Link>
      )}
      {canEdit && toRestock > 0 && (
        <Link to="/inventario/reponer" className="flex min-h-11 items-center justify-between rounded-lg border bg-tarjeta px-3 text-sm text-tinta-2">
          <span><b>{toRestock}</b> para reponer desde el depósito</span><span>Reponer →</span>
        </Link>
      )}
      {canEdit && negative > 0 && (
        <Link to="/inventario?estado=negativo" className="flex min-h-11 items-center justify-between rounded-lg bg-rojo-50 px-3 text-sm text-rojo-800">
          <span><b>{negative}</b> con stock negativo: contarlos <span className="text-xs">(● en su casillero)</span></span><span>Ver →</span>
        </Link>
      )}

      <div className="-mx-3 flex gap-2 overflow-x-auto px-3 pb-1 md:mx-0 md:flex-wrap md:px-0">
        {furnitures.map(f => (
          <button key={f} data-furniture={f} onClick={() => setFurniture(f)} aria-pressed={current === f}
                  className={`min-w-14 shrink-0 font-medium ${chip(current === f)}`}>
            {f}
          </button>
        ))}
      </div>
      <label className="flex min-h-11 items-center gap-2 text-sm text-tinta-3">
        <input type="checkbox" className="size-5" checked={showInactive} onChange={e => setShowInactive(e.target.checked)} /> Ver inactivas
      </label>

      {isLoading && <p className="text-tinta-suave">Cargando…</p>}
      {!isLoading && !locations.length && <p className="rounded-lg bg-tarjeta p-6 text-center text-tinta-suave">No hay ubicaciones.</p>}

      {bodies.map(body => (
        <FurnitureGrid key={body ?? '-'} title={body ? `${current}-${body}` : current!} locations={inFurniture.filter(l => l.body === body)}
                       counts={byLocation} selected={selected} onSelect={setSelected} alert={canEdit ? hasNegative : undefined}
                       onEdit={canEdit ? () => setEditFurniture({ furniture: current!, body }) : undefined}
                       onLevel={canEdit ? level => setEditLevel({ furniture: current!, body, level }) : undefined} />
      ))}
      <p className="text-xs text-tinta-suave">
        {inFurniture[0]?.furniture_type === 'colgador'
          ? 'Colgador: una sola barra; los tramos van de izquierda a derecha. Se puede buscar como C1-A. El número es la cantidad de productos.'
          : inFurniture[0]?.furniture_type === 'deposito'
          ? `Depósito: lo que no está en la ferretería. Se puede buscar como ${current} o "depósito". El número es la cantidad de productos.`
          : `N1 es la repisa más alta; las secciones van de izquierda a derecha. El número es la cantidad de productos.${canEdit ? ' Toca N1, N2… para agregar un nivel encima o debajo, o moverlo.' : ''}`}
      </p>

      {sel && !form && (
        <LocationSheet location={sel} products={byLocation.get(sel.id) ?? []} allProducts={products}
                       onEdit={canEdit ? () => setForm(sel) : undefined} onClose={() => setSelected(null)} />
      )}
      {editFurniture && (
        <FurnitureForm furniture={editFurniture.furniture} body={editFurniture.body}
                       // Todas las casillas del mueble/cuerpo, también las inactivas.
                       locations={locations.filter(l => l.furniture === editFurniture.furniture && l.body === editFurniture.body)}
                       productCount={id => byLocation.get(id)?.length ?? 0}
                       onClose={() => setEditFurniture(null)}
                       onDone={f => { setEditFurniture(null); setSelected(null); setFurniture(f) }} />
      )}
      {editLevel && (
        <LevelSheet furniture={editLevel.furniture} body={editLevel.body} level={editLevel.level}
                    locations={locations.filter(l => l.furniture === editLevel.furniture && l.body === editLevel.body)}
                    productCount={id => byLocation.get(id)?.length ?? 0}
                    onClose={() => setEditLevel(null)}
                    onDone={() => { setEditLevel(null); setSelected(null) }} />
      )}
      {form && (
        <LocationForm location={form === 'new' ? null : form} defaultFurniture={current ?? 'E0'}
                      productCount={form === 'new' ? 0 : byLocation.get(form.id)?.length ?? 0}
                      onClose={() => setForm(null)}
                      onSaved={(id, f) => { setForm(null); setFurniture(f); setSelected(id) }}
                      onDeleted={() => { setForm(null); setSelected(null) }} />
      )}
    </div>
  )
}

/** Un mueble (o cuerpo): una fila por nivel, de arriba (N1) hacia abajo; los niveles divididos muestran sus secciones. */
function FurnitureGrid({ title, locations, counts, selected, onSelect, onEdit, onLevel, alert }: {
  title: string; locations: Location[]; counts: Map<number, InventoryProduct[]>; selected: number | null; onSelect: (id: number) => void
  onEdit?: () => void
  onLevel?: (level: number) => void   // agregar nivel encima/debajo, subir o bajar (admin y almacén)
  alert?: (id: number) => boolean   // casillero con productos en stock negativo (para contar)
}) {
  const levels = [...new Set(locations.map(l => l.level))].sort((a, b) => a - b)
  const type = locations[0]?.furniture_type
  const singleLevel = isSingleLevel(type)   // colgador o depósito: no se muestra la columna N1
  return (
    <section className="rounded-lg bg-tarjeta p-2 shadow">
      <div className="mb-1 flex items-center px-1">
        <h2 className="flex-1 text-sm font-semibold">{title}{type && type !== 'estante' && <span className="ml-1 font-normal text-tinta-suave">· {FURNITURE_LABEL[type]}</span>}</h2>
        {onEdit && <button onClick={onEdit} aria-label={`Editar mueble ${title}`} className="-my-2 min-h-11 px-2 text-sm text-marca-800">Editar mueble</button>}
      </div>
      <div className="space-y-1">
        {levels.map(level => {
          const row = locations.filter(l => l.level === level)
          return (
            <div key={level} className="flex items-stretch gap-1">
              {!singleLevel && (onLevel
                ? <button onClick={() => onLevel(level)} aria-label={`Nivel ${title}-N${level}: agregar o mover`}
                          className="grid min-h-11 w-8 shrink-0 place-items-center rounded text-xs text-marca-800 underline decoration-dotted underline-offset-2 active:bg-relleno">N{level}</button>
                : <span className="grid w-8 shrink-0 place-items-center text-xs text-tinta-suave">N{level}</span>)}
              <div className="grid flex-1 gap-1" style={{ gridTemplateColumns: `repeat(${row.length}, minmax(0, 1fr))` }}>
                {row.map(l => {
                  const n = counts.get(l.id)?.length ?? 0
                  const warn = alert?.(l.id) ?? false
                  return (
                    <button key={l.id} onClick={() => onSelect(l.id)} aria-label={`${l.code}: ${n} productos${warn ? ', con stock negativo' : ''}`} title={l.description ?? l.code}
                            className={`relative flex min-h-11 flex-col items-center justify-center rounded border text-xs leading-tight
                                        ${selected === l.id ? 'border-marca-700 ring-2 ring-marca-600' : ''}
                                        ${!l.active ? 'border-dashed text-tinta-tenue' : n ? 'bg-marca-100 text-marca-900' : 'bg-relleno-suave text-tinta-suave'}`}>
                      {warn && <span aria-hidden className="absolute right-0.5 top-0.5 size-2 rounded-full bg-rojo-solido" />}
                      {l.slot && <span className="font-medium">{l.slot}</span>}
                      <span className="tabular-nums">{l.slot ? n || '·' : n ? `${n} producto${n === 1 ? '' : 's'}` : 'vacío'}</span>
                    </button>
                  )
                })}
              </div>
            </div>
          )
        })}
      </div>
    </section>
  )
}

/** Detalle de una ubicación: sus productos y (si se puede editar: `onEdit`) agregar más buscando o escaneando seguido. */
function LocationSheet({ location, products, allProducts, onEdit, onClose }: {
  location: Location; products: InventoryProduct[]; allProducts: InventoryProduct[]; onEdit?: () => void; onClose: () => void
}) {
  const mut = useProductLocation()
  const [query, setQuery] = useState('')
  const [scanning, setScanning] = useState(false)
  const [scanKey, setScanKey] = useState(0)
  const [creating, setCreating] = useState<string | null>(null)
  const [preview, setPreview] = useState<InventoryProduct | null>(null)
  const [flash, setFlash] = useState<{ text: string; ok: boolean } | null>(null)
  const lastScan = useRef({ code: '', at: 0 })
  useEffect(() => { if (!flash) return; const t = setTimeout(() => setFlash(null), 3000); return () => clearTimeout(t) }, [flash])

  const here = new Set(products.map(p => p.id))
  const textScore = useProductMatcher(query)
  const matches = useMemo(() => {
    if (query.trim().length < 2) return []
    return rankBy(allProducts.filter(p => !here.has(p.id)), withCode(query, textScore)).slice(0, 8)
  }, [allProducts, query, here, textScore])

  async function add(p: Pick<InventoryProduct, 'id' | 'name'>) {
    try {
      await mut.mutateAsync({ op: 'add', productId: p.id, locationId: location.id })
      setFlash({ text: `✓ ${p.name} → ${location.code}`, ok: true })
    } catch (e) { setFlash({ text: friendlyLocationError(e), ok: false }) }
  }

  // Escaneo seguido: cada lectura agrega y el escáner se vuelve a abrir (ignora el mismo código por 3 s).
  function onScan(code: string) {
    const now = Date.now()
    if (code === lastScan.current.code && now - lastScan.current.at < 3000) { setScanKey(k => k + 1); return }
    lastScan.current = { code, at: now }
    const p = allProducts.find(x => x.barcode === code || x.sku.toLowerCase() === code.toLowerCase())
    if (!p) { setScanning(false); setCreating(code); return }
    if (here.has(p.id)) setFlash({ text: `${p.name} ya estaba en ${location.code}`, ok: true })
    else void add(p)
    setScanKey(k => k + 1)
  }

  return (
    <>
      <Sheet onClose={onClose} label={`Ubicación ${location.code}`} hidden={scanning || !!creating || !!preview} className="space-y-3 sm:max-w-lg">
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <h2 className="font-mono text-xl font-semibold">{location.code}</h2>
            <p className="text-xs text-tinta-suave">
              {location.description ?? 'Sin descripción'}{!location.active && <span className="ml-1 rounded bg-relleno-fuerte px-1">inactiva</span>}
            </p>
          </div>
          {onEdit && <button onClick={onEdit} className="min-h-11 rounded-lg border px-3 text-sm">Editar</button>}
        </div>

        {onEdit && <div className="flex gap-2">
          <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Agregar producto: buscar…" aria-label="Buscar producto para agregar"
                 className="min-h-11 min-w-0 flex-1 rounded-lg border px-3 text-base" />
          <button onClick={() => setScanning(true)} className="min-h-11 shrink-0 rounded-lg bg-marca-solido px-3 text-sm text-white"><ScanBarcode className="mr-1 inline size-5 align-[-0.25em]" />Escanear</button>
        </div>}
        {onEdit && matches.length > 0 && (
          <ul className="divide-y rounded-lg border">
            {matches.map(p => (
              <li key={p.id}>
                <button onClick={() => { void add(p); setQuery('') }} className="flex min-h-11 w-full items-center gap-2 px-3 py-1.5 text-left text-sm active:bg-relleno">
                  <span className="min-w-0 flex-1">{p.name}
                    {p.locations[0] && <span className="ml-1 font-mono text-xs text-tinta-suave"><MapPin className="inline size-3.5 align-[-0.15em]" />{p.locations[0].code}</span>}
                  </span>
                  <span className="text-marca-800">+ Agregar</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {flash && <p role="status" className={`rounded-lg p-2 text-sm ${flash.ok ? 'bg-listo-50 text-listo-800' : 'bg-rojo-50 text-rojo-700'}`}>{flash.text}</p>}

        {onEdit && (
          <Link to={`/inventario/ubicaciones/${location.id}/contar`}
                className="flex min-h-11 items-center justify-center gap-2 rounded-lg border border-marca-300 bg-marca-50 px-3 text-sm font-medium text-marca-900">
            <ClipboardList className="size-5" />Contar este casillero
            <span className="font-normal text-marca-800">(ubica, anota cantidades y corrige el stock)</span>
          </Link>
        )}

        <div>
          <div className="mb-1 text-xs text-tinta-suave">{products.length} producto{products.length === 1 ? '' : 's'} aquí</div>
          <ul className="max-h-[45vh] divide-y overflow-y-auto rounded-lg border">
            {products.map(p => {
              const pl = p.locations.find(l => l.location_id === location.id)!
              return (
                <li key={p.id} className="flex items-center gap-2">
                  {/* Tocar el producto abre la vista rápida (foto, stock, precio, agregar al ticket). */}
                  <button onClick={() => setPreview(p)} className="flex min-w-0 flex-1 items-center gap-2 py-1.5 pl-2 text-left active:bg-relleno"
                          aria-label={`Ver ${p.name}`}>
                    <Thumb path={p.image_path} />
                    <div className="min-w-0 flex-1">
                      <div className="line-clamp-2 text-sm">{p.name}</div>
                      <div className="text-xs text-tinta-suave">
                        <span className={p.track_stock && p.stock < 0 ? 'font-medium text-rojo-700' : ''}>stock {p.stock} {p.unit}</span>{pl.qty != null && ` · aquí ~${pl.qty}`}
                        {pl.is_primary ? ' · ★ principal' : ` · principal: ${p.locations.find(l => l.is_primary)?.code ?? '—'}`}
                      </div>
                    </div>
                    <span className="shrink-0 text-sm tabular-nums">{p.price != null ? money(p.price) : <span className="text-xs text-tinta-suave">sin precio</span>}</span>
                  </button>
                  {onEdit && (
                    <button onClick={() => mut.mutate({ op: 'remove', productId: p.id, locationId: location.id })}
                            aria-label={`Quitar ${p.name} de ${location.code}`} className="grid size-11 shrink-0 place-items-center text-tinta-suave">✕</button>
                  )}
                </li>
              )
            })}
            {!products.length && <li className="p-4 text-center text-sm text-tinta-suave">Vacía.{onEdit && ' Escanea o busca productos para agregarlos.'}</li>}
          </ul>
        </div>
      </Sheet>

      {scanning && (
        <BarcodeScanner key={scanKey} title={`Agregar a ${location.code} (escanea uno tras otro)`}
                        onClose={() => setScanning(false)} onDetected={onScan} />
      )}
      {scanning && flash && (
        <div role="status" className={`pointer-events-none fixed inset-x-3 top-[calc(var(--header-h)+1.25rem+env(safe-area-inset-top))] z-[70] rounded-lg px-4 py-2 text-center text-sm text-white shadow-lg
                                        ${flash.ok ? 'bg-listo-solido' : 'bg-rojo-solido-2'}`}>{flash.text}</div>
      )}
      {preview && (
        // Datos frescos del producto (p. ej. tras ponerle precio): se busca por id en la lista actual.
        <ProductPreviewSheet product={allProducts.find(x => x.id === preview.id) ?? preview} hereLocationId={location.id}
                             onClose={() => setPreview(null)} />
      )}
      {creating && (
        <QuickCreateSheet initialBarcode={creating} onClose={() => setCreating(null)}
                          onCreated={p => { setCreating(null); void add(p) }} />
      )}
    </>
  )
}

/** Miniatura de la foto del producto (o un recuadro vacío) para las listas. */
function Thumb({ path }: { path: string | null }) {
  return <ProductImage path={path} size="xs" className="size-10 shrink-0 rounded" />
}
