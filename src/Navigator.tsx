import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Check, ChevronRight, Ellipsis, FileText, Folder, FolderInput, Image, ListChecks, Pin, PinOff, Plus, PenTool, Trash2, LayoutDashboard, X } from 'lucide-react'
import { plural, Swipe } from './ui'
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
  /** вибране: шляхи нотаток, тек і пластів (стан живе в застосунку, щоб пережити вікно «Перемістити») */
  selected: string[]
  onSelect(next: string[]): void
  onMoveMany(paths: string[], toDir: string): void
  onPickMove(): void
  onDeleteMany(): void
  onOpenNew(path: string): void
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

  // ---------- Вибір кількох ----------
  const sel = useMemo(() => new Set(p.selected), [p.selected])
  const [pick, setPick] = useState(false) // режим вибору, поки ще нічого не вибрано
  const selMode = pick || sel.size > 0
  const anchor = useRef<string | null>(null)
  const longFired = useRef(false)
  const press = useRef<{ t: number; x: number; y: number } | null>(null)
  const coarse = useRef(typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches)

  const visible = () => {
    const out: string[] = []
    const walk = (list: Entry[]) => {
      for (const e of list) {
        out.push(e.path)
        if (e.kind === 'dir' && open.has(e.path)) walk(e.children ?? [])
      }
    }
    for (const l of p.tree) if (l.kind === 'dir') (out.push(l.path), open.has(l.path) && walk(l.children ?? []))
    if (!open.has(LOOSE_CLOSED)) for (const f of p.tree) if (f.kind === 'file') out.push(f.path)
    return out
  }
  const toggleSel = (path: string) => {
    const next = new Set(sel)
    if (next.has(path)) next.delete(path)
    else next.add(path)
    anchor.current = path
    p.onSelect([...next])
  }
  const rangeSel = (path: string) => {
    const all = visible()
    const a = all.indexOf(anchor.current ?? '')
    const b = all.indexOf(path)
    if (a < 0 || b < 0) return toggleSel(path)
    const next = new Set(sel)
    for (const x of all.slice(Math.min(a, b), Math.max(a, b) + 1)) next.add(x)
    p.onSelect([...next])
  }
  const cancelSel = () => (setPick(false), p.onSelect([]))
  // Клік по рядку: з Shift — діапазон, з Ctrl/Cmd — додати чи прибрати; у режимі вибору файл просто вибирається
  const click = (e: React.MouseEvent, path: string, isDir: boolean) => {
    if (longFired.current) return void (longFired.current = false)
    if (e.shiftKey) return (e.preventDefault(), rangeSel(path))
    if (e.ctrlKey || e.metaKey) return (e.preventDefault(), toggleSel(path))
    if (selMode && !isDir) return toggleSel(path)
    if (isDir) toggle(path)
    else p.onOpen(path)
  }
  // Довге торкання (телефон) вмикає вибір; миша — Ctrl/Shift, або кнопка «Вибрати»
  const pressProps = (path: string) => ({
    onPointerDown: (e: React.PointerEvent) => {
      if (e.pointerType === 'mouse') return
      longFired.current = false
      clearTimeout(press.current?.t)
      press.current = {
        x: e.clientX,
        y: e.clientY,
        t: window.setTimeout(() => {
          longFired.current = true
          navigator.vibrate?.(12)
          toggleSel(path)
        }, 480),
      }
    },
    onPointerMove: (e: React.PointerEvent) => {
      const s = press.current
      if (s && Math.hypot(e.clientX - s.x, e.clientY - s.y) > 10) (clearTimeout(s.t), (press.current = null))
    },
    onPointerUp: () => (clearTimeout(press.current?.t), (press.current = null)),
    onPointerCancel: () => (clearTimeout(press.current?.t), (press.current = null)),
    onContextMenu: (e: React.MouseEvent) => {
      e.preventDefault()
      if (!coarse.current) p.onMenu(path, isDirPath(path))
    },
    onAuxClick: (e: React.MouseEvent) => {
      if (e.button === 1 && !isDirPath(path)) (e.preventDefault(), p.onOpenNew(path))
    },
  })
  const dirSet = useMemo(() => {
    const out = new Set<string>()
    const walk = (list: Entry[]) => list.forEach((e) => e.kind === 'dir' && (out.add(e.path), walk(e.children ?? [])))
    walk(p.tree)
    return out
  }, [p.tree])
  const isDirPath = (path: string) => dirSet.has(path)

  useEffect(() => {
    if (!selMode) return
    const key = (e: KeyboardEvent) => {
      if ((e.key !== 'Escape' && e.key !== 'Delete') || [...document.querySelectorAll('.sheet')].some((x) => !x.querySelector('.nav'))) return
      const t = e.target as HTMLElement | null
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return
      if (e.key === 'Delete') return void (sel.size && (e.preventDefault(), p.onDeleteMany()))
      e.stopImmediatePropagation() // Esc лише скасовує вибір, а не закриває панель
      cancelSel()
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  })

  // Тягнемо вибране все разом, а якщо рядок не вибраний — лише його
  const dragStart = (ev: React.DragEvent, path: string) => {
    const group = sel.has(path) && sel.size > 1 ? [...sel] : [path]
    ev.dataTransfer.effectAllowed = 'move'
    ev.dataTransfer.setData('bedrock/path', path)
    if (group.length > 1) {
      ev.dataTransfer.setData('bedrock/paths', JSON.stringify(group))
      const ghost = document.createElement('div')
      ghost.className = 'drag-ghost'
      ghost.textContent = `${group.length} ${plural(group.length, 'елемент', 'елементи', 'елементів')}`
      document.body.appendChild(ghost)
      ev.dataTransfer.setDragImage(ghost, 14, 14)
      setTimeout(() => ghost.remove(), 0)
    }
  }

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
      const many = e.dataTransfer.getData('bedrock/paths')
      if (many) return p.onMoveMany(JSON.parse(many) as string[], dir)
      const from = e.dataTransfer.getData('bedrock/path')
      if (from && from !== dir && !dir.startsWith(from + '/')) p.onMove(from, dir)
    },
  })

  const row = (e: Entry, depth: number) => {
    const isDir = e.kind === 'dir'
    const isOpen = open.has(e.path)
    const body = (
        <div
          className={`nrow ${!isDir && p.current === e.path ? 'on' : ''} ${drop === e.path ? 'drop' : ''} ${sel.has(e.path) ? 'sel' : ''}`}
          style={{ paddingLeft: 10 + depth * 18 }}
          draggable
          onDragStart={(ev) => dragStart(ev, e.path)}
          {...pressProps(e.path)}
          {...(isDir ? dropProps(e.path) : {})}
        >
          <button className="nrow-main" data-open={isDir ? undefined : e.path} onClick={(ev) => click(ev, e.path, isDir)} title={e.path}>
            {isDir ? <ChevronRight size={14} className={`chev ${isOpen ? 'open' : ''}`} /> : isDrawing(e.path) ? <PenTool size={15} className="ficon" /> : isCanvas(e.path) ? <LayoutDashboard size={15} className="ficon" /> : isImage(e.path) ? <Image size={15} className="ficon" /> : <FileText size={15} className="ficon" />}
            {isDir && <Folder size={15} className="ficon tinted" />}
            <span className="nrow-name">{isDir ? e.name : stem(e.name)}</span>
            {isDir && <span className="nrow-count">{countFiles(e)}</span>}
            {!isDir && p.pinnedNotes.includes(e.path) && <Pin size={12} className="nrow-pin" />}
          </button>
          {selMode ? (
            <SelBox on={sel.has(e.path)} name={isDir ? e.name : stem(e.name)} onClick={() => toggleSel(e.path)} />
          ) : (
            <>
              {isDir && (
                <button className="nrow-act" aria-label={`Нова нотатка в «${e.name}»`} onClick={() => p.onNew(e.path)}>
                  <Plus size={15} />
                </button>
              )}
              <button className="nrow-act" aria-label="Дії" onClick={() => p.onMenu(e.path, isDir)}>
                <Ellipsis size={16} />
              </button>
            </>
          )}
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
        <button className={`icon ${selMode ? 'on' : ''}`} title={selMode ? 'Вийти з вибору' : 'Вибрати кілька (Ctrl або Shift + клік)'} aria-label="Вибрати кілька" aria-pressed={selMode} onClick={() => (selMode ? cancelSel() : setPick(true))}>
          <ListChecks size={18} />
        </button>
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
              <div className={`nlayer-head ${sel.has(l.path) ? 'sel' : ''}`} draggable onDragStart={(ev) => dragStart(ev, l.path)} {...pressProps(l.path)}>
                <button className="nlayer-main" onClick={(ev) => click(ev, l.path, true)}>
                  <span className="nlayer-band" />
                  <span className="nlayer-name">{l.name}</span>
                  <span className="nrow-count">{countFiles(l)}</span>
                  <ChevronRight size={15} className={`chev ${isOpen ? 'open' : ''}`} />
                </button>
                {selMode ? (
                  <SelBox on={sel.has(l.path)} name={l.name} onClick={() => toggleSel(l.path)} />
                ) : (
                  <>
                    <button className="nrow-act" aria-label={`Нова нотатка в «${l.name}»`} onClick={() => p.onNew(l.path)}>
                      <Plus size={15} />
                    </button>
                    <button className="nrow-act" aria-label="Дії з пластом" onClick={() => p.onMenu(l.path, true)}>
                      <Ellipsis size={16} />
                    </button>
                  </>
                )}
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
      {selMode && (
        <div className="nsel-bar" role="toolbar" aria-label="Дії з вибраним">
          <div className="nsel-top">
            <b className="nsel-count">{sel.size ? `Вибрано ${sel.size}` : 'Торкніться, щоб вибрати'}</b>
            <button className="icon" aria-label="Скасувати вибір" title="Скасувати (Esc)" onClick={cancelSel}>
              <X size={17} />
            </button>
          </div>
          <div className="nsel-acts">
            <button disabled={!sel.size} onClick={p.onPickMove}>
              <FolderInput size={16} /> Перемістити
            </button>
            <button className="danger" disabled={!sel.size} onClick={p.onDeleteMany}>
              <Trash2 size={16} /> У кошик
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

function SelBox({ on, name, onClick }: { on: boolean; name: string; onClick(): void }) {
  return (
    <button className={`nsel ${on ? 'on' : ''}`} role="checkbox" aria-checked={on} aria-label={`Вибрати «${name}»`} onClick={onClick}>
      {on && <Check size={13} strokeWidth={3} />}
    </button>
  )
}
