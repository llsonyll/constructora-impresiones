/** Nivel del stock frente al mínimo: en cero o negativo es «agotado»; en el mínimo o debajo, «bajo». */
export function stockLevel(p: { stock: number; min_stock: number }): 'agotado' | 'bajo' | 'normal' {
  return p.stock <= 0 ? 'agotado' : p.stock <= p.min_stock ? 'bajo' : 'normal'
}
