import { readPayload } from '@/lib/http/read-payload'
import { museCaller, museFailure, museJson, readChanges } from '@/lib/muse/api'

export const runtime = 'nodejs'

export async function POST(request: Request) {
  try {
    const call = museCaller(request)
    const items = readChanges(await readPayload(request, 128 * 1024), false)
    return museJson(await call('muse_remove_items', { p_items: items }))
  } catch (error) { return museFailure(error) }
}
