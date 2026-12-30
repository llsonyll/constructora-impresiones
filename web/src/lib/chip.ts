/**
 * Botones de filtro (chips) y pestañas: un solo lugar para sus colores, con respuesta al pasar el mouse y al tocar.
 *
 * - `hover:` solo se aplica en pantallas con mouse (Tailwind 4 lo envuelve en `@media (hover: hover)`), así que
 *   en el celular no queda "pegado" tras un toque.
 * - `active:` es la respuesta al toque: en el celular y la tablet es la única señal de que el toque se registró
 *   (el resaltado nativo está apagado en index.css).
 * - El elegido no cambia con el hover, para que no se confunda cuál está activo; solo se oscurece al presionarlo.
 * - El elegido va en el tono suave con borde: el color lleno se reserva para la caja activa y el botón principal.
 *
 * Las clases van escritas completas (nada de `bg-${color}`) para que Tailwind las encuentre.
 */
const TONE = {
  marca: {
    on: 'border-marca-700 bg-marca-100 font-medium text-marca-800 active:bg-marca-200',
    off: 'bg-tarjeta hover:border-marca-600 hover:bg-marca-50 active:bg-marca-100',
  },
  ferreteria: {
    on: 'border-ferreteria-700 bg-ferreteria-100 font-medium text-ferreteria-900 active:bg-ferreteria-200',
    off: 'bg-tarjeta hover:border-ferreteria-600 hover:bg-ferreteria-50 active:bg-ferreteria-100',
  },
  copias: {
    on: 'border-copias-700 bg-copias-100 font-medium text-copias-800 active:bg-copias-200',
    off: 'bg-tarjeta hover:border-copias-600 hover:bg-copias-50 active:bg-copias-100',
  },
} as const

export type ChipTone = keyof typeof TONE

/** Solo los colores del chip (elegido o no), para botones con otra forma. */
export const chipColors = (on: boolean, tone: ChipTone = 'marca') => TONE[tone][on ? 'on' : 'off']

/** Chip de filtro en forma de píldora. */
export const chip = (on: boolean, tone: ChipTone = 'marca') => `min-h-11 rounded-full border px-4 text-sm ${chipColors(on, tone)}`

/** Desplegable con forma de chip, junto a los chips de filtro. */
export const chipSelect = 'min-h-11 rounded-full border bg-tarjeta px-3 text-sm hover:border-marca-600 hover:bg-marca-50'

/** Pestaña segmentada no elegida, sobre el fondo gris del grupo (`bg-relleno-fuerte`): se aclara al pasar el mouse. */
export const segmentIdle = 'text-tinta-3 hover:bg-elegida/60 hover:text-tinta active:bg-elegida'

/** Chip o botón neutro (blanco, sin color de marca): sugerencias, opciones sin elegir. */
export const neutralIdle = 'bg-tarjeta hover:bg-relleno-suave active:bg-relleno'
