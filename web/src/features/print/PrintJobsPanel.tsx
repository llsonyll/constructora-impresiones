import { useMemo, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import Sheet from '@/components/Sheet'
import { money } from '@/lib/format'
import type { Product } from '@/types/domain'
import {
  cambiarHojas, cambiarPrecio, describirJob, formatJobTimestamp, hojasAsignadas, lineasDeReparto,
  precioEn, productosParaJob, totalReparto, type Job, type Reparto,
} from './core'
import { toProductoImpresion } from './adapter'
import type { PrintAgent } from './usePrintAgent'
import type { ServicePrefill } from './NewServiceSheet'
import Aviso from '@/components/Aviso'

export interface PrintLine { product_id: string; description: string; qty: number; unit_price: number }

interface Props {
  agent: PrintAgent
  products: Product[]
  onAdd: (lines: PrintLine[], resto: number) => void
  onClose: () => void
  /** Abrir "Nuevo servicio" (si el usuario puede crearlos), con tipo y color del trabajo. */
  onNewService?: (prefill: ServicePrefill) => void
  /** Oculta el panel sin cerrarlo (mientras el formulario de servicio está encima). */
  hidden?: boolean
}

const ESTADO: Record<PrintAgent['estado'], string> = {
  nunca: '⚪ Agente no conectado', conectando: 'Conectando…', conectado: '🟢 Conectado', perdido: '🔴 Se perdió la conexión',
}

/** Trabajos detectados por el agente: repartir las hojas entre productos de impresión y pasarlas al ticket. */
export default function PrintJobsPanel({ agent, products, onAdd, onClose, onNewService, hidden }: Props) {
  const catalogo = useMemo(() => products.map(toProductoImpresion), [products])
  // Reparto en memoria por trabajo (igual que en /index.html): se pierde al cerrar, el trabajo no.
  const [repartos, setRepartos] = useState<Record<string, Reparto>>({})
  const [aviso, setAviso] = useState('')
  const repartoDe = (j: Job) => repartos[j.id] ?? {}
  const setReparto = (j: Job, r: Reparto) => setRepartos(s => ({ ...s, [j.id]: r }))

  function sumar(j: Job, pid: string, delta: number) {
    const nuevo = cambiarHojas(j, repartoDe(j), pid, delta)
    if (!nuevo) { setAviso('Ya asignaste todas las hojas de este trabajo.'); return }
    setAviso(''); setReparto(j, nuevo)
  }

  function agregar(j: Job) {
    const { lineas, usadas, resto } = lineasDeReparto(j, repartoDe(j), catalogo)
    if (!usadas) return
    onAdd(lineas.map(l => ({ product_id: l.producto.id, description: l.producto.nombre, qty: l.qty, unit_price: l.precio })), resto)
    setRepartos(({ [j.id]: _, ...s }) => s)
    agent.dejarHojas(j.id, resto)
  }

  function ignorar(j: Job) {
    setRepartos(({ [j.id]: _, ...s }) => s)
    agent.quitar(j.id)
  }

  async function actualizar() {
    setAviso('')
    const nuevos = await agent.revisar()
    if (nuevos === 0) setAviso('No hay trabajos nuevos.')
  }

  const pendientes = agent.pendientes.slice().reverse()

  return (
    <Sheet onClose={onClose} label="Trabajos de impresión" hidden={hidden} className="space-y-3 sm:max-w-lg">
      <div className="flex items-center gap-2">
        <h2 className="flex-1 font-semibold">Impresiones y copias</h2>
        <span className="text-xs text-tinta-suave">{ESTADO[agent.estado]}</span>
        {agent.estado === 'conectado' ? (
          <button onClick={actualizar} disabled={agent.revisando} title="Revisar ya las impresoras, sin esperar"
                  className="inline-flex min-h-11 items-center gap-1 rounded border px-3 text-sm disabled:opacity-60">
            <RefreshCw className={`size-4 ${agent.revisando ? 'animate-spin' : ''}`} aria-hidden />
            {agent.revisando ? 'Revisando…' : 'Actualizar'}
          </button>
        ) : (
          <button onClick={agent.conectar} className="min-h-11 rounded border px-3 text-sm">Conectar</button>
        )}
      </div>
      {pendientes.length > 50 && (
        <p className="flex items-center justify-between rounded bg-relleno px-3 py-2 text-sm text-tinta-3">
          <span>{pendientes.length} trabajos acumulados</span>
          <button onClick={() => agent.limpiarAntiguos()}
                  className="rounded border bg-tarjeta px-3 py-1 text-sm hover:bg-relleno-suave">
            Limpiar antiguos (dejar últimos 50)
          </button>
        </p>
      )}
      {aviso && <Aviso role="status">{aviso}</Aviso>}

      {!pendientes.length && <p className="py-6 text-center text-sm text-tinta-suave">No hay trabajos pendientes.</p>}

      <ul className="space-y-3">
        {pendientes.map(j => {
          const lista = productosParaJob(j, catalogo)
          const reparto = repartoDe(j)
          const usadas = hojasAsignadas(reparto)
          return (
            // La clave cambia al quedar hojas pendientes: reinicia los precios editados (inputs no controlados).
            <li key={`${j.id}:${j.hojas}`} className="rounded-lg border p-3">
              <div className="font-medium">{describirJob(j)}</div>
              <div className="mb-2 text-xs text-tinta-suave">
                {formatJobTimestamp(j.timestamp)}{j.documento && ` · ${j.documento}`}{j.duplex && ' · doble cara'}
              </div>

              {lista.length ? (
                <div className="divide-y">
                  {lista.map(({ p, sug }) => (
                    <div key={p.id} className={`flex items-center gap-2 py-1 text-sm ${sug ? 'font-medium' : ''}`}>
                      <span className="min-w-0 flex-1">{sug && '★ '}{p.nombre}</span>
                      <input type="number" min={0} step="0.10" inputMode="decimal" aria-label={`Precio por hoja de ${p.nombre}`}
                             title="Precio por hoja (solo para esta venta)"
                             // No controlado: al escribir "0." un input controlado volvería a "0".
                             defaultValue={precioEn(reparto, p)}
                             onChange={e => setReparto(j, cambiarPrecio(reparto, p.id, e.target.value))}
                             className="min-h-11 w-20 rounded border px-2 text-right text-base sm:text-sm" />
                      <div className="flex items-center rounded border">
                        <button className="grid size-11 place-items-center text-lg" onClick={() => sumar(j, p.id, -1)} aria-label="Menos">−</button>
                        <span className="w-8 text-center tabular-nums">{reparto[p.id]?.qty ?? 0}</span>
                        <button className="grid size-11 place-items-center text-lg" onClick={() => sumar(j, p.id, 1)} aria-label="Más">+</button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-tinta-suave">
                  No hay productos configurados para este tipo de trabajo.
                  {!onNewService && ' Configúralos en Inventario (categorías “Fotocopias” e “Impresiones”, sección “Trabajos detectados”).'}
                </p>
              )}
              {onNewService && (
                <button onClick={() => onNewService(prefillDe(j))} className="mt-1 min-h-11 text-sm text-copias-800 underline-offset-2 hover:underline">
                  + {lista.length ? '¿No está? Crear' : 'Crear'} servicio de {j.fuente === 'konica-copia' ? 'fotocopia' : 'impresión'} {j.color ? 'color' : 'B/N'}
                </button>
              )}

              <div className="mt-2 flex items-center gap-2">
                {lista.length > 0 && (
                  <span className="flex-1 text-sm">
                    Asignadas {usadas} de {j.hojas} · <b className="tabular-nums">{money(totalReparto(reparto, catalogo))}</b>
                  </span>
                )}
                <button onClick={() => ignorar(j)} className="ml-auto min-h-11 rounded border px-3 text-sm">Ignorar</button>
                {lista.length > 0 && (
                  <button disabled={!usadas} onClick={() => agregar(j)}
                          className="min-h-11 rounded bg-marca-solido px-3 text-sm text-white disabled:opacity-40">Agregar al ticket</button>
                )}
              </div>
            </li>
          )
        })}
      </ul>
    </Sheet>
  )
}

/** Tipo y color del trabajo para precargar el formulario de servicio nuevo. */
const prefillDe = (j: Job): ServicePrefill => ({ kind: j.fuente === 'konica-copia' ? 'fotocopia' : 'impresion', color: j.color, duplex: !!j.duplex })
