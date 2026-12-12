import { lazy, Suspense, useEffect } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { registerSW } from 'virtual:pwa-register'
import { getMeta, initializeDatabase } from './db/repo'
import { Layout } from './components/Layout'
import { HomePage } from './pages/HomePage'
import { RecipePage } from './pages/RecipePage'
import { EditPage } from './pages/EditPage'
import { GuidePage } from './pages/GuidePage'
import { SettingsPage } from './pages/SettingsPage'
import { NotFoundPage } from './pages/NotFoundPage'
import { startSyncEngine } from './sync/client'

const SearchPage = lazy(() => import('./pages/SearchPage').then((module) => ({ default: module.SearchPage })))
const AdminPage = lazy(() => import('./pages/AdminPage').then((module) => ({ default: module.AdminPage })))

function AppRoutes() {
  const location = useLocation()
  const guideSeen = useLiveQuery(() => getMeta('guideSeen', false), [])
  const theme = useLiveQuery(() => getMeta('theme', 'forest'), [])
  const density = useLiveQuery(() => getMeta('density', 'comfortable'), [])
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' })
  }, [location.pathname])
  useEffect(() => {
    document.documentElement.dataset.density = density
  }, [density])
  useEffect(() => {
    if (!theme) return
    document.documentElement.dataset.theme = theme
    const frame = requestAnimationFrame(() => {
      const color = getComputedStyle(document.documentElement).getPropertyValue('--canvas').trim()
      const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
      if (meta && color) meta.content = `oklch(${color})`
    })
    return () => cancelAnimationFrame(frame)
  }, [theme])

  if (guideSeen === undefined) return <div className="grid min-h-[100dvh] place-items-center text-muted">正在打开你的菜谱本…</div>
  if (!guideSeen && location.pathname !== '/guide' && !location.state?.guideCompleted) return <Navigate to="/guide?first=1" replace />
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<HomePage />} />
        <Route path="search" element={<Suspense fallback={<div className="py-24 text-center text-muted">正在准备中文搜索…</div>}><SearchPage /></Suspense>} />
        <Route path="recipe/:id" element={<RecipePage />} />
        <Route path="edit/:id" element={<EditPage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="admin" element={<Suspense fallback={<div className="py-24 text-center text-muted">正在打开管理后台…</div>}><AdminPage /></Suspense>} />
        <Route path="guide" element={<GuidePage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  )
}

export default function App() {
  useEffect(() => {
    void initializeDatabase()
    registerSW({ immediate: true })
    return startSyncEngine()
  }, [])
  return <BrowserRouter basename={import.meta.env.BASE_URL}><AppRoutes /></BrowserRouter>
}
