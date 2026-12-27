// @vitest-environment node
import { beforeEach, expect, it, vi } from 'vitest'
import { GET } from '../items/route'
import { POST as update } from '../items/update/route'
import { POST as remove } from '../items/remove/route'
import { POST as finish } from '../finish/route'

const mock = vi.hoisted(() => ({ rpc: vi.fn() }))
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ rpc: mock.rpc }) }))

const key = `muse_${'a1'.repeat(32)}`
const home = { id: '00000000-0000-0000-0000-000000000001', name: 'סופר' }
const other = { id: '00000000-0000-0000-0000-000000000002', name: 'שוק' }
const version = '2026-12-27T14:00:00.123456+00:00'
const ref = { id: '00000000-0000-0000-0000-00000000000a', version }
let lists = [home]
let result: { data?: unknown, error?: { code: string } }
beforeEach(() => {
  vi.resetAllMocks()
  lists = [home]
  mock.rpc.mockImplementation(async (name: string) => name === 'muse_lists' ? { data: lists } : result)
})
const headers = { authorization: `Bearer ${key}` }
const read = (query = '') => GET(new Request(`https://example.test/api/muse/items${query}`, { headers }))
const send = (route: (request: Request) => Promise<Response>, body: unknown, auth = headers) =>
  route(new Request('https://example.test/api/muse', { method: 'POST', body: JSON.stringify(body), headers: auth }))

it('presents the whole list by category in the app\'s order, with bought items apart', async () => {
  const item = (name: string, section_id: string | null, bought = false) => ({ id: name, name, qty: null, section_id, bought, version })
  const entry = (name: string) => ({ id: name, name, qty: null, version })
  result = { data: [item('אקונומיקה', 'cleaning'), item('חלב', 'milk'), item('נר', null), item('גבינה', 'milk'), item('לחם', 'baking', true)] }
  expect(await (await read()).json()).toEqual({ list: home, bought: [entry('לחם')], to_buy: [
    { category: 'מוצרי חלב', items: [entry('חלב'), entry('גבינה')] },
    { category: 'ניקיון', items: [entry('אקונומיקה')] }, { category: 'אחר', items: [entry('נר')] }] })
})
it('asks which list to read or finish when there are several', async () => {
  lists = [home, other]
  result = { data: [] }
  expect((await read()).status).toBe(409)
  expect((await send(finish, {})).status).toBe(409)
  expect((await (await read(`?list_id=${other.id}`)).json()).list).toEqual(other)
  expect(mock.rpc.mock.calls.filter(([name]) => name !== 'muse_lists')).toEqual([['muse_items', { p_key: key, p_list_id: other.id }]])
})
it('sends only the requested edits and passes the result through', async () => {
  result = { data: { updated: [], skipped: [{ id: ref.id, reason: 'CHANGED' }] } }
  const response = await send(update, { items: [{ ...ref, qty: 12 }, { ...ref, qty: null, bought: true, extra: 1 }, { ...ref, name: ' חלב 3% ' }] })
  expect(await response.json()).toEqual(result.data)
  expect(mock.rpc).toHaveBeenCalledWith('muse_update_items', { p_key: key, p_items: [
    { ...ref, qty: '12' }, { ...ref, qty: null, bought: true }, { ...ref, name: 'חלב 3%' }] })
})
it('removes by id and version only', async () => {
  result = { data: { removed: [{ name: 'ביצים', qty: '6', bought: false }], skipped: [] } }
  expect(await (await send(remove, { items: [{ ...ref, name: 'ignored' }] })).json()).toEqual(result.data)
  expect(mock.rpc).toHaveBeenCalledWith('muse_remove_items', { p_key: key, p_items: [ref] })
})
it('finishes the trip and reports what was cleared', async () => {
  result = { data: [{ name: 'לחם', qty: null, bought: true }] }
  expect(await (await send(finish, {})).json()).toEqual({ list: home, removed: result.data })
})
it('rejects malformed changes and missing keys before touching the database', async () => {
  for (const item of [{ ...ref }, { id: ref.id, qty: '1' }, { ...ref, id: 'חלב', qty: '1' }, { ...ref, version: 'latest', qty: '1' },
    { ...ref, name: ' ' }, { ...ref, bought: 'yes' }]) expect((await send(update, { items: [item] })).status).toBe(400)
  for (const body of [{}, { items: [] }, { items: Array(101).fill(ref) }]) expect((await send(remove, body)).status).toBe(400)
  for (const route of [update, remove, finish]) expect((await send(route, { items: [ref] }, { authorization: '' })).status).toBe(401)
  expect(mock.rpc).not.toHaveBeenCalled()
})
it('does not report success when the database fails', async () => {
  result = { error: { code: 'XX000' } }
  expect((await read()).status).toBe(500)
  expect((await send(remove, { items: [ref] })).status).toBe(500)
  expect((await send(finish, {})).status).toBe(500)
})
