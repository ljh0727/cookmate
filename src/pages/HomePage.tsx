import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ArrowDown, ArrowRight, LockKeyhole, Search, Sparkles } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { listCategories, listRecipePage } from '../db/repo'
import { RecipeCard } from '../components/RecipeCard'
import { EmptyState } from '../components/EmptyState'

const PAGE_SIZE = 30

export function HomePage() {
  const [category, setCategory] = useState('全部')
  const [query, setQuery] = useState('')
  const [visible, setVisible] = useState(PAGE_SIZE)
  const page = useLiveQuery(() => listRecipePage(visible, category), [visible, category])
  const categories = useLiveQuery(() => listCategories(), []) ?? []
  const sentinel = useRef<HTMLDivElement>(null)
  const navigate = useNavigate()
  const recipes = page?.recipes
  const total = page?.total ?? 0

  useEffect(() => setVisible(PAGE_SIZE), [category])
  useEffect(() => {
    const target = sentinel.current
    if (!target) return
    const observer = new IntersectionObserver((entries) => {
      if (entries[0].isIntersecting) setVisible((count) => count + PAGE_SIZE)
    }, { rootMargin: '240px' })
    observer.observe(target)
    return () => observer.disconnect()
  }, [recipes])

  function submit(event: FormEvent) {
    event.preventDefault()
    if (query.trim()) navigate(`/search?q=${encodeURIComponent(query.trim())}`)
  }

  return (
    <>
      <section className="hero-panel">
        <div className="hero-orbit hero-orbit-large" aria-hidden="true" />
        <div className="hero-orbit hero-orbit-small" aria-hidden="true" />
        <div className="relative z-10 max-w-2xl">
          <p className="mb-4 flex items-center gap-2 text-sm font-semibold text-on-primary/80"><Sparkles className="size-4" />把日子，慢慢煮成喜欢的味道</p>
          <h1 className="font-display text-4xl font-black leading-[1.18] tracking-tight sm:text-5xl lg:text-6xl">今天，想吃点什么？</h1>
          <p className="mt-5 max-w-lg text-sm leading-7 text-on-primary/80 sm:text-base">记录你的拿手菜，也收藏下一次想尝试的味道。每一页，都只为你保存。</p>
          <form onSubmit={submit} className="hero-search" role="search">
            <Search className="ml-4 size-5 shrink-0 text-muted" />
            <input value={query} onChange={(event) => setQuery(event.target.value)} className="min-h-12 min-w-0 flex-1 bg-transparent px-3 text-base text-ink outline-none placeholder:text-muted/70" placeholder="搜索菜名、食材、标签…" aria-label="搜索菜谱" />
            <button type="submit" className="grid size-12 shrink-0 cursor-pointer place-items-center rounded-2xl bg-accent text-on-primary transition hover:brightness-95 active:scale-95" aria-label="搜索"><ArrowRight className="size-5" /></button>
          </form>
          <p className="mt-4 flex items-center gap-1.5 text-xs text-on-primary/75"><LockKeyhole className="size-3.5" />离线可用 · 独立账号空间 · 可选云同步</p>
        </div>
        <div className="hero-mark" aria-hidden="true">
          <span className="hero-mark-ring" />
          <img src={`${import.meta.env.BASE_URL}icon.svg`} alt="" />
          <span className="hero-mark-caption">RECIPES FOR SLOW DAYS</span>
        </div>
      </section>

      <section className="mt-10">
        <div className="flex items-end justify-between gap-4">
          <div>
            <p className="page-kicker">我的味道档案</p>
            <h2 className="mt-1 font-display text-3xl font-black tracking-tight">{category === '全部' ? '全部菜谱' : category} <span className="ml-1 font-sans text-sm font-normal text-muted">{total}</span></h2>
          </div>
          <Link to="/edit/new" className="hidden items-center gap-2 text-sm font-semibold text-primary sm:flex">写下新味道 <ArrowRight className="size-4" /></Link>
        </div>
        <div className="no-scrollbar -mx-4 mt-5 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0" aria-label="按分类筛选">
          {['全部', ...categories.map((item) => item.name)].map((name) => (
            <button key={name} className={`chip ${category === name ? 'chip-active' : ''}`} onClick={() => setCategory(name)} aria-pressed={category === name}>{name}</button>
          ))}
        </div>

        {recipes === undefined ? (
          <div className="recipe-grid" aria-label="正在加载菜谱">
            {[0, 1, 2, 3].map((item) => <div key={item} className="aspect-[4/5] animate-pulse rounded-3xl bg-wash" />)}
          </div>
        ) : recipes.length ? (
          <>
            <div className="recipe-grid">
              {recipes.map((recipe, index) => <RecipeCard key={recipe.id} recipe={recipe} featured={index === 0 && category === '全部'} />)}
            </div>
            <div ref={sentinel} className="flex min-h-24 items-center justify-center text-sm text-muted">
              {visible < total ? <button className="btn-secondary" onClick={() => setVisible((count) => count + PAGE_SIZE)}><ArrowDown className="size-4" />加载更多</button> : <span className="flex items-center gap-2"><span className="h-px w-8 bg-line" />每一道好味道，都在这里<span className="h-px w-8 bg-line" /></span>}
            </div>
          </>
        ) : category !== '全部' && total === 0 ? (
          <div className="py-20 text-center"><h3 className="font-display text-2xl font-bold">这个分类还空着</h3><p className="mt-2 text-sm text-muted">做一道菜，把这个分类填满吧。</p><Link to="/edit/new" className="btn-primary mt-6">记一道菜</Link></div>
        ) : <EmptyState />}
      </section>
    </>
  )
}
