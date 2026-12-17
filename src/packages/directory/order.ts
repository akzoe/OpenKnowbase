type Position = { id: number; position: number }
type Entry = Position & { section: Position | null }

// Sections first, ungrouped notes last. IDs break ties at both levels.
export function compareNotes(a: Entry, b: Entry) {
  return Number(!a.section) - Number(!b.section)
    || (a.section?.position ?? 0) - (b.section?.position ?? 0)
    || (a.section?.id ?? 0) - (b.section?.id ?? 0)
    || a.position - b.position || a.id - b.id
}

function columns(note: 'n' | 'current', section: 's' | 'cs') {
  return [`${section}.id IS NULL`, `COALESCE(${section}.position,0)`, `COALESCE(${section}.id,0)`, `${note}.position`, `${note}.id`]
}

const candidate = columns('n', 's')
export const directoryOrder = candidate.join(',')
export function adjacent(direction: 'previous' | 'next') {
  const previous = direction === 'previous'
  const order = previous ? 'DESC' : 'ASC'
  return `(${directoryOrder}) ${previous ? '<' : '>'} (${columns('current','cs').join(',')})
    ORDER BY ${candidate.map(column => `${column} ${order}`).join(',')} LIMIT 1`
}
