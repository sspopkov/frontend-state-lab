import type { Data, Order, OrderStatus } from '../domain/model'
import { price, available } from '../domain/pricing'
export const lowStock = (d: Data) => Object.keys(d.products).filter((id) => available(d, id) <= 3)
export function report(data: Data, orders: Order[], days: number, now: Date) {
  const counts: Record<OrderStatus, number> = {
    COMPLETED: 0,
    PROCESSING: 0,
    CONFIRMED: 0,
    DRAFT: 0,
    CANCELLED: 0,
  }
  const series = Array.from({ length: days }, (_, i) => {
    const day = new Date(now)
    day.setDate(day.getDate() - days + 1 + i)
    return { day: day.toLocaleDateString('ru-RU'), value: 0 }
  })
  let revenue = 0
  for (const o of orders) {
    counts[o.status]++
    if (o.status !== 'COMPLETED') continue
    const amount = price(data, o, o.charges).total
    revenue += amount
    const point = series.find(
      (p) => p.day === new Date(o.history.at(-1)!.at).toLocaleDateString('ru-RU'),
    )
    if (point) point.value += amount
  }
  return {
    counts,
    series,
    revenue,
    active: counts.CONFIRMED + counts.PROCESSING,
    low: lowStock(data).length,
  }
}
