/**
 * Edge Function: estado-facturacion
 * Verifica que el servicio de facturación electrónica está operativo Y que
 * el API key del POS está habilitado. Llama a GET /v1/documentos?limite=1
 * (endpoint autenticado) en lugar de /salud (público, no valida el cliente).
 *
 * Respuestas:
 *   { activo: true,  estado: 'ok' }           → servicio OK y clave válida
 *   { activo: false, estado: 'no_autorizado' } → servicio OK, clave suspendida/inválida
 *   { activo: false, estado: 'sin_respuesta' } → servicio caído o timeout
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
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Sin sesión' }, { status: 401, headers: CORS })

  try {
    // Llamada autenticada: valida tanto la disponibilidad del servicio
    // como la autorización del API key del POS.
    const resp = await fetch(`${FACTURACION_URL}/v1/documentos?limite=1`, {
      headers: { Authorization: `Bearer ${FACTURACION_KEY}` },
      signal: AbortSignal.timeout(5000),
    })

    if (resp.status === 401 || resp.status === 403) {
      return Response.json({ activo: false, estado: 'no_autorizado' }, { headers: CORS })
    }

    return Response.json({ activo: resp.ok, estado: resp.ok ? 'ok' : 'error' }, { headers: CORS })
  } catch {
    return Response.json({ activo: false, estado: 'sin_respuesta' }, { headers: CORS })
  }
})
