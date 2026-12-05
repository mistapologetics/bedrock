import { useState } from 'react'
import { ChevronRight, FileText, Folder, Palette, Pencil, PenTool, Trash2 } from 'lucide-react'
import type { Entry } from './vault'
import { isDrawing, stem } from './md'
import { mineralOf, mineralStyle } from './strata'

type Props = {
  tree: Entry[]
  current: string | null
  selectedDir: string
  onOpen(path: string): void
  onSelectDir(path: string): void
  onRename(path: string): void
  onDelete(path: string): void
  onMove(from: string, toDir: string): void
  onRecolor(layer: string): void
}

const OPEN_KEY = 'bedrock.open-dirs'
const loadOpen = () => new Set<string>(JSON.parse(localStorage.getItem(OPEN_KEY) ?? '[]'))
const count = (e: Entry): number => (e.kind === 'file' ? 1 : (e.children ?? []).reduce((n, c) => n + count(c), 0))

// Іконка пласту: три смуги в кольорі мінералу.
const LayerIcon = () => (
  <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden className="layer-icon">
    <rect x="1" y="11" width="14" height="4" rx="1.2" fill="var(--m)" />
    <rect x="2.5" y="6.2" width="11" height="3.6" rx="1.1" fill="var(--m)" opacity=".6" />
    <rect x="4" y="1.6" width="8" height="3.4" rx="1" fill="var(--m)" opacity=".32" />
  </svg>
)

export function FileTree(p: Props) {
  const [open, setOpen] = useState(loadOpen)
  const [dropTarget, setDropTarget] = useState<string | null>(null)

  const toggle = (path: string, force?: boolean) => {
    const next = new Set(open)
    if (force ?? !next.has(path)) next.add(path)
    else next.delete(path)
    localStorage.setItem(OPEN_KEY, JSON.stringify([...next]))
    setOpen(next)
  }

  const dropProps = (dir: string) => ({
    onDragOver: (e: React.DragEvent) => {
      if (!e.dataTransfer.types.includes('bedrock/path')) return
      e.preventDefault()
      e.stopPropagation()
      setDropTarget(dir)
    },
    onDragLeave: () => setDropTarget((t) => (t === dir ? null : t)),
    onDrop: (e: React.DragEvent) => {
      e.preventDefault()
      e.stopPropagation()
      setDropTarget(null)
      const from = e.dataTransfer.getData('bedrock/path')
      if (from && from !== dir && !dir.startsWith(from + '/')) p.onMove(from, dir)
    },
  })

  const render = (list: Entry[], depth: number) =>
    list.map((e) => {
      const isOpen = open.has(e.path)
      const isDir = e.kind === 'dir'
      const active = isDir ? p.selectedDir === e.path : p.current === e.path
      const top = isDir && depth === 0
      return (
        <div key={e.path} className={top ? 'layer-group' : ''} style={mineralStyle(mineralOf(isDir ? e.path + '/' : e.path))}>
          <div
            className={`tree-row ${active ? 'active' : ''} ${dropTarget === e.path ? 'drop' : ''} ${top ? 'top' : ''}`}
            style={{ paddingLeft: 8 + depth * 16 }}
            draggable
            onDragStart={(ev) => ev.dataTransfer.setData('bedrock/path', e.path)}
            onClick={() => (isDir ? (toggle(e.path), p.onSelectDir(e.path)) : p.onOpen(e.path))}
            title={e.path}
            {...(isDir ? dropProps(e.path) : {})}
          >
            {isDir ? <ChevronRight size={13} className={`chev ${isOpen ? 'open' : ''}`} /> : <span className="chev-space" />}
            {top ? <LayerIcon /> : isDir ? <Folder size={15} className="tinted" /> : isDrawing(e.path) ? <PenTool size={15} /> : <FileText size={15} />}
            <span className="tree-name">{isDir ? e.name : stem(e.name)}</span>
            {isDir && <span className="tree-count">{count(e)}</span>}
            <span className="tree-actions">
              {top && (
                <button title="Змінити колір пласту" onClick={(ev) => (ev.stopPropagation(), p.onRecolor(e.path))}>
                  <Palette size={13} />
                </button>
              )}
              <button title="Перейменувати" onClick={(ev) => (ev.stopPropagation(), p.onRename(e.path))}>
                <Pencil size={13} />
              </button>
              <button title="Видалити" onClick={(ev) => (ev.stopPropagation(), p.onDelete(e.path))}>
                <Trash2 size={13} />
              </button>
            </span>
          </div>
          {isDir && isOpen && (
            <div className="tree-children">{e.children?.length ? render(e.children, depth + 1) : <div className="tree-empty" style={{ paddingLeft: 34 + depth * 16 }}>порожньо</div>}</div>
          )}
        </div>
      )
    })

  return (
    <div className={`tree ${dropTarget === '' ? 'drop' : ''}`} {...dropProps('')} onClick={(e) => e.target === e.currentTarget && p.onSelectDir('')}>
      {p.tree.length ? render(p.tree, 0) : <div className="tree-empty">Ще немає нотаток</div>}
    </div>
  )
}
