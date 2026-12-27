import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

it.each(['010_muse_connector', '011_muse_manage_items'])('ships %s in both the clean schema and upgrade migration', name => {
  const sql = readFileSync(`lib/db/migrations/${name}.sql`, 'utf8').trim()
  expect(readFileSync('lib/db/schema.sql', 'utf8')).toContain(sql)
})
