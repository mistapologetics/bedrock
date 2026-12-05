// Фото й файли в нотатках: зберігаються поруч, у папці «Вкладення» сейфу (як в Obsidian),
// а в нотатці — звичайне markdown-посилання ![](Вкладення/фото-….webp).
import { ATTACH_DIR } from './data'
import { dirName, freeName, join, type Vault } from './vault'

export const IMAGE = /\.(png|jpe?g|webp|gif)$/i
export const isImage = (p: string) => IMAGE.test(p)
export const isPdf = (p: string) => /\.pdf$/i.test(p)
export const AUDIO = /\.(webm|ogg|m4a|mp3)$/i
export const isAudio = (p: string) => AUDIO.test(p)
const pad = (n: number) => String(n).padStart(2, '0')
const MAX_SIDE = 1600

// Фото з телефона важать по 3–8 МБ: зменшуємо до 1600 пікселів по довшій стороні й стискаємо.
async function shrink(file: File): Promise<{ blob: Blob; ext: string }> {
  const own = (/\.[^.]+$/.exec(file.name)?.[0] ?? '').toLowerCase()
  const fallback = { blob: file as Blob, ext: own || (file.type === 'image/png' ? '.png' : '.jpg') }
  if (!file.type.startsWith('image/') || file.type === 'image/gif' || file.type === 'image/svg+xml') return fallback
  try {
    const bmp = await createImageBitmap(file)
    const k = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height))
    const c = document.createElement('canvas')
    c.width = Math.round(bmp.width * k)
    c.height = Math.round(bmp.height * k)
    c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height)
    bmp.close()
    const out = await new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/webp', 0.82))
    if (!out || (k === 1 && out.size >= file.size)) return fallback
    return { blob: out, ext: out.type === 'image/webp' ? '.webp' : out.type === 'image/jpeg' ? '.jpg' : '.png' }
  } catch {
    return fallback
  }
}

/** Зберегти фото чи файл у «Вкладення» й повернути шлях для посилання. */
export async function saveAttachment(v: Vault, file: File) {
  const { blob, ext } = await shrink(file)
  const d = new Date()
  const stem = `${file.type.startsWith('image/') ? 'фото' : file.type.startsWith('audio/') ? 'голос' : 'файл'}-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`
  await v.mkdir(ATTACH_DIR)
  const path = await freeName(v, ATTACH_DIR, stem, ext)
  await v.writeBlob(path, blob)
  return path
}

// Посилання в нотатці → адреса, яку може показати браузер (blob:…). Кешуємо, щоб не читати файл щоразу.
const urls = new Map<string, string>()
export function forgetUrls() {
  for (const u of urls.values()) URL.revokeObjectURL(u)
  urls.clear()
}
export async function fileUrl(v: Vault, path: string) {
  const hit = urls.get(path)
  if (hit) return hit
  const blob = await v.readBlob(path)
  const type = isPdf(path) ? 'application/pdf' : isAudio(path) ? (/\.mp3$/i.test(path) ? 'audio/mpeg' : /\.m4a$/i.test(path) ? 'audio/mp4' : /\.ogg$/i.test(path) ? 'audio/ogg' : 'audio/webm') : /\.webp$/i.test(path) ? 'image/webp' : /\.png$/i.test(path) ? 'image/png' : /\.gif$/i.test(path) ? 'image/gif' : 'image/jpeg'
  const url = URL.createObjectURL(blob.type ? blob : new Blob([blob], { type }))
  urls.set(path, url)
  return url
}

/** Адреса картинки з нотатки: шлях від кореня сейфу або відносно нотатки; зовнішні посилання — як є. */
export async function resolveImage(v: Vault, url: string, notePath: string | null) {
  if (!url || /^(https?:|data:|blob:)/i.test(url)) return url
  let path = url
  try {
    path = decodeURI(url)
  } catch {
    /* лишаємо як є */
  }
  path = path.replace(/^\.?\//, '')
  for (const p of [path, notePath ? join(dirName(notePath), path) : null]) {
    if (p && (await v.exists(p))) return fileUrl(v, p).catch(() => url)
  }
  return url
}
