import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Search } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { listCategories } from '../db/repo'
import { rebuildSearchIndex, searchRecipes } from '../lib/search'
import { useRecipes } from '../hooks/useRecipes'
import { RecipeCard } from '../components/RecipeCard'
import { EmptyState } from '../components/EmptyState'

export function SearchPage() {
  const [params, setParams] = useSearchParams()
  const query = params.get('q') ?? ''
  const category = params.get('category') ?? '全部'
  const [input, setInput] = useState(query)
  const recipes = useRecipes()
  const categories = useLiveQuery(() => listCategories(), []) ?? []
  const [indexVersion, setIndexVersion] = useState(0)
  useEffect(() => {
    if (recipes) {
      rebuildSearchIndex(recipes)
      setIndexVersion((version) => version + 1)
    }
  }, [recipes])
  const results = useMemo(() => {
    const matches = searchRecipes(query).ids
    return (recipes ?? []).filter((recipe) => (!matches || matches.has(recipe.id)) && (category === '全部' || recipe.category === category))
  }, [recipes, query, category, indexVersion])
  const fuzzyCount = useMemo(() => {
    const fuzzy = searchRecipes(query).fuzzy
    return results.filter((recipe) => fuzzy.has(recipe.id)).length
  }, [results, query])

  function submit(event: FormEvent) {
    event.preventDefault()
    const next = new URLSearchParams(params)
    if (input.trim()) next.set('q', input.trim())
    else next.delete('q')
    setParams(next)
  }

  function selectCategory(name: string) {
    const next = new URLSearchParams(params)
    if (name === '全部') next.delete('category')
    else next.set('category', name)
    setParams(next)
  }

  return (
    <div className="mx-auto max-w-4xl">
      <p className="text-sm font-medium text-primary">翻一翻，记忆中的味道</p>
      <h1 className="mt-1 font-display text-3xl font-black sm:text-4xl">搜索菜谱</h1>
      <form onSubmit={submit} className="mt-6 flex gap-2" role="search">
        <label className="relative flex-1">
          <Search className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-muted" />
          <input className="field pl-12" value={input} onChange={(event) => setInput(event.target.value)} placeholder="例如：番茄 鸡蛋" aria-label="搜索关键词" autoFocus />
        </label>
        <button className="btn-primary" type="submit">搜索</button>
      </form>
      <p className="mt-2 text-xs text-muted">多个关键词用空格分隔，支持同音字、拼音和常见错字。</p>
      {fuzzyCount > 0 && <p className="mt-3 rounded-xl bg-wash px-4 py-2 text-sm text-primary" role="status">没有找到完全相同的文字，已为你包含 {fuzzyCount} 道相近菜名。</p>}
      <div className="no-scrollbar -mx-4 mt-5 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0" aria-label="搜索分类筛选">
        {['全部', ...categories.map((item) => item.name)].map((name) => <button key={name} className={`chip ${category === name ? 'chip-active' : ''}`} onClick={() => selectCategory(name)} aria-pressed={category === name}>{name}</button>)}
      </div>
      <div className="mt-6 flex items-center justify-between border-b border-line pb-3">
        <h2 className="font-display text-xl font-bold">{query ? `“${query}”的结果` : '全部菜谱'}</h2>
        <span className="text-sm text-muted">{results.length} 道</span>
      </div>
      {recipes === undefined ? <p className="py-16 text-center text-muted">正在查找…</p> : results.length ? (
        <div className="grid grid-cols-2 gap-3 pt-5 sm:grid-cols-3 sm:gap-5">{results.map((recipe) => <RecipeCard key={recipe.id} recipe={recipe} query={query} />)}</div>
      ) : <EmptyState search />}
    </div>
  )
}
