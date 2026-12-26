import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ArrowDown, BookOpen, History, Search, Sprout } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { listRecipePage } from '../db/repo'
import { CategoryFilter } from '../components/CategoryFilter'
import { RecipeCard } from '../components/RecipeCard'
import { EmptyState } from '../components/EmptyState'
import noodles from '../noodles.webp'

const PAGE_SIZE = 30

export function HomePage() {
  const [category, setCategory] = useState('')
  const [query, setQuery] = useState('')
  const [visible, setVisible] = useState(PAGE_SIZE)
  const page = useLiveQuery(() => listRecipePage(visible, category), [visible, category])
  const sentinel = useRef<HTMLDivElement>(null)
  const navigate = useNavigate()
  const recipes = page?.recipes
  const total = page?.total ?? 0
  const hasMore = visible < total

  useEffect(() => {
    const target = sentinel.current
    if (!target || !hasMore || !window.IntersectionObserver) return
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        observer.disconnect()
        setVisible((count) => count + PAGE_SIZE)
      }
    }, { rootMargin: '240px' })
    observer.observe(target)
    return () => observer.disconnect()
  }, [recipes, hasMore])

  function submit(event: FormEvent) {
    event.preventDefault()
    const params = new URLSearchParams()
    if (query.trim()) params.set('q', query.trim())
    if (category) params.set('category', category)
    navigate({ pathname: '/search', search: params.toString() })
  }

  return (
    <>
      <section className="hero-panel">
        <img className="hero-dish" src={noodles} alt="" width="1000" height="528" />
        <div className="relative sm:w-[56%]">
          <p className="page-kicker flex items-center gap-2"><Sprout className="size-5" />我的私人菜谱本</p>
          <h1 className="hero-title">今天，<br className="sm:hidden" />想吃点什么？</h1>
          <form onSubmit={submit} className="hero-search" role="search">
            <Search className="ml-3 size-5 shrink-0 text-muted" />
            <input value={query} onChange={(event) => setQuery(event.target.value)} className="min-h-11 min-w-0 flex-1 bg-transparent px-3 text-base text-ink outline-none placeholder:text-muted" placeholder="搜索菜名、食材、标签…" aria-label="搜索菜谱" />
            <button type="submit" className="btn-primary min-h-11 rounded-xl px-4 sm:px-6">搜索</button>
          </form>
        </div>
      </section>
      <section className="mt-7 sm:mt-9">
        <div className="flex items-center justify-between gap-3">
          <h2 className="flex min-w-0 items-center gap-2 font-display text-2xl font-bold sm:text-3xl">
            <BookOpen className="size-6 shrink-0 text-primary" />
            <span className="truncate">{category || '全部菜谱'}</span>
            {page && <span className="rounded-full bg-wash px-2.5 py-0.5 font-sans text-sm font-semibold text-primary">{total}</span>}
          </h2>
          {total > 0 && <span className="flex shrink-0 items-center gap-1.5 text-xs text-muted"><History className="size-4" />最近更新</span>}
        </div>
        <CategoryFilter value={category} onChange={(name) => {
          if (name !== category) {
            setCategory(name)
            setVisible(PAGE_SIZE)
          }
        }} />
        {recipes === undefined ? (
          <div className="recipe-grid" aria-label="正在加载菜谱">
            {[0, 1, 2, 3].map((item) => <div key={item} className="aspect-[4/5] animate-pulse rounded-3xl bg-wash" />)}
          </div>
        ) : recipes.length ? (
          <>
            <div className="recipe-grid">
              {recipes.map((recipe) => <RecipeCard key={recipe.id} recipe={recipe} />)}
            </div>
            {hasMore && <div ref={sentinel} className="flex min-h-24 items-center justify-center">
              <button className="btn-secondary" onClick={() => setVisible((count) => count + PAGE_SIZE)}><ArrowDown className="size-4" />加载更多</button>
            </div>}
          </>
        ) : category ? (
          <div className="py-16 text-center"><h3 className="font-display text-2xl font-bold">这个分类还空着</h3><Link to="/edit/new" className="btn-primary mt-6">记一道菜</Link></div>
        ) : <EmptyState />}
      </section>
    </>
  )
}
