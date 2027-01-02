/**
 * Edge Function: listar-comprobantes
 * Lista paginada de los comprobantes emitidos por la API de facturación, con su estado actual en SUNAT.
 * El estado se lee siempre del servicio (en `documents` solo queda el del momento de emitir) y cada comprobante
 * se cruza con su registro en el POS para mostrar la venta. Solo admin: la lista incluye las ventas de todos.
 *
 * Cuerpo: { estado?, tipo?: 'boleta' | 'factura', cliente_doc?, desde?, hasta?, cursor? }   (fechas AAAA-MM-DD)
 * Respuesta: { comprobantes: [...], siguiente_cursor: string | null }
 */
import { createClient } from 'jsr:@supabase/supabase-js@2'

const FACTURACION_URL = Deno.env.get('FACTURACION_API_URL') ?? ''
const FACTURACION_KEY = Deno.env.get('FACTURACION_API_KEY') ?? ''
const EMISOR_RUC = '10238796771'
const POR_PAGINA = 25

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

const ESTADOS = ['pendiente', 'enviado', 'aceptado', 'observado', 'rechazado', 'anulacion_pendiente', 'anulado']
const TIPOS: Record<string, string> = { factura: '01', boleta: '03' }
const FECHA = /^\d{4}-\d{2}-\d{2}$/

interface DocumentoApi {
  id: string
  tipo_documento: string
  numero_completo: string
  fecha_emision: string
  cliente: { tipo_documento: string; numero: string; razon_social: string }
  totales: { importe_total: number }
  estado: string
  sunat: { codigo: string | null; descripcion: string | null; observaciones?: { codigo: string; descripcion: string }[] }
}

const error = (mensaje: string, status: number) => Response.json({ error: mensaje }, { status, headers: CORS })

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })

  const authHeader = req.headers.get('Authorization')
  if (!authHeader) return error('Sin autorización', 401)

  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_ANON_KEY')!,
    { global: { headers: { Authorization: authHeader } } },
  )
  const { data: { user } } = await supabase.auth.getUser(authHeader.replace(/^Bearer\s+/i, ''))
  if (!user) return error('Sin sesión', 401)
  const { data: perfil } = await supabase.from('profiles').select('role, active').eq('id', user.id).maybeSingle()
  if (!perfil?.active || perfil.role !== 'admin') return error('Solo el administrador puede ver los comprobantes', 403)

  const f = await req.json().catch(() => ({})) as Record<string, string | undefined>
  if (f.estado && !ESTADOS.includes(f.estado)) return error('Estado inválido', 422)
  if (f.tipo && !TIPOS[f.tipo]) return error('Tipo de comprobante inválido', 422)
  if ((f.desde && !FECHA.test(f.desde)) || (f.hasta && !FECHA.test(f.hasta))) return error('Fecha inválida', 422)

  const consulta = new URLSearchParams({ emisor: EMISOR_RUC, limite: String(POR_PAGINA) })
  if (f.estado) consulta.set('estado', f.estado)
  if (f.tipo) consulta.set('tipo_documento', TIPOS[f.tipo])
  if (f.cliente_doc) consulta.set('cliente_num_doc', f.cliente_doc)
  if (f.desde) consulta.set('fecha_desde', f.desde)
  if (f.hasta) consulta.set('fecha_hasta', f.hasta)
  if (f.cursor) consulta.set('cursor', f.cursor)

  let lista: { data: DocumentoApi[]; siguiente_cursor: string | null }
  try {
    const resp = await fetch(`${FACTURACION_URL}/v1/documentos?${consulta}`, {
      headers: { Authorization: `Bearer ${FACTURACION_KEY}` },
      signal: AbortSignal.timeout(15_000),
    })
    if (!resp.ok) {
      console.error('La API de facturación respondió', resp.status, await resp.text())
      return error(resp.status === 401 || resp.status === 403
        ? 'El servicio de facturación no autorizó la consulta: revise la clave del POS'
        : 'El servicio de facturación no pudo dar la lista', 502)
    }
    lista = await resp.json()
  } catch (e) {
    console.error('La API de facturación no responde:', e)
    return error('El servicio de facturación no responde', 502)
  }

  // Cruce con el registro del POS (la venta). El que no está se emitió en SUNAT pero no quedó anotado aquí.
  const ids = lista.data.map(d => d.id)
  const registros = new Map<string, { id: string; voided_at: string | null; venta: number | null }>()
  if (ids.length) {
    const { data, error: docErr } = await supabase.from('documents')
      .select('id, voided_at, payload').in('payload->>api_id', ids)
    if (docErr) {
      console.error('No se pudo cruzar con documents:', docErr.message)
      return error('No se pudieron leer las ventas de los comprobantes', 500)
    }
    for (const d of data) {
      const p = d.payload as { api_id: string; sale_number?: number }
      registros.set(p.api_id, { id: d.id, voided_at: d.voided_at, venta: p.sale_number ?? null })
    }
  }

  return Response.json({
    comprobantes: lista.data.map(d => {
      const r = registros.get(d.id)
      return {
        api_id: d.id,
        tipo_documento: d.tipo_documento,
        numero_completo: d.numero_completo,
        fecha_emision: d.fecha_emision,
        cliente_nombre: d.cliente.razon_social,
        cliente_doc: d.cliente.numero,
        total: d.totales.importe_total,
        estado: d.estado,
        sunat_codigo: d.sunat.codigo,
        sunat_desc: d.sunat.descripcion,
        observaciones: (d.sunat.observaciones ?? []).map(o => o.descripcion),
        document_id: r?.id ?? null,
        venta: r?.venta ?? null,
        registro_quitado: !!r?.voided_at,
      }
    }),
    siguiente_cursor: lista.siguiente_cursor,
  }, { headers: CORS })
})
