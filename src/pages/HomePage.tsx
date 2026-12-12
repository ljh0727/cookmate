import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { ArrowDown, ArrowRight, LockKeyhole, Search, Sparkles } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { listCategories } from '../db/repo'
import { useRecipes } from '../hooks/useRecipes'
import { RecipeCard } from '../components/RecipeCard'
import { EmptyState } from '../components/EmptyState'

const PAGE_SIZE = 30

export function HomePage() {
  const recipes = useRecipes()
  const categories = useLiveQuery(() => listCategories(), []) ?? []
  const [category, setCategory] = useState('全部')
  const [query, setQuery] = useState('')
  const [visible, setVisible] = useState(PAGE_SIZE)
  const sentinel = useRef<HTMLDivElement>(null)
  const navigate = useNavigate()

  const filtered = useMemo(() => (recipes ?? []).filter((recipe) => category === '全部' || recipe.category === category), [recipes, category])
  useEffect(() => setVisible(PAGE_SIZE), [category])
  useEffect(() => {
    const target = sentinel.current
    if (!target) return
    const observer = new IntersectionObserver((entries) => {
      if (entries[0].isIntersecting) setVisible((count) => count + PAGE_SIZE)
    }, { rootMargin: '300px' })
    observer.observe(target)
    return () => observer.disconnect()
  }, [])

  function submit(event: FormEvent) {
    event.preventDefault()
    if (query.trim()) navigate(`/search?q=${encodeURIComponent(query.trim())}`)
  }

  return (
    <>
      <section className="relative overflow-hidden rounded-3xl bg-primary px-6 py-8 text-surface sm:px-10 sm:py-12">
        <div className="absolute -right-12 -top-20 size-64 rounded-full border border-white/10" aria-hidden="true" />
        <div className="absolute -right-4 -top-8 size-40 rounded-full border border-white/10" aria-hidden="true" />
        <div className="relative max-w-2xl">
          <p className="mb-3 flex items-center gap-2 text-sm font-medium text-surface/80"><Sparkles className="size-4" />把日子，慢慢煮成喜欢的味道</p>
          <h1 className="font-display text-3xl font-black leading-tight sm:text-5xl">今天，想吃点什么？</h1>
          <p className="mt-3 max-w-lg text-sm leading-6 text-surface/80 sm:text-base">记录你的拿手菜，也收藏下一次想尝试的味道。所有内容都安静地保存在这台设备里。</p>
          <form onSubmit={submit} className="mt-6 flex max-w-xl items-center rounded-2xl bg-surface p-1.5 shadow-float" role="search">
            <Search className="ml-3 size-5 shrink-0 text-muted" />
            <input value={query} onChange={(event) => setQuery(event.target.value)} className="min-h-11 min-w-0 flex-1 bg-transparent px-3 text-base text-ink outline-none placeholder:text-muted/70" placeholder="搜索菜名、食材、标签…" aria-label="搜索菜谱" />
            <button type="submit" className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-xl bg-accent text-on-primary transition hover:brightness-95 active:scale-95" aria-label="搜索"><ArrowRight className="size-5" /></button>
          </form>
        </div>
      </section>

      <section className="mt-8">
        <div className="flex items-end justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-primary">我的味道档案</p>
            <h2 className="mt-1 font-display text-2xl font-bold sm:text-3xl">全部菜谱 <span className="ml-1 font-sans text-sm font-normal text-muted">{recipes?.length ?? 0}</span></h2>
          </div>
          <span className="hidden items-center gap-1.5 text-xs text-muted sm:flex"><LockKeyhole className="size-3.5" />离线可用 · 本地保存</span>
        </div>
        <div className="no-scrollbar -mx-4 mt-5 flex gap-2 overflow-x-auto px-4 pb-1 sm:-mx-0 sm:flex-wrap sm:px-0" aria-label="按分类筛选">
          {['全部', ...categories.map((item) => item.name)].map((name) => (
            <button key={name} className={`chip ${category === name ? 'chip-active' : ''}`} onClick={() => setCategory(name)} aria-pressed={category === name}>{name}</button>
          ))}
        </div>

        {recipes === undefined ? (
          <div className="grid grid-cols-2 gap-4 pt-5 sm:grid-cols-3 lg:grid-cols-4" aria-label="正在加载菜谱">
            {[0, 1, 2, 3].map((item) => <div key={item} className="aspect-[4/5] animate-pulse rounded-2xl bg-wash" />)}
          </div>
        ) : filtered.length ? (
          <>
            <div className="grid grid-cols-2 gap-3 pt-5 sm:grid-cols-3 sm:gap-5 lg:grid-cols-4">
              {filtered.slice(0, visible).map((recipe) => <RecipeCard key={recipe.id} recipe={recipe} />)}
            </div>
            <div ref={sentinel} className="flex min-h-20 items-center justify-center text-sm text-muted">
              {visible < filtered.length ? <button className="btn-secondary" onClick={() => setVisible((count) => count + PAGE_SIZE)}><ArrowDown className="size-4" />加载更多</button> : <span>每一道好味道，都在这里</span>}
            </div>
          </>
        ) : category !== '全部' && recipes.length ? (
          <div className="py-16 text-center"><p className="font-display text-2xl font-bold">这个分类还空着</p><p className="mt-2 text-sm text-muted">做一道菜，把这个分类填满吧。</p><Link to="/edit/new" className="btn-primary mt-6">记一道菜</Link></div>
        ) : <EmptyState />}
      </section>
    </>
  )
}
