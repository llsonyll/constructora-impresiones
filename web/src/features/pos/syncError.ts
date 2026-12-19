/**
 * ¿El error al enviar una venta es pasajero (sin internet, servidor caído o saturado) o un rechazo de la venta?
 *
 * Pasajero: la venta sigue «por sincronizar» y se reintenta sola; no es culpa de la venta. Pasó el 19/12/2026:
 * PostgREST respondía 504 (PGRST003, sin conexiones libres) con la base sana, y el POS marcaba las ventas
 * «con error» como si estuvieran mal. Rechazo: la RPC respondió y dijo que no (un 4xx con su mensaje); la venta
 * queda «con error» para que el cajero la revise.
 */
export interface RpcOutcome {
  /** Código HTTP de la respuesta; 0 cuando el pedido ni llegó (sin red, CORS, DNS). */
  status: number
  error: { message?: string; code?: string } | null
}

// Mensajes de fetch sin red en Chrome, Firefox y Safari, y en Node.
const NETWORK_MESSAGE = /failed to fetch|networkerror|load failed|fetch failed|network request failed/i
// PostgREST sin base: no conecta (000), sin respuesta (001), sin caché del esquema (002), sin conexión libre (003).
const PGRST_UNAVAILABLE = new Set(['PGRST000', 'PGRST001', 'PGRST002', 'PGRST003'])

export function isTransient({ status, error }: RpcOutcome): boolean {
  if (!error) return false
  if (status === 0 || status === 408 || status === 429 || status >= 500) return true
  if (error.code && PGRST_UNAVAILABLE.has(error.code)) return true
  return NETWORK_MESSAGE.test(error.message ?? '')
}
