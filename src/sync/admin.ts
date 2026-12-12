import { request } from './client'
import type { AdminRecipe, AdminUser } from '../types'

function endpoint(apiUrl: string, path: string) {
  return `${apiUrl.replace(/\/$/, '')}${path}`
}

function headers(token: string, json = false): Record<string, string> {
  return json ? { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' } : { Authorization: `Bearer ${token}` }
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

export async function deleteAdminUser(apiUrl: string, token: string, email: string) {
  return request<{ ok: true }>(endpoint(apiUrl, '/api/admin/users'), {
    method: 'DELETE', headers: headers(token, true), body: JSON.stringify({ email }),
  })
}

export async function getAdminRecipes(apiUrl: string, token: string, options: { offset?: number; limit?: number; images?: boolean; id?: string } = {}) {
  const query = new URLSearchParams({ offset: String(options.offset ?? 0), limit: String(options.limit ?? 20) })
  if (options.images) query.set('images', '1')
  if (options.id) query.set('id', options.id)
  return request<{ recipes: AdminRecipe[]; total: number; nextOffset: number }>(endpoint(apiUrl, `/api/admin/recipes?${query}`), { headers: headers(token) })
}
