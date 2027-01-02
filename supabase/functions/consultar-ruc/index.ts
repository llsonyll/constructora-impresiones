/**
 * Edge Function: consultar-ruc
 * Devuelve la razón social de un RUC peruano consultando apis.net.pe.
 * Siempre responde 200: { razon_social: string } si encontró, { razon_social: null } si no.
 * El token queda en el servidor; nunca llega al cliente.
 */
import { createClient } from 'jsr:@supabase/supabase-js@2'

const APIS_TOKEN = Deno.env.get('APIS_NET_PE_TOKEN') ?? ''

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

/** Verificador módulo 11 de SUNAT. */
function rucValido(ruc: string): boolean {
  if (!/^(10|15|16|17|20)\d{9}$/.test(ruc)) return false
  const pesos = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2]
  const suma = pesos.reduce((s, p, i) => s + p * Number(ruc[i]), 0)
  return (11 - (suma % 11)) % 10 === Number(ruc[10])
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

  const { ruc } = await req.json() as { ruc?: string }
  if (!ruc || !rucValido(ruc)) {
    return Response.json({ razon_social: null }, { headers: CORS })
  }

  if (!APIS_TOKEN) {
    // Sin token configurado: responde null sin error para no bloquear el flujo.
    return Response.json({ razon_social: null }, { headers: CORS })
  }

  try {
    const resp = await fetch(`https://api.apis.net.pe/v2/sunat/ruc?numero=${ruc}`, {
      headers: { Authorization: `Bearer ${APIS_TOKEN}` },
      signal: AbortSignal.timeout(4_000),
    })

    if (!resp.ok) return Response.json({ razon_social: null }, { headers: CORS })

    const data = await resp.json() as { razonSocial?: string; nombre?: string }
    const razon_social = (data.razonSocial ?? data.nombre ?? '').trim() || null
    return Response.json({ razon_social }, { headers: CORS })
  } catch {
    // Timeout o red caída: responde null sin bloquear.
    return Response.json({ razon_social: null }, { headers: CORS })
  }
})
