// «Вхідні»: швидкі записи (зі «Поділитися» на телефоні, з розширення браузера) складаються в одну нотатку,
// щоб потім розібрати їх по місцях. Один рядок — один запис.
import type { Vault } from './vault'

export const INBOX = 'Вхідні.md'
const pad = (n: number) => String(n).padStart(2, '0')
export const stampNow = () => {
  const d = new Date()
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export type InboxItem = { line: number; stamp: string; text: string }
const ITEM = /^- (\d{4}-\d{2}-\d{2} \d{2}:\d{2}) — (.*)$/

export function parseInbox(md: string): InboxItem[] {
  const out: InboxItem[] = []
  md.split('\n').forEach((l, line) => {
    const m = ITEM.exec(l)
    if (m) out.push({ line, stamp: m[1], text: m[2] })
  })
  return out
}

/** Новий текст «Вхідних» із доданим записом (old — те, що було; null — файлу ще немає). null — додавати нічого. */
export function withEntry(old: string | null, parts: { title?: string; text?: string; url?: string }) {
  const bits = [parts.title, parts.text].map((x) => x?.trim()).filter((x): x is string => !!x)
  const uniq = bits.filter((b, i) => bits.indexOf(b) === i)
  let body = uniq.join(' — ').replace(/\s*\n+\s*/g, ' ')
  if (parts.url && !body.includes(parts.url)) body += (body ? ' ' : '') + `<${parts.url.trim()}>`
  if (!body) return null
  return (old ?? '# Вхідні\n\n').replace(/\n*$/, '\n') + `- ${stampNow()} — ${body}\n`
}

/** Дописати запис (текст і/або посилання) у «Вхідні». */
export async function addToInbox(v: Vault, parts: { title?: string; text?: string; url?: string }) {
  const next = withEntry((await v.exists(INBOX)) ? await v.read(INBOX) : null, parts)
  if (next !== null) await v.write(INBOX, next)
  return next
}
