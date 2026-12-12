import bcrypt from 'bcryptjs'
import { encryptSmtpPassword, sendVerificationEmail } from './email'
import { accountImageHashes, backupImageBlobPage, backupImageBlobs, defaultImageHashes, imageBytesForUser, migrateLegacyImages, orphanImageStatement, prepareDefaultImages, prepareRecipeImages, readDefaultImages, readRecipeImages, recipeImageHashes, storageStats } from './images'

interface RateLimiter {
  limit(options: { key: string; delta?: number }): Promise<{ success: boolean }>
}

interface Env {
  DB: D1Database
  AUTH_SECRET: string
  ALLOWED_ORIGINS?: string
  SMTP_USERNAME: string
  ADMIN_EMAIL?: string
  SMTP_PASSWORD?: string
  SMTP_HOST?: string
  AUTH_RATE_LIMITER?: RateLimiter
  REGISTER_RATE_LIMITER?: RateLimiter
  SYNC_RATE_LIMITER?: RateLimiter
}

interface CloudRecipe {
  id: string
  title: string
  updatedAt: number
  createdAt: number
  deletedAt?: number
  images: string[]
  revision?: number
  ingredients: Array<{ name: string; amount: string }>
  steps: string[]
  category: string
  tags: string[]
  note: string
  [key: string]: unknown
}

interface UserRow {
  email: string
  username: string
  password_hash: string
  verified_at: number | null
  disabled_at: number | null
  auth_version: number
}

const encoder = new TextEncoder()
const imageResponseBudget = 6_000_000
const cloudBackupTables = ['users', 'verification_codes', 'password_resets', 'recipes', 'recipe_images', 'settings', 'default_recipes', 'default_images', 'hidden_defaults', 'default_preferences', 'registration_requests', 'rate_limit_buckets', 'revoked_tokens', 'image_blobs', 'audit_log'] as const
type CloudBackupTable = typeof cloudBackupTables[number]

function adminEmail(env: Env) {
  return (env.ADMIN_EMAIL || 'admin@example.invalid').toLowerCase()
}

function base64url(bytes: ArrayBuffer | Uint8Array) {
  const array = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  let binary = ''
  array.forEach((byte) => { binary += String.fromCharCode(byte) })
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromBase64url(value: string) {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/')
  const binary = atob(base64)
  return Uint8Array.from(binary, (character) => character.charCodeAt(0))
}

async function key(secret: string) {
  return crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify'])
}

async function createToken(email: string, secret: string, authVersion = 1) {
  const payload = base64url(encoder.encode(JSON.stringify({ sub: email, exp: Date.now() + 30 * 24 * 60 * 60 * 1000, jti: crypto.randomUUID(), v: authVersion })))
  const signature = await crypto.subtle.sign('HMAC', await key(secret), encoder.encode(payload))
  return `${payload}.${base64url(signature)}`
}

async function authenticatedEmail(request: Request, env: Env) {
  try {
    const token = request.headers.get('Authorization')?.replace(/^Bearer /, '')
    const [payload, signature, extra] = token?.split('.') ?? []
    if (!token || !payload || !signature || extra) return null
    const valid = await crypto.subtle.verify('HMAC', await key(env.AUTH_SECRET), fromBase64url(signature), encoder.encode(payload))
    if (!valid) return null
    const data = JSON.parse(new TextDecoder().decode(fromBase64url(payload))) as { sub: string; exp: number; v?: number }
    if (typeof data.sub !== 'string' || !Number.isFinite(data.exp) || data.exp <= Date.now()) return null
    const tokenHashBuffer = await crypto.subtle.digest('SHA-256', encoder.encode(token))
    const tokenHash = Array.from(new Uint8Array(tokenHashBuffer), (byte) => byte.toString(16).padStart(2, '0')).join('')
    const [user, revoked] = await Promise.all([
      env.DB.prepare('SELECT disabled_at, verified_at, auth_version FROM users WHERE email = ?').bind(data.sub).first<{ disabled_at: number | null; verified_at: number | null; auth_version: number }>(),
      env.DB.prepare('SELECT token_hash FROM revoked_tokens WHERE token_hash = ?').bind(tokenHash).first(),
    ])
    if (!user || revoked || user.disabled_at || !user.verified_at || (data.v ?? 1) !== user.auth_version) return null
    return { email: data.sub, tokenHash, expiresAt: data.exp }
  } catch {
    return null
  }
}

function corsOrigin(request: Request, env: Env) {
  const origin = request.headers.get('Origin') ?? ''
  const allowed = env.ALLOWED_ORIGINS?.split(',').map((item) => item.trim()).filter(Boolean)
  return !allowed?.length ? '*' : allowed.includes(origin) ? origin : null
}

function response(request: Request, env: Env, data: unknown, status = 200) {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
    'Vary': 'Origin',
  }
  const origin = corsOrigin(request, env)
  if (origin) headers['Access-Control-Allow-Origin'] = origin
  return new Response(status === 204 ? null : JSON.stringify(data), { status, headers })
}

function validEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && value.length <= 90
}

function validUsername(value: string) {
  return /^[\p{Letter}\p{Number}_-]{2,24}$/u.test(value)
}

function validPassword(value: string) {
  return value.length > 6 && value.length < 16 && /[A-Za-z]/.test(value) && /[0-9]/.test(value)
}

function validTimestamp(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 8_640_000_000_000_000
}

async function signVerification(email: string, code: string, secret: string, purpose = 'verify') {
  return crypto.subtle.sign('HMAC', await key(secret), encoder.encode(`${purpose}:${email}:${code}`))
}

function newCode() {
  return String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, '0')
}

async function consumeCodeAttempt(env: Env, table: 'verification_codes' | 'password_resets', email: string, signature: string) {
  const statement = table === 'verification_codes'
    ? env.DB.prepare('UPDATE verification_codes SET attempts = attempts + 1 WHERE email = ? AND code_signature = ? AND expires_at > ? AND attempts < 5 RETURNING attempts')
    : env.DB.prepare('UPDATE password_resets SET attempts = attempts + 1 WHERE email = ? AND code_signature = ? AND expires_at > ? AND attempts < 5 RETURNING attempts')
  return statement.bind(email, signature, Date.now()).first<{ attempts: number }>()
}

interface PendingRegistration {
  email: string
  username: string
  password_hash: string
  code_signature: string
  expires_at: number
  attempts: number
  last_sent_at: number
}

function validRecipe(value: unknown): value is CloudRecipe {
  if (!value || typeof value !== 'object') return false
  const recipe = value as Partial<CloudRecipe>
  if (typeof recipe.id !== 'string' || !recipe.id.trim() || recipe.id.length > 100 || recipe.id === 'new') return false
  if (typeof recipe.title !== 'string' || !recipe.title.trim() || recipe.title.length > 80) return false
  if (!validTimestamp(recipe.updatedAt) || !validTimestamp(recipe.createdAt)) return false
  if (recipe.deletedAt !== undefined && !validTimestamp(recipe.deletedAt)) return false
  if (recipe.revision !== undefined && (!Number.isInteger(recipe.revision) || recipe.revision < 0)) return false
  if (!Array.isArray(recipe.ingredients) || recipe.ingredients.length > 200 || !recipe.ingredients.every((item) => item && typeof item.name === 'string' && item.name.length <= 100 && typeof item.amount === 'string' && item.amount.length <= 100)) return false
  if (!Array.isArray(recipe.steps) || recipe.steps.length > 100 || !recipe.steps.every((step) => typeof step === 'string' && step.length <= 5000)) return false
  if (!Array.isArray(recipe.tags) || recipe.tags.length > 20 || !recipe.tags.every((tag) => typeof tag === 'string' && tag.length <= 30)) return false
  if (typeof recipe.category !== 'string' || recipe.category.length > 30 || typeof recipe.note !== 'string' || recipe.note.length > 5000) return false
  if (!Array.isArray(recipe.images) || recipe.images.length > 9 || !recipe.images.every((image) => typeof image === 'string' && image.length < 2_000_000)) return false
  if (recipe.images.reduce((total, image) => total + image.length, 0) > 12_000_000) return false
  return JSON.stringify({ ...recipe, images: [] }).length <= 200_000
}

function clientIp(request: Request) {
  return request.headers.get('cf-connecting-ip') || 'unknown'
}

async function rateAllowed(env: Env, kind: 'auth' | 'register' | 'sync', keyValue: string) {
  const keyValueWithKind = `${kind}:${keyValue}`
  const limiter = kind === 'auth' ? env.AUTH_RATE_LIMITER : kind === 'register' ? env.REGISTER_RATE_LIMITER : env.SYNC_RATE_LIMITER
  const maximum = kind === 'sync' ? 240 : kind === 'register' ? 10 : 30
  if (limiter) return (await limiter.limit({ key: keyValueWithKind })).success
  const windowStartedAt = Math.floor(Date.now() / 60_000) * 60_000
  const bucket = await env.DB.prepare(`INSERT INTO rate_limit_buckets (key, window_started_at, count) VALUES (?, ?, 1)
    ON CONFLICT(key) DO UPDATE SET window_started_at = excluded.window_started_at,
    count = CASE WHEN rate_limit_buckets.window_started_at = excluded.window_started_at THEN rate_limit_buckets.count + 1 ELSE 1 END
    RETURNING count`).bind(keyValueWithKind, windowStartedAt).first<{ count: number }>()
  return (bucket?.count ?? 1) <= maximum
}

function auditStatement(env: Env, actor: string, action: string, targetType: string, targetId: string, detail: Record<string, unknown> = {}) {
  return env.DB.prepare('INSERT INTO audit_log (actor_email, action, target_type, target_id, detail_json, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(actor, action, targetType, targetId, JSON.stringify(detail), Date.now())
}

async function cleanupTransientRecords(env: Env) {
  const now = Date.now()
  await env.DB.batch([
    env.DB.prepare('DELETE FROM verification_codes WHERE expires_at < ?').bind(now),
    env.DB.prepare('DELETE FROM password_resets WHERE expires_at < ?').bind(now),
    env.DB.prepare('DELETE FROM rate_limit_buckets WHERE window_started_at < ?').bind(now - 2 * 60 * 60 * 1000),
    env.DB.prepare('DELETE FROM revoked_tokens WHERE expires_at <= ?').bind(now),
  ])
}

async function readBackupTablePage(env: Env, table: CloudBackupTable, offset: number) {
  if (table === 'image_blobs') return backupImageBlobPage(env, offset)
  const sizeColumns: Partial<Record<CloudBackupTable, string>> = {
    recipes: 'payload',
    default_recipes: 'payload',
    recipe_images: 'image_data',
    default_images: 'image_data',
    audit_log: 'detail_json',
  }
  const sizeColumn = sizeColumns[table]
  const limit = sizeColumn ? 20 : 1000
  const sizeExpression = sizeColumn ? `LENGTH(${sizeColumn})` : '1'
  const result = await env.DB.prepare(`SELECT *, ${sizeExpression} AS _backup_bytes FROM ${table} ORDER BY rowid ASC LIMIT ? OFFSET ?`).bind(limit + 1, offset).all<Record<string, unknown> & { _backup_bytes: number }>()
  const selected: Array<Record<string, unknown>> = []
  let totalBytes = 0
  for (const row of result.results) {
    if (selected.length >= limit || (selected.length && totalBytes + row._backup_bytes > imageResponseBudget)) break
    const { _backup_bytes, ...record } = row
    selected.push(record)
    totalBytes += row._backup_bytes
  }
  return { rows: selected, nextOffset: result.results.length > selected.length ? offset + selected.length : 0 }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === 'OPTIONS') return response(request, env, null, 204)
    const url = new URL(request.url)
    let currentEmail = ''
    try {
      if (url.pathname === '/api/health') return response(request, env, { ok: true, version: 2 })
      if (request.method === 'POST' && url.pathname === '/api/auth/register') {
        if (!await rateAllowed(env, 'register', clientIp(request))) return response(request, env, { error: '注册请求过于频繁，请一分钟后再试' }, 429)
        await cleanupTransientRecords(env)
        const body = await request.json() as { username?: string; email?: string; password?: string }
        const username = body.username?.trim().toLocaleLowerCase() ?? ''
        const email = body.email?.trim().toLowerCase() ?? ''
        const password = body.password ?? ''
        if (!validUsername(username)) return response(request, env, { error: '用户名须为 2–24 位，可使用中文、字母、数字、下划线或短横线' }, 400)
        if (username === 'admin' && email !== adminEmail(env)) return response(request, env, { error: '该用户名为保留名称' }, 403)
        if (!validEmail(email)) return response(request, env, { error: '请输入有效邮箱地址' }, 400)
        if (!validPassword(password)) return response(request, env, { error: '密码须为 7–15 位，并同时包含英文字母和数字' }, 400)
        const existing = await env.DB.prepare('SELECT email, username FROM users WHERE email = ? OR username = ?').bind(email, username).first<{ email: string; username: string }>()
        if (existing) return response(request, env, { error: existing.email === email ? '这个邮箱已经注册，请直接登录' : '这个用户名已经被使用' }, 409)
        const pendingRows = await env.DB.prepare('SELECT * FROM verification_codes WHERE email = ? OR username = ?').bind(email, username).all<PendingRegistration>()
        if (pendingRows.results.some((item) => item.email !== email)) return response(request, env, { error: '这个用户名正在等待邮箱验证' }, 409)
        const pending = pendingRows.results.find((item) => item.email === email)
        const now = Date.now()
        if (pending && now - pending.last_sent_at < 60_000) return response(request, env, { error: '验证码已发送，请 60 秒后再试' }, 429)
        const registrationSetting = await env.DB.prepare('SELECT value FROM settings WHERE key = ?').bind('registration_open').first<{ value: string }>()
        if (registrationSetting?.value === '0') {
          const requestRows = await env.DB.prepare('SELECT email, username FROM registration_requests WHERE email = ? OR username = ?').bind(email, username).all<{ email: string; username: string }>()
          if (requestRows.results.some((item) => item.email !== email)) return response(request, env, { error: '这个用户名已有待审核申请' }, 409)
          await env.DB.batch([
            env.DB.prepare('DELETE FROM verification_codes WHERE email = ?').bind(email),
            env.DB.prepare('INSERT INTO registration_requests (email, username, password_hash, requested_at) VALUES (?, ?, ?, ?) ON CONFLICT(email) DO UPDATE SET username = excluded.username, password_hash = excluded.password_hash, requested_at = excluded.requested_at')
              .bind(email, username, bcrypt.hashSync(password, 12), now),
          ])
          return response(request, env, { requiresApproval: true, email })
        }
        await env.DB.prepare('DELETE FROM registration_requests WHERE email = ?').bind(email).run()

        const code = newCode()
        const signature = base64url(await signVerification(email, code, env.AUTH_SECRET))
        const passwordHash = bcrypt.hashSync(password, 12)
        try {
          await sendVerificationEmail(env, email, code)
        } catch (error) {
          console.error('SMTP send failed', error)
          return response(request, env, { error: '验证码发送失败，请稍后重试或联系管理员检查邮件配置' }, 502)
        }
        if (pending) {
          await env.DB.prepare('UPDATE verification_codes SET username = ?, password_hash = ?, code_signature = ?, expires_at = ?, attempts = 0, last_sent_at = ? WHERE email = ?')
            .bind(username, passwordHash, signature, now + 10 * 60_000, now, email).run()
        } else {
          await env.DB.prepare('INSERT INTO verification_codes (email, username, password_hash, code_signature, expires_at, attempts, last_sent_at) VALUES (?, ?, ?, ?, ?, 0, ?)')
            .bind(email, username, passwordHash, signature, now + 10 * 60_000, now).run()
        }
        return response(request, env, { requiresVerification: true, email })
      }

      if (request.method === 'POST' && url.pathname === '/api/auth/verify') {
        const body = await request.json() as { email?: string; code?: string }
        const email = body.email?.trim().toLowerCase() ?? ''
        const code = body.code?.trim() ?? ''
        if (!validEmail(email) || !/^\d{6}$/.test(code)) return response(request, env, { error: '请输入邮箱和 6 位数字验证码' }, 400)
        if (!await rateAllowed(env, 'auth', `verify:${email}`)) return response(request, env, { error: '验证过于频繁，请稍后再试' }, 429)
        const pending = await env.DB.prepare('SELECT * FROM verification_codes WHERE email = ?').bind(email).first<PendingRegistration>()
        if (!pending) return response(request, env, { error: '没有待验证的注册记录，请重新注册' }, 404)
        if (pending.expires_at <= Date.now()) {
          await env.DB.prepare('DELETE FROM verification_codes WHERE email = ?').bind(email).run()
          return response(request, env, { error: '验证码已过期，请重新注册' }, 410)
        }
        const attempt = await consumeCodeAttempt(env, 'verification_codes', email, pending.code_signature)
        if (!attempt) return response(request, env, { error: '验证码已失效或尝试次数过多，请重新获取' }, 429)
        const valid = await crypto.subtle.verify('HMAC', await key(env.AUTH_SECRET), fromBase64url(pending.code_signature), encoder.encode(`verify:${email}:${code}`))
        if (!valid) return response(request, env, { error: '验证码不正确' }, 401)
        const existing = await env.DB.prepare('SELECT email, username, verified_at, auth_version FROM users WHERE email = ? OR username = ?').bind(email, pending.username).first<UserRow>()
        if (existing?.verified_at) {
          await env.DB.prepare('DELETE FROM verification_codes WHERE email = ?').bind(email).run()
          return response(request, env, { error: '邮箱或用户名已经注册，请直接登录' }, 409)
        }
        const now = Date.now()
        if (existing && !existing.verified_at) {
          const result = await env.DB.batch([
            env.DB.prepare('UPDATE users SET verified_at = ? WHERE email = ? AND verified_at IS NULL AND EXISTS (SELECT 1 FROM verification_codes WHERE email = ? AND code_signature = ?)').bind(now, email, email, pending.code_signature),
            env.DB.prepare('DELETE FROM verification_codes WHERE email = ? AND code_signature = ?').bind(email, pending.code_signature),
          ])
          if (!result[0].meta.changes) return response(request, env, { error: '验证码已使用或已失效，请重新获取' }, 410)
          return response(request, env, { email, username: existing.username, token: await createToken(email, env.AUTH_SECRET, existing.auth_version) })
        }
        const result = await env.DB.batch([
          env.DB.prepare('INSERT INTO users (email, username, password_hash, created_at, verified_at, auth_version) SELECT ?, ?, ?, ?, ?, 1 WHERE EXISTS (SELECT 1 FROM verification_codes WHERE email = ? AND code_signature = ?)').bind(email, pending.username, pending.password_hash, now, now, email, pending.code_signature),
          env.DB.prepare('DELETE FROM verification_codes WHERE email = ? AND code_signature = ?').bind(email, pending.code_signature),
        ])
        if (!result[0].meta.changes) return response(request, env, { error: '验证码已使用或已失效，请重新获取' }, 410)
        return response(request, env, { email, username: pending.username, token: await createToken(email, env.AUTH_SECRET) })
      }

      if (request.method === 'POST' && url.pathname === '/api/auth/login') {
        const body = await request.json() as { identifier?: string; password?: string }
        const identifier = body.identifier?.trim().toLocaleLowerCase() ?? ''
        const password = body.password ?? ''
        if (!identifier || !validPassword(password)) return response(request, env, { error: '请输入用户名或邮箱，以及正确格式的密码' }, 400)
        if (!await rateAllowed(env, 'auth', `login:${identifier}`)) return response(request, env, { error: '登录尝试过于频繁，请一分钟后再试' }, 429)
        const user = await env.DB.prepare('SELECT email, username, password_hash, disabled_at, verified_at, auth_version FROM users WHERE email = ? OR username = ?').bind(identifier, identifier).first<UserRow>()
        if (!user || !bcrypt.compareSync(password, user.password_hash)) return response(request, env, { error: '用户名、邮箱或密码不正确' }, 401)
        if (user.disabled_at) return response(request, env, { error: '这个账号已被封禁，请联系管理员' }, 403)
        if (!user.verified_at) {
          const pending = await env.DB.prepare('SELECT last_sent_at FROM verification_codes WHERE email = ?').bind(user.email).first<{ last_sent_at: number }>()
          const now = Date.now()
          if (pending && now - pending.last_sent_at < 60_000) return response(request, env, { error: '首次登录验证码已发送，请 60 秒后再试' }, 429)
          const code = newCode()
          const signature = base64url(await signVerification(user.email, code, env.AUTH_SECRET))
          try {
            await sendVerificationEmail(env, user.email, code)
          } catch (error) {
            console.error('First login email failed', error)
            return response(request, env, { error: '首次登录验证码发送失败，请联系管理员检查邮件配置' }, 502)
          }
          await env.DB.prepare('INSERT INTO verification_codes (email, username, password_hash, code_signature, expires_at, attempts, last_sent_at) VALUES (?, ?, ?, ?, ?, 0, ?) ON CONFLICT(email) DO UPDATE SET password_hash = excluded.password_hash, code_signature = excluded.code_signature, expires_at = excluded.expires_at, attempts = 0, last_sent_at = excluded.last_sent_at')
            .bind(user.email, user.username, user.password_hash, signature, now + 10 * 60_000, now).run()
          return response(request, env, { requiresVerification: true, email: user.email, username: user.username })
        }
        return response(request, env, { email: user.email, username: user.username, token: await createToken(user.email, env.AUTH_SECRET, user.auth_version) })
      }

      if (request.method === 'POST' && url.pathname === '/api/auth/forgot') {
        const body = await request.json() as { email?: string }
        const email = body.email?.trim().toLowerCase() ?? ''
        if (!validEmail(email)) return response(request, env, { error: '请输入有效邮箱地址' }, 400)
        if (!await rateAllowed(env, 'auth', `forgot:${email}`)) return response(request, env, { error: '请求过于频繁，请一分钟后再试' }, 429)
        await cleanupTransientRecords(env)
        const user = await env.DB.prepare('SELECT email, disabled_at FROM users WHERE email = ?').bind(email).first<{ email: string; disabled_at: number | null }>()
        if (user && !user.disabled_at) {
          const pending = await env.DB.prepare('SELECT last_sent_at FROM password_resets WHERE email = ?').bind(email).first<{ last_sent_at: number }>()
          const now = Date.now()
          if (pending && now - pending.last_sent_at < 60_000) return response(request, env, { error: '验证码已发送，请 60 秒后再试' }, 429)
          const code = newCode()
          const signature = base64url(await signVerification(email, code, env.AUTH_SECRET, 'reset'))
          try {
            await sendVerificationEmail(env, email, code, 'reset')
          } catch (error) {
            console.error('Password reset email failed', error)
            return response(request, env, { error: '验证码发送失败，请稍后重试' }, 502)
          }
          await env.DB.prepare('INSERT INTO password_resets (email, code_signature, expires_at, attempts, last_sent_at) VALUES (?, ?, ?, 0, ?) ON CONFLICT(email) DO UPDATE SET code_signature = excluded.code_signature, expires_at = excluded.expires_at, attempts = 0, last_sent_at = excluded.last_sent_at')
            .bind(email, signature, now + 10 * 60_000, now).run()
        }
        return response(request, env, { ok: true })
      }

      if (request.method === 'POST' && url.pathname === '/api/auth/reset') {
        const body = await request.json() as { email?: string; code?: string; newPassword?: string }
        const email = body.email?.trim().toLowerCase() ?? ''
        const code = body.code?.trim() ?? ''
        const newPassword = body.newPassword ?? ''
        if (!validEmail(email) || !/^\d{6}$/.test(code) || !validPassword(newPassword)) return response(request, env, { error: '请填写有效邮箱、6 位验证码和符合要求的新密码' }, 400)
        if (!await rateAllowed(env, 'auth', `reset:${email}`)) return response(request, env, { error: '验证过于频繁，请稍后再试' }, 429)
        const pending = await env.DB.prepare('SELECT * FROM password_resets WHERE email = ?').bind(email).first<{ code_signature: string; expires_at: number; attempts: number }>()
        if (!pending || pending.expires_at <= Date.now()) return response(request, env, { error: '验证码不存在或已过期，请重新获取' }, 410)
        const attempt = await consumeCodeAttempt(env, 'password_resets', email, pending.code_signature)
        if (!attempt) return response(request, env, { error: '验证码已失效或尝试次数过多，请重新获取' }, 429)
        const valid = await crypto.subtle.verify('HMAC', await key(env.AUTH_SECRET), fromBase64url(pending.code_signature), encoder.encode(`reset:${email}:${code}`))
        if (!valid) return response(request, env, { error: '验证码不正确' }, 401)
        const user = await env.DB.prepare('SELECT email FROM users WHERE email = ? AND disabled_at IS NULL').bind(email).first()
        if (!user) return response(request, env, { error: '无法重置这个账号，请联系管理员' }, 403)
        const result = await env.DB.batch([
          env.DB.prepare('UPDATE users SET password_hash = ?, auth_version = auth_version + 1, verified_at = COALESCE(verified_at, ?) WHERE email = ? AND disabled_at IS NULL AND EXISTS (SELECT 1 FROM password_resets WHERE email = ? AND code_signature = ?)').bind(bcrypt.hashSync(newPassword, 12), Date.now(), email, email, pending.code_signature),
          env.DB.prepare('DELETE FROM password_resets WHERE email = ? AND code_signature = ?').bind(email, pending.code_signature),
          env.DB.prepare('DELETE FROM verification_codes WHERE email = ?').bind(email),
        ])
        if (!result[0].meta.changes) return response(request, env, { error: '验证码已使用或已失效，请重新获取' }, 410)
        return response(request, env, { ok: true })
      }

      const authentication = await authenticatedEmail(request, env)
      if (!authentication) return response(request, env, { error: '登录已失效，请重新登录' }, 401)
      currentEmail = authentication.email
      const email = currentEmail
      if (url.pathname.startsWith('/api/sync/') && !await rateAllowed(env, 'sync', email)) return response(request, env, { error: '同步请求过于频繁，请稍后再试' }, 429)

      if (request.method === 'POST' && url.pathname === '/api/account/logout') {
        await env.DB.batch([
          env.DB.prepare('INSERT INTO revoked_tokens (token_hash, expires_at) VALUES (?, ?) ON CONFLICT(token_hash) DO NOTHING').bind(authentication.tokenHash, authentication.expiresAt),
          env.DB.prepare('DELETE FROM revoked_tokens WHERE expires_at <= ?').bind(Date.now()),
        ])
        return response(request, env, { ok: true })
      }

      if (request.method === 'POST' && url.pathname === '/api/account/password') {
        const body = await request.json() as { currentPassword?: string; newPassword?: string }
        const currentPassword = body.currentPassword ?? ''
        const newPassword = body.newPassword ?? ''
        if (!validPassword(newPassword)) return response(request, env, { error: '新密码须为 7–15 位，并同时包含英文字母和数字' }, 400)
        const user = await env.DB.prepare('SELECT * FROM users WHERE email = ?').bind(email).first<UserRow>()
        if (!user || !bcrypt.compareSync(currentPassword, user.password_hash)) return response(request, env, { error: '当前密码不正确' }, 401)
        if (currentPassword === newPassword) return response(request, env, { error: '新密码不能与当前密码相同' }, 400)
        const authVersion = user.auth_version + 1
        await env.DB.prepare('UPDATE users SET password_hash = ?, auth_version = ? WHERE email = ?').bind(bcrypt.hashSync(newPassword, 12), authVersion, email).run()
        return response(request, env, { email, username: user.username, token: await createToken(email, env.AUTH_SECRET, authVersion) })
      }

      if (url.pathname === '/api/admin/registration') {
        if (email !== adminEmail(env)) return response(request, env, { error: '只有最高管理员可以管理注册渠道' }, 403)
        if (request.method === 'GET') {
          const setting = await env.DB.prepare('SELECT value FROM settings WHERE key = ?').bind('registration_open').first<{ value: string }>()
          const requests = await env.DB.prepare('SELECT email, username, requested_at FROM registration_requests ORDER BY requested_at ASC').all()
          return response(request, env, { registrationOpen: setting?.value !== '0', requests: requests.results })
        }
        if (request.method === 'PATCH') {
          const body = await request.json() as { open?: boolean }
          if (typeof body.open !== 'boolean') return response(request, env, { error: '注册开关参数无效' }, 400)
          await env.DB.batch([
            env.DB.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').bind('registration_open', body.open ? '1' : '0'),
            auditStatement(env, email, body.open ? 'registration.open' : 'registration.close', 'setting', 'registration_open'),
          ])
          return response(request, env, { ok: true, registrationOpen: body.open })
        }
      }

      if (request.method === 'POST' && url.pathname === '/api/admin/registration/approve') {
        if (email !== adminEmail(env)) return response(request, env, { error: '只有最高管理员可以审核注册' }, 403)
        const body = await request.json() as { email?: string }
        const accountEmail = body.email?.trim().toLowerCase() ?? ''
        const pending = await env.DB.prepare('SELECT * FROM registration_requests WHERE email = ?').bind(accountEmail).first<{ email: string; username: string; password_hash: string }>()
        if (!pending) return response(request, env, { error: '注册申请不存在' }, 404)
        const existing = await env.DB.prepare('SELECT email, username FROM users WHERE email = ? OR username = ?').bind(accountEmail, pending.username).first()
        if (existing) return response(request, env, { error: '用户名或邮箱已经注册，不能重复通过' }, 409)
        const now = Date.now()
        await env.DB.batch([
          env.DB.prepare('INSERT INTO users (email, username, password_hash, created_at, verified_at, auth_version) VALUES (?, ?, ?, ?, NULL, 1)').bind(accountEmail, pending.username, pending.password_hash, now),
          env.DB.prepare('DELETE FROM registration_requests WHERE email = ?').bind(accountEmail),
          env.DB.prepare('DELETE FROM verification_codes WHERE email = ?').bind(accountEmail),
          auditStatement(env, email, 'registration.approve', 'user', accountEmail, { username: pending.username }),
        ])
        return response(request, env, { ok: true, email: accountEmail, username: pending.username })
      }

      if (request.method === 'POST' && url.pathname === '/api/admin/registration/reject') {
        if (email !== adminEmail(env)) return response(request, env, { error: '只有最高管理员可以审核注册' }, 403)
        const body = await request.json() as { email?: string }
        const accountEmail = body.email?.trim().toLowerCase() ?? ''
        await env.DB.batch([
          env.DB.prepare('DELETE FROM registration_requests WHERE email = ?').bind(accountEmail),
          auditStatement(env, email, 'registration.reject', 'user', accountEmail),
        ])
        return response(request, env, { ok: true })
      }

      if (url.pathname === '/api/admin/users') {
        if (email !== adminEmail(env)) return response(request, env, { error: '只有最高管理员可以管理账号' }, 403)
        if (request.method === 'GET') {
          const users = await env.DB.prepare(`SELECT email, username, created_at, verified_at, disabled_at,
            (SELECT COUNT(*) FROM recipes r WHERE r.user_id = users.email AND json_extract(r.payload, '$.deletedAt') IS NULL) AS recipe_count
            FROM users ORDER BY created_at ASC`).all()
          return response(request, env, { users: users.results })
        }
        if (request.method === 'POST') {
          const body = await request.json() as { username?: string; email?: string; password?: string }
          const username = body.username?.trim().toLocaleLowerCase() ?? ''
          const accountEmail = body.email?.trim().toLowerCase() ?? ''
          const password = body.password ?? ''
          if (!validUsername(username)) return response(request, env, { error: '用户名须为 2–24 位，可使用中文、字母、数字、下划线或短横线' }, 400)
          if (!validEmail(accountEmail)) return response(request, env, { error: '请输入有效邮箱地址' }, 400)
          if (!validPassword(password)) return response(request, env, { error: '密码须为 7–15 位，并同时包含英文字母和数字' }, 400)
          if (username === 'admin') return response(request, env, { error: '不能创建第二个最高管理员账号' }, 403)
          const existing = await env.DB.prepare('SELECT email, username FROM users WHERE email = ? OR username = ?').bind(accountEmail, username).first()
          if (existing) return response(request, env, { error: '用户名或邮箱已经存在' }, 409)
          const now = Date.now()
          await env.DB.batch([
            env.DB.prepare('INSERT INTO users (email, username, password_hash, created_at, verified_at, auth_version) VALUES (?, ?, ?, ?, ?, 1)').bind(accountEmail, username, bcrypt.hashSync(password, 12), now, now),
            env.DB.prepare('DELETE FROM verification_codes WHERE email = ? OR username = ?').bind(accountEmail, username),
            env.DB.prepare('DELETE FROM registration_requests WHERE email = ? OR username = ?').bind(accountEmail, username),
            auditStatement(env, email, 'user.create', 'user', accountEmail, { username }),
          ])
          return response(request, env, { ok: true, user: { email: accountEmail, username, created_at: now, verified_at: now, disabled_at: null, recipe_count: 0 } })
        }
        if (request.method === 'PATCH') {
          const body = await request.json() as { email?: string; action?: 'ban' | 'unban' }
          const accountEmail = body.email?.trim().toLowerCase() ?? ''
          if (accountEmail === email) return response(request, env, { error: '最高管理员不能封禁自己' }, 400)
          if (!['ban', 'unban'].includes(body.action ?? '')) return response(request, env, { error: '不支持的操作' }, 400)
          const result = await env.DB.prepare('UPDATE users SET disabled_at = ? WHERE email = ?').bind(body.action === 'ban' ? Date.now() : null, accountEmail).run()
          if (!result.meta.changes) return response(request, env, { error: '账号不存在' }, 404)
          await auditStatement(env, email, body.action === 'ban' ? 'user.ban' : 'user.unban', 'user', accountEmail).run()
          return response(request, env, { ok: true })
        }
        if (request.method === 'DELETE') {
          const body = await request.json() as { email?: string; removeDefaults?: boolean }
          const accountEmail = body.email?.trim().toLowerCase() ?? ''
          if (accountEmail === email) return response(request, env, { error: '最高管理员不能删除自己' }, 400)
          const existing = await env.DB.prepare('SELECT email FROM users WHERE email = ?').bind(accountEmail).first()
          if (!existing) return response(request, env, { error: '账号不存在' }, 404)
          const [related, ownedImageHashes] = await Promise.all([
            env.DB.prepare('SELECT id FROM default_recipes WHERE source_user_id = ?').bind(accountEmail).all<{ id: string }>(),
            accountImageHashes(env, accountEmail),
          ])
          const imageHashes = new Set(ownedImageHashes)
          if (body.removeDefaults !== false) {
            for (const item of related.results) {
              for (const hash of await defaultImageHashes(env, item.id)) imageHashes.add(hash)
            }
          }
          const statements = [
            env.DB.prepare('DELETE FROM recipe_images WHERE user_id = ?').bind(accountEmail),
            env.DB.prepare('DELETE FROM recipes WHERE user_id = ?').bind(accountEmail),
            env.DB.prepare('DELETE FROM verification_codes WHERE email = ?').bind(accountEmail),
            env.DB.prepare('DELETE FROM password_resets WHERE email = ?').bind(accountEmail),
            env.DB.prepare('DELETE FROM registration_requests WHERE email = ?').bind(accountEmail),
            env.DB.prepare('DELETE FROM hidden_defaults WHERE user_id = ?').bind(accountEmail),
            env.DB.prepare('DELETE FROM default_preferences WHERE user_id = ?').bind(accountEmail),
            env.DB.prepare('DELETE FROM users WHERE email = ?').bind(accountEmail),
          ]
          if (body.removeDefaults !== false) {
            statements.push(...related.results.flatMap((item) => [
              env.DB.prepare('DELETE FROM default_images WHERE default_id = ?').bind(item.id),
              env.DB.prepare('DELETE FROM hidden_defaults WHERE default_id = ?').bind(item.id),
              env.DB.prepare('DELETE FROM default_recipes WHERE id = ?').bind(item.id),
            ]))
          } else {
            statements.push(env.DB.prepare("UPDATE default_recipes SET source_user_id = ?, payload = json_set(payload, '$.defaultSourceOwner', ?) WHERE source_user_id = ?").bind(email, email, accountEmail))
          }
          statements.push(...Array.from(imageHashes, (hash) => orphanImageStatement(env, hash)))
          statements.push(auditStatement(env, email, 'user.delete', 'user', accountEmail, { removedDefaults: body.removeDefaults !== false ? related.results.length : 0, transferredDefaults: body.removeDefaults === false ? related.results.length : 0 }))
          await env.DB.batch(statements)
          return response(request, env, { ok: true })
        }
      }

      if (url.pathname === '/api/admin/recipes' && request.method === 'GET') {
        if (email !== adminEmail(env)) return response(request, env, { error: '只有最高管理员可以查看全部菜谱' }, 403)
        const recipeId = url.searchParams.get('id')
        const ownerEmail = url.searchParams.get('owner')?.trim().toLowerCase()
        const offset = Math.max(0, Number(url.searchParams.get('offset')) || 0)
        const limit = Math.min(50, Math.max(1, Number(url.searchParams.get('limit')) || 20))
        const includeImages = url.searchParams.get('images') === '1' || Boolean(recipeId)
        const totalResult = await env.DB.prepare("SELECT COUNT(*) AS total FROM recipes WHERE json_extract(payload, '$.deletedAt') IS NULL").first<{ total: number }>()
        const imageBytesQuery = `COALESCE((SELECT SUM(COALESCE(image_blobs.bytes, CAST(LENGTH(recipe_images.image_data) * 0.75 AS INTEGER)))
          FROM recipe_images LEFT JOIN image_blobs ON image_blobs.hash = recipe_images.image_hash
          WHERE recipe_images.user_id = recipes.user_id AND recipe_images.recipe_id = recipes.id), 0) AS image_bytes`
        const query = recipeId
          ? env.DB.prepare(`SELECT recipes.user_id, recipes.payload, recipes.revision, users.username, ${imageBytesQuery} FROM recipes JOIN users ON users.email = recipes.user_id WHERE recipes.id = ? AND recipes.user_id = ? AND json_extract(recipes.payload, '$.deletedAt') IS NULL`).bind(recipeId, ownerEmail ?? '')
          : env.DB.prepare(`SELECT recipes.user_id, recipes.payload, recipes.revision, users.username, ${imageBytesQuery} FROM recipes JOIN users ON users.email = recipes.user_id WHERE json_extract(recipes.payload, '$.deletedAt') IS NULL ORDER BY recipes.updated_at DESC, recipes.id ASC LIMIT ? OFFSET ?`).bind(limit + 1, offset)
        const rows = await query.all<{ user_id: string; payload: string; revision: number; username: string; image_bytes: number }>()
        if (recipeId && !rows.results.length) return response(request, env, { error: '菜谱不存在' }, 404)
        const selected = []
        let responseImageBytes = 0
        for (const row of rows.results) {
          if (selected.length >= limit || (includeImages && selected.length && responseImageBytes + row.image_bytes > imageResponseBudget)) break
          selected.push(row)
          responseImageBytes += row.image_bytes
        }
        const recipes = []
        for (const row of selected) {
          const recipe = JSON.parse(row.payload) as CloudRecipe
          recipe.revision = row.revision
          const imageCount = recipe.images.length
          if (includeImages) {
            recipe.images = await readRecipeImages(env, row.user_id, recipe.id)
          }
          recipes.push({ ...recipe, ownerEmail: row.user_id, ownerUsername: row.username, imageCount })
        }
        return response(request, env, { recipes, total: totalResult?.total ?? 0, nextOffset: !recipeId && offset + selected.length < (totalResult?.total ?? 0) ? offset + selected.length : 0 })
      }

      if (url.pathname === '/api/admin/defaults') {
        if (email !== adminEmail(env)) return response(request, env, { error: '只有最高管理员可以管理默认菜谱' }, 403)
        if (request.method === 'GET') {
          const rows = await env.DB.prepare("SELECT default_recipes.*, COALESCE(users.username, '已删除用户') AS source_username FROM default_recipes LEFT JOIN users ON users.email = default_recipes.source_user_id ORDER BY default_recipes.updated_at DESC").all<{ id: string; source_user_id: string; source_recipe_id: string; payload: string; created_at: number; updated_at: number; source_username: string }>()
          const defaults = rows.results.map((row) => {
            const recipe = JSON.parse(row.payload) as CloudRecipe
            return { ...recipe, ownerEmail: row.source_user_id, ownerUsername: row.source_username, imageCount: recipe.images.length, sourceRecipeId: row.source_recipe_id }
          })
          return response(request, env, { defaults })
        }
        if (request.method === 'POST') {
          const body = await request.json() as { recipeId?: string; ownerEmail?: string }
          const sourceId = body.recipeId ?? ''
          const sourceEmail = body.ownerEmail?.trim().toLowerCase() ?? ''
          const source = await env.DB.prepare("SELECT user_id, payload FROM recipes WHERE id = ? AND user_id = ? AND json_extract(payload, '$.deletedAt') IS NULL").bind(sourceId, sourceEmail).first<{ user_id: string; payload: string }>()
          if (!source) return response(request, env, { error: '原菜谱不存在或已删除' }, 404)
          const existing = await env.DB.prepare('SELECT id FROM default_recipes WHERE source_user_id = ? AND source_recipe_id = ?').bind(sourceEmail, sourceId).first()
          if (existing) return response(request, env, { error: '这道菜已经在默认菜谱中' }, 409)
          const images = await readRecipeImages(env, sourceEmail, sourceId)
          const defaultId = crypto.randomUUID()
          const now = Date.now()
          const sourceRecipe = JSON.parse(source.payload) as CloudRecipe
          const preparedImages = await prepareDefaultImages(env, defaultId, images)
          const payload: CloudRecipe = { ...sourceRecipe, id: defaultId, defaultSourceId: sourceId, defaultSourceOwner: sourceEmail, createdAt: now, updatedAt: now, images: images.map((_, index) => `${index}.jpg`) }
          await env.DB.batch([
            env.DB.prepare('INSERT INTO default_recipes (id, source_user_id, source_recipe_id, payload, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)').bind(defaultId, sourceEmail, sourceId, JSON.stringify(payload), now, now),
            ...preparedImages.blobs,
            ...preparedImages.references,
            auditStatement(env, email, 'default.publish', 'recipe', `${sourceEmail}:${sourceId}`, { defaultId }),
          ])
          return response(request, env, { ok: true, defaultId })
        }
        if (request.method === 'DELETE') {
          const body = await request.json() as { defaultId?: string }
          const defaultId = body.defaultId ?? ''
          const imageHashes = await defaultImageHashes(env, defaultId)
          await env.DB.batch([
            env.DB.prepare('DELETE FROM default_images WHERE default_id = ?').bind(defaultId),
            env.DB.prepare('DELETE FROM hidden_defaults WHERE default_id = ?').bind(defaultId),
            env.DB.prepare('DELETE FROM default_recipes WHERE id = ?').bind(defaultId),
            ...imageHashes.map((hash) => orphanImageStatement(env, hash)),
            auditStatement(env, email, 'default.remove', 'default', defaultId),
          ])
          return response(request, env, { ok: true })
        }
      }

      if (request.method === 'DELETE' && url.pathname === '/api/admin/recipes') {
        if (email !== adminEmail(env)) return response(request, env, { error: '只有最高管理员可以删除其他用户的菜谱' }, 403)
        const body = await request.json() as { recipeId?: string; ownerEmail?: string }
        const sourceId = body.recipeId ?? ''
        const sourceEmail = body.ownerEmail?.trim().toLowerCase() ?? ''
        const source = await env.DB.prepare('SELECT user_id FROM recipes WHERE id = ? AND user_id = ?').bind(sourceId, sourceEmail).first<{ user_id: string }>()
        if (!source) return response(request, env, { error: '菜谱不存在' }, 404)
        const related = await env.DB.prepare('SELECT id FROM default_recipes WHERE source_user_id = ? AND source_recipe_id = ?').bind(sourceEmail, sourceId).all<{ id: string }>()
        const imageHashes = new Set(await recipeImageHashes(env, sourceEmail, sourceId))
        for (const item of related.results) {
          for (const hash of await defaultImageHashes(env, item.id)) imageHashes.add(hash)
        }
        const now = Date.now()
        await env.DB.batch([
          env.DB.prepare('DELETE FROM recipe_images WHERE user_id = ? AND recipe_id = ?').bind(sourceEmail, sourceId),
          env.DB.prepare("UPDATE recipes SET payload = json_set(payload, '$.deletedAt', ?, '$.updatedAt', ?), updated_at = ?, synced_at = ?, revision = revision + 1 WHERE user_id = ? AND id = ?").bind(now, now, now, now, sourceEmail, sourceId),
          ...related.results.flatMap((item) => [
            env.DB.prepare('DELETE FROM default_images WHERE default_id = ?').bind(item.id),
            env.DB.prepare('DELETE FROM hidden_defaults WHERE default_id = ?').bind(item.id),
            env.DB.prepare('DELETE FROM default_recipes WHERE id = ?').bind(item.id),
          ]),
          ...Array.from(imageHashes, (hash) => orphanImageStatement(env, hash)),
          auditStatement(env, email, 'recipe.delete', 'recipe', `${sourceEmail}:${sourceId}`, { removedDefaults: related.results.length }),
        ])
        return response(request, env, { ok: true, removedDefaults: related.results.length })
      }

      if (request.method === 'GET' && url.pathname === '/api/admin/audit') {
        if (email !== adminEmail(env)) return response(request, env, { error: '只有最高管理员可以查看审计日志' }, 403)
        const limit = Math.min(200, Math.max(1, Number(url.searchParams.get('limit')) || 100))
        const rows = await env.DB.prepare('SELECT id, actor_email, action, target_type, target_id, detail_json AS detail, created_at FROM audit_log ORDER BY created_at DESC, id DESC LIMIT ?').bind(limit).all()
        return response(request, env, { entries: rows.results })
      }

      if (url.pathname === '/api/admin/storage') {
        if (email !== adminEmail(env)) return response(request, env, { error: '只有最高管理员可以管理云端存储' }, 403)
        if (request.method === 'GET') return response(request, env, { storage: await storageStats(env) })
        if (request.method === 'POST') {
          const result = await migrateLegacyImages(env)
          await auditStatement(env, email, 'storage.migrate', 'database', 'cookmate', { migrated: result.migrated, savedBytes: result.savedBytes }).run()
          return response(request, env, { ok: true, ...result })
        }
      }

      if (request.method === 'POST' && url.pathname === '/api/admin/backup') {
        if (email !== adminEmail(env)) return response(request, env, { error: '只有最高管理员可以导出完整云端备份' }, 403)
        const body = await request.json().catch(() => ({})) as { table?: string; offset?: number; audit?: boolean }
        if (body.table) {
          if (!cloudBackupTables.includes(body.table as CloudBackupTable)) return response(request, env, { error: '备份表名称无效' }, 400)
          if (body.audit) await auditStatement(env, email, 'backup.export', 'database', 'cookmate').run()
          const offset = Math.max(0, Math.floor(Number(body.offset) || 0))
          const page = await readBackupTablePage(env, body.table as CloudBackupTable, offset)
          return response(request, env, { table: body.table, version: 3, ...page })
        }
        await auditStatement(env, email, 'backup.export', 'database', 'cookmate').run()
        const tables: Record<string, unknown[]> = {}
        for (const table of cloudBackupTables) {
          if (table === 'image_blobs') tables[table] = await backupImageBlobs(env)
          else {
            const rows = await env.DB.prepare(`SELECT * FROM ${table}`).all()
            tables[table] = rows.results
          }
        }
        return response(request, env, { backup: { format: 'cookmate-d1', version: 3, exportedAt: Date.now(), tables } })
      }

      if (request.method === 'POST' && url.pathname === '/api/admin/email') {
        if (email !== adminEmail(env)) return response(request, env, { error: '只有管理员可以配置邮件服务' }, 403)
        const body = await request.json() as { smtpPassword?: string }
        const smtpPassword = body.smtpPassword?.trim() ?? ''
        if (smtpPassword.length < 6 || smtpPassword.length > 128) return response(request, env, { error: '请输入有效的 SMTP 授权码' }, 400)
        const encrypted = await encryptSmtpPassword(smtpPassword, env.AUTH_SECRET)
        await env.DB.batch([
          env.DB.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').bind('smtp_password', encrypted),
          auditStatement(env, email, 'email.configure', 'setting', 'smtp_password'),
        ])
        return response(request, env, { ok: true })
      }

      if (request.method === 'POST' && url.pathname === '/api/admin/email/test') {
        if (email !== adminEmail(env)) return response(request, env, { error: '只有管理员可以测试邮件服务' }, 403)
        try {
          await sendVerificationEmail(env, email, newCode())
          await auditStatement(env, email, 'email.test', 'user', email).run()
          return response(request, env, { ok: true })
        } catch (error) {
          console.error('SMTP test failed', error)
          const reason = error instanceof Error ? error.message.slice(0, 160) : '未知错误'
          return response(request, env, { error: `测试邮件发送失败：${reason}` }, 502)
        }
      }

      if (request.method === 'POST' && url.pathname === '/api/account/reset') {
        const now = Date.now()
        const owned = await env.DB.prepare('SELECT id FROM recipes WHERE user_id = ?').bind(email).all<{ id: string }>()
        const imageHashes = await accountImageHashes(env, email)
        await env.DB.batch([
          ...owned.results.flatMap((recipe) => [
            env.DB.prepare('DELETE FROM recipe_images WHERE user_id = ? AND recipe_id = ?').bind(email, recipe.id),
            env.DB.prepare("UPDATE recipes SET payload = json_set(payload, '$.deletedAt', ?, '$.updatedAt', ?), updated_at = ?, synced_at = ?, revision = revision + 1 WHERE user_id = ? AND id = ?").bind(now, now, now, now, email, recipe.id),
          ]),
          env.DB.prepare('DELETE FROM hidden_defaults WHERE user_id = ?').bind(email),
          env.DB.prepare('INSERT INTO default_preferences (user_id, reset_at) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET reset_at = MAX(reset_at, excluded.reset_at)').bind(email, now),
          ...imageHashes.map((hash) => orphanImageStatement(env, hash)),
        ])
        return response(request, env, { ok: true, resetAt: now })
      }

      if (request.method === 'POST' && url.pathname === '/api/sync/defaults/hide') {
        const body = await request.json() as { hidden?: Array<{ id: string; hiddenAt: number }> }
        const hidden = Array.isArray(body.hidden) ? body.hidden.slice(0, 1000) : []
        const preference = await env.DB.prepare('SELECT reset_at FROM default_preferences WHERE user_id = ?').bind(email).first<{ reset_at: number }>()
        const statements = []
        for (const item of hidden) {
          if (typeof item.id !== 'string' || !Number.isFinite(item.hiddenAt) || item.hiddenAt <= (preference?.reset_at ?? 0)) continue
          const exists = await env.DB.prepare('SELECT id FROM default_recipes WHERE id = ?').bind(item.id).first()
          if (exists) statements.push(env.DB.prepare('INSERT INTO hidden_defaults (user_id, default_id, hidden_at) VALUES (?, ?, ?) ON CONFLICT(user_id, default_id) DO UPDATE SET hidden_at = MAX(hidden_at, excluded.hidden_at)').bind(email, item.id, item.hiddenAt))
        }
        if (statements.length) await env.DB.batch(statements)
        return response(request, env, { ok: true })
      }

      if (request.method === 'POST' && url.pathname === '/api/sync/defaults/restore') {
        const body = await request.json() as { resetAt?: number }
        const now = Date.now()
        const resetAt = Math.min(now, Math.max(0, Number(body.resetAt) || now))
        await env.DB.batch([
          env.DB.prepare('INSERT INTO default_preferences (user_id, reset_at) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET reset_at = MAX(reset_at, excluded.reset_at)').bind(email, resetAt),
          env.DB.prepare('DELETE FROM hidden_defaults WHERE user_id = ? AND hidden_at <= ?').bind(email, resetAt),
        ])
        return response(request, env, { ok: true, resetAt })
      }

      if (request.method === 'POST' && url.pathname === '/api/sync/push') {
        const body = await request.json() as { recipe?: CloudRecipe }
        if (!validRecipe(body.recipe)) return response(request, env, { error: '菜谱数据格式无效或超过大小限制' }, 400)
        const recipe = body.recipe
        const existing = await env.DB.prepare('SELECT updated_at, revision FROM recipes WHERE user_id = ? AND id = ?').bind(email, recipe.id).first<{ updated_at: number; revision: number }>()
        if (existing && recipe.revision === undefined && existing.updated_at >= recipe.updatedAt) return response(request, env, { ok: true, skipped: true, revision: existing.revision, remoteUpdatedAt: existing.updated_at })
        if (existing && recipe.revision !== undefined && recipe.revision !== existing.revision) return response(request, env, { ok: true, conflict: true, revision: existing.revision })
        if (!existing) {
          const count = await env.DB.prepare("SELECT COUNT(*) AS count FROM recipes WHERE user_id = ? AND json_extract(payload, '$.deletedAt') IS NULL").bind(email).first<{ count: number }>()
          if ((count?.count ?? 0) >= 5000) return response(request, env, { error: '这个账号已达到 5000 道云端菜谱上限' }, 413)
        }
        const images = recipe.deletedAt ? [] : [...recipe.images]
        if (!images.every((image) => /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(image))) return response(request, env, { error: '图片编码无效' }, 400)
        if (images.length) {
          const [total, previous] = await Promise.all([
            imageBytesForUser(env, email),
            imageBytesForUser(env, email, recipe.id),
          ])
          const nextSize = total - previous + images.reduce((sum, image) => sum + image.length * 0.75, 0)
          if (nextSize > 250_000_000) return response(request, env, { error: '这个账号已达到 250MB 云端图片配额，请先导出备份并清理内容' }, 413)
        }
        const oldHashes = await recipeImageHashes(env, email, recipe.id)
        const preparedImages = await prepareRecipeImages(env, email, recipe.id, images)
        recipe.images = images.map((_, index) => `${index}.jpg`)
        delete recipe.isDefault
        delete recipe.defaultHiddenAt
        delete recipe.pendingSync
        const revision = (existing?.revision ?? 0) + 1
        recipe.revision = revision
        const statements = [
          ...preparedImages.blobs,
          env.DB.prepare('DELETE FROM recipe_images WHERE user_id = ? AND recipe_id = ?').bind(email, recipe.id),
          ...preparedImages.references,
          env.DB.prepare('INSERT INTO recipes (user_id, id, payload, updated_at, synced_at, revision) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(user_id, id) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at, synced_at = excluded.synced_at, revision = excluded.revision')
            .bind(email, recipe.id, JSON.stringify(recipe), recipe.updatedAt, Date.now(), revision),
          ...oldHashes.map((hash) => orphanImageStatement(env, hash)),
        ]
        await env.DB.batch(statements)
        return response(request, env, { ok: true, revision })
      }

      if (request.method === 'GET' && url.pathname === '/api/sync/pull') {
        const since = Math.max(0, Number(url.searchParams.get('since')) || 0)
        const defaultsSince = Math.max(0, Number(url.searchParams.get('defaultsSince')) || 0)
        const until = Math.max(since, defaultsSince, Number(url.searchParams.get('until')) || Date.now())
        const offset = Math.max(0, Math.floor(Number(url.searchParams.get('offset')) || 0))
        const defaultsOffset = Math.max(0, Math.floor(Number(url.searchParams.get('defaultsOffset')) || 0))
        const pagedImages = url.searchParams.get('pagedImages') === '1'
        const includeRecipes = url.searchParams.get('recipes') !== '0'
        const limit = 20
        const recipes: CloudRecipe[] = []
        let nextOffset = 0
        if (includeRecipes) {
          const rows = await env.DB.prepare(`SELECT recipes.payload, recipes.revision, COALESCE((
            SELECT SUM(COALESCE(image_blobs.bytes, CAST(LENGTH(recipe_images.image_data) * 0.75 AS INTEGER)))
            FROM recipe_images LEFT JOIN image_blobs ON image_blobs.hash = recipe_images.image_hash
            WHERE recipe_images.user_id = recipes.user_id AND recipe_images.recipe_id = recipes.id
          ), 0) AS image_bytes FROM recipes WHERE recipes.user_id = ? AND recipes.synced_at > ? AND recipes.synced_at <= ?
          ORDER BY recipes.synced_at ASC, recipes.id ASC LIMIT ? OFFSET ?`)
            .bind(email, since, until, limit + 1, offset).all<{ payload: string; revision: number; image_bytes: number }>()
          const selected = []
          let responseImageBytes = 0
          for (const row of rows.results) {
            if (selected.length >= limit || (selected.length && responseImageBytes + row.image_bytes > imageResponseBudget)) break
            selected.push(row)
            responseImageBytes += row.image_bytes
          }
          nextOffset = rows.results.length > selected.length ? offset + selected.length : 0
          for (const row of selected) {
            const recipe = JSON.parse(row.payload) as CloudRecipe
            recipe.revision = row.revision
            if (recipe.deletedAt) recipe.images = []
            else recipe.images = await readRecipeImages(env, email, recipe.id)
            recipes.push(recipe)
          }
        }
        let defaults: CloudRecipe[] | undefined
        let defaultIds: string[] | undefined
        let hiddenDefaults: Array<{ id: string; hiddenAt: number }> = []
        let defaultsResetAt = 0
        let nextDefaultsOffset = 0
        if (offset === 0) {
          defaults = []
          defaultIds = []
          const preference = await env.DB.prepare('SELECT reset_at FROM default_preferences WHERE user_id = ?').bind(email).first<{ reset_at: number }>()
          defaultsResetAt = preference?.reset_at ?? 0
          const hidden = await env.DB.prepare('SELECT default_id, hidden_at FROM hidden_defaults WHERE user_id = ?').bind(email).all<{ default_id: string; hidden_at: number }>()
          hiddenDefaults = hidden.results.map((item) => ({ id: item.default_id, hiddenAt: item.hidden_at }))
          const ids = await env.DB.prepare('SELECT id FROM default_recipes').all<{ id: string }>()
          defaultIds = ids.results.map((item) => item.id)
          if (pagedImages) {
            const rows = await env.DB.prepare(`SELECT default_recipes.payload, COALESCE((
              SELECT SUM(COALESCE(image_blobs.bytes, CAST(LENGTH(default_images.image_data) * 0.75 AS INTEGER)))
              FROM default_images LEFT JOIN image_blobs ON image_blobs.hash = default_images.image_hash
              WHERE default_images.default_id = default_recipes.id
            ), 0) AS image_bytes FROM default_recipes WHERE default_recipes.updated_at > ? AND default_recipes.updated_at <= ?
            ORDER BY default_recipes.updated_at ASC, default_recipes.id ASC LIMIT ? OFFSET ?`)
              .bind(defaultsSince, until, limit + 1, defaultsOffset).all<{ payload: string; image_bytes: number }>()
            const selected = []
            let responseImageBytes = 0
            for (const row of rows.results) {
              if (selected.length >= limit || (selected.length && responseImageBytes + row.image_bytes > imageResponseBudget)) break
              selected.push(row)
              responseImageBytes += row.image_bytes
            }
            nextDefaultsOffset = rows.results.length > selected.length ? defaultsOffset + selected.length : 0
            for (const row of selected) {
              const recipe = JSON.parse(row.payload) as CloudRecipe
              recipe.images = await readDefaultImages(env, recipe.id)
              defaults.push(recipe)
            }
          } else {
            const rows = await env.DB.prepare('SELECT payload FROM default_recipes WHERE updated_at > ? AND updated_at <= ? ORDER BY updated_at DESC, id ASC').bind(defaultsSince, until).all<{ payload: string }>()
            for (const row of rows.results) {
              const recipe = JSON.parse(row.payload) as CloudRecipe
              recipe.images = await readDefaultImages(env, recipe.id)
              defaults.push(recipe)
            }
          }
        }
        return response(request, env, { recipes, defaults, defaultIds, hiddenDefaults, defaultsResetAt, serverTime: until, defaultsServerTime: until, nextOffset, nextDefaultsOffset })
      }
      return response(request, env, { error: '接口不存在' }, 404)
    } catch (error) {
      console.error('Worker request failed', error)
      if (currentEmail && currentEmail === adminEmail(env)) {
        const reason = error instanceof Error ? error.message.slice(0, 160) : '未知错误'
        return response(request, env, { error: `管理接口错误：${reason}` }, 500)
      }
      return response(request, env, { error: '服务暂时不可用，请稍后重试' }, 500)
    }
  },
}
