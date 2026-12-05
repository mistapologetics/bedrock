// «Пласти»: кожна папка верхнього рівня має свій мінеральний колір.
export const MINERALS = [
  { id: 'ochre', name: 'Охра' },
  { id: 'malachite', name: 'Малахіт' },
  { id: 'lapis', name: 'Лазурит' },
  { id: 'garnet', name: 'Гранат' },
  { id: 'amethyst', name: 'Аметист' },
  { id: 'amber', name: 'Бурштин' },
  { id: 'turquoise', name: 'Бірюза' },
  { id: 'jade', name: 'Нефрит' },
] as const

export type Mineral = (typeof MINERALS)[number]['id'] | 'granite'

// Вибрані вручну кольори пластів живуть у налаштуваннях сейфу (.bedrock/settings.json) — однакові на всіх пристроях.
// Раніше вони зберігались лише в цьому браузері (bedrock.strata) — їх переносимо в налаштування.
const KEY = 'bedrock.strata'
export const legacyColors = (): Record<string, Mineral> => JSON.parse(localStorage.getItem(KEY) ?? '{}')
export const forgetLegacyColors = () => localStorage.removeItem(KEY)
let colors: Record<string, Mineral> = {}
export const setColors = (c: Record<string, Mineral>) => void (colors = c)

export const layerOf = (path: string) => path.split('/')[0]

export function mineralOf(path: string): Mineral {
  const layer = layerOf(path)
  if (!path.includes('/') && /\.(md|excalidraw)$/i.test(path)) return 'granite'
  const o = colors[layer]
  if (o) return o
  let h = 0
  for (const ch of layer) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return MINERALS[h % MINERALS.length].id
}

// Стиль для елемента: CSS-змінна --m бере колір мінералу з теми.
export const mineralStyle = (m: Mineral) => ({ '--m': `var(--min-${m})` }) as React.CSSProperties

// Псевдовипадкові числа з назви — щоб розріз пластів у кожної нотатки був свій і не змінювався.
export function seeded(text: string) {
  let h = 2166136261
  for (const ch of text) h = Math.imul(h ^ ch.charCodeAt(0), 16777619)
  return () => ((h = Math.imul(h ^ (h >>> 15), 2246822507) ^ Math.imul(h ^ (h >>> 13), 3266489909)), ((h ^= h >>> 16) >>> 0) / 4294967296)
}
