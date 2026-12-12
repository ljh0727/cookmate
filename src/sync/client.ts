import { applyRemoteRecipe, getMeta, getSyncSettings, listHiddenDefaults, recipesForPush, setMeta, setMeta as saveMeta, syncDefaults } from '../db/repo'
import type { CloudRecipe, SyncPullResponse } from '../types'
import { blobToDataUrl, dataUrlToBlob } from '../lib/utils'

let running = false
let queued = false

function normalizeApiUrl(value: string) {
  const url = value.trim().replace(/\/$/, '')
  if (!/^https?:\/\//.test(url)) throw new Error('请输入有效的 Worker 地址，以 http:// 或 https:// 开头')
  return url
}

export async function request<T>(url: string, options: RequestInit = {}) {
  const response = await fetch(url, options)
  const data = await response.json().catch(() => ({})) as T & { error?: string }
  if (!response.ok) throw new Error(data.error || `同步服务返回 ${response.status}`)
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
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
  })
}

export async function syncNow() {
  if (running) {
    queued = true
    return
  }
  const settings = await getSyncSettings()
  if (!settings.enabled || !settings.token || !settings.apiUrl || !navigator.onLine) return
  running = true
  try {
    const base = normalizeApiUrl(settings.apiUrl)
    const headers = { Authorization: `Bearer ${settings.token}`, 'Content-Type': 'application/json' }
    const accountResetAt = await getMeta('accountResetAt', 0)
    if (accountResetAt) {
      await request(`${base}/api/account/reset`, { method: 'POST', headers })
      await setMeta('accountResetAt', 0)
      await setMeta('restoreDefaultsAt', 0)
      await setMeta('lastPushAt', 0)
      await setMeta('lastSyncAt', 0)
    }
    const restoreDefaultsAt = await getMeta('restoreDefaultsAt', 0)
    if (restoreDefaultsAt) {
      await request(`${base}/api/sync/defaults/restore`, { method: 'POST', headers, body: JSON.stringify({ resetAt: restoreDefaultsAt }) })
      await setMeta('restoreDefaultsAt', 0)
    }
    const hiddenDefaults = await listHiddenDefaults()
    if (hiddenDefaults.length) await request(`${base}/api/sync/defaults/hide`, { method: 'POST', headers, body: JSON.stringify({ hidden: hiddenDefaults }) })
    let lastPushAt = await getMeta('lastPushAt', 0)
    const pending = await recipesForPush(lastPushAt)
    for (const recipe of pending) {
      const { images, thumbnails: _thumbnails, ...fields } = recipe
      const cloud: CloudRecipe = {
        ...fields,
        images: recipe.deletedAt ? [] : await Promise.all(images.map(blobToDataUrl)),
      }
      await request(`${base}/api/sync/push`, { method: 'POST', headers, body: JSON.stringify({ recipe: cloud }) })
      lastPushAt = Math.max(lastPushAt, recipe.updatedAt)
      await setMeta('lastPushAt', lastPushAt)
    }

    const since = await getMeta('lastSyncAt', 0)
    let offset = 0
    let until: number | undefined
    let serverTime = since
    do {
      const cursor = new URLSearchParams({ since: String(since), offset: String(offset) })
      if (until) cursor.set('until', String(until))
      const response = await request<SyncPullResponse & { nextOffset: number }>(`${base}/api/sync/pull?${cursor}`, { headers })
      until = response.serverTime
      serverTime = response.serverTime
      for (const remote of response.recipes) {
        const images = await Promise.all(remote.images.map(dataUrlToBlob))
        await applyRemoteRecipe(remote, images)
      }
      if (response.defaults) await syncDefaults(response.defaults, response.hiddenDefaults ?? [], response.defaultsResetAt ?? 0)
      offset = response.nextOffset
      if (!response.recipes.length) break
    } while (offset > 0)

    await setMeta('lastSyncAt', serverTime)
    await setMeta('lastSyncError', '')
    window.dispatchEvent(new Event('cookmate:synced'))
  } catch (error) {
    await saveMeta('lastSyncError', error instanceof Error ? error.message : '同步暂时失败')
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
  let retry = 0
  const schedule = () => {
    window.clearTimeout(timer)
    timer = window.setTimeout(() => void syncNow(), 1200)
  }
  const online = () => void syncNow()
  window.addEventListener('cookmate:change', schedule)
  window.addEventListener('online', online)
  retry = window.setInterval(() => void syncNow(), 30000)
  schedule()
  return () => {
    window.clearTimeout(timer)
    window.clearInterval(retry)
    window.removeEventListener('cookmate:change', schedule)
    window.removeEventListener('online', online)
  }
}
