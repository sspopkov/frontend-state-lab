import { describe, it, expect } from 'vitest'
import { DomainError, emptyFields, type Data, type OrderStatus, type Fields } from './model'
import { apply, confirmation, nextStatus, type Step } from './orders'
import { available, preview, price, reserved } from './pricing'

const initial: Data = {
  revision: 0,
  orders: {},
  reservations: [],
  customers: { c: { id: 'c', name: 'Alice', email: 'a@example.org', loyaltyTier: 'Золото' } },
  products: {
    p: { id: 'p', sku: 'P', name: 'Cup', category: 'A', priceMinor: 10005 },
    q: { id: 'q', sku: 'Q', name: 'Tea', category: 'B', priceMinor: 1000 },
  },
  inventory: {
    p: { productId: 'p', onHand: 2, version: 1 },
    q: { productId: 'q', onHand: 1, version: 1 },
  },
  discounts: {
    a: { id: 'a', category: 'A', name: 'A', rateBps: 1000 },
    b: { id: 'b', tier: 'Золото', name: 'B', rateBps: 500, group: 'promo' },
    c: { id: 'c', minimum: 11005, name: 'C', rateBps: 100, group: 'promo' },
  },
}
const data = apply(initial, { kind: 'create', id: 'o', version: 0 }, 't')
const fields: Fields = {
  customerId: 'c',
  items: [
    { productId: 'p', quantity: 1 },
    { productId: 'q', quantity: 1 },
  ],
  discountIds: [],
}
const command = confirmation(data, data.orders.o!, fields, 'key')
const confirmed = apply(data, command, 't1')
const processing = apply(confirmed, { kind: 'startProcessing', id: 'o', version: 2 }, 't2')
describe('quotes', () => {
  it('uses category base, rounds half up and applies loyalty to remainder', () => {
    const input = { ...fields, discountIds: ['b', 'a'] }
    const result = preview(data, input)
    expect(result).toMatchObject({ subtotal: 11005, discount: 1501, total: 9504, canConfirm: true })
    expect(preview(data, input)).toEqual(result)
    expect(preview(data, { ...fields, discountIds: ['a', 'b'] })).toEqual(result)
  })
  it('enforces tier, inclusive minimum and mutual exclusion', () => {
    expect(price(data, { ...fields, discountIds: ['c'] }).discount).toBe(110)
    expect(
      price(data, { ...fields, items: fields.items.slice(0, 1), discountIds: ['c'] }).issues[0]
        ?.code,
    ).toBe('INELIGIBLE')
    expect(price(data, { ...fields, customerId: '', discountIds: ['b'] }).issues[0]?.code).toBe(
      'INELIGIBLE',
    )
    expect(price(data, { ...fields, discountIds: ['b', 'c'] }).issues[0]?.code).toBe(
      'DISCOUNT_CONFLICT',
    )
  })
  it('caps discounts at total', () => {
    expect(
      price(
        { ...data, discounts: { f: { id: 'f', name: 'Free', rateBps: 10000 } } },
        { ...fields, discountIds: ['f'] },
      ).total,
    ).toBe(0)
  })
  it.each([0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1, Number.MAX_SAFE_INTEGER])(
    'rejects invalid quantity or overflow %s',
    (quantity) => {
      expect(() => price(data, { ...fields, items: [{ productId: 'p', quantity }] })).toThrow(
        DomainError,
      )
    },
  )
  it('requires customer and items', () => {
    expect(preview(data, emptyFields()).issues.map((e) => e.code)).toEqual([
      'EMPTY_ORDER',
      'CUSTOMER_REQUIRED',
    ])
  })
})
describe('orders', () => {
  const matrix: Record<OrderStatus, Partial<Record<Step, OrderStatus>>> = {
    DRAFT: { confirm: 'CONFIRMED', cancel: 'CANCELLED' },
    CONFIRMED: { cancel: 'CANCELLED', startProcessing: 'PROCESSING' },
    PROCESSING: { cancel: 'CANCELLED', complete: 'COMPLETED' },
    COMPLETED: {},
    CANCELLED: {},
  }
  for (const state of Object.keys(matrix) as OrderStatus[])
    for (const step of ['confirm', 'cancel', 'startProcessing', 'complete'] as const)
      it(state + ' ' + step, () => {
        const target = matrix[state][step]
        if (target) expect(nextStatus(state, step)).toBe(target)
        else expect(() => nextStatus(state, step)).toThrow(DomainError)
      })
  it('reserves once and rejects another confirmation', () => {
    expect(reserved(confirmed, 'p')).toBe(1)
    expect(available(confirmed, 'q')).toBe(0)
    expect(() => apply(confirmed, { ...command, version: 2 }, 't')).toThrow(DomainError)
    expect(data.reservations).toHaveLength(0)
  })
  it('rejects a stale stock version even when quantities still fit', () => {
    const changed: Data = {
      ...data,
      inventory: { ...data.inventory, q: { ...data.inventory.q!, version: 2 } },
    }
    expect(preview(changed, fields).canConfirm).toBe(true)
    expect(() => apply(changed, command, 't')).toThrow(
      expect.objectContaining({ code: 'VERSION_CONFLICT' }),
    )
    expect(changed.inventory.p!.version).toBe(1)
    expect(changed.reservations).toEqual([])
  })
  it('keeps the original invoice after a catalog change', () => {
    const fieldsWithDiscount = { ...fields, discountIds: ['a'] }
    const result = apply(data, confirmation(data, data.orders.o!, fieldsWithDiscount, 'x'), 't')
    const order = result.orders.o!
    const changed = {
      ...result,
      discounts: {},
      products: { ...result.products, p: { ...result.products.p!, priceMinor: 1 } },
    }
    expect(price(changed, order, order.charges).total).toBe(10004)
  })
  it('rejects entire order if second line unavailable', () => {
    const input = { ...fields, items: [fields.items[0]!, { productId: 'q', quantity: 2 }] }
    expect(() => apply(data, confirmation(data, data.orders.o!, input, 'x'), 't')).toThrow(
      /доступно/,
    )
    expect(data.inventory.p?.version).toBe(1)
  })
  it('releases all on cancel without write-off', () => {
    for (const source of [confirmed, processing]) {
      const result = apply(
        source,
        { kind: 'cancel', id: 'o', version: source.orders.o!.version },
        't',
      )
      expect(result.reservations).toHaveLength(0)
      expect(available(result, 'q')).toBe(1)
    }
  })
  it('consumes once, freezes prices, protects completed orders', () => {
    const result = apply(processing, { kind: 'complete', id: 'o', version: 3 }, 't')
    expect(result.inventory.q?.onHand).toBe(0)
    expect(result.reservations).toHaveLength(0)
    expect(result.orders.o!.items[0]?.priceMinor).toBe(10005)
    expect(() => apply(result, { kind: 'save', fields, id: 'o', version: 4 }, 't')).toThrow(
      DomainError,
    )
  })
})
