// @vitest-environment node
import { beforeEach, expect, it, vi } from 'vitest'
import { GET as getLists } from '../lists/route'
import { GET as getSpec } from '../openapi.json/route'
import { POST } from '../items/route'

const mock = vi.hoisted(() => ({ rpc: vi.fn(), classify: vi.fn() }))
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ rpc: mock.rpc }) }))
vi.mock('@/lib/categorization/claude', () => ({ AI_VERSION: 'v1', classifyWithClaude: mock.classify }))

const key = `muse_${'a1'.repeat(32)}`
const home = { id: '00000000-0000-0000-0000-000000000001', name: 'סופר' }
const other = { id: '00000000-0000-0000-0000-000000000002', name: 'שוק' }
type Row = { name: string, qty: string | null, sectionId: string, duplicateFor: string | null, mode: string }
type Args = { p_key: string, p_list_id: string, p_name: string, p_rows: Row[] }

let lists: { id: string, name: string }[]
let pending: string[]
let failure: { code: string } | null
const saved = (args: Args) => ({ status: 'saved', items: args.p_rows.map((row, index) => ({
  id: `item-${index}`, list_id: args.p_list_id, name: row.name, qty: row.qty, section_id: row.sectionId, entry_source: 'text',
  ticked: false, order_index: index, created_by_user_id: 'user', created_at: 'now', updated_at: 'now' })) })

beforeEach(() => {
  vi.resetAllMocks()
  lists = [home]
  pending = []
  failure = null
  mock.classify.mockResolvedValue('milk')
  mock.rpc.mockImplementation(async (name: string, args: Args) => {
    if (failure) return { error: failure }
    if (name === 'muse_lists') return { data: lists }
    if (name === 'muse_categorization') {
      return { data: { normalized_name: args.p_name, manual_section_id: args.p_name === 'לחם' ? 'baking' : null, ai_section_id: null, ai_version: null } }
    }
    const conflicts = args.p_rows.flatMap((row, index) =>
      pending.includes(row.name) && !row.duplicateFor ? [{ index, name: row.name }] : [])
    return { data: conflicts.length ? { status: 'conflict', conflicts } : saved(args) }
  })
})
function add(body: unknown, authorization = `Bearer ${key}`) {
  return POST(new Request('https://example.test/api/muse/items', { method: 'POST', body: JSON.stringify(body), headers: { authorization } }))
}
const writes = () => mock.rpc.mock.calls.filter(([name]) => name === 'muse_add_items')

it('adds items immediately to the only list, using the household category memory', async () => {
  const response = await add({ items: [{ name: 'חלב' }, { name: 'לחם', qty: 2 }] })
  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({ list: home, added: [{ name: 'חלב', qty: null }, { name: 'לחם', qty: '2' }], already_on_list: [] })
  expect(writes()[0][1]).toMatchObject({ p_key: key, p_list_id: home.id, p_rows: [
    { name: 'חלב', qty: null, sectionId: 'milk', mode: 'auto', duplicateFor: null }, { name: 'לחם', qty: '2', sectionId: 'baking' }] })
})
it('adds the new items and reports the ones already waiting', async () => {
  pending = ['חלב']
  const body = await (await add({ items: [{ name: 'חלב' }, { name: 'ביצים', qty: '6' }] })).json()
  expect(body).toMatchObject({ added: [{ name: 'ביצים', qty: '6' }], already_on_list: ['חלב'] })
})
it('reports duplicates only, and adds a copy once the user approves', async () => {
  pending = ['חלב']
  expect(await (await add({ items: [{ name: 'חלב' }] })).json()).toMatchObject({ added: [], already_on_list: ['חלב'] })
  expect(await (await add({ items: [{ name: 'חלב' }], allow_duplicates: true })).json()).toMatchObject({ added: [{ name: 'חלב' }], already_on_list: [] })
})
it('asks which list when there are several and writes nothing', async () => {
  lists = [home, other]
  const response = await add({ items: [{ name: 'חלב' }] })
  expect(response.status).toBe(409)
  expect(await response.json()).toEqual({ error: 'CHOOSE_LIST', lists })
  expect(writes()).toHaveLength(0)
  expect((await (await add({ items: [{ name: 'חלב' }], list_id: other.id })).json()).list).toEqual(other)
})
it('refuses unknown lists and a household without a supermarket list', async () => {
  expect((await add({ items: [{ name: 'חלב' }], list_id: other.id })).status).toBe(404)
  lists = []
  expect((await add({ items: [{ name: 'חלב' }] })).status).toBe(404)
  expect(writes()).toHaveLength(0)
})
it('rejects missing, malformed and revoked keys', async () => {
  for (const header of ['', key, 'Bearer nope', `Basic ${key}`]) expect((await add({ items: [{ name: 'חלב' }] }, header)).status).toBe(401)
  expect(mock.rpc).not.toHaveBeenCalled()
  failure = { code: '28000' }
  expect((await add({ items: [{ name: 'חלב' }] })).status).toBe(401)
  expect((await getLists(new Request('https://example.test/api/muse/lists', { headers: { authorization: `Bearer ${key}` } }))).status).toBe(401)
})
it('rejects malformed requests before touching the database', async () => {
  for (const body of [null, {}, { items: [] }, { items: [{ name: ' ' }] }, { items: [{ name: 'חלב', qty: {} }] },
    { items: Array(31).fill({ name: 'חלב' }) }, { items: [{ name: 'חלב' }], allow_duplicates: 'yes' }]) {
    expect((await add(body)).status).toBe(400)
  }
  expect(mock.rpc).not.toHaveBeenCalled()
})
it('does not report success when the database fails', async () => {
  failure = { code: 'XX000' }
  expect((await add({ items: [{ name: 'חלב' }] })).status).toBe(500)
})
it('lists names and describes every operation', async () => {
  const response = await getLists(new Request('https://example.test/api/muse/lists', { headers: { authorization: `Bearer ${key}` } }))
  expect(await response.json()).toEqual({ lists: [home] })
  const spec = await getSpec(new Request('https://example.test/api/muse/openapi.json')).json()
  expect(spec.servers).toEqual([{ url: 'https://example.test' }])
  expect(Object.entries(spec.paths).map(([path, methods]) => [path, Object.keys(methods as object)]))
    .toEqual([['/api/muse/lists', ['get']], ['/api/muse/items', ['get', 'post']], ['/api/muse/items/update', ['post']],
      ['/api/muse/items/remove', ['post']], ['/api/muse/finish', ['post']]])
})
