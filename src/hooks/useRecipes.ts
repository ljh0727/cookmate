import { useLiveQuery } from 'dexie-react-hooks'
import { listRecipes } from '../db/repo'

export function useRecipes() {
  return useLiveQuery(() => listRecipes(), [])
}
