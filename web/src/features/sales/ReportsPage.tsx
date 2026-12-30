import { useMemo, useState } from 'react'
import { Share2 } from 'lucide-react'
import FilterBar from '@/components/FilterBar'
import PageHeader from '@/components/PageHeader'
import CajaIcon from '@/components/CajaIcon'
import { CAJAS, CAJA_LABEL, CAJA_THEME } from '@/lib/caja'
import { useTicketera } from '@/features/ticketera/TicketeraProvider'
import CompartirSheet from '@/features/compartir/CompartirSheet'
import { COLOR, MAX_DIAS_GRAFICO, type DatosReporte, tarjetaReporte, textoReporte } from '@/features/compartir/tarjeta'
import {
  type AtajoRango, cortarALaHora, diaLocal, etiquetaDia, etiquetaRango, filtrarVentas, flechaVariacion, periodoAnterior, resumirVentas, sumarDias,
  titularReporte, variacion,
} from './reporte'
import { money, round2 } from '@/lib/format'
import type { Caja, PaymentMethod, Shift } from '@/types/domain'
import { PAYMENT_LABEL, SHIFT_LABEL, todayLocal, useCashierNames, useRangeSales } from './api'
import { Breakdown, CajaByShift, byCategory, cajaShiftMatrix } from './summary'
import { chip, chipSelect } from '@/lib/chip'
import { plain } from '@/features/documents/api'

const dayOf = diaLocal
const shiftDays = sumarDias
const CAJA_EMOJI = { ferreteria: '🔧', copias: '🖨️' } as const
const ahoraTexto = (d: Date) => `${d.toLocaleDateString('es-PE', { day: '2-digit', month: '2-digit', year: 'numeric' })} ${d.toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })}`
const dayLabel = (day: string) => {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString('es-PE', { weekday: 'short', day: '2-digit', month: 'short' })
}

/** Atajos de rango (fechas locales, ambos extremos inclusive). */
function presets(today: string): { id: AtajoRango; label: string; from: string; to: string }[] {
  const [y, m] = today.split('-').map(Number)
  return [
    { id: 'hoy', label: 'Hoy', from: today, to: today },
    { id: 'ayer', label: 'Ayer', from: shiftDays(today, -1), to: shiftDays(today, -1) },
    { id: '7d', label: 'Últimos 7 días', from: shiftDays(today, -6), to: today },
    { id: 'mes', label: 'Este mes', from: todayLocal(new Date(y, m - 1, 1)), to: today },
    { id: 'mes-1', label: 'Mes pasado', from: todayLocal(new Date(y, m - 2, 1)), to: todayLocal(new Date(y, m - 1, 0)) },
  ]
}

/** Reportes por rango de fechas (admin): totales, caja × turno, categorías, por día, productos y exportación CSV. */
export default function ReportsPage() {
  const today = todayLocal()
  const ranges = presets(today)
  const [from, setFrom] = useState(ranges[3].from)
  const [to, setTo] = useState(today)
  const [caja, setCaja] = useState<Caja | ''>('')
  const [shift, setShift] = useState<Shift | ''>('')
  const [method, setMethod] = useState<PaymentMethod | ''>('')
  const [cashier, setCashier] = useState('')
  const [category, setCategory] = useState('')

  const { data: sales = [], isLoading, isFetching, error } = useRangeSales(from, to)
  const { data: names = {} } = useCashierNames()

  const filtered = useMemo(() => filtrarVentas(sales, { caja, shift, method, cashier }), [sales, caja, shift, method, cashier])
  const valid = useMemo(() => filtered.filter(s => s.status === 'completada'), [filtered])
  const r = useMemo(() => resumirVentas(filtered, category), [filtered, category])
  const { total, porMedio: byMethod, porDia: byDay, productos: products } = r
  const matrix = cajaShiftMatrix(valid)
  const categories = byCategory(valid)
  const cashiers = [...new Set(sales.map(s => s.cashier_id).filter((x): x is string => !!x))]

  // Comparación con el período anterior (mismos filtros). Si el rango llega a hoy, el último día del anterior se
  // corta a la hora actual, para no comparar medio día de hoy contra un día completo.
  const prev = periodoAnterior(from, to)
  const { data: prevSales } = useRangeSales(prev.from, prev.to)
  const comparacion = useMemo(() => {
    if (!prevSales || from > to) return null
    const ahora = new Date()
    const corta = to === today
    const base = corta ? cortarALaHora(prevSales, prev.to, ahora) : prevSales
    const v = variacion(total, resumirVentas(filtrarVentas(base, { caja, shift, method, cashier })).total)
    if (v == null) return null
    const hora = ahora.toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    return { variacion: v, cortado: corta, contra: `${etiquetaRango(prev.from, prev.to, { anio: false })}${corta ? ` hasta las ${hora}` : ''}` }
  }, [prevSales, from, to, today, total, caja, shift, method, cashier])
  const [showAll, setShowAll] = useState(false)
  const [sharing, setSharing] = useState(false)
  const [conMargen, setConMargen] = useState(false)
  const { negocio } = useTicketera()

  function exportCsv() {
    const header = ['Venta', 'Fecha', 'Hora', 'Turno', 'Cajero', 'Pago', 'Estado', 'Caja', 'Categoria', 'Producto', 'Cantidad',
                    'PrecioUnitario', 'Subtotal', 'CostoUnitario', 'TotalVenta']
    const rows = filtered.slice().reverse().flatMap(v => v.items.map(i => [
      v.number ?? '', dayOf(v.sold_at),
      new Date(v.sold_at).toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }),
      SHIFT_LABEL[v.shift], v.cashier_id ? names[v.cashier_id] ?? '' : '', PAYMENT_LABEL[v.payment_method], v.status,
      CAJA_LABEL[v.caja], i.category, i.description, i.qty, plain(i.unit_price, 6), i.subtotal.toFixed(2),
      i.unit_cost == null ? '' : i.unit_cost.toFixed(2), v.total.toFixed(2),
    ]))
    const csv = [header, ...rows].map(r => r.map(x => `"${String(x).replace(/"/g, '""')}"`).join(',')).join('\r\n')
    // BOM: Excel abre el UTF-8 con tildes correctamente.
    const url = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url; a.download = `ventas_${from}_a_${to}.csv`; a.click()
    URL.revokeObjectURL(url)
  }

  const activePreset = ranges.find(r => r.from === from && r.to === to)?.id
  const badRange = from > to
  const filterSummary = [
    ranges.find(r => r.id === activePreset)?.label ?? `${dayLabel(from)} – ${dayLabel(to)}`,
    caja && CAJA_LABEL[caja], shift && SHIFT_LABEL[shift], method && PAYMENT_LABEL[method],
    cashier && (names[cashier] ?? 'Cajero'), category,
  ].filter(Boolean).join(' · ')

  function datosCompartir(): DatosReporte {
    const dias: string[] = []
    for (let d = from; d <= to && dias.length <= MAX_DIAS_GRAFICO; d = shiftDays(d, 1)) dias.push(d)
    const porDia = new Map(byDay)
    const cajasDia = caja ? [caja] : CAJAS
    return {
      negocio: negocio.name || 'La Constructora',
      periodo: activePreset ? `${ranges.find(x => x.id === activePreset)!.label} · ${etiquetaRango(from, to)}` : etiquetaRango(from, to),
      filtros: [caja && CAJA_LABEL[caja], shift && `Turno ${SHIFT_LABEL[shift].toLowerCase()}`, method && PAYMENT_LABEL[method],
                cashier && (names[cashier] ?? 'Cajero')].filter(Boolean).join(' · ') || null,
      total, ventas: r.ventas, ticketPromedio: r.ticketPromedio, anuladas: r.anuladas, totalAnuladas: r.totalAnuladas,
      comparacion: comparacion && { variacion: comparacion.variacion, contra: comparacion.contra },
      porCaja: caja ? null : CAJAS.map(c => ({ caja: CAJA_LABEL[c], emoji: CAJA_EMOJI[c], color: COLOR[c], total: r.porCaja[c] })),
      porMedio: byMethod.map(([m, v]) => [PAYMENT_LABEL[m], v]),
      porDia: dias.map(d => ({ dia: etiquetaDia(d), partes: cajasDia.map(c => ({ valor: porDia.get(d)?.[c] ?? 0, color: COLOR[c] })) })),
      leyendaDia: cajasDia.map(c => ({ texto: CAJA_LABEL[c], color: COLOR[c] })),
      productos: products.map(p => ({ nombre: p.name, cantidad: p.qty, total: p.total })),
      tituloProductos: category ? `Más vendidos · ${category}` : 'Más vendidos',
      margen: conMargen && r.margen != null ? { monto: r.margen, cobertura: r.coberturaCosto } : null,
      generado: ahoraTexto(new Date()),
    }
  }

  const compartir = sharing ? datosCompartir() : null
  const titular = titularReporte(r, { from, to, today, atajo: activePreset, variacion: comparacion?.variacion ?? null, cortado: comparacion?.cortado })
  const maxDia = Math.max(0, ...byDay.map(([, d]) => d.ferreteria + d.copias))
  const tonoComparacion = !comparacion || Math.round(comparacion.variacion * 100) === 0 ? 'text-tinta-suave'
    : comparacion.variacion > 0 ? 'text-listo-700' : 'text-rojo-600'

  const isDefault = from === ranges[3].from && to === today && !caja && !shift && !method && !cashier && !category
  const resetFilters = () => { setFrom(ranges[3].from); setTo(today); setCaja(''); setShift(''); setMethod(''); setCashier(''); setCategory('') }

  return (
    <div className="mx-auto max-w-5xl space-y-3 p-3 md:p-4">
      <PageHeader title="Reportes">
        <button onClick={() => setSharing(true)} disabled={!valid.length || badRange}
                className="flex min-h-11 items-center gap-1.5 rounded border border-whatsapp-borde bg-whatsapp-fondo px-3 text-sm font-medium text-whatsapp-texto disabled:opacity-40">
          <Share2 className="size-4" />Compartir
        </button>
        <button onClick={exportCsv} disabled={!filtered.length} className="min-h-11 rounded border bg-tarjeta px-3 text-sm disabled:opacity-40">
          Exportar CSV
        </button>
      </PageHeader>

      <FilterBar summary={filterSummary} onReset={isDefault ? undefined : resetFilters}>
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-xs text-tinta-suave">Desde
            <input type="date" value={from} max={today} onChange={e => e.target.value && setFrom(e.target.value)}
                   className="mt-1 block min-h-11 rounded border bg-tarjeta px-2 text-base text-tinta" />
          </label>
          <label className="text-xs text-tinta-suave">Hasta
            <input type="date" value={to} max={today} onChange={e => e.target.value && setTo(e.target.value)}
                   className="mt-1 block min-h-11 rounded border bg-tarjeta px-2 text-base text-tinta" />
          </label>
          {ranges.map(r => (
            <button key={r.id} onClick={() => { setFrom(r.from); setTo(r.to) }} className={chip(activePreset === r.id)}>{r.label}</button>
          ))}
        </div>

        <div className="flex flex-wrap gap-2">
          {(['', ...CAJAS] as const).map(c => (
            <button key={c} onClick={() => { setCaja(c); setCategory('') }} className={chip(caja === c, c ? CAJA_THEME[c].tone : 'marca')}>{c ? <><CajaIcon caja={c} /> {CAJA_LABEL[c]}</> : 'Ambas cajas'}</button>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          {(['', 'manana', 'tarde'] as const).map(s => (
            <button key={s} onClick={() => setShift(s)} className={chip(shift === s)}>{s ? SHIFT_LABEL[s] : 'Ambos turnos'}</button>
          ))}
          <select value={method} onChange={e => setMethod(e.target.value as PaymentMethod | '')} aria-label="Medio de pago"
                  className={chipSelect}>
            <option value="">Todo medio de pago</option>
            {Object.entries(PAYMENT_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          {cashiers.length > 1 && (
            <select value={cashier} onChange={e => setCashier(e.target.value)} aria-label="Cajero"
                    className={chipSelect}>
              <option value="">Todos los cajeros</option>
              {cashiers.map(id => <option key={id} value={id}>{names[id] ?? 'Cajero'}</option>)}
            </select>
          )}
        </div>
      </FilterBar>

      {badRange && <p className="text-rojo-600">La fecha “desde” es posterior a “hasta”.</p>}
      {isLoading && !badRange && <p className="text-tinta-suave">Cargando…</p>}
      {error && <p className="text-rojo-600">No se pudieron cargar las ventas: {(error as Error).message}</p>}

      {!isLoading && !badRange && !error && (
        <p className={`rounded-lg bg-tarjeta p-3 text-base leading-snug shadow ${isFetching ? 'opacity-60' : ''}`}>{titular}</p>
      )}

      <section className={`grid grid-cols-2 gap-2 sm:grid-cols-4 ${isFetching && !isLoading ? 'opacity-60' : ''}`}>
        <Kpi label="Total del período" value={money(total)} big subClassName={`font-medium ${tonoComparacion}`}
             sub={comparacion ? `${flechaVariacion(comparacion.variacion)} vs ${comparacion.contra}` : undefined} />
        <Kpi label="Ventas" value={String(r.ventas)} sub={r.anuladas ? `${r.anuladas} anulada${r.anuladas === 1 ? '' : 's'} (${money(r.totalAnuladas)})` : undefined} />
        <Kpi label="Ticket promedio" value={money(r.ticketPromedio)} />
        <Kpi label="Margen estimado" value={r.margen != null ? money(r.margen) : '—'}
             sub={r.margen != null ? `sobre ${Math.round(r.coberturaCosto * 100)}% de las ventas (con costo)` : 'sin costos registrados'} />
      </section>

      <section className="grid gap-2 md:grid-cols-3">
        <Breakdown title="Por medio de pago" rows={byMethod.map(([k, v]) => [PAYMENT_LABEL[k], v])} />
        <Breakdown title="Por categoría" rows={categories} />
        <CajaByShift matrix={matrix} />
      </section>

      <section className="overflow-x-auto rounded-lg bg-tarjeta p-3 shadow">
        <div className="mb-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-tinta-suave">
          <span className="mr-auto">Por día</span>
          {!caja && CAJAS.map(c => (
            <span key={c} className="flex items-center gap-1"><span className={`size-2.5 rounded-sm ${CAJA_THEME[c].solid}`} aria-hidden />{CAJA_LABEL[c]}</span>
          ))}
        </div>
        <table className="w-full text-sm">
          <thead>
            <tr className="text-xs text-tinta-suave">
              <th className="py-1 text-left font-normal">Día</th>
              <th className="px-2 py-1 text-right font-normal">Ventas</th>
              {CAJAS.map(c => <th key={c} className="px-2 py-1 text-right font-normal max-sm:hidden">{CAJA_LABEL[c]}</th>)}
              <th className="px-2 py-1 text-right font-normal">Total</th>
              <th className="w-1/4 py-1 font-normal"><span className="sr-only">Barra</span></th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {byDay.map(([d, r]) => (
              <tr key={d}>
                <td className="py-1.5 capitalize">{dayLabel(d)}</td>
                <td className="px-2 text-right tabular-nums">{r.count}</td>
                {CAJAS.map(c => <td key={c} className={`px-2 text-right tabular-nums max-sm:hidden ${r[c] ? '' : 'text-tinta-tenue'}`}>{money(r[c])}</td>)}
                <td className="px-2 text-right font-semibold tabular-nums">{money(round2(r.ferreteria + r.copias))}</td>
                <td className="py-1.5" aria-hidden>
                  {/* Barra apilada por caja, a escala del mejor día; 2 px de aire entre las dos partes. */}
                  <div className="flex h-2.5 gap-0.5">
                    {CAJAS.map(c => r[c] > 0 && maxDia > 0 && (
                      <div key={c} className={`h-full first:rounded-l-sm last:rounded-r-sm ${CAJA_THEME[c].solid}`} style={{ width: `${(r[c] / maxDia) * 100}%` }} />
                    ))}
                  </div>
                </td>
              </tr>
            ))}
            {!byDay.length && <tr><td colSpan={6} className="py-4 text-center text-tinta-suave">Sin ventas en el período.</td></tr>}
          </tbody>
        </table>
      </section>

      <section className="overflow-x-auto rounded-lg bg-tarjeta p-3 shadow">
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <span className="mr-auto text-xs text-tinta-suave">Productos más vendidos</span>
          <select value={category} onChange={e => setCategory(e.target.value)} aria-label="Categoría"
                  className={chipSelect}>
            <option value="">Todas las categorías</option>
            {categories.map(([name]) => <option key={name} value={name}>{name}</option>)}
          </select>
        </div>
        <table className="w-full text-sm">
          <thead>
            <tr className="text-xs text-tinta-suave">
              <th className="py-1 text-left font-normal">Producto</th>
              <th className="px-2 py-1 text-right font-normal">Cantidad</th>
              <th className="px-2 py-1 text-right font-normal">Total</th>
              <th className="px-2 py-1 text-right font-normal max-sm:hidden">Margen</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {(showAll ? products : products.slice(0, 20)).map(p => (
              <tr key={p.key}>
                <td className="py-1.5">{p.name}<span className="ml-1 text-xs text-tinta-tenue">{p.category}</span></td>
                <td className="px-2 text-right tabular-nums">{round2(p.qty)}</td>
                <td className="px-2 text-right tabular-nums">{money(p.total)}</td>
                <td className="px-2 text-right tabular-nums max-sm:hidden">
                  {p.cost == null ? <span className="text-tinta-tenue">—</span> : `${money(p.total - p.cost)} (${p.total ? Math.round((1 - p.cost / p.total) * 100) : 0}%)`}
                </td>
              </tr>
            ))}
            {!products.length && <tr><td colSpan={4} className="py-4 text-center text-tinta-suave">Sin productos vendidos.</td></tr>}
          </tbody>
        </table>
        {products.length > 20 && (
          <button onClick={() => setShowAll(v => !v)} className="mt-2 min-h-11 w-full rounded border text-sm">
            {showAll ? 'Ver solo los 20 primeros' : `Ver los ${products.length}`}
          </button>
        )}
      </section>

      {compartir && (
        <CompartirSheet titulo="Compartir reporte" archivo={`ventas_${from}_a_${to}`} onClose={() => setSharing(false)}
                        tarjeta={tarjetaReporte(compartir)} texto={textoReporte(compartir)}>
          {r.margen != null && (
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <input type="checkbox" checked={conMargen} onChange={e => setConMargen(e.target.checked)} className="size-5" />
              Incluir el margen estimado (es información interna)
            </label>
          )}
        </CompartirSheet>
      )}
    </div>
  )
}

function Kpi({ label, value, sub, subClassName = 'text-tinta-suave', big = false }: { label: string; value: string; sub?: string; subClassName?: string; big?: boolean }) {
  return (
    <div className={`rounded-lg bg-tarjeta p-3 shadow ${big ? 'max-sm:col-span-2' : ''}`}>
      <div className="text-xs text-tinta-suave">{label}</div>
      <div className={`${big ? 'text-2xl' : 'text-xl'} font-semibold tabular-nums`}>{value}</div>
      {sub && <div className={`text-xs ${subClassName}`}>{sub}</div>}
    </div>
  )
}

