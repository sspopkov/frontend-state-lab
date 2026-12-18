import { useState } from 'react'
import { useIsFetching, useMutation, useQueryClient } from '@tanstack/react-query'
import type { Data } from '../../domain/model'
import { available, preview, reserved } from '../../domain/pricing'
import { experiments, lookupKey, reason, run, type Experiment } from '../../application/lab/run'
import { Heading, money } from '../components/ui'
import './lab.css'
export function Lab({ data }: { data: Data }) {
  const client = useQueryClient()
  const [delay, setDelay] = useState(1500)
  const [initial, setInitial] = useState(data)
  const [events, setEvents] = useState<string[]>([])
  const log = (msg: string) => setEvents((list) => [...list, msg].slice(-30))
  const query = useIsFetching({ queryKey: lookupKey })
  const task = useMutation({
    mutationKey: ['experiment'],
    mutationFn: (mode: Experiment) => run(client, mode, delay, log, setInitial),
    onMutate: (mode) => setEvents([mode === 'reset' ? 'Сброс' : experiments[mode]]),
    onError: (e) => log(reason(e)),
    onSuccess: () => log('Готово'),
  })
  const order = data.orders.L1!
  const quote = preview(data, initial.orders.L1!)
  const busy = task.isPending
  const derived = {
    subtotal: quote.subtotal,
    discount: quote.discount,
    total: quote.total,
    available: available(data, 'p1'),
    issues: quote.issues.map((e) => e.code),
  }
  return (
    <>
      <Heading
        title="State & Business Logic Lab"
        sub="Каждый запуск восстанавливает два независимых черновика. Рабочие заказы не меняются."
      >
        <button disabled={busy} onClick={() => task.mutate('reset')}>
          Сбросить
        </button>
      </Heading>
      <section className="panel">
        <div className="row">
          <label htmlFor="latency">Задержка API · {delay} мс</label>
          <input
            id="latency"
            type="range"
            min="0"
            max="5000"
            step="100"
            disabled={busy}
            value={delay}
            onChange={(e) => setDelay(Number(e.target.value))}
          />
        </div>
        <div className="experiments">
          {Object.entries(experiments).map(([key, title], i) => (
            <button
              key={key}
              disabled={busy}
              className={task.variables === key ? 'primary' : ''}
              onClick={() => task.mutate(key as Experiment)}
            >
              0{i + 1} {title}
            </button>
          ))}
        </div>
        <p>
          Для отмены запустите поиск с задержкой и нажмите «Прервать поиск» до получения ответа.
          Ошибки в сценариях 02 и 06 заданы заранее.
        </p>
        <div className="tools">
          <button
            disabled={!query}
            onClick={() => void client.cancelQueries({ queryKey: lookupKey })}
          >
            Прервать поиск
          </button>
          <strong role="status">
            {busy
              ? 'Запрос выполняется…'
              : task.isError
                ? 'Операция отклонена'
                : task.isSuccess
                  ? 'Завершено'
                  : 'Готово к запуску'}
          </strong>
        </div>
      </section>
      <div className="charts">
        <section className="panel">
          <h2>События и причины отказов</h2>
          <ol aria-live="polite">
            {events.map((msg, i) => (
              <li key={i}>{msg}</li>
            ))}
          </ol>
          {Object.values(data.orders).map((o) => (
            <div key={o.id} className="line">
              <strong>
                {o.id} · v{o.version}
              </strong>
              <span>{o.history.map((h) => h.status).join(' → ')}</span>
            </div>
          ))}
        </section>
        <section className="panel">
          <h2>Заказ L1 · {money(quote.total)}</h2>
          <div className="line">
            Заметка<strong>{order.note || '—'}</strong>
          </div>
          <div className="line">
            Зарезервировано<strong>{reserved(data, 'p1')}</strong>
          </div>
          <div className="line">
            Доступно<strong>{derived.available}</strong>
          </div>
        </section>
      </div>
      <section className="panel">
        {Object.entries({
          'Исходное состояние': initial.orders,
          'Нормализованные сущности': data,
          'Расчёт исходного черновика на текущем складе': derived,
        }).map(([label, value]) => (
          <details key={label}>
            <summary>{label}</summary>
            <pre>{JSON.stringify(value, null, 2)}</pre>
          </details>
        ))}
      </section>
    </>
  )
}
