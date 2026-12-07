// Цитатник: усі цитати з усіх нотаток (абзаци, що починаються з «>») в одному місці —
// пошук, автори, теги, випадкова цитата. Нічого не копіюється: цитати живуть у своїх нотатках.
import { useMemo, useState } from 'react'
import { Copy, CornerDownLeft, FileText, Shuffle } from 'lucide-react'
import { isNote, stem } from '../md'
import type { ToolCtx } from './registry'

export type Quote = { path: string; line: number; text: string; author: string; tags: string[] }

/** Блоки «> …» (без виносок Obsidian «> [!note]»). Рядок «— Автор» у кінці стає автором. */
export function findQuotes(index: Map<string, string>): Quote[] {
  const out: Quote[] = []
  for (const [path, md] of index) {
    if (!isNote(path) || !md.includes('>')) continue
    const lines = md.split('\n')
    for (let i = 0; i < lines.length; i++) {
      if (!/^\s*>/.test(lines[i]) || /^\s*>\s*\[!/.test(lines[i])) continue
      const start = i
      const body: string[] = []
      while (i < lines.length && /^\s*>/.test(lines[i])) body.push(lines[i++].replace(/^\s*>\s?/, ''))
      let author = ''
      const last = body[body.length - 1]?.trim() ?? ''
      const m = /^[—–-]{1,2}\s*(.+)$/.exec(last)
      if (m && body.length > 1) (author = m[1].replace(/[*_]/g, '').trim()), body.pop()
      const text = body
        .join('\n')
        .replace(/<sup>\d+<\/sup>\s*/g, '')
        .replace(/\*\*|__/g, '')
        .trim()
      if (text.replace(/\s/g, '').length < 8) continue
      const tags = [...new Set([...text.matchAll(/(^|\s)#([\p{L}\d_/-]+)/gu)].map((x) => x[2]))]
      out.push({ path, line: start, text, author, tags })
    }
  }
  return out
}

export default function Quotes(c: ToolCtx) {
  const all = useMemo(() => findQuotes(c.index), [c.index])
  const [q, setQ] = useState('')
  const [who, setWho] = useState('')
  const [pick, setPick] = useState<Quote | null>(null)
  const authors = useMemo(() => {
    const n = new Map<string, number>()
    for (const x of all) if (x.author) n.set(x.author, (n.get(x.author) ?? 0) + 1)
    return [...n].sort((a, b) => b[1] - a[1]).slice(0, 14)
  }, [all])
  const list = useMemo(() => {
    const s = q.trim().toLowerCase()
    return all.filter((x) => (!who || x.author === who) && (!s || x.text.toLowerCase().includes(s) || x.author.toLowerCase().includes(s) || stem(x.path).toLowerCase().includes(s) || x.tags.some((t) => t.toLowerCase().includes(s.replace(/^#/, '')))))
  }, [all, q, who])
  const md = (x: Quote) => `\n> ${x.text.replace(/\n/g, '\n> ')}${x.author ? `\n> — ${x.author}` : ''}\n`
  const insert = (x: Quote) => {
    if (!c.note) return c.say('Спершу відкрийте нотатку')
    void c.append(c.note, md(x)).then(() => c.say('Додано в нотатку', c.note!))
  }
  const copy = (x: Quote) => void navigator.clipboard?.writeText(x.text + (x.author ? ` — ${x.author}` : '')).then(() => c.say('Скопійовано'))
  const random = () => all.length && setPick(all[Math.floor(Math.random() * all.length)])

  if (!all.length)
    return (
      <div className="tool tool-empty">
        <b>Цитат поки немає</b>
        <p className="hint">
          Цитатою вважається абзац, що починається з «&gt;». Останній рядок «— Автор» стає автором. Такі абзаци з усіх нотаток з’являться тут.
        </p>
      </div>
    )

  const card = (x: Quote, big = false) => (
    <figure key={x.path + x.line} className={`quote ${big ? 'big' : ''}`}>
      <blockquote>{x.text}</blockquote>
      <figcaption>
        {x.author && <b>— {x.author}</b>}
        <button className="linkish small" onClick={() => c.open(x.path)}>
          <FileText size={12} /> {stem(x.path)}
        </button>
        <span className="quote-acts">
          <button className="icon" title="Скопіювати" onClick={() => copy(x)}>
            <Copy size={15} />
          </button>
          <button className="icon" title="Вставити в нотатку" onClick={() => insert(x)}>
            <CornerDownLeft size={15} />
          </button>
        </span>
      </figcaption>
    </figure>
  )

  return (
    <div className="tool quotes">
      <div className="tool-bar">
        <input className="input grow" value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Пошук серед ${all.length} цитат: слово, автор, нотатка, #тег`} />
        <button className="btn" onClick={random}>
          <Shuffle size={16} /> Випадкова
        </button>
      </div>
      {!!authors.length && (
        <div className="dict-chips">
          <button className={`dict-chip ${who ? '' : 'on'}`} onClick={() => setWho('')}>
            Усі автори
          </button>
          {authors.map(([a, n]) => (
            <button key={a} className={`dict-chip ${who === a ? 'on' : ''}`} onClick={() => setWho(who === a ? '' : a)}>
              {a} <span className="faint">{n}</span>
            </button>
          ))}
        </div>
      )}
      {pick && <div className="quote-pick">{card(pick, true)}</div>}
      <p className="faint small">{list.length === all.length ? `Цитат: ${all.length}` : `Знайдено ${list.length} з ${all.length}`}</p>
      <div className="quote-list">{list.slice(0, 200).map((x) => card(x))}</div>
    </div>
  )
}
