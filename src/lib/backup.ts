import JSZip from 'jszip'
import type { Category, Recipe, Tag } from '../types'
import { exportSnapshot, importSnapshot, setMeta } from '../db/repo'
import { imageExtension } from './images'
import { downloadBlob } from './utils'

interface BackupRecipe extends Omit<Recipe, 'images' | 'thumbnails'> {
  images: string[]
}

interface BackupFile {
  version: number
  exportedAt: number
  recipes: BackupRecipe[]
  categories: Category[]
  tags: Tag[]
}

export async function createBackup() {
  const data = await exportSnapshot()
  const zip = new JSZip()
  const recipes: BackupRecipe[] = data.recipes.map((recipe) => {
    const filenames = recipe.images.map((image, index) => `images/${recipe.id}-${index}.${imageExtension(image)}`)
    recipe.images.forEach((image, index) => zip.file(filenames[index], image))
    const { thumbnails: _thumbnails, images: _images, ...fields } = recipe
    return { ...fields, images: filenames }
  })
  const content: BackupFile = {
    version: 1,
    exportedAt: Date.now(),
    recipes,
    categories: data.categories,
    tags: data.tags,
  }
  zip.file('recipes.json', JSON.stringify(content, null, 2))
  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } })
  const filename = `cookmate-${new Date().toISOString().slice(0, 10)}.zip`
  const file = new File([blob], filename, { type: 'application/zip' })

  if (navigator.share && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: 'CookMate 菜谱备份' })
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') throw error
      downloadBlob(blob, filename)
    }
  } else {
    downloadBlob(blob, filename)
  }
  await setMeta('lastBackupAt', Date.now())
}

function assertRecipe(value: unknown): asserts value is BackupRecipe {
  if (!value || typeof value !== 'object') throw new Error('备份中存在无效菜谱')
  const recipe = value as Partial<BackupRecipe>
  if (
    typeof recipe.id !== 'string' || !recipe.id ||
    typeof recipe.title !== 'string' || !recipe.title.trim() ||
    !Array.isArray(recipe.ingredients) || !Array.isArray(recipe.steps) ||
    !Array.isArray(recipe.tags) || !Array.isArray(recipe.images) ||
    typeof recipe.category !== 'string' || typeof recipe.note !== 'string' ||
    !Number.isFinite(recipe.createdAt) || !Number.isFinite(recipe.updatedAt) ||
    recipe.images.length > 9 ||
    !recipe.ingredients.every((item) => item && typeof item.name === 'string' && typeof item.amount === 'string') ||
    !recipe.steps.every((step) => typeof step === 'string') ||
    !recipe.tags.every((tag) => typeof tag === 'string') ||
    !recipe.images.every((image) => typeof image === 'string')
  ) throw new Error(`菜谱“${recipe.title || recipe.id || '未知'}”的数据格式不完整`)
}

export async function readBackup(file: File, onProgress?: (current: number, total: number) => void) {
  if (file.size > 500 * 1024 * 1024) throw new Error('备份文件超过 500MB，无法导入')
  const zip = await JSZip.loadAsync(file)
  let uncompressedSize = 0
  let entries = 0
  zip.forEach((_path, entry) => {
    if (entry.dir) return
    entries += 1
    const size = (entry as unknown as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize
    if (size) uncompressedSize += size
  })
  if (entries > 20_000 || uncompressedSize > 1024 * 1024 * 1024) throw new Error('备份解压后的内容过大，无法安全导入')
  const manifest = zip.file('recipes.json')
  if (!manifest) throw new Error('备份中缺少 recipes.json')
  let data: BackupFile
  try {
    data = JSON.parse(await manifest.async('string')) as BackupFile
  } catch {
    throw new Error('recipes.json 无法解析，请选择有效的 CookMate 备份')
  }
  if (data.version !== 1 || !Array.isArray(data.recipes) || data.recipes.length > 10_000) throw new Error('不支持这个备份版本或记录数量超出限制')
  if (!Array.isArray(data.categories) || !Array.isArray(data.tags)) throw new Error('备份中的分类或标签无效')

  const ids = new Set<string>()
  const recipes: Recipe[] = []
  for (const item of data.recipes) {
    assertRecipe(item)
    if (ids.has(item.id)) throw new Error(`备份中存在重复的菜谱 ID：${item.id}`)
    ids.add(item.id)
    const images: Blob[] = []
    for (const filename of item.images) {
      const image = zip.file(filename)
      if (!image) throw new Error(`菜谱“${item.title}”缺少图片 ${filename}`)
      images.push(await image.async('blob').then((blob) => blob.slice(0, blob.size, blob.type || 'image/jpeg')))
    }
    const { ...fields } = item
    recipes.push({ ...fields, images, thumbnails: [] })
  }

  if (data.categories.length > 1000 || data.tags.length > 1000) throw new Error('备份中的分类或标签数量超出限制')

  const categories = data.categories.map((category) => {
    if (!category || typeof category.id !== 'string' || typeof category.name !== 'string' || !Number.isFinite(category.order)) {
      throw new Error('备份中存在无效分类')
    }
    return category
  })
  const tags = data.tags.map((tag) => {
    if (!tag || typeof tag.id !== 'string' || typeof tag.name !== 'string') throw new Error('备份中存在无效标签')
    return tag
  })
  return importSnapshot({ recipes, categories, tags }, onProgress)
}
