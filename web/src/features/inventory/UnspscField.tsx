import { useEffect, useRef, useState } from 'react'
import { normalize } from '@/lib/search'
import rawData from '@/data/catalogo25.json'

interface Entry { c: string; d: string }
const catalog = rawData as Entry[]

interface Props {
  value: string | null
  onChange: (code: string | null) => void
}

export default function UnspscField({ value, onChange }: Props) {
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])

  const selected = value ? catalog.find(e => e.c === value) : null
  const isDirectCode = /^\d{8}$/.test(query.trim())

  const results = query.trim().length >= 2
    ? catalog.filter(e =>
        normalize(e.d).includes(normalize(query)) || e.c.includes(query.replace(/\D/g, ''))
      ).slice(0, 12)
    : []

  function pick(code: string) {
    onChange(code)
    setQuery('')
    setOpen(false)
  }

  function clear() {
    onChange(null)
    setQuery('')
  }

  const inputCls = 'min-h-11 w-full rounded border px-2 py-2 text-base sm:text-sm'

  return (
    <div ref={ref} className="relative">
      {selected && !open ? (
        <div className="flex min-h-11 items-center gap-2 rounded border px-2">
          <code className="shrink-0 font-mono text-sm text-stone-600">{selected.c}</code>
          <span className="min-w-0 flex-1 truncate text-sm">{selected.d}</span>
          <button type="button" onClick={clear}
                  className="shrink-0 text-stone-400 hover:text-stone-700" aria-label="Quitar código">✕</button>
        </div>
      ) : (
        <input
          className={inputCls}
          placeholder="Buscar por nombre o ingresar código de 8 dígitos"
          value={query}
          onChange={e => { setQuery(e.target.value); setOpen(true) }}
          onFocus={() => setOpen(true)}
          onKeyDown={e => { if (e.key === 'Escape') { setOpen(false); if (!value) setQuery('') } }}
        />
      )}

      {open && (results.length > 0 || isDirectCode) && (
        <ul className="absolute z-20 mt-0.5 max-h-52 w-full overflow-y-auto rounded border bg-white shadow-md">
          {isDirectCode && !catalog.find(e => e.c === query.trim()) && (
            <li>
              <button type="button" onClick={() => pick(query.trim())}
                      className="w-full px-3 py-2 text-left text-sm hover:bg-amber-50">
                <code className="font-mono">{query.trim()}</code>
                <span className="ml-2 text-xs text-stone-500">Código directo (no está en este catálogo)</span>
              </button>
            </li>
          )}
          {results.map(e => (
            <li key={e.c}>
              <button type="button" onClick={() => pick(e.c)}
                      className="w-full px-3 py-2 text-left text-sm hover:bg-amber-50">
                <code className="mr-2 font-mono text-stone-500">{e.c}</code>{e.d}
              </button>
            </li>
          ))}
        </ul>
      )}

      {open && query.trim().length >= 2 && results.length === 0 && !isDirectCode && (
        <p className="absolute z-20 mt-0.5 w-full rounded border bg-white px-3 py-2 text-sm text-stone-500 shadow-md">
          Sin resultados. Ingresa el código de 8 dígitos directamente.
        </p>
      )}
    </div>
  )
}
