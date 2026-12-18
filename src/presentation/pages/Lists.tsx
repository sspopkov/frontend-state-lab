import { useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import type { Data, Order, Product } from '../../domain/model'
import { available, reserved } from '../../domain/pricing'
import { editable } from '../../domain/orders'
import { useCommand } from '../../application/queries/data'
import { addProduct, useDrafts } from '../../application/drafts/store'
import { lowStock } from '../../application/report'
import { search } from '../../infrastructure/api/client'
import {
  Heading,
  Icon,
  labels,
  money,
  NewOrder,
  OrderTable,
  Person,
  Problem,
  sorted,
} from '../components/ui'
type Props = { data: Data }
function useFilters() {
  const [params, set] = useSearchParams()
  return (key: string) => ({
    value: params.get(key) ?? '',
    onChange: (e: { target: { value: string } }) => {
      const value = e.target.value
      if (value) params.set(key, value)
      else params.delete(key)
      void set(params, { replace: true })
    },
  })
}
export function Orders({ data }: Props) {
  const status = useFilters()('status')
  const orders = sorted(data).filter(
    (o) =>
      !status.value ||
      o.status === status.value ||
      (status.value === 'active' && ['PROCESSING', 'CONFIRMED'].includes(o.status)),
  )
  return (
    <>
      <Heading title="Заказы" sub="История и управление заказами">
        <NewOrder />
      </Heading>
      <div className="tools">
        <select aria-label="Статус" {...status}>
          <option value="">Все статусы</option>
          <option value="active">В работе</option>
          {Object.entries(labels).map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
      </div>
      <section className="panel flush">
        <OrderTable data={data} orders={orders} />
      </section>
    </>
  )
}
export function Customers({ data }: Props) {
  const filter = useFilters()('customer')
  const selected = data.customers[filter.value]
  const orders = sorted(data)
  return (
    <>
      <Heading title="Клиенты" sub="Выберите клиента, чтобы увидеть его заказы" />
      <div className="split">
        <section className="panel flush scroll">
          <table>
            <thead>
              <tr>
                <th>Клиент</th>
                <th>Лояльность</th>
              </tr>
            </thead>
            <tbody>
              {Object.values(data.customers).map((c) => (
                <tr key={c.id} className={selected === c ? 'selected' : ''}>
                  <td>
                    <Link to={'?customer=' + c.id}>
                      <Person name={c.name} />
                    </Link>
                    <small>{c.email}</small>
                  </td>
                  <td>{c.loyaltyTier}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        <section className="panel flush">
          <div className="row">
            <h2>{selected?.name ?? 'История заказов'}</h2>
          </div>
          {selected ? (
            <OrderTable data={data} orders={orders.filter((o) => o.customerId === selected.id)} />
          ) : (
            <p className="empty">Выберите клиента из списка</p>
          )}
        </section>
      </div>
    </>
  )
}
function StockTable({
  data,
  products,
  label,
  action,
}: Props & { products: Product[]; label: string; action: (p: Product) => ReactNode }) {
  if (!products.length) return <p className="empty">Товары не найдены</p>
  return (
    <section className="panel flush scroll">
      <table>
        <thead>
          <tr>
            {['Товар', 'Категория', 'Цена', 'На складе', 'В резерве', 'Доступно', label].map(
              (h) => (
                <th key={h}>{h}</th>
              ),
            )}
          </tr>
        </thead>
        <tbody>
          {products.map((p) => (
            <tr key={p.id}>
              <td>
                <strong>{p.name}</strong>
                <small>{p.sku}</small>
              </td>
              <td>{p.category}</td>
              <td>{money(p.priceMinor)}</td>
              <td>{data.inventory[p.id]?.onHand}</td>
              <td>{reserved(data, p.id)}</td>
              <td>
                <span
                  className={'badge ' + (lowStock(data).includes(p.id) ? 'CANCELLED' : 'COMPLETED')}
                >
                  {available(data, p.id)}
                </span>
              </td>
              <td>{action(p)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}
export function Inventory({ data }: Props) {
  const low = useFilters()('low')
  return (
    <>
      <Heading title="Склад" sub="Физические остатки и действующие резервы" />
      <div className="tools">
        <select aria-label="Остаток" {...low}>
          <option value="">Все товары</option>
          <option value="1">Осталось 3 шт. или меньше</option>
        </select>
      </div>
      <StockTable
        data={data}
        products={Object.values(data.products).filter(
          (p) => !low.value || lowStock(data).includes(p.id),
        )}
        label="Версия / Резервы"
        action={(p) => (
          <>
            v{data.inventory[p.id]?.version}{' '}
            {data.reservations
              .filter((r) => r.productId === p.id)
              .map((r) => (
                <Link key={r.orderId} to={'/orders/' + r.orderId}>
                  {' '}
                  #{r.orderId} × {r.quantity}{' '}
                </Link>
              ))}
          </>
        )}
      />
    </>
  )
}
export function Products({ data }: Props) {
  const f = useFilters(),
    q = f('q'),
    cat = f('category'),
    sort = f('sort')
  const query = useQuery({
    queryKey: ['search', q.value],
    queryFn: ({ signal }) => search(q.value, signal),
    retry: 1,
  })
  const active = useDrafts((s) => s.active)
  const [notice, setNotice] = useState('')
  const create = useCommand()
  const drafts = sorted(data).filter(editable)
  const target = drafts.find((o) => o.id === active)
  const products = Object.values(data.products)
  const matches = products.filter(
    (p) => query.data?.includes(p.id) && (!cat.value || p.category === cat.value),
  )
  matches.sort((a, b) =>
    sort.value === 'asc'
      ? a.priceMinor - b.priceMinor
      : sort.value === 'desc'
        ? b.priceMinor - a.priceMinor
        : a.name.localeCompare(b.name, 'ru'),
  )
  function add(id: string) {
    const insert = (o: Order) => {
      try {
        addProduct(data, o, id)
        setNotice('Добавлено в заказ #' + o.id)
      } catch (error) {
        setNotice(String(error))
      }
    }
    if (target) insert(target)
    else {
      const orderId = crypto.randomUUID().slice(0, 8).toUpperCase()
      create.mutate(
        { kind: 'create', id: orderId, version: 0 },
        { onSuccess: (r) => insert(r.data.orders[orderId]!) },
      )
    }
  }
  return (
    <>
      <Heading title="Товары" sub="Каталог и доступное количество">
        {target && <Link to={'/orders/' + target.id}>В заказ #{target.id} →</Link>}
      </Heading>
      <div className="tools">
        <input type="search" aria-label="Поиск" placeholder="Название или артикул" {...q} />
        <select aria-label="Категория" {...cat}>
          <option value="">Все категории</option>
          {Array.from(new Set(products.map((p) => p.category))).map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
        <select aria-label="Сортировка" {...sort}>
          <option value="">По названию</option>
          <option value="asc">Сначала дешевле</option>
          <option value="desc">Сначала дороже</option>
        </select>
        <select
          aria-label="Черновик"
          value={target?.id ?? ''}
          onChange={(e) => {
            useDrafts.getState().select(e.target.value)
            setNotice('')
          }}
        >
          <option value="">В новый заказ</option>
          {drafts.map((o) => (
            <option key={o.id} value={o.id}>
              В заказ #{o.id}
            </option>
          ))}
        </select>
      </div>
      {notice && <p role="status">{notice}</p>}
      <Problem error={create.error} />
      {query.isPending ? (
        <p role="status">Поиск…</p>
      ) : query.isError ? (
        <>
          <Problem error={query.error} />
          <button onClick={() => void query.refetch()}>Повторить</button>
        </>
      ) : (
        <StockTable
          data={data}
          products={matches}
          label="В заказ"
          action={(p) => (
            <button
              aria-label={'Добавить ' + p.name}
              disabled={create.isPending || !available(data, p.id)}
              onClick={() => add(p.id)}
            >
              <Icon name="plus" size={16} />
              Добавить
            </button>
          )}
        />
      )}
    </>
  )
}
