import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Search, X } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import { rebuildSearchIndex, searchRecipes } from '../lib/search'
import { useRecipes } from '../hooks/useRecipes'
import { RecipeCard } from '../components/RecipeCard'
import { EmptyState } from '../components/EmptyState'
import { CategoryFilter } from '../components/CategoryFilter'

export function SearchPage() {
  const [params, setParams] = useSearchParams()
  const query = params.get('q') ?? ''
  const category = params.get('category') ?? ''
  const [input, setInput] = useState(query)
  const field = useRef<HTMLInputElement>(null)
  const recipes = useRecipes()
  const [indexed, setIndexed] = useState<typeof recipes>()
  useEffect(() => setInput(query), [query])
  useEffect(() => {
    if (recipes) {
      rebuildSearchIndex(recipes)
      setIndexed(recipes)
    }
  }, [recipes])
  const { results, fuzzyCount } = useMemo(() => {
    if (!indexed) return { results: [], fuzzyCount: 0 }
    const { ids, fuzzy } = searchRecipes(query)
    const results = indexed.filter((recipe) => (!ids || ids.has(recipe.id)) && (!category || recipe.category === category))
    return { results, fuzzyCount: results.filter((recipe) => fuzzy.has(recipe.id)).length }
  }, [indexed, query, category])

  function changeFilter(key: 'q' | 'category', value: string) {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    setParams(next)
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    changeFilter('q', input.trim())
  }

  return (
    <div className="mx-auto max-w-4xl">
      <h1 className="page-title">搜索菜谱</h1>
      <form onSubmit={submit} className="hero-search mt-5 max-w-none" role="search">
        <Search className="ml-3 size-5 shrink-0 text-muted" />
        <input ref={field} className="min-h-11 min-w-0 flex-1 bg-transparent px-3 outline-none placeholder:text-muted" value={input} onChange={(event) => setInput(event.target.value)} placeholder="例如：番茄 鸡蛋" aria-label="搜索关键词" autoFocus={!query} />
        {input && <button type="button" className="icon-button text-muted" aria-label="清空关键词" onClick={() => {
          setInput('')
          if (query) changeFilter('q', '')
          field.current?.focus()
        }}><X className="size-4" /></button>}
        <button className="btn-primary min-h-11 rounded-xl px-4 sm:px-6" type="submit">搜索</button>
      </form>
      <p className="mt-3 text-xs leading-5 text-muted">多个关键词用空格分隔，支持同音字、拼音和常见错字。</p>
      <CategoryFilter value={category} onChange={(name) => changeFilter('category', name)} />
      <div className="mt-6 flex items-center justify-between gap-3 border-b border-line pb-3">
        <h2 className="font-display text-xl font-bold">{query ? `“${query}”的结果` : category || '全部菜谱'}</h2>
        {indexed && <span className="shrink-0 text-sm text-muted" role="status">{results.length} 道</span>}
      </div>
      {fuzzyCount > 0 && <p className="mt-3 rounded-xl bg-wash px-4 py-2 text-sm text-primary" role="status">结果中包含 {fuzzyCount} 道菜名相近的菜谱。</p>}
      {!indexed ? <p className="py-16 text-center text-muted">正在查找…</p> : results.length ? (
        <div className="recipe-grid lg:grid-cols-3">{results.map((recipe) => <RecipeCard key={recipe.id} recipe={recipe} query={query} />)}</div>
      ) : <EmptyState search />}
    </div>
  )
}
