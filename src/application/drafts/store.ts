import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import type { Command, Data, Fields, Order, Table } from '../../domain/model'
import { editable } from '../../domain/orders'
import { preview, price } from '../../domain/pricing'

export type Draft = {
  version: number
  customerId: string
  discountIds: string[]
  quantities: Table<number>
  pending?: Command
}
type Drafts = {
  active?: string
  byId: Table<Draft>
  select: (id: string) => void
  put: (id: string, draft: Draft) => void
  clear: (id: string) => void
}
export const useDrafts = create<Drafts>()(
  persist(
    (set) => ({
      byId: {},
      select: (active) => set({ active }),
      put: (id, draft) => set((s) => ({ active: id, byId: { ...s.byId, [id]: draft } })),
      clear: (id) =>
        set((s) => {
          const byId = { ...s.byId }
          delete byId[id]
          return { byId, active: s.active === id ? undefined : s.active }
        }),
    }),
    { name: 'order-drafts-v1', storage: createJSONStorage(() => sessionStorage) },
  ),
)
export const fromOrder = (o: Order): Draft => ({
  version: o.version,
  customerId: o.customerId,
  discountIds: o.discountIds,
  quantities: Object.fromEntries(o.items.map((i) => [i.productId, i.quantity])),
})
export function fieldsOf(draft: Draft): Fields {
  return {
    customerId: draft.customerId,
    items: Object.entries(draft.quantities).map(([productId, quantity]) => ({
      productId,
      quantity,
    })),
    discountIds: draft.discountIds,
  }
}
export function changeQuantity(data: Data, d: Draft, id: string, value?: number) {
  const quantities = { ...d.quantities }
  if (value === undefined) delete quantities[id]
  else quantities[id] = value
  const next = { ...d, quantities }
  price(data, fieldsOf(next))
  return next
}
export function inspect(data: Data, o: Order, draft: Draft) {
  const fields = fieldsOf(draft)
  const quote = preview(data, fields)
  const stale = o.version !== draft.version
  return { fields, quote, stale, canConfirm: editable(o) && !stale && quote.canConfirm }
}
export function addProduct(data: Data, o: Order, id: string) {
  const store = useDrafts.getState()
  const draft = store.byId[o.id] ?? fromOrder(o)
  if (!editable(o) || draft.pending || draft.version !== o.version)
    throw new Error('Сначала разрешите конфликт в редакторе заказа')
  store.put(o.id, changeQuantity(data, draft, id, (draft.quantities[id] ?? 0) + 1))
}
