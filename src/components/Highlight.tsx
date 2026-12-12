import { tokenizeQuery } from '../lib/search'

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function Highlight({ text, query }: { text: string; query: string }) {
  const terms = tokenizeQuery(query)
  if (!terms.length) return <>{text}</>
  const pattern = new RegExp(`(${terms.map(escapeRegExp).join('|')})`, 'gi')
  return (
    <>
      {text.split(pattern).map((part, index) =>
        terms.includes(part.toLocaleLowerCase()) ? <mark key={index}>{part}</mark> : part,
      )}
    </>
  )
}
