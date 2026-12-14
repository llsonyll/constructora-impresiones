/** RUC: 11 dígitos, prefijo de contribuyente y dígito verificador (módulo 11). Igual que `ruc_valido` en la BD. */
export function rucValido(ruc: string) {
  if (!/^(10|15|16|17|20)\d{9}$/.test(ruc)) return false
  const sum = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2].reduce((s, w, i) => s + w * Number(ruc[i]), 0)
  return (11 - (sum % 11)) % 10 === Number(ruc[10])
}
