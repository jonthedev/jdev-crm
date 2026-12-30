import {
  HeadContent,
  Link,
  Scripts,
  createRootRouteWithContext,
} from '@tanstack/react-router'
import { TanStackRouterDevtoolsPanel } from '@tanstack/react-router-devtools'
import { TanStackDevtools } from '@tanstack/react-devtools'

import TanStackQueryDevtools from '../integrations/tanstack-query/devtools'

import appCss from '../styles.css?url'

import type { QueryClient } from '@tanstack/react-query'

interface MyRouterContext {
  queryClient: QueryClient
}

export const Route = createRootRouteWithContext<MyRouterContext>()({
  head: () => ({
    meta: [
      {
        charSet: 'utf-8',
      },
      {
        name: 'viewport',
        content: 'width=device-width, initial-scale=1',
      },
      {
        title: 'JDev CRM',
      },
    ],
    links: [
      {
        rel: 'icon',
        href: 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22/%3E',
      },
      {
        rel: 'stylesheet',
        href: appCss,
      },
    ],
  }),
  shellComponent: RootDocument,
})

function RootDocument({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body suppressHydrationWarning>
        <header className="border-b border-neutral-200">
          <nav className="mx-auto flex max-w-4xl items-center gap-6 p-4">
            <Link to="/" className="font-semibold">
              JDev CRM
            </Link>
            <Link
              to="/clients"
              className="text-neutral-700 hover:text-neutral-950"
              activeProps={{ className: 'font-semibold text-neutral-950' }}
            >
              Clients
            </Link>
            <Link
              to="/engagements"
              className="text-neutral-700 hover:text-neutral-950"
              activeProps={{ className: 'font-semibold text-neutral-950' }}
            >
              Hours
            </Link>
            <Link
              to="/invoices"
              className="text-neutral-700 hover:text-neutral-950"
              activeProps={{ className: 'font-semibold text-neutral-950' }}
            >
              Invoices
            </Link>
            <Link
              to="/costs"
              className="text-neutral-700 hover:text-neutral-950"
              activeProps={{ className: 'font-semibold text-neutral-950' }}
            >
              Costs
            </Link>
          </nav>
        </header>
        {children}
        <TanStackDevtools
          config={{
            position: 'bottom-right',
          }}
          plugins={[
            {
              name: 'Tanstack Router',
              render: <TanStackRouterDevtoolsPanel />,
            },
            TanStackQueryDevtools,
          ]}
        />
        <Scripts />
      </body>
    </html>
  )
}
