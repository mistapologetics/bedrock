// Фото й файли в нотатках: зберігаються поруч, у папці «Вкладення» сейфу (як в Obsidian),
// а в нотатці — звичайне markdown-посилання ![](Вкладення/фото-….png). Стискати чи ні — вирішує людина (див. imagePack.ts).
import { ATTACH_DIR } from './data'
import { convertForWeb, needsConvert } from './imagePack'
import { forgetPlaceholders, placeholderUrl, remoteFor } from './catalog'
import { dirName, freeName, join, type Vault } from './vault'

export const IMAGE = /\.(png|jpe?g|webp|gif)$/i
export const isImage = (p: string) => IMAGE.test(p)
export const isPdf = (p: string) => /\.pdf$/i.test(p)
export const AUDIO = /\.(webm|ogg|m4a|mp3)$/i
export const isAudio = (p: string) => AUDIO.test(p)
const pad = (n: number) => String(n).padStart(2, '0')
/**
 * Зберегти фото чи файл у «Вкладення» й повернути шлях для посилання.
 * webp — стиснута копія (якщо людина погодилась її стиснути); інакше файл зберігається як є.
 */
export async function saveAttachment(v: Vault, file: File, webp: Blob | null = null) {
  const own = (/\.[^.]+$/.exec(file.name)?.[0] ?? '').toLowerCase()
  let blob: Blob = webp ?? file
  let ext = webp ? '.webp' : own || (file.type === 'image/png' ? '.png' : file.type === 'image/jpeg' ? '.jpg' : file.type === 'image/webp' ? '.webp' : file.type === 'image/gif' ? '.gif' : '')
  if (!webp && needsConvert(file.type)) {
    // HEIC тощо браузер не покаже — перетворюємо завжди (це не стиснення, а сумісність)
    const c = await convertForWeb(file)
    if (c) (blob = c.blob), (ext = c.ext)
  }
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
  forgetPlaceholders()
}
/** Файл на цьому шляху змінився або щойно з'явився — адресу перечитаємо. */
export function forgetUrl(path: string) {
  const u = urls.get(path)
  if (u) (URL.revokeObjectURL(u), urls.delete(path))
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
  const cands = [path, notePath ? join(dirName(notePath), path) : null]
  for (const p of cands) {
    if (p && (await v.exists(p))) return fileUrl(v, p).catch(() => url)
  }
  // файл лишився на іншому пристрої: показуємо його ескіз із позначкою «хмарка», а не зламане посилання
  for (const p of cands) {
    const it = p && isImage(p) ? remoteFor(p)?.[0] : undefined
    if (p && it) return placeholderUrl(v, p, it).catch(() => url)
  }
  return url
}
