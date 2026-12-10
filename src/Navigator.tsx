import { useLayoutEffect, useRef, useState } from 'react'
import { ChevronRight, Ellipsis, FileText, Folder, Image, Pin, PinOff, Plus, PenTool, Trash2, LayoutDashboard } from 'lucide-react'
import { Swipe } from './ui'
import { isImage } from './attach'
import type { Entry } from './vault'
import { isCanvas, isDrawing, stem } from './md'
import { mineralOf, mineralStyle } from './strata'

type Props = {
  tree: Entry[]
  current: string | null
  pinned: boolean
  canPin: boolean
  onOpen(path: string): void
  onNew(dir: string): void
  onNewLayer(): void
  onMenu(path: string, isDir: boolean): void
  onMove(from: string, toDir: string): void
  onPin(): void
  pinnedNotes: string[]
  onPinNote(path: string): void
  onDelete(path: string): void
}

const OPEN_KEY = 'bedrock.open-dirs'
// «Без пласту» за замовчуванням розгорнуте, тож у збереженому наборі запам'ятовуємо саме згорнутість
const LOOSE_CLOSED = '::loose-closed'
const loadOpen = () => new Set<string>(JSON.parse(localStorage.getItem(OPEN_KEY) ?? '[]'))
export const countFiles = (e: Entry): number => (e.kind === 'file' ? 1 : (e.children ?? []).reduce((n, c) => n + countFiles(c), 0))

/** Розгорнути папку (і всі батьківські) — щоб відкрита нотатка була видна в навігаторі. */
export function revealInNav(path: string) {
  const open = loadOpen()
  const parts = path.split('/')
  for (let i = 1; i < parts.length; i++) open.add(parts.slice(0, i).join('/'))
  localStorage.setItem(OPEN_KEY, JSON.stringify([...open]))
}

// Навігатор: кожен пласт (папка верхнього рівня) — окремий блок свого кольору.
let savedScroll = 0 // де прогорнули список — щоб після повернення в бокове меню не кидало нагору
export function Navigator(p: Props) {
  const [open, setOpen] = useState(loadOpen)
  const list = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (list.current) list.current.scrollTop = savedScroll
  }, [])
  const [drop, setDrop] = useState<string | null>(null)

  const toggle = (path: string) => {
    const next = new Set(open)
    if (next.has(path)) next.delete(path)
    else next.add(path)
    localStorage.setItem(OPEN_KEY, JSON.stringify([...next]))
    setOpen(next)
  }

  const dropProps = (dir: string) => ({
    onDragOver: (e: React.DragEvent) => {
      if (!e.dataTransfer.types.includes('bedrock/path')) return
      e.preventDefault()
      e.stopPropagation()
      setDrop(dir)
    },
    onDragLeave: () => setDrop((t) => (t === dir ? null : t)),
    onDrop: (e: React.DragEvent) => {
      e.preventDefault()
      e.stopPropagation()
      setDrop(null)
      const from = e.dataTransfer.getData('bedrock/path')
      if (from && from !== dir && !dir.startsWith(from + '/')) p.onMove(from, dir)
    },
  })

  const row = (e: Entry, depth: number) => {
    const isDir = e.kind === 'dir'
    const isOpen = open.has(e.path)
    const body = (
        <div
          className={`nrow ${!isDir && p.current === e.path ? 'on' : ''} ${drop === e.path ? 'drop' : ''}`}
          style={{ paddingLeft: 10 + depth * 18 }}
          draggable
          onDragStart={(ev) => ev.dataTransfer.setData('bedrock/path', e.path)}
          {...(isDir ? dropProps(e.path) : {})}
        >
          <button className="nrow-main" data-open={isDir ? undefined : e.path} onClick={() => (isDir ? toggle(e.path) : p.onOpen(e.path))} title={e.path}>
            {isDir ? <ChevronRight size={14} className={`chev ${isOpen ? 'open' : ''}`} /> : isDrawing(e.path) ? <PenTool size={15} className="ficon" /> : isCanvas(e.path) ? <LayoutDashboard size={15} className="ficon" /> : isImage(e.path) ? <Image size={15} className="ficon" /> : <FileText size={15} className="ficon" />}
            {isDir && <Folder size={15} className="ficon tinted" />}
            <span className="nrow-name">{isDir ? e.name : stem(e.name)}</span>
            {isDir && <span className="nrow-count">{countFiles(e)}</span>}
            {!isDir && p.pinnedNotes.includes(e.path) && <Pin size={12} className="nrow-pin" />}
          </button>
          {isDir && (
            <button className="nrow-act" aria-label={`Нова нотатка в «${e.name}»`} onClick={() => p.onNew(e.path)}>
              <Plus size={15} />
            </button>
          )}
          <button className="nrow-act" aria-label="Дії" onClick={() => p.onMenu(e.path, isDir)}>
            <Ellipsis size={16} />
          </button>
        </div>
    )
    const pinnedHere = p.pinnedNotes.includes(e.path)
    return (
      <div key={e.path}>
        {isDir ? (
          body
        ) : (
          <Swipe
            left={{ label: 'У кошик', icon: <Trash2 size={17} />, run: () => p.onDelete(e.path) }}
            right={{ label: pinnedHere ? 'Відкріпити' : 'Закріпити', icon: pinnedHere ? <PinOff size={17} /> : <Pin size={17} />, run: () => p.onPinNote(e.path) }}
          >
            {body}
          </Swipe>
        )}
        {isDir && isOpen && <div className="nrow-kids">{e.children?.length ? e.children.map((c) => row(c, depth + 1)) : <div className="nempty" style={{ paddingLeft: 40 + depth * 18 }}>порожньо</div>}</div>}
      </div>
    )
  }

  const layers = p.tree.filter((e) => e.kind === 'dir')
  const loose = p.tree.filter((e) => e.kind === 'file')

  return (
    <div className="nav">
      <div className="nav-head">
        <h3>Пласти</h3>
        <button className="icon" title="Новий пласт" onClick={p.onNewLayer}>
          <Plus size={18} />
        </button>
        {p.canPin && (
          <button className="icon" title={p.pinned ? 'Відкріпити' : 'Закріпити збоку'} onClick={p.onPin}>
            {p.pinned ? <PinOff size={16} /> : <Pin size={16} />}
          </button>
        )}
      </div>
      <div ref={list} onScroll={(e) => (savedScroll = e.currentTarget.scrollTop)} className={`nav-list ${drop === '' ? 'drop' : ''}`} {...dropProps('')}>
        {layers.map((l) => {
          const isOpen = open.has(l.path)
          return (
            <section key={l.path} className={`nlayer ${isOpen ? 'open' : ''} ${drop === l.path ? 'drop' : ''}`} style={mineralStyle(mineralOf(l.path + '/'))} {...dropProps(l.path)}>
              <div className="nlayer-head" draggable onDragStart={(ev) => ev.dataTransfer.setData('bedrock/path', l.path)}>
                <button className="nlayer-main" onClick={() => toggle(l.path)}>
                  <span className="nlayer-band" />
                  <span className="nlayer-name">{l.name}</span>
                  <span className="nrow-count">{countFiles(l)}</span>
                  <ChevronRight size={15} className={`chev ${isOpen ? 'open' : ''}`} />
                </button>
                <button className="nrow-act" aria-label={`Нова нотатка в «${l.name}»`} onClick={() => p.onNew(l.path)}>
                  <Plus size={15} />
                </button>
                <button className="nrow-act" aria-label="Дії з пластом" onClick={() => p.onMenu(l.path, true)}>
                  <Ellipsis size={16} />
                </button>
              </div>
              {isOpen && <div className="nlayer-body">{l.children?.length ? l.children.map((c) => row(c, 0)) : <div className="nempty">Поки порожньо</div>}</div>}
            </section>
          )
        })}
        {loose.length > 0 && (
          <section className={`nlayer loose ${!open.has(LOOSE_CLOSED) ? 'open' : ''}`} style={mineralStyle('granite')}>
            <div className="nlayer-head">
              <button className="nlayer-main" onClick={() => toggle(LOOSE_CLOSED)}>
                <span className="nlayer-band" />
                <span className="nlayer-name">Без пласту</span>
                <span className="nrow-count">{loose.length}</span>
                <ChevronRight size={15} className={`chev ${!open.has(LOOSE_CLOSED) ? 'open' : ''}`} />
              </button>
            </div>
            {!open.has(LOOSE_CLOSED) && <div className="nlayer-body">{loose.map((f) => row(f, 0))}</div>}
          </section>
        )}
        {!p.tree.length && <div className="nempty">Ще немає нотаток</div>}
      </div>
    </div>
  )
}
