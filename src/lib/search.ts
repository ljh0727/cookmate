import FlexSearch from 'flexsearch'
import { pinyin } from 'pinyin-pro'
import type { Recipe } from '../types'
import { tokenizeQuery } from './query'

const index = new FlexSearch.Index({
  tokenize: 'strict',
  resolution: 9,
  cache: 100,
  encode: (text: string) => text.toLocaleLowerCase().match(/[a-z0-9]+|[\u3400-\u9fff]|[^\s]/g) ?? [],
})
const phoneticIndex = new FlexSearch.Index({
  tokenize: 'forward',
  resolution: 5,
  cache: 100,
  encode: (text: string) => text.toLocaleLowerCase().match(/[a-z0-9]+/g) ?? [],
})
const indexed = new Set<string>()
let activeRecipes: Recipe[] = []

function fieldsFor(recipe: Recipe) {
  return [
    recipe.title,
    recipe.category,
    ...recipe.tags,
    ...recipe.ingredients.map((ingredient) => ingredient.name),
  ]
}

function compactPinyin(value: string) {
  return pinyin(value, { toneType: 'none', type: 'array', nonZh: 'consecutive' })
    .join('')
    .toLocaleLowerCase()
    .replace(/[^a-z0-9]/g, '')
}

function phoneticTextFor(recipe: Recipe) {
  return fieldsFor(recipe).map(compactPinyin).filter(Boolean).join(' ')
}

export function rebuildSearchIndex(recipes: Recipe[]) {
  activeRecipes = recipes.filter((recipe) => !recipe.deletedAt)
  const active = new Set(activeRecipes.map((recipe) => recipe.id))
  indexed.forEach((id) => {
    if (!active.has(id)) {
      index.remove(id)
      phoneticIndex.remove(id)
      indexed.delete(id)
    }
  })
  activeRecipes.forEach((recipe) => {
    const text = fieldsFor(recipe).join(' ')
    const phonetic = phoneticTextFor(recipe)
    if (indexed.has(recipe.id)) {
      index.update(recipe.id, text)
      phoneticIndex.update(recipe.id, phonetic)
    } else {
      index.add(recipe.id, text)
      phoneticIndex.add(recipe.id, phonetic)
    }
    indexed.add(recipe.id)
  })
}

function editDistance(a: string, b: string, maximum: number) {
  if (Math.abs(a.length - b.length) > maximum) return maximum + 1
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index)
  for (let row = 1; row <= a.length; row += 1) {
    const current = [row]
    let rowMinimum = row
    for (let column = 1; column <= b.length; column += 1) {
      current[column] = Math.min(
        current[column - 1] + 1,
        previous[column] + 1,
        previous[column - 1] + (a[row - 1] === b[column - 1] ? 0 : 1),
      )
      rowMinimum = Math.min(rowMinimum, current[column])
    }
    if (rowMinimum > maximum) return maximum + 1
    previous = current
  }
  return previous[b.length]
}

function hasNearWindow(source: string, query: string, maximum: number) {
  if (!source || !query) return false
  if (source.includes(query)) return true
  const minimum = Math.max(1, query.length - maximum)
  const maximumLength = query.length + maximum
  for (let length = minimum; length <= maximumLength; length += 1) {
    for (let start = 0; start + length <= source.length; start += 1) {
      if (editDistance(source.slice(start, start + length), query, maximum) <= maximum) return true
    }
  }
  return false
}

function fuzzyTitleMatches(term: string) {
  const matches = new Set<string>()
  const phoneticTerm = compactPinyin(term)
  const characterLimit = term.length >= 2 ? 1 : 0
  const phoneticLimit = phoneticTerm.length >= 7 ? 2 : phoneticTerm.length >= 4 ? 1 : 0
  if (!characterLimit && !phoneticLimit) return matches
  activeRecipes.forEach((recipe) => {
    const title = recipe.title.toLocaleLowerCase()
    if ((characterLimit && hasNearWindow(title, term, characterLimit)) ||
      (phoneticLimit && hasNearWindow(compactPinyin(recipe.title), phoneticTerm, phoneticLimit))) {
      matches.add(recipe.id)
    }
  })
  return matches
}

export function searchRecipes(query: string) {
  const terms = tokenizeQuery(query)
  const matches = new Set<string>()
  const direct = new Set<string>()
  const fuzzy = new Set<string>()
  if (!terms.length) return { ids: null as Set<string> | null, fuzzy }
  terms.forEach((term) => {
    const exact = new Set(index.search(term, { limit: 10000 }).map(String))
    const phonetic = compactPinyin(term)
    if (phonetic) phoneticIndex.search(phonetic, { limit: 10000 }).forEach((id) => exact.add(String(id)))
    exact.forEach((id) => {
      direct.add(id)
      matches.add(id)
    })
    if (!exact.size) fuzzyTitleMatches(term).forEach((id) => {
      matches.add(id)
      fuzzy.add(id)
    })
  })
  direct.forEach((id) => fuzzy.delete(id))
  return { ids: matches, fuzzy }
}
