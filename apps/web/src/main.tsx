import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { RouterProvider } from 'react-router/dom'
import { AuthProvider } from '@/app/AuthProvider'
import { router } from '@/app/router'
import './index.css'

// After a deploy, a tab that was open before asks for page chunks that no longer
// exist. Reload once to pick up the new version (the timestamp stops a loop if
// the file is missing for another reason; then the error page shows).
window.addEventListener('vite:preloadError', (event) => {
  const last = Number(sessionStorage.getItem('pgpulse:chunk-reload') ?? 0)
  if (Date.now() - last < 10_000) return
  sessionStorage.setItem('pgpulse:chunk-reload', String(Date.now()))
  event.preventDefault()
  window.location.reload()
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AuthProvider>
      <RouterProvider router={router} />
    </AuthProvider>
  </StrictMode>,
)
