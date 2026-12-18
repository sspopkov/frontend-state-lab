export type Table<T> = Record<string, T>
export type Product = {
  id: string
  sku: string
  name: string
  category: string
  priceMinor: number
}
export type Customer = {
  id: string
  name: string
  email: string
  loyaltyTier: 'Базовый' | 'Серебро' | 'Золото'
}
export type Discount = {
  id: string
  name: string
  rateBps: number
  category?: string
  minimum?: number
  tier?: Customer['loyaltyTier']
  group?: string
}
export type Inventory = { productId: string; onHand: number; version: number }
export type Reservation = { orderId: string; productId: string; quantity: number }
export type OrderItem = { productId: string; quantity: number; priceMinor?: number }
export type OrderStatus = 'DRAFT' | 'CONFIRMED' | 'PROCESSING' | 'COMPLETED' | 'CANCELLED'
export type Fields = { customerId: string; items: OrderItem[]; discountIds: string[] }
export type Charge = { id: string; amount: number }
export type Order = Fields & {
  id: string
  version: number
  note: string
  status: OrderStatus
  history: { status: OrderStatus; at: string }[]
  charges?: Charge[]
}
export type Data = {
  revision: number
  products: Table<Product>
  customers: Table<Customer>
  discounts: Table<Discount>
  inventory: Table<Inventory>
  orders: Table<Order>
  reservations: Reservation[]
}
export type Confirmation = { kind: 'confirm'; fields: Fields; key: string; stock: Table<number> }
export type Command = { id: string; version: number } & (
  | { kind: 'create' | 'cancel' | 'startProcessing' | 'complete' }
  | { kind: 'note'; note: string }
  | { kind: 'save'; fields: Fields }
  | Confirmation
)
export type ErrorCode =
  | 'INVALID_INPUT'
  | 'INVALID_QUANTITY'
  | 'EMPTY_ORDER'
  | 'CUSTOMER_REQUIRED'
  | 'UNKNOWN_PRODUCT'
  | 'INSUFFICIENT_STOCK'
  | 'DISCOUNT_CONFLICT'
  | 'INELIGIBLE'
  | 'OVERFLOW'
  | 'INVALID_TRANSITION'
  | 'VERSION_CONFLICT'
  | 'KEY_REUSED'
  | 'NOT_FOUND'
export class DomainError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly productId?: string,
  ) {
    super(message)
  }
}
export function lookup<T>(table: Table<T>, id: string) {
  return Object.hasOwn(table, id) ? table[id] : undefined
}
export const emptyFields = (): Fields => ({ customerId: '', items: [], discountIds: [] })
