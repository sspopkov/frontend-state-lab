// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeAll, afterAll, beforeEach, vi } from 'vitest'
import { setupServer } from 'msw/node'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router'
import { handlers } from '../../src/infrastructure/mock/handlers'
import { memoryStorage } from '../../src/infrastructure/mock/storage'
import { read, send, search } from '../../src/infrastructure/api/client'
import { confirmation } from '../../src/domain/orders'
import { available } from '../../src/domain/pricing'
import type { Data } from '../../src/domain/model'
import { dataKey, execute, publish } from '../../src/application/queries/data'
import { lookupKey, run } from '../../src/application/lab/run'
import { App } from '../../src/app/App'

const server = setupServer()
let client: QueryClient
let d: Data
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
beforeEach(async () => {
  server.resetHandlers(...handlers(memoryStorage()))
  client = new QueryClient()
  d = await read('lab')
  publish(client, 'lab', d)
})
afterEach(() => {
  cleanup()
  client.clear()
  vi.restoreAllMocks()
})
afterAll(() => server.close())
const get = () => client.getQueryData<Data>(dataKey('lab'))!
const confirm = (id = 'L1', key = 'test') => confirmation(d, d.orders[id]!, d.orders[id]!, key)
describe('orders through MSW', () => {
  it('creates and confirms a draft, then releases the stock', async () => {
    const { data } = await send('lab', { kind: 'create', id: 'X', version: 0 })
    const result = await send('lab', confirmation(data, data.orders.X!, d.orders.L1!, 'x'))
    expect(available(result.data, 'p1')).toBe(0)
    const cancelled = await send('lab', { kind: 'cancel', id: 'X', version: 2 })
    expect(available(cancelled.data, 'p1')).toBe(1)
    expect(cancelled.data.orders.X!.history.map((e) => e.status)).toEqual([
      'DRAFT',
      'CONFIRMED',
      'CANCELLED',
    ])
  })
  it('prevents forgery, invalid quantities and duplicate lines', async () => {
    const item = { productId: 'p1', quantity: 1, priceMinor: 1 }
    for (const items of [[item, item], [{ ...item, quantity: -1 }], []]) {
      await expect(
        send(
          'lab',
          confirmation(d, d.orders.L1!, { customerId: 'c1', items, discountIds: [] }, 'x'),
        ),
      ).rejects.toMatchObject({ status: 422 })
    }
    const result = await send(
      'lab',
      confirmation(d, d.orders.L1!, { customerId: 'c1', items: [item], discountIds: [] }, 'x'),
    )
    expect(result.data.orders.L1!.items[0]!.priceMinor).toBe(d.products.p1!.priceMinor)
  })
  it('serializes competing writes and rejects stale versions', async () => {
    const results = await Promise.allSettled([
      send('lab', confirm()),
      send('lab', confirm('L2', 'y')),
    ])
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    expect(results.find((r) => r.status === 'rejected')).toMatchObject({ reason: { status: 409 } })
    expect((await read('lab')).reservations).toHaveLength(1)
  })
  it('replays a committed operation before version check, but rejects key reuse', async () => {
    const results = await Promise.all([send('lab', confirm()), send('lab', confirm())])
    expect(results.filter((r) => r.replayed)).toHaveLength(1)
    expect((await read('lab')).orders.L1!.history).toHaveLength(2)
    await expect(send('lab', confirm('L2'))).rejects.toMatchObject({ code: 'KEY_REUSED' })
  })
  it('rejects stale drafts and invalid transitions', async () => {
    await expect(send('lab', { kind: 'complete', version: 2, id: 'L1' })).rejects.toMatchObject({
      code: 'INVALID_TRANSITION',
    })
    await send('lab', { kind: 'note', id: 'L1', note: 'changed', version: 2 })
    await expect(send('lab', confirm())).rejects.toMatchObject({ code: 'VERSION_CONFLICT' })
    expect((await read('lab')).reservations).toEqual([])
  })
  it('exposes an optimistic update and rolls back only the edited field', async () => {
    const attempt = execute(
      client,
      'lab',
      { kind: 'note', id: 'L1', version: 2, note: 'edited' },
      { delay: 180, fail: true },
    )
    const rejection = expect(attempt).rejects.toMatchObject({ status: 503 })
    await waitFor(() => expect(get().orders.L1?.note).toBe('edited'))
    client.setQueryData(dataKey('lab'), {
      ...d,
      orders: { ...get().orders, L2: { ...d.orders.L2!, note: 'other' } },
    })
    await rejection
    expect(get().orders.L1?.note).toBe('')
    expect(get().orders.L2?.note).toBe('other')
  })
  it('discards older mutation snapshots', async () => {
    await execute(client, 'lab', confirm())
    publish(client, 'lab', d)
    expect(get().orders.L1!.status).toBe('CONFIRMED')
  })
  it('preserves a newer version of the same order during rollback', async () => {
    const pending = execute(
      client,
      'lab',
      { kind: 'note', id: 'L1', version: 2, note: 'edited' },
      { delay: 250, fail: true },
    )
    const rejection = expect(pending).rejects.toMatchObject({ status: 503 })
    await waitFor(() => expect(get().orders.L1?.note).toBe('edited'))
    const newer = await send('lab', { kind: 'note', id: 'L1', version: 2, note: 'newer' })
    publish(client, 'lab', newer.data)
    await rejection
    expect(get().orders.L1?.note).toBe('newer')
  })
  it('keeps main data isolated when resetting the lab', async () => {
    const before = await read('main')
    await run(
      client,
      'repeat',
      0,
      () => {},
      () => {},
    )
    expect(get().reservations).toHaveLength(1)
    await run(
      client,
      'reset',
      0,
      () => {},
      () => {},
    )
    expect(get().reservations).toHaveLength(0)
    expect(await read('main')).toEqual(before)
  })
  it('aborts fetch and reports cancellation even after a previous search succeeded', async () => {
    const controller = new AbortController()
    const request = search('Sony', controller.signal, 'lab', { delay: 300 })
    controller.abort()
    await expect(request).rejects.toMatchObject({ name: 'AbortError' })
    await run(
      client,
      'slow',
      0,
      () => {},
      () => {},
    )
    expect(client.getQueryData(lookupKey)).toEqual(['p1'])
    const pending = run(
      client,
      'abort',
      300,
      () => {},
      () => {},
    )
    const rejected = expect(pending).rejects.toThrow()
    await waitFor(() => expect(client.isFetching({ queryKey: lookupKey })).toBe(1))
    await client.cancelQueries({ queryKey: lookupKey })
    await rejected
    expect(client.getQueryData(lookupKey)).toBeUndefined()
  })
  it('creates, edits, confirms and cancels through the React UI', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/orders']}>
          <App />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    fireEvent.click(await screen.findByText('Новый заказ'))
    const customer = await screen.findByLabelText('Клиент')
    fireEvent.change(customer, { target: { value: 'c1' } })
    fireEvent.click(screen.getByText('+ Из каталога'))
    fireEvent.click(await screen.findByLabelText('Добавить Клавиатура Keychron K3'))
    fireEvent.click(await screen.findByText(/^В заказ #.*→/))
    const quantity = await screen.findByRole('spinbutton')
    fireEvent.change(quantity, { target: { value: '0' } })
    expect((screen.getByText('Подтвердить заказ') as HTMLButtonElement).disabled).toBe(true)
    fireEvent.change(quantity, { target: { value: '2' } })
    fireEvent.click(await screen.findByText('Подтвердить заказ'))
    await screen.findByText('Взять в работу')
    await waitFor(() =>
      expect((screen.getByText('Отменить заказ') as HTMLButtonElement).disabled).toBe(false),
    )
    fireEvent.click(screen.getByText('Отменить заказ'))
    await waitFor(() => expect(screen.getAllByText('Отменён')).toHaveLength(2))
  })
})
