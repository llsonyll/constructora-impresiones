import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import PageHeader from '@/components/PageHeader'
import { useTicketera } from '@/features/ticketera/TicketeraProvider'
import { ErrorAgente } from '@/features/ticketera/agente'
import { money } from '@/lib/format'
import { useDescargas } from './DescargasProvider'
import { descartar, etiquetaComprobante, guardarAjustes, leerAjustes, probar, type LecturaDescargas, type Prueba } from './descargas'
import Aviso from '@/components/Aviso'

const MAX_CARPETAS = 10
const input = 'min-h-11 w-full min-w-0 rounded-lg border bg-tarjeta px-3 text-base'
const cuando = (iso: string) => new Date(iso).toLocaleString('es-PE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })

type Estado = 'buscando' | 'sin-agente' | 'agente-viejo' | 'listo'

/**
 * Descargas SOL (admin): el agente de ESTA PC vigila las carpetas de Descargas y entrega al POS cada boleta o factura
 * que se baja del portal SOL, para registrarla en su venta sin escribir la serie y el número. Los ajustes los guarda
 * el agente (son de la PC) y se aplican al instante.
 */
export default function DescargasPage() {
  const { negocio } = useTicketera()
  const descargas = useDescargas()
  const [estado, setEstado] = useState<Estado>('buscando')
  const [lectura, setLectura] = useState<LecturaDescargas | null>(null)
  const [activo, setActivo] = useState(false)
  const [carpetas, setCarpetas] = useState<string[]>([])
  const [nueva, setNueva] = useState('')
  const [prueba, setPrueba] = useState<{ ruta: string; r: Prueba } | null>(null)
  const [error, setError] = useState('')
  const [guardando, setGuardando] = useState(false)

  const aplicar = useCallback((l: LecturaDescargas) => {
    setLectura(l); setActivo(l.ajustes.activo); setCarpetas(l.ajustes.carpetas); setEstado('listo')
  }, [])
  const cargar = useCallback(async () => {
    try { aplicar(await leerAjustes()) }
    catch (e) { setEstado(e instanceof ErrorAgente && e.status === 404 ? 'agente-viejo' : 'sin-agente') }
  }, [aplicar])
  useEffect(() => { void cargar() }, [cargar])

  const ruc = negocio.ruc ?? ''
  const cambios = lectura != null && (activo !== lectura.ajustes.activo || ruc !== lectura.ajustes.ruc
    || carpetas.join('\n') !== lectura.ajustes.carpetas.join('\n'))

  async function guardar() {
    setError('')
    setGuardando(true)
    try {
      aplicar(await guardarAjustes({ activo, carpetas, ruc }))
      toast.success(activo ? 'Guardado: ya se vigilan las Descargas de esta PC' : 'Guardado: vigilancia apagada')
    } catch (e) { setError((e as Error).message) } finally { setGuardando(false) }
  }

  async function onProbar(e: FormEvent) {
    e.preventDefault()
    const ruta = nueva.trim()
    if (!ruta) return
    setError('')
    try { setPrueba({ ruta, r: await probar(ruta) }) } catch (err) { setPrueba(null); setError((err as Error).message) }
  }
  function agregar() {
    const ruta = nueva.trim()
    if (!ruta || carpetas.includes(ruta)) return
    setCarpetas([...carpetas, ruta]); setNueva(''); setPrueba(null)
  }

  async function onDescartar(token: string, etiqueta: string) {
    if (!confirm(`¿Quitar ${etiqueta} de la lista? El archivo sigue en Descargas; para registrarla después, arrástrelo a la venta.`)) return
    try { await descartar(token); toast.success('Quitada de la lista') } catch (e) { toast.error((e as Error).message) }
  }

  if (estado !== 'listo' || !lectura) {
    return (
      <div className="mx-auto max-w-2xl space-y-3 p-3 md:p-4">
        <PageHeader title="Descargas SOL" />
        <section className="space-y-2 rounded-lg bg-tarjeta p-4 text-sm shadow">
          {estado === 'buscando' && <p className="text-tinta-suave">Buscando el agente de esta PC…</p>}
          {estado === 'sin-agente' && <>
            <p className="font-medium">Esta PC no tiene el agente de la tienda.</p>
            <p className="text-tinta-3">Las boletas y facturas se detectan en la PC donde se bajan de SOL, con el agente
              (servicio <i>FerreteriaCollector</i>) corriendo. Abre esta pantalla en esa PC.</p>
          </>}
          {estado === 'agente-viejo' && <>
            <p className="font-medium">El agente de esta PC es de una versión que no vigila Descargas.</p>
            <p className="text-tinta-3">Copia la versión nueva de <code>collector-agent</code> y reinicia el servicio
              <i> FerreteriaCollector</i> (ver su README).</p>
          </>}
          <button onClick={() => void cargar()} className="min-h-11 rounded-lg border px-4">Volver a buscar</button>
        </section>
      </div>
    )
  }

  const puedeAgregar = !!prueba && prueba.ruta === nueva.trim() && prueba.r.legible
  const estadoDe = new Map(lectura.carpetas.map(c => [c.ruta, c]))
  const automaticas = lectura.carpetas.filter(c => c.origen === 'usuario')

  return (
    <div className="mx-auto max-w-2xl space-y-3 p-3 pb-[calc(2rem+env(safe-area-inset-bottom))] md:p-4">
      <PageHeader title="Descargas SOL" />

      <section className="space-y-3 rounded-lg bg-tarjeta p-4 text-sm shadow">
        <p className="text-tinta-3">
          Al bajar una boleta o factura del portal SOL en esta PC, aparece sola en la venta (o se registra en la venta
          que coincide) y se imprime. Solo se leen los archivos del portal (<code>BOLETA…</code> / <code>FACTURA…</code>,
          .zip o .xml de hasta 700 KB); nada se borra ni se mueve.
        </p>
        <label className="flex min-h-11 items-center gap-2 font-medium">
          <input type="checkbox" className="size-5" checked={activo} onChange={e => setActivo(e.target.checked)} />
          Vigilar las Descargas de esta PC
        </label>
        {!ruc && <Aviso>Falta el RUC de la tienda en los datos del negocio: sin él no se descartan comprobantes de otro RUC.</Aviso>}
        {ruc && <p className="text-xs text-tinta-suave">Solo se toman comprobantes emitidos con el RUC {ruc}.</p>}
      </section>

      <section className="space-y-2 rounded-lg bg-tarjeta p-4 text-sm shadow">
        <h2 className="font-semibold">Carpetas</h2>
        <p className="text-xs text-tinta-suave">Descargas de cada usuario de Windows de esta PC (se buscan solas):</p>
        {automaticas.length === 0 && <p className="text-tinta-suave">No se encontró ninguna.</p>}
        <ul className="space-y-1">
          {automaticas.map(c => (
            <li key={c.ruta} className="flex items-start gap-2 break-all">
              <span>{c.ok ? '✅' : '❌'}</span><span className="font-mono text-xs">{c.ruta}</span>
              {!c.ok && <span className="text-xs text-rojo-600">{c.error}</span>}
            </li>
          ))}
        </ul>
        <p className="pt-1 text-xs text-tinta-suave">Otras carpetas (si el navegador guarda en otro lado), hasta {MAX_CARPETAS}:</p>
        <ul className="space-y-1">
          {carpetas.map(ruta => {
            const e = estadoDe.get(ruta)
            return (
              <li key={ruta} className="flex items-center gap-2">
                <span>{!e ? '…' : e.ok ? '✅' : '❌'}</span>
                <span className="min-w-0 flex-1 break-all font-mono text-xs">{ruta}{!e && <i className="font-sans text-tinta-suave"> (sin guardar)</i>}
                  {e && !e.ok && <span className="font-sans text-rojo-600"> · {e.error}</span>}</span>
                <button onClick={() => setCarpetas(carpetas.filter(r => r !== ruta))} className="min-h-11 shrink-0 rounded-lg border px-3 text-xs">Quitar</button>
              </li>
            )
          })}
        </ul>
        {carpetas.length < MAX_CARPETAS && (
          <form onSubmit={onProbar} className="flex flex-wrap gap-2">
            <input className={`${input} flex-1 font-mono text-sm`} value={nueva} placeholder="C:\Users\caja\Downloads"
                   onChange={e => { setNueva(e.target.value); setPrueba(null) }} aria-label="Ruta de la carpeta" />
            <button className="min-h-11 rounded-lg border px-4">Probar</button>
            <button type="button" onClick={agregar} disabled={!puedeAgregar} title="Pruébela primero" className="min-h-11 rounded-lg border px-4 disabled:opacity-50">Agregar</button>
          </form>
        )}
        {prueba && prueba.ruta === nueva.trim() && (
          <p className={prueba.r.legible ? 'text-listo-700' : 'text-rojo-600'}>
            {prueba.r.legible
              ? `✅ Existe y se puede leer: ${prueba.r.archivos} comprobante(s) del portal adentro.`
              : `❌ ${prueba.r.existe ? `Existe pero no se puede leer (${prueba.r.error}).` : prueba.r.error ?? 'No existe.'}`}
          </p>
        )}
      </section>

      {error && <p className="text-sm text-rojo-600">{error}</p>}
      <div className="flex justify-end">
        <button onClick={() => void guardar()} disabled={guardando || !cambios}
                className="min-h-11 rounded-lg bg-marca-solido px-5 text-sm text-white disabled:opacity-50">
          {guardando ? 'Guardando…' : 'Guardar'}
        </button>
      </div>

      <section className="space-y-2 rounded-lg bg-tarjeta p-4 text-sm shadow">
        <h2 className="font-semibold">Último detectado</h2>
        {lectura.ultimo
          ? <p>{lectura.ultimo.etiqueta} · {money(lectura.ultimo.total)} · {cuando(lectura.ultimo.en)}</p>
          : <p className="text-tinta-suave">Ninguno desde que arrancó el agente.</p>}
        <button onClick={() => void cargar()} className="min-h-11 rounded-lg border px-4 text-xs">Actualizar</button>
      </section>

      <section className="space-y-2 rounded-lg bg-tarjeta p-4 text-sm shadow">
        <h2 className="font-semibold">Bajados sin venta</h2>
        <p className="text-xs text-tinta-suave">Ninguna pantalla los registró. Se registran desde la venta en <i>Hoy</i> → «Boleta / factura SOL».</p>
        {descargas.sinVenta.length === 0 && <p className="text-tinta-suave">Ninguno.</p>}
        <ul className="divide-y">
          {descargas.sinVenta.map(c => (
            <li key={c.token} className="flex items-center justify-between gap-2 py-1">
              <span>{etiquetaComprobante(c)} · {c.fecha.split('-').reverse().join('/')} · {money(c.total)}</span>
              <button onClick={() => void onDescartar(c.token, etiquetaComprobante(c))} className="min-h-11 shrink-0 rounded-lg border px-3 text-xs">Quitar</button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}
