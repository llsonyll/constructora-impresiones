/**
 * Edge Function: estado-facturacion
 * Verifica que el servicio de facturación electrónica está operativo.
 * Llama a GET /salud del servicio y devuelve { activo, estado }.
 */
import { createClient } from 'jsr:@supabase/supabase-js@2'

const FACTURACION_URL = Deno.env.get('FACTURACION_API_URL') ?? ''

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
    const resp = await fetch(`${FACTURACION_URL}/salud`, {
      signal: AbortSignal.timeout(5000),
    })
    const data = await resp.json() as { estado?: string }
    return Response.json({ activo: resp.ok, estado: data.estado ?? 'desconocido' }, { headers: CORS })
  } catch {
    return Response.json({ activo: false, estado: 'sin_respuesta' }, { status: 200, headers: CORS })
  }
})
