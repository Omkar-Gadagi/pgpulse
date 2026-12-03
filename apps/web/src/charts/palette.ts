// Hex versions of the theme colours in index.css, for Highcharts.
// Highcharts computes hover shades and gradients itself and only understands
// hex/rgb, so it can't use the oklch CSS variables directly.
// Keep these in sync with the .dark block in src/index.css.
export const palette = {
  accent: '#58bdf5', // --primary  oklch(0.76 0.13 235)
  success: '#4fdda0', // --success  oklch(0.80 0.15 160)
  warning: '#f7c65c', // --warning  oklch(0.84 0.14 82)
  critical: '#fb8484', // --critical oklch(0.74 0.16 20)
  violet: '#b29df5', // --chart-4  oklch(0.74 0.13 295)

  text: '#f2f5fa', // --foreground
  textMuted: '#abb5c6', // --muted-foreground
  card: '#131a2b', // what --card looks like over the background (gaps between slices)
  popover: 'rgba(24,32,52,0.94)', // --popover
  border: 'rgba(255,255,255,0.09)', // --border
  grid: 'rgba(255,255,255,0.055)',
} as const

/** Series colour order: accent first, then hues that stay distinct on dark. */
export const seriesColors = [
  palette.accent,
  palette.success,
  palette.warning,
  palette.violet,
  palette.critical,
  '#5fd4d4',
  '#f29ccb',
  '#c7d36b',
  '#8fa2ff',
  '#f5a25d',
]
