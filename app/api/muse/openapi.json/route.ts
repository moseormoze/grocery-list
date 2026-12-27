import { MAX_ITEMS } from '@/lib/muse/api'

export const dynamic = 'force-dynamic'

const list = { type: 'object', properties: { id: { type: 'string', format: 'uuid' }, name: { type: 'string' } } }
const lists = { type: 'array', items: list }
const json = (description: string, properties: object) => ({
  description, content: { 'application/json': { schema: { type: 'object', properties } } },
})
const failure = (description: string) => json(description, { error: { type: 'string' } })

export function GET(request: Request) {
  return Response.json({
    openapi: '3.1.0',
    info: {
      title: 'Shared grocery list', version: '1.0.0',
      description: 'Adds items to a couple\'s shared supermarket list. Item names are in Hebrew. This API cannot edit, check off or delete items.',
    },
    servers: [{ url: new URL(request.url).origin }],
    security: [{ key: [] }],
    components: { securitySchemes: { key: { type: 'http', scheme: 'bearer', description: 'Personal key created in the app' } } },
    paths: {
      '/api/muse/lists': { get: {
        operationId: 'listSupermarketLists', summary: 'Names and ids of the supermarket lists',
        responses: { 200: json('The lists', { lists }), 401: failure('The key is invalid or was disconnected') },
      } },
      '/api/muse/items': { post: {
        operationId: 'addItems', summary: 'Add items to a supermarket list immediately',
        description: 'Send all items of one request together. Afterwards, tell the user what was added. Items in already_on_list were NOT added: ask the user whether to add another copy, and only on a yes send just those items again with allow_duplicates true.',
        requestBody: { required: true, content: { 'application/json': { schema: {
          type: 'object', required: ['items'], properties: {
            items: { type: 'array', minItems: 1, maxItems: MAX_ITEMS, items: { type: 'object', required: ['name'], properties: {
              name: { type: 'string', maxLength: 500, description: 'Product only, in the user\'s words, without the quantity. Example: ביצים' },
              qty: { type: ['string', 'null'], maxLength: 200, description: 'Only if the user gave one. Example: 6 or 2 קרטונים' },
            } } },
            list_id: { type: 'string', format: 'uuid', description: 'Leave out when there is only one supermarket list' },
            allow_duplicates: { type: 'boolean', default: false },
          },
          example: { items: [{ name: 'חלב' }, { name: 'ביצים', qty: '6' }] },
        } } } },
        responses: {
          200: json('Saved', { list, added: { type: 'array', items: { type: 'object', properties: { name: { type: 'string' }, qty: { type: ['string', 'null'] } } } }, already_on_list: { type: 'array', items: { type: 'string' } } }),
          400: failure('The request is malformed. Nothing was added'),
          401: failure('The key is invalid or was disconnected'),
          404: failure('There is no such supermarket list. Nothing was added'),
          409: json('There are several supermarket lists. Nothing was added. Ask the user which one, then send list_id', { error: { type: 'string' }, lists }),
        },
      } },
    },
  })
}
