import { FilePlus, Layers, Search } from 'lucide-react'
import { isDrawing, isNote, stem, tags, outgoing } from './md'
import { mineralOf, mineralStyle, MINERALS } from './strata'
import { TEMPLATES, type Template } from './templates'
import type { Entry } from './vault'
import { Kbd, Strata } from './ui'

type Props = {
  vaultName: string
  tree: Entry[]
  files: string[]
  index: Map<string, string>
  recent: string[]
  onOpen(p: string): void
  onPalette(): void
  onNewNote(dir: string, t?: Template): void
  onStarter(): void
  onSelectDir(dir: string): void
}

const greeting = () => {
  const h = new Date().getHours()
  return h < 5 ? 'Доброї ночі' : h < 12 ? 'Доброго ранку' : h < 18 ? 'Доброго дня' : 'Доброго вечора'
}

const deepFiles = (e: Entry): string[] => (e.kind === 'file' ? [e.path] : (e.children ?? []).flatMap(deepFiles))

// Огляд сейфу: пласти (головні папки), нещодавні нотатки, шаблони.
export function Home(p: Props) {
  const layers = p.tree.filter((e) => e.kind === 'dir')
  const loose = p.tree.filter((e) => e.kind === 'file')
  const notes = p.files.filter(isNote).length
  const drawings = p.files.filter(isDrawing).length
  const tagCount = new Set([...p.index.values()].flatMap(tags)).size
  const links = [...p.index.values()].reduce((n, t) => n + outgoing(t).length, 0)
  const date = new Date().toLocaleDateString('uk-UA', { weekday: 'long', day: 'numeric', month: 'long' })

  return (
    <div className="home">
      <header className="hero" style={mineralStyle('ochre')}>
        <Strata seed={p.vaultName} height={180} layers={7} className="hero-strata" />
        <div className="hero-in">
          <div className="eyebrow">
            {p.vaultName} · {date}
          </div>
          <h1>{greeting()}</h1>
          <button className="hero-search" onClick={p.onPalette}>
            <Search size={18} />
            <span>Знайти нотатку, дію або створити нову…</span>
            <Kbd>Ctrl K</Kbd>
          </button>
          <div className="stats">
            <span>
              <b>{notes}</b> нотаток
            </span>
            <span>
              <b>{drawings}</b> малюнків
            </span>
            <span>
              <b>{tagCount}</b> тегів
            </span>
            <span>
              <b>{links}</b> зв’язків
            </span>
          </div>
        </div>
      </header>

      <section className="home-sec">
        <h2>
          <Layers size={16} /> Пласти
        </h2>
        <div className="layers">
          {layers.map((l) => {
            const inside = deepFiles(l)
            const m = mineralOf(l.path + '/')
            return (
              <div key={l.path} className="layer-card" style={mineralStyle(m)}>
                <Strata seed={l.path} height={70} layers={5} className="layer-strata" />
                <div className="layer-top">
                  <button className="layer-name" onClick={() => p.onSelectDir(l.path)}>
                    {l.name}
                  </button>
                  <span className="layer-meta">
                    {MINERALS.find((x) => x.id === m)?.name} · {inside.length}
                  </span>
                </div>
                <div className="layer-notes">
                  {inside.slice(0, 4).map((f) => (
                    <button key={f} onClick={() => p.onOpen(f)}>
                      {stem(f)}
                    </button>
                  ))}
                  {!inside.length && <span className="faint">Поки порожньо</span>}
                </div>
                <button className="layer-add" title={`Нова нотатка в «${l.name}»`} onClick={() => p.onNewNote(l.path)}>
                  <FilePlus size={15} />
                </button>
              </div>
            )
          })}
          {!layers.length && (
            <button className="layer-card empty" onClick={p.onStarter}>
              <b>Створити пласти для дослідження</b>
              <span>Пророцтва, Креаціонізм, Біблійні дослідження, Щоденник, Малюнки</span>
            </button>
          )}
        </div>
      </section>

      <div className="home-cols">
        <section className="home-sec">
          <h2>Нещодавні</h2>
          <div className="recent">
            {(p.recent.length ? p.recent : loose.map((e) => e.path)).slice(0, 8).map((f) => (
              <button key={f} className="recent-row" style={mineralStyle(mineralOf(f))} onClick={() => p.onOpen(f)}>
                <span className="dot" />
                <span className="recent-name">{stem(f)}</span>
                <span className="faint">{f.includes('/') ? f.split('/')[0] : ''}</span>
              </button>
            ))}
          </div>
        </section>
        <section className="home-sec">
          <h2>Почати з шаблону</h2>
          <div className="tpl-grid">
            {TEMPLATES.filter((t) => t.id !== 'blank').map((t) => (
              <button key={t.id} className="tpl-card" onClick={() => p.onNewNote('', t)}>
                <b>{t.name}</b>
                <span>{t.hint}</span>
              </button>
            ))}
          </div>
        </section>
      </div>
    </div>
  )
}
