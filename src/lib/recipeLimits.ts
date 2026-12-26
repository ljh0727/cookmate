import type { Recipe } from '../types'

// These are transfer limits, not local storage limits. Keep in sync with Worker validRecipe.
export const limits = {
  title: 80, ingredients: 200, ingredientText: 100, steps: 100, stepText: 5000,
  tags: 20, label: 30, note: 5000, cloudText: 200_000,
}

export function recipeLimitIssues(recipe: Recipe) {
  const issues: string[] = []
  if (recipe.title.length > limits.title) issues.push(`菜名超过 ${limits.title} 字`)
  if (recipe.category.length > limits.label) issues.push(`分类名超过 ${limits.label} 字`)
  if (recipe.tags.length > limits.tags) issues.push(`标签超过 ${limits.tags} 个`)
  if (recipe.tags.some((tag) => tag.length > limits.label)) issues.push(`标签名超过 ${limits.label} 字`)
  if (recipe.ingredients.length > limits.ingredients) issues.push(`食材超过 ${limits.ingredients} 项`)
  const ingredient = recipe.ingredients.findIndex(({ name, amount }) => name.length > limits.ingredientText || amount.length > limits.ingredientText)
  if (ingredient >= 0) issues.push(`第 ${ingredient + 1} 项食材名称或用量超过 ${limits.ingredientText} 字`)
  if (recipe.steps.length > limits.steps) issues.push(`步骤超过 ${limits.steps} 步`)
  const step = recipe.steps.findIndex((value) => value.length > limits.stepText)
  if (step >= 0) issues.push(`第 ${step + 1} 步超过 ${limits.stepText} 字`)
  if (recipe.note.length > limits.note) issues.push(`小记超过 ${limits.note} 字`)
  return issues
}

export function exceedsCloudTextLimit(recipe: Recipe) {
  // Match the sync client's payload without encoding or reading local images.
  const { thumbnails: _thumbnails, pendingSync: _pendingSync, ...fields } = recipe
  return JSON.stringify({ ...fields, images: [] }).length > limits.cloudText
}
