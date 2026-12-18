import { Link, useNavigate } from 'react-router'
import type { ReactNode } from 'react'
import { type Data, type Order, type OrderStatus } from '../../domain/model'
import { price } from '../../domain/pricing'
import { useCommand } from '../../application/queries/data'
import { useDrafts } from '../../application/drafts/store'
const paths = {
  home: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  box: 'M12 2 2 7v10l10 5 10-5V7z M2 7l10 5 10-5M12 12v10M7 4.5l10 5',
  orders: 'M8 5H5v17h14V5h-3 M8 3h8v4H8z M9 12h6M9 16h4',
  users:
    'M15 21v-2a6 5 0 0 0-12 0v2 M13 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M17 4a3 3 0 0 1 0 6 M17 14q5 1 5 6',
  store: 'M3 21V8l9-5 9 5v13H3z M7 21V11h10v10 M7 15h10 M7 18h10',
  lab: 'M9 3h6 M10 3v7L4 19q-1 2 2 2h12q3 0 2-2l-6-9V3 M8 14h8',
  refresh: 'M20 5v6h-6 M4 19v-6h6 M20 11A8 8 0 0 0 5 8M4 13a8 8 0 0 0 15 3',
  plus: 'M5 12h14M12 5v14',
  arrow: 'M4 12h16M14 6l6 6-6 6',
  money: 'M8 21V4h6a5 5 0 0 1 0 10H5M5 17h10',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M12 7v5l3 2',
  alert: 'M10 4 2 19q-1 2 2 2h16q3 0 2-2L14 4q-2-3-4 0M12 10v4m0 3v.2',
  remove: 'M5 6h14M9 6V3h6v3m-9 0 1 15h10l1-15M10 10v7m4-7v7',
  menu: 'M3 6h18M3 12h18M3 18h18',
}
export function Icon({ name, size = 19 }: { name: keyof typeof paths; size?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  )
}
export const labels: Record<OrderStatus, string> = {
  DRAFT: 'Черновик',
  CONFIRMED: 'Подтверждён',
  PROCESSING: 'В обработке',
  COMPLETED: 'Завершён',
  CANCELLED: 'Отменён',
}
export function Badge({ status }: { status: OrderStatus }) {
  return <span className={'badge ' + status}>{labels[status]}</span>
}
export const money = (n: number) =>
  (n / 100).toLocaleString('ru-RU', { maximumFractionDigits: 2 }) + ' ₽'
export const date = (at: string) =>
  new Date(at).toLocaleString('ru-RU', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })
export const sorted = (d: Data) =>
  Object.values(d.orders).sort((a, b) => b.history[0]!.at.localeCompare(a.history[0]!.at))
export function Person({ name }: { name: string }) {
  return (
    <span className="person">
      <i className={'avatar a' + (name.charCodeAt(1) % 5)}>
        {name
          .split(' ')
          .map((s) => s[0])
          .join('')}
      </i>
      {name}
    </span>
  )
}
export function Problem({ error }: { error: unknown }) {
  return error ? (
    <p role="alert" className="problem">
      {error instanceof Error ? error.message : String(error)}
    </p>
  ) : null
}
export function Heading({
  title,
  sub,
  children,
}: {
  title: string
  sub?: string
  children?: ReactNode
}) {
  return (
    <div className="heading">
      <div>
        <h1>{title}</h1>
        {sub && <p>{sub}</p>}
      </div>
      {children}
    </div>
  )
}
export function NewOrder() {
  const mutation = useCommand()
  const navigate = useNavigate()
  return (
    <div>
      <button
        className="primary"
        disabled={mutation.isPending}
        onClick={() => {
          const id = crypto.randomUUID().slice(0, 8).toUpperCase()
          mutation.mutate(
            { kind: 'create', id, version: 0 },
            {
              onSuccess: () => {
                useDrafts.getState().select(id)
                void navigate('/orders/' + id)
              },
            },
          )
        }}
      >
        <Icon name="plus" />
        Новый заказ
      </button>
      <Problem error={mutation.error} />
    </div>
  )
}
export function OrderTable({ data, orders }: { data: Data; orders: Order[] }) {
  const dirty = useDrafts((s) => s.byId)
  if (!orders.length) return <p className="empty">Нет заказов</p>
  return (
    <div className="scroll">
      <table>
        <thead>
          <tr>
            {['Заказ', 'Клиент', 'Дата создания', 'Статус', 'Сумма', ''].map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {orders.map((o) => (
            <tr key={o.id}>
              <td>
                <Link to={'/orders/' + o.id}>#{o.id}</Link>
                {dirty[o.id] && <small> • правки</small>}
              </td>
              <td>
                {o.customerId ? (
                  <Person name={data.customers[o.customerId]!.name} />
                ) : (
                  'Без клиента'
                )}
              </td>
              <td>{date(o.history[0]!.at)}</td>
              <td>
                <Badge status={o.status} />
              </td>
              <td>
                <strong>{money(price(data, o, o.charges).total)}</strong>
              </td>
              <td>
                <Link aria-label={'Открыть ' + o.id} to={'/orders/' + o.id}>
                  <Icon name="arrow" size={16} />
                </Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
