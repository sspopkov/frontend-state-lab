import type { Data, Table } from '../../domain/model'
import { seed } from './seed'
export type Space = 'main' | 'lab'
export type Database = { data: Data; receipts: Table<{ signature: string; version: number }> }
export type Update = (current: Database) => Database
export type StorageAdapter = (space: Space, update?: Update) => Promise<Database>
export function fresh(space: Space): Database {
  return { data: seed(space === 'lab'), receipts: {} }
}
export function memoryStorage(): StorageAdapter {
  const cache = new Map<Space, Database>()
  return async (space, update) => {
    const current = cache.get(space) ?? fresh(space)
    const next = update ? update(current) : current
    cache.set(space, next)
    return next
  }
}
export function browserStorage(): StorageAdapter {
  const db = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('frontend-state-lab', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('spaces')
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  return async (space, update) => {
    const connection = await db
    // The initial read can also initialize the space. Keep the entire command in one transaction.
    return new Promise<Database>((resolve, reject) => {
      const tx = connection.transaction('spaces', 'readwrite')
      const store = tx.objectStore('spaces')
      const read = store.get(space)
      let result: Database
      read.onsuccess = () => {
        try {
          const current: Database = read.result ?? fresh(space)
          result = update ? update(current) : current
          if (!read.result || result !== current) store.put(result, space)
        } catch (error) {
          reject(error)
          tx.abort()
        }
      }
      tx.oncomplete = () => resolve(result)
      tx.onabort = () => reject(tx.error)
    })
  }
}
