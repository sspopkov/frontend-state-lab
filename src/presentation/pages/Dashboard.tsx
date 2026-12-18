import { useState } from 'react'
import { Link } from 'react-router'
import type { Data, OrderStatus } from '../../domain/model'
import { report } from '../../application/report'
import { Heading, Icon, labels, money, NewOrder, OrderTable, sorted } from '../components/ui'

function Chart({ series }: { series: ReturnType<typeof report>['series'] }) {
  const max = Math.max(4000, Math.ceil(Math.max(...series.map((p) => p.value)) / 4000000) * 4000000)
  const points = series.map(({ value }, i) => ({
    x: (i * 560) / (series.length - 1),
    y: 158 - (value * 146) / max,
  }))
  const path = points
    .map(({ x, y }, i) => {
      const prev = points[i - 1]
      if (!prev) return `M${x},${y}`
      const m = (x + prev.x) / 2
      return `C${m},${prev.y} ${m},${y} ${x},${y}`
    })
    .join(' ')
  return (
    <div className="chart">
      <div className="axis">
        {[4, 3, 2, 1, 0].map((i) => (
          <small key={i}>{money((max * i) / 4)}</small>
        ))}
      </div>
      <div>
        <svg
          viewBox="0 0 560 174"
          preserveAspectRatio="none"
          role="img"
          aria-label="Выручка за период"
        >
          <defs>
            <linearGradient id="area" x1="0" x2="0" y1="0" y2="1">
              <stop stopColor="#7362f3" stopOpacity=".26" />
              <stop offset="1" stopColor="#7362f3" stopOpacity=".015" />
            </linearGradient>
          </defs>
          {[0, 1, 2, 3, 4].map((i) => (
            <path key={i} d={`M0 ${12 + i * 36.5}h560`} stroke="#e6e7ef" strokeDasharray="4 4" />
          ))}
          <path d={path + 'L560,158H0Z'} fill="url(#area)" />
          <path
            d={path}
            fill="none"
            stroke="#6854ee"
            strokeWidth="3"
            vectorEffect="non-scaling-stroke"
          />
          {points.map(({ x, y }, i) => (
            <circle cx={x} cy={y} r="3.6" fill="white" stroke="#6854ee" strokeWidth="2" key={x}>
              <title>{series[i]!.day + ' · ' + money(series[i]!.value)}</title>
            </circle>
          ))}
        </svg>
        <div className="dates">
          {series.map(
            (p, i) =>
              (series.length === 7 || i % 2 === 1) && (
                <small key={p.day}>{p.day.slice(0, 5)}</small>
              ),
          )}
        </div>
      </div>
    </div>
  )
}
export function Dashboard({ data }: { data: Data }) {
  const [days, setDays] = useState(7)
  const orders = sorted(data)
  const { counts, series, revenue, active, low } = report(data, orders, days, new Date())
  const cards = [
    ['money', 'Выручка', money(revenue), '/orders?status=COMPLETED'],
    ['orders', 'Всего заказов', orders.length, '/orders'],
    ['clock', 'В работе', active, '/orders?status=active'],
    ['alert', 'Мало на складе', low, '/inventory?low=1'],
  ] as const
  const segments = Object.entries(counts).map(([status, count], i) => ({
    status: status as OrderStatus,
    count,
    color: ['#6652ea', '#53b4f5', '#2dc6aa', '#c9cedd', '#ff9175'][i]!,
  }))
  let offset = 0
  const gradient = segments
    .map((s) => {
      const start = offset
      offset += (s.count * 100) / Math.max(1, orders.length)
      return s.count
        ? `${s.color} ${start}% ${offset - 0.45}%,white ${offset - 0.45}% ${offset}%`
        : ''
    })
    .filter(Boolean)
    .join(',')
  return (
    <>
      <Heading title="Обзор" sub="Показатели магазина за всё время">
        <NewOrder />
      </Heading>
      <div className="cards">
        {cards.map(([icon, title, value, to]) => (
          <Link className="panel metric" key={icon} to={to}>
            <div>
              <i>
                <Icon name={icon} size={20} />
              </i>
              {title}
            </div>
            <b>{value}</b>
          </Link>
        ))}
      </div>
      <div className="charts">
        <section className="panel">
          <div className="row">
            <h2>Динамика выручки</h2>
            <select
              aria-label="Период"
              value={days}
              onChange={(e) => setDays(Number(e.target.value))}
            >
              <option value={7}>7 дней</option>
              <option value={14}>14 дней</option>
            </select>
          </div>
          <Chart series={series} />
        </section>
        <section className="panel">
          <h2>Статусы заказов</h2>
          <div className="breakdown">
            <div
              className="ring"
              style={{ background: gradient ? 'conic-gradient(' + gradient + ')' : '#eee' }}
            >
              <div>
                <b>{orders.length}</b>
                <small>Заказов</small>
              </div>
            </div>
            <div>
              {segments.map((s) => (
                <Link key={s.status} to={'/orders?status=' + s.status}>
                  <i style={{ background: s.color }} />
                  {labels[s.status]}
                  <strong>{s.count}</strong>
                </Link>
              ))}
            </div>
          </div>
        </section>
      </div>
      <section className="panel flush">
        <div className="row">
          <h2>Последние заказы</h2>
          <Link to="/orders">
            Все заказы <Icon name="arrow" size={16} />
          </Link>
        </div>
        <OrderTable data={data} orders={orders.slice(0, 6)} />
      </section>
    </>
  )
}
