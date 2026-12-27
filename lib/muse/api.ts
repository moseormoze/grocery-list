import { createClient } from '@supabase/supabase-js'
import { SaveError } from '@/lib/categorization/service'
import { SECTIONS_BY_TYPE } from '@/lib/categories'
import { isRecord } from '@/lib/categorization/types'

export type MuseList = { id: string, name: string }
export type MuseItem = { name: string, qty: string | null }
export type MuseRequest = { listId: string | null, items: MuseItem[], allowDuplicates: boolean }

export const MAX_ITEMS = 30
export const MAX_CHANGES = 100

type MuseFunction = 'muse_lists' | 'muse_categorization' | 'muse_add_items' | 'muse_items' |
  'muse_update_items' | 'muse_remove_items' | 'muse_finish_shopping'
export type MuseCall = (name: MuseFunction, args?: Record<string, unknown>) => Promise<unknown>

export function museJson(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } })
}

export function museFailure(error: unknown) {
  const status = error instanceof SaveError ? error.status : 500
  const code = status === 401 ? 'INVALID_KEY' : status < 500 ? 'INVALID_REQUEST' : 'SERVER_ERROR'
  return museJson({ error: code }, status)
}

// The key travels to the database as is: every call there resolves it to its
// owner, so this client needs no session and no service-role secret.
export function museCaller(request: Request): MuseCall {
  const key = /^Bearer\s+(muse_[0-9a-f]{64})$/i.exec(request.headers.get('authorization')?.trim() ?? '')?.[1]
  if (!key) throw new SaveError(401)
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  return async (name, args = {}) => {
    const { data, error } = await db.rpc(name, { p_key: key, ...args })
    if (!error) return data
    const statuses: Record<string, number> = { '28000': 401, '42501': 403, '22023': 400, '22007': 400 }
    throw new SaveError(statuses[error.code] ?? 500)
  }
}

export function readLists(value: unknown): MuseList[] {
  if (!Array.isArray(value)) throw new Error('Invalid lists')
  return value.map((list: unknown) => {
    if (!isRecord(list) || typeof list.id !== 'string' || typeof list.name !== 'string') throw new Error('Invalid list')
    return { id: list.id, name: list.name }
  })
}

function readItem(value: unknown): MuseItem {
  if (!isRecord(value) || typeof value.name !== 'string') throw new SaveError(400)
  const name = value.name.trim()
  const qty = typeof value.qty === 'number' ? String(value.qty) : value.qty ?? null
  if (!name || name.length > 500 || name.includes('\0') ||
    !(qty === null || (typeof qty === 'string' && qty.length <= 200 && !qty.includes('\0')))) throw new SaveError(400)
  return { name, qty: qty?.trim() || null }
}

export function readListId(value: unknown): string | null {
  if (value != null && typeof value !== 'string') throw new SaveError(400)
  return value?.trim().toLowerCase() || null
}

export function readMuseRequest(value: unknown): MuseRequest {
  if (!isRecord(value) || !Array.isArray(value.items) || !value.items.length || value.items.length > MAX_ITEMS ||
    !(value.allow_duplicates == null || typeof value.allow_duplicates === 'boolean')) throw new SaveError(400)
  return { listId: readListId(value.list_id), items: value.items.map(readItem),
    allowDuplicates: value.allow_duplicates === true }
}

// Returns the list to act on, or the response that asks Muse to pick one.
export async function chooseList(call: MuseCall, listId: string | null): Promise<MuseList | Response> {
  const lists = readLists(await call('muse_lists'))
  const list = listId ? lists.find(({ id }) => id === listId) : lists.length === 1 ? lists[0] : undefined
  if (list) return list
  if (!lists.length) return museJson({ error: 'NO_SUPERMARKET_LIST' }, 404)
  return museJson({ error: listId ? 'LIST_NOT_FOUND' : 'CHOOSE_LIST', lists }, listId ? 404 : 409)
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// Items to update or remove. Each needs the version Muse read, so that a change
// the partner made in the meantime is never overwritten.
export function readChanges(value: unknown, editable: boolean): Record<string, unknown>[] {
  if (!isRecord(value) || !Array.isArray(value.items) || !value.items.length || value.items.length > MAX_CHANGES) throw new SaveError(400)
  return value.items.map((item: unknown) => {
    if (!isRecord(item) || typeof item.id !== 'string' || !uuid.test(item.id) ||
      typeof item.version !== 'string' || Number.isNaN(Date.parse(item.version))) throw new SaveError(400)
    const change: Record<string, unknown> = { id: item.id, version: item.version }
    if (!editable) return change
    if (item.name !== undefined) change.name = readItem({ name: item.name }).name
    if (item.qty !== undefined) change.qty = readItem({ name: '-', qty: item.qty }).qty
    if (item.bought !== undefined) {
      if (typeof item.bought !== 'boolean') throw new SaveError(400)
      change.bought = item.bought
    }
    if (Object.keys(change).length === 2) throw new SaveError(400)
    return change
  })
}

export function describeItems(value: unknown) {
  if (!Array.isArray(value)) throw new Error('Invalid items')
  const items = value.map((item: unknown) => {
    if (!isRecord(item) || typeof item.id !== 'string' || typeof item.name !== 'string' || typeof item.version !== 'string' ||
      !(item.qty === null || typeof item.qty === 'string') || typeof item.bought !== 'boolean') throw new Error('Invalid item')
    const section = typeof item.section_id === 'string' && item.section_id in SECTIONS_BY_TYPE.supermarket ? item.section_id : 'other'
    return { section, bought: item.bought, entry: { id: item.id, name: item.name, qty: item.qty, version: item.version } }
  })
  return {
    to_buy: Object.entries(SECTIONS_BY_TYPE.supermarket).flatMap(([section, { name }]) => {
      const entries = items.filter(item => !item.bought && item.section === section).map(({ entry }) => entry)
      return entries.length ? [{ category: name, items: entries }] : []
    }),
    bought: items.filter(item => item.bought).map(({ entry }) => entry),
  }
}
