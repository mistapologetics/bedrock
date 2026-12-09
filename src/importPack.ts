// Стиснення картинок під час імпорту: оцінка «скільки вийде» на кількох зразках і виправлення посилань
// у щойно записаних нотатках (картинка «схема.png» стала «схема.webp»).
import { toWebp } from './imagePack'
import { baseName, join } from './vault'

/** Що ми знайшли в архіві — для запитання «Стиснути картинки?». */
export type ScanInfo = {
  /** усього файлів, які будуть імпортовані, і скільки вони важать */
  files: number
  bytes: number
  /** з них PNG/JPEG — їх можна стиснути */
  images: number
  imageBytes: number
  /** орієнтовно: скільки вони важитимуть у WebP і скільки це займе секунд */
  packedBytes: number
  seconds: number
  /** вільне місце в сховищі браузера (лише для сейфу «у браузері»), інакше null */
  free: number | null
  /** чи може цей браузер стискати у WebP */
  canPack: boolean
}

/** Стиснути кілька картинок із різних місць списку й порахувати, у скільки разів вони зменшаться. */
export async function sampleRatio(blobs: (() => Promise<{ blob: Blob; name: string }>)[]): Promise<{ ratio: number; msPerImage: number }> {
  let before = 0
  let after = 0
  let ms = 0
  let n = 0
  for (const get of blobs) {
    try {
      const { blob, name } = await get()
      const t = performance.now()
      const out = await toWebp(blob, name)
      ms += performance.now() - t
      before += blob.size
      after += out ? out.size : blob.size // що не стискається, лишається як є
      n++
    } catch {
      /* зразок не вийшов — беремо наступний */
    }
  }
  return { ratio: before ? Math.min(1, after / before) : 1, msPerImage: n ? ms / n : 300 }
}

// ---------- Посилання на стиснуті картинки ----------

const clean = (s: string) => s.replace(/[\\:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^\.+/, '').slice(0, 120) || 'Без назви'
const decode = (s: string) => {
  try {
    return decodeURI(s)
  } catch {
    return s
  }
}
/** «a/./b/../c» → «a/c» */
const norm = (p: string) => {
  const out: string[] = []
  for (const part of p.split('/')) {
    if (!part || part === '.') continue
    if (part === '..') out.pop()
    else out.push(part)
  }
  return out.join('/')
}

/**
 * Виправляє в тексті нотатки посилання на картинки, що змінили назву: ![](фото.png), ![](<мої фото/а.png>), ![[а.png]],
 * "file": "а.png" (полотно). `renamed` — «куди записали оригінал → куди записали стиснуту копію» (шляхи в сейфі).
 */
export function makeRelinker(folder: string, renamed: Map<string, string>) {
  const full = new Map<string, string>()
  const byBase = new Map<string, string | null>()
  for (const [from, to] of renamed) {
    full.set(from.toLowerCase(), baseName(to))
    const b = baseName(from).toLowerCase()
    byBase.set(b, byBase.has(b) ? null : baseName(to)) // однакова назва в різних папках — за самою назвою не вгадати
  }
  return (text: string, noteDir: string) => {
    const swap = (ref: string) => {
      const plain = decode(ref)
      const parts = plain.split('/')
      const base = parts.pop() ?? ''
      const want = (p: string) => full.get(norm(p).toLowerCase())
      const cleaned = parts.map(clean).concat(clean(base)).join('/')
      const next = want(plain) ?? want(join(noteDir, plain)) ?? want(join(folder, plain)) ?? want(join(folder, cleaned)) ?? (parts.length ? undefined : (byBase.get(base.toLowerCase()) ?? undefined))
      if (!next) return ref
      const cut = ref.lastIndexOf('/') + 1
      return ref.slice(0, cut) + (/%[0-9a-f]{2}/i.test(ref) ? next.replace(/[ ()]/g, encodeURIComponent) : next)
    }
    return text
      .replace(/(\]\(<?)([^)>\n]+?\.(?:png|jpe?g))(?=>?[\s)])/gi, (_, pre: string, ref: string) => pre + swap(ref))
      .replace(/(\[\[)([^\]|#\n]+?\.(?:png|jpe?g))(?=[\]|#])/gi, (_, pre: string, ref: string) => pre + swap(ref))
      .replace(/("file"\s*:\s*")([^"\n]+?\.(?:png|jpe?g))(?=")/gi, (_, pre: string, ref: string) => pre + swap(ref))
  }
}

