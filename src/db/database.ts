import Dexie, { type Table } from 'dexie'
import type { Category, Draft, HiddenDefault, MetaEntry, Recipe, Tag } from '../types'

const ACTIVE_ACCOUNT_KEY = 'cookmate.activeAccount'

export function activeAccount() {
  try {
    return localStorage.getItem(ACTIVE_ACCOUNT_KEY)?.trim().toLowerCase() ?? ''
  } catch {
    return ''
  }
}

export function setActiveAccount(email: string) {
  localStorage.setItem(ACTIVE_ACCOUNT_KEY, email.trim().toLowerCase())
}

export class CookMateDatabase extends Dexie {
  recipes!: Table<Recipe, string>
  categories!: Table<Category, string>
  tags!: Table<Tag, string>
  meta!: Table<MetaEntry, string>
  drafts!: Table<Draft, string>
  hiddenDefaults!: Table<HiddenDefault, string>

  constructor(email = activeAccount()) {
    super(email ? `cookmate-account-${encodeURIComponent(email)}` : 'cookmate')
    this.version(1).stores({
      recipes: 'id, updatedAt, category, *tags, deletedAt',
      categories: 'id, &name, order',
      tags: 'id, &name',
      meta: 'key',
      drafts: 'id, updatedAt',
    })
    this.version(2).stores({
      hiddenDefaults: 'id, hiddenAt',
    })
    this.version(3).stores({
      recipes: 'id, updatedAt, category, *tags, deletedAt, pendingSync',
    }).upgrade((transaction) => transaction.table<Recipe>('recipes').toCollection().modify((recipe) => {
      if (!recipe.isDefault) recipe.pendingSync = true
    }))
  }
}

export function databaseFor(email: string) {
  return new CookMateDatabase(email)
}

export const db = new CookMateDatabase()
