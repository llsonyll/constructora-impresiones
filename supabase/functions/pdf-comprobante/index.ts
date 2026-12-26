/**
 * Edge Function: pdf-comprobante
 * Proxy autenticado para obtener el PDF de un comprobante electrónico.
 * El cliente envía su JWT; esta función agrega el API key del servicio de facturación.
 * Soporta formato=a4 (default) y formato=ticket80.
 */
import { createClient } from 'jsr:@supabase/supabase-js@2'

const FACTURACION_URL = Deno.env.get('FACTURACION_API_URL') ?? ''
const FACTURACION_KEY = Deno.env.get('FACTURACION_API_KEY') ?? ''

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

  const { document_id, formato = 'a4' } = await req.json() as {
    document_id: string
    formato?: 'a4' | 'ticket80' | 'ticket58'
  }

  // Buscar el documento via RLS (el cajero solo ve sus ventas).
  const { data: doc, error: docErr } = await supabase
    .from('documents')
    .select('payload')
    .eq('id', document_id)
    .single()

  if (docErr || !doc) {
    return Response.json({ error: 'Documento no encontrado' }, { status: 404, headers: CORS })
  }

  const apiId = (doc.payload as Record<string, unknown>)?.api_id as string | undefined
  if (!apiId) {
    return Response.json({ error: 'Este documento no tiene PDF en el servicio de facturación' }, { status: 422, headers: CORS })
  }

  const resp = await fetch(`${FACTURACION_URL}/v1/documentos/${apiId}/pdf?formato=${formato}`, {
    headers: { Authorization: `Bearer ${FACTURACION_KEY}` },
  })

  if (!resp.ok) {
    return Response.json({ error: 'No se pudo obtener el PDF' }, { status: resp.status, headers: CORS })
  }

  const pdf = await resp.arrayBuffer()
  const disposition = resp.headers.get('Content-Disposition') ?? 'inline; filename="comprobante.pdf"'

  return new Response(pdf, {
    headers: {
      ...CORS,
      'Content-Type': 'application/pdf',
      'Content-Disposition': disposition,
    },
  })
})
