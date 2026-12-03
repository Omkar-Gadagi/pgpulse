// Start a newly opened page at the top; the browser keeps the old scroll offset
// when only the page content is swapped.
// Only the PATH counts: opening a drawer or changing a filter (?pid=, ?sort=)
// must not move the page. Back/Forward (POP) is left to the browser's own restore.
import { useLayoutEffect } from 'react'
import { useLocation, useNavigationType } from 'react-router'

export function useScrollToTop(): void {
  const { pathname } = useLocation()
  const type = useNavigationType()
  useLayoutEffect(() => {
    if (type !== 'POP') window.scrollTo(0, 0)
    // type alone changing (REPLACE for a filter) is not a new page
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname])
}
