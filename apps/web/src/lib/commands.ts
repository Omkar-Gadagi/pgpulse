// Matching and ranking for the command palette (pure, so it's easy to test).

export interface Command {
  id: string
  label: string
  /** heading it's listed under */
  group: string
  /** extra words that should find it ("locks", "slow") */
  keywords?: string
}

/**
 * Commands whose label or keywords contain EVERY typed word, best first:
 * label starts with the text, then a word in the label does, then the rest.
 * Order within a rank stays as given. Empty text returns everything.
 */
export function filterCommands<T extends Command>(commands: T[], text: string): T[] {
  const query = text.trim().toLowerCase()
  if (!query) return commands
  const words = query.split(/\s+/)

  const rank = (c: T): number => {
    const label = c.label.toLowerCase()
    const haystack = `${label} ${c.keywords?.toLowerCase() ?? ''}`
    if (!words.every((w) => haystack.includes(w))) return -1
    if (label.startsWith(query)) return 0
    if (label.split(/[\s_.]+/).some((w) => w.startsWith(query))) return 1
    return 2
  }

  return commands
    .map((command, index) => ({ command, index, rank: rank(command) }))
    .filter((m) => m.rank >= 0)
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map((m) => m.command)
}
