export interface Ingredient {
  name: string
  amount: string
}

export interface Recipe {
  id: string
  title: string
  ingredients: Ingredient[]
  steps: string[]
  category: string
  tags: string[]
  note: string
  images: Blob[]
  thumbnails: Blob[]
  createdAt: number
  updatedAt: number
  deletedAt?: number
  isDefault?: boolean
  defaultSourceId?: string
  defaultSourceOwner?: string
  defaultHiddenAt?: number
  revision?: number
  pendingSync?: boolean
  conflictOf?: string
}

export interface Category {
  id: string
  name: string
  order: number
}

export interface Tag {
  id: string
  name: string
}

export interface MetaEntry {
  key: string
  value: unknown
}

export interface Draft {
  id: string
  recipe: Recipe
  updatedAt: number
}

export interface ImportReport {
  added: number
  updated: number
  skipped: number
  images: number
}

export interface SyncSettings {
  enabled: boolean
  apiUrl: string
  username: string
  email: string
  token: string
}

export interface CloudRecipe extends Omit<Recipe, 'images' | 'thumbnails' | 'pendingSync'> {
  images: string[]
}

export interface HiddenDefault {
  id: string
  hiddenAt: number
}

export interface SyncPullResponse {
  recipes: CloudRecipe[]
  defaults?: CloudRecipe[]
  defaultIds?: string[]
  hiddenDefaults?: HiddenDefault[]
  defaultsResetAt?: number
  defaultsServerTime?: number
  serverTime: number
  nextDefaultsOffset?: number
}

export interface RegistrationRequest {
  email: string
  username: string
  requested_at: number
}

export interface AdminUser {
  email: string
  username: string
  created_at: number
  verified_at: number | null
  disabled_at: number | null
  recipe_count: number
}

export interface AdminRecipe extends CloudRecipe {
  ownerEmail: string
  ownerUsername: string
  imageCount: number
}

export interface AdminAuditEntry {
  id: number
  actor_email: string
  action: string
  target_type: string
  target_id: string
  detail: string
  created_at: number
}
