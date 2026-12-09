// Колекції: збережені пошуки. «Молитва за місяць» = #молитва створено:2026-12. Зберігаються в звичайній нотатці «Колекції»
// (рядки «Назва :: запит») — тож синхронізуються й редагуються як усе інше.
import { useMemo, useState } from 'react'
import { Trash2 } from 'lucide-react'
import { isNote, splitFrontmatter, stem, tags } from '../md'
import type { ToolCtx } from './registry'

export const COLLECTIONS = 'Колекції.md'
type Coll = { name: string; q: string; line: number }
const parse = (md: string): Coll[] =>
  md.split('\n').flatMap((l, line) => {
    const m = /^[-*]\s+(.+?)\s+::\s+(.+)$/.exec(l)
    return m ? [{ name: m[1], q: m[2].trim(), line }] : []
  })

/** Запит: слова (у назві чи тексті), "фраза", #тег, папка:Назва, властивість:значення; мінус перед умовою — «крім». */
export function matches(path: string, md: string, q: string) {
  const low = md.toLowerCase()
  const props = splitFrontmatter(md).props
  const have = tags(md).map((t) => t.toLowerCase())
  for (const m of q.matchAll(/(-?)(?:"([^"]+)"|(\S+))/g)) {
    const neg = m[1] === '-'
    const t = (m[2] ?? m[3]).toLowerCase()
    let ok: boolean
    if (t.startsWith('#')) ok = have.includes(t.slice(1))
    else if (/^(папка|folder):/.test(t)) ok = path.toLowerCase().startsWith(t.replace(/^[^:]+:/, '') + '/')
    else if (/^[^\s:]+:[^\s]/.test(t) && !t.includes('://')) {
      const [k, ...v] = t.split(':')
      ok = props.some((p) => p.key.toLowerCase() === k && p.value.toLowerCase().includes(v.join(':')))
    } else ok = stem(path).toLowerCase().includes(t) || low.includes(t)
    if (ok === neg) return false
  }
  return true
}

export default function Collections(c: ToolCtx) {
  const md = c.index.get(COLLECTIONS) ?? ''
  const list = useMemo(() => parse(md), [md])
  const [name, setName] = useState('')
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<string | null>(list[0]?.name ?? null)

  const hits = (cl: Coll) => [...c.index].filter(([p, t]) => isNote(p) && p !== COLLECTIONS && matches(p, t, cl.q)).map(([p]) => p)
  const live = useMemo(() => (q.trim() ? [...c.index].filter(([p, t]) => isNote(p) && p !== COLLECTIONS && matches(p, t, q)).map(([p]) => p) : []), [c.index, q])
  const save = async () => {
    if (!name.trim() || !q.trim()) return
    const base = c.files.includes(COLLECTIONS) ? (await c.read(COLLECTIONS)).replace(/\n*$/, '\n') : '# Колекції\n\nКожен рядок — збережений пошук: «- Назва :: запит».\n\n'
    await c.write(COLLECTIONS, base + `- ${name.trim()} :: ${q.trim()}\n`)
    setOpen(name.trim())
    setName('')
    setQ('')
  }
  const remove = async (cl: Coll) => {
    const lines = (await c.read(COLLECTIONS)).split('\n')
    lines.splice(cl.line, 1)
    await c.write(COLLECTIONS, lines.join('\n'))
  }

  return (
    <div className="tool collections">
      <p className="hint">Умови: слово, "фраза", <code>#тег</code>, <code>папка:Назва</code>, <code>автор:Франко</code> (властивість), <code>-слово</code> — виключити.</p>
      <div className="tool-bar">
        <input className="input grow" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Запит, наприклад: #молитва -архів" />
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Назва колекції" />
        <button className="btn primary" disabled={!name.trim() || !q.trim()} onClick={() => void save()}>Зберегти</button>
      </div>
      {!!q.trim() && (
        <div className="list">
          <h4 className="look-h">Знайдено {live.length}</h4>
          {live.slice(0, 40).map((p) => <button key={p} className="list-row" onClick={() => c.open(p)}><span className="list-name">{stem(p)}</span><span className="list-hint">{p.includes('/') ? p.split('/')[0] : ''}</span></button>)}
        </div>
      )}
      {list.map((cl) => {
        const found = open === cl.name ? hits(cl) : []
        return (
          <section key={cl.line} className="coll">
            <div className="coll-head">
              <button className="linkish grow" onClick={() => setOpen(open === cl.name ? null : cl.name)}><b>{cl.name}</b> <span className="faint small">{cl.q}</span></button>
              <button className="icon" title="Видалити колекцію" onClick={() => void remove(cl)}><Trash2 size={15} /></button>
            </div>
            {open === cl.name && <div className="list">{found.map((p) => <button key={p} className="list-row" onClick={() => c.open(p)}><span className="list-name">{stem(p)}</span></button>)}{!found.length && <p className="faint small">Нічого не підходить.</p>}</div>}
          </section>
        )
      })}
      {!list.length && !q.trim() && <p className="faint small">Збережених колекцій ще немає.</p>}
    </div>
  )
}
