import { DomainError, lookup, type Data, type Fields, type Order, type Charge } from './model'
export const validQuantity = (n: number) => Number.isSafeInteger(n) && n > 0
export function reserved(data: Data, id: string) {
  return data.reservations.reduce((n, r) => n + (r.productId === id ? r.quantity : 0), 0)
}
export function available(data: Data, id: string) {
  return (lookup(data.inventory, id)?.onHand ?? 0) - reserved(data, id)
}
function safe(value: number) {
  if (!Number.isSafeInteger(value) || value < 0)
    throw new DomainError('OVERFLOW', 'Сумма вне допустимого диапазона')
  return value
}
export function checkFields(data: Data, fields: Fields) {
  if (fields.customerId && !lookup(data.customers, fields.customerId))
    throw new DomainError('CUSTOMER_REQUIRED', 'Клиент не найден')
  const seen = new Set<string>()
  for (const { productId, quantity } of fields.items) {
    if (!lookup(data.products, productId))
      throw new DomainError('UNKNOWN_PRODUCT', 'Неизвестный товар', productId)
    if (seen.has(productId)) throw new DomainError('INVALID_INPUT', 'Повтор строки', productId)
    if (!validQuantity(quantity))
      throw new DomainError('INVALID_QUANTITY', 'Укажите целое количество больше нуля', productId)
    seen.add(productId)
  }
}
export function price(data: Data, fields: Fields, locked?: Order['charges']) {
  checkFields(data, fields)
  const lines = fields.items.map((i) => {
    const product = data.products[i.productId]!
    return {
      category: product.category,
      value: safe(i.quantity * (locked ? i.priceMinor! : product.priceMinor)),
    }
  })
  const subtotal = safe(lines.reduce((sum, l) => sum + l.value, 0))
  const issues: DomainError[] = []
  const charges: Charge[] = locked ? [...locked] : []
  let remaining = subtotal
  const groups = new Set<string>()
  const ids = new Set(fields.discountIds)
  if (!locked) {
    const rules = Object.values(data.discounts).filter((d) => ids.has(d.id))
    if (rules.length !== fields.discountIds.length)
      issues.push(new DomainError('INVALID_INPUT', 'Неизвестная или повторная скидка'))
    const rank = (d: (typeof rules)[number]) => (d.category ? 0 : d.tier ? 1 : 2)
    for (const rule of rules.sort((a, b) => rank(a) - rank(b) || (a.id < b.id ? -1 : 1))) {
      const base = rule.category
        ? lines.reduce((s, l) => s + (l.category === rule.category ? l.value : 0), 0)
        : remaining
      if (rule.group && groups.has(rule.group)) {
        issues.push(new DomainError('DISCOUNT_CONFLICT', 'Скидки одной группы несовместимы'))
        continue
      }
      if (rule.group) groups.add(rule.group)
      if (
        !base ||
        subtotal < (rule.minimum ?? 0) ||
        (rule.tier && rule.tier !== lookup(data.customers, fields.customerId)?.loyaltyTier)
      ) {
        issues.push(
          new DomainError('INELIGIBLE', 'Не выполнены условия скидки «' + rule.name + '»'),
        )
        continue
      }
      const amount = Math.min(
        remaining,
        Number((BigInt(base) * BigInt(rule.rateBps) + 5000n) / 10000n),
      )
      remaining -= amount
      charges.push({ id: rule.id, amount })
    }
  }
  const discount = charges.reduce((n, c) => n + c.amount, 0)
  return { subtotal, charges, discount, total: Math.max(0, subtotal - discount), issues }
}
export function preview(data: Data, fields: Fields) {
  const quote = price(data, fields)
  const issues = [...quote.issues]
  if (!fields.items.length) issues.push(new DomainError('EMPTY_ORDER', 'Добавьте товары'))
  if (!fields.customerId) issues.push(new DomainError('CUSTOMER_REQUIRED', 'Выберите клиента'))
  for (const i of fields.items) {
    const left = available(data, i.productId)
    if (left < i.quantity)
      issues.push(
        new DomainError(
          'INSUFFICIENT_STOCK',
          data.products[i.productId]!.name + ' — доступно ' + left + ', запрошено ' + i.quantity,
          i.productId,
        ),
      )
  }
  return { ...quote, issues, canConfirm: issues.length === 0 }
}
