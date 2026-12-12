import { Clock3, ImagePlus, Star } from 'lucide-react'
import { Link } from 'react-router-dom'
import type { Recipe } from '../types'
import { formatShortDate } from '../lib/utils'
import { tokenizeQuery } from '../lib/query'
import { useObjectUrl } from '../hooks/useObjectUrl'
import { Highlight } from './Highlight'

export function RecipeCard({ recipe, query = '', featured = false }: { recipe: Recipe; query?: string; featured?: boolean }) {
  const image = useObjectUrl(recipe.thumbnails[0] ?? recipe.images[0])
  const terms = tokenizeQuery(query)
  const matches = [...new Set([recipe.category, ...recipe.tags, ...recipe.ingredients.map((item) => item.name)])]
    .filter((field) => field && terms.some((term) => field.toLocaleLowerCase().includes(term)))
  return (
    <Link to={`/recipe/${recipe.id}`} className={`recipe-card group block overflow-hidden rounded-[var(--card-radius)] border border-line/70 bg-surface shadow-card transition duration-200 hover:-translate-y-1 hover:border-primary/35 hover:shadow-float focus-visible:outline-offset-4 ${featured ? 'recipe-card-featured' : ''}`}>
      <div className="recipe-card-image relative aspect-[4/3] overflow-hidden bg-wash">
        {image ? (
          <img src={image} alt={recipe.title} loading="lazy" className="size-full object-cover transition duration-300 group-hover:scale-[1.035]" />
        ) : (
          <div className="flex size-full flex-col items-center justify-center gap-2 text-primary/50">
            <ImagePlus className="size-8" strokeWidth={1.3} />
            <span className="text-xs font-medium">一道好味道</span>
          </div>
        )}
        <div className="absolute inset-x-0 top-0 flex items-start justify-between gap-2 p-3">
          {recipe.category ? <span className="max-w-[75%] truncate rounded-full bg-surface/95 px-3 py-1 text-xs font-semibold text-primary shadow-sm backdrop-blur">{recipe.category}</span> : <span />}
          {recipe.isDefault && <span className="grid size-7 place-items-center rounded-full bg-primary text-on-primary shadow-sm" title="默认菜谱"><Star className="size-3.5" /></span>}
        </div>
        {recipe.conflictOf && <span className="absolute inset-x-3 bottom-3 rounded-xl bg-ink/90 px-3 py-1.5 text-center text-xs font-medium text-surface">已保留冲突副本</span>}
      </div>
      <div className="recipe-card-content p-4 sm:p-5">
        <h2 className="recipe-card-title font-display text-lg font-bold leading-7 sm:text-xl"><Highlight text={recipe.title} query={query} /></h2>
        {matches.length > 0 && <p className="mt-1 truncate text-xs text-muted"><Highlight text={matches.join(' · ')} query={query} /></p>}
        <div className="mt-3 flex items-center justify-between gap-2 border-t border-line/60 pt-3 text-xs text-muted">
          <span className="flex shrink-0 items-center gap-1"><Clock3 className="size-3.5" />{formatShortDate(recipe.updatedAt)}</span>
          <span className="truncate">{recipe.tags.slice(0, 2).join(' · ') || `${recipe.ingredients.length} 种食材`}</span>
        </div>
      </div>
    </Link>
  )
}
