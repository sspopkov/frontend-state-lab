import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { App } from './app/App'
import './presentation/styles/main.css'

const root = createRoot(document.getElementById('root')!)
async function start() {
  const { startMockApi } = await import('./infrastructure/mock/browser')
  await startMockApi()
  const client = new QueryClient()
  root.render(
    <StrictMode>
      <QueryClientProvider client={client}>
        <BrowserRouter>
          <App />
        </BrowserRouter>
      </QueryClientProvider>
    </StrictMode>,
  )
}
root.render(<p role="status">Запускаем локальный API…</p>)
start().catch((error) =>
  root.render(
    <p role="alert">
      Ошибка запуска MSW. Откройте приложение через localhost или HTTPS. {String(error)}
    </p>,
  ),
)
