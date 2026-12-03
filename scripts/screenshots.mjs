// Regenerates the README screenshots in docs/screenshots/ from a running stack.
//
//   docker compose up -d        (wait a few minutes so charts and alerts have data)
//   npm run screenshots
//
// How: logs in through the API, starts a headless Chrome/Edge with the
// DevTools protocol, sets the session cookie, opens each page and saves a PNG.
// Needs Node 22+ (global WebSocket) and Chrome or Edge installed
// (or BROWSER=/path/to/chrome).
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import dotenv from 'dotenv'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
dotenv.config({ path: path.join(root, '.env'), quiet: true })

const WEB = process.env.SCREENSHOT_WEB_URL || `http://localhost:${process.env.WEB_PORT || 5173}`
const API = process.env.SCREENSHOT_API_URL || `http://localhost:${process.env.SERVER_PORT || 4000}`
const OUT = path.join(root, 'docs', 'screenshots')
const WIDTH = 1600
const HEIGHT = 1000
const PORT = 9333

const BROWSERS = [
  process.env.BROWSER,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].filter(Boolean)

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const log = (...args) => console.log('[screenshots]', ...args)

async function api(pathname, cookie) {
  const res = await fetch(`${API}${pathname}`, { headers: { cookie } })
  if (!res.ok) throw new Error(`${pathname} → ${res.status}`)
  return res.json()
}

/** Poll `check` until it returns a truthy value or the time runs out. */
async function waitFor(label, check, timeoutMs) {
  const end = Date.now() + timeoutMs
  while (Date.now() < end) {
    const value = await check().catch(() => null)
    if (value) return value
    await sleep(2000)
  }
  log(`gave up waiting for ${label}; taking the shot anyway`)
  return null
}

// ── Login ──
const login = await fetch(`${API}/api/auth/login`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD }),
})
if (!login.ok) throw new Error(`login failed (${login.status}); check ADMIN_EMAIL / ADMIN_PASSWORD in .env`)
const cookie = login.headers.get('set-cookie').split(';')[0]
const [cookieName, cookieValue] = cookie.split('=')

// ── Browser + DevTools protocol ──
const browserPath = BROWSERS.find((p) => existsSync(p))
if (!browserPath) throw new Error('No Chrome/Edge found; set BROWSER=/path/to/chrome')
const profile = mkdtempSync(path.join(tmpdir(), 'pgpulse-shots-'))
const browser = spawn(
  browserPath,
  ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, `--window-size=${WIDTH},${HEIGHT}`, 'about:blank'],
  { stdio: 'ignore' },
)

const targets = await waitFor('browser', async () => {
  const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
  return list.find((t) => t.type === 'page') ?? null
}, 20_000)
const ws = new WebSocket(targets.webSocketDebuggerUrl)
await new Promise((resolve, reject) => {
  ws.onopen = resolve
  ws.onerror = reject
})

let nextId = 0
const pending = new Map()
ws.onmessage = (msg) => {
  const data = JSON.parse(msg.data)
  if (data.id && pending.has(data.id)) {
    pending.get(data.id)(data)
    pending.delete(data.id)
  }
}
function send(method, params = {}) {
  const id = ++nextId
  ws.send(JSON.stringify({ id, method, params }))
  return new Promise((resolve, reject) =>
    pending.set(id, (data) => (data.error ? reject(new Error(`${method}: ${data.error.message}`)) : resolve(data.result))),
  )
}

await send('Network.enable')
await send('Network.setCookie', { name: cookieName, value: cookieValue, domain: 'localhost', path: '/', httpOnly: true })
await send('Emulation.setDeviceMetricsOverride', { width: WIDTH, height: HEIGHT, deviceScaleFactor: 1, mobile: false })

async function shoot(name, pathname, settleMs = 6000) {
  await send('Page.navigate', { url: `${WEB}${pathname}` })
  await sleep(settleMs)
  const { data } = await send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(path.join(OUT, `${name}.png`), Buffer.from(data, 'base64'))
  log(`saved ${name}.png`)
}

try {
  // Alerts first: give the engine time to fire and resolve a few alerts
  await waitFor('alert history', async () => (await api('/api/alerts/events?limit=10', cookie)).events.length >= 3, 180_000)

  await shoot('dashboard', '/')
  await shoot('queries', '/queries')
  const groupBy = (await api('/api/queries?search=GROUP%20BY&limit=1', cookie)).queries[0]
  if (groupBy) await shoot('query-drawer', `/queries?queryId=${encodeURIComponent(groupBy.queryId)}`)
  await shoot('tables', '/tables')

  // Activity: wait for the load generator's staged lock conflict. It can end
  // while the page loads, so retake the shot until the tree is really in it.
  for (let attempt = 0; attempt < 8; attempt += 1) {
    await waitFor('a blocking chain', async () => (await api('/api/activity', cookie)).summary.blocked >= 2, 90_000)
    await shoot('activity', '/activity', 3500)
    const { result } = await send('Runtime.evaluate', { expression: "document.body.innerText.includes('No blocking right now')" })
    if (!result.value) break
  }

  // Alerts: ideally with something firing
  await waitFor('a firing alert', async () => (await api('/api/alerts/events?status=firing', cookie)).events.length > 0, 90_000)
  await shoot('alerts', '/alerts', 3500)
} finally {
  ws.close()
  browser.kill()
  await sleep(500)
  rmSync(profile, { recursive: true, force: true })
  await fetch(`${API}/api/auth/logout`, { method: 'POST', headers: { cookie } }).catch(() => {})
}
