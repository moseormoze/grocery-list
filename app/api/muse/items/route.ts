import { randomUUID } from 'node:crypto'
import { resolveCategory } from '@/lib/categorization/resolve'
import { parseMemory } from '@/lib/categorization/types'
import { readPayload } from '@/lib/http/read-payload'
import { museCaller, museFailure, museJson, readLists, readMuseRequest } from '@/lib/muse/api'
import { readImportResult, type ConfirmedRow } from '@/lib/text-import/confirmation'
import { normalizedName } from '@/lib/text-import/preview'

export const runtime = 'nodejs'

export async function POST(request: Request) {
  try {
    const call = museCaller(request)
    const input = readMuseRequest(await readPayload(request, 64 * 1024))
    const lists = readLists(await call('muse_lists'))
    const list = input.listId ? lists.find(({ id }) => id === input.listId) : lists.length === 1 ? lists[0] : undefined
    if (!list) {
      if (!lists.length) return museJson({ error: 'NO_SUPERMARKET_LIST' }, 404)
      return museJson({ error: input.listId ? 'LIST_NOT_FOUND' : 'CHOOSE_LIST', lists }, input.listId ? 404 : 409)
    }

    const anthropicKey = process.env.ANTHROPIC_API_KEY ?? ''
    let rows = await Promise.all(input.items.map(async (item): Promise<ConfirmedRow> => {
      const name = normalizedName(item.name)
      const memory = parseMemory(await call('muse_categorization', { p_list_id: list.id, p_name: name }))
      return { name: item.name, qty: item.qty, mode: 'auto', duplicateFor: input.allowDuplicates ? name : null,
        sectionId: await resolveCategory(memory, name, anthropicKey) }
    }))

    // The save is all-or-nothing, so set duplicates aside and save the rest.
    // Each pass removes at least one row, so this ends.
    const duplicates: string[] = []
    while (rows.length) {
      const operationId = randomUUID()
      const data = await call('muse_add_items', { p_list_id: list.id, p_operation_id: operationId, p_rows: rows })
      const result = readImportResult(data, { listId: list.id, operationId, rows })
      if (result.status === 'saved') break
      const taken = new Set(result.conflicts.map(({ index }) => index))
      duplicates.push(...result.conflicts.map(({ name }) => name))
      rows = rows.filter((_, index) => !taken.has(index))
    }
    return museJson({ list, added: rows.map(({ name, qty }) => ({ name, qty })), already_on_list: duplicates })
  } catch (error) { return museFailure(error) }
}
