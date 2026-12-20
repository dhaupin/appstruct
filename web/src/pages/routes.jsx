/**
 * routes.jsx - the site's extra client routes, one { path, element } per page.
 *
 * The shell AppLayout renders the built-in routes (home, terms, privacy,
 * not-found) and then these. Keep the paths in sync with site.config.js (the
 * sitemap/SSR list) and pages/seo.js (the extra prerender routes).
 *
 * Site-owned: `update` never overwrites this file.
 */
import Home from './Home.jsx'
import Terms from './Terms.jsx'
import Privacy from './Privacy.jsx'
import Kit from './Kit.jsx'
import Why from './Why.jsx'
import What from './What.jsx'
import How from './How.jsx'

export const routes = [
  { path: '/', element: <Home /> },
  { path: '/terms', element: <Terms /> },
  { path: '/privacy', element: <Privacy /> },
  { path: '/kit', element: <Kit /> },
  { path: '/why', element: <Why /> },
  { path: '/what', element: <What /> },
  { path: '/how', element: <How /> },
]
