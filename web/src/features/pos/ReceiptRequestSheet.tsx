import { useState, type FormEvent } from 'react'
import Sheet from '@/components/Sheet'
import ReceiptFields from '@/features/board/ReceiptFields'
import { checkReceipt, type ReceiptForm, type ReceiptRequest } from '@/features/board/comprobante'
import Aviso from '@/components/Aviso'

/**
 * Boleta o factura para emitir después: el cliente cobra y se va; lo que pidió (boleta o factura, sin datos, DNI o
 * RUC, y su WhatsApp) viaja con la venta y, al sincronizarse, queda como tarjeta «Emitir comprobante» en el tablero.
 */
export default function ReceiptRequestSheet({ initial, total, editing, onSave, onRemove, onClose }: {
  initial: ReceiptForm
  total: number
  /** Ya había un pedido en el ticket: se ofrece quitarlo. */
  editing: boolean
  onSave: (r: ReceiptRequest) => void
  onRemove: () => void
  onClose: () => void
}) {
  const [f, setF] = useState(initial)
  const [error, setError] = useState('')
  const check = checkReceipt(f, total)

  function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (!check.ok) return setError(check.error)
    onSave(check.value)
  }

  return (
    <Sheet onClose={onClose} label="Boleta o factura" className="sm:max-w-md">
      <form onSubmit={onSubmit} className="space-y-3 pb-2">
        <div className="flex items-center pt-2">
          <h2 className="flex-1 text-lg font-semibold">Boleta o factura para emitir después</h2>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="-mr-2 grid size-11 place-items-center text-xl">✕</button>
        </div>
        <p className="text-sm text-tinta-suave">
          Al cobrar queda en el Tablero como «Emitir comprobante», enlazada a la venta. Se cierra sola al registrar la
          boleta o factura de SOL en la venta (con WhatsApp, al enviársela al cliente).
        </p>
        <ReceiptFields value={f} onChange={v => { setF(v); setError('') }} />
        {check.ok && check.warning && <Aviso>{check.warning}</Aviso>}
        {error && <p className="text-sm text-rojo-600">{error}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          {editing && <button type="button" onClick={onRemove} className="mr-auto min-h-11 rounded-lg border border-rojo-300 px-3 text-sm text-rojo-700">Quitar</button>}
          <button type="button" onClick={onClose} className="min-h-11 rounded-lg border px-4 text-sm">Cancelar</button>
          <button className="min-h-11 rounded-lg bg-marca-solido px-4 text-sm font-medium text-white">Listo</button>
        </div>
      </form>
    </Sheet>
  )
}
