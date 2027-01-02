import { useEffect, useRef, useState, type DragEvent, type FormEvent, type ReactNode } from 'react'
import { Check, ChevronDown, CircleCheck, Copy, FileUp, Loader2, Plus, Printer, X, Zap } from 'lucide-react'
import { toast } from 'sonner'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { Card } from '@/features/board/board'
import { boardKeys, markReceiptSent } from '@/features/board/api'
import { BOLETA_DOC_DESDE, describeReceipt, fmtPhone, receiptMessage } from '@/features/board/comprobante'
import { whatsappUrl } from '@/features/providers/api'
import { useTicketera } from '@/features/ticketera/TicketeraProvider'
import Sheet from '@/components/Sheet'
import { useAuth } from '@/features/auth/AuthProvider'
import { dayRange, fetchSales, salesKeys, todayLocal, type DaySale } from '@/features/sales/api'
import { supabase } from '@/lib/supabase'
import { IGV_RATE, igvBreakdown, money } from '@/lib/format'
import {
  RECEIPT_LABEL, abrirPdfComprobante, friendlyDocError, plain, receiptNumber, rucValido, solText, useLastReceiptNumber, useRegisterSolReceipt,
  useVoidDocument, useEmitirComprobante, useEstadoFacturacion, useConsultarRuc, type ReceiptType, type ApiReceiptResult,
} from './api'
import { cn } from '@/lib/utils'
import { useDescargas } from './DescargasProvider'
import { clienteDe, compararItems, etiquetaComparacion, mismoImporte } from './coincidencias'
import { etiquetaComprobante, type Tomado } from './descargas'
import { MAX_VENTAS, etiquetaVentas, juntarVentas, ventasParaIncluir } from './variasVentas'
import { CAMPO_CORTO, CAMPO_LABEL, actual, agregarItems, completo, copiado, copiar, leer, marcar, quitarItems, vacio, type Campo, type Paso } from './solProgreso'
import Aviso from '@/components/Aviso'

async function alPortapapeles(value: string) {
  try { await navigator.clipboard.writeText(value); return true } catch { toast.error('No se pudo copiar'); return false }
}

/** Dato para SOL en un botón grande: tocarlo lo copia. `siguiente`: el que copia «Copiar siguiente». */
function CopyTile({ label, value, onClick, copiado = false, siguiente = false, grande = false, mono = true, className }: {
  label: string; value: string; onClick: () => void; copiado?: boolean; siguiente?: boolean; grande?: boolean; mono?: boolean; className?: string
}) {
  return (
    <button type="button" onClick={onClick} title={`Copiar ${label.toLowerCase()}`}
            className={cn('group flex min-h-12 w-full items-center gap-2 rounded-lg border px-3 py-1.5 text-left active:bg-marca-100',
              siguiente ? 'border-marca-500 bg-marca-50 ring-2 ring-marca-500/30'
                : copiado ? 'border-listo-300 bg-listo-50/60 hover:border-marca-600'
                : 'border-borde bg-tarjeta hover:border-marca-600 hover:bg-marca-50', className)}>
      <span className="min-w-0 flex-1">
        <span className="block text-xs text-tinta-suave">{label}</span>
        <span className={cn('block break-words text-tinta', mono && 'font-mono', grande ? 'text-xl font-semibold tabular-nums' : 'text-base')}>{value}</span>
      </span>
      {copiado
        ? <Check className="size-5 shrink-0 text-listo-700" aria-label="Copiado" />
        : <Copy className={cn('size-5 shrink-0', siguiente ? 'text-marca-700' : 'text-tinta-tenue group-hover:text-marca-700')} />}
    </button>
  )
}

type Etapa = 'cliente' | 'items' | 'registro'

/** Paso del acordeón: la cabecera lo abre o lo cierra; cerrado muestra su resumen. */
function Seccion({ n, titulo, resumen, listo, abierto, onToggle, children }: {
  n: number; titulo: string; resumen?: ReactNode; listo: boolean; abierto: boolean; onToggle: () => void; children: ReactNode
}) {
  return (
    <section className={cn('rounded-xl border border-borde', abierto ? 'bg-relleno-suave' : 'bg-tarjeta')}>
      <button type="button" onClick={onToggle} aria-expanded={abierto}
              className="flex min-h-12 w-full items-center gap-2 rounded-xl px-3 py-2 text-left hover:bg-relleno">
        <span className={cn('grid size-7 shrink-0 place-items-center rounded-full text-sm font-semibold',
          listo ? 'bg-listo-solido text-white' : abierto ? 'bg-marca-solido text-white' : 'bg-relleno-fuerte text-tinta-2')}>
          {listo ? <Check className="size-4" /> : n}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-medium">{titulo}</span>
          {!abierto && resumen && <span className="block truncate text-xs text-tinta-suave">{resumen}</span>}
        </span>
        <ChevronDown className={cn('size-5 shrink-0 text-tinta-tenue transition-transform', abierto && 'rotate-180')} />
      </button>
      {abierto && <div className="space-y-3 px-3 pt-1 pb-3">{children}</div>}
    </section>
  )
}

/** Comprobante recibido: cuánto se parece a la venta (si no cuadra, se revisa antes de registrar). */
function Recibido({ t, sale, varias }: { t: Tomado; sale: DaySale; varias: boolean }) {
  const c = t.comprobante
  const cmp = compararItems(sale.items, c.lineas)
  const totalOk = mismoImporte(c.total, sale.total)
  return (
    <div className="space-y-1 rounded-lg border border-marca-200 bg-marca-50 px-3 py-2 text-sm">
      <p className="font-medium text-marca-900">🏛️ {etiquetaComprobante(c)} recibida de Descargas</p>
      <p className="text-xs text-tinta-3">{money(c.total)} · {c.lineas.length} ítem(s) · {etiquetaComparacion(cmp)}</p>
      {!totalOk && <Aviso>El total del comprobante ({money(c.total)}) no es el de {varias ? 'las ventas' : 'la venta'} ({money(sale.total)}): revise antes de registrar{!varias && c.total > sale.total ? ', o incluya arriba la otra venta que cubre' : ''}.</Aviso>}
      {totalOk && !cmp.coinciden && <Aviso>Los ítems no se parecen a los de la venta: revise antes de registrar.</Aviso>}
    </div>
  )
}

// Las otras ventas elegidas quedan en la pestaña, como el avance: la hoja se puede cerrar a medio llenar.
const otrasKey = (saleId: string) => `sol.ventas.${saleId}`
function leerOtras(saleId: string): DaySale[] {
  try { return JSON.parse(sessionStorage.getItem(otrasKey(saleId)) ?? '[]') as DaySale[] } catch { return [] }
}

/** «Incluir otra venta»: lista las ventas del mismo día que aún no tienen comprobante para sumarlas a este. */
function IncluirVenta({ sale, incluidas, ayuda, ocupado = false, onIncluir }: {
  sale: DaySale; incluidas: string[]; ayuda: string; ocupado?: boolean; onIncluir: (v: DaySale) => void
}) {
  const [abierto, setAbierto] = useState(false)
  const day = todayLocal(new Date(sale.sold_at))
  // Misma consulta que Hoy, sin su canal de Realtime (dos canales con el mismo nombre chocan).
  const { data, isLoading, isError } = useQuery({
    queryKey: salesKeys.day(day), enabled: abierto, meta: { silent: true },
    queryFn: () => { const { from, to } = dayRange(day); return fetchSales(from, to) },
  })
  const opciones = ventasParaIncluir(data ?? [], sale, incluidas)
  return (
    <div className="rounded-xl border border-dashed border-borde text-sm">
      <button type="button" onClick={() => setAbierto(a => !a)} aria-expanded={abierto}
              className="flex min-h-11 w-full items-center gap-1.5 rounded-xl px-3 text-left text-tinta-2 hover:bg-relleno">
        <Plus className="size-4 shrink-0" /><span className="flex-1">Incluir otra venta</span>
        <ChevronDown className={cn('size-4 text-tinta-tenue transition-transform', abierto && 'rotate-180')} />
      </button>
      {abierto && (
        <div className="space-y-2 px-3 pb-3">
          <p className="text-xs text-tinta-suave">{ayuda}</p>
          {isLoading ? <p className="text-tinta-suave">Cargando ventas…</p>
            : isError ? <p className="text-rojo-600">No se pudieron cargar las ventas del día. Revise el internet.</p>
            : !opciones.length ? <p className="text-tinta-suave">No hay otra venta de ese día sin comprobante.</p>
            : (
              <ul className="max-h-60 space-y-1 overflow-y-auto">
                {opciones.map(v => (
                  <li key={v.id}>
                    <button type="button" disabled={ocupado} onClick={() => { setAbierto(false); onIncluir(v) }}
                            className="flex min-h-11 w-full items-start justify-between gap-2 rounded-lg border bg-tarjeta px-3 py-2 text-left hover:bg-relleno disabled:opacity-50">
                      <span className="min-w-0">
                        <span className="font-medium">Venta #{v.number} · {new Date(v.sold_at).toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })}</span>
                        {v.customer_name && <span className="text-tinta-suave"> · {v.customer_name}</span>}
                        <span className="block truncate text-xs text-tinta-suave">{v.items.map(i => `${i.qty} × ${i.description}`).join(' · ')}</span>
                      </span>
                      <span className="shrink-0 font-medium tabular-nums">{money(v.total)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
        </div>
      )}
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

export default function SolReceiptSheet({ sale, request, tipo, onClose, onRegistered }: {
  sale: DaySale
  request?: ReceiptCard | null
  /** Boleta o factura, según el botón que abrió la hoja (si no, lo pedido en caja o el documento del cliente). */
  tipo?: ReceiptType
  onClose: () => void
  /** Además de cerrar la hoja, al quedar registrada (p. ej. para cerrar la tarjeta que la abrió). */
  onRegistered?: () => void
}) {
  const { profile } = useAuth()
  const qc = useQueryClient()
  const ticketera = useTicketera()
  const register = useRegisterSolReceipt()
  const emitir = useEmitirComprobante()
  const voidDoc = useVoidDocument()
  const { data: apiStatus, isLoading: apiStatusLoading } = useEstadoFacturacion()
  const apiActivo = apiStatusLoading ? true : (apiStatus?.activo ?? false)
  const [mode, setMode] = useState<'sol' | 'api'>('sol')
  const [apiResult, setApiResult] = useState<ApiReceiptResult | null>(null)
  const [mostrarIncluir, setMostrarIncluir] = useState(false)
  const receipt = sale.receipt

  // C: Al abrir, verificar si ya existe un comprobante electrónico para esta venta (evita re-emisión tras cerrar y reabrir).
  const { data: existingApiDoc } = useQuery({
    queryKey: ['documents', 'api-check', sale.id],
    enabled: !apiResult && !receipt,
    staleTime: 0,
    meta: { silent: true },
    queryFn: async () => {
      const { data } = await supabase.from('documents').select('id, type, series, number, payload')
        .eq('sale_id', sale.id).in('type', ['boleta', 'factura'])
        .eq('payload->>source', 'api').is('voided_at', null).maybeSingle()
      return data ?? null
    },
  })
  useEffect(() => {
    if (!existingApiDoc || apiResult) return
    const p = existingApiDoc.payload as Record<string, unknown>
    setApiResult({
      api_id: (p.api_id as string) ?? '',
      document_id: existingApiDoc.id,
      serie: existingApiDoc.series as string,
      numero: existingApiDoc.number as number,
      numero_completo: `${existingApiDoc.series}-${String(existingApiDoc.number).padStart(8, '0')}`,
      estado: (p.sunat_estado as string) ?? 'pendiente',
      sunat_codigo: null,
      sunat_desc: null,
    })
    setMode('api')
  }, [existingApiDoc, apiResult])
  const [type, setType] = useState<ReceiptType>(() => tipo ?? request?.receipt_type ?? ((sale.customer_doc ?? request?.customer_doc)?.length === 11 ? 'factura' : 'boleta'))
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
  // Otras ventas del mismo cliente que van en este comprobante. `venta` es la suma: sus ítems y su total son los de SOL.
  const [otras, setOtras] = useState<DaySale[]>(() => leerOtras(sale.id))
  const venta = juntarVentas(sale, otras)
  const etiquetaTodas = etiquetaVentas([sale, ...otras].map(v => v.number))
  useEffect(() => {
    try {
      if (otras.length) sessionStorage.setItem(otrasKey(sale.id), JSON.stringify(otras))
      else sessionStorage.removeItem(otrasKey(sale.id))
    } catch { /* sin almacenamiento */ }
  }, [sale.id, otras])
  // Avance al pasar los ítems a SOL: queda en la pestaña por si la hoja se cierra o se recarga a medio llenar.
  const progKey = `sol.progreso.${sale.id}`
  const [prog, setProg] = useState(() => {
    try { return leer(sessionStorage.getItem(progKey), venta.items.length) } catch { return vacio(venta.items.length) }
  })
  useEffect(() => { try { sessionStorage.setItem(progKey, JSON.stringify(prog)) } catch { /* sin almacenamiento */ } }, [progKey, prog])
  const olvidarProgreso = () => { try { sessionStorage.removeItem(progKey); sessionStorage.removeItem(otrasKey(sale.id)) } catch { /* sin almacenamiento */ } }
  const cur = actual(prog)
  const itemsListos = completo(prog)
  // Factura: empieza por el cliente (obligatorio; en SOL lo primero es el RUC). Boleta: directo a los ítems (el cliente es
  // opcional), salvo que pase del monto que exige DNI y aún no lo tenga.
  const [etapa, setEtapa] = useState<Etapa | null>(() => {
    if (itemsListos) return 'registro'
    const d = docNum.replace(/\s/g, '')
    if (type === 'factura') return prog.copiados.length === 0 || !rucValido(d) || !name.trim() ? 'cliente' : 'items'
    return venta.total >= BOLETA_DOC_DESDE && !d ? 'cliente' : 'items'
  })
  const [expandidos, setExpandidos] = useState<number[]>([])
  const itemRefs = useRef<(HTMLLIElement | null)[]>([])
  // El ítem que sigue se pone a la vista al avanzar.
  useEffect(() => {
    if (etapa === 'items' && cur) itemRefs.current[cur.item]?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [etapa, cur?.item])
  const input = 'mt-1 min-h-11 w-full rounded-lg border px-3 text-base text-tinta'

  const doc = docNum.replace(/\s/g, '')

  // Autocompletado de razón social: se activa solo cuando el RUC es válido.
  // nameAutoFilled rastrea si el valor actual fue puesto por el lookup (true) o escrito a mano (false).
  // - Si fue auto: se sobreescribe cuando cambia el RUC (nuevo resultado o null = no encontrado).
  // - Si fue manual: nunca se toca.
  // - undefined = la query aún está cargando; no se hace nada hasta que resuelva.
  const nameAutoFilled = useRef(false)
  const { data: razonSocialSunat, isFetching: buscandoRuc } = useConsultarRuc(doc)
  useEffect(() => {
    if (razonSocialSunat) {
      if (!name.trim() || nameAutoFilled.current) { setName(razonSocialSunat); nameAutoFilled.current = true }
    } else if (razonSocialSunat === null && nameAutoFilled.current) {
      setName(''); nameAutoFilled.current = false
    }
  }, [razonSocialSunat])  // eslint-disable-line react-hooks/exhaustive-deps

  const { base: opGravada, igv: igvMonto } = igvBreakdown(venta.total)
  const warning = type === 'factura'
    ? (doc && !rucValido(doc) ? 'El RUC no es válido: revisa los 11 dígitos.' : '')
    : (venta.total >= BOLETA_DOC_DESDE && !doc ? `Desde ${money(BOLETA_DOC_DESDE)} la boleta debe llevar el DNI del cliente.` : '')

  /** Registrada: si el cliente dejó su WhatsApp, el aviso ofrece enviársela (y la tarjeta queda hecha). */
  function afterRegister(r: { type: ReceiptType; label: string }) {
    olvidarProgreso()
    void qc.invalidateQueries({ queryKey: boardKeys.all })
    const wa = request && request.status !== 'hecho' && whatsappUrl(request.phone, receiptMessage({
      name: name.trim() || request.person, business: ticketera.negocio?.name || null, receipt: r, total: venta.total,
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
    setEtapa('registro')
    setError('')
    setType(c.tipo)
    setSeries(c.serie)
    setNumber(String(c.numero))
    const cli = clienteDe(c)
    if (cli.doc) { setDocNum(cli.doc); setName(cli.nombre) }
    if (mismoImporte(c.total, venta.total) && compararItems(venta.items, c.lineas).coinciden > 0) void registrarTomado(t)
  }

  async function registrarTomado(t: Tomado) {
    setError('')
    try {
      await descargas.registrar(t, sale, otras)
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

  const valorUnit = (i: number) => plain(venta.items[i].unit_price / (1 + IGV_RATE), 6)
  function valorDe({ item, campo }: Paso) {
    const it = venta.items[item]
    return campo === 'cant' ? String(it.qty) : campo === 'desc' ? it.description : valorUnit(item)
  }

  /** Copia un dato de un ítem; el valor unitario (lo último en SOL) da el ítem por registrado. */
  async function copiarDato(paso: Paso) {
    if (!await alPortapapeles(valorDe(paso))) return
    const sig = copiar(prog, paso)
    setProg(sig)
    if (paso.campo !== 'valor') toast.success(`Copiado: ${CAMPO_CORTO[paso.campo]} del ítem ${paso.item + 1}`, { id: 'sol-copy' })
    else if (completo(sig)) {
      toast.success('Todos los ítems registrados: emita y descargue el comprobante', { id: 'sol-copy' })
      if (!itemsListos) setEtapa('registro')
    } else toast.success(`Ítem ${paso.item + 1} registrado`, { id: 'sol-copy' })
  }

  function marcarItem(i: number, hecho: boolean) {
    const sig = marcar(prog, i, hecho)
    setProg(sig)
    setExpandidos(e => e.filter(x => x !== i))
    if (hecho && completo(sig)) setEtapa('registro')
  }

  /** Suma otra venta al comprobante: sus ítems quedan pendientes al final. */
  function incluir(v: DaySale) {
    const total = juntarVentas(venta, [v]).total
    const d = doc || (v.customer_doc ?? '')
    setOtras([...otras, v])
    setProg(agregarItems(prog, v.items.length))
    if (!doc && v.customer_doc) setDocNum(v.customer_doc)
    if (!name.trim() && v.customer_name) setName(v.customer_name)
    setError('')
    // El comprobante ya llegó: solo falta cotejar el total. Si no, a llenar los ítems nuevos (o el DNI, si ahora lo exige).
    if (!recibido) setEtapa(type === 'boleta' && total >= BOLETA_DOC_DESDE && !d ? 'cliente' : etapa === 'cliente' ? 'cliente' : 'items')
  }

  function quitar(v: DaySale) {
    const pos = otras.findIndex(o => o.id === v.id)
    const desde = [sale, ...otras.slice(0, pos)].reduce((s, o) => s + o.items.length, 0)
    const enSol = prog.hechos.some(i => i >= desde && i < desde + v.items.length)
    setOtras(otras.filter(o => o.id !== v.id))
    setProg(quitarItems(prog, desde, v.items.length))
    setExpandidos([])
    setError('')
    if (enSol) toast.warning(`Quite también en SOL los ítems de la venta #${v.number}`)
  }

  /** El comprobante ya está registrado en esta venta y también incluye otra: se le suma. */
  async function sumarRegistrada(v: DaySale) {
    if (!receipt) return
    const total = juntarVentas({ ...sale, total: receipt.total }, [v]).total
    if (!confirm(`¿La ${RECEIPT_LABEL[receipt.type].toLowerCase()} ${receiptNumber(receipt)} emitida en SOL también incluye la venta #${v.number}?\n\n` +
                 `Su total en SOL debe ser ${money(total)}. Esto solo la anota aquí: no cambia el comprobante en SUNAT.`)) return
    setError('')
    try {
      await register.mutateAsync({ sale_id: sale.id, sale_ids: [v.id], type: receipt.type, series: receipt.series, number: String(receipt.number), customer_name: '', customer_doc: '' })
      toast.success(`${RECEIPT_LABEL[receipt.type]} ${receiptNumber(receipt)} registrada también en la venta #${v.number}`)
      onClose()
    } catch (err) { setError(friendlyDocError(err)) }
  }

  async function copiarSimple(label: string, value: string) {
    if (await alPortapapeles(value)) toast.success(`Copiado: ${label.toLowerCase()}`, { id: 'sol-copy' })
  }

  function pickType(t: ReceiptType) {
    setType(t); setSeries(savedSeries(t)); setError('')
    if (t === 'factura') setEtapa('cliente')   // la factura no avanza sin cliente
  }

  /** Paso siguiente desde el pie: la factura no pasa a los ítems sin RUC válido y razón social. */
  function continuar(sig: Etapa) {
    if (etapa === 'cliente' && type === 'factura') {
      if (!rucValido(doc)) return setError('La factura necesita un RUC válido (11 dígitos).')
      if (!name.trim()) return setError('La factura necesita la razón social del cliente.')
    }
    setError('')
    setEtapa(sig)
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(solText(venta, { name: name.trim(), doc }, etiquetaTodas))
      toast.success('Datos copiados: pégalos al llenar el comprobante en SOL')
    } catch { toast.error('No se pudo copiar') }
  }

  async function emitirApi() {
    setError('')
    if (type === 'factura' && !rucValido(doc)) { setEtapa('cliente'); return setError('La factura necesita un RUC válido (11 dígitos).') }
    if (type === 'factura' && !name.trim()) { setEtapa('cliente'); return setError('La factura necesita la razón social del cliente.') }
    try {
      const result = await emitir.mutateAsync({ sale_id: sale.id, type, customer_name: name.trim(), customer_doc: doc })
      setApiResult(result)
      afterRegister({ type, label: result.numero_completo })
    } catch (err) { setError(friendlyDocError(err)) }
  }

  async function openPdf(documentId: string | null | undefined, formato: 'a4' | 'ticket80' = 'a4') {
    if (!documentId) { toast.error('El PDF aún no está disponible'); return }
    try { await abrirPdfComprobante(documentId, formato) } catch (err) { toast.error(friendlyDocError(err)) }
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    setError('')
    if (type === 'factura' && !rucValido(doc)) { setEtapa('cliente'); return setError('La factura necesita un RUC válido (11 dígitos).') }
    if (type === 'factura' && !name.trim()) { setEtapa('cliente'); return setError('La factura necesita la razón social del cliente.') }
    const c = recibido?.comprobante
    if (recibido && c && c.tipo === type && c.serie === series && String(c.numero) === number) return registrarTomado(recibido)
    try {
      const d = await register.mutateAsync({ sale_id: sale.id, ...(otras.length ? { sale_ids: otras.map(v => v.id) } : {}), type, series, number, customer_name: name, customer_doc: doc })
      try { localStorage.setItem(seriesKey(type), d.series) } catch { /* sin almacenamiento: se usa la serie por defecto */ }
      toast.success(`${RECEIPT_LABEL[type]} ${receiptNumber(d)} registrada en la${otras.length ? 's' : ''} ${etiquetaTodas}`)
      onClose()
      afterRegister({ type, label: receiptNumber(d) })
    } catch (err) { setError(friendlyDocError(err)) }
  }

  async function onRemove() {
    if (!receipt) return
    if (!confirm(`¿Quitar el registro de la ${RECEIPT_LABEL[receipt.type].toLowerCase()} ${receiptNumber(receipt)}?\n\n` +
                 (receipt.sales.length > 1 ? `Se quita de las ${etiquetaVentas(receipt.sales.map(v => v.number))}. ` : '') +
                 'Solo se quita de la app: en SUNAT sigue vigente. Para anularla, hazlo en SOL.')) return
    try { await voidDoc.mutateAsync(receipt.id); toast.success('Registro quitado'); onClose() } catch (err) { setError(friendlyDocError(err)) }
  }

  const cubiertas = etiquetaVentas(receipt?.sales.map(v => v.number) ?? [sale.number])
  if (receipt) return (
    <Sheet onClose={onClose} label={apiResult ? `${RECEIPT_LABEL[receipt.type]} electrónica` : 'Comprobante SOL'} className="space-y-3 sm:max-w-md">
      <h2 className="text-lg font-semibold">{RECEIPT_LABEL[receipt.type]} {receiptNumber(receipt)}</h2>
      {apiResult ? (
        <div className="space-y-2">
          <p className="text-sm text-tinta-suave">{cubiertas.charAt(0).toUpperCase() + cubiertas.slice(1)} · {money(receipt.total)}. Emitida electrónicamente y enviada a SUNAT.</p>
          {apiResult.sunat_codigo && (
            <p className="text-xs text-tinta-tenue">SUNAT {apiResult.sunat_codigo}: {apiResult.sunat_desc}</p>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => void openPdf(receipt.id, 'ticket80')}
                    className="flex min-h-10 items-center gap-1.5 rounded-lg border px-3 text-sm hover:bg-relleno-suave">
              <Printer className="size-4" />Voucher (80 mm)
            </button>
            <button type="button" onClick={() => void openPdf(receipt.id, 'a4')}
                    className="flex min-h-10 items-center gap-1.5 rounded-lg border px-3 text-sm hover:bg-relleno-suave">
              Ver PDF (A4)
            </button>
          </div>
        </div>
      ) : (
        <p className="text-sm text-tinta-suave">
          {cubiertas.charAt(0).toUpperCase() + cubiertas.slice(1)} · {money(receipt.total)}. Emitida en el portal SOL de SUNAT: para imprimirla, reenviarla o anularla, entra a SOL.
        </p>
      )}
      {!apiResult && receipt.sales.length < MAX_VENTAS && (
        mostrarIncluir
          ? <IncluirVenta sale={sale} incluidas={receipt.sales.map(v => v.id)} onIncluir={v => void sumarRegistrada(v)} ocupado={register.isPending}
                          ayuda="Solo si este comprobante ya incluye en SOL los productos de esa venta. Esto solo la anota aquí; no cambia SUNAT." />
          : <button type="button" onClick={() => setMostrarIncluir(true)}
                    className="text-xs text-tinta-tenue underline hover:text-tinta-2">
              ¿Este comprobante cubre otra venta del mismo cliente?
            </button>
      )}
      {error && <p className="text-sm text-rojo-600">{error}</p>}
      <div className="flex flex-wrap justify-end gap-2 pt-1">
        {profile?.role === 'admin' && (
          <button onClick={onRemove} disabled={voidDoc.isPending} className="mr-auto min-h-11 rounded-lg border border-rojo-300 px-3 text-sm text-rojo-700 disabled:opacity-50">
            Quitar registro
          </button>
        )}
        {receipt?.id && (
          <button type="button" onClick={() => void openPdf(receipt.id, 'ticket80')}
                  className="flex min-h-11 items-center gap-1.5 rounded-lg border px-3 text-sm text-tinta-2 hover:bg-relleno-suave">
            <Printer className="size-4" />Voucher
          </button>
        )}
        <button onClick={onClose} className="min-h-11 rounded-lg border px-4 text-sm">Cerrar</button>
      </div>
    </Sheet>
  )

  const n = venta.items.length
  const hechosN = prog.hechos.length
  const docLabel = type === 'factura' ? 'RUC' : 'DNI'
  const otro: ReceiptType = type === 'factura' ? 'boleta' : 'factura'
  const clienteListo = type === 'factura' ? rucValido(doc) && !!name.trim() : !warning
  const resumenCliente = type === 'factura'
    ? (clienteListo ? `RUC ${doc} · ${name.trim()}` : !rucValido(doc) ? 'Falta el RUC' : 'Falta la razón social')
    : [doc ? `DNI ${doc}` : 'Sin cliente', name.trim()].filter(Boolean).join(' · ')
  const toggle = (e: Etapa) => setEtapa(a => (a === e ? null : e))
  const sigEtapa: Etapa = itemsListos || n === 0 || etapa === 'items' ? 'registro' : 'items'
  const primario = 'flex min-h-12 min-w-0 flex-1 items-center justify-center gap-2 rounded-lg bg-marca-solido px-4 text-sm font-medium text-white hover:bg-marca-solido-2 active:bg-marca-solido-3 disabled:opacity-50'
  const copyBtn = 'grid size-11 shrink-0 place-items-center rounded-lg border bg-tarjeta text-tinta-suave hover:border-marca-600 hover:bg-marca-50 hover:text-marca-700 active:bg-marca-100 disabled:opacity-40'

  return (
    <Sheet onClose={() => { if (!emitir.isPending) onClose() }} label={mode === 'api' ? `${RECEIPT_LABEL[type]} electrónica` : `${RECEIPT_LABEL[type]} de SOL`} className="space-y-3 sm:max-w-md" dismissible={!emitir.isPending}>
      <div onDragOver={e => { if (descargas.disponible && mode === 'sol') { e.preventDefault(); setArrastrando(true) } }} onDragLeave={() => setArrastrando(false)} onDrop={onDrop}
           className={`space-y-3 rounded-lg ${arrastrando ? 'outline-2 outline-dashed outline-marca-600' : ''}`}>
      {/* Cabecera fija: qué venta es y cuánto falta. */}
      <div className="sticky top-0 z-10 -mx-4 space-y-2 border-b border-borde-suave bg-background px-4 pb-3 sm:-top-4 sm:-mt-4 sm:pt-4">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-lg font-semibold">{mode === 'api' ? `${RECEIPT_LABEL[type]} electrónica` : `${RECEIPT_LABEL[type]} de SOL`}</h2>
          <button type="button" onClick={() => pickType(otro)} disabled={emitir.isPending} className="min-h-9 shrink-0 rounded-lg px-2 text-xs text-tinta-3 underline hover:text-tinta disabled:opacity-40">
            Cambiar a {RECEIPT_LABEL[otro].toLowerCase()}
          </button>
        </div>
        <p className="text-sm text-tinta-suave">{etiquetaTodas.charAt(0).toUpperCase() + etiquetaTodas.slice(1)} · {money(venta.total)} · {n} {n === 1 ? 'ítem' : 'ítems'}</p>
        {/* Selector de modo: Portal SOL (manual) vs API electrónica (automático) */}
        <div className="flex rounded-lg border border-borde-suave bg-relleno p-0.5 text-sm">
          <button type="button" onClick={() => { setMode('sol'); setError('') }} disabled={emitir.isPending}
                  className={cn('flex-1 rounded-md px-3 py-1.5 font-medium transition-colors disabled:opacity-40',
                    mode === 'sol' ? 'bg-elegida text-tinta shadow-sm' : 'text-tinta-suave hover:text-tinta-2')}>
            Portal SOL
          </button>
          <button type="button" onClick={() => { setMode('api'); setError('') }}
                  disabled={emitir.isPending || !apiActivo}
                  title={!apiActivo && !apiStatusLoading
                    ? apiStatus?.estado === 'no_autorizado'
                      ? 'Acceso no habilitado para esta cuenta'
                      : 'Servicio no disponible'
                    : undefined}
                  className={cn('flex flex-1 items-center justify-center gap-1.5 rounded-md px-3 py-1.5 font-medium transition-colors disabled:opacity-40',
                    mode === 'api' ? 'bg-elegida text-tinta shadow-sm' : 'text-tinta-suave hover:text-tinta-2')}>
            <Zap className="size-3.5" />API
            <span className={cn('size-1.5 rounded-full shrink-0',
              apiStatusLoading ? 'animate-pulse bg-tinta-tenue'
              : apiActivo ? 'bg-listo-solido'
              : 'bg-rojo-500')} />
          </button>
        </div>
        {mode === 'sol' && n > 0 && (
          <div>
            <div className="flex justify-between text-xs">
              <span className="text-tinta-3">Ítems registrados en SOL</span>
              <span className={cn('font-semibold tabular-nums', itemsListos && 'text-listo-700')}>{hechosN} de {n}</span>
            </div>
            <div className="mt-1 h-2 overflow-hidden rounded-full bg-relleno-fuerte" role="progressbar" aria-label="Ítems registrados en SOL"
                 aria-valuemin={0} aria-valuemax={n} aria-valuenow={hechosN}>
              <div className={cn('h-full rounded-full transition-[width]', itemsListos ? 'bg-listo-solido' : 'bg-marca-solido')}
                   style={{ width: `${(hechosN / n) * 100}%` }} />
            </div>
          </div>
        )}
      </div>
      {request && (
        <p className="rounded-lg border border-marca-200 bg-marca-50 px-3 py-2 text-sm text-marca-900">
          🧾 Pedido en caja: {describeReceipt({ receipt_type: request.receipt_type, customer_doc: request.customer_doc, customer_name: request.person })}
          {request.phone && <span className="block text-xs">💬 Enviar al WhatsApp {fmtPhone(request.phone)}</span>}
        </p>
      )}
      {mode === 'sol' && otras.length > 0 && (
        <ul className="divide-y rounded-xl border border-borde bg-tarjeta text-sm" aria-label="Otras ventas en este comprobante">
          {otras.map(v => (
            <li key={v.id} className="flex min-h-11 items-center gap-2 pl-3">
              <span className="min-w-0 flex-1 truncate">＋ Venta #{v.number} · {v.items.map(i => `${i.qty} × ${i.description}`).join(', ')}</span>
              <span className="shrink-0 tabular-nums">{money(v.total)}</span>
              <button type="button" onClick={() => quitar(v)} aria-label={`Quitar la venta #${v.number}`} className="grid size-11 shrink-0 place-items-center text-tinta-suave hover:text-rojo-700">
                <X className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {mode === 'sol' && !apiResult && otras.length + 1 < MAX_VENTAS && (
        <IncluirVenta sale={sale} incluidas={otras.map(v => v.id)} onIncluir={incluir}
                      ayuda="Para emitir una sola boleta o factura por varias compras del cliente. Cada venta sigue igual en caja." />
      )}
      <form onSubmit={onSubmit} className="space-y-3">
        {/* ── Modo API: solo muestra cliente + botón emitir ── */}
        {mode === 'api' && apiResult && (
          <div className="space-y-3 rounded-xl border border-listo-300 bg-listo-50 p-4">
            <div className="flex items-start gap-3">
              <CircleCheck className="mt-0.5 size-5 shrink-0 text-listo-700" />
              <div className="min-w-0">
                <p className="font-semibold text-listo-900">{apiResult.numero_completo} emitida</p>
                <p className="text-sm text-listo-700">{money(sale.total)} · enviada a SUNAT</p>
                {apiResult.sunat_codigo && (
                  <p className="mt-1 text-xs text-tinta-suave">SUNAT {apiResult.sunat_codigo}: {apiResult.sunat_desc}</p>
                )}
              </div>
            </div>
            <div className="flex gap-2">
              <button type="button" onClick={() => void openPdf(apiResult.document_id, 'ticket80')}
                      className="flex flex-1 min-h-10 items-center justify-center gap-2 rounded-lg border border-listo-300 bg-tarjeta px-4 text-sm font-medium text-listo-800 hover:bg-listo-50">
                <Printer className="size-4" />Imprimir voucher
              </button>
              <button type="button" onClick={() => void openPdf(apiResult.document_id, 'a4')}
                      className="flex flex-1 min-h-10 items-center justify-center gap-2 rounded-lg border border-listo-300 bg-tarjeta px-4 text-sm font-medium text-listo-800 hover:bg-listo-50">
                Ver PDF
              </button>
            </div>
          </div>
        )}
        {mode === 'api' && !apiResult && (
          !apiActivo && !apiStatusLoading ? (
            <p className="rounded-lg border border-rojo-200 bg-rojo-50 px-3 py-2 text-sm text-rojo-700">
              {apiStatus?.estado === 'no_autorizado'
                ? 'El acceso al servicio de facturación no está habilitado para esta cuenta.'
                : 'El servicio de facturación electrónica no está disponible. Usa el Portal SOL por ahora.'}
            </p>
          ) : (
            <p className="text-sm text-tinta-3">
              Emite el comprobante directamente a SUNAT sin abrir el portal SOL. Los ítems se toman de la venta automáticamente.
            </p>
          )
        )}
        <Seccion n={1} titulo={type === 'factura' ? 'Cliente (obligatorio)' : 'Cliente (opcional)'} listo={clienteListo}
                 resumen={type === 'factura' && !clienteListo ? <span className="font-medium text-tinta-2">{resumenCliente}</span> : resumenCliente}
                 abierto={etapa === 'cliente'} onToggle={() => toggle('cliente')}>
          {mode === 'sol' && (
            <p className="text-xs text-tinta-3">
              {type === 'factura'
                ? 'En SOL, ingrese primero el RUC: la razón social se completa sola; verifique que sea la misma de aquí.'
                : `La boleta puede ir sin cliente. Desde ${money(BOLETA_DOC_DESDE)} debe llevar el DNI.`}
            </p>
          )}
          <div className="flex items-end gap-2">
            <label className="block min-w-0 flex-1 text-xs text-tinta-suave">{docLabel}{type === 'boleta' && ' (opcional)'}
              <input className={`${input} bg-tarjeta font-mono`} inputMode="numeric" value={docNum} onChange={e => setDocNum(e.target.value)} />
            </label>
            <button type="button" disabled={!doc} onClick={() => void copiarSimple(docLabel, doc)} title={`Copiar ${docLabel}`} className={copyBtn}>
              <Copy className="size-5" />
            </button>
          </div>
          <div className="flex items-end gap-2">
            <label className="block min-w-0 flex-1 text-xs text-tinta-suave">
              <span className="flex items-center gap-1.5">
                {type === 'factura' ? 'Razón social' : 'Cliente (opcional)'}
                {buscandoRuc && <Loader2 className="size-3 animate-spin text-tinta-tenue" aria-label="Buscando razón social…" />}
              </span>
              <input className={`${input} bg-tarjeta`} value={name} onChange={e => { nameAutoFilled.current = false; setName(e.target.value) }} />
            </label>
            <button type="button" disabled={!name.trim()} onClick={() => void copiarSimple(type === 'factura' ? 'Razón social' : 'Cliente', name.trim())}
                    title="Copiar nombre" className={copyBtn}>
              <Copy className="size-5" />
            </button>
          </div>
          {warning && <Aviso>{warning}</Aviso>}
        </Seccion>

        {mode === 'sol' && <Seccion n={2} titulo="Ítems en SOL" resumen={`${hechosN} de ${n} registrados`} listo={itemsListos} abierto={etapa === 'items'} onToggle={() => toggle('items')}>
          <p className="text-xs text-tinta-3">
            Agregue cada ítem en SOL: cantidad, descripción y valor unitario. Al copiar el valor unitario, el ítem queda marcado como registrado.
          </p>
          <ol className="space-y-2">
            {venta.items.map((it, i) => {
              const hecho = prog.hechos.includes(i)
              const esCur = cur?.item === i
              const tile = (campo: Campo, opts: { grande?: boolean; mono?: boolean } = {}) => (
                <CopyTile label={CAMPO_LABEL[campo]} value={valorDe({ item: i, campo })} onClick={() => void copiarDato({ item: i, campo })}
                          copiado={copiado(prog, { item: i, campo })} siguiente={esCur && cur?.campo === campo} {...opts} />
              )
              return (
                <li key={i} ref={el => { itemRefs.current[i] = el }}
                    className={cn('scroll-mt-32 scroll-mb-24 rounded-xl border-2',
                      hecho ? 'border-listo-700 bg-listo-50' : esCur ? 'border-marca-500 bg-tarjeta shadow-md' : 'border-borde-suave bg-tarjeta')}>
                  {hecho && !expandidos.includes(i) ? (
                    <button type="button" onClick={() => setExpandidos(e => [...e, i])}
                            className="flex min-h-12 w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm hover:bg-listo-100">
                      <CircleCheck className="size-5 shrink-0 text-listo-700" aria-label="Registrado" />
                      <span className="shrink-0 font-semibold text-listo-800">{i + 1}.</span>
                      <span className="min-w-0 flex-1 truncate text-tinta-2">{it.description}</span>
                      <span className="shrink-0 font-mono text-xs text-tinta-3">{it.qty} × {valorUnit(i)}</span>
                    </button>
                  ) : (
                    <div className="space-y-2 p-3">
                      <div className="flex items-center gap-2 text-sm">
                        <span className={cn('grid size-7 shrink-0 place-items-center rounded-full font-semibold',
                          hecho ? 'bg-listo-solido text-white' : esCur ? 'bg-marca-solido text-white' : 'bg-relleno-fuerte text-tinta-2')}>{i + 1}</span>
                        <span className={cn('flex-1 font-medium', hecho ? 'text-listo-800' : esCur ? 'text-marca-800' : 'text-tinta-suave')}>
                          {hecho ? 'Registrado en SOL' : esCur ? 'Siguiente' : 'Pendiente'}
                        </span>
                        {hecho ? (
                          <>
                            <button type="button" onClick={() => marcarItem(i, false)} className="min-h-9 rounded-lg px-2 text-xs text-tinta-3 underline hover:text-tinta">
                              Volver a pendiente
                            </button>
                            <button type="button" onClick={() => setExpandidos(e => e.filter(x => x !== i))} className="min-h-9 rounded-lg px-2 text-xs text-tinta-3 underline hover:text-tinta">
                              Ocultar
                            </button>
                          </>
                        ) : (
                          <button type="button" onClick={() => marcarItem(i, true)} className="min-h-9 rounded-lg px-2 text-xs text-tinta-3 underline hover:text-tinta">
                            Marcar registrado
                          </button>
                        )}
                      </div>
                      <div className="grid grid-cols-[5.5rem_1fr] gap-2">
                        {tile('cant', { grande: true })}
                        {tile('desc', { mono: false })}
                      </div>
                      {tile('valor', { grande: true })}
                      <p className="flex flex-wrap justify-between gap-x-3 text-xs text-tinta-suave">
                        <span>Precio con IGV {money(it.unit_price)}</span>
                        <span>Importe con IGV <b className="font-semibold text-tinta-2">{money(it.subtotal)}</b></span>
                      </p>
                    </div>
                  )}
                </li>
              )
            })}
          </ol>
          <div className="space-y-2 rounded-xl border border-borde bg-tarjeta p-3">
            <p className="text-sm font-medium">Totales <span className="font-normal text-tinta-suave">· compárelos con SOL antes de emitir</span></p>
            <div className="grid grid-cols-3 gap-2">
              <CopyTile label="Op. gravada" value={plain(opGravada)} onClick={() => void copiarSimple('Op. gravada', plain(opGravada))} />
              <CopyTile label="IGV (18%)" value={plain(igvMonto)} onClick={() => void copiarSimple('IGV', plain(igvMonto))} />
              <CopyTile label="Total" value={plain(venta.total)} onClick={() => void copiarSimple('Total', plain(venta.total))} className="font-semibold" />
            </div>
          </div>
        </Seccion>}

        {mode === 'sol' && <Seccion n={3} titulo={descargas.disponible ? 'Descargar y registrar' : 'Serie y número'} listo={false}
                 resumen={recibido ? `${etiquetaComprobante(recibido.comprobante)} recibida de Descargas`
                   : !itemsListos ? 'Después de registrar los ítems en SOL'
                   : descargas.activo ? '⏳ Esperando la descarga…' : 'Anote la serie y el número del comprobante'}
                 abierto={etapa === 'registro'} onToggle={() => toggle('registro')}>
          {descargas.disponible ? (
            <ol className="space-y-0.5 text-sm text-tinta-3">
              <li>1) Emita el comprobante en SOL.</li>
              <li>2) {descargas.activo ? 'Descárguelo: aparece aquí solo.' : 'Descárguelo y arrástrelo aquí (o elíjalo abajo).'}</li>
              <li>3) Se registra en {otras.length ? `las ${etiquetaTodas}` : 'la venta'} y se imprime al momento.</li>
            </ol>
          ) : (
            <p className="text-sm text-tinta-3">Emita el comprobante en el portal SOL de SUNAT y anote aquí su serie y número.</p>
          )}
          {recibido ? <Recibido t={recibido} sale={venta} varias={otras.length > 0} /> : descargas.activo && (
            <p className="rounded-lg border border-dashed bg-tarjeta px-3 py-2 text-sm text-tinta-suave">⏳ Esperando la descarga…</p>
          )}
          {!recibido && descargas.sinVenta.length > 0 && (
            <div className="space-y-1 text-sm">
              <p className="text-xs text-tinta-suave">Bajados de SOL y aún sin venta:</p>
              {[...descargas.sinVenta]
                .sort((a, b) => Number(mismoImporte(b.total, venta.total)) - Number(mismoImporte(a.total, venta.total)) || a.edadMs - b.edadMs)
                .slice(0, 5)
                .map(c => (
                  <button key={c.token} type="button" onClick={() => void usar(c.token)}
                          className="flex min-h-11 w-full items-center justify-between gap-2 rounded-lg border bg-tarjeta px-3 text-left">
                    <span>{etiquetaComprobante(c)} · {c.fecha.split('-').reverse().slice(0, 2).join('/')}</span>
                    <span className={mismoImporte(c.total, venta.total) ? 'font-medium text-listo-700' : 'text-tinta-suave'}>{money(c.total)} · Usar</span>
                  </button>
                ))}
            </div>
          )}
          {descargas.disponible && !recibido && (
            <>
              <input ref={archivoRef} type="file" accept=".zip,.xml" className="hidden" onChange={e => { void subirArchivo(e.target.files?.[0]); e.target.value = '' }} />
              <button type="button" onClick={() => archivoRef.current?.click()} disabled={subiendo}
                      className="flex min-h-11 w-full items-center justify-center gap-1.5 rounded-lg border border-dashed bg-tarjeta px-3 text-sm text-tinta-3 disabled:opacity-50">
                <FileUp className="size-4" />{subiendo ? 'Leyendo…' : 'Elegir el .zip o .xml de SOL (o arrastrarlo aquí)'}
              </button>
            </>
          )}
          <div className="flex gap-2">
            <label className="block w-28 text-xs text-tinta-suave">Serie
              <input className={`${input} bg-tarjeta font-mono uppercase`} value={series} maxLength={4} required
                     onChange={e => setSeries(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} />
            </label>
            <label className="block flex-1 text-xs text-tinta-suave">Número
              <input className={`${input} bg-tarjeta font-mono`} inputMode="numeric" value={number} required maxLength={8}
                     placeholder={last != null ? `siguiente: ${last + 1}` : ''}
                     onChange={e => setNumber(e.target.value.replace(/\D/g, ''))} />
            </label>
          </div>
          <button type="button" onClick={copy} className="flex min-h-11 w-full items-center justify-center gap-1.5 rounded-lg border bg-tarjeta px-3 text-sm text-tinta-3">
            <Copy className="size-4" />Copiar todos los datos como texto
          </button>
        </Seccion>}

        {error && <p className="text-sm text-rojo-600">{error}</p>}
        {/* Pie fijo: la acción que sigue siempre a la mano. */}
        <div className={cn('sticky z-10 -mx-4 flex gap-2 border-t border-borde-suave bg-background px-4 pt-3',
          // Pegado al borde inferior, por encima del relleno de la hoja (si no, el contenido se ve por debajo).
          '-bottom-[calc(1rem+env(safe-area-inset-bottom))] -mb-[calc(1rem+env(safe-area-inset-bottom))] pb-[calc(1.75rem+env(safe-area-inset-bottom))]',
          'sm:-bottom-4 sm:-mb-4 sm:pb-7')}>
          <button type="button" onClick={() => { if (!emitir.isPending) onClose() }} disabled={emitir.isPending}
                  className="min-h-12 shrink-0 rounded-lg border px-4 text-sm disabled:opacity-40">
            {apiResult ? 'Cerrar' : 'Cancelar'}
          </button>
          {mode === 'api' ? (
            apiResult ? (
              <button type="button" onClick={() => { onRegistered?.(); onClose() }} className={primario}>Listo</button>
            ) : (
              <button type="button" onClick={() => void emitirApi()} disabled={emitir.isPending || !apiActivo} className={primario}>
                <Zap className="size-4 shrink-0" />
                {emitir.isPending ? 'Enviando a SUNAT…' : `Emitir ${RECEIPT_LABEL[type].toLowerCase()}`}
              </button>
            )
          ) : etapa === 'registro' ? (
            <button disabled={register.isPending} className={primario}>{register.isPending ? 'Guardando…' : 'Registrar'}</button>
          ) : etapa === 'items' && cur ? (
            <button type="button" onClick={() => void copiarDato(cur)} className={primario}>
              <Copy className="size-4 shrink-0" />
              <span className="truncate">Copiar {CAMPO_CORTO[cur.campo]} del ítem {cur.item + 1}</span>
            </button>
          ) : (
            <button type="button" onClick={() => continuar(sigEtapa)} className={primario}>
              {sigEtapa === 'items' ? 'Continuar con los ítems' : descargas.disponible ? 'Continuar: descargar y registrar' : 'Continuar: serie y número'}
            </button>
          )}
        </div>
      </form>
      </div>
    </Sheet>
  )
}
