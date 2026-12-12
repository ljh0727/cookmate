import { BookOpen, CirclePlus, Home, Search, Settings, ShieldCheck } from 'lucide-react'
import { useLiveQuery } from 'dexie-react-hooks'
import { getSyncSettings } from '../db/repo'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'

const navItems = [
  { to: '/', label: '菜谱', icon: Home },
  { to: '/search', label: '搜索', icon: Search },
  { to: '/guide', label: '安装', icon: BookOpen },
  { to: '/settings', label: '设置', icon: Settings },
]

export function Layout() {
  const location = useLocation()
  const sync = useLiveQuery(() => getSyncSettings(), [])
  const isAdmin = Boolean(sync?.token && sync.username === 'admin')
  const items = isAdmin ? [...navItems.slice(0, 3), { to: '/admin', label: '管理', icon: ShieldCheck }, ...navItems.slice(3)] : navItems
  const isEditor = location.pathname.startsWith('/edit')
  return (
    <div className="min-h-[100dvh]">
      <header className="sticky top-0 z-30 border-b border-line/60 bg-canvas/85 backdrop-blur-xl">
        <div className="mx-auto flex h-[4.5rem] max-w-7xl items-center justify-between gap-3 px-4 sm:px-6">
          <Link to="/" className="flex min-h-11 shrink-0 items-center gap-3" aria-label="CookMate 首页">
            <img src={`${import.meta.env.BASE_URL}icon.svg`} alt="" className="size-11 rounded-[0.9rem] shadow-sm" />
            <span><span className="block font-display text-[1.35rem] font-black leading-none tracking-tight">CookMate</span><span className="mt-1 hidden text-[9px] font-semibold tracking-[0.18em] text-muted lg:block">YOUR QUIET KITCHEN</span></span>
          </Link>
          <nav className="hidden items-center gap-1 rounded-full border border-line/70 bg-surface/65 p-1 md:flex" aria-label="主导航">
            {items.map(({ to, label }) => (
              <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) => `min-h-10 rounded-full px-4 py-2 text-sm font-medium transition duration-200 ${isActive ? 'bg-primary text-on-primary shadow-sm' : 'text-muted hover:bg-wash hover:text-ink'}`}>{label}</NavLink>
            ))}
          </nav>
          {!isEditor ? <Link to="/edit/new" className="btn-primary min-h-11 px-3 sm:px-4"><CirclePlus className="size-4" /><span className="hidden min-[380px]:inline">记一道菜</span><span className="min-[380px]:hidden">新建</span></Link> : <span className="w-[4.75rem] sm:w-28" aria-hidden="true" />}
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-4 pb-32 pt-6 sm:px-6 md:pb-14 md:pt-9">
        <Outlet />
      </main>
      <div className="safe-bottom pointer-events-none fixed inset-x-0 bottom-0 z-30 px-3 md:hidden">
        <nav className="pointer-events-auto mx-auto max-w-md rounded-3xl border border-line/80 bg-surface/95 p-1.5 shadow-float backdrop-blur-xl" aria-label="移动端主导航">
          <div className="grid" style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}>
            {items.map(({ to, label, icon: Icon }) => (
              <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) => `flex min-h-14 flex-col items-center justify-center gap-1 rounded-2xl text-[11px] font-medium transition duration-200 ${isActive ? 'bg-wash text-primary' : 'text-muted'}`}>
                <Icon className="size-5" strokeWidth={isAdmin ? 1.7 : 1.8} />{label}
              </NavLink>
            ))}
          </div>
        </nav>
      </div>
    </div>
  )
}
