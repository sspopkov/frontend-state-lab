import {
  DomainError,
  emptyFields,
  lookup,
  type Data,
  type Command,
  type Fields,
  type Order,
  type OrderStatus,
} from './model'
import { preview, price } from './pricing'
export const transitions = {
  DRAFT: { confirm: 'CONFIRMED', cancel: 'CANCELLED' },
  CONFIRMED: { startProcessing: 'PROCESSING', cancel: 'CANCELLED' },
  PROCESSING: { complete: 'COMPLETED', cancel: 'CANCELLED' },
  COMPLETED: {},
  CANCELLED: {},
} as const
export type Step = 'confirm' | 'startProcessing' | 'complete' | 'cancel'
export const steps = (status: OrderStatus) => Object.keys(transitions[status]) as Step[]
export const editable = (order: Order) => order.status === 'DRAFT'
export const canAnnotate = (order: Order) => steps(order.status).length > 0
export function nextStatus(status: OrderStatus, step: Step): OrderStatus {
  const table: Partial<Record<Step, OrderStatus>> = transitions[status]
  const next = table[step]
  if (!next)
    throw new DomainError('INVALID_TRANSITION', `Команда ${step} недоступна в статусе ${status}`)
  return next
}
export function confirmation(data: Data, order: Order, fields: Fields, key: string): Command {
  return {
    kind: 'confirm',
    id: order.id,
    version: order.version,
    key,
    fields,
    stock: Object.fromEntries(
      fields.items.map((i) => [i.productId, data.inventory[i.productId]?.version ?? -1]),
    ),
  }
}
export const conflict = () =>
  new DomainError('VERSION_CONFLICT', 'Версия изменилась. Сверьте заказ и остатки перед повтором.')
function canonical(fields: Fields) {
  return {
    customerId: fields.customerId,
    discountIds: [...fields.discountIds],
    items: fields.items.map(({ productId, quantity }) => ({ productId, quantity })),
  }
}
export function apply(data: Data, c: Command, at: string): Data {
  const old = lookup(data.orders, c.id)
  const write = (
    order: Order,
    inventory = data.inventory,
    reservations = data.reservations,
  ): Data => ({
    ...data,
    revision: data.revision + 1,
    orders: { ...data.orders, [order.id]: order },
    inventory,
    reservations,
  })
  if (c.kind === 'create') {
    if (old || c.version !== 0) throw conflict()
    return write({
      ...emptyFields(),
      id: c.id,
      status: 'DRAFT',
      version: 1,
      note: '',
      history: [{ status: 'DRAFT', at }],
    })
  }
  if (!old) throw new DomainError('NOT_FOUND', 'Заказ не найден')
  if (c.version !== old.version) throw conflict()
  const order = { ...old, version: old.version + 1 }
  if (c.kind === 'note') {
    if (!canAnnotate(old)) throw new DomainError('INVALID_TRANSITION', 'Заказ закрыт')
    return write({ ...order, note: c.note })
  }
  if (c.kind === 'save') {
    if (!editable(old)) throw new DomainError('INVALID_TRANSITION', 'Редактирование недоступно')
    const fields = canonical(c.fields)
    const [error] = price(data, fields).issues
    if (error) throw error
    return write({ ...order, ...fields })
  }
  const status = nextStatus(old.status, c.kind)
  const changed = { ...order, status, history: [...order.history, { at, status }] }
  const inventory = { ...data.inventory }
  if (c.kind === 'confirm') {
    const fields = canonical(c.fields)
    const result = preview(data, fields)
    if (result.issues[0]) throw result.issues[0]
    const items = fields.items.map((i) => {
      const entry = inventory[i.productId]!
      if (entry.version !== c.stock[i.productId]) throw conflict()
      inventory[i.productId] = { ...entry, version: entry.version + 1 }
      return { ...i, priceMinor: data.products[i.productId]!.priceMinor }
    })
    const additions = fields.items.map(({ productId, quantity }) => ({
      orderId: c.id,
      productId,
      quantity,
    }))
    return write({ ...changed, ...fields, items, charges: result.charges }, inventory, [
      ...data.reservations,
      ...additions,
    ])
  }
  if (c.kind === 'startProcessing') return write(changed)
  const reservations = data.reservations.filter((r) => {
    if (r.orderId !== c.id) return true
    const entry = inventory[r.productId]!
    inventory[r.productId] = {
      ...entry,
      version: entry.version + 1,
      onHand: entry.onHand - (c.kind === 'complete' ? r.quantity : 0),
    }
    return false
  })
  return write(changed, inventory, reservations)
}
