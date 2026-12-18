import { setupWorker } from 'msw/browser'
import { handlers } from './handlers'
import { browserStorage } from './storage'

export async function startMockApi() {
  const worker = setupWorker(...handlers(browserStorage()))
  await worker.start({ onUnhandledFrame: 'bypass', quiet: true })
}
