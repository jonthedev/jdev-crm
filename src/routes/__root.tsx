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

/** One nav definition, two renderings: desktop sidebar, mobile top bar. */
interface NavItem {
  to: '/' | '/clients' | '/engagements' | '/invoices' | '/costs' | '/vat'
  label: string
  /** '/' matches every path fuzzily — only Home anchors on an exact match. */
  exact?: true
}

const NAV: NavItem[] = [
  { to: '/', label: 'Home', exact: true },
  { to: '/clients', label: 'Clients' },
  { to: '/engagements', label: 'Hours' },
  { to: '/invoices', label: 'Invoices' },
  { to: '/costs', label: 'Costs' },
  { to: '/vat', label: 'VAT' },
]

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
        <div className="flex min-h-screen">
          <aside className="hidden w-56 shrink-0 flex-col gap-1 border-r border-border p-4 md:sticky md:top-0 md:flex md:h-screen md:overflow-y-auto">
            <Link
              to="/"
              activeOptions={{ exact: true }}
              className="px-3 pb-4 pt-1 text-base font-semibold"
              activeProps={{ className: 'text-primary' }}
            >
              JDev CRM
            </Link>
            {NAV.map((item) => (
              <Link
                key={item.to}
                to={item.to}
                activeOptions={item.exact ? { exact: true } : undefined}
                className="rounded-md px-3 py-2 text-sm text-muted-foreground hover:bg-muted hover:text-foreground"
                activeProps={{
                  className: 'bg-accent font-medium text-accent-foreground',
                }}
              >
                {item.label}
              </Link>
            ))}
          </aside>
          <div className="flex min-w-0 flex-1 flex-col">
            <header className="border-b border-border p-4 md:hidden">
              <nav className="flex flex-wrap items-center gap-4">
                <Link to="/" className="font-semibold">
                  JDev CRM
                </Link>
                {NAV.map((item) => (
                  <Link
                    key={item.to}
                    to={item.to}
                    className="text-muted-foreground hover:text-foreground"
                    activeProps={{
                      className: 'font-semibold text-foreground',
                    }}
                  >
                    {item.label}
                  </Link>
                ))}
              </nav>
            </header>
            {children}
          </div>
        </div>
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
