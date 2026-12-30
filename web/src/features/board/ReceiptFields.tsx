import { cn } from '@/lib/utils'
import { segmentIdle } from '@/lib/chip'
import {
  DOC_KIND_LABEL, RECEIPT_KIND_LABEL, setDocKind, setType, type DocKind, type ReceiptForm, type ReceiptKind,
} from './comprobante'

const input = 'min-h-11 w-full min-w-0 rounded-lg border bg-tarjeta px-3 py-2 text-base disabled:bg-relleno-suave disabled:text-tinta-3 sm:text-sm'
const segment = (on: boolean) => cn('min-h-11 rounded-md text-sm font-medium disabled:opacity-40', on ? 'bg-elegida text-marca-800 shadow' : segmentIdle)

/**
 * Datos del comprobante que pide el cliente: boleta o factura; sin datos, DNI o RUC (la factura, siempre RUC);
 * nombre o razón social; y el WhatsApp al que se le manda. Lo usan la tarjeta del tablero y el ticket de Ventas.
 */
export default function ReceiptFields({ value: f, onChange, autoFocus }: {
  value: ReceiptForm
  onChange: (f: ReceiptForm) => void
  autoFocus?: boolean
}) {
  const set = <K extends keyof ReceiptForm>(k: K, v: ReceiptForm[K]) => onChange({ ...f, [k]: v })
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-1 rounded-lg bg-relleno-fuerte p-1" role="radiogroup" aria-label="Comprobante">
        {(['boleta', 'factura'] as ReceiptKind[]).map(t => (
          <button key={t} type="button" role="radio" aria-checked={f.type === t} onClick={() => onChange(setType(f, t))} className={segment(f.type === t)}>
            {RECEIPT_KIND_LABEL[t]}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-3 gap-1 rounded-lg bg-relleno-fuerte p-1" role="radiogroup" aria-label="Datos del cliente">
        {(['ninguno', 'dni', 'ruc'] as DocKind[]).map(k => (
          <button key={k} type="button" role="radio" aria-checked={f.docKind === k} disabled={f.type === 'factura' && k !== 'ruc'}
                  onClick={() => onChange(setDocKind(f, k))} className={segment(f.docKind === k)}>
            {DOC_KIND_LABEL[k]}
          </button>
        ))}
      </div>
      {f.docKind !== 'ninguno' && (
        <div className="grid grid-cols-2 gap-3">
          <label className="block text-sm">
            <span className="mb-1 block text-xs text-tinta-suave">{f.docKind === 'ruc' ? 'RUC (11 dígitos)' : 'DNI (8 dígitos)'}</span>
            <input className={cn(input, 'font-mono')} inputMode="numeric" value={f.doc} maxLength={f.docKind === 'ruc' ? 11 : 8}
                   onChange={e => set('doc', e.target.value.replace(/\D/g, ''))} autoFocus={autoFocus} />
          </label>
          <label className="block text-sm">
            <span className="mb-1 block text-xs text-tinta-suave">{f.docKind === 'ruc' ? 'Razón social (opcional)' : 'Nombre (opcional)'}</span>
            <input className={input} value={f.name} onChange={e => set('name', e.target.value)} maxLength={150} />
          </label>
        </div>
      )}
      {f.docKind === 'ruc' && !f.name.trim() && <p className="-mt-1 text-xs text-tinta-suave">En SOL la razón social sale sola al escribir el RUC.</p>}
      <label className="block text-sm">
        <span className="mb-1 block text-xs text-tinta-suave">WhatsApp del cliente para enviarle el comprobante (opcional)</span>
        <span className="flex items-center gap-2">
          <span className="shrink-0 text-sm text-tinta-suave">💬 +51</span>
          <input className={cn(input, 'font-mono')} type="tel" inputMode="tel" value={f.phone} placeholder="987 654 321" maxLength={15}
                 onChange={e => set('phone', e.target.value)} />
        </span>
      </label>
    </div>
  )
}
