import { museCaller, museFailure, museJson, readLists } from '@/lib/muse/api'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  try {
    return museJson({ lists: readLists(await museCaller(request)('muse_lists')) })
  } catch (error) { return museFailure(error) }
}
