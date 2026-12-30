import { useSyncExternalStore } from 'react'

export type Tema = 'claro' | 'oscuro'

/** Preferencia de este equipo. El script de index.html lee la misma clave antes del primer dibujo. */
export const TEMA_KEY = 'pos.tema'

/** Color de la barra del navegador o del sistema: el del fondo de la app (`--color-fondo`). */
export const COLOR_BARRA: Record<Tema, string> = { claro: '#fafaf9', oscuro: '#191614' }

/** Lo guardado en el equipo → tema. Sin dato o con un valor desconocido, Claro (no se sigue al sistema operativo). */
export const leerTema = (guardado: string | null): Tema => (guardado === 'oscuro' ? 'oscuro' : 'claro')

const oyentes = new Set<() => void>()
const actual = (): Tema => (document.documentElement.dataset.theme === 'dark' ? 'oscuro' : 'claro')

function aplicar(tema: Tema) {
  if (tema === 'oscuro') document.documentElement.dataset.theme = 'dark'
  else delete document.documentElement.dataset.theme
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', COLOR_BARRA[tema])
  oyentes.forEach(f => f())
}

export function cambiarTema(tema: Tema) {
  try { localStorage.setItem(TEMA_KEY, tema) } catch { /* sin almacenamiento: dura hasta recargar */ }
  aplicar(tema)
}

// Otra pestaña de este equipo cambió el tema.
const alGuardar = (e: StorageEvent) => { if (e.key === TEMA_KEY) aplicar(leerTema(e.newValue)) }

function suscribir(f: () => void) {
  if (!oyentes.size) window.addEventListener('storage', alGuardar)
  oyentes.add(f)
  return () => { oyentes.delete(f); if (!oyentes.size) window.removeEventListener('storage', alGuardar) }
}

/** Tema a la vista. La fuente es `<html data-theme>`, que index.html ya dejó puesto. */
export const useTema = () => useSyncExternalStore(suscribir, actual)
