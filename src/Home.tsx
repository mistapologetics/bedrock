import { useState } from 'react'
import { ArrowUp, Plus, Search } from 'lucide-react'
import { stem, tags } from './md'
import { mineralOf, mineralStyle } from './strata'
import { TEMPLATES, type Template } from './templates'
import type { Entry } from './vault'
import { countFiles } from './Navigator'
import { Kbd, Strata } from './ui'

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
}

const greeting = () => {
  const h = new Date().getHours()
  return h < 5 ? 'Доброї ночі' : h < 12 ? 'Доброго ранку' : h < 18 ? 'Доброго дня' : 'Доброго вечора'
}
const deep = (e: Entry): string[] => (e.kind === 'file' ? [e.path] : (e.children ?? []).flatMap(deep))

// Огляд: швидкий запис, пласти, нещодавнє, теги, шаблони.
export function Home(p: Props) {
  const [text, setText] = useState('')
  const layers = p.tree.filter((e) => e.kind === 'dir')
  const date = new Date().toLocaleDateString('uk-UA', { weekday: 'long', day: 'numeric', month: 'long' })
  const recent = (p.recent.length ? p.recent : p.files).slice(0, 7)
  const topTags = (() => {
    const c = new Map<string, number>()
    for (const t of p.index.values()) for (const x of tags(t)) c.set(x, (c.get(x) ?? 0) + 1)
    return [...c].sort((a, b) => b[1] - a[1]).slice(0, 8)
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

      <section className="home-sec">
        <h2>Пласти</h2>
        <div className="cores">
          {layers.map((l) => {
            const inside = deep(l)
            return (
              <div key={l.path} className="core" style={mineralStyle(mineralOf(l.path + '/'))}>
                <button className="core-main" onClick={() => p.onLayer(l.path)}>
                  <Strata seed={l.path} height={40} layers={4} className="core-strata" />
                  <span className="core-title">
                    <span className="core-name">{l.name}</span>
                    <span className="core-count">{countFiles(l)}</span>
                  </span>
                </button>
                <div className="core-notes">
                  {inside.slice(0, 3).map((f) => (
                    <button key={f} onClick={() => p.onOpen(f)}>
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
          <div className="list">
            {recent.map((f) => (
              <button key={f} className="list-row" style={mineralStyle(mineralOf(f))} onClick={() => p.onOpen(f)}>
                <i />
                <span className="list-name">{stem(f)}</span>
                <span className="list-hint">{f.includes('/') ? f.split('/')[0] : ''}</span>
              </button>
            ))}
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
    </div>
  )
}
