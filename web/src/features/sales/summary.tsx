import { Fragment } from 'react'
import CajaIcon from '@/components/CajaIcon'
import { CAJAS, CAJA_LABEL } from '@/lib/caja'
import { money } from '@/lib/format'
import type { Caja, PaymentMethod, Shift } from '@/types/domain'
import { type DaySale, PAYMENT_LABEL, SHIFT_LABEL } from './api'

// Bloques de resumen compartidos por "Hoy" y "Reportes".

export const SHIFTS: Shift[] = ['manana', 'tarde']

export type CajaShiftMatrix = Record<Caja, Record<Shift, number>>

/** Caja × turno con el total de cada venta (pasar solo ventas completadas). */
export function cajaShiftMatrix(sales: DaySale[]): CajaShiftMatrix {
  const m = Object.fromEntries(CAJAS.map(c => [c, { manana: 0, tarde: 0 }])) as CajaShiftMatrix
  for (const v of sales) m[v.caja][v.shift] += v.total
  return m
}

/** Suma por categoría de las líneas, de mayor a menor. */
export function byCategory(sales: DaySale[]): [string, number][] {
  const m = new Map<string, number>()
  for (const v of sales) for (const i of v.items) m.set(i.category, (m.get(i.category) ?? 0) + i.subtotal)
  return [...m.entries()].sort((a, b) => b[1] - a[1])
}

/** Tabla caja × turno con totales por fila y columna (siempre muestra las dos cajas y los dos turnos). */
export function CajaByShift({ matrix }: { matrix: CajaShiftMatrix }) {
  const rowTotal = (c: Caja) => matrix[c].manana + matrix[c].tarde
  const colTotal = (t: Shift) => CAJAS.reduce((s, c) => s + matrix[c][t], 0)
  const cell = (n: number, strong = false) =>
    <td className={`px-2 py-1.5 text-right tabular-nums ${strong ? 'font-semibold' : ''} ${n ? '' : 'text-tinta-tenue'}`}>{money(n)}</td>
  return (
    <section className="overflow-x-auto rounded-lg bg-tarjeta p-3 shadow">
      <div className="mb-1 text-xs text-tinta-suave">Por caja y turno</div>
      <table className="w-full text-sm">
        <thead>
          <tr className="text-xs text-tinta-suave">
            <th className="py-1 text-left font-normal">Caja</th>
            {SHIFTS.map(t => <th key={t} className="px-2 py-1 text-right font-normal">{SHIFT_LABEL[t]}</th>)}
            <th className="px-2 py-1 text-right font-normal">Total</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {CAJAS.map(c => (
            <tr key={c}>
              <td className="py-1.5"><CajaIcon caja={c} /> {CAJA_LABEL[c]}</td>
              {SHIFTS.map(t => <Fragment key={t}>{cell(matrix[c][t])}</Fragment>)}
              {cell(rowTotal(c), true)}
            </tr>
          ))}
          <tr className="border-t-2">
            <td className="py-1.5 font-semibold">Total</td>
            {SHIFTS.map(t => <Fragment key={t}>{cell(colTotal(t), true)}</Fragment>)}
            {cell(CAJAS.reduce((s, c) => s + rowTotal(c), 0), true)}
          </tr>
        </tbody>
      </table>
    </section>
  )
}

/** Tarjeta de una caja: total, número de ventas y desglose por medio de pago (para cuadrar esa caja). */
export function CajaCard({ caja, sales }: { caja: Caja; sales: DaySale[] }) {
  const mine = sales.filter(v => v.caja === caja)
  const total = mine.reduce((s, v) => s + v.total, 0)
  const byMethod = new Map<PaymentMethod, number>()
  for (const v of mine) byMethod.set(v.payment_method, (byMethod.get(v.payment_method) ?? 0) + v.total)
  return (
    <div className="rounded-lg bg-tarjeta p-3 shadow">
      <div className="text-xs text-tinta-suave"><CajaIcon caja={caja} /> {CAJA_LABEL[caja]}</div>
      <div className="text-2xl font-semibold tabular-nums">{money(total)}</div>
      <div className="mb-1 text-xs text-tinta-suave">{mine.length} venta{mine.length === 1 ? '' : 's'}</div>
      {[...byMethod.entries()].sort((a, b) => b[1] - a[1]).map(([m, v]) => (
        <div key={m} className="flex justify-between text-sm"><span>{PAYMENT_LABEL[m]}</span><span className="tabular-nums">{money(v)}</span></div>
      ))}
    </div>
  )
}

/**
 * Desglose con barras: cada fila con su % del total y una barra fina debajo, para ver de un vistazo qué pesa más.
 * Una sola serie, un solo color (el % va en la etiqueta y el monto a la derecha).
 */
export function Breakdown({ title, rows }: { title: string; rows: [string, number][] }) {
  const total = rows.reduce((s, [, v]) => s + v, 0)
  return (
    <div className="rounded-lg bg-tarjeta p-3 text-sm shadow">
      <div className="mb-1 text-xs text-tinta-suave">{title}</div>
      {rows.length ? (
        <ul className="space-y-1.5">
          {rows.map(([label, v]) => {
            const f = total > 0 ? Math.max(0, Math.min(1, v / total)) : 0
            return (
              <li key={label}>
                <div className="flex justify-between gap-2">
                  <span className="min-w-0 truncate">{label}{total > 0 && <span className="ml-1 text-xs text-tinta-suave">{Math.round(f * 100)}%</span>}</span>
                  <span className="tabular-nums">{money(v)}</span>
                </div>
                <div className="mt-0.5 h-1.5 rounded-full bg-relleno" aria-hidden>
                  <div className="h-full rounded-full bg-barra" style={{ width: `${f * 100}%` }} />
                </div>
              </li>
            )
          })}
        </ul>
      ) : <div className="text-tinta-tenue">—</div>}
    </div>
  )
}
