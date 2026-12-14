import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { useAuth } from '@/features/auth/AuthProvider'
import { useBusinessInfo } from '@/features/documents/api'
import { ErrorAgente, encolar, leer, type AjustesTicketera, type EstadoTicketera, type Lectura, type TipoTrabajo } from './agente'
import type { Formato, Pagina } from './bloques'
import { aBase64, aEscPos } from './escpos'
import { aHtmlA4 } from './a4'
import { aHtml } from './html'
import { abrirHtml, imprimirHtml } from './pdf'
import { copias, type Negocio } from './tickets'

/**
 * Conexión con la ticketera de ESTA PC (la del agente local):
 * - buscando: primera consulta;
 * - sin-agente: el agente no responde (otro equipo, celular, o el servicio apagado) → todo en PDF;
 * - agente-viejo: responde pero no tiene ticketera (hay que actualizarlo) → todo en PDF;
 * - lista: hay agente con ticketera (activa o no según sus ajustes).
 */
export type Conexion = 'buscando' | 'sin-agente' | 'agente-viejo' | 'lista'

/** Ticket de 80 mm (por la ticketera, o en PDF de 80 mm si no hay) u hoja A4 (impresora de hojas o PDF). */
export type FormatoImpresion = '80mm' | 'a4'
export const FORMATO_LABEL: Record<FormatoImpresion, string> = { '80mm': 'Ticket 80 mm', a4: 'Hoja A4' }

export interface Impresion {
  tipo: TipoTrabajo
  /** Documento del que sale (id de la venta, del documento…): reimprimirlo reemplaza lo que no salió todavía. */
  ref?: string
  titulo: string
  paginas: Pagina[]
  /** Sin aviso si salió bien (el ticket automático al cobrar). */
  silencioso?: boolean
}

interface Ctx {
  conexion: Conexion
  ajustes: AjustesTicketera | null
  estado: EstadoTicketera | null
  plataforma: string | null
  /** Hay ticketera configurada en esta PC: los tickets salen por ella. */
  activa: boolean
  negocio: Negocio
  /**
   * Formato elegido en este equipo (el último que se tocó en el selector). Si nunca se eligió: ticket de 80 mm con
   * ticketera, hoja A4 sin ella.
   */
  formato: FormatoImpresion
  setFormato: (f: FormatoImpresion) => void
  /** Imprime en el formato dado (por defecto, el elegido en este equipo). */
  imprimir: (i: Impresion, formato?: FormatoImpresion) => Promise<'ticketera' | 'pdf' | 'a4'>
  /** Solo el PDF de 80 mm, aunque haya ticketera. */
  verPdf: (i: Pick<Impresion, 'titulo' | 'paginas'>) => void
  refrescar: () => Promise<Conexion>
  aplicar: (l: Lectura) => void
}

const TicketeraCtx = createContext<Ctx | null>(null)
const NEGOCIO_KEY = 'ticketera.negocio'
const FORMATO_KEY = 'ticketera.formato'
const FORMATO_PDF: Formato = { columnas: 48, paginaCodigos: 'cp850' }

/** Datos del negocio para el encabezado; guardados en el equipo para imprimir también sin internet. */
function useNegocio(): Negocio {
  const { data } = useBusinessInfo()
  const [guardado] = useState<Negocio | null>(() => { try { return JSON.parse(localStorage.getItem(NEGOCIO_KEY) ?? 'null') } catch { return null } })
  useEffect(() => { if (data) try { localStorage.setItem(NEGOCIO_KEY, JSON.stringify(data)) } catch { /* sin espacio */ } }, [data])
  return data ?? guardado ?? { name: 'La Constructora', ruc: null, address: null, phone: null, footer: null }
}

export function TicketeraProvider({ children }: { children: ReactNode }) {
  const { profile } = useAuth()
  const habilitado = profile?.role === 'admin' || profile?.role === 'cajero'
  const [conexion, setConexion] = useState<Conexion>('buscando')
  const [lectura, setLectura] = useState<Lectura | null>(null)
  const negocio = useNegocio()
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [elegido, setElegido] = useState<FormatoImpresion | null>(() => {
    try { const f = localStorage.getItem(FORMATO_KEY); return f === '80mm' || f === 'a4' ? f : null } catch { return null }
  })
  const setFormato = useCallback((f: FormatoImpresion) => {
    setElegido(f)
    try { localStorage.setItem(FORMATO_KEY, f) } catch { /* sin espacio */ }
  }, [])

  const aplicar = useCallback((l: Lectura) => { setLectura(l); setConexion('lista') }, [])

  const refrescar = useCallback(async (): Promise<Conexion> => {
    try { aplicar(await leer()); return 'lista' }
    catch (e) {
      const c = e instanceof ErrorAgente && e.status === 404 ? 'agente-viejo' : 'sin-agente'
      setConexion(c)
      setLectura(null)
      return c
    }
  }, [aplicar])

  // Con agente: cada 5 s mientras la pestaña está a la vista. Sin agente: se vuelve a probar cada minuto.
  useEffect(() => {
    if (!habilitado) return
    let vivo = true, ultima: Conexion = 'buscando'
    const ciclo = async () => {
      if (document.visibilityState === 'visible') ultima = await refrescar()
      if (vivo) timer.current = setTimeout(ciclo, ultima === 'lista' ? 5000 : 60_000)
    }
    void ciclo()
    const alVolver = () => { if (document.visibilityState === 'visible') void refrescar() }
    document.addEventListener('visibilitychange', alVolver)
    return () => { vivo = false; if (timer.current) clearTimeout(timer.current); document.removeEventListener('visibilitychange', alVolver) }
  }, [habilitado, refrescar])

  const ajustes = lectura?.ajustes ?? null
  const activa = conexion === 'lista' && !!lectura?.estado.activa
  const formato: FormatoImpresion = elegido ?? (activa ? '80mm' : 'a4')

  /** Diálogo de impresión del navegador con la página; si lo bloquea, el aviso ofrece abrirla en otra pestaña. */
  const imprimirPagina = useCallback((html: string, aviso: string) => {
    void imprimirHtml(html).then(ok => {
      if (!ok && !abrirHtml(html)) toast.error('El navegador bloqueó la impresión.', { id: 'ticketera' })
    })
    toast(aviso, { id: 'ticketera', description: 'Si no se abrió la impresión:', action: { label: 'Abrir', onClick: () => abrirHtml(html) } })
  }, [])

  const verPdf = useCallback(({ titulo, paginas }: Pick<Impresion, 'titulo' | 'paginas'>) => {
    const formato = ajustes ? { columnas: ajustes.columnas, paginaCodigos: ajustes.paginaCodigos } : FORMATO_PDF
    imprimirPagina(aHtml(paginas, formato, titulo), `${titulo} en PDF de 80 mm`)
  }, [ajustes, imprimirPagina])

  const imprimir = useCallback(async (i: Impresion, f: FormatoImpresion = formato): Promise<'ticketera' | 'pdf' | 'a4'> => {
    if (f === 'a4') {
      imprimirPagina(aHtmlA4(i.paginas, i.titulo), `${i.titulo} en hoja A4`)
      return 'a4'
    }
    if (activa && ajustes) {
      const paginas = i.tipo === 'venta' ? copias(i.paginas, ajustes.copiasVenta) : i.paginas
      const bytes = aEscPos(paginas, { columnas: ajustes.columnas, paginaCodigos: ajustes.paginaCodigos, cortar: ajustes.cortar })
      try {
        const r = await encolar({ tipo: i.tipo, ref: i.ref, titulo: i.titulo, datos: aBase64(bytes) })
        setLectura(l => l && { ...l, estado: r.estado })
        if (!i.silencioso) toast.success(`🖨️ ${i.titulo} enviado a la ticketera`, { id: 'ticketera' })
        return 'ticketera'
      } catch (e) {
        // Nunca se pierde un ticket: si la ticketera no lo recibió, sale en PDF.
        toast.warning(`La ticketera no recibió ${i.titulo}: ${(e as Error).message}. Se abre en PDF.`, { id: 'ticketera-error' })
        void refrescar()
      }
    }
    verPdf(i)
    return 'pdf'
  }, [formato, activa, ajustes, refrescar, verPdf, imprimirPagina])

  const value = useMemo<Ctx>(() => ({
    conexion, ajustes, estado: lectura?.estado ?? null, plataforma: lectura?.plataforma ?? null, activa, negocio,
    formato, setFormato, imprimir, verPdf, refrescar, aplicar,
  }), [conexion, ajustes, lectura, activa, negocio, formato, setFormato, imprimir, verPdf, refrescar, aplicar])

  return <TicketeraCtx.Provider value={value}>{children}</TicketeraCtx.Provider>
}

export function useTicketera() {
  const c = useContext(TicketeraCtx)
  if (!c) throw new Error('useTicketera fuera de TicketeraProvider')
  return c
}
