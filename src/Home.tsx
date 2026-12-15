import { useState } from 'react'
import { ArrowUp, Bell, Check, ListChecks, Pin, PinOff, Plus, Search, Trash2 } from 'lucide-react'
import { stem, tags } from './md'
import { mineralOf, mineralStyle } from './strata'
import { TEMPLATES, type Template } from './templates'
import type { Entry } from './vault'
import { countFiles } from './Navigator'
import { Kbd, Strata, Swipe } from './ui'
import { ATTACH_DIR } from './data'
import { dayKey, whenText, type Task } from './tasks'
import { SelBox, SelectionBar, usePress } from './Select'

type Props = {
  tree: Entry[]
  files: string[]
  index: Map<string, string>
  recent: string[]
  onOpen(p: string): void
  onSearch(q?: string): void
  onNew(dir: string, t?: Template): void
  onLayer(dir: string): void
  onStarter(): void
  onCapture(text: string): Promise<void>
  pinned: string[]
  tasks: Task[]
  onToggleTask(t: Task): void
  onPin(path: string): void
  onDelete(path: string): void
  selected: string[]
  onSelect(next: string[]): void
  onPickMove(): void
  onDeleteMany(): void
}

const greeting = () => {
  const h = new Date().getHours()
  return h < 5 ? 'Доброї ночі' : h < 12 ? 'Доброго ранку' : h < 18 ? 'Доброго дня' : 'Доброго вечора'
}
const deep = (e: Entry): string[] => (e.kind === 'file' ? [e.path] : (e.children ?? []).flatMap(deep))

// Огляд: швидкий запис, пласти, нещодавнє, теги, шаблони.
export function Home(p: Props) {
  const [text, setText] = useState('')

  // ---------- Вибір кількох: Ctrl/Cmd + клік, довге торкання або кнопка «Вибрати» ----------
  const [pick, setPick] = useState(false)
  const sel = new Set(p.selected)
  const selMode = pick || sel.size > 0
  const toggleSel = (path: string) => {
    const next = new Set(sel)
    if (next.has(path)) next.delete(path)
    else next.add(path)
    p.onSelect([...next])
  }
  const press = usePress(toggleSel)
  const click = (e: React.MouseEvent, path: string, open: () => void) => {
    if (press.fired.current) return void (press.fired.current = false)
    if (e.ctrlKey || e.metaKey || e.shiftKey) return (e.preventDefault(), toggleSel(path))
    if (selMode) return toggleSel(path)
    open()
  }
  const layers = p.tree.filter((e) => e.kind === 'dir' && e.name !== ATTACH_DIR)
  const date = new Date().toLocaleDateString('uk-UA', { weekday: 'long', day: 'numeric', month: 'long' })
  const pinned = p.pinned.filter((f) => p.files.includes(f))
  const recent = (p.recent.length ? p.recent : p.files.filter((f) => /\.(md|excalidraw)$/i.test(f))).filter((f) => !pinned.includes(f)).slice(0, 7)
  const endOfToday = new Date(dayKey() + 'T23:59:59').getTime()
  const today = p.tasks.filter((t) => !t.done && t.due <= endOfToday)
  const soon = p.tasks.filter((t) => !t.done && t.due > endOfToday && t.due < endOfToday + 7 * 86400_000).slice(0, 5)
  const noteRow = (f: string, isPinned: boolean) => (
    <Swipe
      key={f}
      left={{ label: 'У кошик', icon: <Trash2 size={18} />, run: () => p.onDelete(f) }}
      right={{ label: isPinned ? 'Відкріпити' : 'Закріпити', icon: isPinned ? <PinOff size={18} /> : <Pin size={18} />, run: () => p.onPin(f) }}
    >
      <div className={`list-line ${sel.has(f) ? 'sel' : ''}`} {...press.bind(f)}>
        <button className="list-row" data-open={f} style={mineralStyle(mineralOf(f))} onClick={(e) => click(e, f, () => p.onOpen(f))}>
          <i />
          <span className="list-name">{stem(f)}</span>
          {isPinned && <Pin size={13} className="list-pin" />}
          <span className="list-hint">{f.includes('/') ? f.split('/')[0] : ''}</span>
        </button>
        {selMode && <SelBox on={sel.has(f)} name={stem(f)} onClick={() => toggleSel(f)} />}
      </div>
    </Swipe>
  )
  const taskRow = (t: Task) => (
    <div key={t.path + t.line} className={`task-row ${t.due < Date.now() && t.date !== dayKey() ? 'late' : ''}`} style={mineralStyle(mineralOf(t.path))}>
      <button className="task-check" aria-label="Виконано" onClick={() => p.onToggleTask(t)}>
        <Check size={14} />
      </button>
      <button className="task-main" data-open={t.path} onClick={() => p.onOpen(t.path)}>
        <span className="task-text">{t.text}</span>
        <span className="task-when">
          {t.time && <Bell size={12} />} {whenText(t)} · {stem(t.path)}
        </span>
      </button>
    </div>
  )
  const topTags = (() => {
    const c = new Map<string, [string, number]>()
    for (const t of p.index.values()) for (const x of tags(t)) c.set(x.toLowerCase(), [c.get(x.toLowerCase())?.[0] ?? x, (c.get(x.toLowerCase())?.[1] ?? 0) + 1])
    return [...c.values()].sort((a, b) => b[1] - a[1]).slice(0, 8)
  })()

  const capture = async (e?: React.SyntheticEvent) => {
    e?.preventDefault()
    if (!text.trim()) return
    await p.onCapture(text.trim())
    setText('')
  }

  return (
    <div className="home">
      <header className="home-head">
        <div className="eyebrow">{date}</div>
        <h1>{greeting()}</h1>
        <button className={`home-pick ${selMode ? 'on' : ''}`} aria-pressed={selMode} title="Вибрати кілька нотаток і пластів (Ctrl + клік)" onClick={() => (selMode ? (setPick(false), p.onSelect([])) : setPick(true))}>
          <ListChecks size={16} /> {selMode ? 'Готово' : 'Вибрати'}
        </button>
      </header>

      <form className="capture" onSubmit={capture}>
        <textarea
          rows={1}
          placeholder="Записати думку…"
          value={text}
          onChange={(e) => {
            setText(e.target.value)
            e.target.style.height = 'auto'
            e.target.style.height = e.target.scrollHeight + 'px'
          }}
          onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && capture(e)}
        />
        <div className="capture-foot">
          <span>піде в щоденник за сьогодні</span>
          <button className="capture-send" disabled={!text.trim()} aria-label="Записати">
            <ArrowUp size={18} />
          </button>
        </div>
      </form>

      <button className="home-search" onClick={() => p.onSearch()}>
        <Search size={17} />
        <span>Пошук у нотатках</span>
        <Kbd>Ctrl K</Kbd>
      </button>

      {(today.length > 0 || soon.length > 0) && (
        <section className="home-sec">
          <h2>Сьогодні</h2>
          <div className="tasks">
            {today.map(taskRow)}
            {!today.length && <p className="faint small">На сьогодні нічого — найближче:</p>}
            {soon.length > 0 && today.length > 0 && <h3 className="tasks-sub">Найближчі дні</h3>}
            {soon.map(taskRow)}
          </div>
        </section>
      )}

      {pinned.length > 0 && (
        <section className="home-sec">
          <h2>Закріплені</h2>
          <div className="list">{pinned.map((f) => noteRow(f, true))}</div>
        </section>
      )}

      <section className="home-sec">
        <h2>Пласти</h2>
        <div className="cores">
          {layers.map((l) => {
            // три останні відкриті нотатки пласта; якщо в ньому ще нічого не відкривали — просто перші
            const notes = deep(l).filter((f) => /\.(md|excalidraw|canvas)$/i.test(f))
            const at = (f: string) => {
              const i = p.recent.indexOf(f)
              return i < 0 ? Infinity : i
            }
            const inside = [...notes].sort((x, y) => at(x) - at(y))
            return (
              <div key={l.path} className={`core ${sel.has(l.path) ? 'sel' : ''}`} style={mineralStyle(mineralOf(l.path + '/'))} {...press.bind(l.path)}>
                {selMode && <SelBox className="core-sel" on={sel.has(l.path)} name={l.name} onClick={() => toggleSel(l.path)} />}
                <button className="core-main" onClick={(e) => click(e, l.path, () => p.onLayer(l.path))}>
                  <Strata seed={l.path} height={40} layers={4} className="core-strata" />
                  <span className="core-title">
                    <span className="core-name">{l.name}</span>
                    <span className="core-count">{countFiles(l)}</span>
                  </span>
                </button>
                <div className="core-notes">
                  {inside.slice(0, 3).map((f) => (
                    <button key={f} data-open={f} onClick={(e) => click(e, f, () => p.onOpen(f))}>
                      {stem(f)}
                    </button>
                  ))}
                  {!inside.length && <span className="faint">Поки порожньо</span>}
                </div>
                <button className="core-add" aria-label={`Нова нотатка в «${l.name}»`} onClick={() => p.onNew(l.path)}>
                  <Plus size={16} />
                </button>
              </div>
            )
          })}
          {!layers.length && (
            <button className="core empty" onClick={p.onStarter}>
              <b>Створити стартові пласти</b>
              <span>Проєкти, Конспекти, Думки, Щоденник, Малюнки — потім перейменуєте як завгодно</span>
            </button>
          )}
        </div>
      </section>

      {recent.length > 0 && (
        <section className="home-sec">
          <h2>Нещодавні</h2>
          <div className="list">{recent.map((f) => noteRow(f, false))}
          </div>
        </section>
      )}

      {topTags.length > 0 && (
        <section className="home-sec">
          <h2>Теги</h2>
          <div className="chips">
            {topTags.map(([t, n]) => (
              <button key={t} className="chip tag" onClick={() => p.onSearch('#' + t)}>
                #{t} <span>{n}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      <section className="home-sec">
        <h2>Почати з шаблону</h2>
        <div className="tpls">
          {TEMPLATES.filter((t) => t.id !== 'blank').map((t) => (
            <button key={t.id} className="tpl" onClick={() => p.onNew('', t)}>
              <b>{t.name}</b>
              <span>{t.hint}</span>
            </button>
          ))}
        </div>
      </section>

      {selMode && <SelectionBar className="float" count={sel.size} onMove={p.onPickMove} onDelete={p.onDeleteMany} onCancel={() => (setPick(false), p.onSelect([]))} />}
    </div>
  )
}
