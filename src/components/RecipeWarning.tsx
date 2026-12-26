import { TriangleAlert } from 'lucide-react'
import type { ReactNode } from 'react'
import type { Recipe } from '../types'
import { exceedsCloudTextLimit, recipeLimitIssues } from '../lib/recipeLimits'

export function TransferNotice({ children }: { children: ReactNode }) {
  return (
    <div className="mt-4 flex items-start gap-2 rounded-2xl border border-accent/40 bg-accent/10 p-4 text-sm leading-6 text-ink" role="status">
      <TriangleAlert className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
      <div>{children}</div>
    </div>
  )
}

export function RecipeWarning({ recipe }: { recipe: Recipe }) {
  const issues = recipeLimitIssues(recipe)
  if (!issues.length && !exceedsCloudTextLimit(recipe)) return null
  return (
    <TransferNotice>
      <p className="font-semibold">{issues.length ? issues.join('、') : '菜谱正文超过云同步大小限制'}</p>
      <p>仍可在本机保存，但云同步可能失败。{issues.length > 0 && '包含这道菜谱的整份 ZIP 将无法导入，请在备份前调整。'}</p>
    </TransferNotice>
  )
}
