import JSZip from 'jszip'
import type { Category, Recipe, Tag } from '../types'
import { exportSnapshot, importSnapshot, setMeta } from '../db/repo'
import { limits } from './recipeLimits'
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

const maximumUncompressedBytes = 1024 * 1024 * 1024
const maximumManifestBytes = 64 * 1024 * 1024
const maximumImageBytes = 30 * 1024 * 1024

function validTimestamp(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 8_640_000_000_000_000
}

async function readZipEntry(entry: JSZip.JSZipObject, maximumBytes: number, onBytes: (bytes: number) => void) {
  const chunks: Uint8Array[] = []
  let size = 0
  await new Promise<void>((resolve, reject) => {
    let settled = false
    const stream = (entry as JSZip.JSZipObject & { internalStream(type: 'uint8array'): JSZip.JSZipStreamHelper<Uint8Array> }).internalStream('uint8array')
    stream.on('data', (chunk) => {
      if (settled) return
      size += chunk.length
      if (size > maximumBytes) {
        settled = true
        stream.pause()
        reject(new Error('备份中的文件超过实际解压大小限制'))
        return
      }
      try {
        onBytes(chunk.length)
        chunks.push(chunk)
      } catch (error) {
        settled = true
        stream.pause()
        reject(error instanceof Error ? error : new Error('备份解压失败'))
      }
    }).on('error', (error) => {
      if (!settled) {
        settled = true
        reject(error)
      }
    }).on('end', () => {
      if (!settled) {
        settled = true
        resolve()
      }
    }).resume()
  })
  return new Blob(chunks)
}

async function normalizeBackupImage(blob: Blob) {
  const bytes = new Uint8Array(await blob.slice(0, 12).arrayBuffer())
  let mime = ''
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) mime = 'image/jpeg'
  else if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) mime = 'image/png'
  else if (bytes.length >= 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) mime = 'image/webp'
  if (!mime) throw new Error('备份中包含无效或不支持的图片')
  return blob.slice(0, blob.size, mime)
}

export async function createBackup() {
  const data = await exportSnapshot()
  const zip = new JSZip()
  const recipes: BackupRecipe[] = data.recipes.map((recipe) => {
    const filenames = recipe.images.map((image, index) => `images/${encodeURIComponent(recipe.id)}-${index}.${imageExtension(image)}`)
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
    typeof recipe.id !== 'string' || !recipe.id.trim() || recipe.id.length > 100 || recipe.id === 'new' ||
    typeof recipe.title !== 'string' || !recipe.title.trim() || recipe.title.length > limits.title ||
    !Array.isArray(recipe.ingredients) || recipe.ingredients.length > limits.ingredients || !Array.isArray(recipe.steps) || recipe.steps.length > limits.steps ||
    !Array.isArray(recipe.tags) || recipe.tags.length > limits.tags || !Array.isArray(recipe.images) ||
    typeof recipe.category !== 'string' || recipe.category.length > limits.label || typeof recipe.note !== 'string' || recipe.note.length > limits.note ||
    !validTimestamp(recipe.createdAt) || !validTimestamp(recipe.updatedAt) ||
    (recipe.deletedAt !== undefined && !validTimestamp(recipe.deletedAt)) ||
    (recipe.revision !== undefined && (!Number.isInteger(recipe.revision) || recipe.revision < 0)) ||
    recipe.images.length > 9 ||
    !recipe.ingredients.every((item) => item && typeof item.name === 'string' && item.name.length <= limits.ingredientText && typeof item.amount === 'string' && item.amount.length <= limits.ingredientText) ||
    !recipe.steps.every((step) => typeof step === 'string' && step.length <= limits.stepText) ||
    !recipe.tags.every((tag) => typeof tag === 'string' && tag.length <= limits.label) ||
    !recipe.images.every((image) => typeof image === 'string' && !!image && image.length <= 1024)
  ) throw new Error(`菜谱“${recipe.title || recipe.id || '未知'}”的数据格式无效或超过限制`)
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
    if (typeof size === 'number' && size > 0) uncompressedSize += size
  })
  if (entries > 90_001 || uncompressedSize > maximumUncompressedBytes) throw new Error('备份解压后的内容过大，无法安全导入')
  const manifest = zip.file('recipes.json')
  if (!manifest) throw new Error('备份中缺少 recipes.json')
  let actualUncompressedSize = 0
  const accountBytes = (bytes: number) => {
    actualUncompressedSize += bytes
    if (actualUncompressedSize > maximumUncompressedBytes) throw new Error('备份实际解压后的内容超过 1GB，无法安全导入')
  }
  let data: BackupFile
  try {
    const manifestBlob = await readZipEntry(manifest, maximumManifestBytes, accountBytes)
    data = JSON.parse(await manifestBlob.text()) as BackupFile
  } catch (error) {
    if (error instanceof Error && error.message.includes('超过')) throw error
    throw new Error('recipes.json 无法解析，请选择有效的 CookMate 备份')
  }
  if (data.version !== 1 || !validTimestamp(data.exportedAt) || !Array.isArray(data.recipes) || data.recipes.length > 10_000) throw new Error('不支持这个备份版本或记录数量超出限制')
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
      const blob = await readZipEntry(image, maximumImageBytes, accountBytes)
      images.push(await normalizeBackupImage(blob))
    }
    const { ...fields } = item
    recipes.push({ ...fields, images, thumbnails: [] })
  }

  if (data.categories.length > 1000 || data.tags.length > 1000) throw new Error('备份中的分类或标签数量超出限制')
  const categoryIds = new Set<string>()
  const categoryNames = new Set<string>()
  const categories = data.categories.map((category) => {
    if (!category || typeof category.id !== 'string' || !category.id || category.id.length > 100 || typeof category.name !== 'string' || !category.name.trim() || category.name.length > limits.label || !Number.isSafeInteger(category.order) || category.order < 0 || categoryIds.has(category.id) || categoryNames.has(category.name)) {
      throw new Error('备份中存在无效或重复的分类')
    }
    categoryIds.add(category.id)
    categoryNames.add(category.name)
    return { id: category.id, name: category.name, order: category.order }
  })
  const tagIds = new Set<string>()
  const tagNames = new Set<string>()
  const tags = data.tags.map((tag) => {
    if (!tag || typeof tag.id !== 'string' || !tag.id || tag.id.length > 100 || typeof tag.name !== 'string' || !tag.name.trim() || tag.name.length > limits.label || tagIds.has(tag.id) || tagNames.has(tag.name)) {
      throw new Error('备份中存在无效或重复的标签')
    }
    tagIds.add(tag.id)
    tagNames.add(tag.name)
    return { id: tag.id, name: tag.name }
  })
  return importSnapshot({ recipes, categories, tags }, onProgress)
}
