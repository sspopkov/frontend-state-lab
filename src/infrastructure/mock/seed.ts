import { type Data, type Customer, type Fields, type OrderStatus } from '../../domain/model'
import { apply, confirmation } from '../../domain/orders'

const products: [string, string, number, number][] = [
  ['Наушники Sony WH-1000XM5', 'Аудио', 32990, 12],
  ['Клавиатура Keychron K3', 'Периферия', 10490, 23],
  ['Мышь Logitech MX Master 3S', 'Периферия', 8990, 9],
  ['Монитор LG UltraFine 27″', 'Мониторы', 42900, 5],
  ['Колонка JBL Flip 6', 'Аудио', 11900, 18],
  ['Хаб Baseus USB-C', 'Аксессуары', 3690, 28],
  ['Наушники Marshall Major V', 'Аудио', 15490, 4],
  ['Веб-камера Logitech C920', 'Периферия', 7890, 14],
  ['Монитор Dell P2425H', 'Мониторы', 24890, 8],
  ['Кабель Anker USB-C', 'Аксессуары', 1390, 42],
  ['Микрофон Rode NT-USB', 'Аудио', 18990, 2],
  ['Подставка для ноутбука', 'Аксессуары', 2790, 0],
]
const customers = [
  'Мария Волкова',
  'Илья Соколов',
  'Алина Орлова',
  'Дмитрий Морозов',
  'Елена Белова',
  'Никита Павлов',
  'Анна Лебедева',
  'Максим Власов',
  'Вера Литвинова',
  'Роман Лапин',
]
const tiers: Customer['loyaltyTier'][] = ['Золото', 'Серебро', 'Базовый']
export const sample: Fields = {
  customerId: 'c1',
  items: [{ productId: 'p1', quantity: 1 }],
  discountIds: ['audio'],
}
export function seed(lab = false, now = Date.now()) {
  let data: Data = {
    revision: 0,
    orders: {},
    reservations: [],
    inventory: {},
    customers: {},
    products: {},
    discounts: {
      audio: { id: 'audio', name: 'Аудио −10%', category: 'Аудио', rateBps: 1000 },
      silver: { id: 'silver', name: 'Серебро −3%', tier: 'Серебро', rateBps: 300, group: 'promo' },
      gold: { id: 'gold', name: 'Золото −7%', tier: 'Золото', rateBps: 700, group: 'promo' },
      bulk: { id: 'bulk', name: 'От 50 000 ₽ −5%', minimum: 5000000, rateBps: 500, group: 'promo' },
    },
  }
  products.forEach(([name, category, price, stock], i) => {
    const id = 'p' + (i + 1)
    data.products[id] = { id, sku: 'TC-' + (4010 + i), name, category, priceMinor: price * 100 }
    data.inventory[id] = { productId: id, onHand: lab && i === 0 ? 1 : stock, version: 1 }
  })
  customers.forEach((name, i) => {
    const id = 'c' + (i + 1)
    data.customers[id] = {
      id,
      name,
      email: 'client' + (i + 1) + '@example.com',
      loyaltyTier: tiers[i % 3]!,
    }
  })
  const statuses: OrderStatus[] = [
    'CONFIRMED',
    'PROCESSING',
    'COMPLETED',
    'DRAFT',
    'COMPLETED',
    'CANCELLED',
    'CONFIRMED',
    'COMPLETED',
    'PROCESSING',
    'COMPLETED',
    'COMPLETED',
    'COMPLETED',
    'CANCELLED',
    'COMPLETED',
  ]
  for (let i = lab ? 1 : 27; i >= 0; i--) {
    const id = lab ? 'L' + (i + 1) : String(1048 - i)
    const time = (step: number) =>
      new Date(now - 600000 - (lab ? 0 : i * 41000000) + step * 60000).toISOString()
    data = apply(data, { kind: 'create', id, version: 0 }, time(0))
    const fields = lab
      ? sample
      : {
          customerId: 'c' + ((i % 10) + 1),
          items: [{ productId: 'p' + ((i % 10) + 1), quantity: 1 }],
          discountIds: i % 10 === 0 ? ['audio'] : [],
        }
    data = apply(data, { kind: 'save', id, version: 1, fields }, time(1))
    const status = lab ? 'DRAFT' : statuses[i % statuses.length]
    if (status === 'DRAFT') continue
    data = apply(data, confirmation(data, data.orders[id]!, fields, id), time(2))
    if (status === 'CONFIRMED') continue
    if (status === 'CANCELLED') {
      data = apply(data, { kind: 'cancel', id, version: 3 }, time(3))
      continue
    }
    data = apply(data, { kind: 'startProcessing', id, version: 3 }, time(3))
    if (status === 'COMPLETED') data = apply(data, { kind: 'complete', id, version: 4 }, time(4))
  }
  return data
}
