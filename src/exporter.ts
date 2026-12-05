// Вивантаження: увесь сейф одним .zip (нотатки, малюнки, фото — як є).
import { zip } from 'fflate'
import type { Entry, Vault } from './vault'

const files = (list: Entry[]): string[] => list.flatMap((e) => (e.kind === 'dir' ? files(e.children ?? []) : [e.path]))

export async function exportZip(v: Vault) {
  const data: Record<string, Uint8Array> = {}
  for (const p of files(await v.tree())) data[p] = new Uint8Array(await (await v.readBlob(p)).arrayBuffer())
  const bytes = await new Promise<Uint8Array>((ok, bad) => zip(data, { level: 6 }, (err, out) => (err ? bad(err) : ok(out))))
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/zip' }))
  const a = document.createElement('a')
  const d = new Date()
  a.href = url
  a.download = `${v.name.replace(/[\\/:*?"<>|]/g, '')} ${d.toISOString().slice(0, 10)}.zip`
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
