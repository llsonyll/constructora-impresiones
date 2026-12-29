import { useSyncExternalStore } from 'react'
import { localDb } from '@/db/local'
import { fetchAll, supabase } from '@/lib/supabase'
import type { Category, Location, PendingSale, Product, SynonymRow } from '@/types/domain'
import { isTransient } from './syncError'

/** Descarga el catálogo activo, las categorías (con su caja), los sinónimos de búsqueda y las ubicaciones, y los guarda para uso offline. */
export async function refreshCatalog(): Promise<number> {
  const [prods, cats, syns, locs] = await Promise.all([
    // Paginado: Supabase devuelve como mucho 1000 filas por consulta.
    fetchAll(async (from, to) => await supabase.from('products')
      .select('id, sku, barcode, name, brand, category_id, unit, price, stock, min_stock, active, image_path, track_stock, job_sources, job_color, job_duplex, job_keywords, presentations, aliases, product_locations(is_primary, locations(code))')
      .eq('active', true).order('id').range(from, to)),
    supabase.from('categories').select('id, name, caja'),
    supabase.from('search_synonyms').select('id, terms'),
    supabase.from('locations').select('id, code, furniture, body, level, slot, furniture_type, description, active'),
  ])
  if (cats.error) throw cats.error
  if (syns.error) throw syns.error
  type Row = Product & { product_locations: { is_primary: boolean; locations: { code: string } | null }[] }
  // Ubicaciones como lista de códigos, la principal primero (solo informativo en el POS).
  const data = (prods as unknown as Row[]).map(({ product_locations, ...p }) => ({
    ...p,
    locations: [...product_locations].sort((a, b) => Number(b.is_primary) - Number(a.is_primary))
      .map(l => l.locations?.code).filter((c): c is string => !!c),
  }))
  await localDb.transaction('rw', localDb.products, localDb.categories, localDb.synonyms, localDb.locations, async () => {
    await localDb.products.clear()
    await localDb.products.bulkPut(data as Product[])
    await localDb.categories.clear()
    await localDb.categories.bulkPut(cats.data as Category[])
    await localDb.synonyms.clear()
    await localDb.synonyms.bulkPut(syns.data as SynonymRow[])
    // Solo sirven para el dibujo del mueble: si fallan, quedan las guardadas y el catálogo se actualiza igual.
    if (!locs.error) {
      await localDb.locations.clear()
      await localDb.locations.bulkPut(locs.data as Location[])
    }
  })
  return data.length
}

let syncing = false

// ¿El último envío encontró el servidor sin responder (con internet)? Lo muestra el POS mientras haya ventas en cola.
let serverDown = false
const serverListeners = new Set<() => void>()
function setServerDown(down: boolean) {
  if (down === serverDown) return
  serverDown = down
  serverListeners.forEach(l => l())
}
export function useServerDown(): boolean {
  return useSyncExternalStore(l => { serverListeners.add(l); return () => { serverListeners.delete(l) } }, () => serverDown)
}

export interface FlushResult { sent: number; failed: number; newFailed: number }

/** Envía las ventas pendientes en orden. Idempotente: reintentar es seguro. */
export async function flushOutbox(): Promise<FlushResult> {
  if (syncing || !navigator.onLine) return { sent: 0, failed: 0, newFailed: 0 }
  syncing = true
  let sent = 0, failed = 0, newFailed = 0
  try {
    const pending = await localDb.outbox.orderBy('sold_at').toArray()
    for (const sale of pending) {
      const { total: _t, status: _s, error: _e, attempts: _a, quote_id, receipt_request, ...payload } = sale
      const res = await supabase.rpc('create_sale', { p_sale: payload })
      // Sin internet o servidor caído: la venta sigue «por sincronizar» (no es culpa de la venta) y se corta hasta el
      // próximo intento; las demás fallarían igual.
      if (isTransient(res)) { setServerDown(navigator.onLine); break }
      setServerDown(false)
      if (!res.error) {
        // Venta de una cotización: queda marcada como vendida. Si falla, la venta ya está; solo no se enlaza.
        if (quote_id) await supabase.rpc('link_quote_sale', { p_quote: quote_id, p_sale: sale.id })
        // Boleta o factura pedida al cobrar: su tarjeta en el tablero (idempotente por venta). Sin internet o con el
        // servidor caído, la venta queda en la cola y se reintenta todo (create_sale tampoco duplica); otro error no
        // debe trabar la venta.
        if (receipt_request) {
          const r = await supabase.rpc('request_sale_receipt', { p: { ...receipt_request, sale_id: sale.id } })
          if (isTransient(r)) { setServerDown(navigator.onLine); break }
          if (r.error) console.warn('request_sale_receipt', r.error.message)
        }
        await localDb.outbox.delete(sale.id)
        sent++
      } else {
        // La RPC rechazó la venta: queda «con error» y se sigue con las demás.
        // newFailed solo cuenta la primera vez que una venta falla (transición pending → error).
        if (sale.status !== 'error') newFailed++
        failed++
        await localDb.outbox.update(sale.id, {
          status: 'error', error: res.error.message, attempts: sale.attempts + 1,
        } satisfies Partial<PendingSale>)
      }
    }
  } finally {
    syncing = false
  }
  return { sent, failed, newFailed }
}

export function startAutoSync(onDone?: (result: FlushResult) => void) {
  const run = () => flushOutbox().then(r => onDone?.(r))
  window.addEventListener('online', run)
  const t = setInterval(run, 30_000)
  run()
  return () => { window.removeEventListener('online', run); clearInterval(t) }
}
