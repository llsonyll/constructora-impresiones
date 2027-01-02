// Comprobantes electrónicos: cómo se muestra en la lista el estado que devuelve la API de facturación.

export type EstadoComprobante =
  'pendiente' | 'enviado' | 'aceptado' | 'observado' | 'rechazado' | 'anulacion_pendiente' | 'anulado'

export interface Comprobante {
  api_id: string
  tipo_documento: string          // catálogo 01 de SUNAT: 01 factura, 03 boleta, 07 y 08 notas
  numero_completo: string
  fecha_emision: string           // AAAA-MM-DD
  cliente_nombre: string
  cliente_doc: string
  total: number
  estado: string
  sunat_codigo: string | null
  sunat_desc: string | null
  observaciones: string[]
  document_id: string | null      // null: emitido, pero no quedó anotado en ninguna venta
  venta: number | null
  registro_quitado: boolean
}

export const ESTADOS: Record<EstadoComprobante, { label: string; estilo: string }> = {
  pendiente:           { label: 'Por enviar a SUNAT', estilo: 'bg-relleno-fuerte text-tinta-2' },
  enviado:             { label: 'Esperando a SUNAT', estilo: 'bg-relleno-fuerte text-tinta-2' },
  aceptado:            { label: 'Aceptado', estilo: 'bg-listo-100 text-listo-800' },
  observado:           { label: 'Aceptado con observaciones', estilo: 'bg-listo-100 text-listo-800' },
  rechazado:           { label: 'Rechazado', estilo: 'bg-rojo-100 text-rojo-700' },
  anulacion_pendiente: { label: 'Anulación en trámite', estilo: 'bg-relleno-fuerte text-tinta-2' },
  anulado:             { label: 'Anulado', estilo: 'bg-rojo-100 text-rojo-700' },
}

/** Un estado que la app no conoce se muestra tal cual: nunca se da por aceptado. */
export const estadoVista = (e: string) =>
  Object.hasOwn(ESTADOS, e) ? ESTADOS[e as EstadoComprobante] : { label: e, estilo: 'bg-relleno-fuerte text-tinta-2' }

const TIPOS: Record<string, string> = { '01': 'Factura', '03': 'Boleta', '07': 'Nota de crédito', '08': 'Nota de débito' }
export const tipoLabel = (t: string) => TIPOS[t] ?? 'Comprobante'

/** Lo que dijo SUNAT (o por qué no se pudo enviar), cuando hay algo que leer: en un aceptado sin más no se muestra. */
export function detalleSunat(c: Pick<Comprobante, 'estado' | 'sunat_codigo' | 'sunat_desc' | 'observaciones'>): string | null {
  if (c.estado === 'aceptado' || c.estado === 'anulado') return null
  if (c.estado === 'observado' && c.observaciones.length) return c.observaciones.join(' · ')
  if (!c.sunat_desc) return null
  return c.sunat_codigo ? `${c.sunat_codigo}: ${c.sunat_desc}` : c.sunat_desc
}

/** DNI (8) o RUC (11) completo para filtrar; null si lo escrito aún no lo es. La API busca el número exacto. */
export function docBuscado(texto: string): string | null {
  const t = texto.replace(/\s/g, '')
  return /^(\d{8}|\d{11})$/.test(t) ? t : null
}
