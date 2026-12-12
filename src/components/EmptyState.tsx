import { CirclePlus, SearchX, Utensils } from 'lucide-react'
import { Link } from 'react-router-dom'

export function EmptyState({ search = false }: { search?: boolean }) {
  return (
    <section className="mx-auto flex max-w-sm flex-col items-center py-16 text-center sm:py-24">
      <div className="relative grid size-28 place-items-center rounded-full bg-wash text-primary">
        <span className="absolute inset-3 rounded-full border border-dashed border-primary/25" />
        {search ? <SearchX className="size-11" strokeWidth={1.25} /> : <Utensils className="size-11" strokeWidth={1.25} />}
      </div>
      <h2 className="mt-6 font-display text-2xl font-bold">{search ? '没有找到这道味道' : '从第一道菜开始吧'}</h2>
      <p className="mt-2 text-sm leading-6 text-muted">{search ? '试试其他食材、标签或分类，多个关键词会合并搜索。' : '写下配料和步骤，添一张成品照片。没有网络时，也能随时翻开它。'}</p>
      {!search && <Link to="/edit/new" className="btn-primary mt-6"><CirclePlus className="size-5" />记录第一道菜谱</Link>}
    </section>
  )
}
