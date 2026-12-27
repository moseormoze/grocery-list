import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

it('ships the Muse connector in both the clean schema and upgrade migration', () => {
  const sql = readFileSync('lib/db/migrations/010_muse_connector.sql', 'utf8').trim()
  expect(readFileSync('lib/db/schema.sql', 'utf8')).toContain(sql)
})
