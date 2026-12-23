import { useMemo } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/features/auth/AuthProvider'
import { dayKey } from '@/features/agenda/agenda'
import type { Role } from '@/types/domain'
import { type Card, type CardKind, type CardStatus, type Visibility, myAlerts } from './board'

export const boardKeys = { all: ['board'] as const, staff: ['board', 'staff'] as const }

/** Días que una tarjeta hecha sigue a la vista en la columna «Hecho». */
export const DONE_DAYS = 7

const COLS = `id, kind, title, details, status, visibility, assignee_id, urgent, due_date, person, amount, product_id, qty,
  location_id, provider_id, purchase_order_id, document_id, need_id, created_by, created_at, done_at, done_by,
  sale_id, receipt_type, customer_doc, phone,
  locations(code), providers(name), purchase_orders(number, status), documents(type, series, number, total), sales(number, total),
  product_needs(status, purchase_orders(number))`

type Row = Omit<Card, 'location_code' | 'provider_name' | 'po_number' | 'po_status' | 'doc_label' | 'doc_type' | 'doc_total' | 'need_status' | 'need_po_number'
  | 'sale_number' | 'sale_total' | 'amount' | 'qty'> & {
  amount: string | number | null
  qty: string | number | null
  locations: { code: string } | null
  providers: { name: string } | null
  purchase_orders: { number: number; status: string } | null
  documents: { type: string; series: string; number: number; total: string | number } | null
  sales: { number: number; total: string | number } | null
  product_needs: { status: string; purchase_orders: { number: number } | null } | null
}

const num = (v: string | number | null) => (v == null ? null : Number(v))
/** COT-000012 para la cotización; EB01-125 para la boleta o factura (como lo muestra SOL). */
const docLabel = (d: { type: string; series: string; number: number }) =>
  d.type === 'boleta' || d.type === 'factura' ? `${d.series}-${Number(d.number)}` : `${d.series}-${String(d.number).padStart(6, '0')}`

/**
 * Tarjetas abiertas (todas) y las hechas de los últimos días. RLS ya deja fuera las personales de otros. Proveedor,
 * orden y faltante solo llegan a admin y almacén; la cotización y el comprobante, a admin y cajero; la venta, al admin
 * y al cajero que la cobró.
 */
export function useBoard(enabled = true) {
  return useQuery({
    queryKey: boardKeys.all,
    enabled,
    refetchInterval: 60_000,
    queryFn: async (): Promise<Card[]> => {
      const since = new Date(Date.now() - DONE_DAYS * 86400_000).toISOString()
      const { data, error } = await supabase.from('board_cards').select(COLS)
        .or(`status.neq.hecho,done_at.gte.${since}`)
        .order('created_at', { ascending: false }).limit(1000)
      if (error) throw error
      return (data as unknown as Row[]).map(({ locations, providers, purchase_orders, documents, sales, product_needs, amount, qty, ...c }) => ({
        ...c, amount: num(amount), qty: num(qty),
        location_code: locations?.code ?? null,
        provider_name: providers?.name ?? null,
        po_number: purchase_orders?.number ?? null, po_status: purchase_orders?.status ?? null,
        doc_label: documents ? docLabel(documents) : null, doc_type: documents?.type ?? null, doc_total: num(documents?.total ?? null),
        sale_number: sales?.number ?? null, sale_total: num(sales?.total ?? null),
        need_status: product_needs?.status ?? null, need_po_number: product_needs?.purchase_orders?.number ?? null,
      }))
    },
  })
}

/** Tarjetas «Emitir comprobante» por venta (para marcar en «Hoy» las ventas que esperan su boleta o factura). */
export function useReceiptCards(enabled = true) {
  const { data } = useBoard(enabled)
  return useMemo(() => new Map((data ?? []).filter(c => c.kind === 'comprobante' && c.sale_id).map(c => [c.sale_id!, c])), [data])
}

/** El comprobante ya se le envió al cliente por WhatsApp: la tarjeta queda hecha (sin hook: sirve tras cerrar la hoja). */
export async function markReceiptSent(cardId: string) {
  const { error } = await supabase.from('board_cards').update({ status: 'hecho' }).eq('id', cardId).neq('status', 'hecho')
  if (error) throw error
}

/** Aviso del menú: lo abierto asignado a mí (rojo si hay urgente o vencido). */
export function useBoardAlerts(enabled = true) {
  const { profile } = useAuth()
  const { data } = useBoard(enabled)
  const today = dayKey()
  return useMemo(() => (data && profile ? myAlerts(data, profile.id, today) : { count: 0, red: false }), [data, profile, today])
}

export interface StaffMember { id: string; full_name: string; role: Role }

/** Personas activas a las que se puede asignar (nombre y rol; profiles solo deja ver el propio). */
export function useStaff() {
  return useQuery({
    queryKey: boardKeys.staff,
    staleTime: 10 * 60_000,
    queryFn: async (): Promise<StaffMember[]> => {
      const { data, error } = await supabase.rpc('staff_directory')
      if (error) throw error
      return data as StaffMember[]
    },
  })
}

export interface CardInput {
  id?: string
  kind: CardKind
  title: string
  details: string | null
  visibility: Visibility
  assignee_id: string | null
  urgent: boolean
  due_date: string | null
  person: string | null
  amount: number | null
  product_id: string | null
  qty: number | null
  location_id: number | null
  provider_id: string | null
  purchase_order_id: string | null
  receipt_type: 'boleta' | 'factura' | null
  customer_doc: string | null
  phone: string | null
}

export function useSaveCard() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, ...fields }: CardInput) => {
      const row = Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, typeof v === 'string' ? v.trim() || null : v]))
      const { data, error } = id
        ? await supabase.from('board_cards').update(row).eq('id', id).select('id')
        : await supabase.from('board_cards').insert(row).select('id')
      if (error) throw error
      if (!data?.length) throw { code: '42501' }
      return (data[0] as { id: string }).id
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: boardKeys.all }),
  })
}

type PatchInput = { id: string; status?: CardStatus; assignee_id?: string | null }
/** Sin las claves en undefined (no se tocan). */
const defined = <T extends object>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>

/** Cambia columnas de una tarjeta (estado, tomarla…) y actualiza la caché al instante. */
export function usePatchCard() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, ...patch }: PatchInput) => {
      const { data, error } = await supabase.from('board_cards').update(defined(patch)).eq('id', id).select('id')
      if (error) throw error
      if (!data?.length) throw { code: '42501' }
    },
    onMutate: ({ id, ...patch }) => {
      qc.setQueryData<Card[]>(boardKeys.all, cs => cs?.map(c => c.id !== id ? c : {
        ...c, ...defined(patch), done_at: patch.status === 'hecho' ? new Date().toISOString() : patch.status ? null : c.done_at,
      }))
    },
    onSettled: () => qc.invalidateQueries({ queryKey: boardKeys.all }),
  })
}

export function useDeleteCard() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => {
      const { data, error } = await supabase.from('board_cards').delete().eq('id', id).select('id')
      if (error) throw error
      if (!data?.length) throw { code: '42501' }
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: boardKeys.all }),
  })
}

/** La orden creada desde la tarjeta «Orden de compra» queda enlazada (se cierra sola al enviarla). */
export async function linkCardToOrder(cardId: string, poId: string) {
  const { error } = await supabase.from('board_cards').update({ purchase_order_id: poId }).eq('id', cardId).is('purchase_order_id', null)
  if (error) throw error
}

/** La cotización guardada desde la tarjeta «Hacer cotización» queda enlazada y la tarjeta, hecha. */
export async function linkCardToQuote(cardId: string, documentId: string) {
  const { error } = await supabase.from('board_cards').update({ document_id: documentId, status: 'hecho' }).eq('id', cardId).is('document_id', null)
  if (error) throw error
}

export function friendlyBoardError(e: unknown) {
  const err = e as { code?: string; message?: string }
  if (/^(Solo quien|El faltante|Una falta|La venta del comprobante)/.test(err.message ?? '')) return err.message!
  if (err.code === '42501' || /row-level security/i.test(err.message ?? '')) return 'No tienes permiso: solo quien la anotó o el administrador puede cambiarla.'
  if (/board_cards_factura_ruc/.test(err.message ?? '')) return 'La factura va con RUC.'
  if (err.code === '23514') return 'Revisa los datos: la cantidad y el monto deben ser mayores que 0.'
  return err.message ?? 'Error inesperado'
}
