// Вхідні: швидкі записи, які ще не розібрано. Кожен можна зробити окремою нотаткою, завданням або прибрати.
import { useEffect, useState } from 'react'
import { Check, FilePlus, ListTodo, Plus } from 'lucide-react'
import { INBOX, parseInbox, withEntry, type InboxItem } from '../inbox'
import { dayKey } from '../tasks'
import type { ToolCtx } from './registry'

export default function Inbox(c: ToolCtx) {
  const [items, setItems] = useState<InboxItem[]>([])
  const [text, setText] = useState('')
  const reload = async () => setItems((await c.vault.exists(INBOX)) ? parseInbox(await c.vault.read(INBOX)) : [])
  useEffect(() => void reload(), [c.index.get(INBOX)]) // eslint-disable-line react-hooks/exhaustive-deps

  const without = async (it: InboxItem) => {
    const lines = (await c.read(INBOX)).split('\n')
    lines.splice(it.line, 1)
    await c.write(INBOX, lines.join('\n'))
  }
  const add = async () => {
    if (!text.trim()) return
    const next = withEntry((await c.vault.exists(INBOX)) ? await c.vault.read(INBOX) : null, { text })
    if (next !== null) await c.write(INBOX, next)
    setText('')
    await reload()
  }
  const toNote = async (it: InboxItem) => {
    const title = it.text.replace(/<[^>]*>/g, '').replace(/[\\/:*?"<>|#\n]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || 'Запис'
    let path = `${title}.md`
    for (let i = 2; c.files.includes(path); i++) path = `${title} ${i}.md`
    await c.write(path, `${it.text}\n\n*Із «Вхідних», ${it.stamp}*\n`)
    await without(it)
    c.open(path)
  }
  const toTask = async (it: InboxItem) => {
    const lines = (await c.read(INBOX)).split('\n')
    lines[it.line] = `- [ ] ${it.text} 📅 ${dayKey()}`
    await c.write(INBOX, lines.join('\n'))
    c.say('Тепер це завдання на сьогодні')
  }

  return (
    <div className="tool inbox">
      <div className="tool-bar">
        <input className="input grow" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void add()} placeholder="Швидко записати думку, посилання…" />
        <button className="btn primary" onClick={() => void add()} aria-label="Додати"><Plus size={16} /></button>
      </div>
      <p className="hint">Сюди ж потрапляє все, чим ви «Поділилися» з телефону чи надіслали з розширення браузера.</p>
      <div className="list">
        {items.map((it) => (
          <div key={it.line} className="inbox-row">
            <div className="grow"><span className="faint small">{it.stamp}</span><div>{it.text}</div></div>
            <button className="icon" title="Зробити нотаткою" onClick={() => void toNote(it)}><FilePlus size={17} /></button>
            <button className="icon" title="Зробити завданням на сьогодні" onClick={() => void toTask(it)}><ListTodo size={17} /></button>
            <button className="icon" title="Розібрано — прибрати" onClick={() => void without(it)}><Check size={17} /></button>
          </div>
        ))}
        {!items.length && <p className="faint small">Порожньо — усе розібрано.</p>}
      </div>
    </div>
  )
}
