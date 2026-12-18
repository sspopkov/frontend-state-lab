import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { lookup, type Data, type Order, type Command, type Table } from '../../domain/model'
import { canAnnotate, confirmation, editable, steps } from '../../domain/orders'
import { price, available } from '../../domain/pricing'
import { ApiError } from '../../infrastructure/api/client'
import {
  changeQuantity,
  fromOrder,
  inspect,
  useDrafts,
  type Draft,
} from '../../application/drafts/store'
import { useCommand } from '../../application/queries/data'
import { Badge, date, Heading, Icon, labels, money, Problem } from '../components/ui'

export function Editor({ data }: { data: Data }) {
  const order = lookup(data.orders, useParams().id ?? '')
  return order ? (
    <Form data={data} order={order} />
  ) : (
    <p>
      Заказ не найден. <Link to="/orders">Все заказы</Link>
    </p>
  )
}
const actions = {
  cancel: 'Отменить заказ',
  startProcessing: 'Взять в работу',
  complete: 'Завершить заказ',
}
function Form({ data, order: o }: { data: Data; order: Order }) {
  const { id, version } = o
  const stored = useDrafts((s) => s.byId[id])
  const draft = stored ?? fromOrder(o)
  const [invalid, setInvalid] = useState<Table<{ value: string; message: string }>>({})
  const [note, setNote] = useState<string>()
  const [message, setMessage] = useState('')
  const mutation = useCommand()
  const edit = editable(o)
  const view = inspect(data, o, draft)
  const { fields, stale } = view
  const quote = edit ? view.quote : price(data, o, o.charges)
  const invalidInput = Object.keys(invalid).length > 0
  const busy = mutation.isPending
  const blocked = busy || stale || !!draft.pending
  function put(d: Draft) {
    setMessage('')
    useDrafts.getState().put(id, d)
  }
  function discard() {
    setInvalid({})
    useDrafts.getState().clear(id)
    mutation.reset()
  }
  function updateQuantity(productId: string, raw?: string) {
    const next = { ...invalid }
    delete next[productId]
    try {
      put(changeQuantity(data, draft, productId, raw === undefined ? undefined : Number(raw)))
    } catch (error) {
      next[productId] = {
        value: raw ?? '',
        message: error instanceof Error ? error.message : String(error),
      }
    }
    setInvalid(next)
  }
  async function submit(c: Command) {
    setMessage('')
    if (c.kind === 'confirm') put({ ...draft, pending: c })
    const submitted = useDrafts.getState().byId[id]
    try {
      await mutation.mutateAsync(c)
      if (c.kind === 'note') setNote(undefined)
      else {
        // Navigation can expose the same draft to another editor while the request is in flight.
        if (useDrafts.getState().byId[id] === submitted) useDrafts.getState().clear(id)
        setInvalid({})
      }
      setMessage('Изменения сохранены')
    } catch (error) {
      if (c.kind === 'confirm' && error instanceof ApiError && error.status < 500)
        put({ ...draft, pending: undefined })
    }
  }
  return (
    <>
      <Link to="/orders">← Все заказы</Link>
      <Heading
        title={'Заказ #' + id}
        sub={'Версия ' + version + (stored ? ' · Есть несохранённые изменения' : '')}
      >
        <Badge status={o.status} />
      </Heading>
      <Problem error={mutation.error} />
      {message && <p role="status">{message}</p>}
      {draft.pending && !busy && (
        <div className="panel">
          <p>Результат подтверждения неизвестен. Повтор безопасен.</p>
          <button onClick={() => void submit(draft.pending!)}>Повторить подтверждение</button>
        </div>
      )}
      {stale && !busy && !draft.pending && (
        <div className="panel">
          <p role="alert">
            Заказ изменился с версии {draft.version}. На сервере —{' '}
            {data.customers[o.customerId]?.name ?? 'без клиента'},{' '}
            {o.items.map((i) => data.products[i.productId]?.name + ' × ' + i.quantity).join(', ') ||
              'без товаров'}
            , скидки {o.discountIds.join(', ') || 'отсутствуют'}. Заметка — {o.note || 'нет'}.
          </p>
          {edit && (
            <button onClick={() => put({ ...draft, version })}>
              Сохранить мои поля для проверки
            </button>
          )}
          <button onClick={discard}>Загрузить серверную версию</button>
        </div>
      )}
      <div className="editor">
        <div className="stack">
          <section className="panel">
            <h2>Клиент</h2>
            {edit ? (
              <select
                aria-label="Клиент"
                value={draft.customerId}
                disabled={blocked}
                onChange={(e) => put({ ...draft, customerId: e.target.value })}
              >
                <option value="">Выберите клиента</option>
                {Object.values(data.customers).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} · {c.loyaltyTier}
                  </option>
                ))}
              </select>
            ) : (
              <p>{data.customers[o.customerId]?.name ?? 'Без клиента'}</p>
            )}
          </section>
          <section className="panel">
            <div className="row">
              <h2>Состав заказа</h2>
              {edit && !blocked && (
                <Link to="/products" onClick={() => useDrafts.getState().select(id)}>
                  + Из каталога
                </Link>
              )}
            </div>
            {(edit ? fields.items : o.items).map((i) => {
              const p = data.products[i.productId]!
              return (
                <div key={p.id} className="line">
                  <div>
                    <strong>{p.name}</strong>
                    <small>
                      {money(i.priceMinor ?? p.priceMinor)} за шт.{' '}
                      {edit && ' · Доступно ' + available(data, p.id)}
                    </small>
                  </div>
                  {edit ? (
                    <>
                      <input
                        aria-label={'Количество ' + p.name}
                        type="number"
                        min="1"
                        step="1"
                        aria-invalid={invalid[p.id] !== undefined}
                        disabled={blocked}
                        value={invalid[p.id]?.value ?? i.quantity}
                        onChange={(e) => updateQuantity(p.id, e.target.value)}
                      />
                      <button
                        aria-label={'Удалить ' + p.name}
                        disabled={blocked}
                        onClick={() => updateQuantity(p.id)}
                      >
                        <Icon name="remove" />
                      </button>
                    </>
                  ) : (
                    <span>× {i.quantity}</span>
                  )}
                </div>
              )
            })}
            {Object.entries(invalid).map(([key, error]) => (
              <p key={key} role="alert">
                {data.products[key]?.name} — {error.message}
              </p>
            ))}
            {!fields.items.length && <p>Пока нет товаров</p>}
          </section>
          {edit && (
            <section className="panel">
              <h2>Скидки</h2>
              <p>Скидку на аудио можно сочетать с одной из остальных.</p>
              {Object.values(data.discounts).map((d) => (
                <label className="check" key={d.id}>
                  <input
                    type="checkbox"
                    disabled={blocked}
                    checked={draft.discountIds.includes(d.id)}
                    onChange={(e) =>
                      put({
                        ...draft,
                        discountIds: e.target.checked
                          ? [...draft.discountIds, d.id]
                          : draft.discountIds.filter((k) => k !== d.id),
                      })
                    }
                  />
                  {d.name}
                </label>
              ))}
            </section>
          )}
          <section className="panel">
            <h2>Заметка</h2>
            {canAnnotate(o) ? (
              <>
                <textarea
                  aria-label="Заметка"
                  maxLength={500}
                  disabled={busy}
                  value={busy ? o.note : (note ?? o.note)}
                  onChange={(e) => setNote(e.target.value)}
                />
                <button
                  disabled={busy || !!stored || note === undefined || note === o.note}
                  onClick={() => void submit({ kind: 'note', id, version, note: note ?? '' })}
                >
                  Сохранить заметку
                </button>
                {stored && <small>Сначала сохраните черновик</small>}
              </>
            ) : (
              <p>{o.note || 'Без заметки'}</p>
            )}
          </section>
        </div>
        <div className="stack">
          <section className="panel summary">
            <h2>Расчёт</h2>
            <div className="line">
              Товары <strong>{money(quote.subtotal)}</strong>
            </div>
            {quote.charges.map((c) => (
              <div className="line" key={c.id}>
                {data.discounts[c.id]?.name}
                <span>−{money(c.amount)}</span>
              </div>
            ))}
            <div className="line">
              Скидка <strong>{money(quote.discount)}</strong>
            </div>
            <div className="line">
              <h2>Итого</h2>
              <h2>{money(quote.total)}</h2>
            </div>
            {edit && quote.issues.map((e, i) => <p key={i}>{e.message}</p>)}
            {edit && (
              <>
                <button
                  className="primary"
                  disabled={blocked || invalidInput || !view.canConfirm}
                  onClick={() => void submit(confirmation(data, o, fields, crypto.randomUUID()))}
                >
                  Подтвердить заказ
                </button>
                <button
                  disabled={blocked || invalidInput || !stored}
                  onClick={() => void submit({ kind: 'save', id, version, fields })}
                >
                  Сохранить черновик
                </button>
              </>
            )}
            {steps(o.status).map(
              (step) =>
                step !== 'confirm' && (
                  <button
                    key={step}
                    disabled={blocked}
                    className={step === 'cancel' ? 'danger' : 'primary'}
                    onClick={() => {
                      if (step !== 'cancel' || window.confirm('Отменить заказ #' + id + '?'))
                        void submit({ kind: step, id, version })
                    }}
                  >
                    {actions[step]}
                  </button>
                ),
            )}
            {busy && <p role="status">Сохранение…</p>}
          </section>
          <section className="panel">
            <h2>История статусов</h2>
            {o.history.map((h) => (
              <div className="line" key={h.status}>
                {labels[h.status]}
                <small>{date(h.at)}</small>
              </div>
            ))}
          </section>
        </div>
      </div>
    </>
  )
}
