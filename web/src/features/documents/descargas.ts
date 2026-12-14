// Cliente de /descargas del agente local (collector-agent): boletas y facturas bajadas de SOL en esta PC. Sin UI.
import { AGENT_URL } from '@/features/print/agent'
import { ErrorAgente } from '@/features/ticketera/agente'
import type { ComprobanteSol } from './coincidencias'

/** Aviso del agente: sin el archivo ni los datos del cliente. */
export interface ComprobanteDescargado {
  token: string
  nombre: string
  estado: 'nuevo' | 'sin-venta'
  tipo: ComprobanteSol['tipo']
  serie: string
  numero: number
  total: number
  fecha: string
  edadMs: number
}

export interface Tomado { token: string; nombre: string; comprobante: ComprobanteSol }

export interface AjustesDescargas { activo: boolean; carpetas: string[]; ruc: string }
export interface CarpetaVigilada { ruta: string; origen: 'usuario' | 'manual'; ok: boolean; error?: string }
export interface LecturaDescargas {
  ajustes: AjustesDescargas
  carpetas: CarpetaVigilada[]
  ultimo: { nombre: string; etiqueta: string; total: number; en: string } | null
  plataforma: string
}
export interface Prueba { existe: boolean; legible: boolean; archivos: number; error?: string }

async function pedir<T>(ruta: string, cuerpo?: unknown, timeoutMs = 8000): Promise<T> {
  let r: Response
  try {
    r = await fetch(AGENT_URL + ruta, {
      method: cuerpo === undefined ? 'GET' : 'POST',
      headers: cuerpo === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
      signal: AbortSignal.timeout(timeoutMs),
    })
  } catch {
    throw new ErrorAgente('El agente de esta PC no responde', 0)
  }
  const datos = await r.json().catch(() => ({})) as { error?: string }
  if (!r.ok) throw new ErrorAgente(datos.error ?? `Error ${r.status} del agente`, r.status)
  return datos as T
}

export const pendientes = () => pedir<{ activo: boolean; comprobantes: ComprobanteDescargado[] }>('/descargas', undefined, 4000)
export const tomar = (token: string) => pedir<Tomado>(`/descargas/${token}/tomar`, {})
export const soltar = (token: string) => pedir<ComprobanteDescargado>(`/descargas/${token}/soltar`, {})
export const vinculado = (token: string) => pedir<{ ok: true }>(`/descargas/${token}/vinculado`, {})
export const descartar = (token: string) => pedir<{ ok: true }>(`/descargas/${token}/descartar`, {})
export const leerAjustes = () => pedir<LecturaDescargas>('/descargas/ajustes')
export const guardarAjustes = (a: AjustesDescargas) => pedir<LecturaDescargas>('/descargas/ajustes', a)
export const probar = (ruta: string) => pedir<Prueba>('/descargas/probar', { ruta })

/** Archivo arrastrado o elegido (respaldo si la vigilancia no lo vio). */
export async function subir(archivo: File): Promise<Tomado> {
  if (archivo.size > 700 * 1024) throw new ErrorAgente('El archivo pesa más de 700 KB: no es un comprobante de SOL.', 400)
  const bytes = new Uint8Array(await archivo.arrayBuffer())
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return pedir<Tomado>('/descargas/subir', { nombre: archivo.name, datos: btoa(bin) }, 15_000)
}

export const ETIQUETA_TIPO = { boleta: 'Boleta', factura: 'Factura' } as const
export const etiquetaComprobante = (c: Pick<ComprobanteSol, 'tipo' | 'serie' | 'numero'>) => `${ETIQUETA_TIPO[c.tipo]} ${c.serie}-${c.numero}`
