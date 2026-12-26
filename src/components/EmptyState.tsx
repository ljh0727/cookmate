import { Plus, SearchX } from 'lucide-react'
import { Link } from 'react-router-dom'
import { RecipeSketch } from './RecipeSketch'

export function EmptyState({ search = false }: { search?: boolean }) {
  return (
    <section className="mt-5 flex flex-col items-center rounded-3xl border border-dashed border-primary/25 bg-surface/70 px-5 py-8 text-center sm:py-10">
      {search ? <SearchX className="size-12 text-primary" strokeWidth={1.4} /> : <RecipeSketch className="w-32 text-primary" />}
      <h2 className="mt-3 font-display text-xl font-bold sm:text-2xl">{search ? '没有找到相关菜谱' : '从第一道菜开始吧'}</h2>
      <p className="mt-2 text-sm leading-6 text-muted">{search ? '换个关键词，或试试其他分类。' : '写下食材和做法，离线也能随时翻看。'}</p>
      {!search && <Link to="/edit/new" className="btn-primary mt-5"><Plus className="size-5" />记录第一道菜谱</Link>}
    </section>
  )
}
