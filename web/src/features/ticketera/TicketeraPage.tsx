import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { toast } from 'sonner'
import PageHeader from '@/components/PageHeader'
import { cn } from '@/lib/utils'
import {
  MODO_LABEL, cancelar, dispositivos as buscarDispositivos, guardarAjustes, reintentar, trabajos as leerTrabajos,
  type AjustesTicketera, type Dispositivos, type Modo, type TrabajoTicketera,
} from './agente'
import { useTicketera } from './TicketeraProvider'
import TicketeraAviso from './TicketeraAviso'
import { ticketPrueba } from './tickets'

const MODOS: Modo[] = ['ninguna', 'com', 'windows', 'red', 'archivo']
const SOLO_WINDOWS: Modo[] = ['com', 'windows']
const ESTADO_STYLE: Record<TrabajoTicketera['estado'], string> = {
  pendiente: 'bg-marca-100 text-marca-800', error: 'bg-rojo-100 text-rojo-700', impreso: 'bg-listo-100 text-listo-800', cancelado: 'bg-relleno-fuerte text-tinta-3',
}
const hora = (iso: string) => new Date(iso).toLocaleString('es-PE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
const input = 'mt-1 min-h-11 w-full rounded-lg border bg-tarjeta px-3 text-base'
const label = 'block text-xs text-tinta-suave'

/**
 * Ticketera térmica de ESTA PC (admin): cómo está conectada, ancho y acentos, cuándo imprime, ticket de prueba y la
 * cola de impresión. Los ajustes los guarda el agente local, no la base: son de la PC donde está la ticketera.
 */
export default function TicketeraPage() {
  const tk = useTicketera()
  const [form, setForm] = useState<AjustesTicketera | null>(null)
  const [error, setError] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [disp, setDisp] = useState<Dispositivos | null>(null)
  const [buscando, setBuscando] = useState(false)

  // El formulario parte de lo guardado en el agente (una vez; después, lo que se edita).
  useEffect(() => { if (tk.ajustes && !form) setForm(tk.ajustes) }, [tk.ajustes, form])
  const cambios = !!form && !!tk.ajustes && JSON.stringify(form) !== JSON.stringify(tk.ajustes)
  const enWindows = tk.plataforma === 'win32'

  const set = <K extends keyof AjustesTicketera>(k: K, v: AjustesTicketera[K]) => setForm(f => f && { ...f, [k]: v })

  async function onGuardar(e: FormEvent) {
    e.preventDefault()
    if (!form) return
    setError(''); setGuardando(true)
    try {
      const l = await guardarAjustes(form)
      tk.aplicar(l)
      setForm(l.ajustes)
      toast.success('Ajustes de la ticketera guardados', { id: 'ticketera' })
    } catch (err) { setError((err as Error).message) } finally { setGuardando(false) }
  }

  async function onBuscar() {
    setBuscando(true)
    try { setDisp(await buscarDispositivos()) } catch (err) { toast.error((err as Error).message, { id: 'ticketera' }) } finally { setBuscando(false) }
  }

  const prueba = () => {
    const a = tk.ajustes!
    return { tipo: 'prueba' as const, titulo: 'Ticket de prueba', paginas: [ticketPrueba({ ...a, modo: MODO_LABEL[a.modo] }, tk.negocio)] }
  }

  if (tk.conexion !== 'lista' || !form) {
    return (
      <div className="mx-auto max-w-2xl space-y-3 p-3 md:p-4">
        <PageHeader title="Ticketera" />
        <section className="space-y-2 rounded-lg bg-tarjeta p-4 text-sm shadow">
          {tk.conexion === 'buscando' && <p className="text-tinta-suave">Buscando el agente de esta PC…</p>}
          {tk.conexion === 'sin-agente' && <>
            <p className="font-medium">Esta PC no tiene el agente de la tienda.</p>
            <p className="text-tinta-3">La ticketera se configura en la PC donde está conectada, con el agente
              (servicio <i>FerreteriaCollector</i>) corriendo. Abre esta pantalla en esa PC. En los demás equipos los
              tickets salen en PDF.</p>
          </>}
          {tk.conexion === 'agente-viejo' && <>
            <p className="font-medium">El agente de esta PC es de una versión sin ticketera.</p>
            <p className="text-tinta-3">Copia la versión nueva de <code>collector-agent</code> y reinicia el servicio
              <i> FerreteriaCollector</i> (ver su README).</p>
          </>}
          <button onClick={() => void tk.refrescar()} className="min-h-11 rounded-lg border px-4">Volver a buscar</button>
        </section>
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-2xl space-y-3 p-3 pb-[calc(2rem+env(safe-area-inset-bottom))] md:p-4">
      <PageHeader title="Ticketera"><TicketeraAviso /></PageHeader>
      {tk.estado && tk.estado.conError > 0 && <TicketeraAviso />}

      <form onSubmit={onGuardar} className="space-y-4 rounded-lg bg-tarjeta p-3 text-sm shadow">
        <fieldset className="space-y-1">
          <legend className="mb-1 text-xs text-tinta-suave">Conexión</legend>
          {MODOS.map(m => {
            const bloqueado = SOLO_WINDOWS.includes(m) && !enWindows
            return (
              <label key={m} className={cn('flex min-h-11 items-center gap-2 rounded-lg border px-3', form.modo === m && 'border-marca-700 bg-marca-50', bloqueado && 'opacity-50')}>
                <input type="radio" name="modo" checked={form.modo === m} disabled={bloqueado} onChange={() => set('modo', m)} />
                {MODO_LABEL[m]}{bloqueado && <span className="text-xs text-tinta-suave">(solo con el agente en Windows)</span>}
              </label>
            )
          })}
        </fieldset>

        {form.modo === 'com' && (
          <div className="grid grid-cols-2 gap-2">
            <label className={label}>Puerto COM<input className={input} value={form.puertoCom} placeholder="COM5" onChange={e => set('puertoCom', e.target.value.toUpperCase())} /></label>
            <label className={label}>Baudios
              <select className={input} value={form.baudios} onChange={e => set('baudios', Number(e.target.value))}>
                {[9600, 19200, 38400, 57600, 115200].map(b => <option key={b} value={b}>{b}</option>)}
              </select>
            </label>
            <p className="col-span-2 text-xs text-tinta-suave">Bluetooth: empareja la ticketera en Windows; aparece como «Standard Serial over Bluetooth link (COMn)». Si hay dos, suele servir el de salida.</p>
          </div>
        )}
        {form.modo === 'windows' && (
          <label className={label}>Nombre de la impresora en Windows
            <input className={input} value={form.impresora} placeholder="POS-80C" onChange={e => set('impresora', e.target.value)} />
          </label>
        )}
        {form.modo === 'red' && (
          <div className="grid grid-cols-[1fr_6rem] gap-2">
            <label className={label}>IP o nombre del equipo<input className={input} value={form.ip} placeholder="192.168.1.50" onChange={e => set('ip', e.target.value)} /></label>
            <label className={label}>Puerto<input className={input} inputMode="numeric" value={form.puerto} onChange={e => set('puerto', Number(e.target.value) || 0)} /></label>
          </div>
        )}
        {form.modo === 'archivo' && <p className="text-xs text-tinta-suave">Cada ticket se guarda como .bin en <code>state/ticketera/impresiones</code> del agente. Solo para probar.</p>}

        {(form.modo === 'com' || form.modo === 'windows') && enWindows && (
          <div className="space-y-2">
            <button type="button" onClick={() => void onBuscar()} disabled={buscando} className="min-h-11 rounded-lg border px-3">
              {buscando ? 'Buscando…' : 'Buscar dispositivos'}
            </button>
            {disp && form.modo === 'com' && (
              <Lista vacio="No hay puertos COM. ¿Está emparejada la ticketera?">
                {disp.puertos.map(p => <Opcion key={p.puerto} activa={form.puertoCom === p.puerto} onClick={() => set('puertoCom', p.puerto)}>{p.nombre}</Opcion>)}
              </Lista>
            )}
            {disp && form.modo === 'windows' && (
              <Lista vacio="No hay impresoras instaladas.">
                {disp.impresoras.map(p => <Opcion key={p.nombre} activa={form.impresora === p.nombre} onClick={() => set('impresora', p.nombre)}>{p.nombre} <span className="text-xs text-tinta-suave">({p.puerto})</span></Opcion>)}
              </Lista>
            )}
          </div>
        )}

        {form.modo !== 'ninguna' && <>
          <div className="grid grid-cols-2 gap-2">
            <label className={label}>Columnas
              <select className={input} value={form.columnas} onChange={e => set('columnas', Number(e.target.value) as AjustesTicketera['columnas'])}>
                <option value={48}>48 (80 mm)</option><option value={42}>42 (80 mm, algunos modelos)</option><option value={32}>32 (58 mm)</option>
              </select>
            </label>
            <label className={label}>Página de códigos (acentos)
              <select className={input} value={form.paginaCodigos} onChange={e => set('paginaCodigos', e.target.value as AjustesTicketera['paginaCodigos'])}>
                <option value="cp850">CP850 (la más compatible)</option><option value="wpc1252">WPC1252</option>
              </select>
            </label>
          </div>
          <Casilla checked={form.cortar} onChange={v => set('cortar', v)}>Corta el papel <span className="text-xs text-tinta-suave">(desmarcar si no tiene cortador: solo avanza para arrancarlo)</span></Casilla>
          <Casilla checked={form.alCobrar} onChange={v => set('alCobrar', v)}>Imprimir el ticket al cobrar en Ventas</Casilla>
          <label className={label}>Copias del ticket de venta
            <select className={input} value={form.copiasVenta} onChange={e => set('copiasVenta', Number(e.target.value))}>
              {[1, 2, 3].map(n => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
        </>}

        {error && <p className="text-rojo-600">{error}</p>}
        <div className="flex flex-wrap gap-2">
          <button disabled={!cambios || guardando} className="min-h-11 rounded-lg bg-marca-solido px-5 font-medium text-white disabled:opacity-40">
            {guardando ? 'Guardando…' : 'Guardar'}
          </button>
          {cambios && <button type="button" onClick={() => { setForm(tk.ajustes); setError('') }} className="min-h-11 rounded-lg border px-4">Descartar cambios</button>}
          <button type="button" disabled={cambios || !tk.activa} onClick={() => void tk.imprimir(prueba())}
                  title={cambios ? 'Guarda los cambios primero' : undefined} className="ml-auto min-h-11 rounded-lg border px-4 disabled:opacity-40">
            Imprimir prueba
          </button>
          <button type="button" onClick={() => tk.verPdf(prueba())} className="min-h-11 rounded-lg border px-4">Prueba en PDF</button>
        </div>
        <p className="text-xs text-tinta-suave">Antes de dar por terminada la instalación, imprime la prueba y revisa el ancho (la regla debe llenar
          una línea), los acentos y el corte.</p>
      </form>

      <Cola />
    </div>
  )
}

/** La cola de impresión del agente, con reintentar y cancelar. */
function Cola() {
  const { estado, refrescar } = useTicketera()
  const [lista, setLista] = useState<TrabajoTicketera[]>([])
  useEffect(() => {
    let vivo = true
    const leer = () => leerTrabajos().then(l => { if (vivo) setLista(l) }, () => {})
    void leer()
    const t = setInterval(leer, 3000)
    return () => { vivo = false; clearInterval(t) }
  }, [estado?.pendientes, estado?.ultimoImpreso?.en])

  async function accion(f: () => Promise<unknown>) {
    try { await f(); setLista(await leerTrabajos()); void refrescar() } catch (e) { toast.error((e as Error).message, { id: 'ticketera' }) }
  }
  return (
    <section className="rounded-lg bg-tarjeta p-3 text-sm shadow">
      <h2 className="mb-1 text-xs text-tinta-suave">Cola de impresión (los impresos y cancelados se borran a los 7 días)</h2>
      <ul className="divide-y">
        {lista.map(t => (
          <li key={t.id} className="flex flex-wrap items-center gap-2 py-2">
            <span className="min-w-0 flex-1">
              {t.titulo}
              <span className="block text-xs text-tinta-suave">#{t.id} · {hora(t.creado_en)}{t.intentos > 0 && ` · ${t.intentos} intento${t.intentos === 1 ? '' : 's'}`}</span>
              {t.error && t.estado === 'error' && <span className="block text-xs text-rojo-700">{t.error}</span>}
            </span>
            <span className={`rounded-full px-2 py-0.5 text-xs ${ESTADO_STYLE[t.estado]}`}>{t.imprimiendo ? 'imprimiendo' : t.estado}</span>
            {(t.estado === 'error' || t.estado === 'cancelado') && (
              <button onClick={() => void accion(() => reintentar(t.id))} className="min-h-11 rounded-lg border px-3">Reintentar</button>
            )}
            {(t.estado === 'error' || t.estado === 'pendiente') && !t.imprimiendo && (
              <button onClick={() => void accion(() => cancelar(t.id))} className="min-h-11 rounded-lg border border-rojo-300 px-3 text-rojo-700">Cancelar</button>
            )}
          </li>
        ))}
        {!lista.length && <li className="py-3 text-center text-tinta-suave">Todavía no se imprimió nada.</li>}
      </ul>
    </section>
  )
}

function Casilla({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  return (
    <label className="flex min-h-11 items-center gap-2">
      <input type="checkbox" className="size-5" checked={checked} onChange={e => onChange(e.target.checked)} />
      <span>{children}</span>
    </label>
  )
}

function Lista({ vacio, children }: { vacio: string; children: ReactNode[] }) {
  return children.length ? <ul className="space-y-1">{children}</ul> : <p className="text-xs text-tinta-suave">{vacio}</p>
}

function Opcion({ activa, onClick, children }: { activa: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <li>
      <button type="button" onClick={onClick} className={cn('min-h-11 w-full rounded-lg border px-3 text-left', activa && 'border-marca-700 bg-marca-50')}>{children}</button>
    </li>
  )
}
