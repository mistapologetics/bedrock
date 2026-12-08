import { useMemo, useState } from 'react'
import { CornerDownLeft, FilePlus, FileText, Folder, Hash, PenTool, LayoutDashboard, Search as SearchIcon } from 'lucide-react'
import { isCanvas, isDrawing, snippet, stem, tags } from './md'
import { mineralOf, mineralStyle } from './strata'
import { dirName } from './vault'
import { Kbd, Sheet } from './ui'

export type Command = { id: string; label: string; icon: React.ReactNode; keys?: string; group?: string; hint?: string; run(): void }

// Уривок без розмітки markdown — читається як звичайний текст
const plain = (t: string) => t.replace(/\[\[([^\]|]*)(\|[^\]]*)?\]\]/g, '$1').replace(/[*_`>#]+/g, '').replace(/^\s*[-+]\s+/, '').replace(/\s+/g, ' ')

type Row = { key: string; group: string; label: string; hint?: string; icon: React.ReactNode; keys?: string; style?: React.CSSProperties; run(): void }

type Props = {
  files: string[]
  dirs: string[]
  onDir(d: string): void
  index: Map<string, string>
  recent: string[]
  commands: Command[]
  initial?: string
  onOpen(p: string): void
  onCreate(name: string): void
  onClose(): void
}

// Один пошук для всього: назви, текст нотаток, #теги, дії й «створити нову».
export function Search({ files, dirs, onDir, index, recent, commands, initial = '', onOpen, onCreate, onClose }: Props) {
  const [q, setQ] = useState(initial)
  const [sel, setSel] = useState(0)

  const rows = useMemo(() => {
    const s = q.trim().toLowerCase()
    const fileRow = (p: string, group = 'Нотатки', hint = dirName(p)): Row => ({
      key: group + p,
      group,
      label: stem(p),
      hint,
      icon: isDrawing(p) ? <PenTool size={17} /> : isCanvas(p) ? <LayoutDashboard size={17} /> : <FileText size={17} />,
      style: mineralStyle(mineralOf(p)),
      run: () => onOpen(p),
    })
    const cmdRow = (c: Command): Row => ({ key: 'cmd:' + c.id, group: c.group ?? 'Дії', label: c.label, hint: c.hint, icon: c.icon, keys: c.keys, run: c.run })
    if (!s) return [...recent.slice(0, 6).map((p) => fileRow(p, 'Нещодавні')), ...commands.map(cmdRow)]

    if (s.startsWith('#')) {
      const tag = s.slice(1)
      const all = new Map<string, number>()
      for (const t of index.values()) for (const x of tags(t)) all.set(x, (all.get(x) ?? 0) + 1)
      const tagRows: Row[] = [...all]
        .filter(([t]) => t.toLowerCase().startsWith(tag) && t.toLowerCase() !== tag)
        .slice(0, 8)
        .map(([t, n]) => ({ key: 'tag:' + t, group: 'Теги', label: '#' + t, hint: String(n), icon: <Hash size={17} />, run: () => setQ('#' + t) }))
      const notes = [...index].filter(([, t]) => tags(t).some((x) => x.toLowerCase() === tag)).map(([p]) => fileRow(p, `Нотатки з #${tag}`))
      return [...tagRows, ...notes]
    }

    const byName = files
      .filter((p) => stem(p).toLowerCase().includes(s))
      .sort((a, b) => Number(!stem(a).toLowerCase().startsWith(s)) - Number(!stem(b).toLowerCase().startsWith(s)))
      .slice(0, 20)
    const named = new Set(byName)
    const byText = s.length < 2 ? [] : [...index].filter(([p, t]) => !named.has(p) && t.toLowerCase().includes(s)).slice(0, 20)
    const folders: Row[] = dirs
      .filter((d) => d.split('/').pop()!.toLowerCase().includes(s))
      .slice(0, 6)
      .map((d) => ({ key: 'dir:' + d, group: 'Папки', label: d.split('/').pop()!, hint: dirName(d), icon: <Folder size={17} />, style: mineralStyle(mineralOf(d + '/')), run: () => onDir(d) }))
    // Команди й модулі, назва яких починається з набраного, — найперше («Щоденник» відкриває модуль, а не однойменну папку);
    // решта збігів серед команд — після нотаток.
    const starts = (c: Command) => c.label.toLowerCase().startsWith(s)
    const hit = commands.filter((c) => c.label.toLowerCase().includes(s))
    const out = [
      ...hit.filter(starts).map(cmdRow),
      ...byName.map((p) => fileRow(p)),
      ...folders,
      ...byText.map(([p, t]) => fileRow(p, 'У тексті', plain(snippet(t, s, 90)))),
      ...hit.filter((c) => !starts(c)).map(cmdRow),
    ]
    if (!files.some((p) => stem(p).toLowerCase() === s)) out.push({ key: 'new', group: 'Створити', label: `Нова нотатка «${q.trim()}»`, icon: <FilePlus size={17} />, run: () => onCreate(q.trim()) })
    return out
  }, [q, files, dirs, index, recent, commands, onOpen, onCreate, onDir])

  const pick = (r?: Row) => {
    if (!r) return
    if (!r.key.startsWith('tag:')) onClose()
    r.run()
  }

  return (
    <Sheet onClose={onClose} wide className="search-sheet">
      <label className="search-box">
        <SearchIcon size={19} />
        <input
          autoFocus
          enterKeyHint="go"
          placeholder="Шукати в нотатках, #тег або дія…"
          value={q}
          onChange={(e) => (setQ(e.target.value), setSel(0))}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') (e.preventDefault(), setSel((x) => Math.min(x + 1, rows.length - 1)))
            if (e.key === 'ArrowUp') (e.preventDefault(), setSel((x) => Math.max(x - 1, 0)))
            if (e.key === 'Enter') pick(rows[sel])
          }}
        />
        <Kbd>Esc</Kbd>
      </label>
      <div className="results">
        {rows.map((r, i) => (
          <div key={r.key}>
            {(i === 0 || rows[i - 1].group !== r.group) && <div className="results-group">{r.group}</div>}
            <button className={`result ${i === sel ? 'on' : ''}`} style={r.style} onMouseMove={() => setSel(i)} onClick={() => pick(r)}>
              <span className="result-icon">{r.icon}</span>
              <span className="result-text">
                <span className="result-label">{r.label}</span>
                {r.hint && <span className="result-hint">{r.hint}</span>}
              </span>
              {r.keys && <Kbd>{r.keys}</Kbd>}
              {i === sel && <CornerDownLeft size={14} className="result-enter" />}
            </button>
          </div>
        ))}
        {!rows.length && <div className="results-empty">Нічого не знайдено</div>}
      </div>
    </Sheet>
  )
}
