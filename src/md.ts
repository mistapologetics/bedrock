// Розбір markdown для посилань, тегів і змісту.
import { baseName } from './vault'

export const NOTE_EXT = '.md'
export const DRAW_EXT = '.excalidraw'
export const isNote = (p: string) => p.toLowerCase().endsWith(NOTE_EXT)
export const isDrawing = (p: string) => p.toLowerCase().endsWith(DRAW_EXT)
export const CANVAS_EXT = '.canvas'
export const isCanvas = (p: string) => p.toLowerCase().endsWith(CANVAS_EXT)
export const stem = (p: string) => baseName(p).replace(/\.(md|excalidraw|canvas)$/i, '')

const WIKI = /\[\[([^\]\n]+?)\]\]/g

// Редактор (remark) екранує символи, які в Obsidian мають значення: \[\[посилання]], \#тег.
// Повертаємо їм звичайний вигляд, щоб файли лишались сумісними.
export const unescapeWiki = (md: string) =>
  md
    .replace(/\\\[\\\[([^\n]*?)\\?\]\\?\]/g, (_, inner: string) => `[[${inner.replace(/\\([\\_*#|[\]])/g, '$1')}]]`)
    .replace(/(^|\s)\\#(?=[\p{L}\p{N}_])/gu, '$1#')

// [[Назва|підпис]] або [[Назва#розділ]] → «Назва»
export const linkTarget = (raw: string) => raw.split('|')[0].split('#')[0].trim()

export function outgoing(md: string) {
  const out = new Set<string>()
  for (const m of md.matchAll(WIKI)) out.add(linkTarget(m[1]))
  return [...out].filter(Boolean)
}

// Теги всіх нотаток потрібні на огляді й у пошуку щоразу — розбираємо кожен текст лише раз.
const tagLists = new Map<string, string[]>()

export function tags(md: string) {
  let list = tagLists.get(md)
  if (!list) {
    if (tagLists.size > 6000) tagLists.clear()
    tagLists.set(md, (list = readTags(md)))
  }
  return list
}

function readTags(md: string) {
  // регістр зберігаємо («#Бог» лишається «#Бог»); #бог і #Бог — той самий тег
  const seen = new Map<string, string>()
  const add = (t: string) => seen.has(t.toLowerCase()) || seen.set(t.toLowerCase(), t)
  const clean = md.replace(/```[\s\S]*?```/g, '').replace(/`[^`]*`/g, '')
  for (const m of clean.matchAll(/(?:^|\s)#([\p{L}\p{N}_/-]+)/gu)) if (!/^\d+$/.test(m[1])) add(m[1])
  // теги з властивостей: tags: [a, b] або теги: …
  if (md.startsWith('---'))
    for (const p of splitFrontmatter(md).props)
      if (/^(tags|теги)$/i.test(p.key)) for (const t of p.value.split(',')) if (t.trim()) add(t.trim().replace(/^#/, ''))
  return [...seen.values()]
}

export function headings(md: string) {
  const out: { level: number; text: string }[] = []
  let fence = false
  for (const line of md.split('\n')) {
    if (line.startsWith('```')) fence = !fence
    const m = !fence && /^(#{1,6})\s+(.+)$/.exec(line)
    if (m) out.push({ level: m[1].length, text: m[2].replace(/[*_`]/g, '').trim() })
  }
  return out
}

// Знайти файл за назвою з посилання (без урахування регістру; спершу нотатки).
// Розуміє й «Назва», і «Папка/Назва», і «Назва.md», і «/Папка/Назва» (як Obsidian); регістр і форма Unicode не важливі.
const fold = (s: string) => s.normalize('NFC').toLowerCase()
type Names = { pos: Map<string, number>; stems: Map<string, string[]>; bases: Map<string, string[]>; paths: Map<string, string[]> }
// Індекс назв будується раз на список файлів: resolve кличуть під час кожного малювання, і перебір тисячі файлів гальмував.
const nameIndex = new WeakMap<string[], Names>()

function namesOf(files: string[]): Names {
  let x = nameIndex.get(files)
  if (x) return x
  x = { pos: new Map(), stems: new Map(), bases: new Map(), paths: new Map() }
  const add = (m: Map<string, string[]>, k: string, f: string) => {
    const list = m.get(k)
    if (list) list.push(f)
    else m.set(k, [f])
  }
  files.forEach((f, i) => {
    x!.pos.set(f, i)
    add(x!.stems, fold(stem(f)), f)
    add(x!.bases, fold(baseName(f)), f)
    add(x!.paths, fold(f), f)
  })
  nameIndex.set(files, x)
  return x
}

export function resolve(name: string, files: string[]) {
  const n = fold(name.trim().replace(/\\/g, '/').replace(/^\/+/, ''))
  const bare = n.replace(/\.md$/, '')
  const x = namesOf(files)
  let found = [...(x.stems.get(bare) ?? []), ...(x.bases.get(n) ?? []), ...(x.paths.get(n) ?? []), ...(x.paths.get(bare + '.md') ?? [])]
  // посилання з частиною шляху («папка/нотатка») — рідкість, тут перебір
  if (bare.includes('/')) found = found.concat(files.filter((f) => fold(f).endsWith('/' + bare + '.md')))
  found.sort((p, q) => x.pos.get(p)! - x.pos.get(q)!)
  return found.find(isNote) ?? found[0]
}

// Куди посилається кожна нотатка — запам'ятовуємо за текстом: «Посилаються сюди» перераховується на кожну клавішу.
const linkSets = new Map<string, Set<string>>()

export function linksTo(md: string, name: string) {
  if (!md.includes('[[')) return false
  let set = linkSets.get(md)
  if (!set) {
    set = new Set()
    for (const m of md.matchAll(WIKI)) set.add(linkTarget(m[1]).toLowerCase())
    if (linkSets.size > 6000) linkSets.clear()
    linkSets.set(md, set)
  }
  return set.has(name.toLowerCase())
}

// Змінити [[Стара]] на [[Нова]] (зберігаючи #розділ і |підпис).
export function renameLinks(md: string, from: string, to: string) {
  const f = from.toLowerCase()
  return md.replace(WIKI, (all, inner: string) => {
    const target = linkTarget(inner)
    if (target.toLowerCase() !== f) return all
    return `[[${to}${inner.slice(inner.indexOf(target) + target.length)}]]`
  })
}

export function snippet(md: string, q: string, len = 90) {
  const i = md.toLowerCase().indexOf(q.toLowerCase())
  if (i < 0) return ''
  const start = Math.max(0, i - 30)
  return (start > 0 ? '…' : '') + md.slice(start, start + len).replace(/\s+/g, ' ') + (start + len < md.length ? '…' : '')
}

// ---------- Властивості (frontmatter, як в Obsidian) ----------
// ---
// автор: Іван Франко
// теги: [книга, класика]
// ---

export type Prop = { key: string; value: string; list?: boolean }
const FM = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/

const unquote = (v: string) => {
  const t = v.trim()
  if ((t.startsWith('"') && t.endsWith('"') && t.length > 1) || (t.startsWith("'") && t.endsWith("'") && t.length > 1)) return t.slice(1, -1).replace(/\\"/g, '"')
  return t
}

/** Розділити нотатку на властивості й текст. raw — блок властивостей як є (щоб не переформатовувати без потреби). */
export function splitFrontmatter(md: string): { props: Prop[]; body: string; raw: string } {
  const m = FM.exec(md)
  if (!m) return { props: [], body: md, raw: '' }
  const props: Prop[] = []
  const loose: string[] = []
  for (const line of m[1].split(/\r?\n/)) {
    // «#Бог #Біблія» без назви властивості (так виходило, коли теги вписували в поле «Властивість») — це теги
    if (/^(?:#[\p{L}\p{N}_/-]+[ \t,]*)+:?\s*$/u.test(line)) {
      loose.push(...line.replace(/:\s*$/, '').split(/[\s,#]+/).filter(Boolean))
      continue
    }
    const item = /^\s+-\s*(.*)$/.exec(line)
    if (item && props.length) {
      const last = props[props.length - 1]
      last.list = true
      last.value = last.value ? `${last.value}, ${unquote(item[1])}` : unquote(item[1])
      continue
    }
    const kv = /^([^:#\s][^:]*):\s*(.*)$/.exec(line)
    if (!kv) continue
    let value = kv[2].trim()
    let list = false
    if (/^\[.*\]$/.test(value)) {
      list = true
      value = value.slice(1, -1).split(',').map(unquote).filter(Boolean).join(', ')
    } else value = unquote(value)
    props.push({ key: kv[1].trim(), value, list })
  }
  return { props: loose.length ? withTags(props, loose) : props, body: md.slice(m[0].length), raw: m[0] }
}

const TAG_KEY = /^(tags|теги)$/i
const tagList = (v: string) => v.split(',').map((x) => x.trim()).filter(Boolean)

/** Додати теги у властивість tags (чи «теги», якщо така вже є). */
export function withTags(props: Prop[], add: string[]): Prop[] {
  const i = props.findIndex((p) => TAG_KEY.test(p.key))
  const have = i >= 0 ? tagList(props[i].value) : []
  const all = [...have, ...add.filter((t) => !have.some((h) => h.replace(/^#/, '').toLowerCase() === t.toLowerCase()))]
  const next: Prop = { key: i >= 0 ? props[i].key : 'tags', value: all.join(', '), list: true }
  return i >= 0 ? props.map((p, j) => (j === i ? next : p)) : [...props, next]
}

/** Прибрати тег із властивості; той самий масив — якщо там його не було. */
export function withoutTag(props: Prop[], tag: string): Prop[] {
  let hit = false
  const next = props.flatMap((p) => {
    if (!TAG_KEY.test(p.key)) return [p]
    const left = tagList(p.value).filter((t) => t.replace(/^#/, '').toLowerCase() !== tag.toLowerCase())
    if (left.length === tagList(p.value).length) return [p]
    hit = true
    return left.length ? [{ ...p, value: left.join(', ') }] : []
  })
  return hit ? next : props
}

const quote = (v: string) => (/^[\s\-?:,[\]{}#&*!|>'"%@`]|: |\s#|^\d{4}-\d\d-\d\d\D|^(true|false|null|yes|no)$/i.test(v) || v !== v.trim() ? `"${v.replace(/"/g, '\\"')}"` : v)

export function stringifyFrontmatter(props: Prop[]) {
  const rows = props.filter((p) => p.key.trim())
  if (!rows.length) return ''
  const lines = rows.map((p) => {
    const key = p.key.trim().replace(/:/g, '')
    if (!p.list) return `${key}: ${p.value ? quote(p.value) : ''}`.trimEnd()
    const items = p.value.split(',').map((x) => x.trim()).filter(Boolean)
    return items.length ? `${key}:\n${items.map((x) => `  - ${quote(x)}`).join('\n')}` : `${key}: []`
  })
  return `---\n${lines.join('\n')}\n---\n`
}

/** Змінити одну властивість у тексті нотатки (для таблиці папки). Порожнє значення — прибрати. */
export function setProp(md: string, key: string, value: string) {
  const { props, body } = splitFrontmatter(md)
  const i = props.findIndex((p) => p.key === key)
  if (i >= 0) {
    if (value.trim()) props[i] = { ...props[i], value }
    else props.splice(i, 1)
  } else if (value.trim()) props.push({ key, value })
  const fm = stringifyFrontmatter(props)
  if (!fm && !md.startsWith('---')) return md
  const rest = body.replace(/^\r?\n/, '')
  return fm ? `${fm}\n${rest}` : rest
}
