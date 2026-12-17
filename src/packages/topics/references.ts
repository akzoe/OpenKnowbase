// Match categoryKey using SQLite ASCII case folding, including archived bases.
const matching = 'FROM knowledge_bases WHERE categories.name = knowledge_bases.category COLLATE NOCASE'
export const references = `SELECT 1 ${matching}`
export const countReferences = `SELECT COUNT(*) ${matching}`
