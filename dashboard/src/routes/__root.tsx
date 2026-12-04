import '@mantine/core/styles.css'
import '@mantine/notifications/styles.css'
import '../styles.css'
import { AppShell, ColorSchemeScript, Container, MantineProvider, createTheme, mantineHtmlProps } from '@mantine/core'
import { ModalsProvider } from '@mantine/modals'
import { Notifications } from '@mantine/notifications'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { HeadContent, Outlet, Scripts, createRootRoute } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { useEvents } from '../api'
import { AppHeader } from '../components/AppHeader'

const theme = createTheme({
  primaryColor: 'blue',
  defaultRadius: 'sm',
  fontFamily: 'system-ui, -apple-system, Segoe UI, sans-serif',
  fontFamilyMonospace: 'ui-monospace, Cascadia Mono, Consolas, monospace',
})
// Keep showing the last state while the daemon restarts: polling retries on its own.
const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 1000 } } })

export const Route = createRootRoute({
  head: () => ({
    meta: [{ charSet: 'utf-8' }, { name: 'viewport', content: 'width=device-width, initial-scale=1' }, { title: 'porlocal' }],
    links: [{ rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' }],
  }),
  shellComponent: RootDocument,
  component: Layout,
})

// One event stream for every page: the header and the pages read the query cache it feeds.
function Layout() {
  const live = useEvents()
  return (
    <AppShell header={{ height: 48 }} padding="md">
      <AppShell.Header>
        <AppHeader live={live} />
      </AppShell.Header>
      <AppShell.Main>
        <Container size="md" px={0}>
          <Outlet />
        </Container>
      </AppShell.Main>
    </AppShell>
  )
}

function RootDocument({ children }: { children: ReactNode }) {
  return (
    <html lang="en" {...mantineHtmlProps}>
      <head>
        <ColorSchemeScript defaultColorScheme="auto" />
        <HeadContent />
      </head>
      <body>
        <MantineProvider theme={theme} defaultColorScheme="auto">
          <QueryClientProvider client={queryClient}>
            <ModalsProvider>
              <Notifications position="bottom-right" />
              {children}
            </ModalsProvider>
          </QueryClientProvider>
        </MantineProvider>
        <Scripts />
      </body>
    </html>
  )
}
