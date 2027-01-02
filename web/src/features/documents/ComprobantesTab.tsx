import { useState } from 'react'
import { Link } from 'react-router-dom'
import { RefreshCw, TriangleAlert } from 'lucide-react'
import { chipSelect, neutralIdle } from '@/lib/chip'
import { money } from '@/lib/format'
import { dateLabel, friendlyDocError, useComprobantes, type ReceiptType } from './api'
import { ESTADOS, detalleSunat, docBuscado, estadoVista, tipoLabel, type EstadoComprobante } from './comprobantes'

/** Boletas y facturas electrónicas con su estado actual en SUNAT, leído de la API de facturación (solo admin). */
export default function ComprobantesTab() {
  const [estado, setEstado] = useState<EstadoComprobante | ''>('')
  const [tipo, setTipo] = useState<ReceiptType | ''>('')
  const [desde, setDesde] = useState('')
  const [hasta, setHasta] = useState('')
  const [texto, setTexto] = useState('')
  const doc = docBuscado(texto)
  const { data, isLoading, error, isFetching, isFetchingNextPage, hasNextPage, fetchNextPage, refetch } =
    useComprobantes({ estado, tipo, desde, hasta, cliente_doc: doc ?? '' })
  const lista = data?.pages.flatMap(p => p.comprobantes) ?? []
  const filtrado = !!(estado || tipo || desde || hasta || doc)

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <select value={estado} onChange={e => setEstado(e.target.value as EstadoComprobante | '')} aria-label="Estado" className={chipSelect}>
          <option value="">Todos los estados</option>
          {Object.entries(ESTADOS).map(([id, e]) => <option key={id} value={id}>{e.label}</option>)}
        </select>
        <select value={tipo} onChange={e => setTipo(e.target.value as ReceiptType | '')} aria-label="Tipo" className={chipSelect}>
          <option value="">Boletas y facturas</option>
          <option value="boleta">Boletas</option>
          <option value="factura">Facturas</option>
        </select>
        <button type="button" onClick={() => void refetch()} disabled={isFetching}
                className={`ml-auto flex min-h-11 items-center gap-2 rounded-lg border px-3 text-sm disabled:opacity-50 ${neutralIdle}`}>
          <RefreshCw className={`size-4 ${isFetching && !isFetchingNextPage ? 'animate-spin' : ''}`} />Actualizar
        </button>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className="text-xs text-tinta-suave">Desde
          <input type="date" value={desde} max={hasta || undefined} onChange={e => setDesde(e.target.value)}
                 className="mt-1 min-h-11 w-full rounded-lg border bg-tarjeta px-3 text-base text-tinta" />
        </label>
        <label className="text-xs text-tinta-suave">Hasta
          <input type="date" value={hasta} min={desde || undefined} onChange={e => setHasta(e.target.value)}
                 className="mt-1 min-h-11 w-full rounded-lg border bg-tarjeta px-3 text-base text-tinta" />
        </label>
      </div>
      <div>
        <input value={texto} onChange={e => setTexto(e.target.value)} inputMode="numeric" placeholder="DNI o RUC del cliente"
               aria-label="Buscar por DNI o RUC" className="min-h-11 w-full rounded-lg border bg-tarjeta px-3 text-base" />
        {texto.trim() && !doc && <p className="mt-1 text-xs text-tinta-suave">Escribe el DNI (8 dígitos) o el RUC (11) completo.</p>}
      </div>

      {isLoading && <p className="text-tinta-suave">Cargando…</p>}
      {error && <p role="alert" className="text-rojo-600">No se pudieron cargar: {friendlyDocError(error)}</p>}

      {data && (
        <ul className="divide-y rounded-lg bg-tarjeta shadow">
          {lista.map(c => {
            const e = estadoVista(c.estado)
            const detalle = detalleSunat(c)
            const cuerpo = (
              <div className="flex items-center gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="font-mono text-sm font-medium">{c.numero_completo}</span>
                    <span className={`rounded-full px-2 text-xs ${e.estilo}`}>{e.label}</span>
                  </div>
                  <div className="truncate text-sm">{c.cliente_nombre}{/[1-9]/.test(c.cliente_doc) && <span className="text-tinta-suave"> · {c.cliente_doc}</span>}</div>
                  <div className="text-xs text-tinta-suave">
                    {tipoLabel(c.tipo_documento)} · {dateLabel(c.fecha_emision)}
                    {c.venta != null && ` · venta #${c.venta}`}
                    {c.registro_quitado && ' · registro quitado de la venta'}
                  </div>
                  {detalle && <p className={`mt-1 text-xs break-words ${c.estado === 'rechazado' ? 'text-rojo-700' : 'text-tinta-3'}`}>{c.estado === 'pendiente' ? 'Aún no se pudo enviar: ' : 'SUNAT: '}{detalle}</p>}
                  {!c.document_id && (
                    <p className="mt-1 flex items-center gap-1 text-xs text-tinta-2"><TriangleAlert className="size-3.5 shrink-0" />Emitido, pero sin anotar en ninguna venta</p>
                  )}
                </div>
                <span className={`shrink-0 font-semibold tabular-nums ${c.estado === 'anulado' || c.estado === 'rechazado' ? 'text-tinta-tenue line-through' : ''}`}>{money(c.total)}</span>
              </div>
            )
            return (
              <li key={c.api_id}>
                {c.document_id
                  ? <Link to={`/documentos/${c.document_id}`} className="block p-3 hover:bg-relleno">{cuerpo}</Link>
                  : <div className="p-3">{cuerpo}</div>}
              </li>
            )
          })}
          {!lista.length && (
            <li className="p-6 text-center text-sm text-tinta-suave">
              {filtrado ? 'Ningún comprobante coincide con los filtros.' : 'Todavía no hay comprobantes electrónicos. Se emiten desde Hoy, en el detalle de la venta.'}
            </li>
          )}
        </ul>
      )}
      {hasNextPage && (
        <button type="button" onClick={() => void fetchNextPage()} disabled={isFetching}
                className={`min-h-11 w-full rounded-lg border text-sm disabled:opacity-50 ${neutralIdle}`}>
          {isFetchingNextPage ? 'Cargando…' : 'Ver más'}
        </button>
      )}
      <p className="text-center text-xs text-tinta-suave">Solo los emitidos desde la app. Las boletas y facturas hechas en el portal SOL se ven en Hoy, en su venta.</p>
    </div>
  )
}
