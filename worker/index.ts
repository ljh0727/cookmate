import bcrypt from 'bcryptjs'
import { encryptSmtpPassword, sendVerificationEmail } from './email'

interface Env {
  DB: D1Database
  AUTH_SECRET: string
  ALLOWED_ORIGINS?: string
  SMTP_USERNAME: string
  ADMIN_EMAIL?: string
  SMTP_PASSWORD?: string
  SMTP_HOST?: string
}

interface CloudRecipe {
  id: string
  title: string
  updatedAt: number
  deletedAt?: number
  images: string[]
  [key: string]: unknown
}

const encoder = new TextEncoder()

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

async function createToken(email: string, secret: string) {
  const payload = base64url(encoder.encode(JSON.stringify({ sub: email, exp: Date.now() + 30 * 24 * 60 * 60 * 1000 })))
  const signature = await crypto.subtle.sign('HMAC', await key(secret), encoder.encode(payload))
  return `${payload}.${base64url(signature)}`
}

async function authenticatedEmail(request: Request, env: Env) {
  const token = request.headers.get('Authorization')?.replace(/^Bearer /, '')
  const [payload, signature] = token?.split('.') ?? []
  if (!payload || !signature) return null
  const valid = await crypto.subtle.verify('HMAC', await key(env.AUTH_SECRET), fromBase64url(signature), encoder.encode(payload))
  if (!valid) return null
  try {
    const data = JSON.parse(new TextDecoder().decode(fromBase64url(payload))) as { sub: string; exp: number }
    if (data.exp <= Date.now()) return null
    const user = await env.DB.prepare('SELECT disabled_at FROM users WHERE email = ?').bind(data.sub).first<{ disabled_at: number | null }>()
    return user && !user.disabled_at ? data.sub : null
  } catch {
    return null
  }
}

function corsOrigin(request: Request, env: Env) {
  const origin = request.headers.get('Origin') ?? ''
  const allowed = env.ALLOWED_ORIGINS?.split(',').map((item) => item.trim()).filter(Boolean)
  return !allowed?.length ? '*' : allowed.includes(origin) ? origin : 'null'
}

function response(request: Request, env: Env, data: unknown, status = 200) {
  return new Response(status === 204 ? null : JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': corsOrigin(request, env),
      'Access-Control-Allow-Headers': 'Authorization, Content-Type',
      'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
      'Cache-Control': 'no-store',
    },
  })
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

async function signVerification(email: string, code: string, secret: string) {
  return crypto.subtle.sign('HMAC', await key(secret), encoder.encode(`${email}:${code}`))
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
  return typeof recipe.id === 'string' && recipe.id.length <= 100 && typeof recipe.title === 'string' &&
    Number.isFinite(recipe.updatedAt) && Array.isArray(recipe.images) && recipe.images.length <= 9 &&
    recipe.images.every((image) => typeof image === 'string' && image.length < 8_000_000)
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === 'OPTIONS') return response(request, env, null, 204)
    const url = new URL(request.url)
    let currentEmail = ''
    try {
      if (url.pathname === '/api/health') return response(request, env, { ok: true })
      if (request.method === 'POST' && url.pathname === '/api/auth/register') {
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
        const pending = await env.DB.prepare('SELECT * FROM verification_codes WHERE email = ? OR username = ?').bind(email, username).first<PendingRegistration>()
        if (pending && pending.email !== email) return response(request, env, { error: '这个用户名正在等待邮箱验证' }, 409)
        const now = Date.now()
        if (pending && now - pending.last_sent_at < 60_000) return response(request, env, { error: '验证码已发送，请 60 秒后再试' }, 429)
        const registrationSetting = await env.DB.prepare('SELECT value FROM settings WHERE key = ?').bind('registration_open').first<{ value: string }>()
        if (registrationSetting?.value === '0') {
          const requestExisting = await env.DB.prepare('SELECT email, username FROM registration_requests WHERE email = ? OR username = ?').bind(email, username).first<{ email: string; username: string }>()
          if (requestExisting && requestExisting.email !== email) return response(request, env, { error: '这个用户名已有待审核申请' }, 409)
          await env.DB.batch([
            env.DB.prepare('DELETE FROM verification_codes WHERE email = ?').bind(email),
            env.DB.prepare('INSERT INTO registration_requests (email, username, password_hash, requested_at) VALUES (?, ?, ?, ?) ON CONFLICT(email) DO UPDATE SET password_hash = excluded.password_hash, requested_at = excluded.requested_at')
              .bind(email, username, bcrypt.hashSync(password, 12), Date.now()),
          ])
          return response(request, env, { requiresApproval: true, email })
        }
        await env.DB.prepare('DELETE FROM registration_requests WHERE email = ?').bind(email).run()

        const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, '0')
        const signature = base64url(await signVerification(email, code, env.AUTH_SECRET))
        const passwordHash = bcrypt.hashSync(password, 12)
        try {
          await sendVerificationEmail(env, email, code)
        } catch (error) {
          console.error('SMTP send failed', error)
          return response(request, env, { error: '验证码发送失败，请稍后重试或联系管理员检查邮件配置' }, 502)
        }
        if (pending) {
          await env.DB.prepare('UPDATE verification_codes SET password_hash = ?, code_signature = ?, expires_at = ?, attempts = 0, last_sent_at = ? WHERE email = ?')
            .bind(passwordHash, signature, now + 10 * 60_000, now, email).run()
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
        const pending = await env.DB.prepare('SELECT * FROM verification_codes WHERE email = ?').bind(email).first<PendingRegistration>()
        if (!pending) return response(request, env, { error: '没有待验证的注册记录，请重新注册' }, 404)
        if (pending.expires_at <= Date.now()) {
          await env.DB.prepare('DELETE FROM verification_codes WHERE email = ?').bind(email).run()
          return response(request, env, { error: '验证码已过期，请重新注册' }, 410)
        }
        if (pending.attempts >= 5) return response(request, env, { error: '尝试次数过多，请重新发送验证码' }, 429)
        const valid = await crypto.subtle.verify('HMAC', await key(env.AUTH_SECRET), fromBase64url(pending.code_signature), encoder.encode(`${email}:${code}`))
        if (!valid) {
          await env.DB.prepare('UPDATE verification_codes SET attempts = attempts + 1 WHERE email = ?').bind(email).run()
          return response(request, env, { error: '验证码不正确' }, 401)
        }
        const existing = await env.DB.prepare('SELECT email, username, verified_at FROM users WHERE email = ? OR username = ?').bind(email, pending.username).first<{ email: string; username: string; verified_at: number | null }>()
        if (existing?.verified_at) {
          await env.DB.prepare('DELETE FROM verification_codes WHERE email = ?').bind(email).run()
          return response(request, env, { error: '邮箱或用户名已经注册，请直接登录' }, 409)
        }
        const now = Date.now()
        if (existing && !existing.verified_at) {
          await env.DB.batch([
            env.DB.prepare('UPDATE users SET verified_at = ? WHERE email = ?').bind(now, email),
            env.DB.prepare('DELETE FROM verification_codes WHERE email = ?').bind(email),
          ])
          return response(request, env, { email, username: existing.username, token: await createToken(email, env.AUTH_SECRET) })
        }
        await env.DB.batch([
          env.DB.prepare('INSERT INTO users (email, username, password_hash, created_at, verified_at) VALUES (?, ?, ?, ?, ?)').bind(email, pending.username, pending.password_hash, now, now),
          env.DB.prepare('DELETE FROM verification_codes WHERE email = ?').bind(email),
        ])
        return response(request, env, { email, username: pending.username, token: await createToken(email, env.AUTH_SECRET) })
      }

      if (request.method === 'POST' && url.pathname === '/api/auth/login') {
        const body = await request.json() as { identifier?: string; password?: string }
        const identifier = body.identifier?.trim().toLocaleLowerCase() ?? ''
        const password = body.password ?? ''
        if (!identifier || !validPassword(password)) return response(request, env, { error: '请输入用户名或邮箱，以及正确格式的密码' }, 400)
        const user = await env.DB.prepare('SELECT email, username, password_hash, disabled_at, verified_at FROM users WHERE email = ? OR username = ?').bind(identifier, identifier).first<{ email: string; username: string; password_hash: string; disabled_at: number | null; verified_at: number | null }>()
        if (!user || !bcrypt.compareSync(password, user.password_hash)) return response(request, env, { error: '用户名、邮箱或密码不正确' }, 401)
        if (user.disabled_at) return response(request, env, { error: '这个账号已被封禁，请联系管理员' }, 403)
        if (!user.verified_at) {
          const pending = await env.DB.prepare('SELECT last_sent_at FROM verification_codes WHERE email = ?').bind(user.email).first<{ last_sent_at: number }>()
          const now = Date.now()
          if (pending && now - pending.last_sent_at < 60_000) return response(request, env, { error: '首次登录验证码已发送，请 60 秒后再试' }, 429)
          const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, '0')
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
        return response(request, env, { email: user.email, username: user.username, token: await createToken(user.email, env.AUTH_SECRET) })
      }

      currentEmail = await authenticatedEmail(request, env) ?? ''
      const email = currentEmail
      if (!email) return response(request, env, { error: '登录已失效，请重新登录' }, 401)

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
          await env.DB.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').bind('registration_open', body.open ? '1' : '0').run()
          return response(request, env, { ok: true, registrationOpen: body.open })
        }
      }

      if (url.pathname === '/api/admin/registration/approve' && request.method === 'POST') {
        if (email !== adminEmail(env)) return response(request, env, { error: '只有最高管理员可以审核注册' }, 403)
        const body = await request.json() as { email?: string }
        const accountEmail = body.email?.trim().toLowerCase() ?? ''
        const pending = await env.DB.prepare('SELECT * FROM registration_requests WHERE email = ?').bind(accountEmail).first<{ email: string; username: string; password_hash: string }>()
        if (!pending) return response(request, env, { error: '注册申请不存在' }, 404)
        const existing = await env.DB.prepare('SELECT email, username FROM users WHERE email = ? OR username = ?').bind(accountEmail, pending.username).first()
        if (existing) return response(request, env, { error: '用户名或邮箱已经注册，不能重复通过' }, 409)
        const now = Date.now()
        await env.DB.batch([
          env.DB.prepare('INSERT INTO users (email, username, password_hash, created_at, verified_at) VALUES (?, ?, ?, ?, NULL)').bind(accountEmail, pending.username, pending.password_hash, now),
          env.DB.prepare('DELETE FROM registration_requests WHERE email = ?').bind(accountEmail),
          env.DB.prepare('DELETE FROM verification_codes WHERE email = ?').bind(accountEmail),
        ])
        return response(request, env, { ok: true, email: accountEmail, username: pending.username })
      }

      if (url.pathname === '/api/admin/registration/reject' && request.method === 'POST') {
        if (email !== adminEmail(env)) return response(request, env, { error: '只有最高管理员可以审核注册' }, 403)
        const body = await request.json() as { email?: string }
        const accountEmail = body.email?.trim().toLowerCase() ?? ''
        await env.DB.prepare('DELETE FROM registration_requests WHERE email = ?').bind(accountEmail).run()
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
          await env.DB.prepare('INSERT INTO users (email, username, password_hash, created_at, verified_at) VALUES (?, ?, ?, ?, ?)')
            .bind(accountEmail, username, bcrypt.hashSync(password, 12), now, now).run()
          await env.DB.prepare('DELETE FROM verification_codes WHERE email = ? OR username = ?').bind(accountEmail, username).run()
          return response(request, env, { ok: true, user: { email: accountEmail, username, created_at: now, verified_at: now, disabled_at: null, recipe_count: 0 } })
        }
        if (request.method === 'PATCH') {
          const body = await request.json() as { email?: string; action?: 'ban' | 'unban' }
          const accountEmail = body.email?.trim().toLowerCase() ?? ''
          if (accountEmail === email) return response(request, env, { error: '最高管理员不能封禁自己' }, 400)
          if (!['ban', 'unban'].includes(body.action ?? '')) return response(request, env, { error: '不支持的操作' }, 400)
          const result = await env.DB.prepare('UPDATE users SET disabled_at = ? WHERE email = ?').bind(body.action === 'ban' ? Date.now() : null, accountEmail).run()
          if (!result.meta.changes) return response(request, env, { error: '账号不存在' }, 404)
          return response(request, env, { ok: true })
        }
        if (request.method === 'DELETE') {
          const body = await request.json() as { email?: string }
          const accountEmail = body.email?.trim().toLowerCase() ?? ''
          if (accountEmail === email) return response(request, env, { error: '最高管理员不能删除自己' }, 400)
          const existing = await env.DB.prepare('SELECT email FROM users WHERE email = ?').bind(accountEmail).first()
          if (!existing) return response(request, env, { error: '账号不存在' }, 404)
          await env.DB.batch([
            env.DB.prepare('DELETE FROM recipe_images WHERE user_id = ?').bind(accountEmail),
            env.DB.prepare('DELETE FROM recipes WHERE user_id = ?').bind(accountEmail),
            env.DB.prepare('DELETE FROM verification_codes WHERE email = ?').bind(accountEmail),
            env.DB.prepare('DELETE FROM users WHERE email = ?').bind(accountEmail),
          ])
          return response(request, env, { ok: true })
        }
      }

      if (url.pathname === '/api/admin/recipes' && request.method === 'GET') {
        if (email !== adminEmail(env)) return response(request, env, { error: '只有最高管理员可以查看全部菜谱' }, 403)
        const recipeId = url.searchParams.get('id')
        const offset = Math.max(0, Number(url.searchParams.get('offset')) || 0)
        const limit = Math.min(50, Math.max(1, Number(url.searchParams.get('limit')) || 20))
        const includeImages = url.searchParams.get('images') === '1' || Boolean(recipeId)
        const totalResult = await env.DB.prepare("SELECT COUNT(*) AS total FROM recipes WHERE json_extract(payload, '$.deletedAt') IS NULL").first<{ total: number }>()
        const query = recipeId
          ? env.DB.prepare("SELECT recipes.user_id, recipes.payload, users.username FROM recipes JOIN users ON users.email = recipes.user_id WHERE recipes.id = ? AND json_extract(recipes.payload, '$.deletedAt') IS NULL").bind(recipeId)
          : env.DB.prepare("SELECT recipes.user_id, recipes.payload, users.username FROM recipes JOIN users ON users.email = recipes.user_id WHERE json_extract(recipes.payload, '$.deletedAt') IS NULL ORDER BY recipes.updated_at DESC, recipes.id ASC LIMIT ? OFFSET ?").bind(limit, offset)
        const rows = await query.all<{ user_id: string; payload: string; username: string }>()
        if (recipeId && !rows.results.length) return response(request, env, { error: '菜谱不存在' }, 404)
        const recipes = []
        for (const row of rows.results) {
          const recipe = JSON.parse(row.payload) as CloudRecipe
          const imageCount = recipe.images.length
          if (includeImages) {
            const images = await env.DB.prepare('SELECT image_data FROM recipe_images WHERE user_id = ? AND recipe_id = ? ORDER BY position ASC').bind(row.user_id, recipe.id).all<{ image_data: string }>()
            recipe.images = images.results.map((image) => image.image_data)
          }
          recipes.push({ ...recipe, ownerEmail: row.user_id, ownerUsername: row.username, imageCount })
        }
        return response(request, env, { recipes, total: totalResult?.total ?? 0, nextOffset: offset + rows.results.length < (totalResult?.total ?? 0) ? offset + rows.results.length : 0 })
      }

      if (url.pathname === '/api/admin/defaults') {
        if (email !== adminEmail(env)) return response(request, env, { error: '只有最高管理员可以管理默认菜谱' }, 403)
        if (request.method === 'GET') {
          const rows = await env.DB.prepare('SELECT default_recipes.*, users.username AS source_username FROM default_recipes JOIN users ON users.email = default_recipes.source_user_id ORDER BY default_recipes.updated_at DESC').all<{ id: string; source_user_id: string; source_recipe_id: string; payload: string; created_at: number; updated_at: number; source_username: string }>()
          const defaults = rows.results.map((row) => {
            const recipe = JSON.parse(row.payload) as CloudRecipe
            return { ...recipe, ownerEmail: row.source_user_id, ownerUsername: row.source_username, imageCount: recipe.images.length, sourceRecipeId: row.source_recipe_id }
          })
          return response(request, env, { defaults })
        }
        if (request.method === 'POST') {
          const body = await request.json() as { recipeId?: string }
          const sourceId = body.recipeId ?? ''
          const source = await env.DB.prepare("SELECT user_id, payload FROM recipes WHERE id = ? AND json_extract(payload, '$.deletedAt') IS NULL").bind(sourceId).first<{ user_id: string; payload: string }>()
          if (!source) return response(request, env, { error: '原菜谱不存在或已删除' }, 404)
          const existing = await env.DB.prepare('SELECT id FROM default_recipes WHERE source_recipe_id = ?').bind(sourceId).first()
          if (existing) return response(request, env, { error: '这道菜已经在默认菜谱中' }, 409)
          const sourceImages = await env.DB.prepare('SELECT image_data FROM recipe_images WHERE user_id = ? AND recipe_id = ? ORDER BY position ASC').bind(source.user_id, sourceId).all<{ image_data: string }>()
          const defaultId = crypto.randomUUID()
          const now = Date.now()
          const sourceRecipe = JSON.parse(source.payload) as CloudRecipe
          const images = sourceImages.results.map((image) => image.image_data)
          const payload: CloudRecipe = { ...sourceRecipe, id: defaultId, defaultSourceId: sourceId, createdAt: now, updatedAt: now, images: images.map((_, index) => `${index}.jpg`) }
          await env.DB.batch([
            env.DB.prepare('INSERT INTO default_recipes (id, source_user_id, source_recipe_id, payload, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)').bind(defaultId, source.user_id, sourceId, JSON.stringify(payload), now, now),
            ...images.map((image, position) => env.DB.prepare('INSERT INTO default_images (default_id, position, image_data) VALUES (?, ?, ?)').bind(defaultId, position, image)),
          ])
          return response(request, env, { ok: true, defaultId })
        }
        if (request.method === 'DELETE') {
          const body = await request.json() as { defaultId?: string }
          const defaultId = body.defaultId ?? ''
          await env.DB.batch([
            env.DB.prepare('DELETE FROM default_images WHERE default_id = ?').bind(defaultId),
            env.DB.prepare('DELETE FROM hidden_defaults WHERE default_id = ?').bind(defaultId),
            env.DB.prepare('DELETE FROM default_recipes WHERE id = ?').bind(defaultId),
          ])
          return response(request, env, { ok: true })
        }
      }

      if (url.pathname === '/api/admin/recipes' && request.method === 'DELETE') {
        if (email !== adminEmail(env)) return response(request, env, { error: '只有最高管理员可以删除其他用户的菜谱' }, 403)
        const body = await request.json() as { recipeId?: string }
        const sourceId = body.recipeId ?? ''
        const source = await env.DB.prepare('SELECT user_id FROM recipes WHERE id = ?').bind(sourceId).first<{ user_id: string }>()
        if (!source) return response(request, env, { error: '菜谱不存在' }, 404)
        const related = await env.DB.prepare('SELECT id FROM default_recipes WHERE source_recipe_id = ?').bind(sourceId).all<{ id: string }>()
        const now = Date.now()
        await env.DB.batch([
          env.DB.prepare('DELETE FROM recipe_images WHERE user_id = ? AND recipe_id = ?').bind(source.user_id, sourceId),
          env.DB.prepare("UPDATE recipes SET payload = json_set(payload, '$.deletedAt', ?, '$.updatedAt', ?), updated_at = ?, synced_at = ? WHERE id = ?").bind(now, now, now, now, sourceId),
          ...related.results.flatMap((item) => [
            env.DB.prepare('DELETE FROM default_images WHERE default_id = ?').bind(item.id),
            env.DB.prepare('DELETE FROM hidden_defaults WHERE default_id = ?').bind(item.id),
            env.DB.prepare('DELETE FROM default_recipes WHERE id = ?').bind(item.id),
          ]),
        ])
        return response(request, env, { ok: true, removedDefaults: related.results.length })
      }

      if (request.method === 'POST' && url.pathname === '/api/admin/email') {
        if (email !== adminEmail(env)) return response(request, env, { error: '只有管理员可以配置邮件服务' }, 403)
        const body = await request.json() as { smtpPassword?: string }
        const smtpPassword = body.smtpPassword?.trim() ?? ''
        if (smtpPassword.length < 6 || smtpPassword.length > 128) return response(request, env, { error: '请输入有效的 SMTP 授权码' }, 400)
        const encrypted = await encryptSmtpPassword(smtpPassword, env.AUTH_SECRET)
        await env.DB.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').bind('smtp_password', encrypted).run()
        return response(request, env, { ok: true })
      }

      if (request.method === 'POST' && url.pathname === '/api/admin/email/test') {
        if (email !== adminEmail(env)) return response(request, env, { error: '只有管理员可以测试邮件服务' }, 403)
        const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, '0')
        try {
          await sendVerificationEmail(env, email, code)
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
        await env.DB.batch([
          ...owned.results.flatMap((recipe) => [
            env.DB.prepare('DELETE FROM recipe_images WHERE user_id = ? AND recipe_id = ?').bind(email, recipe.id),
            env.DB.prepare("UPDATE recipes SET payload = json_set(payload, '$.deletedAt', ?, '$.updatedAt', ?), updated_at = ?, synced_at = ? WHERE user_id = ? AND id = ?").bind(now, now, now, now, email, recipe.id),
          ]),
          env.DB.prepare('DELETE FROM hidden_defaults WHERE user_id = ?').bind(email),
          env.DB.prepare('INSERT INTO default_preferences (user_id, reset_at) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET reset_at = MAX(reset_at, excluded.reset_at)').bind(email, now),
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
        if (!validRecipe(body.recipe)) return response(request, env, { error: '菜谱数据格式无效' }, 400)
        const recipe = body.recipe
        const existing = await env.DB.prepare('SELECT updated_at FROM recipes WHERE user_id = ? AND id = ?').bind(email, recipe.id).first<{ updated_at: number }>()
        if (existing && existing.updated_at >= recipe.updatedAt) return response(request, env, { ok: true, skipped: true })
        const images = recipe.deletedAt ? [] : [...recipe.images]
        if (!images.every((image) => /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(image))) {
          return response(request, env, { error: '图片编码无效' }, 400)
        }
        recipe.images = images.map((_, index) => `${index}.jpg`)
        const statements = [
          env.DB.prepare('DELETE FROM recipe_images WHERE user_id = ? AND recipe_id = ?').bind(email, recipe.id),
          ...images.map((image, position) => env.DB.prepare('INSERT INTO recipe_images (user_id, recipe_id, position, image_data) VALUES (?, ?, ?, ?)').bind(email, recipe.id, position, image)),
          env.DB.prepare('INSERT INTO recipes (user_id, id, payload, updated_at, synced_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(user_id, id) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at, synced_at = excluded.synced_at')
            .bind(email, recipe.id, JSON.stringify(recipe), recipe.updatedAt, Date.now()),
        ]
        await env.DB.batch(statements)
        return response(request, env, { ok: true })
      }

      if (request.method === 'GET' && url.pathname === '/api/sync/pull') {
        const since = Math.max(0, Number(url.searchParams.get('since')) || 0)
        const until = Math.max(since, Number(url.searchParams.get('until')) || Date.now())
        const offset = Math.max(0, Number(url.searchParams.get('offset')) || 0)
        const limit = 20
        const rows = await env.DB.prepare('SELECT payload FROM recipes WHERE user_id = ? AND synced_at > ? AND synced_at <= ? ORDER BY synced_at ASC, id ASC LIMIT ? OFFSET ?')
          .bind(email, since, until, limit + 1, offset).all<{ payload: string }>()
        const hasMore = rows.results.length > limit
        const selected = rows.results.slice(0, limit)
        const recipes = []
        for (const row of selected) {
          const recipe = JSON.parse(row.payload) as CloudRecipe
          if (recipe.deletedAt) recipe.images = []
          else {
            const images = await env.DB.prepare('SELECT image_data FROM recipe_images WHERE user_id = ? AND recipe_id = ? ORDER BY position ASC').bind(email, recipe.id).all<{ image_data: string }>()
            recipe.images = images.results.map((image) => image.image_data)
          }
          recipes.push(recipe)
        }
        let defaults: CloudRecipe[] = []
        let hiddenDefaults: Array<{ id: string; hiddenAt: number }> = []
        let defaultsResetAt = 0
        if (offset === 0) {
          const preference = await env.DB.prepare('SELECT reset_at FROM default_preferences WHERE user_id = ?').bind(email).first<{ reset_at: number }>()
          defaultsResetAt = preference?.reset_at ?? 0
          const hidden = await env.DB.prepare('SELECT default_id, hidden_at FROM hidden_defaults WHERE user_id = ?').bind(email).all<{ default_id: string; hidden_at: number }>()
          hiddenDefaults = hidden.results.map((item) => ({ id: item.default_id, hiddenAt: item.hidden_at }))
          const rows = await env.DB.prepare('SELECT payload FROM default_recipes ORDER BY updated_at DESC').all<{ payload: string }>()
          for (const row of rows.results) {
            const recipe = JSON.parse(row.payload) as CloudRecipe
            const images = await env.DB.prepare('SELECT image_data FROM default_images WHERE default_id = ? ORDER BY position ASC').bind(recipe.id).all<{ image_data: string }>()
            recipe.images = images.results.map((image) => image.image_data)
            defaults.push(recipe)
          }
        }
        return response(request, env, { recipes, defaults, hiddenDefaults, defaultsResetAt, serverTime: until, nextOffset: hasMore ? offset + limit : 0 })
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
