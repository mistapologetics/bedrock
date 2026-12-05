// Імпорт нотаток: архів з Notion (Markdown & CSV), Google Keep (Google Takeout), будь-який .zip з .md
// (наприклад, сейф Obsidian) або просто вибрані .md/.txt файли. Усе лягає в окрему папку, нічого не перезаписується.
import { unzip } from 'fflate'
import { dirName, freeName, join, type Vault } from './vault'
import { stringifyFrontmatter, type Prop } from './md'

export type ImportKind = 'notion' | 'keep' | 'files'
export type ImportResult = { kind: ImportKind; folder: string; notes: number; other: number; skipped: number }

const TEXT_DEC = new TextDecoder()
// у посиланні на картинку кодуємо лише пробіли й дужки — як робить сам Бедрок
const linkPath = (p: string) => p.replace(/[ ()]/g, encodeURIComponent)
const KEEP_EXT = /\.(md|txt|canvas|excalidraw|png|jpe?g|webp|gif|pdf)$/i
const NOTION_ID = /\s[0-9a-f]{32}(?=(\.[a-z0-9]+)?$)/i
const unz = (buf: Uint8Array) => new Promise<Record<string, Uint8Array>>((ok, bad) => unzip(buf, (e, r) => (e ? bad(e) : ok(r))))
const clean = (s: string) => s.replace(/[\\:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^\.+/, '').slice(0, 120) || 'Без назви'

// У Notion усередині архіву бувають ще архіви (великі експорти) — розгортаємо
async function expand(files: Record<string, Uint8Array>) {
  const out: Record<string, Uint8Array> = {}
  for (const [p, b] of Object.entries(files)) {
    if (/\.zip$/i.test(p)) Object.assign(out, await unz(b).catch(() => ({})))
    else out[p] = b
  }
  return out
}

function detect(paths: string[]): ImportKind {
  if (paths.some((p) => /(^|\/)Keep\/[^/]+\.json$/i.test(p))) return 'keep'
  if (paths.some((p) => NOTION_ID.test(p.split('/').pop() ?? ''))) return 'notion'
  return 'files'
}

async function writeText(v: Vault, path: string, text: string) {
  if (dirName(path)) await v.mkdir(dirName(path))
  const ext = /\.[^.]+$/.exec(path)?.[0] ?? ''
  const name = path.slice(dirName(path).length).replace(/^\//, '').slice(0, -ext.length || undefined)
  const free = await freeName(v, dirName(path), name, ext)
  await v.write(free, text)
}
async function writeBin(v: Vault, path: string, data: Uint8Array) {
  if (dirName(path)) await v.mkdir(dirName(path))
  if (await v.exists(path)) return
  await v.writeBlob(path, new Blob([data as BlobPart]))
}

// ---------- Google Keep ----------
type KeepNote = {
  title?: string
  textContent?: string
  listContent?: { text: string; isChecked: boolean }[]
  labels?: { name: string }[]
  isTrashed?: boolean
  isArchived?: boolean
  isPinned?: boolean
  color?: string
  createdTimestampUsec?: number
  userEditedTimestampUsec?: number
  attachments?: { filePath: string }[]
}

async function fromKeep(v: Vault, files: Record<string, Uint8Array>, folder: string): Promise<ImportResult> {
  const r: ImportResult = { kind: 'keep', folder, notes: 0, other: 0, skipped: 0 }
  const media = new Map<string, Uint8Array>()
  for (const [p, b] of Object.entries(files)) if (/\/Keep\/[^/]+\.(png|jpe?g|webp|gif)$/i.test('/' + p)) media.set(p.split('/').pop()!, b)
  for (const [p, b] of Object.entries(files)) {
    if (!/(^|\/)Keep\/[^/]+\.json$/i.test(p)) continue
    let n: KeepNote
    try {
      n = JSON.parse(TEXT_DEC.decode(b))
    } catch {
      r.skipped++
      continue
    }
    if (n.isTrashed) {
      r.skipped++
      continue
    }
    const body = n.listContent?.length ? n.listContent.map((i) => `- [${i.isChecked ? 'x' : ' '}] ${i.text}`).join('\n') : (n.textContent ?? '')
    const firstLine = body.split('\n').find((l) => l.trim())?.replace(/^- \[.\]\s*/, '') ?? ''
    const title = clean(n.title || firstLine.slice(0, 60) || 'Нотатка з Keep')
    const props: Prop[] = []
    const day = (us?: number) => (us ? new Date(us / 1000).toISOString().slice(0, 10) : '')
    if (n.createdTimestampUsec) props.push({ key: 'створено', value: day(n.createdTimestampUsec) })
    if (n.labels?.length) props.push({ key: 'tags', value: n.labels.map((l) => l.name.replace(/\s+/g, '-')).join(', '), list: true })
    if (n.isArchived) props.push({ key: 'архів', value: 'так' })
    const pics: string[] = []
    for (const a of n.attachments ?? []) {
      const file = media.get(a.filePath.split('/').pop() ?? '')
      if (!file) continue
      const path = join(folder, 'Вкладення', a.filePath.split('/').pop()!)
      await writeBin(v, path, file)
      pics.push(`![](${linkPath('Вкладення/' + a.filePath.split('/').pop())})`)
      r.other++
    }
    const text = stringifyFrontmatter(props) + (stringifyFrontmatter(props) ? '\n' : '') + body + (pics.length ? '\n\n' + pics.join('\n') : '') + '\n'
    await writeText(v, join(folder, n.isArchived ? 'Архів' : '', title + '.md'), text)
    r.notes++
  }
  return r
}

// ---------- Notion ----------
const decodeSafe = (s: string) => {
  try {
    return decodeURIComponent(s)
  } catch {
    return s
  }
}
const notionClean = (p: string) =>
  p
    .split('/')
    .map((s) => clean(s.replace(NOTION_ID, '')))
    .join('/')

async function fromNotion(v: Vault, files: Record<string, Uint8Array>, folder: string): Promise<ImportResult> {
  const r: ImportResult = { kind: 'notion', folder, notes: 0, other: 0, skipped: 0 }
  // спільний корінь архіву (часто «Export-…/») прибираємо
  const paths = Object.keys(files).filter((p) => !p.endsWith('/'))
  const roots = new Set(paths.map((p) => p.split('/')[0]))
  const strip = roots.size === 1 && paths.every((p) => p.includes('/')) ? [...roots][0].length + 1 : 0
  for (const [raw, b] of Object.entries(files)) {
    if (raw.endsWith('/')) continue
    const rel = raw.slice(strip)
    const target = join(folder, notionClean(rel))
    if (/\.md$/i.test(rel)) {
      let md = TEXT_DEC.decode(b)
      // [Назва](Назва%20abc….md) → [[Назва]]; картинки — на очищені шляхи
      md = md.replace(/(!?)\[([^\]]*)\]\(([^)\s]+)\)/g, (all, bang: string, label: string, href: string) => {
        if (/^[a-z]+:/i.test(href)) return all
        const path = notionClean(decodeSafe(href))
        if (bang) return `![${label}](${linkPath(path)})`
        if (/\.md$/i.test(path)) {
          const name = path.split('/').pop()!.replace(/\.md$/i, '')
          return name === label || !label ? `[[${name}]]` : `[[${name}|${label}]]`
        }
        return all
      })
      await writeText(v, target, md)
      r.notes++
    } else if (/\.csv$/i.test(rel)) {
      // бази Notion: кожен рядок і так є окремою .md-сторінкою — таблицю показує сам Бедрок
      r.skipped++
    } else if (KEEP_EXT.test(rel)) {
      await writeBin(v, target, b)
      r.other++
    } else r.skipped++
  }
  return r
}

// ---------- Звичайні файли (.md з будь-якої програми, сейф Obsidian) ----------
async function fromFiles(v: Vault, files: Record<string, Uint8Array>, folder: string): Promise<ImportResult> {
  const r: ImportResult = { kind: 'files', folder, notes: 0, other: 0, skipped: 0 }
  for (const [p, b] of Object.entries(files)) {
    if (p.endsWith('/') || p.split('/').some((s) => s.startsWith('.') || s === '__MACOSX')) continue
    if (!KEEP_EXT.test(p)) {
      r.skipped++
      continue
    }
    const target = join(folder, p.split('/').map(clean).join('/'))
    if (/\.txt$/i.test(p)) await writeText(v, target.replace(/\.txt$/i, '.md'), TEXT_DEC.decode(b))
    else if (/\.(md|canvas|excalidraw)$/i.test(p)) await writeText(v, target, TEXT_DEC.decode(b))
    else await writeBin(v, target, b)
    if (/\.(md|txt)$/i.test(p)) r.notes++
    else r.other++
  }
  return r
}

/** Імпортувати вибрані файли (один .zip або кілька .md/.txt). */
export async function importFiles(v: Vault, picked: File[]): Promise<ImportResult> {
  let files: Record<string, Uint8Array> = {}
  for (const f of picked) {
    const b = new Uint8Array(await f.arrayBuffer())
    if (/\.zip$/i.test(f.name)) Object.assign(files, await unz(b))
    else files[f.webkitRelativePath || f.name] = b
  }
  files = await expand(files)
  const kind = detect(Object.keys(files))
  const base = kind === 'keep' ? 'Google Keep' : kind === 'notion' ? 'Notion' : 'Імпорт'
  let folder = base
  for (let i = 2; await v.exists(folder); i++) folder = `${base} ${i}`
  await v.mkdir(folder)
  if (kind === 'keep') return fromKeep(v, files, folder)
  if (kind === 'notion') return fromNotion(v, files, folder)
  return fromFiles(v, files, folder)
}
