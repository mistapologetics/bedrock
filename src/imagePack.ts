// Стиснення зображень у WebP — лише за згодою людини (за замовчуванням файли лишаються як є).
// Усе відбувається на пристрої: картинка малюється на canvas і зберігається як WebP якості 85,
// а надто великі зменшуються до 2560 пікселів по довшій стороні.
import { baseName, dirName } from './vault'

export type ImgPref = 'ask' | 'always' | 'never'
const PREF_KEY = 'bedrock.imgCompress'
export const getImgPref = (): ImgPref => {
  const v = localStorage.getItem(PREF_KEY)
  return v === 'always' || v === 'never' ? v : 'ask'
}
export const setImgPref = (v: ImgPref) => localStorage.setItem(PREF_KEY, v)

/** Що має сенс стискати: PNG і JPEG (GIF може бути анімованим, WebP уже стиснутий). */
export const COMPRESSIBLE = /\.(png|jpe?g)$/i
export const compressibleType = (type: string) => /^image\/(png|jpeg|bmp)$/.test(type)
const MAX_SIDE = 2560
const QUALITY = 0.85

let webpOk: boolean | undefined
/** Чи вміє браузер зберігати WebP (Safari, наприклад, не вміє — тоді нічого не пропонуємо). */
export function canWebp() {
  if (webpOk === undefined) {
    try {
      const c = document.createElement('canvas')
      c.width = c.height = 1
      webpOk = c.toDataURL('image/webp').startsWith('data:image/webp')
    } catch {
      webpOk = false
    }
  }
  return webpOk
}

const typeOf = (name: string) => (/\.png$/i.test(name) ? 'image/png' : /\.jpe?g$/i.test(name) ? 'image/jpeg' : '')

/** Стиснути в WebP. null — якщо не вийшло або виграш менший за 10 % (тоді файл краще не чіпати). */
export async function toWebp(blob: Blob, name = ''): Promise<Blob | null> {
  if (!canWebp()) return null
  try {
    const src = blob.type ? blob : new Blob([blob], { type: typeOf(name) })
    const bmp = await createImageBitmap(src)
    const k = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height))
    const c = document.createElement('canvas')
    c.width = Math.max(1, Math.round(bmp.width * k))
    c.height = Math.max(1, Math.round(bmp.height * k))
    c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height)
    bmp.close()
    const out = await new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/webp', QUALITY))
    c.width = c.height = 0 // звільнити пам'ять одразу (важливо, коли стискаємо сотню картинок поспіль)
    if (!out || out.type !== 'image/webp' || out.size > blob.size * 0.9) return null
    return out
  } catch {
    return null
  }
}

/** Формат, який браузер не покаже (HEIC з iPhone, TIFF…), — перетворити обов'язково: у WebP, а де WebP не вміють — у JPEG. */
export const needsConvert = (type: string) => type.startsWith('image/') && !/^image\/(png|jpeg|webp|gif|svg\+xml)$/.test(type)
export async function convertForWeb(blob: Blob): Promise<{ blob: Blob; ext: string } | null> {
  try {
    const bmp = await createImageBitmap(blob)
    const c = document.createElement('canvas')
    c.width = bmp.width
    c.height = bmp.height
    c.getContext('2d')!.drawImage(bmp, 0, 0)
    bmp.close()
    const type = canWebp() ? 'image/webp' : 'image/jpeg'
    const out = await new Promise<Blob | null>((ok) => c.toBlob(ok, type, 0.92))
    c.width = c.height = 0
    return out ? { blob: out, ext: out.type === 'image/webp' ? '.webp' : '.jpg' } : null
  } catch {
    return null
  }
}

export const mb = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} МБ` : `${Math.max(1, Math.round(bytes / 1024))} КБ`)

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const forms = (s: string) => [...new Set([s, s.replace(/ /g, '%20'), encodeURI(s)])]

/**
 * Виправити посилання на перейменовані картинки: ![[Назва.png]], ![[Папка/Назва.png]], ![](Папка/Назва%20.png),
 * ![](<Папка/Назва.png>), а в полотнах — "file": "Папка/Назва.png". Спершу повні шляхи, потім самі назви.
 */
export function relinkImages(text: string, moved: [from: string, to: string][]) {
  let out = text
  for (const [from, to] of moved) {
    const pairs: [string, string][] = []
    forms(from).forEach((f, i) => pairs.push([f, forms(to)[i] ?? to]))
    if (dirName(from)) forms(baseName(from)).forEach((f, i) => pairs.push([f, forms(baseName(to))[i] ?? baseName(to)]))
    for (const [a, b] of pairs) {
      if (!out.includes(a)) continue
      out = out.replace(new RegExp(`(?<=\\[\\[|\\(|<|/|")${esc(a)}(?=[\\]|#)>"\\s])`, 'g'), b)
    }
  }
  return out
}

/** Нова назва поруч зі старою: «Папка/Назва.png» → «Папка/Назва.webp» (вільну назву підбирає той, хто викликає). */
export const webpStem = (path: string) => ({ dir: dirName(path), stem: baseName(path).replace(/\.[^.]+$/, '') })
