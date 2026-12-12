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

export interface CloudRecipe extends Omit<Recipe, 'images' | 'thumbnails'> {
  images: string[]
}

export interface SyncPullResponse {
  recipes: CloudRecipe[]
  serverTime: number
  hasMore: boolean
}
