// Вивантаження: увесь сейф одним .zip (нотатки, малюнки, фото — як є).
// Якщо браузер вміє писати у файл напряму (Chrome, Edge), архів пишеться потоком — гігабайти не лягають у пам'ять.
import { zip, Zip, ZipDeflate, ZipPassThrough } from 'fflate'
import type { Entry, Vault } from './vault'

const files = (list: Entry[]): string[] => list.flatMap((e) => (e.kind === 'dir' ? files(e.children ?? []) : [e.path]))
export const TEXT_FILE = /\.(md|markdown|txt|canvas|excalidraw)$/i
const PACKED = /\.(png|jpe?g|webp|gif|pdf|zip|mp3|m4a|ogg|webm|mp4)$/i // уже стиснені — не пакуємо вдруге

export type ExportOpts = { /** лише нотатки (без картинок, PDF, аудіо) */ notesOnly?: boolean; onProgress?: (done: number, total: number) => void }

const stamp = (v: Vault) => `${v.name.replace(/[\\/:*?"<>|]/g, '')} ${new Date().toISOString().slice(0, 10)}.zip`

/** Скільки файлів і байтів потрапить в архів. */
export async function measure(v: Vault, notesOnly = false) {
  let count = 0
  let bytes = 0
  for (const p of files(await v.tree())) {
    if (notesOnly && !TEXT_FILE.test(p)) continue
    count++
    bytes += (await v.readBlob(p).catch(() => null))?.size ?? 0
  }
  return { count, bytes }
}

type SaveHandle = { createWritable(): Promise<{ write(d: Uint8Array): Promise<void>; close(): Promise<void>; abort(): Promise<void> }> }
const canStream = () => typeof (window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker === 'function'

export async function exportZip(v: Vault, opts: ExportOpts = {}) {
  const paths = files(await v.tree()).filter((p) => !opts.notesOnly || TEXT_FILE.test(p))
  const report = (i: number) => opts.onProgress?.(i, paths.length)

  // вибір місця має відбутися одразу після дотику, до довгої роботи; якщо браузер не дозволив — збираємо в пам'яті
  let handle: SaveHandle | null = null
  if (canStream()) {
    try {
      handle = await (window as unknown as { showSaveFilePicker(o: unknown): Promise<SaveHandle> }).showSaveFilePicker({ suggestedName: stamp(v), types: [{ description: 'Архів .zip', accept: { 'application/zip': ['.zip'] } }] })
    } catch (e) {
      if ((e as Error).name === 'AbortError') throw e
    }
  }
  if (handle) {
    const out = await handle.createWritable()
    let chain: Promise<void> = Promise.resolve()
    let failed: unknown = null
    const z = new Zip((err, chunk) => {
      if (err) return void (failed = err)
      chain = chain.then(() => out.write(chunk)).catch((e) => void (failed = e))
    })
    try {
      for (const [i, p] of paths.entries()) {
        report(i)
        const f = PACKED.test(p) ? new ZipPassThrough(p) : new ZipDeflate(p, { level: 6 })
        z.add(f)
        const blob = await v.readBlob(p)
        const STEP = 4 * 1024 * 1024
        if (!blob.size) f.push(new Uint8Array(0), true)
        for (let at = 0; at < blob.size; at += STEP) {
          f.push(new Uint8Array(await blob.slice(at, at + STEP).arrayBuffer()), at + STEP >= blob.size)
          await chain // не читаємо далі, поки попереднє не записано
          if (failed) throw failed
        }
      }
      z.end()
      await chain
      if (failed) throw failed
      await out.close()
    } catch (e) {
      await out.abort().catch(() => {})
      throw e
    }
    report(paths.length)
    return
  }

  // запасний шлях: усе в пам'яті
  const data: Record<string, Uint8Array> = {}
  for (const [i, p] of paths.entries()) {
    report(i)
    data[p] = new Uint8Array(await (await v.readBlob(p)).arrayBuffer())
  }
  const bytes = await new Promise<Uint8Array>((ok, bad) => zip(data, { level: 6 }, (err, out) => (err ? bad(err) : ok(out))))
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/zip' }))
  const a = document.createElement('a')
  a.href = url
  a.download = stamp(v)
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
