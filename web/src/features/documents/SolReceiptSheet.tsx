import { useEffect, useRef, useState, type DragEvent, type FormEvent } from 'react'
import { Copy, FileUp } from 'lucide-react'
import { toast } from 'sonner'
import { useQueryClient } from '@tanstack/react-query'
import type { Card } from '@/features/board/board'
import { boardKeys, markReceiptSent } from '@/features/board/api'
import { BOLETA_DOC_DESDE, describeReceipt, fmtPhone, receiptMessage } from '@/features/board/comprobante'
import { whatsappUrl } from '@/features/providers/api'
import { useTicketera } from '@/features/ticketera/TicketeraProvider'
import Sheet from '@/components/Sheet'
import { useAuth } from '@/features/auth/AuthProvider'
import type { DaySale } from '@/features/sales/api'
import { IGV_RATE, igvBreakdown, money } from '@/lib/format'
import {
  RECEIPT_LABEL, friendlyDocError, plain, receiptNumber, rucValido, solText, useLastReceiptNumber, useRegisterSolReceipt,
  useVoidDocument, type ReceiptType,
} from './api'
import { chipColors } from '@/lib/chip'
import { useDescargas } from './DescargasProvider'
import { clienteDe, compararItems, etiquetaComparacion, mismoImporte } from './coincidencias'
import { etiquetaComprobante, type Tomado } from './descargas'

/** Fila de dato copiable para el formulario de SOL. */
function SolField({ label, value }: { label: string; value: string }) {
  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      toast.success('Copiado', { id: 'sol-copy' })
    } catch { toast.error('No se pudo copiar') }
  }
  return (
    <div className="flex items-start justify-between gap-2">
      <span className="shrink-0 text-stone-500">{label}</span>
      <div className="flex items-start gap-1">
        <span className="break-all font-mono text-right">{value}</span>
        <button type="button" onClick={copy} title={`Copiar ${label.toLowerCase()}`}
                className="mt-px shrink-0 rounded p-0.5 text-stone-400 hover:text-stone-700 active:text-stone-900">
          <Copy className="size-3.5" />
        </button>
      </div>
    </div>
  )
}

/** Comprobante recibido: cuánto se parece a la venta (si no cuadra, se revisa antes de registrar). */
function Recibido({ t, sale }: { t: Tomado; sale: DaySale }) {
  const c = t.comprobante
  const cmp = compararItems(sale.items, c.lineas)
  const totalOk = mismoImporte(c.total, sale.total)
  return (
    <div className="space-y-1 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-sm">
      <p className="font-medium text-sky-900">🏛️ {etiquetaComprobante(c)} recibida de Descargas</p>
      <p className="text-xs text-stone-600">{money(c.total)} · {c.lineas.length} ítem(s) · {etiquetaComparacion(cmp)}</p>
      {!totalOk && <p className="text-amber-700">El total del comprobante ({money(c.total)}) no es el de la venta ({money(sale.total)}): revise antes de registrar.</p>}
      {totalOk && !cmp.coinciden && <p className="text-amber-700">Los ítems no se parecen a los de la venta: revise antes de registrar.</p>}
    </div>
  )
}

const DEFAULT_SERIES: Record<ReceiptType, string> = { boleta: 'EB01', factura: 'E001' }

// Serie usada la última vez en este equipo (SOL asigna una por tipo; casi nunca cambia).
const seriesKey = (t: ReceiptType) => `sol.series.${t}`
function savedSeries(t: ReceiptType) {
  try { return localStorage.getItem(seriesKey(t)) || DEFAULT_SERIES[t] } catch { return DEFAULT_SERIES[t] }
}

/**
 * Boleta o factura emitida a mano en el portal SOL: muestra los datos de la venta para copiarlos en SOL
 * y anota en la venta la serie y el número. La app no la emite ni la imprime (el comprobante válido es el de SOL).
 */
/** Pedido de comprobante anotado en caja (tarjeta «Emitir comprobante» de la venta). */
export type ReceiptCard = Pick<Card, 'id' | 'receipt_type' | 'customer_doc' | 'person' | 'phone' | 'status'>

export default function SolReceiptSheet({ sale, request, onClose, onRegistered }: {
  sale: DaySale
  request?: ReceiptCard | null
  onClose: () => void
  /** Además de cerrar la hoja, al quedar registrada (p. ej. para cerrar la tarjeta que la abrió). */
  onRegistered?: () => void
}) {
  const { profile } = useAuth()
  const qc = useQueryClient()
  const ticketera = useTicketera()
  const register = useRegisterSolReceipt()
  const voidDoc = useVoidDocument()
  const receipt = sale.receipt
  const [type, setType] = useState<ReceiptType>(() => request?.receipt_type ?? ((sale.customer_doc ?? request?.customer_doc)?.length === 11 ? 'factura' : 'boleta'))
  const [series, setSeries] = useState(() => savedSeries(type))
  const [number, setNumber] = useState('')
  const [name, setName] = useState(sale.customer_name ?? request?.person ?? '')
  const [docNum, setDocNum] = useState(sale.customer_doc ?? request?.customer_doc ?? '')
  const [error, setError] = useState('')
  const { data: last } = useLastReceiptNumber(type, series)
  const descargas = useDescargas()
  const [recibido, setRecibido] = useState<Tomado | null>(null)
  const [arrastrando, setArrastrando] = useState(false)
  const [subiendo, setSubiendo] = useState(false)
  const archivoRef = useRef<HTMLInputElement>(null)
  // El comprobante tomado y no registrado vuelve a «sin venta» al cerrar la hoja.
  const pendiente = useRef<string | null>(null)
  const soltarRef = useRef(descargas.soltar)
  soltarRef.current = descargas.soltar
  useEffect(() => () => { if (pendiente.current) soltarRef.current(pendiente.current) }, [])
  const input = 'mt-1 min-h-11 w-full rounded-lg border px-3 text-base'
  const chip = (on: boolean) => `min-h-11 flex-1 rounded-lg border px-4 text-sm ${chipColors(on)}`

  const doc = docNum.replace(/\s/g, '')
  const { base: opGravada, igv: igvMonto } = igvBreakdown(sale.total)
  const warning = type === 'factura'
    ? (doc && !rucValido(doc) ? 'El RUC no es válido: revisa los 11 dígitos.' : '')
    : (sale.total >= BOLETA_DOC_DESDE && !doc ? `Desde ${money(BOLETA_DOC_DESDE)} la boleta debe llevar el DNI del cliente.` : '')

  /** Registrada: si el cliente dejó su WhatsApp, el aviso ofrece enviársela (y la tarjeta queda hecha). */
  function afterRegister(r: { type: ReceiptType; label: string }) {
    void qc.invalidateQueries({ queryKey: boardKeys.all })
    const wa = request && request.status !== 'hecho' && whatsappUrl(request.phone, receiptMessage({
      name: name.trim() || request.person, business: ticketera.negocio?.name || null, receipt: r, total: sale.total,
    }))
    if (wa && request) toast(`¿Enviarla al WhatsApp ${fmtPhone(request.phone!)}?`, {
      id: `sol-wa-${request.id}`, duration: 30_000,
      description: 'Adjunte el PDF del comprobante en el chat.',
      action: { label: '💬 Enviar', onClick: () => {
        window.open(wa, '_blank', 'noreferrer')
        markReceiptSent(request.id).then(() => qc.invalidateQueries({ queryKey: boardKeys.all }), () => {})
      } },
    })
    onRegistered?.()
  }

  /** Llegó el comprobante (de Descargas, de la lista o arrastrado): se llenan los datos y, si cuadra, se registra solo. */
  function alRecibir(t: Tomado) {
    const c = t.comprobante
    if (pendiente.current && pendiente.current !== t.token) descargas.soltar(pendiente.current)
    pendiente.current = t.token
    setRecibido(t)
    setError('')
    setType(c.tipo)
    setSeries(c.serie)
    setNumber(String(c.numero))
    const cli = clienteDe(c)
    if (cli.doc) { setDocNum(cli.doc); setName(cli.nombre) }
    if (mismoImporte(c.total, sale.total) && compararItems(sale.items, c.lineas).coinciden > 0) void registrarTomado(t)
  }

  async function registrarTomado(t: Tomado) {
    setError('')
    try {
      await descargas.registrar(t, sale)
      pendiente.current = null
      onClose()
      afterRegister({ type: t.comprobante.tipo, label: `${t.comprobante.serie}-${t.comprobante.numero}` })
    } catch (err) {
      pendiente.current = null   // registrar ya lo dejó «sin venta»
      setError(friendlyDocError(err))
    }
  }

  // La hoja abierta espera la descarga: el agente le entrega el próximo comprobante que llegue.
  useEffect(() => {
    if (receipt || !descargas.disponible) return
    return descargas.esperar({ alRecibir })
  })

  async function usar(token: string) {
    try { alRecibir(await descargas.tomar(token)) } catch (err) { setError((err as Error).message) }
  }

  async function subirArchivo(f: File | undefined) {
    if (!f) return
    setSubiendo(true)
    try { alRecibir(await descargas.subir(f)) } catch (err) { setError((err as Error).message) } finally { setSubiendo(false) }
  }
  function onDrop(e: DragEvent) {
    e.preventDefault()
    setArrastrando(false)
    if (descargas.disponible) void subirArchivo(e.dataTransfer.files[0])
  }

  function pickType(t: ReceiptType) { setType(t); setSeries(savedSeries(t)); setError('') }

  async function copy() {
    try {
      await navigator.clipboard.writeText(solText(sale, { name: name.trim(), doc }))
      toast.success('Datos copiados: pégalos al llenar el comprobante en SOL')
    } catch { toast.error('No se pudo copiar') }
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    setError('')
    if (type === 'factura' && !rucValido(doc)) return setError('La factura necesita un RUC válido (11 dígitos).')
    if (type === 'factura' && !name.trim()) return setError('La factura necesita la razón social del cliente.')
    const c = recibido?.comprobante
    if (recibido && c && c.tipo === type && c.serie === series && String(c.numero) === number) return registrarTomado(recibido)
    try {
      const d = await register.mutateAsync({ sale_id: sale.id, type, series, number, customer_name: name, customer_doc: doc })
      try { localStorage.setItem(seriesKey(type), d.series) } catch { /* sin almacenamiento: se usa la serie por defecto */ }
      toast.success(`${RECEIPT_LABEL[type]} ${receiptNumber(d)} registrada en la venta #${sale.number}`)
      onClose()
      afterRegister({ type, label: receiptNumber(d) })
    } catch (err) { setError(friendlyDocError(err)) }
  }

  async function onRemove() {
    if (!receipt) return
    if (!confirm(`¿Quitar el registro de la ${RECEIPT_LABEL[receipt.type].toLowerCase()} ${receiptNumber(receipt)}?\n\n` +
                 'Solo se quita de la app: en SUNAT sigue vigente. Para anularla, hazlo en SOL.')) return
    try { await voidDoc.mutateAsync(receipt.id); toast.success('Registro quitado'); onClose() } catch (err) { setError(friendlyDocError(err)) }
  }

  if (receipt) return (
    <Sheet onClose={onClose} label="Comprobante SOL" className="space-y-3 sm:max-w-md">
      <h2 className="text-lg font-semibold">{RECEIPT_LABEL[receipt.type]} {receiptNumber(receipt)}</h2>
      <p className="text-sm text-stone-500">
        Venta #{sale.number} · {money(sale.total)}. Emitida en el portal SOL de SUNAT: para imprimirla, reenviarla o anularla, entra a SOL.
      </p>
      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="flex justify-end gap-2 pt-1">
        {profile?.role === 'admin' && (
          <button onClick={onRemove} disabled={voidDoc.isPending} className="mr-auto min-h-11 rounded-lg border border-red-300 px-3 text-sm text-red-700 disabled:opacity-50">
            Quitar registro
          </button>
        )}
        <button onClick={onClose} className="min-h-11 rounded-lg border px-4 text-sm">Cerrar</button>
      </div>
    </Sheet>
  )

  return (
    <Sheet onClose={onClose} label="Boleta o factura de SOL" className="space-y-3 sm:max-w-md" dismissible={false}>
      <div onDragOver={e => { if (descargas.disponible) { e.preventDefault(); setArrastrando(true) } }} onDragLeave={() => setArrastrando(false)} onDrop={onDrop}
           className={`space-y-3 rounded-lg ${arrastrando ? 'outline-2 outline-dashed outline-amber-600' : ''}`}>
      <h2 className="text-lg font-semibold">Boleta o factura de SOL</h2>
      <p className="text-sm text-stone-500">Venta #{sale.number} · {money(sale.total)}.</p>
      {request && (
        <p className="rounded-lg border border-cyan-200 bg-cyan-50 px-3 py-2 text-sm text-cyan-900">
          🧾 Pedido en caja: {describeReceipt({ receipt_type: request.receipt_type, customer_doc: request.customer_doc, customer_name: request.person })}
          {request.phone && <span className="block text-xs">💬 Enviar al WhatsApp {fmtPhone(request.phone)}</span>}
        </p>
      )}
      {descargas.disponible ? (
        <ol className="space-y-0.5 text-sm text-stone-600">
          <li>1) Emita el comprobante en SOL con estos datos.</li>
          <li>2) {descargas.activo ? 'Descárguelo: aparece aquí solo.' : 'Descárguelo y arrástrelo aquí (o elíjalo abajo).'}</li>
          <li>3) Se registra en la venta y se imprime al momento.</li>
        </ol>
      ) : (
        <p className="text-sm text-stone-500">Emite el comprobante en el portal SOL de SUNAT y anota aquí su serie y número.</p>
      )}
      {recibido ? <Recibido t={recibido} sale={sale} /> : descargas.activo && (
        <p className="rounded-lg border border-dashed px-3 py-2 text-sm text-stone-500">⏳ Esperando la descarga…</p>
      )}
      {!recibido && descargas.sinVenta.length > 0 && (
        <div className="space-y-1 text-sm">
          <p className="text-xs text-stone-500">Bajados de SOL y aún sin venta:</p>
          {[...descargas.sinVenta]
            .sort((a, b) => Number(mismoImporte(b.total, sale.total)) - Number(mismoImporte(a.total, sale.total)) || a.edadMs - b.edadMs)
            .slice(0, 5)
            .map(c => (
              <button key={c.token} type="button" onClick={() => void usar(c.token)}
                      className="flex min-h-11 w-full items-center justify-between gap-2 rounded-lg border bg-white px-3 text-left">
                <span>{etiquetaComprobante(c)} · {c.fecha.split('-').reverse().slice(0, 2).join('/')}</span>
                <span className={mismoImporte(c.total, sale.total) ? 'font-medium text-emerald-700' : 'text-stone-500'}>{money(c.total)} · Usar</span>
              </button>
            ))}
        </div>
      )}
      {descargas.disponible && !recibido && (
        <>
          <input ref={archivoRef} type="file" accept=".zip,.xml" className="hidden" onChange={e => { void subirArchivo(e.target.files?.[0]); e.target.value = '' }} />
          <button type="button" onClick={() => archivoRef.current?.click()} disabled={subiendo}
                  className="flex min-h-11 w-full items-center justify-center gap-1.5 rounded-lg border border-dashed bg-white px-3 text-sm text-stone-600 disabled:opacity-50">
            <FileUp className="size-4" />{subiendo ? 'Leyendo…' : 'Elegir el .zip o .xml de SOL (o arrastrarlo aquí)'}
          </button>
        </>
      )}
      <form onSubmit={onSubmit} className="space-y-2">
        <div className="flex gap-2" role="radiogroup" aria-label="Tipo de comprobante">
          {(['boleta', 'factura'] as const).map(t => (
            <button key={t} type="button" role="radio" aria-checked={type === t} onClick={() => pickType(t)} className={chip(type === t)}>
              {RECEIPT_LABEL[t]}
            </button>
          ))}
        </div>
        <label className="block text-xs text-stone-500">{type === 'factura' ? 'Razón social' : 'Cliente (opcional)'}
          <input className={input} value={name} onChange={e => setName(e.target.value)} />
        </label>
        <label className="block text-xs text-stone-500">{type === 'factura' ? 'RUC' : 'DNI'}
          <input className={input} inputMode="numeric" value={docNum} onChange={e => setDocNum(e.target.value)} />
        </label>
        {warning && <p className="text-sm text-amber-700">{warning}</p>}

        <details className="rounded-lg border bg-stone-50 px-3 py-2 text-sm">
          <summary className="cursor-pointer py-1 font-medium">Datos para SOL</summary>
          <div className="mt-2 space-y-2 text-xs">
            {sale.items.map((item, n) => (
              <div key={n} className="space-y-1.5 rounded border bg-white p-2">
                <p className="font-medium text-stone-500">Ítem {n + 1}</p>
                <SolField label="Cant." value={String(item.qty)} />
                <SolField label="Descripción" value={item.description} />
                <SolField label="Valor unit. sin IGV" value={plain(item.unit_price / (1 + IGV_RATE), 6)} />
              </div>
            ))}
            <div className="space-y-1.5 rounded border bg-white p-2">
              <p className="font-medium text-stone-500">Totales</p>
              <SolField label="Op. gravada" value={plain(opGravada)} />
              <SolField label="IGV (18%)" value={plain(igvMonto)} />
              <SolField label="Total" value={plain(sale.total)} />
            </div>
          </div>
        </details>
        <button type="button" onClick={copy} className="flex min-h-11 w-full items-center justify-center gap-1.5 rounded-lg border bg-white px-3 text-sm">
          <Copy className="size-4" />Copiar datos para SOL
        </button>

        <div className="flex gap-2">
          <label className="block w-28 text-xs text-stone-500">Serie
            <input className={`${input} font-mono uppercase`} value={series} maxLength={4} required
                   onChange={e => setSeries(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} />
          </label>
          <label className="block flex-1 text-xs text-stone-500">Número
            <input className={`${input} font-mono`} inputMode="numeric" value={number} required maxLength={8}
                   placeholder={last != null ? `siguiente: ${last + 1}` : ''}
                   onChange={e => setNumber(e.target.value.replace(/\D/g, ''))} />
          </label>
        </div>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className="min-h-11 rounded-lg border px-4 text-sm">Cancelar</button>
          <button disabled={register.isPending} className="min-h-11 rounded-lg bg-amber-700 px-5 text-sm text-white disabled:opacity-50">
            {register.isPending ? 'Guardando…' : 'Registrar'}
          </button>
        </div>
      </form>
      </div>
    </Sheet>
  )
}
