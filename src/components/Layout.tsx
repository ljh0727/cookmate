import { BookOpen, ChefHat, CirclePlus, Home, Search, Settings, ShieldCheck } from 'lucide-react'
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
      <header className="sticky top-0 z-30 border-b border-line/70 bg-canvas/90 backdrop-blur-lg">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link to="/" className="flex min-h-11 items-center gap-2.5" aria-label="CookMate 首页">
            <span className="grid size-9 place-items-center rounded-xl bg-primary text-surface"><ChefHat className="size-5" /></span>
            <span className="font-display text-xl font-black tracking-tight">CookMate</span>
          </Link>
          <nav className="hidden items-center gap-1 md:flex" aria-label="主导航">
            {items.map(({ to, label }) => (
              <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) => `rounded-lg px-4 py-2 text-sm font-medium transition ${isActive ? 'bg-wash text-primary' : 'text-muted hover:text-ink'}`}>{label}</NavLink>
            ))}
          </nav>
          {!isEditor && <Link to="/edit/new" className="btn-primary min-h-10 rounded-lg px-3 text-sm sm:px-4"><CirclePlus className="size-4" /><span className="hidden min-[380px]:inline">记一道菜</span><span className="min-[380px]:hidden">新建</span></Link>}
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 pb-28 pt-6 sm:px-6 md:pb-12 md:pt-8">
        <Outlet />
      </main>
      <nav className="safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 px-3 pt-2 backdrop-blur-lg md:hidden" aria-label="移动端主导航">
        <div className="mx-auto grid max-w-md" style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}>
          {items.map(({ to, label, icon: Icon }) => (
            <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) => `flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-lg text-[11px] font-medium ${isActive ? 'text-primary' : 'text-muted'}`}>
              <Icon className="size-5" strokeWidth={1.8} />{label}
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  )
}
