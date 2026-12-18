import { type QueryClient, isCancelledError } from '@tanstack/react-query'
import type { Data } from '../../domain/model'
import { confirmation } from '../../domain/orders'
import { ApiError, resetLab, search } from '../../infrastructure/api/client'
import { dataKey, execute } from '../queries/data'

export const experiments = {
  slow: 'Медленный запрос',
  failure: 'Ошибка API',
  conflict: 'Конфликт версий',
  race: 'Конкурентный резерв',
  abort: 'Отмена запроса',
  rollback: 'Откат заметки',
  invalid: 'Запрещённый переход',
  repeat: 'Повтор подтверждения',
}
export type Experiment = keyof typeof experiments | 'reset'
export const lookupKey = ['lab-search']
export function reason(e: unknown) {
  if (isCancelledError(e)) return 'Запрос отменён через AbortSignal'
  if (e instanceof ApiError) return `${e.status} · ${e.code} · ${e.message}`
  return String(e)
}
export async function run(
  client: QueryClient,
  mode: Experiment,
  delay: number,
  log: (msg: string) => void,
  before: (d: Data) => void,
) {
  await client.cancelQueries({ queryKey: dataKey('lab') })
  const d = await resetLab()
  client.setQueryData(dataKey('lab'), d)
  before(d)
  log('Сброс · два черновика, одна единица товара')
  const a = d.orders.L1!,
    b = d.orders.L2!
  const command = confirmation(d, a, a, 'first')
  const note = { kind: 'note', id: a.id, version: a.version, note: 'Доставка утром' } as const
  switch (mode) {
    case 'reset':
      return
    case 'slow':
    case 'failure':
    case 'abort': {
      // A cancelled fetchQuery can resolve to previous cached data. Start each trial cold.
      client.removeQueries({ queryKey: lookupKey, exact: true })
      log('Отправлен поиск Sony')
      const result = await client.fetchQuery({
        queryKey: lookupKey,
        queryFn: ({ signal }) => search('Sony', signal, 'lab', { delay, fail: mode === 'failure' }),
        retry: false,
        staleTime: 0,
      })
      log('Результат поиска · ' + result.join(', '))
      return
    }
    case 'conflict':
      await execute(client, 'lab', note)
      log('Другой оператор обновил L1. Попытка подтвердить старую версию ' + a.version)
      await execute(client, 'lab', command, { delay })
      return
    case 'race': {
      const results = await Promise.allSettled(
        [command, confirmation(d, b, b, 'second')].map((c) => execute(client, 'lab', c, { delay })),
      )
      results.forEach((r, i) =>
        log('L' + (i + 1) + ' · ' + (r.status === 'fulfilled' ? 'CONFIRMED' : reason(r.reason))),
      )
      if (results.filter((r) => r.status === 'fulfilled').length !== 1)
        throw new Error('Ожидался один резерв')
      return
    }
    case 'rollback':
      log('Оптимистичная заметка «Доставка утром». Ожидается откат.')
      await execute(client, 'lab', note, { delay, fail: true })
      return
    case 'invalid':
      log('L1 · DRAFT → COMPLETED')
      await execute(client, 'lab', { id: a.id, kind: 'complete', version: a.version }, { delay })
      return
    case 'repeat': {
      await execute(client, 'lab', command, { delay })
      log('L1 · CONFIRMED, повтор той же команды')
      const result = await execute(client, 'lab', command)
      log('Повтор распознан · ' + String(result.replayed) + ' · версия ' + result.version)
    }
  }
}
