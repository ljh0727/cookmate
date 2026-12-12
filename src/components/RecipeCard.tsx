import { Clock3, ImagePlus } from 'lucide-react'
import { Link } from 'react-router-dom'
import type { Recipe } from '../types'
import { formatShortDate } from '../lib/utils'
import { tokenizeQuery } from '../lib/search'
import { useObjectUrl } from '../hooks/useObjectUrl'
import { Highlight } from './Highlight'

export function RecipeCard({ recipe, query = '' }: { recipe: Recipe; query?: string }) {
  const image = useObjectUrl(recipe.thumbnails[0] ?? recipe.images[0])
  const terms = tokenizeQuery(query)
  const matches = [...new Set([recipe.category, ...recipe.tags, ...recipe.ingredients.map((item) => item.name)])]
    .filter((field) => field && terms.some((term) => field.toLocaleLowerCase().includes(term)))
  return (
    <Link to={`/recipe/${recipe.id}`} className="group block overflow-hidden rounded-2xl border border-line/80 bg-surface shadow-card transition duration-200 hover:-translate-y-0.5 hover:shadow-float focus-visible:outline-offset-4">
      <div className="relative aspect-[4/3] overflow-hidden bg-wash">
        {image ? (
          <img src={image} alt={recipe.title} loading="lazy" className="size-full object-cover transition duration-300 group-hover:scale-[1.025]" />
        ) : (
          <div className="flex size-full flex-col items-center justify-center gap-2 text-primary/45">
            <ImagePlus className="size-8" strokeWidth={1.4} />
            <span className="text-xs">一道好味道</span>
          </div>
        )}
        {recipe.category && <span className="absolute left-3 top-3 rounded-full bg-surface/95 px-3 py-1 text-xs font-medium text-primary shadow-sm">{recipe.category}</span>}
      </div>
      <div className="p-4">
        <h2 className="truncate font-display text-xl font-bold"><Highlight text={recipe.title} query={query} /></h2>
        {matches.length > 0 && <p className="mt-1 truncate text-xs text-muted"><Highlight text={matches.join(' · ')} query={query} /></p>}
        <div className="mt-2 flex items-center justify-between gap-2 text-xs text-muted">
          <span className="flex items-center gap-1"><Clock3 className="size-3.5" />{formatShortDate(recipe.updatedAt)}</span>
          <span className="truncate">{recipe.tags.slice(0, 2).join(' · ') || `${recipe.ingredients.length} 种食材`}</span>
        </div>
      </div>
    </Link>
  )
}
