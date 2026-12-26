/**
 * Edge Function: emitir-comprobante
 * Recibe una venta del POS y la emite a SUNAT via la API de facturación electrónica.
 * El Idempotency-Key (sale_id) garantiza que reintentos devuelvan el mismo comprobante.
 */
import { createClient } from 'jsr:@supabase/supabase-js@2'

const FACTURACION_URL = Deno.env.get('FACTURACION_API_URL') ?? ''
const FACTURACION_KEY = Deno.env.get('FACTURACION_API_KEY') ?? ''
const EMISOR_RUC = '10238796771'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })

  const authHeader = req.headers.get('Authorization')
  if (!authHeader) return Response.json({ error: 'Sin autorización' }, { status: 401, headers: CORS })

  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_ANON_KEY')!,
    { global: { headers: { Authorization: authHeader } } },
  )

  const { sale_id, type, customer_name, customer_doc } = await req.json() as {
    sale_id: string
    type: 'boleta' | 'factura'
    customer_name: string
    customer_doc: string
  }

  // Buscar la venta con sus ítems
  const { data: sale, error: saleErr } = await supabase
    .from('sales')
    .select('id, number, total, sold_at, sale_items(description, qty, unit_price, subtotal, returns_item_id)')
    .eq('id', sale_id)
    .single()

  if (saleErr || !sale) {
    return Response.json({ error: 'Venta no encontrada' }, { status: 404, headers: CORS })
  }

  // Validaciones de cliente
  const docClean = (customer_doc ?? '').replace(/\s/g, '')
  if (type === 'factura' && !docClean) {
    return Response.json({ error: 'La factura necesita el RUC del cliente' }, { status: 422, headers: CORS })
  }

  // Construir datos del cliente
  const cliente = type === 'factura'
    ? { tipo_documento: '6', numero: docClean, razon_social: customer_name }
    : docClean
      ? { tipo_documento: '1', numero: docClean, razon_social: customer_name || 'Sin nombre' }
      : { tipo_documento: '0', numero: '00000000', razon_social: 'CLIENTE VARIOS' }

  // Ítems: excluir devoluciones (qty negativa o returns_item_id)
  const saleItems = sale.sale_items as {
    description: string; qty: number; unit_price: number
    subtotal: number; returns_item_id: number | null
  }[]
  const items = saleItems
    .filter(i => i.qty > 0 && !i.returns_item_id)
    .map(i => ({
      descripcion: i.description,
      cantidad: Number(i.qty),
      precio_unitario: Number(i.unit_price),
      tipo_afectacion_igv: '10',
    }))

  if (items.length === 0) {
    return Response.json({ error: 'La venta no tiene ítems para emitir' }, { status: 422, headers: CORS })
  }

  // Llamar a la API de facturación (Idempotency-Key = sale_id evita duplicados en reintentos)
  const serie = type === 'factura' ? 'F001' : 'B001'
  const resp = await fetch(`${FACTURACION_URL}/v1/documentos`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${FACTURACION_KEY}`,
      'Content-Type': 'application/json',
      'Prefer': 'wait=25',
      'Idempotency-Key': sale_id,
    },
    body: JSON.stringify({ emisor: EMISOR_RUC, tipo_documento: type === 'factura' ? '01' : '03', serie, cliente, items }),
  })

  const doc = await resp.json()
  if (!resp.ok) {
    return Response.json(
      { error: doc.title ?? 'Error al emitir el comprobante', detail: doc },
      { status: resp.status, headers: CORS },
    )
  }

  const pdfUrl = `${FACTURACION_URL}${doc.links?.pdf ?? ''}`

  // Registrar el comprobante en la BD del POS
  const { data: registeredDoc, error: rpcErr } = await supabase.rpc('register_api_receipt', {
    p: {
      sale_id,
      type,
      series: doc.serie,
      number: String(doc.numero),
      customer_name: customer_name || null,
      customer_doc: docClean || null,
      api_id: doc.id,
      sunat_estado: doc.estado,
      pdf_url: pdfUrl,
    },
  })

  if (rpcErr) {
    // La emisión en SUNAT fue exitosa; solo falló el registro local.
    // Se devuelve el resultado igualmente para que el cajero vea el comprobante.
    console.error('register_api_receipt falló:', rpcErr.message)
  }

  return Response.json(
    {
      api_id: doc.id as string,
      document_id: (registeredDoc as { id?: string } | null)?.id ?? null,
      serie: doc.serie as string,
      numero: doc.numero as number,
      numero_completo: doc.numero_completo as string,
      estado: doc.estado as string,
      sunat_codigo: (doc.sunat?.codigo ?? null) as string | null,
      sunat_desc: (doc.sunat?.descripcion ?? null) as string | null,
    },
    { headers: CORS },
  )
})
