import { applyRemoteRecipe, finishAccountReset, getMeta, getSyncSettings, listHiddenDefaults, markRecipeSynced, recipesForPush, setMeta, syncDefaults } from '../db/repo'
import type { CloudRecipe, SyncPullResponse } from '../types'
import { blobToDataUrl, dataUrlToBlob } from '../lib/utils'

let running = false
let queued = false

export class ApiError extends Error {
  constructor(message: string, public status: number) {
    super(message)
    this.name = 'ApiError'
  }
}

function normalizeApiUrl(value: string) {
  const url = value.trim().replace(/\/$/, '')
  if (!/^https?:\/\//.test(url)) throw new Error('请输入有效的 Worker 地址，以 http:// 或 https:// 开头')
  return url
}

export async function request<T>(url: string, options: RequestInit = {}) {
  let response: Response
  try {
    response = await fetch(url, options)
  } catch {
    throw new ApiError('无法连接服务器，请检查网络连接后重试', 0)
  }
  const data = await response.json().catch(() => ({})) as T & { error?: string }
  if (!response.ok) throw new ApiError(data.error || `同步服务返回 ${response.status}`, response.status)
  return data
}

interface AuthResult {
  token: string
  email: string
  username: string
}

export async function loginAccount(apiUrl: string, identifier: string, password: string) {
  const base = normalizeApiUrl(apiUrl)
  return request<AuthResult | { requiresVerification: true; email: string; username: string }>(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier, password }),
  })
}

export async function registerAccount(apiUrl: string, username: string, email: string, password: string) {
  const base = normalizeApiUrl(apiUrl)
  return request<{ requiresVerification?: true; requiresApproval?: true; email: string }>(`${base}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, email: email.trim().toLowerCase(), password }),
  })
}

export async function verifyAccount(apiUrl: string, email: string, code: string) {
  const base = normalizeApiUrl(apiUrl)
  return request<AuthResult>(`${base}/api/auth/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: email.trim().toLowerCase(), code }),
  })
}

export async function requestPasswordReset(apiUrl: string, email: string) {
  const base = normalizeApiUrl(apiUrl)
  return request<{ ok: true }>(`${base}/api/auth/forgot`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email }),
  })
}

export async function resetPassword(apiUrl: string, email: string, code: string, newPassword: string) {
  const base = normalizeApiUrl(apiUrl)
  return request<{ ok: true }>(`${base}/api/auth/reset`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, code, newPassword }),
  })
}

export async function changePassword(apiUrl: string, token: string, currentPassword: string, newPassword: string) {
  const base = normalizeApiUrl(apiUrl)
  return request<AuthResult>(`${base}/api/account/password`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ currentPassword, newPassword }),
  })
}

interface PendingLogout {
  apiUrl: string
  token: string
}

export async function logoutAccount(apiUrl: string, token: string) {
  const base = normalizeApiUrl(apiUrl)
  return request<{ ok: true }>(`${base}/api/account/logout`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  })
}

export async function flushPendingLogouts() {
  const pending = await getMeta<PendingLogout[]>('pendingLogouts', [])
  if (!pending.length) return
  const remaining: PendingLogout[] = []
  for (const item of pending) {
    try {
      await logoutAccount(item.apiUrl, item.token)
    } catch (error) {
      if (!(error instanceof ApiError && (error.status === 401 || error.status === 403))) remaining.push(item)
    }
  }
  await setMeta('pendingLogouts', remaining)
}

export async function revokeLogoutToken(apiUrl: string, token: string) {
  try {
    await logoutAccount(apiUrl, token)
    return true
  } catch (error) {
    if (error instanceof ApiError && (error.status === 401 || error.status === 403)) return true
    const pending = await getMeta<PendingLogout[]>('pendingLogouts', [])
    if (!pending.some((item) => item.token === token)) {
      await setMeta('pendingLogouts', [...pending, { apiUrl, token }])
    }
    return false
  }
}

export async function configureSmtp(apiUrl: string, token: string, smtpPassword: string) {
  const base = normalizeApiUrl(apiUrl)
  return request<{ ok: true }>(`${base}/api/admin/email`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ smtpPassword }),
  })
}

export async function testSmtp(apiUrl: string, token: string) {
  const base = normalizeApiUrl(apiUrl)
  return request<{ ok: true }>(`${base}/api/admin/email/test`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  })
}

export async function syncNow(): Promise<boolean> {
  if (running) {
    queued = true
    return false
  }
  const settings = await getSyncSettings()
  if (navigator.onLine) await flushPendingLogouts()
  if (!settings.enabled || !settings.token || !settings.apiUrl || !navigator.onLine) return false
  running = true
  try {
    const base = normalizeApiUrl(settings.apiUrl)
    const headers = { Authorization: `Bearer ${settings.token}`, 'Content-Type': 'application/json' }
    const accountResetAt = await getMeta('accountResetAt', 0)
    if (accountResetAt) {
      await request(`${base}/api/account/reset`, { method: 'POST', headers })
      await finishAccountReset()
      await setMeta('accountResetAt', 0)
      await setMeta('restoreDefaultsAt', 0)
      await setMeta('lastSyncAt', 0)
      await setMeta('lastDefaultsSyncAt', 0)
    }
    const restoreDefaultsAt = await getMeta('restoreDefaultsAt', 0)
    if (restoreDefaultsAt) {
      await request(`${base}/api/sync/defaults/restore`, { method: 'POST', headers, body: JSON.stringify({ resetAt: restoreDefaultsAt }) })
      await setMeta('restoreDefaultsAt', 0)
    }
    const hiddenDefaults = await listHiddenDefaults()
    if (hiddenDefaults.length) await request(`${base}/api/sync/defaults/hide`, { method: 'POST', headers, body: JSON.stringify({ hidden: hiddenDefaults }) })
    const pending = await recipesForPush()
    let forcePullAll = false
    for (const recipe of pending) {
      const { images, thumbnails: _thumbnails, pendingSync: _pendingSync, ...fields } = recipe
      const cloud: CloudRecipe = {
        ...fields,
        images: recipe.deletedAt ? [] : await Promise.all(images.map(blobToDataUrl)),
      }
      const result = await request<{ ok: true; revision: number; conflict?: boolean; skipped?: boolean; remoteUpdatedAt?: number }>(`${base}/api/sync/push`, {
        method: 'POST', headers, body: JSON.stringify({ recipe: cloud }),
      })
      const needsRemote = Boolean(result.conflict || (result.skipped && (result.remoteUpdatedAt ?? 0) > recipe.updatedAt))
      if (needsRemote) forcePullAll = true
      if (!needsRemote) await markRecipeSynced(recipe.id, recipe.updatedAt, result.revision)
    }

    let since = forcePullAll ? 0 : await getMeta('lastSyncAt', 0)
    const defaultsSince = forcePullAll ? 0 : await getMeta('lastDefaultsSyncAt', 0)
    let offset = 0
    let defaultsOffset = 0
    let until: number | undefined
    let serverTime = since
    let defaultsServerTime = defaultsSince
    do {
      const cursor = new URLSearchParams({ since: String(since), defaultsSince: String(defaultsSince), offset: String(offset), defaultsOffset: '0', pagedImages: '1' })
      if (until) cursor.set('until', String(until))
      const response = await request<SyncPullResponse & { nextOffset: number }>(`${base}/api/sync/pull?${cursor}`, { headers })
      until = response.serverTime
      serverTime = response.serverTime
      defaultsServerTime = response.defaultsServerTime ?? defaultsSince
      for (const remote of response.recipes) {
        const images = await Promise.all(remote.images.map(dataUrlToBlob))
        await applyRemoteRecipe(remote, images)
      }
      if (response.defaults) {
        await syncDefaults(response.defaults, response.hiddenDefaults ?? [], response.defaultsResetAt ?? 0, response.defaultIds)
        defaultsOffset = response.nextDefaultsOffset ?? 0
      }
      offset = response.nextOffset
      if (!response.recipes.length) break
    } while (offset > 0)

    while (defaultsOffset > 0) {
      const cursor = new URLSearchParams({ since: String(since), defaultsSince: String(defaultsSince), until: String(until), offset: '0', defaultsOffset: String(defaultsOffset), pagedImages: '1', recipes: '0' })
      const response = await request<SyncPullResponse>(`${base}/api/sync/pull?${cursor}`, { headers })
      if (!response.defaults) throw new Error('默认菜谱分页响应无效，请稍后重试')
      serverTime = response.serverTime
      defaultsServerTime = response.defaultsServerTime ?? defaultsSince
      await syncDefaults(response.defaults, response.hiddenDefaults ?? [], response.defaultsResetAt ?? 0, response.defaultIds)
      const nextDefaultsOffset = response.nextDefaultsOffset ?? 0
      if (nextDefaultsOffset === defaultsOffset) throw new Error('默认菜谱分页未能推进，请稍后重试')
      defaultsOffset = nextDefaultsOffset
    }

    await setMeta('lastSyncAt', serverTime)
    await setMeta('lastDefaultsSyncAt', defaultsServerTime)
    await setMeta('lastSyncError', '')
    window.dispatchEvent(new Event('cookmate:synced'))
    return true
  } catch (error) {
    const message = error instanceof Error ? error.message : '同步暂时失败'
    await setMeta('lastSyncError', message)
    if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
      await setMeta('syncSettings', { ...settings, token: '', enabled: false })
    }
    return false
  } finally {
    running = false
    if (queued) {
      queued = false
      window.setTimeout(() => void syncNow(), 500)
    }
  }
}

export function startSyncEngine() {
  let timer = 0
  const schedule = () => {
    window.clearTimeout(timer)
    timer = window.setTimeout(() => void syncNow(), 1200)
  }
  const online = () => void syncNow()
  window.addEventListener('cookmate:change', schedule)
  window.addEventListener('online', online)
  const retry = window.setInterval(() => void syncNow(), 30000)
  schedule()
  return () => {
    window.clearTimeout(timer)
    window.clearInterval(retry)
    window.removeEventListener('cookmate:change', schedule)
    window.removeEventListener('online', online)
  }
}
