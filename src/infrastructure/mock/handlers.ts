import { delay, http, HttpResponse } from 'msw'
import { DomainError, lookup, type Command } from '../../domain/model'
import { apply } from '../../domain/orders'
import { fresh, type StorageAdapter } from './storage'

const object = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v)
const identifier = (v: unknown) => typeof v === 'string' && /^[a-zA-Z0-9-]{1,80}$/.test(v)
function validCommand(c: unknown): c is Command {
  if (!object(c) || !identifier(c.id) || !Number.isSafeInteger(c.version)) return false
  switch (c.kind) {
    case 'create':
    case 'cancel':
    case 'complete':
    case 'startProcessing':
      return true
    case 'note':
      return typeof c.note === 'string' && c.note.length <= 500
    case 'confirm':
    case 'save': {
      if (c.kind === 'confirm' && (!identifier(c.key) || !object(c.stock))) return false
      const f = c.fields
      return (
        object(f) &&
        typeof f.customerId === 'string' &&
        Array.isArray(f.items) &&
        f.items.every(
          (i) => object(i) && identifier(i.productId) && typeof i.quantity === 'number',
        ) &&
        Array.isArray(f.discountIds) &&
        f.discountIds.every(identifier)
      )
    }
    default:
      return false
  }
}
export function handlers(storage: StorageAdapter) {
  return [
    http.all('*/api/:space/:action', async ({ request, params }) => {
      const space = params.space
      const action = params.action
      if (space !== 'lab' && space !== 'main') return new HttpResponse(null, { status: 404 })
      const url = new URL(request.url)
      const failed = () =>
        HttpResponse.json(
          { code: 'SERVER', message: 'Сбой сервера. Повторите операцию.' },
          { status: 503 },
        )
      try {
        const wait =
          space === 'lab' ? Math.min(5000, Number(url.searchParams.get('delay')) || 0) : 120
        if (wait) await delay(wait)
        if (space === 'lab' && url.searchParams.has('fail')) return failed()
        if (request.method === 'GET') {
          const { data } = await storage(space)
          if (action === 'data') return HttpResponse.json(data)
          if (action === 'search') {
            const q = url.searchParams.get('q')?.toLowerCase() ?? ''
            return HttpResponse.json(
              Object.values(data.products)
                .filter((p) => (p.name + ' ' + p.sku).toLowerCase().includes(q))
                .map((p) => p.id),
            )
          }
        }
        if (request.method === 'POST' && space === 'lab' && action === 'reset')
          return HttpResponse.json((await storage(space, () => fresh(space))).data)
        if (request.method !== 'POST' || action !== 'commands')
          return new HttpResponse(null, { status: 404 })
        const command: unknown = await request.json().catch(() => null)
        if (!validCommand(command))
          throw new DomainError('INVALID_INPUT', 'Неверный формат команды')
        let replayed = false
        let version = 0
        const { data } = await storage(space, (current) => {
          const key = command.kind === 'confirm' ? command.key : undefined
          const signature = JSON.stringify(command)
          const receipt = key && lookup(current.receipts, key)
          if (receipt) {
            if (receipt.signature !== signature)
              throw new DomainError('KEY_REUSED', 'Ключ уже использован для другой команды')
            replayed = true
            version = receipt.version
            return current
          }
          const next = apply(current.data, command, new Date().toISOString())
          version = next.orders[command.id]!.version
          return {
            data: next,
            receipts: key
              ? { ...current.receipts, [key]: { signature, version } }
              : current.receipts,
          }
        })
        return HttpResponse.json({ data, version, replayed })
      } catch (error) {
        if (error instanceof DomainError) {
          const status = ['VERSION_CONFLICT', 'KEY_REUSED', 'INSUFFICIENT_STOCK'].includes(
            error.code,
          )
            ? 409
            : error.code === 'NOT_FOUND'
              ? 404
              : 422
          return HttpResponse.json(
            { code: error.code, message: error.message, productId: error.productId },
            { status },
          )
        }
        console.error(error)
        return failed()
      }
    }),
  ]
}
