// Таблиці: нотатки з папки чи тегу як таблиця їхніх властивостей — з фільтром, сортуванням і правкою клітинок.
import { useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, Plus } from 'lucide-react'
import { isNote, setProp, splitFrontmatter, stem, tags } from '../md'
import { ATTACH_DIR } from '../data'
import type { ToolCtx } from './registry'

type Row = { path: string; name: string; props: Record<string, string> }

export default function Bases(c: ToolCtx) {
  const dirs = useMemo(() => [...new Set(c.files.filter(isNote).map((p) => p.split('/')[0]).filter((d, _i, _a) => d && d !== ATTACH_DIR))].filter((d) => c.files.some((f) => f.startsWith(d + '/'))).sort(), [c.files])
  const allTags = useMemo(() => {
    const n = new Map<string, number>()
    for (const [p, md] of c.index) if (isNote(p)) for (const t of tags(md)) n.set(t, (n.get(t) ?? 0) + 1)
    return [...n].sort((a, b) => b[1] - a[1]).slice(0, 30).map(([t]) => t)
  }, [c.index])
  const [src, setSrc] = useState<string>(() => (dirs[0] ? 'dir:' + dirs[0] : allTags[0] ? 'tag:' + allTags[0] : ''))
  const [q, setQ] = useState('')
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 }>({ key: 'name', dir: 1 })
  const [edit, setEdit] = useState<{ path: string; key: string } | null>(null)

  const rows = useMemo<Row[]>(() => {
    const [kind, v] = [src.slice(0, 3), src.slice(4)]
    const out: Row[] = []
    for (const [path, md] of c.index) {
      if (!isNote(path) || !md) continue
      if (kind === 'dir' ? !path.startsWith(v + '/') : !tags(md).includes(v)) continue
      const props: Record<string, string> = {}
      for (const p of splitFrontmatter(md).props) props[p.key] = p.value
      out.push({ path, name: stem(path), props })
    }
    return out
  }, [c.index, src])
  const cols = useMemo(() => {
    const n = new Map<string, number>()
    for (const r of rows) for (const k of Object.keys(r.props)) n.set(k, (n.get(k) ?? 0) + 1)
    return [...n].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k]) => k)
  }, [rows])
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase()
    const val = (r: Row, k: string) => (k === 'name' ? r.name : (r.props[k] ?? ''))
    return rows
      .filter((r) => !s || r.name.toLowerCase().includes(s) || Object.values(r.props).some((x) => x.toLowerCase().includes(s)))
      .sort((a, b) => sort.dir * val(a, sort.key).localeCompare(val(b, sort.key), 'uk', { numeric: true }))
  }, [rows, q, sort])

  const th = (key: string, label: string) => (
    <th key={key} onClick={() => setSort((s) => ({ key, dir: s.key === key && s.dir === 1 ? -1 : 1 }))}>
      {label} {sort.key === key && (sort.dir === 1 ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
    </th>
  )
  const save = async (r: Row, key: string, value: string) => {
    setEdit(null)
    if ((r.props[key] ?? '') === value) return
    await c.write(r.path, setProp(await c.read(r.path), key, value))
  }
  const add = async () => {
    const dir = src.startsWith('dir:') ? src.slice(4) : ''
    const name = prompt('Назва нового рядка (нотатки)')?.trim()
    if (!name) return
    const props = cols.map((k) => `${k}: `).join('\n')
    const tag = src.startsWith('tag:') ? `#${src.slice(4)}\n` : ''
    const path = `${dir ? dir + '/' : ''}${name.replace(/[\\/:*?"<>|]/g, ' ')}.md`
    await c.write(path, `${props ? `---\n${props}\n---\n\n` : ''}${tag}`)
  }

  if (!dirs.length && !allTags.length) return <div className="tool tool-empty"><b>Поки немає з чого будувати таблицю</b><p className="hint">Складіть нотатки в папку або позначте їх тегом #так — вони стануть рядками.</p></div>
  return (
    <div className="tool bases">
      <div className="tool-bar">
        <select className="input" value={src} onChange={(e) => setSrc(e.target.value)} aria-label="Джерело">
          <optgroup label="Папки">{dirs.map((d) => <option key={d} value={'dir:' + d}>{d}</option>)}</optgroup>
          <optgroup label="Теги">{allTags.map((t) => <option key={t} value={'tag:' + t}>#{t}</option>)}</optgroup>
        </select>
        <input className="input grow" value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Фільтр серед ${rows.length}`} />
        <button className="btn" onClick={() => void add()}><Plus size={16} /> Рядок</button>
      </div>
      <div className="table-wrap">
        <table className="base-table">
          <thead><tr>{th('name', 'Назва')}{cols.map((k) => th(k, k))}</tr></thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.path}>
                <td><button className="linkish" onClick={() => c.open(r.path)}>{r.name}</button></td>
                {cols.map((k) => (
                  <td key={k} onDoubleClick={() => setEdit({ path: r.path, key: k })}>
                    {edit?.path === r.path && edit.key === k ? (
                      <input className="input" autoFocus defaultValue={r.props[k] ?? ''} onBlur={(e) => void save(r, k, e.target.value)} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
                    ) : (r.props[k] ?? '')}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="faint small">Двічі клацніть клітинку, щоб змінити властивість прямо в нотатці.</p>
    </div>
  )
}
