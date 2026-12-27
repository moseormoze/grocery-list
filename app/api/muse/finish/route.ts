import { SaveError } from '@/lib/categorization/service'
import { isRecord } from '@/lib/categorization/types'
import { readPayload } from '@/lib/http/read-payload'
import { chooseList, museCaller, museFailure, museJson, readListId } from '@/lib/muse/api'

export const runtime = 'nodejs'

export async function POST(request: Request) {
  try {
    const call = museCaller(request)
    const body = await readPayload(request, 1024)
    if (!isRecord(body)) throw new SaveError(400)
    const list = await chooseList(call, readListId(body.list_id))
    if (list instanceof Response) return list
    return museJson({ list, removed: await call('muse_finish_shopping', { p_list_id: list.id }) })
  } catch (error) { return museFailure(error) }
}
