// Route table. Each page is lazy-loaded, so a page's code (e.g. the SQL
// formatter, Highcharts modules) isn't downloaded until someone opens it.
//
//   /login            public
//   everything else   behind <RequireAuth> (redirects to /login?next=…)
//
// A pathless child route with errorElement catches page crashes INSIDE the
// layout, so the sidebar and top bar stay usable.
import { createBrowserRouter } from 'react-router'
import { Activity } from 'lucide-react'
import { Layout } from './Layout'
import { RequireAuth } from './RequireAuth'
import { RouteError } from './RouteError'

const page = (load: () => Promise<{ default: React.ComponentType }>) => async () => ({
  Component: (await load()).default,
})

/** Shown while the first lazy page's code downloads (React Router's HydrateFallback). */
function RouteLoading() {
  return (
    <div className="grid min-h-svh place-items-center" role="status" aria-label="Loading">
      <Activity aria-hidden className="size-6 animate-pulse text-primary" />
    </div>
  )
}

export const router = createBrowserRouter([
  { path: '/login', lazy: page(() => import('@/pages/Login')), HydrateFallback: RouteLoading },
  {
    path: '/',
    HydrateFallback: RouteLoading,
    element: (
      <RequireAuth>
        <Layout />
      </RequireAuth>
    ),
    children: [
      {
        errorElement: <RouteError />,
        children: [
          { index: true, lazy: page(() => import('@/pages/Dashboard')) },
          { path: 'queries', lazy: page(() => import('@/pages/Queries')) },
          { path: 'activity', lazy: page(() => import('@/pages/Activity')) },
          { path: 'tables', lazy: page(() => import('@/pages/Tables')) },
          { path: 'alerts', lazy: page(() => import('@/pages/Alerts')) },
          { path: 'settings', lazy: page(() => import('@/pages/Settings')) },
          { path: '*', lazy: page(() => import('@/pages/NotFound')) },
        ],
      },
    ],
  },
])
