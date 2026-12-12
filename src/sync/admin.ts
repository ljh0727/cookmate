import { request } from './client'
import type { AdminAuditEntry, AdminRecipe, AdminUser, RegistrationRequest } from '../types'

function endpoint(apiUrl: string, path: string) {
  return `${apiUrl.replace(/\/$/, '')}${path}`
}

function headers(token: string, json = false): Record<string, string> {
  return json ? { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' } : { Authorization: `Bearer ${token}` }
}

export async function getAdminRegistration(apiUrl: string, token: string) {
  return request<{ registrationOpen: boolean; requests: RegistrationRequest[] }>(endpoint(apiUrl, '/api/admin/registration'), { headers: headers(token) })
}

export async function setRegistrationOpen(apiUrl: string, token: string, open: boolean) {
  return request<{ ok: true; registrationOpen: boolean }>(endpoint(apiUrl, '/api/admin/registration'), {
    method: 'PATCH', headers: headers(token, true), body: JSON.stringify({ open }),
  })
}

export async function reviewRegistration(apiUrl: string, token: string, email: string, approved: boolean) {
  return request<{ ok: true }>(endpoint(apiUrl, `/api/admin/registration/${approved ? 'approve' : 'reject'}`), {
    method: 'POST', headers: headers(token, true), body: JSON.stringify({ email }),
  })
}

export async function listAdminUsers(apiUrl: string, token: string) {
  return request<{ users: AdminUser[] }>(endpoint(apiUrl, '/api/admin/users'), { headers: headers(token) })
}

export async function createAdminUser(apiUrl: string, token: string, username: string, email: string, password: string) {
  return request<{ ok: true; user: AdminUser }>(endpoint(apiUrl, '/api/admin/users'), {
    method: 'POST', headers: headers(token, true), body: JSON.stringify({ username, email, password }),
  })
}

export async function setAdminUserBanned(apiUrl: string, token: string, email: string, banned: boolean) {
  return request<{ ok: true }>(endpoint(apiUrl, '/api/admin/users'), {
    method: 'PATCH', headers: headers(token, true), body: JSON.stringify({ email, action: banned ? 'ban' : 'unban' }),
  })
}

export async function deleteAdminUser(apiUrl: string, token: string, email: string, removeDefaults: boolean) {
  return request<{ ok: true }>(endpoint(apiUrl, '/api/admin/users'), {
    method: 'DELETE', headers: headers(token, true), body: JSON.stringify({ email, removeDefaults }),
  })
}

export async function listAdminDefaults(apiUrl: string, token: string) {
  return request<{ defaults: AdminRecipe[] }>(endpoint(apiUrl, '/api/admin/defaults'), { headers: headers(token) })
}

export async function publishAdminDefault(apiUrl: string, token: string, recipeId: string, ownerEmail: string) {
  return request<{ ok: true; defaultId: string }>(endpoint(apiUrl, '/api/admin/defaults'), {
    method: 'POST', headers: headers(token, true), body: JSON.stringify({ recipeId, ownerEmail }),
  })
}

export async function removeAdminDefault(apiUrl: string, token: string, defaultId: string) {
  return request<{ ok: true }>(endpoint(apiUrl, '/api/admin/defaults'), {
    method: 'DELETE', headers: headers(token, true), body: JSON.stringify({ defaultId }),
  })
}

export async function deleteAdminRecipe(apiUrl: string, token: string, recipeId: string, ownerEmail: string) {
  return request<{ ok: true; removedDefaults: number }>(endpoint(apiUrl, '/api/admin/recipes'), {
    method: 'DELETE', headers: headers(token, true), body: JSON.stringify({ recipeId, ownerEmail }),
  })
}

export async function getAdminRecipes(apiUrl: string, token: string, options: { offset?: number; limit?: number; images?: boolean; id?: string; ownerEmail?: string } = {}) {
  const query = new URLSearchParams({ offset: String(options.offset ?? 0), limit: String(options.limit ?? 20) })
  if (options.images) query.set('images', '1')
  if (options.id) query.set('id', options.id)
  if (options.ownerEmail) query.set('owner', options.ownerEmail)
  return request<{ recipes: AdminRecipe[]; total: number; nextOffset: number }>(endpoint(apiUrl, `/api/admin/recipes?${query}`), { headers: headers(token) })
}

export async function getAdminAudit(apiUrl: string, token: string) {
  return request<{ entries: AdminAuditEntry[] }>(endpoint(apiUrl, '/api/admin/audit?limit=100'), { headers: headers(token) })
}

export interface CloudBackup {
  format: 'cookmate-d1'
  version: 3
  exportedAt: number
  tables: Record<string, Array<Record<string, unknown>>>
}

export interface StorageStats {
  uniqueImages: number
  binaryBytes: number
  legacyImages: number
  legacyBase64Bytes: number
  recipeTextBytes: number
}

export async function getStorageStats(apiUrl: string, token: string) {
  return request<{ storage: StorageStats }>(endpoint(apiUrl, '/api/admin/storage'), { headers: headers(token) })
}

export async function migrateStorage(apiUrl: string, token: string) {
  return request<{ ok: true; migrated: number; savedBytes: number } & StorageStats>(endpoint(apiUrl, '/api/admin/storage'), {
    method: 'POST', headers: headers(token),
  })
}

export const cloudBackupTables = ['users', 'verification_codes', 'password_resets', 'recipes', 'recipe_images', 'settings', 'default_recipes', 'default_images', 'hidden_defaults', 'default_preferences', 'registration_requests', 'rate_limit_buckets', 'revoked_tokens', 'image_blobs', 'audit_log'] as const

export async function downloadCloudBackupTable(apiUrl: string, token: string, table: typeof cloudBackupTables[number], offset: number, audit = false) {
  return request<{ table: string; version: 3; rows: Array<Record<string, unknown>>; nextOffset: number }>(endpoint(apiUrl, '/api/admin/backup'), {
    method: 'POST', headers: headers(token, true), body: JSON.stringify({ table, offset, audit }),
  })
}
