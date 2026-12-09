// Шторки «Кошик», «Історія версій», «Нагадування» і панель форматування над клавіатурою телефона.
import { useEffect, useState } from 'react'
import { ArrowLeft, Bell, Bold, Brackets, ChevronDown, FileText, Folder, Heading, Image, Italic, List, ListTodo, PenTool, Quote, RotateCcw, Trash2 } from 'lucide-react'
import { listTrash, peekTrash, TRASH_DAYS, versions, type TrashItem, type Version } from './data'
import { stem } from './md'
import { dayKey } from './tasks'
import type { EditorApi } from './NoteEditor'
import type { Vault } from './vault'
import { Sheet } from './ui'

const when = (t: number) => {
  const s = (Date.now() - t) / 1000
  if (s < 60) return 'щойно'
  if (s < 3600) return `${Math.round(s / 60)} хв тому`
  const d = new Date(t)
  const today = new Date().toDateString() === d.toDateString()
  const yesterday = new Date(Date.now() - 86400_000).toDateString() === d.toDateString()
  const hm = d.toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit' })
  if (today) return `сьогодні, ${hm}`
  if (yesterday) return `учора, ${hm}`
  return d.toLocaleString('uk-UA', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })
}
const daysLeft = (t: number) => Math.max(0, Math.ceil(TRASH_DAYS - (Date.now() - t) / 86400_000))
const countWords = (s: string) => (s.match(/[\p{L}\p{N}’']+/gu) ?? []).length

// ---------- Кошик ----------

export function TrashSheet({ vault, onRestore, onPurge, onClose }: { vault: Vault; onRestore(item: TrashItem): Promise<void>; onPurge(ids?: string[]): Promise<void>; onClose(): void }) {
  const [items, setItems] = useState<TrashItem[] | null>(null)
  const [peek, setPeek] = useState<{ item: TrashItem; text: string } | null>(null)
  const reload = () => listTrash(vault).then(setItems)
  useEffect(() => void reload(), [vault]) // eslint-disable-line react-hooks/exhaustive-deps

  if (peek)
    return (
      <Sheet onClose={onClose} title={stem(peek.item.path)} wide>
        <div className="sheet-body">
          <button className="btn ghost small back" onClick={() => setPeek(null)}>
            <ArrowLeft size={16} /> До кошика
          </button>
          <pre className="preview">{peek.text || 'Порожня нотатка'}</pre>
          <button className="btn primary" onClick={() => onRestore(peek.item).then(() => (setPeek(null), reload()))}>
            <RotateCcw size={17} /> Відновити
          </button>
        </div>
      </Sheet>
    )

  return (
    <Sheet onClose={onClose} title="Кошик">
      <div className="sheet-body trash">
        <p className="hint">Видалене лежить тут {TRASH_DAYS} днів, потім зникає назавжди. Кошик свій на кожному пристрої.</p>
        {items && !items.length && <p className="empty-note">Кошик порожній</p>}
        {items?.map((it) => (
          <div key={it.id} className="trash-row">
            <button
              className="trash-main"
              disabled={it.isDir || !/\.(md|txt)$/i.test(it.path)}
              onClick={() => peekTrash(vault, it).then((text) => setPeek({ item: it, text }))}
              title={it.path}
            >
              {it.isDir ? <Folder size={17} /> : <FileText size={17} />}
              <span>
                <b>{it.isDir ? it.path.split('/').pop() : stem(it.path)}</b>
                <small>
                  {it.path.includes('/') ? it.path.split('/').slice(0, -1).join(' / ') + ' · ' : ''}
                  {when(it.t)} · ще {daysLeft(it.t)} дн.
                </small>
              </span>
            </button>
            <button className="icon" title="Відновити" onClick={() => onRestore(it).then(reload)}>
              <RotateCcw size={17} />
            </button>
            <button className="icon danger" title="Видалити назавжди" onClick={() => confirm(`Видалити «${stem(it.path)}» назавжди? Повернути вже не вийде.`) && onPurge([it.id]).then(reload)}>
              <Trash2 size={17} />
            </button>
          </div>
        ))}
        {!!items?.length && (
          <button className="btn ghost danger-text" onClick={() => confirm('Очистити кошик? Усе з нього зникне назавжди.') && onPurge().then(reload)}>
            <Trash2 size={17} /> Очистити кошик
          </button>
        )}
      </div>
    </Sheet>
  )
}

// ---------- Історія версій ----------

export function HistorySheet({ vaultName, path, current, onRestore, onClose }: { vaultName: string; path: string; current: string; onRestore(text: string): void; onClose(): void }) {
  const [list, setList] = useState<Version[] | null>(null)
  const [pick, setPick] = useState<Version | null>(null)
  useEffect(() => void versions(vaultName, path).then((l) => setList(l.filter((v) => v.text !== current))), [vaultName, path, current])

  if (pick)
    return (
      <Sheet onClose={onClose} title={when(pick.t)} wide>
        <div className="sheet-body">
          <button className="btn ghost small back" onClick={() => setPick(null)}>
            <ArrowLeft size={16} /> Усі версії
          </button>
          <pre className="preview">{pick.text || 'Порожня нотатка'}</pre>
          <button className="btn primary" onClick={() => onRestore(pick.text)}>
            <RotateCcw size={17} /> Відновити цю версію
          </button>
          <p className="hint">Теперішній текст теж збережеться в історії — можна буде повернутись.</p>
        </div>
      </Sheet>
    )

  const now = countWords(current)
  return (
    <Sheet onClose={onClose} title={`Історія «${stem(path)}»`}>
      <div className="sheet-body menu">
        <p className="hint">Попередні версії цієї нотатки на цьому пристрої (до 60, приблизно кожні 10 хвилин роботи).</p>
        {list && !list.length && <p className="empty-note">Інших версій ще немає</p>}
        {list?.map((v) => {
          const w = countWords(v.text)
          return (
            <button key={v.t} onClick={() => setPick(v)}>
              <RotateCcw size={17} />
              <span className="grow">{when(v.t)}</span>
              <span className="menu-note">
                {w} сл. {w !== now && <em>({w > now ? '+' : ''}{w - now})</em>}
              </span>
            </button>
          )
        })}
      </div>
    </Sheet>
  )
}

// ---------- Нагадування ----------

export function ReminderSheet({ onAdd, onClose, extra }: { onAdd(date: string, time?: string): void; onClose(): void; extra?: React.ReactNode }) {
  const today = dayKey()
  const [date, setDate] = useState(today)
  const [time, setTime] = useState('')
  const quick = (days: number) => setDate(dayKey(new Date(Date.now() + days * 86400_000)))
  return (
    <Sheet onClose={onClose} title="Нагадати">
      <form
        className="sheet-body remind"
        onSubmit={(e) => {
          e.preventDefault()
          if (date) onAdd(date, time || undefined)
        }}
      >
        <div className="chips">
          <button type="button" className={`chip ${date === today ? 'on' : ''}`} onClick={() => quick(0)}>
            Сьогодні
          </button>
          <button type="button" className={`chip ${date === dayKey(new Date(Date.now() + 86400_000)) ? 'on' : ''}`} onClick={() => quick(1)}>
            Завтра
          </button>
          <button type="button" className="chip" onClick={() => quick(7)}>
            За тиждень
          </button>
        </div>
        <div className="remind-row">
          <label>
            День
            <input type="date" value={date} min="2000-01-01" onChange={(e) => setDate(e.target.value)} required />
          </label>
          <label>
            Час <small>(необов’язково)</small>
            <input type="time" value={time} onChange={(e) => setTime(e.target.value)} />
          </label>
        </div>
        <p className="hint">Рядок стане завданням із датою. Воно з’явиться на огляді в «Сьогодні», а якщо вказати час — Бедрок нагадає сповіщенням (коли він відкритий або встановлений на екран).</p>
        {extra}
        <button className="btn primary">
          <Bell size={17} /> Додати нагадування
        </button>
      </form>
    </Sheet>
  )
}

// ---------- Панель над клавіатурою ----------

export function EditorBar({ api, onDraw, onPhoto, onRemind, onDone }: { api: EditorApi; onDraw?(): void; onPhoto(): void; onRemind(): void; onDone(): void }) {
  const tap = (fn: () => void) => ({
    onPointerDown: (e: React.PointerEvent) => e.preventDefault(), // не забирати фокус у тексту — клавіатура не ховається
    onMouseDown: (e: React.MouseEvent) => e.preventDefault(),
    onClick: () => fn(),
  })
  return (
    <div className="editor-bar" role="toolbar" aria-label="Форматування">
      <div className="editor-bar-scroll">
        <button {...tap(api.heading)} aria-label="Заголовок">
          <Heading size={19} />
        </button>
        <button {...tap(api.bold)} aria-label="Жирний">
          <Bold size={19} />
        </button>
        <button {...tap(api.italic)} aria-label="Курсив">
          <Italic size={19} />
        </button>
        <button {...tap(api.bullet)} aria-label="Список">
          <List size={19} />
        </button>
        <button {...tap(api.task)} aria-label="Завдання">
          <ListTodo size={19} />
        </button>
        <button {...tap(api.quote)} aria-label="Цитата">
          <Quote size={19} />
        </button>
        <button {...tap(() => api.type('[[]]', 2))} aria-label="Посилання на нотатку">
          <Brackets size={19} />
        </button>
        <button {...tap(onPhoto)} aria-label="Фото">
          <Image size={19} />
        </button>
        {onDraw && (
          <button {...tap(onDraw)} aria-label="Схема">
            <PenTool size={19} />
          </button>
        )}
        <button {...tap(onRemind)} aria-label="Нагадати">
          <Bell size={19} />
        </button>
      </div>
      <button className="editor-bar-done" {...tap(onDone)} aria-label="Сховати клавіатуру">
        <ChevronDown size={20} />
      </button>
    </div>
  )
}
