// Імпорт нотаток: архів з Notion (Markdown & CSV), Google Keep (Google Takeout), будь-який .zip або .rar з .md
// (наприклад, сейф Obsidian) або просто вибрані .md/.txt файли. Усе лягає в окрему папку, нічого не перезаписується.
//
// Архів ніколи не читається цілком: спершу дивимось лише перелік файлів, відкидаємо службове
// (.obsidian, .git, venv, node_modules…) і розпаковуємо тільки те, що справді потрібне, по одному файлу.
import { openArchive, type Archive } from './archive'
import { baseName, dirName, freeName, join, type Vault } from './vault'
import { stringifyFrontmatter, type Prop } from './md'
import { canWebp, COMPRESSIBLE, getImgPref, toWebp, webpStem } from './imagePack'
import { makeRelinker, sampleRatio, type ScanInfo } from './importPack'

export type { ScanInfo }
/** Що людина вирішила щодо картинок: стиснути, лишити як є, або передумала (null). */
export type PackChoice = 'pack' | 'keep' | null

export type ImportKind = 'notion' | 'keep' | 'files'
export type ImportResult = { kind: ImportKind; folder: string; notes: number; other: number; skipped: number; ignored: number; packed: number; saved: number }
export type Progress = { text: string; done?: number; total?: number }
export type ImportOptions = {
  onProgress?: (p: Progress) => void
  signal?: AbortSignal
  /** Вдалося знайти багато картинок — спитати, чи стискати. Без цього картинки імпортуються як є (або за вибором «завжди/ніколи»). */
  decide?: (info: ScanInfo) => Promise<PackChoice>
}

const TEXT_DEC = new TextDecoder()
// у посиланні на картинку кодуємо лише пробіли й дужки — як робить сам Бедрок
const linkPath = (p: string) => p.replace(/[ ()]/g, encodeURIComponent)
const KEEP_EXT = /\.(md|markdown|txt|canvas|excalidraw|png|jpe?g|webp|gif|pdf)$/i
const NOTION_ID = /\s[0-9a-f]{32}(?=(\.[a-z0-9]+)?$)/i
const KEEP_NOTE = /(^|\/)Keep\/[^/]+\.json$/i
const KEEP_MEDIA = /(^|\/)Keep\/[^/]+\.(png|jpe?g|webp|gif)$/i
const clean = (s: string) => s.replace(/[\\:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^\.+/, '').slice(0, 120) || 'Без назви'

// Межі на один файл. Усе разом не обмежуємо: архів читається по одному файлу, тож розмір не важить —
// лише чи вистачить місця (для сейфу в браузері це перевіряється нижче).
const MAX_TEXT = 10 * 1024 ** 2 // одна нотатка
const MAX_FILE = 100 * 1024 ** 2 // одна картинка чи PDF
/** Картинок менше за стільки — не питаємо, чи стискати. */
const ASK_FROM = 30 * 1024 ** 2
const BATCH = 4 // скільки картинок стискаємо одночасно
const capOf = (rel: string) => (/\.(md|markdown|txt|canvas|excalidraw|json)$/i.test(rel) ? MAX_TEXT : MAX_FILE)

// ---------- Що читати, а що ні ----------

/** Один файл «звідти, де його взяли»: з архіву чи просто вибраний. */
type Src = {
  /** шлях усередині архіву — за ним файл дістають */
  key: string
  /** шлях у новій папці (без спільного кореня) */
  rel: string
  size: number
  readable: boolean
  arc?: Archive
  get: () => Promise<Blob>
}

const JUNK = /^(node_modules|site-packages|dist-packages|__pycache__|__MACOSX|\$RECYCLE\.BIN|System Volume Information)$/i

/** Папки зі «своїм» середовищем: Python-venv (поруч із pyvenv.cfg) і conda. Їхній вміст — не нотатки. */
function envDirs(paths: string[]) {
  const dirs = new Set<string>()
  for (const p of paths) {
    const m = /^(.*\/)?(pyvenv\.cfg)$/.exec(p) ?? /^(.*\/)?conda-meta\//.exec(p)
    if (m?.[1]) dirs.add(m[1])
  }
  return [...dirs]
}
const isJunk = (rel: string, env: string[]) => rel.split('/').some((s) => s.startsWith('.') || JUNK.test(s)) || env.some((d) => rel.startsWith(d))

function fromArchive(a: Archive): Src[] {
  return a.items.map((it) => ({ key: it.path, rel: it.path, size: it.size, readable: it.readable, arc: a, get: () => a.get(it.path) }))
}

/** Великі експорти Notion — це архів з архівами («Part-1.zip»…). Розгортаємо лише тоді, коли в архіві більше нічого немає. */
async function expandNested(list: Src[], opened: Archive[]) {
  const real = list.filter((s) => !isJunk(s.rel, []))
  if (!real.length || !real.every((s) => /\.(zip|rar)$/i.test(s.rel))) return list
  const out: Src[] = []
  for (const s of real) {
    try {
      const a = await openArchive(await s.get(), s.rel)
      if (a) opened.push(a), out.push(...fromArchive(a))
    } catch {
      /* внутрішній архів пошкоджено — беремо решту */
    }
  }
  return out.length ? out : list
}

/** Спільний кореневий каталог («Obsidian Vault/», «Export-…/») прибираємо. Повертає його назву. */
function stripRoot(list: Src[]) {
  const roots = new Set(list.map((s) => s.rel.split('/')[0]))
  if (roots.size !== 1 || !list.every((s) => s.rel.includes('/'))) return ''
  const root = [...roots][0]
  for (const s of list) s.rel = s.rel.slice(root.length + 1)
  return root
}

function detect(paths: string[]): ImportKind {
  if (paths.some((p) => KEEP_NOTE.test(p))) return 'keep'
  if (paths.some((p) => NOTION_ID.test(p.split('/').pop() ?? ''))) return 'notion'
  return 'files'
}

/** Які файли потрібні для кожного виду. Решту навіть не розпаковуємо. */
const WANT: Record<ImportKind, (rel: string) => boolean> = {
  keep: (rel) => KEEP_NOTE.test(rel) || KEEP_MEDIA.test(rel),
  notion: (rel) => KEEP_EXT.test(rel),
  files: (rel) => KEEP_EXT.test(rel),
}

// ---------- Запис ----------

async function writeText(v: Vault, path: string, text: string, sink?: string[]) {
  if (dirName(path)) await v.mkdir(dirName(path))
  const ext = /\.[^.]+$/.exec(path)?.[0] ?? ''
  const name = path.slice(dirName(path).length).replace(/^\//, '').slice(0, -ext.length || undefined)
  const free = await freeName(v, dirName(path), name, ext)
  await v.write(free, text)
  sink?.push(free)
}
async function writeBin(v: Vault, path: string, data: Blob) {
  if (dirName(path)) await v.mkdir(dirName(path))
  if (await v.exists(path)) return
  await v.writeBlob(path, data)
}

type Ctx = {
  v: Vault
  folder: string
  r: ImportResult
  /** прочитати файл; null — його пропущено (завеликий, пошкоджений) або вже записаний стисненим */
  read: (s: Src) => Promise<Blob | null>
  /** картинки, уже записані (стиснутими) на першому проході */
  placed: Set<Src>
  /** куди записано оригінал → куди записано стиснуту копію */
  renamed: Map<string, string>
  /** шляхи записаних нотаток — у них виправляємо посилання */
  written: string[]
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

async function fromKeep(list: Src[], { v, folder, r, read, placed, renamed }: Ctx) {
  const media = new Map<string, Src>()
  for (const s of list) if (KEEP_MEDIA.test(s.rel)) media.set(s.rel.split('/').pop()!, s)
  for (const s of list) {
    if (!KEEP_NOTE.test(s.rel)) continue
    const blob = await read(s)
    if (!blob) continue
    let n: KeepNote
    try {
      n = JSON.parse(await blob.text())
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
      const name = a.filePath.split('/').pop() ?? ''
      const src = media.get(name)
      if (src && placed.has(src)) {
        // картинку вже записано стисненою — посилання робимо на нову назву
        const to = renamed.get(join(folder, 'Вкладення', name))
        pics.push(`![](${linkPath('Вкладення/' + baseName(to ?? name))})`)
        continue
      }
      const file = src && (await read(src))
      if (!file) continue
      await writeBin(v, join(folder, 'Вкладення', name), file)
      pics.push(`![](${linkPath('Вкладення/' + name)})`)
      r.other++
    }
    const text = stringifyFrontmatter(props) + (stringifyFrontmatter(props) ? '\n' : '') + body + (pics.length ? '\n\n' + pics.join('\n') : '') + '\n'
    await writeText(v, join(folder, n.isArchived ? 'Архів' : '', title + '.md'), text)
    r.notes++
  }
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

async function fromNotion(list: Src[], { v, folder, r, read, written }: Ctx) {
  for (const s of list) {
    const rel = s.rel
    const target = join(folder, notionClean(rel))
    if (/\.(md|markdown)$/i.test(rel)) {
      const blob = await read(s)
      if (!blob) continue
      // [Назва](Назва%20abc….md) → [[Назва]]; картинки — на очищені шляхи
      const md = (await blob.text()).replace(/(!?)\[([^\]]*)\]\(([^)\s]+)\)/g, (all, bang: string, label: string, href: string) => {
        if (/^[a-z]+:/i.test(href)) return all
        const path = notionClean(decodeSafe(href))
        if (bang) return `![${label}](${linkPath(path)})`
        if (/\.md$/i.test(path)) {
          const name = path.split('/').pop()!.replace(/\.md$/i, '')
          return name === label || !label ? `[[${name}]]` : `[[${name}|${label}]]`
        }
        return all
      })
      await writeText(v, target.replace(/\.markdown$/i, '.md'), md, written)
      r.notes++
    } else if (/\.csv$/i.test(rel)) {
      // бази Notion: кожен рядок і так є окремою .md-сторінкою — таблицю показує сам Бедрок
      r.skipped++
    } else if (KEEP_EXT.test(rel)) {
      const blob = await read(s)
      if (!blob) continue
      if (/\.(txt|canvas|excalidraw)$/i.test(rel)) await writeText(v, target, await blob.text(), written)
      else await writeBin(v, target, blob)
      r.other++
    } else r.skipped++
  }
}

// ---------- Звичайні файли (.md з будь-якої програми, сейф Obsidian) ----------
async function fromFiles(list: Src[], { v, folder, r, read, written }: Ctx) {
  for (const s of list) {
    if (!KEEP_EXT.test(s.rel)) {
      r.skipped++
      continue
    }
    const blob = await read(s)
    if (!blob) continue
    const target = join(folder, s.rel.split('/').map(clean).join('/'))
    if (/\.(txt|markdown)$/i.test(s.rel)) await writeText(v, target.replace(/\.(txt|markdown)$/i, '.md'), await blob.text(), written)
    else if (/\.(md|canvas|excalidraw)$/i.test(s.rel)) await writeText(v, target, await blob.text(), written)
    else await writeBin(v, target, blob)
    if (/\.(md|markdown|txt)$/i.test(s.rel)) r.notes++
    else r.other++
  }
}

const gb = (n: number) => (n >= 1024 ** 3 ? `${(n / 1024 ** 3).toFixed(1)} ГБ` : `${Math.max(1, Math.round(n / 1024 ** 2))} МБ`)

/** Скільки місця лишилось у сховищі браузера. Для сейфу-папки на диску — null (обмежує лише диск). */
async function freeSpace(v: Vault): Promise<number | null> {
  if (v.kind !== 'idb') return null
  try {
    const e = await navigator.storage?.estimate?.()
    return e?.quota ? Math.max(0, e.quota - (e.usage ?? 0)) : null
  } catch {
    return null
  }
}
async function scanInfo(x: Omit<ScanInfo, 'free'> & { v: Vault }): Promise<ScanInfo> {
  const { v, ...rest } = x
  return { ...rest, free: await freeSpace(v) }
}

/** Імпортувати вибрані файли: .zip, .rar або кілька .md/.txt. */
export async function importFiles(v: Vault, picked: File[], opts: ImportOptions = {}): Promise<ImportResult> {
  const { onProgress, signal } = opts
  let last = 0
  const say = (text: string, done?: number, total?: number) => {
    const now = performance.now()
    if (done !== undefined && total !== undefined && done < total && now - last < 80) return // не частіше за ~12 разів на секунду
    last = now
    onProgress?.({ text, done, total })
  }
  const check = () => {
    if (signal?.aborted) throw new DOMException('Скасовано', 'AbortError')
  }
  const opened: Archive[] = []
  const stop = () => opened.forEach((a) => a.close())
  signal?.addEventListener('abort', stop)
  try {
    say('Читаю перелік файлів…')
    let all: Src[] = []
    for (const f of picked) {
      check()
      const a = await openArchive(f, f.name)
      if (a) opened.push(a), all.push(...fromArchive(a))
      else {
        const rel = f.webkitRelativePath || f.name
        all.push({ key: rel, rel, size: f.size, readable: true, get: async () => f })
      }
    }
    check()
    all = await expandNested(all, opened)

    // службове (.obsidian, .git, venv, node_modules…) відкидаємо, навіть не дивлячись усередину
    const env = envDirs(all.map((s) => s.rel))
    const live = all.filter((s) => !isJunk(s.rel, env))
    const ignored = all.length - live.length
    const root = stripRoot(live)
    const kind = detect(live.map((s) => s.rel))

    // що з цього справді потрібне
    const chosen = new Set<Src>()
    for (const s of live) {
      if (!WANT[kind](s.rel) || !s.readable || s.size > capOf(s.rel)) continue
      chosen.add(s)
    }
    if (!chosen.size) {
      const kinds = new Map<string, number>()
      for (const s of live) {
        const ext = /\.([a-z0-9]{1,6})$/i.exec(s.rel)?.[1]?.toLowerCase() ?? 'без розширення'
        kinds.set(ext, (kinds.get(ext) ?? 0) + 1)
      }
      const found = [...kinds].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([e, n]) => `${e === 'без розширення' ? e : '.' + e} — ${n}`).join(', ')
      throw new Error(
        !live.length
          ? 'В архіві лише службові файли (.obsidian, venv, node_modules…) — нотаток немає'
          : `Не знайшов нічого, що можна імпортувати (потрібні .md, .txt, зображення чи PDF). В архіві є: ${found}.`,
      )
    }

    // для .rar потрібне розпаковується заздалегідь, у воркері
    const byArc = new Map<Archive, string[]>()
    for (const s of chosen) if (s.arc?.kind === 'rar') byArc.set(s.arc, [...(byArc.get(s.arc) ?? []), s.key])
    for (const [a, keys] of byArc) {
      check()
      say('Розпаковую .rar…')
      await a.prepare(keys, (done, total) => say('Розпаковую .rar…', done, total))
    }

    // Картинок багато чи вони важкі — пропонуємо стиснути (у WebP вони зазвичай у 3–8 разів менші)
    const imgs = [...chosen].filter((s) => COMPRESSIBLE.test(s.rel) && (kind !== 'keep' || KEEP_MEDIA.test(s.rel)))
    const imageBytes = imgs.reduce((a, s) => a + s.size, 0)
    const bytes = [...chosen].reduce((a, s) => a + s.size, 0)
    const pref = getImgPref()
    let pack = false
    let packedBytes = imageBytes
    if (imgs.length && canWebp() && pref !== 'never') {
      if (pref === 'always' || (opts.decide && imageBytes >= ASK_FROM)) {
        say('Дивлюсь, наскільки стиснуться картинки…')
        const step = Math.max(1, Math.floor(imgs.length / 10))
        const sample = imgs.filter((_, i) => i % step === 0).slice(0, 10)
        const { ratio, msPerImage } = await sampleRatio(sample.map((s) => async () => ({ blob: await s.get(), name: s.rel })))
        check()
        packedBytes = Math.round(imageBytes * ratio)
        const info: ScanInfo = await scanInfo({ files: chosen.size, bytes, images: imgs.length, imageBytes, packedBytes, seconds: Math.round((msPerImage * imgs.length) / BATCH / 1000), v, canPack: true })
        if (pref === 'always') pack = true
        else {
          const choice = await opts.decide!(info)
          if (choice === null) throw new DOMException('Скасовано', 'AbortError')
          pack = choice === 'pack'
        }
      }
    }
    check()
    // для сейфу в браузері перевіряємо, що все вміститься, ще до початку (а не посеред запису)
    const need = bytes - imageBytes + (pack ? packedBytes : imageBytes)
    const free = await freeSpace(v)
    if (free !== null && need > free * 0.9) {
      throw new Error(
        `Не вистачить місця в браузері: потрібно ≈ ${gb(need)}, вільно ≈ ${gb(free)}.` +
          (pack || !imgs.length ? ' Відкрийте сейф-папку на диску (там місця скільки є на диску) або імпортуйте частинами.' : ' Стиснення картинок зменшить це приблизно до ' + gb(bytes - imageBytes + packedBytes) + '.'),
      )
    }

    const base = kind === 'keep' ? 'Google Keep' : kind === 'notion' ? 'Notion' : root && picked.length === 1 ? clean(root) : 'Імпорт'
    let folder = base
    for (let i = 2; await v.exists(folder); i++) folder = `${base} ${i}`
    await v.mkdir(folder)

    const r: ImportResult = { kind, folder, notes: 0, other: 0, skipped: 0, ignored, packed: 0, saved: 0 }
    const placed = new Set<Src>()
    const renamed = new Map<string, string>()
    const written: string[] = []

    // Перший прохід: стискаємо й записуємо картинки (кілька одночасно)
    if (pack) {
      const targetOf = (s: Src) =>
        kind === 'keep' ? join(folder, 'Вкладення', s.rel.split('/').pop()!) : kind === 'notion' ? join(folder, notionClean(s.rel)) : join(folder, s.rel.split('/').map(clean).join('/'))
      let done = 0
      for (let i = 0; i < imgs.length; i += BATCH) {
        check()
        const batch = imgs.slice(i, i + BATCH)
        const got = await Promise.all(
          batch.map(async (s) => {
            try {
              const blob = await s.get()
              return { s, blob, out: await toWebp(blob, s.rel) }
            } catch {
              return { s, blob: null, out: null }
            }
          }),
        )
        for (const { s, blob, out } of got) {
          placed.add(s)
          done++
          if (!blob) {
            r.skipped++
            continue
          }
          const target = targetOf(s)
          if (dirName(target)) await v.mkdir(dirName(target))
          if (out) {
            const { dir, stem } = webpStem(target)
            const to = await freeName(v, dir, stem, '.webp')
            await v.writeBlob(to, out)
            renamed.set(target, to)
            r.packed++
            r.saved += blob.size - out.size
          } else await writeBin(v, target, blob) // не стискається — лишаємо як є
          r.other++
        }
        say(`Стискаю картинки… зекономлено ${gb(r.saved)}`, done, imgs.length)
      }
    }

    let used = 0
    const todo = chosen.size - placed.size
    const read = async (s: Src) => {
      check()
      if (placed.has(s)) return null // уже записано на першому проході
      say(`Записую «${s.rel.split('/').pop()}»`, ++used, todo)
      if (!chosen.has(s)) {
        r.skipped++
        return null
      }
      try {
        return await s.get()
      } catch {
        r.skipped++
        return null
      }
    }
    const ctx: Ctx = { v, folder, r, read, placed, renamed, written }
    if (kind === 'keep') await fromKeep(live, ctx)
    else if (kind === 'notion') await fromNotion(live, ctx)
    else await fromFiles(live, ctx)

    // Нотатки посилаються на старі назви («схема.png») — переписуємо на нові («схема.webp»)
    if (renamed.size && written.length) {
      const relink = makeRelinker(folder, renamed)
      let i = 0
      for (const path of written) {
        check()
        say('Виправляю посилання на картинки…', ++i, written.length)
        const text = await v.read(path).catch(() => null)
        if (text === null) continue
        const next = relink(text, dirName(path))
        if (next !== text) await v.write(path, next)
      }
    }
    return r
  } finally {
    signal?.removeEventListener('abort', stop)
    stop()
  }
}
