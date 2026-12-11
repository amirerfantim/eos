import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient } from '@tanstack/react-query'
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client'
import './index.css'
import App from './App.tsx'
import { CACHE_BUSTER, persister, registerOfflineMutations, syncOnlineState } from './lib/offline'
import { ThemeProvider } from './lib/theme'

const WEEK = 7 * 24 * 60 * 60 * 1000

const queryClient = new QueryClient({
  defaultOptions: {
    // Cached data must outlive the persisted copy (see lib/offline).
    queries: { staleTime: 30_000, refetchOnWindowFocus: false, gcTime: WEEK },
    // Writes fail fast when offline (online-only actions are also refused
    // up front); the offline-capable ones opt into pausing (lib/offline).
    mutations: { networkMode: 'always' },
  },
})
registerOfflineMutations(queryClient)
syncOnlineState()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <PersistQueryClientProvider
      client={queryClient}
      persistOptions={{ persister, maxAge: WEEK, buster: CACHE_BUSTER }}
      // Writes made offline (even before a reload) go out once we're back.
      onSuccess={() => queryClient.resumePausedMutations()}
    >
      <ThemeProvider>
        <App />
      </ThemeProvider>
    </PersistQueryClientProvider>
  </StrictMode>,
)
