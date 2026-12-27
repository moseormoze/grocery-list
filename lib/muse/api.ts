import { createClient } from '@supabase/supabase-js'
import { SaveError } from '@/lib/categorization/service'
import { isRecord } from '@/lib/categorization/types'

export type MuseList = { id: string, name: string }
export type MuseItem = { name: string, qty: string | null }
export type MuseRequest = { listId: string | null, items: MuseItem[], allowDuplicates: boolean }

export const MAX_ITEMS = 30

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
export function museCaller(request: Request) {
  const key = /^Bearer\s+(muse_[0-9a-f]{64})$/i.exec(request.headers.get('authorization')?.trim() ?? '')?.[1]
  if (!key) throw new SaveError(401)
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  return async (name: 'muse_lists' | 'muse_categorization' | 'muse_add_items', args: Record<string, unknown> = {}): Promise<unknown> => {
    const { data, error } = await db.rpc(name, { p_key: key, ...args })
    if (!error) return data
    const statuses: Record<string, number> = { '28000': 401, '42501': 403, '22023': 400 }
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

export function readMuseRequest(value: unknown): MuseRequest {
  if (!isRecord(value) || !Array.isArray(value.items) || !value.items.length || value.items.length > MAX_ITEMS ||
    !(value.list_id == null || typeof value.list_id === 'string') ||
    !(value.allow_duplicates == null || typeof value.allow_duplicates === 'boolean')) throw new SaveError(400)
  return { listId: value.list_id?.trim().toLowerCase() || null, items: value.items.map(readItem),
    allowDuplicates: value.allow_duplicates === true }
}
