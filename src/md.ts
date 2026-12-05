// Розбір markdown для посилань, тегів і змісту.
import { baseName } from './vault'

export const NOTE_EXT = '.md'
export const DRAW_EXT = '.excalidraw'
export const isNote = (p: string) => p.toLowerCase().endsWith(NOTE_EXT)
export const isDrawing = (p: string) => p.toLowerCase().endsWith(DRAW_EXT)
export const stem = (p: string) => baseName(p).replace(/\.(md|excalidraw)$/i, '')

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

export function tags(md: string) {
  const out = new Set<string>()
  const clean = md.replace(/```[\s\S]*?```/g, '').replace(/`[^`]*`/g, '')
  for (const m of clean.matchAll(/(?:^|\s)#([\p{L}\p{N}_/-]+)/gu)) if (!/^\d+$/.test(m[1])) out.add(m[1].toLowerCase())
  return [...out]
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
export function resolve(name: string, files: string[]) {
  const n = name.toLowerCase()
  const byStem = files.filter((f) => stem(f).toLowerCase() === n || baseName(f).toLowerCase() === n || f.toLowerCase() === n)
  return byStem.find(isNote) ?? byStem[0]
}

export function linksTo(md: string, name: string) {
  const n = name.toLowerCase()
  for (const m of md.matchAll(WIKI)) if (linkTarget(m[1]).toLowerCase() === n) return true
  return false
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
