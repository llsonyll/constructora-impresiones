// Cliente de la ticketera del agente local (collector-agent, http://localhost:4000/ticketera). Sin UI.
import { AGENT_URL } from '@/features/print/agent'
import type { PaginaCodigos } from './codificacion'

export type Modo = 'ninguna' | 'com' | 'windows' | 'red' | 'archivo'
export type TipoTrabajo = 'venta' | 'cotizacion' | 'nota_venta' | 'cierre' | 'prueba' | 'comprobante'

export interface AjustesTicketera {
  modo: Modo
  puertoCom: string
  baudios: number
  impresora: string
  ip: string
  puerto: number
  columnas: 48 | 42 | 32
  paginaCodigos: PaginaCodigos
  cortar: boolean
  alCobrar: boolean
  copiasVenta: number
}

export interface EstadoTicketera {
  activa: boolean
  modo: Modo
  imprimiendo: boolean
  pendientes: number
  conError: number
  ultimoError: { mensaje: string; en: string } | null
  ultimoImpreso: { titulo: string; en: string } | null
  proximoIntento: string | null
}

export interface TrabajoTicketera {
  id: number
  tipo: TipoTrabajo
  ref: string | null
  titulo: string
  estado: 'pendiente' | 'error' | 'impreso' | 'cancelado'
  intentos: number
  error: string | null
  creado_en: string
  impreso_en: string | null
  imprimiendo?: boolean
}

export interface Dispositivos {
  impresoras: { nombre: string; puerto: string; predeterminada: boolean }[]
  puertos: { puerto: string; nombre: string }[]
  aviso?: string
}

export interface Lectura { ajustes: AjustesTicketera; estado: EstadoTicketera; plataforma: string }

export const MODO_LABEL: Record<Modo, string> = {
  ninguna: 'Sin ticketera (todo en PDF)',
  com: 'Puerto COM (Bluetooth o USB-serie)',
  windows: 'Impresora instalada en Windows',
  red: 'Red (IP propia)',
  archivo: 'Archivo (pruebas sin impresora)',
}

/** Error del agente; `status` 404 en /ticketera = agente de una versión sin ticketera. */
export class ErrorAgente extends Error {
  readonly status: number
  constructor(message: string, status: number) { super(message); this.status = status }
}

async function pedir<T>(ruta: string, cuerpo?: unknown, timeoutMs = 10_000): Promise<T> {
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

export const leer = () => pedir<Lectura>('/ticketera', undefined, 5000)
export const guardarAjustes = (a: AjustesTicketera) => pedir<Lectura>('/ticketera/ajustes', a)
export const dispositivos = () => pedir<Dispositivos>('/ticketera/dispositivos', undefined, 40_000)
export const trabajos = () => pedir<TrabajoTicketera[]>('/ticketera/trabajos')
export const encolar = (t: { tipo: TipoTrabajo; ref?: string; titulo: string; datos: string }) =>
  pedir<{ trabajo: TrabajoTicketera; estado: EstadoTicketera }>('/ticketera/trabajos', t)
export const reintentar = (id: number) => pedir<{ estado: EstadoTicketera }>(`/ticketera/trabajos/${id}/reintentar`, {})
export const cancelar = (id: number) => pedir<{ estado: EstadoTicketera }>(`/ticketera/trabajos/${id}/cancelar`, {})
