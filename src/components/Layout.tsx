import { BookOpen, Plus, Search, Settings, ShieldCheck, Smartphone } from 'lucide-react'
import { useLiveQuery } from 'dexie-react-hooks'
import { getSyncSettings } from '../db/repo'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'

const navItems = [
  { to: '/', label: '菜谱', icon: BookOpen },
  { to: '/search', label: '搜索', icon: Search },
  { to: '/guide', label: '安装', icon: Smartphone },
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
      <header className="sticky top-0 z-30 border-b border-line/60 bg-surface/90 backdrop-blur-xl">
        <div className="mx-auto flex h-16 sm:h-[4.5rem] max-w-7xl items-center justify-between gap-3 px-4 sm:px-6">
          <Link to="/" className="flex min-h-11 shrink-0 items-center gap-3" aria-label="CookMate 首页">
            <img src={`${import.meta.env.BASE_URL}icon.svg`} alt="" className="size-10 rounded-[0.9rem] sm:size-11" />
            <span className="font-display text-2xl font-bold tracking-tight text-primary sm:text-[1.7rem]">CookMate</span>
          </Link>
          <nav className="hidden items-center gap-1 lg:gap-3 md:flex" aria-label="主导航">
            {items.map(({ to, label, icon: Icon }) => (
              <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) => `flex min-h-11 items-center gap-2 rounded-full px-3 py-2 text-sm font-semibold lg:px-5 transition duration-200 ${isActive ? 'bg-wash text-primary' : 'text-muted hover:bg-wash hover:text-ink'}`}><Icon className="size-[18px]" aria-hidden="true" />{label}</NavLink>
            ))}
          </nav>
          {!isEditor ? <Link to="/edit/new" className="btn-primary min-h-11 px-3 sm:px-4"><Plus className="size-5" /><span className="hidden min-[380px]:inline">记一道菜</span><span className="min-[380px]:hidden">新建</span></Link> : <span className="w-[4.75rem] sm:w-28" aria-hidden="true" />}
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-4 pb-32 pt-4 sm:px-6 md:pb-14 md:pt-7">
        <Outlet />
      </main>
      <div className="safe-bottom pointer-events-none fixed inset-x-0 bottom-0 z-30 px-3 md:hidden">
        <nav className="pointer-events-auto mx-auto max-w-md rounded-3xl border border-line/80 bg-surface/95 p-1.5 shadow-float backdrop-blur-xl" aria-label="移动端主导航">
          <div className="grid" style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}>
            {items.map(({ to, label, icon: Icon }) => (
              <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) => `flex min-h-14 flex-col items-center justify-center gap-1 rounded-2xl text-[11px] font-medium transition duration-200 ${isActive ? 'bg-wash text-primary' : 'text-muted'}`}>
                <Icon className="size-5" strokeWidth={1.8} aria-hidden="true" />{label}
              </NavLink>
            ))}
          </div>
        </nav>
      </div>
    </div>
  )
}
