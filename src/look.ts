// Вигляд: шрифт і розмір нотаток (для всіх) та кольорова тема (модуль «Теми»). Зберігається на цьому пристрої.
import { setSnow } from './snow'

const FONT_KEY = 'bedrock.font'
const SIZE_KEY = 'bedrock.fsize'
const SKIN_KEY = 'bedrock.skin'
const WINTER_KEY = 'bedrock.winter' // вибір на поточну зиму: «on:2026» або «off:2026»

export const FONTS = [
  { id: 'literata', name: 'Літерата', note: 'із засічками, як у книжці (за замовчуванням)', stack: "'Literata Variable', Georgia, 'Times New Roman', serif" },
  { id: 'inter', name: 'Inter', note: 'чіткий, без засічок — наче Arial, але сучасніший', stack: "'Inter Variable', 'Segoe UI', system-ui, sans-serif" },
  { id: 'ptsans', name: 'PT Sans', note: 'створений для кирилиці, дуже читабельний', stack: "'PT Sans', 'Segoe UI', system-ui, sans-serif" },
  { id: 'arial', name: 'Arial', note: 'звичний, є на кожному пристрої', stack: "Arial, 'Helvetica Neue', Helvetica, 'Liberation Sans', sans-serif" },
  { id: 'verdana', name: 'Verdana', note: 'широкий, добре читається дрібним', stack: "Verdana, Geneva, 'DejaVu Sans', sans-serif" },
  { id: 'georgia', name: 'Georgia', note: 'класичний із засічками', stack: "Georgia, 'Times New Roman', serif" },
] as const
export type FontId = (typeof FONTS)[number]['id']

export const SIZES = [
  { id: 's', name: 'Дрібний', px: 15 },
  { id: 'm', name: 'Звичайний', px: 17 },
  { id: 'l', name: 'Більший', px: 19 },
  { id: 'xl', name: 'Великий', px: 21 },
] as const
export type SizeId = (typeof SIZES)[number]['id']

export const SKINS = [
  { id: '', name: 'Бедрок', note: 'шари породи й обкатана галька', c: ['#f5f2ec', '#bd722a', '#0e1012'] },
  { id: 'papyrus', name: 'Папірус', note: 'волокна сувою й печатка', c: ['#f1e6cc', '#9a6b1f', '#1a1510'] },
  { id: 'ocean', name: 'Океан', note: 'хвилі й бульбашки', c: ['#eaf1f7', '#1f6fb2', '#0b1420'] },
  { id: 'forest', name: 'Ліс', note: 'ялинки й листя, вночі світлячки', c: ['#eaf1e8', '#2d7a4d', '#0d1510'] },
  { id: 'lavender', name: 'Лаванда', note: 'лавандове поле, вночі місяць', c: ['#f0ecf7', '#6d47c4', '#130f1c'] },
  { id: 'sakura', name: 'Сакура', note: 'пелюстки й ніжний рожевий', c: ['#fbeff2', '#d96a8f', '#1d1217'] },
  { id: 'graphite', name: 'Графіт', note: 'креслярський папір', c: ['#ececec', '#444444', '#0f0f0f'] },
  { id: 'contrast', name: 'Контраст', note: 'без візерунків, товсті рамки — для поганого зору', c: ['#ffffff', '#0b57d0', '#000000'] },
  { id: 'winter', name: 'Зима', note: 'замети й тихий снігопад, лише взимку', c: ['#e6eef6', '#2f6690', '#0b1320'] },
] as const
export type SkinId = (typeof SKINS)[number]['id']

const get = (k: string) => localStorage.getItem(k) ?? ''
export const getFont = (): FontId => (FONTS.find((f) => f.id === get(FONT_KEY))?.id ?? 'literata') as FontId
export const getSize = (): SizeId => (SIZES.find((f) => f.id === get(SIZE_KEY))?.id ?? 'm') as SizeId
export const getSkin = (): SkinId => (SKINS.find((f) => f.id === get(SKIN_KEY))?.id ?? '') as SkinId

/** Рік зими, що триває (грудень–лютий, за початком), або null поза зимою. */
export function winterSeason(d = new Date()): number | null {
  const m = d.getMonth()
  return m === 11 ? d.getFullYear() : m < 2 ? d.getFullYear() - 1 : null
}

/** Яка тема зараз на екрані: взимку — зимова, якщо її не вимкнули; навесні повертається власний вибір. */
export function activeSkin(): SkinId {
  const own = getSkin()
  const season = winterSeason()
  if (season === null) return own === 'winter' ? '' : own
  const choice = get(WINTER_KEY)
  if (choice === `off:${season}`) return own
  // «Контраст» обирають, щоб краще бачити, — без згоди його не підміняємо
  return choice === `on:${season}` || own !== 'contrast' ? 'winter' : own
}

/** Теми для вибору: зимова є лише взимку. */
export const visibleSkins = () => SKINS.filter((k) => k.id !== 'winter' || winterSeason() !== null)

export function setWinter(on: boolean) {
  const season = winterSeason()
  if (season === null) return
  localStorage.setItem(WINTER_KEY, `${on ? 'on' : 'off'}:${season}`)
  applyLook()
}

/** Застосувати збережене до сторінки. */
export function applyLook() {
  const el = document.documentElement
  const f = FONTS.find((x) => x.id === getFont())!
  // --read — шрифт нотаток і заголовків; інтерфейс (Manrope) лишається
  if (f.id === 'literata') el.style.removeProperty('--read')
  else el.style.setProperty('--read', f.stack)
  const s = SIZES.find((x) => x.id === getSize())!
  if (s.id === 'm') el.style.removeProperty('--note-size')
  else el.style.setProperty('--note-size', s.px + 'px')
  const k = activeSkin()
  if (k) el.dataset.skin = k
  else delete el.dataset.skin
  setSnow(k === 'winter')
}
export function setFont(id: FontId) {
  localStorage.setItem(FONT_KEY, id)
  applyLook()
}
export function setSize(id: SizeId) {
  localStorage.setItem(SIZE_KEY, id)
  applyLook()
}
export function setSkin(id: SkinId) {
  if (id === 'winter') return setWinter(true)
  resetSkin()
  if (id) localStorage.setItem(SKIN_KEY, id)
  // обрали іншу тему взимку — зимова до наступної зими не повертається
  setWinter(false)
  applyLook()
}
/** Забути обрану тему (модуль «Теми» вимкнули); зимової це не стосується. */
export function resetSkin() {
  localStorage.removeItem(SKIN_KEY)
  applyLook()
}
