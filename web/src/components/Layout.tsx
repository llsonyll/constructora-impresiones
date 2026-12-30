import { useState } from 'react'
import { Link, Outlet, useLocation } from 'react-router-dom'
import ErrorBoundary from '@/components/ErrorBoundary'
import { CalendarClock, CalendarDays, ChartColumn, ChevronsUpDown, Ellipsis, FileDown, FileText, History, LogOut, MapPin, Package, Printer, ShoppingCart, SquareKanban, Truck, Wallet, type LucideIcon } from 'lucide-react'
import { Toaster } from 'sonner'
import { useTema } from '@/lib/tema'
import Sheet from '@/components/Sheet'
import TemaToggle from '@/components/TemaToggle'
import { useAuth } from '@/features/auth/AuthProvider'
import { useAgendaAlerts } from '@/features/agenda/api'
import { useBoardAlerts } from '@/features/board/api'
import { cn } from '@/lib/utils'
import type { Role } from '@/types/domain'

interface Section { to: string; label: string; icon: LucideIcon; roles: Role[] }

const SECTIONS: Section[] = [
  { to: '/ventas', label: 'Vender', icon: ShoppingCart, roles: ['admin', 'cajero'] },
  { to: '/hoy', label: 'Hoy', icon: CalendarDays, roles: ['admin', 'cajero'] },
  { to: '/caja', label: 'Caja', icon: Wallet, roles: ['admin', 'cajero'] },
  { to: '/reportes', label: 'Reportes', icon: ChartColumn, roles: ['admin'] },
  { to: '/inventario', label: 'Inventario', icon: Package, roles: ['admin', 'almacen'] },
  { to: '/inventario/ubicaciones', label: 'Ubicaciones', icon: MapPin, roles: ['admin', 'cajero', 'almacen'] },
  { to: '/proveedores', label: 'Proveedores', icon: Truck, roles: ['admin', 'almacen'] },
  { to: '/documentos', label: 'Documentos', icon: FileText, roles: ['admin', 'cajero'] },
  { to: '/tablero', label: 'Tablero', icon: SquareKanban, roles: ['admin', 'cajero', 'almacen'] },
  { to: '/agenda', label: 'Agenda', icon: CalendarClock, roles: ['admin', 'cajero', 'almacen'] },
  { to: '/actividad', label: 'Actividad', icon: History, roles: ['admin'] },
  { to: '/ticketera', label: 'Ticketera', icon: Printer, roles: ['admin'] },
  { to: '/descargas-sol', label: 'Descargas SOL', icon: FileDown, roles: ['admin'] },
]

/** Pestañas inferiores del celular: lo de todos los días de cada rol. El resto va en "Más". */
const TABS: Record<Role, string[]> = {
  cajero: ['/ventas', '/hoy', '/caja'],
  almacen: ['/inventario', '/inventario/ubicaciones', '/proveedores'],
  admin: ['/ventas', '/inventario', '/reportes'],
}

// Pantallas de una tarea con su propia barra de acciones abajo: ahí no van las pestañas.
const FOCUSED = [/^\/inventario\/(conteo|precios)/, /^\/proveedores\/ordenes\//]

/** Sección a la que pertenece la ruta: la de prefijo más largo (/inventario/precios → Inventario). */
const sectionOf = (path: string, list: Section[]) => list
  .filter(s => path === s.to || path.startsWith(`${s.to}/`))
  .sort((a, b) => b.to.length - a.to.length)[0]

const TOAST_OFFSET = {
  bottom: 'calc(5rem + var(--nav-h, 0px) + env(safe-area-inset-bottom))',
  top: 'calc(1rem + var(--header-h) + env(safe-area-inset-top))',
}

const ROLE_LABEL: Record<Role, string> = { admin: 'Administrador', cajero: 'Caja', almacen: 'Almacén' }

export default function Layout() {
  const tema = useTema()
  const { profile, signOut } = useAuth()
  const { pathname } = useLocation()
  const [moreOpen, setMoreOpen] = useState(false)
  const [confirmOut, setConfirmOut] = useState(false)
  const mine = SECTIONS.filter(s => profile && s.roles.includes(profile.role))
  const tabs = profile ? TABS[profile.role].map(to => mine.find(s => s.to === to)!).filter(Boolean) : []
  const more = mine.filter(s => !tabs.includes(s))
  const current = sectionOf(pathname, mine)
  const showTabs = !FOCUSED.some(r => r.test(pathname))
  const closeMore = () => { setMoreOpen(false); setConfirmOut(false) }
  // Avisos del menú. Agenda: vencidos y de hoy sin marcar. Tablero: lo abierto asignado a mí (rojo si hay urgente o vencido).
  const agenda = useAgendaAlerts(!!profile)
  const board = useBoardAlerts(!!profile)
  const alerts: Record<string, { count: number; red: boolean }> = {
    '/agenda': { count: agenda.overdue.length + agenda.today.length, red: agenda.overdue.length > 0 },
    '/tablero': board,
  }
  const badge = (to: string, className?: string) => {
    const a = alerts[to]
    return a && a.count > 0 && (
      <span className={cn('ml-1 inline-grid min-w-5 place-items-center rounded-full px-1 text-[11px] font-semibold leading-5 text-white',
                          a.red ? 'bg-rojo-solido' : 'bg-marca-solido', className)}
            aria-label={`${a.count} pendientes`}>{a.count}</span>
    )
  }
  // Punto en "Más" del celular si alguna sección de ahí tiene aviso.
  const moreAlerts = more.map(s => alerts[s.to]).filter(a => a && a.count > 0)

  return (
    // --nav-h: alto de las pestañas inferiores; las barras flotantes (bottom-safe-*) se ponen encima.
    // print: solo el contenido (p. ej. una cotización), sin barras ni fondo.
    <div className={cn('min-h-dvh bg-fondo print:min-h-0 print:bg-tarjeta', showTabs && '[--nav-h:3.5rem] md:[--nav-h:0px]')}>
      {/* Celular: sin barra superior; solo una franja del color del fondo detrás de la hora y el notch. */}
      <div aria-hidden className="sticky top-0 z-10 h-[env(safe-area-inset-top)] bg-fondo md:hidden print:hidden" />

      {/* Escritorio: barra lateral. En tablet solo íconos (el POS necesita el ancho); desde lg, con nombres. */}
      <aside className="fixed inset-y-0 left-0 z-30 flex w-[var(--side-w)] flex-col border-r bg-tarjeta pt-safe text-tinta-2 max-md:hidden print:hidden">
        <div className="flex h-14 shrink-0 items-center justify-center font-bold text-marca-800 lg:justify-start lg:px-4" title="La Constructora">
          <span className="lg:hidden">LC</span><span className="max-lg:hidden">La Constructora</span>
        </div>
        <nav aria-label="Secciones" className="flex-1 space-y-0.5 overflow-y-auto px-2">
          {mine.map(s => {
            const active = current === s
            return (
              <Link key={s.to} to={s.to} aria-current={active ? 'page' : undefined} title={s.label}
                    className={cn('relative flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm max-lg:justify-center',
                                  active ? 'bg-marca-100 font-semibold text-marca-800' : 'hover:bg-relleno hover:text-tinta')}>
                <s.icon className="size-5 shrink-0" strokeWidth={active ? 2.25 : 1.75} />
                <span className="flex-1 max-lg:sr-only">{s.label}</span>
                {badge(s.to, 'max-lg:absolute max-lg:top-0.5 max-lg:right-0.5')}
              </Link>
            )
          })}
        </nav>
        <div className="p-2">
          {/* Menú de la cuenta: popover nativo (se cierra con Esc o tocando fuera). Las opciones nuevas van aquí. */}
          <button {...{ popovertarget: 'menu-cuenta' }} title={profile?.full_name} aria-label={`Cuenta de ${profile?.full_name ?? ''}`}
                  className="flex min-h-11 w-full items-center gap-2.5 rounded-lg px-2 text-left text-sm text-tinta-suave hover:bg-relleno hover:text-tinta max-lg:justify-center">
            <span aria-hidden className="grid size-7 shrink-0 place-items-center rounded-full bg-relleno-fuerte text-xs font-semibold text-tinta-2">{profile?.full_name?.trim()[0]?.toUpperCase()}</span>
            <span className="min-w-0 flex-1 truncate max-lg:hidden">{profile?.full_name}</span>
            <ChevronsUpDown aria-hidden className="size-4 shrink-0 max-lg:hidden" />
          </button>
          <div id="menu-cuenta" {...{ popover: 'auto' }}
               className="fixed inset-auto bottom-16 left-2 m-0 w-60 rounded-xl border bg-elevada p-1.5 text-sm text-tinta-2 shadow-lg">
            <div className="px-2.5 pt-1.5 pb-2">
              <div className="truncate font-medium text-tinta">{profile?.full_name}</div>
              <div className="text-xs text-tinta-suave">{profile && ROLE_LABEL[profile.role]}</div>
            </div>
            <div className="flex items-center gap-2 border-t py-1.5 pl-2.5">
              <span className="flex-1">Tema</span>
              <TemaToggle compacto />
            </div>
            <button onClick={() => signOut()} className="flex min-h-11 w-full items-center gap-2.5 rounded-b-lg border-t px-2.5 hover:bg-relleno hover:text-tinta">
              <LogOut className="size-4" />Salir
            </button>
          </div>
        </div>
      </aside>

      <div className="pb-[var(--nav-h,0px)] md:pl-[var(--side-w)] print:p-0">
        <ErrorBoundary
          key={pathname}
          fallback={(error, reset) => (
            <div className="flex flex-col items-center gap-4 p-10 text-center">
              <p className="font-semibold text-tinta-2">Esta pantalla tuvo un error inesperado.</p>
              {import.meta.env.DEV && (
                <pre className="max-w-full overflow-auto rounded-lg bg-stone-800 p-3 text-left text-xs text-stone-100">
                  {error.message}
                </pre>
              )}
              <div className="flex gap-3">
                <button onClick={reset} className="rounded-lg border px-4 py-2 text-sm">
                  Reintentar
                </button>
                <a href="#/" className="rounded-lg bg-marca-solido-2 px-4 py-2 text-sm font-medium text-white">
                  Ir al inicio
                </a>
              </div>
            </div>
          )}
        >
          <Outlet />
        </ErrorBoundary>
      </div>

      {showTabs && (
        <nav aria-label="Secciones" className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-4 border-t bg-tarjeta px-safe-3 pb-[env(safe-area-inset-bottom)] md:hidden print:hidden">
          {tabs.map(t => {
            const active = current === t
            return (
              <Link key={t.to} to={t.to} aria-current={active ? 'page' : undefined}
                    className={cn('flex min-h-14 flex-col items-center justify-center gap-0.5 text-[11px]', active ? 'font-semibold text-marca-800' : 'text-tinta-suave')}>
                <span className={cn('grid h-7 w-12 place-items-center rounded-full', active && 'bg-marca-100')}><t.icon className="size-5.5" strokeWidth={active ? 2.25 : 1.75} /></span>{t.label}
              </Link>
            )
          })}
          <button onClick={() => setMoreOpen(true)} aria-haspopup="dialog"
                  className={cn('flex min-h-14 flex-col items-center justify-center gap-0.5 text-[11px]',
                                current && more.includes(current) ? 'font-semibold text-marca-800' : 'text-tinta-suave')}>
            <span className={cn('relative grid h-7 w-12 place-items-center rounded-full', current && more.includes(current) && 'bg-marca-100')}>
              <Ellipsis className="size-5.5" />
              {moreAlerts.length > 0 && (
                <span aria-hidden className={cn('absolute right-2 top-0 size-2.5 rounded-full ring-2 ring-tarjeta', moreAlerts.some(a => a.red) ? 'bg-rojo-solido' : 'bg-marca-solido')} />
              )}
            </span>Más
          </button>
        </nav>
      )}

      {moreOpen && (
        <Sheet onClose={closeMore} label="Más secciones" className="space-y-3 sm:max-w-sm">
          <div className="pt-1">
            <div className="font-semibold">{profile?.full_name}</div>
            <div className="text-sm text-tinta-suave">{profile && ROLE_LABEL[profile.role]}</div>
          </div>
          <ul className="divide-y rounded-xl border">
            {more.map(s => (
              <li key={s.to}>
                <Link to={s.to} replace onClick={closeMore} className="flex min-h-12 items-center gap-3 px-3">
                  <s.icon className="size-5 text-tinta-suave" /><span className="flex-1">{s.label}</span>{badge(s.to)}
                </Link>
              </li>
            ))}
          </ul>
          <div className="flex items-center gap-3 pl-3">
            <span className="flex-1">Tema</span><TemaToggle />
          </div>
          {confirmOut ? (
            <div className="grid grid-cols-2 gap-2">
              <button onClick={() => setConfirmOut(false)} className="min-h-12 rounded-lg border">Cancelar</button>
              <button onClick={() => signOut()} className="min-h-12 rounded-lg bg-rojo-solido font-medium text-white">Sí, salir</button>
            </div>
          ) : (
            <button onClick={() => setConfirmOut(true)} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-lg border text-rojo-700">
              <LogOut className="size-5" />Cerrar sesión
            </button>
          )}
        </Sheet>
      )}

      {/* Avisos abajo, sobre la barra del ticket y las pestañas: no tapan el buscador. */}
      <Toaster theme={tema === 'oscuro' ? 'dark' : 'light'} position="bottom-center" richColors toastOptions={{ duration: 2500 }}
               offset={TOAST_OFFSET} mobileOffset={TOAST_OFFSET} />
    </div>
  )
}
