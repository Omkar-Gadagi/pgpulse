// Command palette: Ctrl+K (⌘K on a Mac) or the button in the top bar.
// Jump to a page, open a table, search the query list, sign out.
//
// Accessibility: the WAI-ARIA combobox pattern. Focus stays in the text box;
// ↑/↓ move aria-activedescendant through the list, Enter runs, Esc closes.
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { CornerDownLeft, LogOut, Search, Table2, TextSearch, type LucideIcon } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { NAV_ITEMS } from '@/components/layout/nav'
import { useAuth } from '@/hooks/useAuth'
import { api } from '@/lib/api'
import { filterCommands, type Command } from '@/lib/commands'
import { formatBytes } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { TableStats } from '@/lib/types'

interface PaletteCommand extends Command {
  icon: LucideIcon
  detail?: string
  run: () => void
}

const PAGE_KEYWORDS: Record<string, string> = {
  '/': 'home overview live charts connections tps cache',
  '/queries': 'slow sql statements',
  '/activity': 'sessions blocking lock pid',
  '/tables': 'indexes vacuum size disk unused',
  '/alerts': 'rules firing history',
  '/settings': 'password users account',
}

const isMac = /Mac|iPhone|iPad/.test(navigator.platform)

export function CommandPalette() {
  const [open, setOpen] = useState(false)

  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'k') {
        event.preventDefault() // browsers use Ctrl+K for the address bar
        if (event.repeat) return
        // Don't stack on top of another open dialog or drawer
        const other = document.querySelector('[role="dialog"], [role="alertdialog"]')
        setOpen((isOpen) => (isOpen ? false : other === null))
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Open command palette"
        aria-keyshortcuts={isMac ? 'Meta+K' : 'Control+K'}
        className="flex h-8 items-center gap-2 rounded-lg text-sm text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring max-md:size-8 max-md:justify-center md:border md:border-border md:bg-muted/60 md:pr-1.5 md:pl-2.5"
      >
        <Search aria-hidden className="size-4" />
        <span className="hidden md:inline">Jump to…</span>
        <kbd className="hidden rounded-md border border-border px-1.5 py-0.5 text-[10px] md:inline">
          {isMac ? '⌘K' : 'Ctrl K'}
        </kbd>
      </button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          showCloseButton={false}
          className="top-[12vh] translate-y-0 gap-0 overflow-hidden p-0 sm:max-w-xl"
        >
          <DialogTitle className="sr-only">Command palette</DialogTitle>
          <DialogDescription className="sr-only">Type to find a page, table or query</DialogDescription>
          {/* Mounted only while open, so every opening starts clean */}
          <PaletteBody close={() => setOpen(false)} />
        </DialogContent>
      </Dialog>
    </>
  )
}

function PaletteBody({ close }: { close: () => void }) {
  const navigate = useNavigate()
  const location = useLocation()
  const { logout } = useAuth()
  const listId = useId()

  const [text, setText] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const [tables, setTables] = useState<TableStats[]>([])
  const activeRef = useRef<HTMLDivElement>(null)

  // Table names make the palette useful; without them (database down) pages still work
  useEffect(() => {
    const controller = new AbortController()
    api.tables(controller.signal).then(
      (report) => setTables(report.tables),
      () => {},
    )
    return () => controller.abort()
  }, [])

  const results = useMemo(() => {
    const go = (to: string) => () => navigate(to)
    const pages: PaletteCommand[] = NAV_ITEMS.map((item) => ({
      id: `page:${item.to}`,
      group: 'Pages',
      label: item.label,
      keywords: PAGE_KEYWORDS[item.to],
      icon: item.icon,
      detail: item.to === location.pathname ? 'You are here' : undefined,
      run: go(item.to),
    }))
    const tableCommands: PaletteCommand[] = tables.map((t) => ({
      id: `table:${t.relid}`,
      group: 'Tables',
      label: t.schema === 'public' ? t.name : `${t.schema}.${t.name}`,
      keywords: 'table',
      icon: Table2,
      detail: formatBytes(t.totalBytes),
      run: go(`/tables?table=${encodeURIComponent(t.relid)}`),
    }))
    const account: PaletteCommand[] = [
      {
        id: 'logout',
        group: 'Account',
        label: 'Sign out',
        keywords: 'logout log off',
        icon: LogOut,
        run: () => void logout().then(() => navigate('/login', { replace: true })),
      },
    ]

    const query = text.trim()
    const found = [
      ...filterCommands(pages, query),
      ...filterCommands(tableCommands, query).slice(0, 8),
      ...filterCommands(account, query),
    ]
    if (query) {
      found.push({
        id: 'search-queries',
        group: 'Search',
        label: `Find queries containing “${query}”`,
        icon: TextSearch,
        run: go(`/queries?q=${encodeURIComponent(query)}`),
      })
    }
    return found
  }, [text, tables, location.pathname, navigate, logout])

  // The list can shrink under the selection while typing
  const active = Math.min(activeIndex, results.length - 1)
  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: 'nearest' })
  }, [active, text])

  const run = (command: PaletteCommand | undefined) => {
    if (!command) return
    close()
    command.run()
  }

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return // choosing a character in an IME
    const last = results.length - 1
    if (event.key === 'ArrowDown') setActiveIndex(active >= last ? 0 : active + 1)
    else if (event.key === 'ArrowUp') setActiveIndex(active <= 0 ? last : active - 1)
    else if (event.key === 'Enter') run(results[active])
    else return
    event.preventDefault()
  }

  return (
    <>
      <div className="flex items-center gap-3 border-b border-border px-4">
        <Search aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        <input
          autoFocus
          role="combobox"
          aria-expanded
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={results[active] ? `${listId}-${active}` : undefined}
          aria-label="Find a page, table or query"
          placeholder="Find a page, table or query…"
          autoComplete="off"
          spellCheck={false}
          value={text}
          onChange={(e) => {
            setText(e.target.value)
            setActiveIndex(0)
          }}
          onKeyDown={onKeyDown}
          className="h-13 w-full bg-transparent text-base outline-none placeholder:text-muted-foreground"
        />
      </div>

      <ul id={listId} role="listbox" aria-label="Results" className="max-h-[min(24rem,60vh)] overflow-y-auto p-2">
        {results.map((command, i) => {
          const Icon = command.icon
          const newGroup = i === 0 || results[i - 1].group !== command.group
          return (
            <li key={command.id} role="presentation">
              {newGroup && (
                <p aria-hidden className="px-3 pt-2 pb-1 text-xs text-muted-foreground">
                  {command.group}
                </p>
              )}
              <div
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === active}
                ref={i === active ? activeRef : undefined}
                onClick={() => run(command)}
                onMouseMove={() => setActiveIndex(i)}
                className={cn(
                  'flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2 text-sm',
                  i === active && 'bg-accent text-accent-foreground',
                )}
              >
                <Icon aria-hidden className={cn('size-4 shrink-0', i === active ? 'text-primary' : 'text-muted-foreground')} />
                <span className={cn('truncate', command.group === 'Tables' && 'font-mono text-xs')}>{command.label}</span>
                <span className="ml-auto flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
                  {command.detail}
                  {i === active && <CornerDownLeft aria-hidden className="size-3.5" />}
                </span>
              </div>
            </li>
          )
        })}
      </ul>
    </>
  )
}
