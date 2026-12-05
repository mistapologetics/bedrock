// Хронологія: нотатки з властивістю «дата» або «період» на шкалі часу, згруповані за століттями.
// Розуміє «1517», «2026-12-05», «-586», «586 до н.е.», «1500–1450 до н.е.», «30–33».
import { useMemo, useState } from 'react'
import { splitFrontmatter, stem } from '../md'
import { mineralOf, mineralStyle } from '../strata'
import type { ToolCtx } from './registry'

const KEYS = ['дата', 'період', 'date', 'period', 'рік', 'year']
const BC = /\s*(до\s*н\.?\s*е\.?|до\s*р\.?\s*х\.?|bc|bce)\s*$/i

function point(raw: string, bc: boolean): number | null {
  const s = raw.trim()
  const m = /^(-?\d{1,4})(?:-(\d{1,2})(?:-(\d{1,2}))?)?$/.exec(s)
  if (!m) return null
  let y = Number(m[1])
  if (bc && y > 0) y = -y
  return y + (m[2] ? (Number(m[2]) - 1) / 12 : 0) + (m[3] ? (Number(m[3]) - 1) / 365 : 0)
}

export function parseWhen(value: string): { from: number; to: number } | null {
  const v = value.trim()
  const bc = BC.test(v)
  const body = v.replace(BC, '').replace(/\s*(рр?\.|рік|роки)?\s*(н\.?\s*е\.?)?\s*$/i, '')
  const range = /^(.+?)\s*(?:[–—]|\s-\s|(?<=\d)-(?=\d{3,4}$))\s*(.+)$/.exec(body)
  if (range && !/^\d{4}-\d{1,2}(-\d{1,2})?$/.test(body)) {
    const a = point(range[1], bc)
    const b = point(range[2], bc)
    if (a !== null && b !== null) return { from: Math.min(a, b), to: Math.max(a, b) }
  }
  const p = point(body, bc)
  return p === null ? null : { from: p, to: p }
}

const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII', 'XIV', 'XV', 'XVI', 'XVII', 'XVIII', 'XIX', 'XX', 'XXI', 'XXII']
const century = (y: number) => {
  const yr = Math.floor(y)
  if (yr > 0) return { key: Math.ceil(yr / 100), name: `${ROMAN[Math.ceil(yr / 100)] ?? Math.ceil(yr / 100)} століття` }
  const c = Math.ceil(Math.max(1, -yr) / 100)
  return { key: -c, name: `${ROMAN[c] ?? c} століття до н.е.` }
}

type Item = { path: string; label: string; from: number; to: number; text: string }

export default function Timeline(c: ToolCtx) {
  const [q, setQ] = useState('')
  const [dir, setDir] = useState('')
  const items = useMemo(() => {
    const out: Item[] = []
    for (const [path, md] of c.index) {
      if (!md.startsWith('---')) continue
      const { props, body } = splitFrontmatter(md)
      const p = props.find((x) => KEYS.includes(x.key.toLowerCase()))
      const w = p && parseWhen(p.value)
      if (!p || !w) continue
      const text = body.replace(/^#.*$/gm, '').replace(/[*_`>#[\]]/g, '').replace(/\s+/g, ' ').trim().slice(0, 140)
      out.push({ path, label: p.value.trim(), ...w, text })
    }
    return out.sort((a, b) => a.from - b.from || a.to - b.to)
  }, [c.index])
  const dirs = useMemo(() => [...new Set(items.map((i) => i.path.split('/')[0]).filter((d, _, all) => all.length > 1 && !d.endsWith('.md')))], [items])
  const shown = items.filter((i) => (!dir || i.path.startsWith(dir + '/')) && (!q || (stem(i.path) + ' ' + i.text).toLowerCase().includes(q.toLowerCase())))
  const span = shown.length ? Math.max(1, shown[shown.length - 1].to - shown[0].from) : 1

  if (!items.length)
    return (
      <div className="tool-empty">
        <b>На шкалі ще порожньо</b>
        <p className="hint">
          Додайте нотатці властивість <code>дата: 1517</code>, <code>дата: 586 до н.е.</code> чи <code>період: 1500–1450 до н.е.</code> — і вона з’явиться тут.
        </p>
      </div>
    )

  let last: number | null = null
  return (
    <div className="tool timeline">
      <div className="tool-bar">
        <input className="input" type="search" placeholder="Шукати на шкалі" value={q} onChange={(e) => setQ(e.target.value)} />
        {dirs.length > 1 && (
          <select className="input" value={dir} onChange={(e) => setDir(e.target.value)}>
            <option value="">Усі папки</option>
            {dirs.map((d) => (
              <option key={d}>{d}</option>
            ))}
          </select>
        )}
      </div>
      <ol className="tl">
        {shown.map((i) => {
          const cent = century(i.from)
          const head = cent.key !== last
          last = cent.key
          return (
            <li key={i.path} className={head ? 'tl-first' : ''}>
              {head && <h4 className="tl-cent">{cent.name}</h4>}
              <button className="tl-item" style={mineralStyle(mineralOf(i.path))} onClick={() => c.open(i.path)}>
                <span className="tl-when">{i.label}</span>
                <b>{stem(i.path)}</b>
                {i.text && <span className="tl-text">{i.text}</span>}
                {i.to > i.from && <i className="tl-span" style={{ width: `${Math.max(4, Math.min(100, ((i.to - i.from) / span) * 100))}%` }} />}
              </button>
            </li>
          )
        })}
      </ol>
    </div>
  )
}
