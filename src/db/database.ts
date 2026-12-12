import Dexie, { type Table } from 'dexie'
import type { Category, Draft, MetaEntry, Recipe, Tag } from '../types'

export class CookMateDatabase extends Dexie {
  recipes!: Table<Recipe, string>
  categories!: Table<Category, string>
  tags!: Table<Tag, string>
  meta!: Table<MetaEntry, string>
  drafts!: Table<Draft, string>

  constructor() {
    super('cookmate')
    this.version(1).stores({
      recipes: 'id, updatedAt, category, *tags, deletedAt',
      categories: 'id, &name, order',
      tags: 'id, &name',
      meta: 'key',
      drafts: 'id, updatedAt',
    })
  }
}

export const db = new CookMateDatabase()
