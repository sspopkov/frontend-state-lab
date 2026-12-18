import { queryOptions, useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query'
import type { Command, Data } from '../../domain/model'
import { ApiError, read, send, type Space, type Simulation } from '../../infrastructure/api/client'

export const dataKey = (space: Space) => ['data', space] as const
export const snapshot = (space: Space) =>
  queryOptions({
    queryKey: dataKey(space),
    queryFn: ({ signal }) => read(space, signal),
    staleTime: 15000,
    retry: (count, error) => count < 1 && (!(error instanceof ApiError) || error.status >= 500),
  })
export function publish(client: QueryClient, space: Space, next: Data) {
  client.setQueryData<Data>(dataKey(space), (old) =>
    old && old.revision > next.revision ? old : next,
  )
}
export async function execute(
  client: QueryClient,
  space: Space,
  c: Command,
  simulation?: Simulation,
) {
  const queryKey = dataKey(space)
  const edit = (change: (d: Data) => Data) =>
    client.setQueryData<Data>(queryKey, (d) => d && change(d))
  await client.cancelQueries({ queryKey })
  const previous = client.getQueryData<Data>(queryKey)?.orders[c.id]
  if (c.kind === 'note' && previous?.version === c.version) {
    edit((d) => ({ ...d, orders: { ...d.orders, [c.id]: { ...previous, note: c.note } } }))
  }
  try {
    const result = await send(space, c, simulation)
    await client.cancelQueries({ queryKey })
    publish(client, space, result.data)
    return result
  } catch (error) {
    if (c.kind === 'note' && previous)
      edit((d) => {
        const current = d.orders[c.id]
        if (current?.version !== previous.version || current.note !== c.note) return d
        return { ...d, orders: { ...d.orders, [c.id]: { ...current, note: previous.note } } }
      })
    throw error
  } finally {
    await client.invalidateQueries({ queryKey })
  }
}
export function useCommand() {
  const client = useQueryClient()
  return useMutation({
    mutationKey: ['command'],
    scope: { id: 'main-writes' },
    mutationFn: (c: Command) => execute(client, 'main', c),
    retry: false,
  })
}
