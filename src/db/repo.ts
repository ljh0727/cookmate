import type { CloudRecipe, HiddenDefault, ImportReport, Recipe, SyncSettings, Tag, Category, Draft } from '../types'
import { limits, recipeLimitIssues } from '../lib/recipeLimits'
import { createThumbnail } from '../lib/images'
import { createId, dataUrlToBlob } from '../lib/utils'
import { DEFAULT_SYNC_API_URL } from '../config'
import { activeAccount, databaseFor, db, setActiveAccount, type CookMateDatabase } from './database'

const DEFAULT_CATEGORIES = ['家常菜', '早餐', '汤羹', '甜点']

async function withThumbnails(recipe: Recipe): Promise<Recipe> {
  const thumbnails = await Promise.all(
    recipe.images.map((image, index) => recipe.thumbnails[index] ?? createThumbnail(image)),
  )
  return { ...recipe, thumbnails }
}

export async function initializeDatabase(database: CookMateDatabase = db) {
  await database.transaction('rw', database.meta, database.categories, async () => {
    if (await database.meta.get('initialized')) return
    await database.categories.bulkAdd(
      DEFAULT_CATEGORIES.map((name, order) => ({ id: createId(), name, order })),
    )
    await database.meta.put({ key: 'initialized', value: Date.now() })
  })
}

export async function activateAccount(settings: SyncSettings) {
  const email = settings.email.trim().toLowerCase()
  if (activeAccount() === email) {
    await setMeta('syncSettings', { ...settings, email })
    return false
  }

  const target = databaseFor(email)
  await initializeDatabase(target)
  if (!activeAccount() && !(await target.meta.get('accountInitialized'))) {
    const legacySettings = await getSyncSettings()
    if (!legacySettings.email || legacySettings.email === email) {
      const [recipes, categories, tags, drafts, hiddenDefaults, meta] = await Promise.all([
        db.recipes.toArray(), db.categories.toArray(), db.tags.toArray(), db.drafts.toArray(),
        db.hiddenDefaults.toArray(),
        db.meta.filter((entry) => ['theme', 'guideSeen', 'lastBackupAt'].includes(entry.key)).toArray(),
      ])
      await target.transaction('rw', [target.recipes, target.categories, target.tags, target.drafts, target.hiddenDefaults, target.meta], async () => {
        await target.categories.clear()
        await target.recipes.bulkPut(recipes)
        await target.categories.bulkPut(categories)
        await target.tags.bulkPut(tags)
        await target.drafts.bulkPut(drafts)
        await target.hiddenDefaults.bulkPut(hiddenDefaults)
        await target.meta.bulkPut(meta)
      })
    }
  }
  await target.meta.put({ key: 'accountInitialized', value: Date.now() })
  await target.meta.put({ key: 'guideSeen', value: true })
  await target.meta.put({ key: 'syncSettings', value: { ...settings, email } })
  setActiveAccount(email)
  return true
}

export async function listRecipes() {
  const recipes = await db.recipes.filter((recipe) => !recipe.deletedAt && !recipe.defaultHiddenAt).toArray()
  return recipes.sort((a, b) => b.updatedAt - a.updatedAt)
}

export async function listRecipePage(limit: number, category = '') {
  const query = db.recipes.orderBy('updatedAt').reverse()
    .filter((recipe) => !recipe.deletedAt && !recipe.defaultHiddenAt && (!category || recipe.category === category))
  // Dexie applies limit in place. Keep the count independent of the visible page.
  const [recipes, total] = await Promise.all([query.clone().limit(limit).toArray(), query.count()])
  return { recipes, total }
}

export async function getRecipe(id: string) {
  const recipe = await db.recipes.get(id)
  if (!recipe || recipe.deletedAt || recipe.defaultHiddenAt) return undefined
  return recipe
}

export function normalizeRecipeFields(input: Recipe) {
  return {
    ...input,
    title: input.title.trim(),
    category: input.category.trim(),
    ingredients: input.ingredients.filter((item) => item.name.trim() || item.amount.trim()),
    steps: input.steps.map((step) => step.trim()).filter(Boolean),
  }
}

export async function saveRecipe(input: Recipe) {
  const normalized = normalizeRecipeFields(input)
  const { title } = normalized
  if (!title) throw new Error('请填写菜谱名称')
  if (input.images.length > 9) throw new Error('每道菜谱最多保存 9 张图片')
  const now = Date.now()
  const id = input.id === 'new' ? createId() : input.id
  const existing = await db.recipes.get(id)
  const existingRevision = existing?.revision ?? 0
  const hasConflict = Boolean(existing && !input.isDefault && (input.revision ?? 0) !== existingRevision)
  const recipe = await withThumbnails({
    ...normalized,
    id: hasConflict ? createId() : id,
    title: hasConflict ? `${title.slice(0, 68)}（冲突副本）` : title,
    createdAt: hasConflict ? now : existing?.createdAt ?? input.createdAt ?? now,
    updatedAt: now,
    deletedAt: undefined,
    revision: hasConflict ? 0 : existingRevision,
    pendingSync: !input.isDefault,
    conflictOf: hasConflict ? id : input.conflictOf,
  })
  await db.recipes.put(recipe)
  await db.drafts.delete(input.id)
  if (recipe.id !== input.id) await db.drafts.delete(recipe.id)
  window.dispatchEvent(new Event('cookmate:change'))
  return recipe
}

export async function deleteRecipe(id: string) {
  const recipe = await db.recipes.get(id)
  if (!recipe) return
  const now = Date.now()
  if (recipe.isDefault) {
    await db.transaction('rw', db.recipes, db.hiddenDefaults, async () => {
      await db.recipes.put({ ...recipe, defaultHiddenAt: now })
      await db.hiddenDefaults.put({ id, hiddenAt: now })
    })
  } else await db.recipes.put({ ...recipe, isDefault: false, deletedAt: now, updatedAt: now, pendingSync: true })
  await db.drafts.delete(id)
  window.dispatchEvent(new Event('cookmate:change'))
}

export async function clearAllRecipes() {
  const now = Date.now()
  await db.transaction('rw', db.recipes, db.drafts, db.hiddenDefaults, async () => {
    await db.recipes.filter((recipe) => !recipe.isDefault).modify({ deletedAt: now, updatedAt: now, pendingSync: true })
    const defaults = await db.recipes.filter((recipe) => Boolean(recipe.isDefault)).toArray()
    await db.recipes.filter((recipe) => Boolean(recipe.isDefault)).modify({ defaultHiddenAt: now })
    await db.hiddenDefaults.bulkPut(defaults.map((recipe) => ({ id: recipe.id, hiddenAt: now })))
    await db.drafts.clear()
  })
  window.dispatchEvent(new Event('cookmate:change'))
}

export async function listCategories() {
  return db.categories.orderBy('order').toArray()
}

export async function listTags() {
  const tags = await db.tags.toArray()
  return tags.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'))
}

export async function addCategory(name: string) {
  const trimmed = name.trim()
  if (!trimmed) throw new Error('请输入分类名称')
  if (await db.categories.where('name').equals(trimmed).first()) throw new Error('这个分类已存在')
  const categories = await db.categories.toArray()
  const order = categories.reduce((maximum, category) => Math.max(maximum, category.order + 1), 0)
  await db.categories.add({ id: createId(), name: trimmed, order })
}

export async function renameCategory(id: string, name: string) {
  const category = await db.categories.get(id)
  const trimmed = name.trim()
  if (!category || !trimmed) throw new Error('请输入分类名称')
  const duplicate = await db.categories.where('name').equals(trimmed).first()
  if (duplicate && duplicate.id !== id) throw new Error('这个分类已存在')
  const now = Date.now()
  await db.transaction('rw', db.categories, db.recipes, async () => {
    await db.categories.put({ ...category, name: trimmed })
    await db.recipes.where('category').equals(category.name).and((recipe) => !recipe.isDefault).modify({ category: trimmed, updatedAt: now, pendingSync: true })
  })
  window.dispatchEvent(new Event('cookmate:change'))
}

export async function deleteCategory(id: string) {
  const category = await db.categories.get(id)
  if (!category) return
  const now = Date.now()
  await db.transaction('rw', db.categories, db.recipes, async () => {
    await db.categories.delete(id)
    await db.recipes.where('category').equals(category.name).and((recipe) => !recipe.isDefault).modify({ category: '', updatedAt: now, pendingSync: true })
  })
  window.dispatchEvent(new Event('cookmate:change'))
}

export async function addTag(name: string) {
  const trimmed = name.trim()
  if (!trimmed) throw new Error('请输入标签名称')
  if (await db.tags.where('name').equals(trimmed).first()) throw new Error('这个标签已存在')
  await db.tags.add({ id: createId(), name: trimmed })
}

export async function renameTag(id: string, name: string) {
  const tag = await db.tags.get(id)
  const trimmed = name.trim()
  if (!tag || !trimmed) throw new Error('请输入标签名称')
  const duplicate = await db.tags.where('name').equals(trimmed).first()
  if (duplicate && duplicate.id !== id) throw new Error('这个标签已存在')
  const now = Date.now()
  await db.transaction('rw', db.tags, db.recipes, async () => {
    await db.tags.put({ ...tag, name: trimmed })
    await db.recipes.filter((recipe) => !recipe.isDefault && recipe.tags.includes(tag.name)).modify((recipe) => {
      recipe.tags = recipe.tags.map((item) => item === tag.name ? trimmed : item)
      recipe.updatedAt = now
      recipe.pendingSync = true
    })
  })
  window.dispatchEvent(new Event('cookmate:change'))
}

export async function deleteTag(id: string) {
  const tag = await db.tags.get(id)
  if (!tag) return
  const now = Date.now()
  await db.transaction('rw', db.tags, db.recipes, async () => {
    await db.tags.delete(id)
    await db.recipes.filter((recipe) => !recipe.isDefault && recipe.tags.includes(tag.name)).modify((recipe) => {
      recipe.tags = recipe.tags.filter((item) => item !== tag.name)
      recipe.updatedAt = now
      recipe.pendingSync = true
    })
  })
  window.dispatchEvent(new Event('cookmate:change'))
}

export async function getMeta<T>(key: string, fallback: T): Promise<T> {
  const entry = await db.meta.get(key)
  return entry === undefined ? fallback : entry.value as T
}

export async function setMeta(key: string, value: unknown) {
  await db.meta.put({ key, value })
}

export async function getSyncSettings(): Promise<SyncSettings> {
  return getMeta<SyncSettings>('syncSettings', {
    enabled: false,
    apiUrl: import.meta.env.VITE_API_BASE_URL || DEFAULT_SYNC_API_URL,
    username: '',
    email: '',
    token: '',
  })
}

export async function saveDraft(recipe: Recipe) {
  await db.drafts.put({ id: recipe.id, recipe, updatedAt: Date.now() })
}

export async function getDraft(id: string): Promise<Draft | undefined> {
  return db.drafts.get(id)
}

export async function deleteDraft(id: string) {
  await db.drafts.delete(id)
}

export async function getStats() {
  const [recipes, categories, tags] = await Promise.all([listRecipes(), listCategories(), listTags()])
  const incompatible = recipes.filter((recipe) => !recipe.isDefault && recipeLimitIssues(recipe).length > 0)
  const longLabels = [...categories, ...tags].some(({ name }) => name.length > limits.label)
  const images = recipes.reduce((total, recipe) => total + recipe.images.length, 0)
  const bytes = recipes.reduce(
    (total, recipe) => total + recipe.images.reduce((sum, image) => sum + image.size, 0),
    0,
  )
  return {
    recipes: recipes.length, images, bytes, longLabels,
    incompatibleCount: incompatible.length,
    firstIncompatibleTitle: incompatible[0]?.title,
  }
}

export async function getSyncPendingCount() {
  return db.recipes.filter((recipe) => Boolean(recipe.pendingSync) && !recipe.isDefault).count()
}

export async function exportSnapshot() {
  const [recipes, categories, tags] = await Promise.all([
    db.recipes.filter((recipe) => !recipe.deletedAt && !recipe.isDefault).toArray(),
    db.categories.toArray(),
    db.tags.toArray(),
  ])
  return { recipes, categories, tags }
}

export type BackupSnapshot = Awaited<ReturnType<typeof exportSnapshot>>

export async function importSnapshot(
  imported: BackupSnapshot,
  onProgress?: (current: number, total: number) => void,
): Promise<ImportReport> {
  const snapshot = {
    recipes: await db.recipes.toArray(),
    categories: await db.categories.toArray(),
    tags: await db.tags.toArray(),
  }
  const existing = new Map(snapshot.recipes.map((recipe) => [recipe.id, recipe]))
  const report: ImportReport = { added: 0, updated: 0, skipped: 0, images: 0 }
  const merged: Recipe[] = []

  for (let index = 0; index < imported.recipes.length; index += 1) {
    const recipe = imported.recipes[index]
    const current = existing.get(recipe.id)
    if (!current || current.deletedAt || recipe.updatedAt > current.updatedAt) {
      merged.push(await withThumbnails({
        ...recipe,
        updatedAt: current?.deletedAt ? Date.now() : recipe.updatedAt,
        thumbnails: [],
        deletedAt: undefined,
        revision: current?.deletedAt ? 0 : recipe.revision ?? current?.revision ?? 0,
        pendingSync: true,
        isDefault: false,
        defaultHiddenAt: undefined,
      }))
      if (current) report.updated += 1
      else report.added += 1
      report.images += recipe.images.length
    } else report.skipped += 1
    onProgress?.(index + 1, imported.recipes.length)
  }

  try {
    await db.transaction('rw', db.recipes, db.categories, db.tags, async () => {
      await db.recipes.bulkPut(merged)
      const categoryNames = new Set((await db.categories.toArray()).map((category) => category.name))
      const categories = imported.categories.filter((category) => !categoryNames.has(category.name))
      await db.categories.bulkPut(categories)
      const tagNames = new Set((await db.tags.toArray()).map((tag) => tag.name))
      await db.tags.bulkPut(imported.tags.filter((tag) => !tagNames.has(tag.name)))
    })
  } catch (error) {
    await db.transaction('rw', db.recipes, db.categories, db.tags, async () => {
      await db.recipes.clear()
      await db.categories.clear()
      await db.tags.clear()
      await db.recipes.bulkPut(snapshot.recipes)
      await db.categories.bulkPut(snapshot.categories)
      await db.tags.bulkPut(snapshot.tags)
    })
    throw error
  }
  window.dispatchEvent(new Event('cookmate:change'))
  return report
}

export async function recipesForPush() {
  return db.recipes.filter((recipe) => Boolean(recipe.pendingSync) && !recipe.isDefault).toArray()
}

export async function markRecipeSynced(id: string, updatedAt: number, revision: number) {
  const recipe = await db.recipes.get(id)
  if (!recipe || recipe.updatedAt !== updatedAt) return
  await db.recipes.put({ ...recipe, pendingSync: false, revision })
}

export async function applyRemoteRecipe(cloud: CloudRecipe, images: Blob[]) {
  const local = await db.recipes.get(cloud.id)
  const remoteRevision = cloud.revision ?? 0
  const localRevision = local?.revision ?? 0
  const hasRemoteConflict = Boolean(local?.pendingSync && remoteRevision > localRevision)
  if (local && !hasRemoteConflict) {
    if (remoteRevision && localRevision && remoteRevision <= localRevision) return false
    if (local.updatedAt >= cloud.updatedAt) return false
  }
  if (local && hasRemoteConflict) {
    const conflict = await withThumbnails({
      ...local,
      id: createId(),
      title: `${local.title.slice(0, 68)}（冲突副本）`,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      deletedAt: undefined,
      isDefault: false,
      defaultSourceId: undefined,
      defaultSourceOwner: undefined,
      defaultHiddenAt: undefined,
      revision: 0,
      pendingSync: true,
      conflictOf: local.id,
    })
    await db.recipes.put(conflict)
  }
  const recipe: Recipe = {
    ...cloud,
    images,
    thumbnails: [],
    pendingSync: false,
  }
  const complete = cloud.deletedAt ? recipe : await withThumbnails(recipe)
  await db.recipes.put(complete)
  return true
}

export async function listHiddenDefaults() {
  return db.hiddenDefaults.toArray()
}

export async function syncDefaults(
  defaults: CloudRecipe[],
  serverHidden: HiddenDefault[],
  serverResetAt: number,
  defaultIds?: string[],
) {
  const localResetAt = await getMeta('restoreDefaultsAt', 0)
  let localHidden = await db.hiddenDefaults.toArray()
  if (serverResetAt > localResetAt) {
    await db.hiddenDefaults.clear()
    await setMeta('restoreDefaultsAt', serverResetAt)
    localHidden = []
  } else if (localResetAt > serverResetAt) localHidden = []
  const hiddenAt = new Map<string, number>()
  ;[...localHidden, ...serverHidden].forEach((item) => hiddenAt.set(item.id, Math.max(item.hiddenAt, hiddenAt.get(item.id) ?? 0)))
  if (defaultIds) {
    const incomingIds = new Set(defaultIds)
    await db.recipes.filter((recipe) => Boolean(recipe.isDefault) && !incomingIds.has(recipe.id)).delete()
  }
  await db.recipes.filter((recipe) => Boolean(recipe.isDefault) && hiddenAt.has(recipe.id)).modify((recipe) => {
    recipe.defaultHiddenAt = hiddenAt.get(recipe.id)
  })

  const settings = await getSyncSettings()
  for (const cloud of defaults) {
    if (hiddenAt.has(cloud.id)) continue
    if (cloud.defaultSourceId && (!cloud.defaultSourceOwner || cloud.defaultSourceOwner === settings.email)) {
      const original = await db.recipes.get(cloud.defaultSourceId)
      if (original && !original.isDefault && !original.deletedAt) {
        await db.recipes.delete(cloud.id)
        continue
      }
    }
    const existing = await db.recipes.get(cloud.id)
    if (existing?.isDefault && existing.updatedAt === cloud.updatedAt && !existing.defaultHiddenAt) continue
    const images = await Promise.all(cloud.images.map(dataUrlToBlob))
    await db.recipes.put(await withThumbnails({
      ...cloud,
      images,
      thumbnails: [],
      isDefault: true,
      deletedAt: undefined,
      defaultHiddenAt: undefined,
      pendingSync: false,
    }))
  }
}

export async function restoreDefaults() {
  const now = Date.now()
  await db.hiddenDefaults.clear()
  await db.recipes.filter((recipe) => Boolean(recipe.isDefault)).modify({ defaultHiddenAt: undefined })
  await setMeta('restoreDefaultsAt', now)
  window.dispatchEvent(new Event('cookmate:change'))
}

export async function resetAccountData() {
  const now = Date.now()
  await db.transaction('rw', db.recipes, db.drafts, db.hiddenDefaults, db.meta, async () => {
    await db.recipes.filter((recipe) => !recipe.isDefault).modify({ deletedAt: now, updatedAt: now, pendingSync: true })
    await db.recipes.filter((recipe) => Boolean(recipe.isDefault)).delete()
    await db.drafts.clear()
    await db.hiddenDefaults.clear()
    await db.meta.put({ key: 'accountResetAt', value: now })
    await db.meta.put({ key: 'restoreDefaultsAt', value: now })
  })
  window.dispatchEvent(new Event('cookmate:change'))
}

export async function copyDefaultRecipe(recipe: Recipe) {
  const copy = await saveRecipe({
    ...recipe,
    id: createId(),
    createdAt: Date.now(),
    updatedAt: Date.now(),
    deletedAt: undefined,
    isDefault: false,
    defaultSourceId: recipe.id,
    defaultSourceOwner: recipe.defaultSourceOwner,
    defaultHiddenAt: undefined,
    revision: 0,
    pendingSync: true,
  })
  const now = Date.now()
  await db.hiddenDefaults.put({ id: recipe.id, hiddenAt: now })
  await db.recipes.put({ ...recipe, defaultHiddenAt: now })
  window.dispatchEvent(new Event('cookmate:change'))
  return copy
}

export async function finishAccountReset() {
  await db.recipes.filter((recipe) => !recipe.isDefault).delete()
}

export async function allMeta() {
  return db.meta.toArray()
}

export type { Category, Tag }
