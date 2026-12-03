// Looping color gradients; one is picked at random each time a shape appears.

export type Palette = { name: string; stops: string[] }

export const PALETTES: Palette[] = [
  { name: 'rainbow', stops: ['#ff5555', '#ffaa33', '#ffee55', '#55ee55', '#5599ff', '#bb66ff'] },
  { name: 'sunset', stops: ['#ff5e62', '#ff9966', '#ffd56b'] },
  { name: 'ocean', stops: ['#00c6ff', '#0072ff', '#00e0c7'] },
  { name: 'aurora', stops: ['#00ffa3', '#03e1ff', '#dc1fff'] },
  { name: 'fire', stops: ['#ff2a00', '#ff8a00', '#ffd000'] },
  { name: 'neon', stops: ['#ff00cc', '#3333ff', '#00ffff'] },
  { name: 'forest', stops: ['#2ecc71', '#a8e063', '#1d976c'] },
  { name: 'candy', stops: ['#ff7eb3', '#ff758c', '#7afcff'] },
  { name: 'ice', stops: ['#e0f7ff', '#8fd3fe', '#4facfe'] },
  { name: 'lava', stops: ['#ff0844', '#ffb199', '#e0245e'] },
  { name: 'citrus', stops: ['#f9d423', '#ff4e50', '#a8ff78'] },
  { name: 'vaporwave', stops: ['#ff71ce', '#01cdfe', '#b967ff'] },
  { name: 'galaxy', stops: ['#7f00ff', '#e100ff', '#6a5cff'] },
  { name: 'gold', stops: ['#fceabb', '#f8b500', '#c79100'] },
  { name: 'mint', stops: ['#00b09b', '#96c93d', '#e0ffcc'] },
  { name: 'berry', stops: ['#8e2de2', '#ff0080', '#ff6a88'] },
  { name: 'peach', stops: ['#ffecd2', '#fcb69f', '#ff8177'] },
  { name: 'matrix', stops: ['#00ff41', '#1fbf3f', '#b3ff00'] },
  { name: 'sky', stops: ['#a1c4fd', '#c2e9fb', '#6a85b6'] },
  { name: 'ember', stops: ['#f12711', '#f5af19', '#c0392b'] },
]

export function randomPalette(): Palette {
  return PALETTES[Math.floor(Math.random() * PALETTES.length)] ?? PALETTES[0]!
}

const channels = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16))

/** The color at `pos` along the looping gradient (any number; 1 = once round), as #rrggbb. */
export function gradientColor(stops: string[], pos: number): string {
  const n = stops.length
  const x = (((pos % 1) + 1) % 1) * n
  const i = Math.floor(x) % n
  const t = x - Math.floor(x)
  const from = channels(stops[i] ?? '#ffffff')
  const to = channels(stops[(i + 1) % n] ?? '#ffffff')
  return `#${from.map((c, k) => Math.round(c + ((to[k] ?? c) - c) * t).toString(16).padStart(2, '0')).join('')}`
}
