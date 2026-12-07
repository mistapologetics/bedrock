// Збірка в PDF: кілька нотаток (папка, тег або вибрані вручну) — одним документом із титульною
// сторінкою й змістом. Друкується через вікно друку браузера, де є «Зберегти як PDF».
import { useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, Printer } from 'lucide-react'
import { resolveImage } from '../attach'
import { isNote, splitFrontmatter, stem, tags } from '../md'
import { dirName } from '../vault'
import type { ToolCtx } from './registry'

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** Небагато markdown → HTML для друку: заголовки, абзаци, списки, завдання, цитати, код, таблиці, картинки. */
async function toHtml(md: string, img: (src: string) => Promise<string>, title = '') {
  const inline = async (s: string) => {
    const pics: string[] = []
    for (const m of s.matchAll(/!\[([^\]]*)\]\(([^)]+)\)|!\[\[([^\]|]+)(?:\|[^\]]*)?\]\]/g)) pics.push(await img((m[2] ?? m[3]).trim()))
    let i = 0
    return esc(s)
      .replace(/!\[([^\]]*)\]\(([^)]+)\)|!\[\[([^\]|]+)(?:\|[^\]]*)?\]\]/g, () => `<img src="${pics[i++]}" alt="">`)
      .replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, a: string, b?: string) => `<i>${b ?? a}</i>`)
      .replace(/\[([^\]]+)\]\((https?:[^)]+)\)/g, '<a href="$2">$1</a>')
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*|__([^_]+)__/g, (_, a?: string, b?: string) => `<b>${a ?? b}</b>`)
      .replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<i>$2</i>')
      .replace(/==([^=]+)==/g, '<mark>$1</mark>')
      .replace(/&lt;(\/?)(mark|sup|sub|u)(\s[^&]*)?&gt;/g, '<$1$2>')
      .replace(/~~([^~]+)~~/g, '<s>$1</s>')
      .replace(/\s*📅\s*(\d{4}-\d{2}-\d{2})/gu, ' <small>($1)</small>')
  }
  const lines = splitFrontmatter(md).body.split('\n')
  const out: string[] = []
  for (let i = 0; i < lines.length; ) {
    const l = lines[i]
    if (/^\s*```/.test(l)) {
      const buf: string[] = []
      for (i++; i < lines.length && !/^\s*```/.test(lines[i]); i++) buf.push(lines[i])
      i++
      out.push(`<pre>${esc(buf.join('\n'))}</pre>`)
      continue
    }
    const h = /^(#{1,6})\s+(.+)$/.exec(l)
    if (h) {
      // «# Назва нотатки» на початку — вже є заголовком статті
      if (!out.length && h[1].length === 1 && h[2].trim() === title) {
        i++
        continue
      }
      const n = Math.min(6, h[1].length + 1)
      out.push(`<h${n}>${await inline(h[2])}</h${n}>`)
      i++
      continue
    }
    if (/^\s*>/.test(l)) {
      const buf: string[] = []
      while (i < lines.length && /^\s*>/.test(lines[i])) buf.push(lines[i++].replace(/^\s*>\s?/, '').replace(/^\[![^\]]+\]\s*/, ''))
      out.push(`<blockquote>${(await Promise.all(buf.filter(Boolean).map(inline))).join('<br>')}</blockquote>`)
      continue
    }
    if (/^\s*([-*+]|\d+[.)])\s+/.test(l)) {
      const ordered = /^\s*\d/.test(l)
      const items: string[] = []
      while (i < lines.length && /^\s*([-*+]|\d+[.)])\s+/.test(lines[i])) {
        const raw = lines[i++]
        const depth = Math.floor(/^\s*/.exec(raw)![0].replace(/\t/g, '    ').length / 2)
        const t = raw.replace(/^\s*([-*+]|\d+[.)])\s+/, '')
        const task = /^\[( |x|X)\]\s+/.exec(t)
        items.push(`<li style="margin-left:${depth * 1.2}em">${task ? (task[1] === ' ' ? '☐ ' : '☑ ') : ''}${await inline(task ? t.slice(task[0].length) : t)}</li>`)
      }
      out.push(`<${ordered ? 'ol' : 'ul'}>${items.join('')}</${ordered ? 'ol' : 'ul'}>`)
      continue
    }
    if (/^\s*\|.*\|\s*$/.test(l)) {
      const rows: string[][] = []
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) {
        const r = lines[i++].trim().slice(1, -1).split('|').map((x) => x.trim())
        if (!r.every((x) => /^:?-{2,}:?$/.test(x))) rows.push(r)
      }
      const cells = await Promise.all(rows.map((r) => Promise.all(r.map(inline))))
      out.push(`<table>${cells.map((r, j) => `<tr>${r.map((x) => (j ? `<td>${x}</td>` : `<th>${x}</th>`)).join('')}</tr>`).join('')}</table>`)
      continue
    }
    if (/^\s*(---|\*\*\*)\s*$/.test(l)) {
      out.push('<hr>')
      i++
      continue
    }
    if (!l.trim()) {
      i++
      continue
    }
    const buf: string[] = []
    while (i < lines.length && lines[i].trim() && !/^(#{1,6}\s|\s*>|\s*([-*+]|\d+[.)])\s+|\s*```|\s*\|)/.test(lines[i])) buf.push(lines[i++])
    out.push(`<p>${(await Promise.all(buf.map(inline))).join('<br>')}</p>`)
  }
  return out.join('\n')
}

const CSS = `
@page { margin: 18mm 16mm; }
body { font: 11.5pt/1.55 'Literata', Georgia, 'Times New Roman', serif; color: #111; margin: 0; }
.title { height: 92vh; display: flex; flex-direction: column; justify-content: center; text-align: center; page-break-after: always; }
.title h1 { font-size: 30pt; margin: 0 0 12pt; }
.title p { color: #555; margin: 4pt 0; }
.toc { page-break-after: always; }
.toc h2 { font-size: 18pt; }
.toc ol { line-height: 1.9; }
article { page-break-before: always; }
article.flow { page-break-before: auto; margin-top: 28pt; }
article > h1 { font-size: 20pt; border-bottom: 1px solid #ccc; padding-bottom: 6pt; }
h2 { font-size: 15pt; } h3 { font-size: 13pt; } h4, h5, h6 { font-size: 12pt; }
h2, h3, h4 { page-break-after: avoid; }
blockquote { margin: 8pt 0; padding: 4pt 12pt; border-left: 3px solid #999; color: #333; font-style: italic; }
pre { background: #f4f4f4; padding: 8pt; white-space: pre-wrap; font-size: 9.5pt; }
code { font-size: 0.92em; }
img { max-width: 100%; max-height: 80vh; display: block; margin: 8pt auto; page-break-inside: avoid; }
table { border-collapse: collapse; margin: 8pt 0; } td, th { border: 1px solid #bbb; padding: 3pt 7pt; text-align: left; }
ul, ol { padding-left: 1.4em; } li { margin: 2pt 0; list-style-position: outside; }
mark { background: #fff1a8; }
`

export default function Booklet(c: ToolCtx) {
  const notes = useMemo(() => c.files.filter(isNote), [c.files])
  const dirs = useMemo(() => [...new Set(notes.map(dirName))].filter(Boolean).sort((a, b) => a.localeCompare(b, 'uk')), [notes])
  const allTags = useMemo(() => {
    const s = new Set<string>()
    for (const n of notes) for (const t of tags(c.index.get(n) ?? '')) s.add(t)
    return [...s].sort((a, b) => a.localeCompare(b, 'uk'))
  }, [notes, c.index])
  const [src, setSrc] = useState(() => (c.note ? 'dir:' + dirName(c.note) : dirs[0] ? 'dir:' + dirs[0] : ''))
  const [order, setOrder] = useState<string[] | null>(null)
  const [off, setOff] = useState<Set<string>>(new Set())
  const [title, setTitle] = useState('')
  const [author, setAuthor] = useState('')
  const [toc, setToc] = useState(true)
  const [pageEach, setPageEach] = useState(true)
  const [busy, setBusy] = useState(false)

  const picked = useMemo(() => {
    const [kind, val] = [src.slice(0, src.indexOf(':')), src.slice(src.indexOf(':') + 1)]
    const list = kind === 'dir' ? notes.filter((n) => dirName(n) === val) : kind === 'tag' ? notes.filter((n) => tags(c.index.get(n) ?? '').includes(val)) : []
    return list.sort((a, b) => stem(a).localeCompare(stem(b), 'uk', { numeric: true }))
  }, [src, notes, c.index])
  const list = order ?? picked
  const chosen = list.filter((n) => !off.has(n))
  const defTitle = src.startsWith('dir:') ? src.slice(4).split('/').pop()! : src.startsWith('tag:') ? '#' + src.slice(4) : 'Збірка'

  const pick = (v: string) => (setSrc(v), setOrder(null), setOff(new Set()))
  const move = (i: number, d: -1 | 1) => {
    const l = [...list]
    const j = i + d
    if (j < 0 || j >= l.length) return
    ;[l[i], l[j]] = [l[j], l[i]]
    setOrder(l)
  }

  const print = async () => {
    if (!chosen.length) return
    setBusy(true)
    try {
      const parts: string[] = []
      const t = esc(title.trim() || defTitle)
      parts.push(`<section class="title"><h1>${t}</h1>${author.trim() ? `<p>${esc(author.trim())}</p>` : ''}<p>${new Date().toLocaleDateString('uk-UA', { day: 'numeric', month: 'long', year: 'numeric' })}</p></section>`)
      if (toc) parts.push(`<section class="toc"><h2>Зміст</h2><ol>${chosen.map((n) => `<li>${esc(stem(n))}</li>`).join('')}</ol></section>`)
      for (const [i, n] of chosen.entries()) {
        const md = c.index.get(n) ?? (await c.read(n))
        const body = await toHtml(md, (s) => Promise.resolve(resolveImage(c.vault, s, n)).catch(() => s), stem(n))
        parts.push(`<article class="${pageEach || i === 0 ? '' : 'flow'}"><h1>${esc(stem(n))}</h1>${body}</article>`)
      }
      const frame = document.createElement('iframe')
      frame.style.cssText = 'position:fixed;width:0;height:0;border:0;right:0;bottom:0'
      document.body.append(frame)
      const doc = frame.contentDocument!
      doc.open()
      doc.write(`<!doctype html><html lang="uk"><head><meta charset="utf-8"><title>${t}</title><style>${CSS}</style></head><body>${parts.join('\n')}</body></html>`)
      doc.close()
      await Promise.all([...doc.images].map((im) => (im.complete ? null : new Promise((ok) => ((im.onload = ok), (im.onerror = ok))))))
      await new Promise((ok) => setTimeout(ok, 150))
      frame.contentWindow!.focus()
      frame.contentWindow!.print()
      setTimeout(() => frame.remove(), 60_000)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="tool booklet">
      <div className="tool-bar">
        <select className="input grow" value={src} onChange={(e) => pick(e.target.value)} aria-label="Що друкувати">
          <optgroup label="Папка">
            {dirs.map((d) => (
              <option key={d} value={'dir:' + d}>
                {d}
              </option>
            ))}
          </optgroup>
          {!!allTags.length && (
            <optgroup label="Тег">
              {allTags.map((t) => (
                <option key={t} value={'tag:' + t}>
                  #{t}
                </option>
              ))}
            </optgroup>
          )}
        </select>
      </div>
      <div className="sermon-grid">
        <label>
          <span>Назва збірки</span>
          <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={defTitle} />
        </label>
        <label>
          <span>Автор (необов’язково)</span>
          <input className="input" value={author} onChange={(e) => setAuthor(e.target.value)} />
        </label>
      </div>
      <div className="tool-bar">
        <label className="check">
          <input type="checkbox" checked={toc} onChange={(e) => setToc(e.target.checked)} /> Зміст
        </label>
        <label className="check">
          <input type="checkbox" checked={pageEach} onChange={(e) => setPageEach(e.target.checked)} /> Кожна нотатка з нової сторінки
        </label>
      </div>
      {!list.length ? (
        <p className="hint">Тут немає нотаток.</p>
      ) : (
        <ol className="booklet-list">
          {list.map((n, i) => (
            <li key={n} className={off.has(n) ? 'off' : ''}>
              <label>
                <input type="checkbox" checked={!off.has(n)} onChange={() => setOff((s) => (s.has(n) ? new Set([...s].filter((x) => x !== n)) : new Set([...s, n])))} />
                <span>{stem(n)}</span>
              </label>
              <button className="icon" title="Вище" onClick={() => move(i, -1)} disabled={!i}>
                <ArrowUp size={15} />
              </button>
              <button className="icon" title="Нижче" onClick={() => move(i, 1)} disabled={i === list.length - 1}>
                <ArrowDown size={15} />
              </button>
            </li>
          ))}
        </ol>
      )}
      <div className="sermon-foot">
        <span className="faint small">Нотаток: {chosen.length}. У вікні друку виберіть «Зберегти як PDF».</span>
        <button className="btn primary" onClick={() => void print()} disabled={busy || !chosen.length}>
          <Printer size={16} /> {busy ? 'Готую…' : 'Друк або PDF'}
        </button>
      </div>
    </div>
  )
}
