import Dexie, { type Table } from 'dexie'
import type { Category, Location, PendingSale, Product, SynonymRow } from '@/types/domain'

/** Base local (IndexedDB): catálogo, categorías, sinónimos y ubicaciones en caché + cola de ventas por sincronizar. */
class LocalDB extends Dexie {
  products!: Table<Product, string>
  outbox!: Table<PendingSale, string>
  categories!: Table<Category, number>
  synonyms!: Table<SynonymRow, number>
  locations!: Table<Location, number>

  constructor() {
    super('la-constructora')
    this.version(1).stores({
      products: 'id, sku, barcode, name, category_id',
      outbox: 'id, status, sold_at',
    })
    this.version(2).stores({ categories: 'id' })
    this.version(3).stores({ synonyms: 'id' })
    this.version(4).stores({ locations: 'id' })
  }
}

export const localDb = new LocalDB()
