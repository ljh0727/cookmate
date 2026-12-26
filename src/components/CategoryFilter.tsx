import { CakeSlice, CookingPot, EggFried, LayoutGrid, Soup, Tag } from 'lucide-react'
import { useLiveQuery } from 'dexie-react-hooks'
import { listCategories } from '../db/repo'

const categoryIcons = new Map([
  ['家常菜', CookingPot], ['早餐', EggFried], ['汤羹', Soup], ['甜点', CakeSlice],
])

export function CategoryFilter({ value, onChange }: { value: string; onChange: (name: string) => void }) {
  const categories = useLiveQuery(() => listCategories(), []) ?? []
  const allLabel = categories.some((item) => item.name === '全部') ? '全部菜谱' : '全部'
  return (
    <div className="no-scrollbar -mx-4 mt-4 flex gap-2 overflow-x-auto px-4 py-1.5 sm:mx-0 sm:flex-wrap sm:px-0" role="group" aria-label="按分类筛选">
      {['', ...categories.map((item) => item.name)].map((name) => {
        const Icon = name ? categoryIcons.get(name) ?? Tag : LayoutGrid
        return (
          <button key={name} className={`chip ${value === name ? 'chip-active' : ''}`} onClick={() => onChange(name)} aria-pressed={value === name}>
            <Icon className="size-4 shrink-0" aria-hidden="true" />
            <span className="max-w-[12rem] truncate">{name || allLabel}</span>
          </button>
        )
      })}
    </div>
  )
}
