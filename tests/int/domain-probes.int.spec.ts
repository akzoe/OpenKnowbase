import { DatabaseSync } from 'node:sqlite'
import { expect, it } from 'vitest'
import { adjacent, compareNotes, directoryOrder } from '@/packages/directory/order'
import { safeReturnTo } from '@/packages/identity/addresses'

const sections = [
  { id: 91, position: -4 },
  { id: 3, position: 0 },
  { id: 5, position: 0 },
  { id: 1, position: 4 },
  null,
]
// Generate the reference sequence in order, without reimplementing the comparator.
const expected = sections.flatMap((section, group) =>
  Array.from({ length: 60 }, (_, i) => ({
    id: 1000 - 100 * group - 4 * Math.floor(i / 3) + (i % 3),
    position: Math.floor(i / 3) - 10,
    section,
  })),
)
const ids = expected.map((note) => note.id)
const shuffled = Array.from(expected, (_, i) => expected[(i * 137) % expected.length])

function query(sql: string) {
  const db = new DatabaseSync(':memory:')
  try {
    db.exec(
      'CREATE TABLE notes(id INTEGER PRIMARY KEY, position INTEGER, section_id INTEGER); CREATE TABLE kb_sections(id INTEGER PRIMARY KEY, position INTEGER)',
    )
    for (const s of sections)
      if (s) db.prepare('INSERT INTO kb_sections VALUES (?,?)').run(s.id, s.position)
    const add = db.prepare('INSERT INTO notes VALUES (?,?,?)')
    for (const note of shuffled) add.run(note.id, note.position, note.section?.id ?? null)
    return db.prepare(sql).all()
  } finally {
    db.close()
  }
}

it('JS directory', () => {
  expect([...shuffled].sort(compareNotes).map((n) => n.id)).toEqual(ids)
  for (const note of expected) expect(compareNotes(note, note)).toBe(0)
})
const from = 'FROM notes n LEFT JOIN kb_sections s ON s.id=n.section_id'
it('SQL directory', () => {
  expect(query(`SELECT n.id ${from} ORDER BY ${directoryOrder}`).map((row) => row.id)).toEqual(ids)
})
for (const direction of ['previous', 'next'] as const) {
  it(direction, () => {
    const rows =
      query(`SELECT current.id, (SELECT n.id ${from} WHERE ${adjacent(direction)}) AS neighbor
      FROM notes current LEFT JOIN kb_sections cs ON cs.id=current.section_id`)
    const byId = new Map(rows.map((row) => [row.id, row.neighbor]))
    expect(ids.map((id) => byId.get(id))).toEqual(
      ids.map((_, i) => ids[i + (direction === 'previous' ? -1 : 1)] ?? null),
    )
  })
}

it('admin targets', () => {
  for (const part of ['new', '9', '42'])
    for (const tail of ['', '?tab=notes#top', '#title', '?back=%2Fkb-note%2F8']) {
      const path = '/admin/kbs/' + part + tail
      expect(safeReturnTo(path)).toBe(path)
    }
})
it('admin numeric boundaries', () => {
  for (let length = 1; length <= 15; length++) {
    const path = '/admin/kbs/' + '9'.repeat(length)
    expect(safeReturnTo(path)).toBe(path)
  }
  for (const part of [
    '0',
    '00',
    '01',
    '+8',
    '-1',
    '1.0',
    '2a',
    '1234567890123456',
    '1'.repeat(2049),
  ]) {
    expect(safeReturnTo('/admin/kbs/' + part)).toBe('/account/library')
  }
})
it('external and nested targets', () => {
  for (const path of [
    '//other.test',
    'https://other.test/admin/kbs/2',
    '/admin/kbs/1/extra',
    '/admin/kbs/new/',
    '/admin/kbs/1%2F2',
    '/admin/kbs/9\\foo',
    '/admin/kbs/1\n',
  ]) {
    expect(safeReturnTo(path)).toBe('/account/library')
  }
})
it('existing routes and fallback', () => {
  for (const path of [
    '/admin/kbs',
    '/admin/users',
    '/kb-note/12.html#x',
    '/checkout/3?termDays=30',
    '/account/profile',
  ]) {
    expect(safeReturnTo(path, '/')).toBe(path)
  }
  for (const value of [
    undefined,
    {},
    '',
    '/login',
    '/admin/kbs/n',
    '/admin/kbs/new?' + 'q'.repeat(2048),
  ]) {
    expect(safeReturnTo(value, '/support')).toBe('/support')
  }
})
