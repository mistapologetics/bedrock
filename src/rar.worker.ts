// Воркер розпаковки .rar (WASM-версія офіційного unrar). Працює окремо від сторінки, тож вона не підвисає.
// Розмова проста: сторінка питає — воркер відповідає одним повідомленням.
//   open    → listed (перелік файлів)
//   extract → ok   (які файли розпакувати)
//   pull    → file (наступний розпакований файл) | done
import { createExtractorFromData, type ArcFile, type Extractor } from 'node-unrar-js'
import wasmUrl from 'node-unrar-js/esm/js/unrar.wasm?url'

type Msg = { cmd: 'open'; file: Blob } | { cmd: 'extract'; names: string[] } | { cmd: 'pull' }

let extractor: Extractor<Uint8Array> | null = null
let files: Generator<ArcFile<Uint8Array>> | null = null

const reply = (msg: object, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(msg, transfer)

async function open(file: Blob) {
  const [wasmBinary, data] = await Promise.all([fetch(wasmUrl).then((r) => r.arrayBuffer()), file.arrayBuffer()])
  extractor = await createExtractorFromData({ wasmBinary, data })
  const list = extractor.getFileList()
  if (list.arcHeader.flags.headerEncrypted) throw new Error('Архів зашифровано паролем — Бедрок поки не вміє такі відкривати')
  const items: { path: string; size: number; readable: boolean }[] = []
  for (const h of list.fileHeaders) if (!h.flags.directory) items.push({ path: h.name, size: h.unpSize, readable: !h.flags.encrypted })
  reply({ ev: 'listed', items })
}

self.onmessage = async (e: MessageEvent<Msg>) => {
  try {
    const m = e.data
    if (m.cmd === 'open') await open(m.file)
    else if (m.cmd === 'extract') {
      const want = new Set(m.names)
      files = extractor!.extract({ files: (h) => want.has(h.name) }).files
      reply({ ev: 'ok' })
    } else {
      const next = files!.next()
      if (next.done) return reply({ ev: 'done' })
      const f = next.value
      const data = f.extraction ?? new Uint8Array()
      // розпакований файл залишається в пам'яті бібліотеки — звільняємо, щоб не копичити
      delete (extractor as unknown as { dataFiles?: Record<string, unknown> }).dataFiles?.['*Extracted*/' + f.fileHeader.name]
      const buf = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer
      reply({ ev: 'file', path: f.fileHeader.name, data: buf }, [buf])
    }
  } catch (x) {
    reply({ ev: 'error', message: (x as Error).message || String(x) })
  }
}
