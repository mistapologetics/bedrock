import { useMemo, useState } from 'react'
import { CornerDownLeft, FilePlus, FileText, PenTool } from 'lucide-react'
import { isDrawing, stem } from './md'
import { mineralOf, mineralStyle } from './strata'
import { dirName } from './vault'
import { Kbd, Modal } from './ui'

export type Command = { id: string; label: string; icon: React.ReactNode; keys?: string; run(): void }

type Row = { key: string; group: string; label: string; hint?: string; icon: React.ReactNode; keys?: string; style?: React.CSSProperties; run(): void }

// Палітра команд: одне вікно для пошуку нотаток і всіх дій.
export function Palette({ files, recent, commands, onOpen, onCreate, onClose }: { files: string[]; recent: string[]; commands: Command[]; onOpen(p: string): void; onCreate(name: string): void; onClose(): void }) {
  const [q, setQ] = useState('')
  const [sel, setSel] = useState(0)

  const rows = useMemo(() => {
    const s = q.trim().toLowerCase()
    const fileRow = (p: string): Row => ({
      key: p,
      group: 'Нотатки',
      label: stem(p),
      hint: dirName(p),
      icon: isDrawing(p) ? <PenTool size={16} /> : <FileText size={16} />,
      style: mineralStyle(mineralOf(p)),
      run: () => onOpen(p),
    })
    const cmdRow = (c: Command): Row => ({ key: 'cmd:' + c.id, group: 'Дії', label: c.label, icon: c.icon, keys: c.keys, run: c.run })
    if (!s) return [...recent.slice(0, 6).map((p) => ({ ...fileRow(p), group: 'Нещодавні' })), ...commands.map(cmdRow)]
    const found = files
      .filter((p) => p.toLowerCase().includes(s))
      .sort((a, b) => Number(!stem(a).toLowerCase().startsWith(s)) - Number(!stem(b).toLowerCase().startsWith(s)))
      .slice(0, 30)
      .map(fileRow)
    const out = [...found, ...commands.filter((c) => c.label.toLowerCase().includes(s)).map(cmdRow)]
    if (!files.some((p) => stem(p).toLowerCase() === s)) out.push({ key: 'new', group: 'Створити', label: `Нова нотатка «${q.trim()}»`, icon: <FilePlus size={16} />, run: () => onCreate(q.trim()) })
    return out
  }, [q, files, recent, commands, onOpen, onCreate])

  const pick = (r?: Row) => r && (onClose(), r.run())

  return (
    <Modal onClose={onClose} wide>
      <div className="palette">
        <input
          className="palette-input"
          autoFocus
          placeholder="Знайти нотатку або дію…"
          value={q}
          onChange={(e) => (setQ(e.target.value), setSel(0))}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') (e.preventDefault(), setSel((s) => Math.min(s + 1, rows.length - 1)))
            if (e.key === 'ArrowUp') (e.preventDefault(), setSel((s) => Math.max(s - 1, 0)))
            if (e.key === 'Enter') pick(rows[sel])
          }}
        />
        <div className="palette-list">
          {rows.map((r, i) => (
            <div key={r.key}>
              {(i === 0 || rows[i - 1].group !== r.group) && <div className="palette-group">{r.group}</div>}
              <button className={`palette-row ${i === sel ? 'on' : ''}`} style={r.style} onMouseMove={() => setSel(i)} onClick={() => pick(r)}>
                <span className="palette-icon">{r.icon}</span>
                <span className="palette-label">{r.label}</span>
                {r.hint && <span className="palette-hint">{r.hint}</span>}
                {r.keys && <Kbd>{r.keys}</Kbd>}
                {i === sel && <CornerDownLeft size={14} className="palette-enter" />}
              </button>
            </div>
          ))}
          {!rows.length && <div className="palette-empty">Нічого не знайдено</div>}
        </div>
        <div className="palette-foot">
          <span>
            <Kbd>↑↓</Kbd> вибрати
          </span>
          <span>
            <Kbd>Enter</Kbd> відкрити
          </span>
          <span>
            <Kbd>Esc</Kbd> закрити
          </span>
        </div>
      </div>
    </Modal>
  )
}
