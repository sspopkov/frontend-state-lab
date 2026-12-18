import type { Command, Data } from '../../domain/model'
export type Space = 'main' | 'lab'
export type Simulation = { delay?: number; fail?: boolean }
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly productId?: string,
  ) {
    super(message)
  }
}
async function request<T>(
  space: Space,
  path: string,
  options: Simulation = {},
  signal?: AbortSignal,
  body?: Command | null,
): Promise<T> {
  const url = new URL('/api/' + space + '/' + path, location.origin)
  if (options.delay) url.searchParams.set('delay', String(options.delay))
  if (options.fail) url.searchParams.set('fail', '1')
  const response = await fetch(url, {
    signal,
    ...(body === undefined
      ? {}
      : {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }),
  })
  const result = await response.json()
  if (!response.ok)
    throw new ApiError(response.status, result.code, result.message, result.productId)
  return result
}
export const read = (space: Space, signal?: AbortSignal, options?: Simulation) =>
  request<Data>(space, 'data', options, signal)
export const search = (
  q: string,
  signal: AbortSignal,
  space: Space = 'main',
  options?: Simulation,
) => request<string[]>(space, 'search?q=' + encodeURIComponent(q), options, signal)
export const send = (space: Space, command: Command, options?: Simulation) =>
  request<{ data: Data; version: number; replayed: boolean }>(
    space,
    'commands',
    options,
    undefined,
    command,
  )
export const resetLab = () => request<Data>('lab', 'reset', {}, undefined, null)
