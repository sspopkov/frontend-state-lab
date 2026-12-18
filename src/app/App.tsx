import { useState } from 'react'
import { Routes, Route, NavLink, Link, useLocation, useMatch } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { snapshot } from '../application/queries/data'
import { Icon, Problem } from '../presentation/components/ui'
import { Dashboard } from '../presentation/pages/Dashboard'
import { Products, Orders, Customers, Inventory } from '../presentation/pages/Lists'
import { Editor } from '../presentation/pages/Editor'
import { Lab } from '../presentation/pages/Lab'

const nav = [
  ['/', 'Обзор', 'home'],
  ['/orders', 'Заказы', 'orders'],
  ['/products', 'Товары', 'box'],
  ['/customers', 'Клиенты', 'users'],
  ['/inventory', 'Склад', 'store'],
  ['/lab', 'Лаборатория', 'lab'],
] as const
export function App() {
  const [open, setOpen] = useState(false)
  const { pathname } = useLocation()
  const lab = !!useMatch('/lab')
  const q = useQuery(snapshot(lab ? 'lab' : 'main'))
  const d = q.data
  const item = nav.find(([url]) => pathname === url || pathname.startsWith(url + '/'))
  return (
    <div className="shell">
      {open && (
        <button aria-label="Закрыть меню" className="shade" onClick={() => setOpen(false)} />
      )}
      <aside className={open ? 'show' : ''}>
        <Link className="brand" to="/" onClick={() => setOpen(false)}>
          <svg width="33" height="34" viewBox="0 0 36 36" aria-hidden="true">
            <path
              fill="#604bea"
              d="M2 10 18 1l16 9-16 9zM2 18l5-3 11 6 11-6 5 3-16 9zM2 26l5-3 11 6 11-6 5 3-16 9z"
            />
          </svg>
          Контур
        </Link>
        <nav>
          {nav.map(([url, name, icon], i) => (
            <div key={url}>
              {(i === 0 || i === 5) && <small>{i ? 'Разработка' : 'Управление'}</small>}
              <NavLink to={url} onClick={() => setOpen(false)}>
                <Icon name={icon} />
                {name}
              </NavLink>
            </div>
          ))}
        </nav>
        <div className="account">
          <i className="avatar">АК</i>
          <div>
            Алексей Ким<small>Администратор</small>
          </div>
        </div>
      </aside>
      <div className="body">
        <header>
          <button className="mobile" onClick={() => setOpen(true)} aria-label="Меню">
            <Icon name="menu" />
          </button>
          <span className="crumb">Рабочее пространство / </span>
          {item?.[1]}
          <div className="connection">
            {q.isError ? 'Ошибка API' : q.isFetching ? 'Загрузка…' : 'MSW API'}
          </div>
          <button
            title="Обновить"
            aria-label="Обновить"
            disabled={q.isFetching || lab}
            onClick={() => void q.refetch()}
          >
            <Icon name="refresh" size={16} />
          </button>
        </header>
        <main>
          {q.isError && (
            <div>
              <Problem error={q.error} />
              <button onClick={() => void q.refetch()}>Повторить</button>
            </div>
          )}
          {d ? (
            <Routes>
              <Route path="/" element={<Dashboard data={d} />} />
              <Route path="/products" element={<Products data={d} />} />
              <Route path="/customers" element={<Customers data={d} />} />
              <Route path="/inventory" element={<Inventory data={d} />} />
              <Route path="/orders" element={<Orders data={d} />} />
              <Route path="/orders/:id" element={<Editor key={pathname} data={d} />} />
              <Route path="/lab" element={<Lab data={d} />} />
              <Route path="*" element={<Link to="/">Вернуться на главную</Link>} />
            </Routes>
          ) : (
            q.isPending && <p role="status">Загрузка данных…</p>
          )}
        </main>
      </div>
    </div>
  )
}
