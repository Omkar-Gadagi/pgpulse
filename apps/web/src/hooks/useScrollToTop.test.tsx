import { expect, test, vi } from 'vitest'
import { act, render } from '@testing-library/react'
import { createMemoryRouter, Outlet } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { useScrollToTop } from './useScrollToTop'

function Shell() {
  useScrollToTop()
  return <Outlet />
}

test('a new page starts at the top; drawers, filters and Back keep the position', async () => {
  const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  const router = createMemoryRouter([{ path: '/', element: <Shell />, children: [{ path: '*', element: null }] }], {
    initialEntries: ['/tables'],
  })
  render(<RouterProvider router={router} />)
  expect(scrollTo).not.toHaveBeenCalled()

  await act(() => router.navigate('/tables?table=1', { replace: true }))
  expect(scrollTo).not.toHaveBeenCalled()

  await act(() => router.navigate('/queries'))
  expect(scrollTo).toHaveBeenCalledExactlyOnceWith(0, 0)

  await act(() => router.navigate(-1))
  expect(scrollTo).toHaveBeenCalledTimes(1)
})
