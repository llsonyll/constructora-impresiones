import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import Sheet from '@/components/Sheet'
import { useAuth } from '@/features/auth/AuthProvider'
import { dayRange, fetchSales, todayLocal, type DaySale } from '@/features/sales/api'
import { useTicketera } from '@/features/ticketera/TicketeraProvider'
import { impresionComprobante } from '@/features/ticketera/desde'
import { ErrorAgente } from '@/features/ticketera/agente'
import { supabase } from '@/lib/supabase'
import { money } from '@/lib/format'
import { friendlyDocError } from './api'
import { clienteDe, decidir, type Opcion } from './coincidencias'
import { etiquetaVentas } from './variasVentas'
import * as agente from './descargas'
import { etiquetaComprobante, type ComprobanteDescargado, type Tomado } from './descargas'

/**
 * Boletas y facturas bajadas de SOL en esta PC (el agente vigila Descargas). Cada pocos segundos se pregunta al
 * agente si llegó alguna:
 * - si hay una hoja «Boleta o factura de SOL» abierta esperando, se la lleva al instante;
 * - si no, a los 1.5 s esta pantalla la toma y busca su venta (mismo total, ±1 día, ítems parecidos): la registra
 *   sola o pregunta de cuál es;
 * - si nadie la toma en 30 s, el agente la guarda «sin venta» para registrarla después desde la venta.
 * Solo una pantalla se lleva cada comprobante (el agente responde 409 a la segunda).
 */
interface Esperando { alRecibir: (t: Tomado) => void }

interface VentaRef { id: string; number: number | null }

interface Ctx {
  /** El agente de esta PC responde a /descargas. */
  disponible: boolean
  /** La vigilancia de Descargas está encendida (panel Descargas SOL). */
  activo: boolean
  /** Comprobantes que quedaron sin venta, para registrarlos desde la venta. */
  sinVenta: ComprobanteDescargado[]
  /** Una hoja abierta espera el comprobante: se le entrega el próximo que llegue. Devuelve cómo dejar de esperar. */
  esperar: (e: Esperando) => () => void
  tomar: (token: string) => Promise<Tomado>
  subir: (archivo: File) => Promise<Tomado>
  /** No se registró (la hoja se cerró): vuelve a la lista «sin venta». */
  soltar: (token: string) => void
  /**
   * Registra el comprobante en la venta (y en las `otras` que también cubre), avisa al agente e imprime. Lanza el
   * error de la base si no se pudo.
   */
  registrar: (t: Tomado, venta: VentaRef, otras?: VentaRef[]) => Promise<void>
}

const DescargasCtx = createContext<Ctx | null>(null)
const ESPERA_OTRA_PANTALLA_MS = 1500
const RECIENTE_MS = 10 * 60_000

/** YYYY-MM-DD ± días. */
function otroDia(dia: string, delta: number) {
  const [y, m, d] = dia.split('-').map(Number)
  return todayLocal(new Date(y, m - 1, d + delta))
}

const hora = (iso: string) => new Date(iso).toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })

export function DescargasProvider({ children }: { children: ReactNode }) {
  const { profile } = useAuth()
  const habilitado = profile?.role === 'admin' || profile?.role === 'cajero'
  const qc = useQueryClient()
  const ticketera = useTicketera()
  const [disponible, setDisponible] = useState(false)
  const [activo, setActivo] = useState(false)
  const [sinVenta, setSinVenta] = useState<ComprobanteDescargado[]>([])
  const [pregunta, setPregunta] = useState<{ t: Tomado; opciones: Opcion<DaySale>[] } | null>(null)
  const esperando = useRef<Esperando | null>(null)
  const atendidos = useRef(new Set<string>())
  const ocupado = useRef(false)
  const volvio = useRef(false)
  const firmaSinVenta = useRef('')
  // El ciclo de consulta vive fuera de React: lee siempre la última versión de las funciones.
  const ticketeraRef = useRef(ticketera)
  ticketeraRef.current = ticketera

  const registrar = useCallback(async (t: Tomado, venta: VentaRef, otras: VentaRef[] = []) => {
    const c = t.comprobante
    const cli = clienteDe(c)
    const { error } = await supabase.rpc('register_sol_receipt', {
      p: {
        sale_id: venta.id, ...(otras.length ? { sale_ids: otras.map(v => v.id) } : {}),
        type: c.tipo, series: c.serie, number: String(c.numero), customer_name: cli.nombre, customer_doc: cli.doc,
      },
    })
    if (error) {
      // Ya registrada en otra venta: no se vuelve a ofrecer. Cualquier otro error: queda sin venta para reintentar.
      if (/ya está registrada en otra venta/.test(error.message)) await agente.vinculado(t.token).catch(() => {})
      else await agente.soltar(t.token).catch(() => {})
      throw error
    }
    await agente.vinculado(t.token).catch(() => {})
    try { localStorage.setItem(`sol.series.${c.tipo}`, c.serie) } catch { /* sin almacenamiento */ }
    void qc.invalidateQueries({ queryKey: ['sales'] })
    void qc.invalidateQueries({ queryKey: ['documents'] })
    void qc.invalidateQueries({ queryKey: ['board'] })
    const tk = ticketeraRef.current
    const numeros = [venta, ...otras].map(v => v.number)
    const impresion = impresionComprobante(c, tk.negocio, numeros)
    if (tk.activa) void tk.imprimir({ ...impresion, silencioso: true }, '80mm')
    toast.success(`🏛️ ${etiquetaComprobante(c)} registrada en la${otras.length ? 's' : ''} ${etiquetaVentas(numeros)}`, {
      id: `sol-${t.token}`,
      description: tk.activa ? 'Imprimiendo en la ticketera.' : undefined,
      action: tk.activa ? undefined : { label: 'Imprimir', onClick: () => void ticketeraRef.current.imprimir(impresion) },
    })
  }, [qc])

  /** Sin hoja abierta: buscar la venta y registrarla, preguntar o dejarla sin venta. */
  const automatico = useCallback(async (aviso: ComprobanteDescargado) => {
    ocupado.current = true
    let t: Tomado
    try { t = await agente.tomar(aviso.token) } catch { ocupado.current = false; return }   // otra pantalla se la llevó
    const c = t.comprobante
    try {
      const dia = /^\d{4}-\d{2}-\d{2}$/.test(c.fecha) ? c.fecha : todayLocal()
      const ventas = await fetchSales(dayRange(otroDia(dia, -1)).from, dayRange(otroDia(dia, 1)).to)
      const d = decidir(c, ventas)
      if (d.accion === 'vincular') await registrar(t, d.venta)
      else if (d.accion === 'preguntar') { setPregunta({ t, opciones: d.opciones }); return }   // ocupado hasta que respondan
      else {
        await agente.soltar(t.token).catch(() => {})
        toast.warning(`🏛️ ${etiquetaComprobante(c)} recibida de Descargas`, {
          id: `sol-${t.token}`, duration: 15_000,
          description: `No hay una venta de ${money(c.total)} sin comprobante en esos días. Quedó guardada: regístrela desde la venta en Hoy (si es por varias ventas, con «Incluir otra venta»).`,
        })
      }
    } catch (e) {
      await agente.soltar(t.token).catch(() => {})
      toast.error(`${etiquetaComprobante(c)}: ${friendlyDocError(e)}`, { id: `sol-${t.token}`, description: 'Quedó guardada sin venta: regístrela desde la venta en Hoy.' })
    }
    ocupado.current = false
  }, [registrar])

  const atender = useCallback(async (lista: ComprobanteDescargado[]) => {
    const alVolver = volvio.current
    volvio.current = false
    for (const c of lista) {
      if (atendidos.current.has(c.token)) continue
      // Al volver a la pestaña también cuenta lo que venció hace poco: mientras la pestaña está detrás de SOL, el navegador
      // la frena y el comprobante pudo quedar «sin venta» antes de que esta pantalla lo viera.
      const reciente = c.estado === 'nuevo' || (alVolver && c.edadMs < RECIENTE_MS)
      const espera = esperando.current
      if (espera && reciente) {
        atendidos.current.add(c.token)
        try { espera.alRecibir(await agente.tomar(c.token)) } catch { /* otra pantalla se la llevó */ }
        continue
      }
      const toca = c.estado === 'nuevo' ? c.edadMs >= ESPERA_OTRA_PANTALLA_MS : reciente
      if (!toca || ocupado.current) continue
      atendidos.current.add(c.token)
      await automatico(c)
    }
  }, [automatico])

  useEffect(() => {
    if (!habilitado) return
    let vivo = true
    let timer: ReturnType<typeof setTimeout> | null = null
    const ciclo = async () => {
      let siguiente = 60_000
      try {
        const r = await agente.pendientes()
        if (!vivo) return
        setDisponible(true)
        setActivo(r.activo)
        // Solo si cambió la lista (no por la edad): así las pantallas no se redibujan cada 2 s.
        const lista = r.comprobantes.filter(c => c.estado === 'sin-venta')
        const firma = lista.map(c => c.token).join(',')
        if (firma !== firmaSinVenta.current) { firmaSinVenta.current = firma; setSinVenta(lista) }
        // Con una hoja esperando, cada segundo: así la toma antes que otra pestaña (que espera 1.5 s).
        siguiente = esperando.current ? 1000 : r.activo ? 2000 : 10_000
        await atender(r.comprobantes)
      } catch (e) {
        if (!vivo) return
        setDisponible(false)
        setActivo(false)
        firmaSinVenta.current = ''
        setSinVenta([])
        // Sin agente (otro equipo, celular) o un agente sin /descargas: se vuelve a probar cada tanto.
        siguiente = e instanceof ErrorAgente && e.status === 404 ? 10 * 60_000 : 60_000
      }
      if (vivo) timer = setTimeout(ciclo, siguiente)
    }
    void ciclo()
    const alCambiar = () => {
      if (document.visibilityState !== 'visible') return
      volvio.current = true
      if (timer) clearTimeout(timer)
      void ciclo()
    }
    document.addEventListener('visibilitychange', alCambiar)
    return () => { vivo = false; if (timer) clearTimeout(timer); document.removeEventListener('visibilitychange', alCambiar) }
  }, [habilitado, atender])

  const esperar = useCallback((e: Esperando) => {
    esperando.current = e
    return () => { if (esperando.current === e) esperando.current = null }
  }, [])

  const tomar = useCallback(async (token: string) => { atendidos.current.add(token); return agente.tomar(token) }, [])
  const subir = useCallback(async (archivo: File) => { const t = await agente.subir(archivo); atendidos.current.add(t.token); return t }, [])
  const soltar = useCallback((token: string) => { void agente.soltar(token).catch(() => {}) }, [])

  async function elegir(venta: DaySale) {
    if (!pregunta) return
    const { t } = pregunta
    setPregunta(null)
    try { await registrar(t, venta) } catch (e) { toast.error(friendlyDocError(e), { description: 'Quedó guardada sin venta: regístrela desde la venta en Hoy.' }) }
    ocupado.current = false
  }
  function ninguna() {
    if (!pregunta) return
    const { t } = pregunta
    setPregunta(null)
    soltar(t.token)
    ocupado.current = false
    toast(`${etiquetaComprobante(t.comprobante)} quedó guardada sin venta`, { description: 'Regístrela cuando quiera desde la venta en Hoy.' })
  }

  const value = useMemo<Ctx>(() => ({ disponible, activo, sinVenta, esperar, tomar, subir, soltar, registrar }),
    [disponible, activo, sinVenta, esperar, tomar, subir, soltar, registrar])

  return (
    <DescargasCtx.Provider value={value}>
      {children}
      {pregunta && (
        <Sheet onClose={ninguna} label="¿De qué venta es el comprobante?" className="space-y-3 sm:max-w-md" dismissible={false}>
          <h2 className="text-lg font-semibold">🏛️ {etiquetaComprobante(pregunta.t.comprobante)} recibida de Descargas</h2>
          <p className="text-sm text-tinta-suave">
            {money(pregunta.t.comprobante.total)} · {pregunta.t.comprobante.lineas.length} ítem(s). ¿De qué venta es?
          </p>
          <ul className="space-y-2">
            {pregunta.opciones.map(o => (
              <li key={o.venta.id}>
                <button onClick={() => void elegir(o.venta)}
                        className="flex min-h-11 w-full items-start justify-between gap-2 rounded-lg border bg-tarjeta px-3 py-2 text-left text-sm hover:bg-relleno-suave">
                  <span className="min-w-0">
                    <span className="font-medium">Venta #{o.venta.number} · {hora(o.venta.sold_at)}</span>
                    <span className="block truncate text-xs text-tinta-suave">{o.venta.items.map(i => `${i.qty} × ${i.description}`).join(' · ')}</span>
                  </span>
                  <span className={`shrink-0 text-xs ${o.comparacion.exacto ? 'text-listo-700' : o.comparacion.coinciden ? 'font-medium text-tinta' : 'text-tinta-suave'}`}>
                    {o.etiqueta}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <div className="flex justify-end">
            <button onClick={ninguna} className="min-h-11 rounded-lg border px-4 text-sm">Ninguna</button>
          </div>
        </Sheet>
      )}
    </DescargasCtx.Provider>
  )
}

export function useDescargas() {
  const c = useContext(DescargasCtx)
  if (!c) throw new Error('useDescargas fuera de DescargasProvider')
  return c
}
