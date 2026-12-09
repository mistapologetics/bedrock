// Текст на фото й у PDF: розпізнається на пристрої (tesseract.js, українська й англійська) і запам'ятовується,
// щоб пошук знаходив слова, яких у нотатках немає, а є лише на картинці чи скані.
// Мовні дані (≈ 15 МБ) завантажуються один раз; самі зображення нікуди не надсилаються.
import { createStore, del, entries, get, set } from 'idb-keyval'
import type { Vault } from './vault'

const store = createStore('bedrock-ocr', 'text')
export type OcrRec = { size: number; text: string; at: number }
const key = (vault: string, path: string) => `${vault}\u0000${path}`
export const OCR_IMG = /\.(png|jpe?g|webp)$/i
export const OCR_PDF = /\.pdf$/i

export const getOcr = (vault: string, path: string) => get<OcrRec>(key(vault, path), store)
export const putOcr = (vault: string, path: string, rec: OcrRec) => set(key(vault, path), rec, store)
export const dropOcr = (vault: string, path: string) => del(key(vault, path), store)

/** Усе розпізнане в цьому сейфі: шлях → текст. */
export async function allOcr(vault: string) {
  const prefix = vault + '\u0000'
  const out = new Map<string, OcrRec>()
  for (const [k, v] of await entries<string, OcrRec>(store)) if (typeof k === 'string' && k.startsWith(prefix)) out.set(k.slice(prefix.length), v)
  return out
}

/** Пошук за розпізнаним текстом: усі слова запиту мають бути в тексті. */
export async function searchOcr(vault: string, q: string, limit = 12) {
  const words = q.toLowerCase().split(/\s+/).filter((w) => w.length > 1)
  if (!words.length) return []
  const out: { path: string; snippet: string }[] = []
  for (const [path, rec] of await allOcr(vault)) {
    const low = rec.text.toLowerCase()
    if (!words.every((w) => low.includes(w))) continue
    const i = low.indexOf(words[0])
    const from = Math.max(0, i - 30)
    out.push({ path, snippet: (from ? '…' : '') + rec.text.slice(from, from + 100).replace(/\s+/g, ' ') + '…' })
    if (out.length >= limit) break
  }
  return out
}

// ---------- Розпізнавання ----------
type Worker = { recognize(img: Blob | HTMLCanvasElement): Promise<{ data: { text: string } }>; terminate(): Promise<unknown> }
let worker: Promise<Worker> | null = null
export const startOcr = () => (worker ??= import('tesseract.js').then((m) => m.createWorker(['ukr', 'eng']) as unknown as Promise<Worker>))
export async function stopOcr() {
  const w = worker
  worker = null
  if (w) await (await w).terminate().catch(() => {})
}

const MAX_SIDE = 2200
async function scaled(blob: Blob): Promise<Blob | HTMLCanvasElement> {
  const bmp = await createImageBitmap(blob)
  const k = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height))
  if (k === 1 && blob.size < 3 * 1024 ** 2) return (bmp.close(), blob)
  const c = document.createElement('canvas')
  c.width = Math.round(bmp.width * k)
  c.height = Math.round(bmp.height * k)
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height)
  bmp.close()
  return c
}

export async function ocrImage(blob: Blob) {
  const w = await startOcr()
  return (await w.recognize(await scaled(blob))).data.text.replace(/\s+/g, ' ').trim()
}

/** PDF: спершу текстовий шар; сторінки без тексту (скани) розпізнаються (до 30 сторінок). */
export async function ocrPdf(blob: Blob) {
  const { getDocument, GlobalWorkerOptions } = await import('pdfjs-dist')
  GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default
  const doc = await getDocument({ data: new Uint8Array(await blob.arrayBuffer()) }).promise
  const parts: string[] = []
  let scans = 0
  try {
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n)
      const t = (await page.getTextContent()).items.map((i) => ('str' in i ? i.str : '')).join(' ').replace(/\s+/g, ' ').trim()
      if (t.length > 25) parts.push(t)
      else if (scans < 30) {
        scans++
        const vp = page.getViewport({ scale: 2 })
        const c = document.createElement('canvas')
        c.width = vp.width
        c.height = vp.height
        await page.render({ canvas: c, viewport: vp } as never).promise
        const w = await startOcr()
        parts.push((await w.recognize(c)).data.text.replace(/\s+/g, ' ').trim())
        c.width = c.height = 0
      }
      if (parts.join(' ').length > 400_000) break
    }
  } finally {
    await (doc as unknown as { cleanup(): Promise<void> }).cleanup().catch(() => {})
  }
  return parts.join(' ').trim()
}

export async function indexFile(v: Vault, path: string) {
  const blob = await v.readBlob(path)
  const text = OCR_PDF.test(path) ? await ocrPdf(blob) : await ocrImage(blob)
  await putOcr(v.name, path, { size: blob.size, text, at: Date.now() })
  return text
}
