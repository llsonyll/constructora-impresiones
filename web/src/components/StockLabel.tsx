import { ArrowDown, CircleX } from 'lucide-react'
import { stockLevel } from '@/lib/stockLevel'
import { cn } from '@/lib/utils'
import type { Product } from '@/types/domain'

/** Stock con su nivel: normal, bajo (negrita y flecha) o agotado (rojo). El ícono evita depender solo del color. */
export default function StockLabel({ product: p, className }: {
  product: Pick<Product, 'stock' | 'min_stock' | 'unit'>; className?: string
}) {
  const level = stockLevel(p)
  return (
    <span className={cn(level === 'agotado' ? 'font-semibold text-red-700' : level === 'bajo' && 'font-semibold text-stone-900', className)}>
      {level === 'agotado' && <CircleX aria-label="Agotado" className="mr-0.5 inline size-[1em] align-[-0.1em]" />}
      {level === 'bajo' && <ArrowDown aria-label="Stock bajo" className="mr-0.5 inline size-[1em] align-[-0.1em]" />}
      {p.stock} {p.unit}
    </span>
  )
}
