import JSZip from 'jszip'
import { getAdminRecipes } from '../sync/admin'
import { dataUrlToBlob, downloadBlob } from './utils'

export async function exportAllRecipes(apiUrl: string, token: string, onProgress?: (done: number, total: number) => void) {
  const zip = new JSZip()
  const recipes: unknown[] = []
  let offset = 0
  let total = 0
  do {
    const page = await getAdminRecipes(apiUrl, token, { offset, limit: 20, images: true })
    total = page.total
    for (const recipe of page.recipes) {
      const filenames = recipe.images.map((_, index) => `images/${recipe.id}-${index}.jpg`)
      for (let index = 0; index < recipe.images.length; index += 1) {
        zip.file(filenames[index], await dataUrlToBlob(recipe.images[index]))
      }
      recipes.push({ ...recipe, images: filenames })
    }
    offset = page.nextOffset
    onProgress?.(recipes.length, total)
  } while (offset > 0)

  zip.file('recipes.json', JSON.stringify({ version: 1, exportedAt: Date.now(), recipes, categories: [], tags: [] }, null, 2))
  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } })
  const filename = `cookmate-all-${new Date().toISOString().slice(0, 10)}.zip`
  const file = new File([blob], filename, { type: 'application/zip' })
  if (navigator.share && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: 'CookMate 全量菜谱备份' })
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') throw error
      downloadBlob(blob, filename)
    }
  } else downloadBlob(blob, filename)
  return recipes.length
}
