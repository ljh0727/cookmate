export function tokenizeQuery(query: string) {
  return [...new Set(query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean))]
}
