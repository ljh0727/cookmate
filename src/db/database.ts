import Dexie, { type Table } from 'dexie'
import type { Category, Draft, HiddenDefault, MetaEntry, Recipe, Tag } from '../types'

export class CookMateDatabase extends Dexie {
  recipes!: Table<Recipe, string>
  categories!: Table<Category, string>
  tags!: Table<Tag, string>
  meta!: Table<MetaEntry, string>
  drafts!: Table<Draft, string>
  hiddenDefaults!: Table<HiddenDefault, string>

  constructor() {
    super('cookmate')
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
  }
}

export const db = new CookMateDatabase()
