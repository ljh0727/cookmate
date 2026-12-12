import JSZip from 'jszip'
import { cloudBackupTables, downloadCloudBackupTable, getAdminRecipes } from '../sync/admin'
import { dataUrlToBlob, downloadBlob } from './utils'
import { imageExtension } from './images'

export async function exportAllRecipes(apiUrl: string, token: string, onProgress?: (done: number, total: number) => void) {
  const zip = new JSZip()
  const recipes: unknown[] = []
  let offset = 0
  let total = 0
  do {
    const page = await getAdminRecipes(apiUrl, token, { offset, limit: 20, images: true })
    total = page.total
    for (const recipe of page.recipes) {
      const filenames: string[] = []
      for (let index = 0; index < recipe.images.length; index += 1) {
        const image = await dataUrlToBlob(recipe.images[index])
        filenames.push(`images/${encodeURIComponent(recipe.ownerEmail)}-${encodeURIComponent(recipe.id)}-${index}.${imageExtension(image)}`)
        zip.file(filenames[index], image)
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

export async function exportCloudBackup(apiUrl: string, token: string) {
  const zip = new JSZip()
  const exportedAt = Date.now()
  const manifestParts: BlobPart[] = [`{"format":"cookmate-d1","version":3,"exportedAt":${exportedAt},"tables":{`]
  let rowCount = 0
  for (const table of cloudBackupTables) {
    if (table !== cloudBackupTables[0]) manifestParts.push(',')
    manifestParts.push(`${JSON.stringify(table)}:[`)
    let offset = 0
    let firstRow = true
    do {
      const page = await downloadCloudBackupTable(apiUrl, token, table, offset, table === cloudBackupTables[0] && offset === 0)
      for (const row of page.rows) {
        if (!firstRow) manifestParts.push(',')
        manifestParts.push(JSON.stringify(row))
        firstRow = false
        rowCount += 1
      }
      if (page.nextOffset > 0 && page.nextOffset <= offset) throw new Error(`备份表 ${table} 的分页未能推进`)
      offset = page.nextOffset
    } while (offset > 0)
    manifestParts.push(']')
  }
  manifestParts.push('}}')
  zip.file('cookmate-d1.json', new Blob(manifestParts, { type: 'application/json' }))
  zip.file('备份说明.txt', 'CookMate 完整云端备份\n\n此文件包含账号哈希、菜谱、图片、默认库、注册申请、系统设置、令牌撤销记录和审计日志。请离线妥善保存，不要公开分享。恢复前请先核对 format、version 和 exportedAt，并在维护窗口中操作。\n')
  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } })
  downloadBlob(blob, `cookmate-d1-${new Date().toISOString().slice(0, 10)}.zip`)
  return rowCount
}
