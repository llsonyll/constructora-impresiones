import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'
import type { FurnitureType, Location } from '@/types/domain'

export const FURNITURE_LABEL: Record<FurnitureType, string> = { estante: 'Estante', vitrina: 'Vitrina', mostrador: 'Mostrador', techo: 'Techo', panel: 'Panel', colgador: 'Colgador', deposito: 'Depósito' }
export const LOCATION_RE = /^[A-Z]\d+(-[A-Z])?-N\d+(-[A-Z])?$/

/**
 * Tipos con un solo nivel (N1) y sin cuerpos: en la app no se muestra el N1 y se buscan por la forma corta.
 * Colgador: C1, C2… con tramos de la barra. Depósito: D1 (fuera de la ferretería), con zonas si hiciera falta.
 */
export const isSingleLevel = (t: FurnitureType | undefined) => t === 'colgador' || t === 'deposito'
/** Letra que se propone al crear un mueble de un solo nivel (C2, D2…). */
export const SINGLE_LEVEL_LETTER: Partial<Record<FurnitureType, string>> = { colgador: 'C', deposito: 'D' }

/** Para buscar sin importar mayúsculas ni tildes ("deposito" encuentra "Depósito"). */
export const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().trim()

/** La ubicación coincide por descripción o por tipo de mueble (p. ej. "deposito" → D1). */
export function matchesText(l: Location, q: string) {
  const t = fold(q)
  return t.length >= 2 && (fold(l.description ?? '').includes(t) || fold(FURNITURE_LABEL[l.furniture_type] ?? '').startsWith(t))
}

/** Orden físico: mueble (E0, E1… E10), cuerpo, nivel de arriba hacia abajo, sección de izquierda a derecha. */
export function compareLocations(a: Location, b: Location) {
  const n = (f: string) => [f[0], Number(f.slice(1))] as const
  const [fa, na] = n(a.furniture), [fb, nb] = n(b.furniture)
  return fa.localeCompare(fb) || na - nb || (a.body ?? '').localeCompare(b.body ?? '')
    || a.level - b.level || (a.slot ?? '').localeCompare(b.slot ?? '')
}

/** "e2 n5", "E2N5" o "e2-n5" → "E2-N5" (para buscar escribiendo como sea). */
export function normalizeCode(s: string) {
  const compact = s.toUpperCase().replace(/[\s_.\-]+/g, '')
  const m = compact.match(/^([A-Z]\d+)([A-Z](?=N))?(N\d+)?([A-Z])?$/)
  return m ? [m[1], m[2], m[3], m[4]].filter(Boolean).join('-') : s.toUpperCase().trim().replace(/\s+/g, '-')
}

/**
 * Colgadores y depósitos tienen un solo nivel y en la app no se muestra: "C1-A" o "D1" (ya normalizado) → "C1-N1-A" / "D1-N1".
 * Devuelve null si el código no tiene esa forma corta.
 */
export function shortLevelCode(code: string) {
  const m = code.match(/^([A-Z]\d+)(?:-([A-Z]))?$/)
  return m ? `${m[1]}-N1${m[2] ? `-${m[2]}` : ''}` : null
}

/** Busca por código exacto o, en colgadores y depósitos, por la forma corta sin nivel. */
export function findByCode(locations: Location[], code: string) {
  const alt = shortLevelCode(code)
  return locations.find(l => l.code === code) ?? (alt ? locations.find(l => isSingleLevel(l.furniture_type) && l.code === alt) : undefined)
}

export const locationKeys = { all: ['locations'] as const }

export function useLocations() {
  return useQuery({
    queryKey: locationKeys.all,
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<Location[]> => {
      const { data, error } = await supabase.from('locations')
        .select('id, code, furniture, body, level, slot, furniture_type, description, active')
      if (error) throw error
      return (data as Location[]).sort(compareLocations)
    },
  })
}

export type LocationInput = Pick<Location, 'furniture' | 'body' | 'level' | 'slot' | 'furniture_type' | 'description' | 'active'> & { id?: number }

export function friendlyLocationError(e: unknown) {
  const err = e as { code?: string; message?: string }
  if (err.code === '23505') return 'Ya existe una ubicación con ese código.'
  if (err.code === '23503') return err.message?.startsWith('La ubicación') ? err.message : 'Tiene productos asignados: no se puede eliminar. Desactívala o quita los productos primero.'
  if (err.code === '23514' && err.message?.includes('locations_colgador_shape')) return 'Un colgador tiene un solo nivel (N1) y no lleva cuerpo.'
  if (err.code === '23514' && err.message?.includes('locations_deposito_shape')) return 'Un depósito tiene un solo nivel (N1) y no lleva cuerpo.'
  if (err.code === '23514') return 'Código inválido. Formato: MUEBLE[-CUERPO]-NIVEL[-SECCIÓN], p. ej. E2-N5 o E0-B-N2-F.'
  if (err.code === '42501') return 'No tienes permiso para esta acción.'
  return err.message ?? 'Error inesperado'
}

export function useSaveLocation() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, ...fields }: LocationInput) => {
      const q = id ? supabase.from('locations').update(fields).eq('id', id) : supabase.from('locations').insert(fields)
      const { data, error } = await q.select('id').single()
      if (error) throw error
      return data.id as number
    },
    onSuccess: () => { void qc.invalidateQueries({ queryKey: locationKeys.all }); void qc.invalidateQueries({ queryKey: ['inventory'] }) },
  })
}

export function useDeleteLocation() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (id: number) => {
      const { error } = await supabase.from('locations').delete().eq('id', id)
      if (error) throw error
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: locationKeys.all }),
  })
}

type Assign =
  | { op: 'add'; productId: string; locationId: number; primary?: boolean }
  | { op: 'remove'; productId: string; locationId: number }
  | { op: 'primary'; productId: string; locationId: number }
  | { op: 'qty'; productId: string; locationId: number; qty: number | null }

/** Asignar, quitar, marcar principal o poner cantidad referencial. Los triggers mantienen una sola principal. */
export function useProductLocation() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (a: Assign) => {
      const t = supabase.from('product_locations')
      const key = { product_id: a.productId, location_id: a.locationId }
      const { error } =
        a.op === 'add' ? await t.upsert({ ...key, ...(a.primary ? { is_primary: true } : {}) }, { onConflict: 'product_id,location_id', ignoreDuplicates: !a.primary })
        : a.op === 'remove' ? await t.delete().match(key)
        : a.op === 'primary' ? await t.update({ is_primary: true }).match(key)
        : await t.update({ qty: a.qty }).match(key)
      if (error) throw error
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['inventory'] }),
  })
}

export interface ReshapeInput {
  furniture: string
  body: string | null
  levels: number          // 0 = eliminar el mueble (o cuerpo) completo
  slots: number           // 0 = niveles enteros; n = secciones A…
  new_furniture?: string
  furniture_type?: FurnitureType
}

/** Corrige un mueble entero en una transacción (RPC reshape_furniture); nunca borra casillas con productos. */
export function useReshapeFurniture() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (p: ReshapeInput) => {
      const { data, error } = await supabase.rpc('reshape_furniture', { p })
      if (error) throw error
      return data as { creadas: number; eliminadas: number; modificadas: number; mueble: string }
    },
    onSuccess: () => { void qc.invalidateQueries({ queryKey: locationKeys.all }); void qc.invalidateQueries({ queryKey: ['inventory'] }) },
  })
}

/** Agrega un nivel en la posición `at` (RPC insert_level): los de esa posición hacia abajo corren +1 con sus productos. */
export function useInsertLevel() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (p: { furniture: string; body: string | null; at: number; slots: number; description?: string }) => {
      const { data, error } = await supabase.rpc('insert_level', { p })
      if (error) throw error
      return data as { nivel: string; renumeradas: number }
    },
    onSuccess: () => { void qc.invalidateQueries({ queryKey: locationKeys.all }); void qc.invalidateQueries({ queryKey: ['inventory'] }) },
  })
}

/** Intercambia dos niveles (RPC swap_levels): cada uno se lleva sus secciones y productos. */
export function useSwapLevels() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (p: { furniture: string; body: string | null; a: number; b: number }) => {
      const { error } = await supabase.rpc('swap_levels', { p })
      if (error) throw error
    },
    onSuccess: () => { void qc.invalidateQueries({ queryKey: locationKeys.all }); void qc.invalidateQueries({ queryKey: ['inventory'] }) },
  })
}

/** Resultado de count_location: cuántos quedaron ubicados, quitados y ajustados, y a cuáles no se les tocó el stock. */
export interface CountLocationResult {
  ubicados: number
  quitados: number
  ajustados: number
  sin_ajuste: { product_id: string; name: string; pendientes: string[] }[]
}

/** Conteo de un casillero en una transacción (RPC count_location): ubica, anota la cantidad y ajusta el stock. */
export function useCountLocation() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (p: { location_id: number; note?: string; items: { product_id: string; counted: number; counted_at: string; remove?: boolean }[] }) => {
      const { data, error } = await supabase.rpc('count_location', { p })
      if (error) throw error
      return data as CountLocationResult
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['inventory'] }),
  })
}

/** Una línea a mover: de una ubicación a otra (reponer) o solo sumar al destino (compra recibida, sin `from`). */
export interface MoveItem { product_id: string; to_location_id: number; qty: number; from_location_id?: number }

/** Mover mercadería entre ubicaciones (RPC move_to_location, una transacción). No cambia el stock. */
export function useMoveToLocation() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (items: MoveItem[]) => {
      const { data, error } = await supabase.rpc('move_to_location', { p: { items } })
      if (error) throw error
      return data as number
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['inventory'] }),
  })
}

/** Ids de las ubicaciones de tipo depósito (D1…), para separar tienda y depósito. */
export const depotIds = (locations: Location[]) => new Set(locations.filter(l => l.furniture_type === 'deposito').map(l => l.id))
