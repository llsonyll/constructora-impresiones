import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { FunctionsHttpError } from '@supabase/supabase-js'
import { supabase } from '@/lib/supabase'
import { IGV_RATE, igvBreakdown, money } from '@/lib/format'
import { todayLocal } from '@/features/sales/api'
import type { Caja, PaymentMethod } from '@/types/domain'
import { NOTE_DISCLAIMER } from '@/features/ticketera/tickets'
import { etiquetaVentas } from './variasVentas'
import type { Comprobante } from './comprobantes'
import { rucValido } from './ruc'

export type DocType = 'cotizacion' | 'nota_venta'

/** `factor`: unidades base por unidad de la línea (presentación: docena = 12); sin dato = 1. */
export interface DocItem { product_id: string | null; description: string; unit: string; qty: number; unit_price: number; factor?: number }

export interface Doc {
  id: string
  type: DocType
  series: string
  number: number
  sale_id: string | null
  customer_name: string | null
  customer_doc: string | null
  total: number
  valid_until: string | null      // YYYY-MM-DD (cotizaciones)
  voided_at: string | null
  created_at: string
  created_by: string | null
  payload: {
    items: DocItem[]
    phone?: string | null; note?: string | null; valid_days?: number        // cotización
    address?: string; payment_method?: PaymentMethod; caja?: Caja; sale_number?: number; sold_at?: string  // nota de venta
    source?: 'sol' | 'api'          // boleta/factura emitida en SOL (manual) o via API electrónica
    api_id?: string                 // UUID del documento en el servicio de facturación (source='api')
    pdf_url?: string                // URL del PDF en el servicio de facturación (source='api')
    sales?: { id: string; number: number; total: number }[]   // boleta/factura: ventas que cubre
  }
}

/** Boleta o factura emitida en el portal SOL y anotada en su venta (no se imprime desde aquí: el PDF es el de SOL). */
export type ReceiptType = 'boleta' | 'factura'
export const RECEIPT_LABEL: Record<ReceiptType, string> = { boleta: 'Boleta', factura: 'Factura' }
export interface SaleReceipt {
  id: string; type: ReceiptType; series: string; number: number
  /** Suma de las ventas que cubre. */
  total: number
  /** Ventas que cubre, esta incluida (más de una si el cliente pidió un solo comprobante por varias compras). */
  sales: { id: string; number: number; total: number }[]
}
/** EB01-15 (sin ceros a la izquierda, como lo muestra SOL). */
export const receiptNumber = (r: Pick<SaleReceipt, 'series' | 'number'>) => `${r.series}-${r.number}`

/** Leyenda de la nota de venta: es un documento interno, no un comprobante de pago (la misma va en el ticket). */
export { NOTE_DISCLAIMER }

export interface BusinessInfo { name: string; ruc: string | null; address: string | null; phone: string | null; footer: string | null }

export const DOC_LABEL: Record<DocType, string> = { cotizacion: 'Cotización', nota_venta: 'Nota de venta' }

/** COT-000012 */
export const docNumber = (d: Pick<Doc, 'series' | 'number'>) => `${d.series}-${String(d.number).padStart(6, '0')}`

export type DocStatus = 'vigente' | 'vencida' | 'vendida' | 'anulada' | 'emitida'
export const STATUS_STYLE: Record<DocStatus, string> = {
  vigente: 'bg-listo-100 text-listo-800', vencida: 'bg-relleno-fuerte text-tinta-3', vendida: 'bg-marca-100 text-marca-800',
  anulada: 'bg-rojo-100 text-rojo-700', emitida: 'bg-relleno text-tinta-2',
}
export function docStatus(d: Doc, today = todayLocal()): DocStatus {
  if (d.voided_at) return 'anulada'
  if (d.type === 'nota_venta') return 'emitida'
  if (d.sale_id) return 'vendida'
  return d.valid_until && d.valid_until < today ? 'vencida' : 'vigente'
}

/** 2026-10-22 o ISO → 22/10/2026 */
export const dateLabel = (s: string) => {
  const d = s.length === 10 ? new Date(`${s}T12:00:00`) : new Date(s)
  return d.toLocaleDateString('es-PE', { day: '2-digit', month: '2-digit', year: 'numeric' })
}

export const lineTotal = (i: Pick<DocItem, 'qty' | 'unit_price'>) => Math.round(i.qty * i.unit_price * 100) / 100

/** Texto para WhatsApp (negritas con *). */
export function shareText(d: Doc, biz?: BusinessInfo | null) {
  const lines = [
    `*${biz?.name ?? 'La Constructora'}*`,
    `${DOC_LABEL[d.type].toUpperCase()} ${docNumber(d)} · ${dateLabel(d.created_at)}`,
    d.customer_name && `Cliente: ${d.customer_name}${d.customer_doc ? ` (${d.customer_doc})` : ''}`,
    '',
    ...d.payload.items.map(i => `• ${[i.qty, i.unit, i.description].filter(Boolean).join(' ')} × ${money(i.unit_price)} = ${money(lineTotal(i))}`),
    '',
    `*Total: ${money(d.total)}*`,
    d.type === 'cotizacion' && d.valid_until && `Válida hasta el ${dateLabel(d.valid_until)}. Precios incluyen IGV.`,
    d.payload.note,
    d.type === 'nota_venta' && `_${NOTE_DISCLAIMER}_`,
  ]
  return lines.filter(l => l !== false && l != null).join('\n')
}

/** Enlace de WhatsApp: al número del cliente si es un celular peruano (9 dígitos), si no, para elegir el chat. */
export function whatsappUrl(text: string, phone?: string | null) {
  const digits = (phone ?? '').replace(/\D/g, '')
  const to = digits.length === 9 ? `51${digits}` : digits.length === 11 && digits.startsWith('51') ? digits : ''
  return `https://wa.me/${to}?text=${encodeURIComponent(text)}`
}

export function friendlyDocError(e: unknown) {
  const err = e as { code?: string; message?: string }
  if (err.code === '42501') return err.message && err.message !== 'No autorizado' ? err.message : 'No tienes permiso para esta acción.'
  if (err.message?.includes('Failed to fetch')) return 'Sin conexión: inténtalo cuando vuelva el internet.'
  return err.message ?? 'Error inesperado'
}

export const docKeys = {
  all: ['documents'] as const,
  list: (type: DocType, q: string) => ['documents', 'list', type, q] as const,
  one: (id: string) => ['documents', 'one', id] as const,
}

const toDoc = (r: Doc): Doc => ({ ...r, total: Number(r.total), payload: { ...r.payload, items: r.payload?.items ?? [] } })

/** Últimos documentos de un tipo; `q` busca por cliente, DNI/RUC o número. */
export function useDocuments(type: DocType, q: string) {
  return useQuery({
    queryKey: docKeys.list(type, q),
    queryFn: async (): Promise<Doc[]> => {
      let query = supabase.from('documents').select('*').eq('type', type).order('created_at', { ascending: false }).limit(100)
      const term = q.trim().replace(/[,()%*]/g, ' ').trim()
      if (term) {
        const num = term.match(/(\d+)\s*$/)?.[1]
        const or = [`customer_name.ilike.%${term}%`, `customer_doc.ilike.%${term}%`]
        if (num && num.length <= 9) or.push(`number.eq.${Number(num)}`)
        query = query.or(or.join(','))
      }
      const { data, error } = await query
      if (error) throw error
      return (data as Doc[]).map(toDoc)
    },
  })
}

export function useDocument(id: string | undefined) {
  return useQuery({
    queryKey: docKeys.one(id ?? ''),
    enabled: !!id,
    meta: { silent: true },
    queryFn: async (): Promise<Doc> => {
      const { data, error } = await supabase.from('documents').select('*').eq('id', id!).single()
      if (error) throw error
      return toDoc(data as Doc)
    },
  })
}

export function useBusinessInfo() {
  return useQuery({
    queryKey: ['business_info'],
    staleTime: 10 * 60_000,
    queryFn: async (): Promise<BusinessInfo> => {
      const { data, error } = await supabase.from('business_info').select('name, ruc, address, phone, footer').eq('id', 1).single()
      if (error) throw error
      return data as BusinessInfo
    },
  })
}

export function useSaveBusinessInfo() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (b: BusinessInfo) => {
      const { error } = await supabase.from('business_info').update({ ...b, updated_at: new Date().toISOString() }).eq('id', 1)
      if (error) throw error
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['business_info'] }),
  })
}

export interface QuoteInput {
  id?: string
  customer_name: string; customer_doc: string; phone: string; note: string; valid_days: number
  items: DocItem[]
}

/** Crear o editar una cotización (RPC `save_quote`: numera y recalcula el total en el servidor). */
export function useSaveQuote() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (p: QuoteInput) => {
      const { data, error } = await supabase.rpc('save_quote', { p })
      if (error) throw error
      return toDoc(data as Doc)
    },
    onSuccess: d => { qc.setQueryData(docKeys.one(d.id), d); void qc.invalidateQueries({ queryKey: ['documents', 'list'] }) },
  })
}

/** Nota de venta de una venta registrada (si ya tiene, devuelve esa con los datos del cliente al día). */
export function useCreateSaleNote() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (p: { sale_id: string; customer_name: string; customer_doc: string; address: string }) => {
      const { data, error } = await supabase.rpc('create_sale_note', { p })
      if (error) throw error
      return toDoc(data as Doc)
    },
    onSuccess: d => {
      qc.setQueryData(docKeys.one(d.id), d)
      void qc.invalidateQueries({ queryKey: ['documents', 'list'] })
      void qc.invalidateQueries({ queryKey: ['sales'] })
    },
  })
}

export function useVoidDocument() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => {
      const { data, error } = await supabase.rpc('void_document', { p_id: id })
      if (error) throw error
      return toDoc(data as Doc)
    },
    onSuccess: d => {
      qc.setQueryData(docKeys.one(d.id), d)
      void qc.invalidateQueries({ queryKey: ['documents', 'list'] })
      if (d.sale_id) {   // registro de boleta SOL quitado: su tarjeta «Emitir comprobante» se reabre
        void qc.invalidateQueries({ queryKey: ['sales'] })
        void qc.invalidateQueries({ queryKey: ['board'] })
      }
    },
  })
}

export { rucValido }

/** 32.5 → "32.50"; el valor sin IGV va con 6 decimales (sin ceros sobrantes) para que el total cuadre en SOL. */
export const plain = (n: number, max = 2) => n.toFixed(max).replace(/(\.\d{2}\d*?)0+$/, '$1')

/** Datos de una venta listos para llenar la boleta o factura en el portal SOL. */
export function solText(sale: { number: number | null; total: number; items: { description: string; qty: number; unit_price: number; subtotal: number }[] },
                        customer: { name: string; doc: string }, ventas = etiquetaVentas([sale.number])) {
  const { base, igv, total } = igvBreakdown(sale.total)
  return [
    ventas.charAt(0).toUpperCase() + ventas.slice(1),
    customer.name || customer.doc ? `Cliente: ${[customer.name, customer.doc].filter(Boolean).join(' · ')}` : null,
    '',
    ...sale.items.map((i, n) => `${n + 1}. ${i.qty} × ${i.description}\n   Precio con IGV ${plain(i.unit_price, 6)} · ` +
      `Valor unit. sin IGV ${plain(i.unit_price / (1 + IGV_RATE), 6)} · Importe ${plain(i.subtotal)}`),
    '',
    `Op. gravada ${plain(base)} · IGV ${plain(igv)} · Total ${plain(total)}`,
  ].filter(l => l != null).join('\n')
}

/** Último número registrado de una serie de SOL (para sugerir el siguiente). */
export function useLastReceiptNumber(type: ReceiptType, series: string) {
  return useQuery({
    queryKey: ['documents', 'last', type, series],
    enabled: series.length === 4,
    queryFn: async () => {
      const { data, error } = await supabase.from('documents').select('number')
        .eq('type', type).eq('series', series).order('number', { ascending: false }).limit(1)
      if (error) throw error
      return (data[0]?.number as number | undefined) ?? null
    },
  })
}

export interface ApiReceiptResult {
  api_id: string
  serie: string
  numero: number
  numero_completo: string
  estado: string
  sunat_codigo: string | null
  sunat_desc: string | null
  /** UUID en nuestra BD (documents.id); null si register_api_receipt falló. */
  document_id: string | null
}

/**
 * Abre el PDF de un comprobante electrónico a través del proxy pdf-comprobante.
 * @param formato 'a4' para ver en pantalla, 'ticket80' para imprimir.
 */
export async function abrirPdfComprobante(documentId: string, formato: 'a4' | 'ticket80' = 'a4') {
  const { data: { session } } = await supabase.auth.getSession()
  if (!session) throw new Error('Sin sesión')
  const fnUrl = `${import.meta.env.VITE_SUPABASE_URL as string}/functions/v1/pdf-comprobante`
  const res = await fetch(fnUrl, {
    method: 'POST',
    headers: { Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ document_id: documentId, formato }),
  })
  if (!res.ok) {
    const err = await res.json() as { error?: string }
    throw new Error(err.error ?? 'Error al obtener el PDF')
  }
  const blob = await res.blob()
  const url = URL.createObjectURL(blob)
  window.open(url, '_blank')
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

/**
 * Razón social de un RUC según el padrón de SUNAT (vía apis.net.pe).
 * Solo se activa con un RUC válido. Devuelve null si el servicio no está
 * disponible o el RUC no tiene razón social — nunca bloquea el flujo de emisión.
 */
export function useConsultarRuc(ruc: string) {
  return useQuery({
    queryKey: ['ruc', ruc],
    enabled: rucValido(ruc),
    staleTime: 30 * 60_000,
    retry: 0,
    meta: { silent: true },
    queryFn: async (): Promise<string | null> => {
      const { data, error } = await supabase.functions.invoke<{ razon_social: string | null }>('consultar-ruc', { body: { ruc } })
      if (error) return null
      return data?.razon_social ?? null
    },
  })
}

/** Estado del servicio de facturación electrónica (cacheado 2 min). */
export function useEstadoFacturacion() {
  return useQuery({
    queryKey: ['facturacion-status'],
    staleTime: 2 * 60_000,
    retry: 1,
    meta: { silent: true },
    queryFn: async (): Promise<{ activo: boolean; estado: string }> => {
      const { data, error } = await supabase.functions.invoke<{ activo: boolean; estado: string }>('estado-facturacion')
      if (error) return { activo: false, estado: 'error' }
      return data ?? { activo: false, estado: 'sin_respuesta' }
    },
  })
}

/** Emite una boleta o factura directamente a SUNAT via la API de facturación electrónica. */
export function useEmitirComprobante() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (p: {
      sale_id: string
      type: ReceiptType
      customer_name: string
      customer_doc: string
    }): Promise<ApiReceiptResult> => {
      const { data, error } = await supabase.functions.invoke<ApiReceiptResult>('emitir-comprobante', { body: p })
      if (error) throw error
      if (!data) throw new Error('Sin respuesta del servicio de facturación')
      return data
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['sales'] })
      void qc.invalidateQueries({ queryKey: ['documents'] })
      void qc.invalidateQueries({ queryKey: ['board'] })
    },
  })
}

export interface FiltroComprobantes { estado: string; tipo: ReceiptType | ''; desde: string; hasta: string; cliente_doc: string }

/** Comprobantes electrónicos con su estado actual en SUNAT, por páginas (función `listar-comprobantes`, solo admin). */
export function useComprobantes(filtro: FiltroComprobantes) {
  return useInfiniteQuery({
    queryKey: ['documents', 'comprobantes', filtro],
    meta: { silent: true },   // el error se muestra en la lista
    initialPageParam: null as string | null,
    queryFn: async ({ pageParam }): Promise<{ comprobantes: Comprobante[]; siguiente_cursor: string | null }> => {
      const { data, error } = await supabase.functions.invoke<{ comprobantes: Comprobante[]; siguiente_cursor: string | null }>(
        'listar-comprobantes', { body: { ...filtro, cursor: pageParam ?? '' } })
      if (error) {
        // El motivo viene en el cuerpo de la respuesta; el mensaje de supabase-js es genérico y en inglés.
        const cuerpo = error instanceof FunctionsHttpError
          ? await (error.context as Response).json().catch(() => null) as { error?: string } | null : null
        throw new Error(cuerpo?.error ?? 'No se pudo consultar el servicio de facturación. Revisa la conexión e inténtalo de nuevo.')
      }
      if (!data) throw new Error('Sin respuesta del servicio de facturación')
      return data
    },
    getNextPageParam: p => p.siguiente_cursor,
  })
}

/**
 * Anota en la venta la boleta o factura emitida en SOL (RPC `register_sol_receipt`). `sale_ids`: otras ventas que cubre
 * el mismo comprobante; si ya estaba registrado en `sale_id`, se le suman.
 */
export function useRegisterSolReceipt() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (p: { sale_id: string; sale_ids?: string[]; type: ReceiptType; series: string; number: string; customer_name: string; customer_doc: string }) => {
      const { data, error } = await supabase.rpc('register_sol_receipt', { p })
      if (error) throw error
      return toDoc(data as Doc)
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['sales'] })
      void qc.invalidateQueries({ queryKey: ['documents'] })
      void qc.invalidateQueries({ queryKey: ['board'] })   // la tarjeta «Emitir comprobante» de la venta se cierra sola
    },
  })
}
