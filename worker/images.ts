interface ImageEnv {
  DB: D1Database
}

interface BinaryImageRow {
  image_data: string
  image_hash: string | null
  mime: string | null
  data: number[] | null
}

interface ParsedImage {
  bytes: Uint8Array
  mime: string
  hash: string
}

function detectImageMime(bytes: Uint8Array) {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg'
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) return 'image/png'
  if (bytes.length >= 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return 'image/webp'
  throw new Error('图片内容不是有效的 JPEG、PNG 或 WebP')
}

function encodeBase64(bytes: Uint8Array) {
  let binary = ''
  for (let offset = 0; offset < bytes.length; offset += 32768) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 32768))
  }
  return btoa(binary)
}

async function parseImage(value: string): Promise<ParsedImage> {
  const match = /^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(value)
  if (!match) throw new Error('图片编码无效')
  const binary = atob(match[2])
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0))
  const declaredMime = match[1] === 'image/jpg' ? 'image/jpeg' : match[1]
  const mime = detectImageMime(bytes)
  if (mime !== declaredMime) throw new Error('图片内容与声明的格式不一致')
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  const hash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
  return { bytes, mime, hash }
}

function blobStatement(env: ImageEnv, image: ParsedImage) {
  return env.DB.prepare('INSERT INTO image_blobs (hash, mime, bytes, data) VALUES (?, ?, ?, ?) ON CONFLICT(hash) DO NOTHING')
    .bind(image.hash, image.mime, image.bytes.byteLength, image.bytes)
}

export async function prepareRecipeImages(env: ImageEnv, userId: string, recipeId: string, images: string[]) {
  const blobs = []
  const references = []
  for (let position = 0; position < images.length; position += 1) {
    const image = await parseImage(images[position])
    blobs.push(blobStatement(env, image))
    references.push(env.DB.prepare('INSERT INTO recipe_images (user_id, recipe_id, position, image_data, image_hash) VALUES (?, ?, ?, ?, ?)')
      .bind(userId, recipeId, position, '', image.hash))
  }
  return { blobs, references }
}

export async function prepareDefaultImages(env: ImageEnv, defaultId: string, images: string[]) {
  const blobs = []
  const references = []
  for (let position = 0; position < images.length; position += 1) {
    const image = await parseImage(images[position])
    blobs.push(blobStatement(env, image))
    references.push(env.DB.prepare('INSERT INTO default_images (default_id, position, image_data, image_hash) VALUES (?, ?, ?, ?)')
      .bind(defaultId, position, '', image.hash))
  }
  return { blobs, references }
}

function materialize(row: BinaryImageRow) {
  if (!row.image_hash) return row.image_data
  if (!row.data || !row.mime) throw new Error('图片内容缺失，请运行存储完整性检查')
  return `data:${row.mime};base64,${encodeBase64(new Uint8Array(row.data))}`
}

export async function readRecipeImages(env: ImageEnv, userId: string, recipeId: string) {
  const rows = await env.DB.prepare(`SELECT r.image_data, r.image_hash, b.mime, b.data FROM recipe_images r
    LEFT JOIN image_blobs b ON b.hash = r.image_hash WHERE r.user_id = ? AND r.recipe_id = ? ORDER BY r.position ASC`)
    .bind(userId, recipeId).all<BinaryImageRow>()
  return rows.results.map(materialize)
}

export async function readDefaultImages(env: ImageEnv, defaultId: string) {
  const rows = await env.DB.prepare(`SELECT i.image_data, i.image_hash, b.mime, b.data FROM default_images i
    LEFT JOIN image_blobs b ON b.hash = i.image_hash WHERE i.default_id = ? ORDER BY i.position ASC`)
    .bind(defaultId).all<BinaryImageRow>()
  return rows.results.map(materialize)
}

export function orphanImageStatement(env: ImageEnv, hash: string) {
  return env.DB.prepare(`DELETE FROM image_blobs WHERE hash = ?
    AND NOT EXISTS (SELECT 1 FROM recipe_images WHERE image_hash = image_blobs.hash)
    AND NOT EXISTS (SELECT 1 FROM default_images WHERE image_hash = image_blobs.hash)`).bind(hash)
}

export async function recipeImageHashes(env: ImageEnv, userId: string, recipeId: string) {
  const rows = await env.DB.prepare('SELECT DISTINCT image_hash AS hash FROM recipe_images WHERE user_id = ? AND recipe_id = ? AND image_hash IS NOT NULL').bind(userId, recipeId).all<{ hash: string }>()
  return rows.results.map((row) => row.hash)
}

export async function accountImageHashes(env: ImageEnv, userId: string) {
  const rows = await env.DB.prepare('SELECT DISTINCT image_hash AS hash FROM recipe_images WHERE user_id = ? AND image_hash IS NOT NULL').bind(userId).all<{ hash: string }>()
  return rows.results.map((row) => row.hash)
}

export async function defaultImageHashes(env: ImageEnv, defaultId: string) {
  const rows = await env.DB.prepare('SELECT DISTINCT image_hash AS hash FROM default_images WHERE default_id = ? AND image_hash IS NOT NULL').bind(defaultId).all<{ hash: string }>()
  return rows.results.map((row) => row.hash)
}

export async function storageStats(env: ImageEnv) {
  const [binary, legacyRecipes, legacyDefaults, text] = await Promise.all([
    env.DB.prepare('SELECT COUNT(*) AS count, COALESCE(SUM(bytes), 0) AS bytes FROM image_blobs').first<{ count: number; bytes: number }>(),
    env.DB.prepare("SELECT COUNT(*) AS count, COALESCE(SUM(LENGTH(image_data)), 0) AS bytes FROM recipe_images WHERE image_hash IS NULL AND image_data <> ''").first<{ count: number; bytes: number }>(),
    env.DB.prepare("SELECT COUNT(*) AS count, COALESCE(SUM(LENGTH(image_data)), 0) AS bytes FROM default_images WHERE image_hash IS NULL AND image_data <> ''").first<{ count: number; bytes: number }>(),
    env.DB.prepare('SELECT COALESCE(SUM(LENGTH(payload)), 0) AS bytes FROM recipes').first<{ bytes: number }>(),
  ])
  return {
    uniqueImages: binary?.count ?? 0,
    binaryBytes: binary?.bytes ?? 0,
    legacyImages: (legacyRecipes?.count ?? 0) + (legacyDefaults?.count ?? 0),
    legacyBase64Bytes: (legacyRecipes?.bytes ?? 0) + (legacyDefaults?.bytes ?? 0),
    recipeTextBytes: text?.bytes ?? 0,
  }
}

export async function migrateLegacyImages(env: ImageEnv, limit = 12) {
  const [recipes, defaults] = await Promise.all([
    env.DB.prepare("SELECT user_id, recipe_id, position, image_data FROM recipe_images WHERE image_hash IS NULL AND image_data <> '' ORDER BY rowid ASC LIMIT ?").bind(limit).all<{ user_id: string; recipe_id: string; position: number; image_data: string }>(),
    env.DB.prepare("SELECT default_id, position, image_data FROM default_images WHERE image_hash IS NULL AND image_data <> '' ORDER BY rowid ASC LIMIT ?").bind(limit).all<{ default_id: string; position: number; image_data: string }>(),
  ])
  const statements = []
  const updates = []
  for (const row of recipes.results) {
    const image = await parseImage(row.image_data)
    statements.push(blobStatement(env, image))
    const updateIndex = statements.length
    statements.push(env.DB.prepare('UPDATE recipe_images SET image_data = ?, image_hash = ? WHERE user_id = ? AND recipe_id = ? AND position = ? AND image_hash IS NULL AND image_data = ?').bind('', image.hash, row.user_id, row.recipe_id, row.position, row.image_data))
    updates.push({ hash: image.hash, updateIndex, savedBytes: Math.max(0, row.image_data.length - image.bytes.byteLength) })
  }
  for (const row of defaults.results) {
    const image = await parseImage(row.image_data)
    statements.push(blobStatement(env, image))
    const updateIndex = statements.length
    statements.push(env.DB.prepare('UPDATE default_images SET image_data = ?, image_hash = ? WHERE default_id = ? AND position = ? AND image_hash IS NULL AND image_data = ?').bind('', image.hash, row.default_id, row.position, row.image_data))
    updates.push({ hash: image.hash, updateIndex, savedBytes: Math.max(0, row.image_data.length - image.bytes.byteLength) })
  }
  let migrated = 0
  let savedBytes = 0
  if (statements.length) {
    statements.push(...updates.map((item) => orphanImageStatement(env, item.hash)))
    const results = await env.DB.batch(statements)
    for (const item of updates) {
      if (!results[item.updateIndex].meta.changes) continue
      migrated += 1
      savedBytes += item.savedBytes
    }
  }
  return { migrated, savedBytes, ...(await storageStats(env)) }
}

export async function backupImageBlobs(env: ImageEnv) {
  const rows = await env.DB.prepare('SELECT hash, mime, bytes, data FROM image_blobs').all<{ hash: string; mime: string; bytes: number; data: number[] }>()
  return rows.results.map((row) => ({ ...row, data: encodeBase64(new Uint8Array(row.data)) }))
}

export async function backupImageBlobPage(env: ImageEnv, offset: number, limit = 12, maximumBytes = 6_000_000) {
  const result = await env.DB.prepare('SELECT hash, mime, bytes, data FROM image_blobs ORDER BY rowid ASC LIMIT ? OFFSET ?').bind(limit + 1, offset).all<{ hash: string; mime: string; bytes: number; data: number[] }>()
  const selected = []
  let totalBytes = 0
  for (const row of result.results) {
    if (selected.length >= limit || (selected.length && totalBytes + row.bytes > maximumBytes)) break
    selected.push(row)
    totalBytes += row.bytes
  }
  return {
    rows: selected.map((row) => ({ ...row, data: encodeBase64(new Uint8Array(row.data)) })),
    nextOffset: result.results.length > selected.length ? offset + selected.length : 0,
  }
}

export async function imageBytesForUser(env: ImageEnv, userId: string, recipeId?: string) {
  const binary = recipeId
    ? await env.DB.prepare('SELECT COALESCE(SUM(bytes), 0) AS size FROM image_blobs WHERE hash IN (SELECT DISTINCT image_hash FROM recipe_images WHERE user_id = ? AND recipe_id = ? AND image_hash IS NOT NULL)').bind(userId, recipeId).first<{ size: number }>()
    : await env.DB.prepare('SELECT COALESCE(SUM(bytes), 0) AS size FROM image_blobs WHERE hash IN (SELECT DISTINCT image_hash FROM recipe_images WHERE user_id = ? AND image_hash IS NOT NULL)').bind(userId).first<{ size: number }>()
  const legacy = recipeId
    ? await env.DB.prepare("SELECT COALESCE(SUM(LENGTH(image_data) * 0.75), 0) AS size FROM recipe_images WHERE user_id = ? AND recipe_id = ? AND image_hash IS NULL").bind(userId, recipeId).first<{ size: number }>()
    : await env.DB.prepare("SELECT COALESCE(SUM(LENGTH(image_data) * 0.75), 0) AS size FROM recipe_images WHERE user_id = ? AND image_hash IS NULL").bind(userId).first<{ size: number }>()
  return (binary?.size ?? 0) + (legacy?.size ?? 0)
}
