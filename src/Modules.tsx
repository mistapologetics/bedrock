// Екран «Модулі»: категорії плитками, під ними — увімкнені (відкрити одним дотиком);
// у категорії — компактні плитки модулів. Дотик до назви розгортає опис.
import { useState } from 'react'
import { ArrowLeft, BookOpen } from 'lucide-react'
import { TRANSLATIONS, type TranslationId } from './bible'
import { GROUPS, TOOLS, type ToolDef } from './tools/registry'

// «Біблійні посилання» працюють у самому редакторі, тому їх немає серед інструментів
const BIBLE_REFS: ToolDef = {
  id: 'bible',
  group: 'bible',
  name: 'Біблійні посилання',
  short: 'Біблійний текст прямо в нотатці',
  about: 'Пишіть «Ів 3:16», «Дан 7:25-27» чи цілий розділ «Івана 1» — посилання підсвітиться, а коли курсор у ньому, видно сам текст. Його можна вставити цитатою.',
  icon: <BookOpen size={18} />,
}
const ALL = [BIBLE_REFS, ...TOOLS]

type Props = {
  isOn(id: string): boolean
  onToggle(id: string): void
  onOpen(id: string): void
  bibleTr: TranslationId
  onTr(t: TranslationId): void
}

export function Modules({ isOn, onToggle, onOpen, bibleTr, onTr }: Props) {
  const [cat, setCat] = useState<ToolDef['group'] | null>(null)
  const [more, setMore] = useState<string | null>(null)
  const group = GROUPS.find((g) => g.id === cat)

  if (!group) {
    const enabled = TOOLS.filter((t) => t.view && isOn(t.id))
    return (
      <div className="sheet-body modules">
        <section className="module-group">
          <h4>Категорії</h4>
          <div className="mod-grid">
            {GROUPS.map((g) => {
              const list = ALL.filter((t) => t.group === g.id)
              const n = list.filter((t) => isOn(t.id)).length
              return (
                <button key={g.id} className="mod-cat" onClick={() => (setCat(g.id), setMore(null))}>
                  <span className="mod-top">
                    <i className="module-icon">{g.icon}</i>
                    <em className={n ? 'on' : ''}>
                      {n}/{list.length}
                    </em>
                  </span>
                  <b>{g.name}</b>
                  <small>{list.map((t) => t.name).join(', ')}</small>
                </button>
              )
            })}
          </div>
        </section>
        {enabled.length > 0 && (
          <section className="module-group">
            <h4>Увімкнені — відкрити</h4>
            <div className="mod-quick">
              {enabled.map((t) => (
                <button key={t.id} onClick={() => onOpen(t.id)}>
                  <i className="module-icon">{t.icon}</i>
                  <span>{t.name}</span>
                </button>
              ))}
            </div>
          </section>
        )}
        <p className="hint small">Вмикайте лише потрібне — решта Бедрока від цього не зміниться. Вибір однаковий на всіх ваших пристроях.</p>
      </div>
    )
  }

  const list = ALL.filter((t) => t.group === group.id)
  return (
    <div className="sheet-body modules">
      <div className="mod-head">
        <button className="btn ghost" onClick={() => setCat(null)}>
          <ArrowLeft size={16} /> Категорії
        </button>
        <b>{group.name}</b>
      </div>
      <div className="mod-grid">
        {list.map((t) => {
          const on = isOn(t.id)
          const open = more === t.id
          return (
            <div key={t.id} className={`module ${on ? 'on' : ''} ${open ? 'open' : ''}`}>
              <div className="mod-top">
                <i className="module-icon">{t.icon}</i>
                <button
                  className={`switch ${on ? 'on' : ''}`}
                  role="switch"
                  aria-checked={on}
                  aria-label={t.name}
                  onClick={() => {
                    onToggle(t.id)
                    if (t.id === 'bible' && !on) setMore(t.id) // одразу видно вибір перекладу
                  }}
                >
                  <i />
                </button>
              </div>
              <button className="mod-info" aria-expanded={open} onClick={() => setMore(open ? null : t.id)}>
                <b>{t.name}</b>
                <small>{open ? t.about : t.short}</small>
              </button>
              {open && on && t.id === 'bible' && (
                <>
                  <div className="seg">
                    {TRANSLATIONS.map((x) => (
                      <button key={x.id} className={bibleTr === x.id ? 'on' : ''} title={x.full} onClick={() => onTr(x.id)}>
                        {x.name}
                      </button>
                    ))}
                  </div>
                  <p className="hint small">Тексти перекладів надає bolls.life: завантажуються лише розділи, які ви відкриваєте, і зберігаються на пристрої — потім працюють без інтернету.</p>
                </>
              )}
              {open && on && t.id === 'pdf' && <p className="hint small">Відкрийте будь-який PDF у сейфі — він покажеться в читалці з цитатами.</p>}
              {on && t.view && (
                <button className="btn ghost module-open" onClick={() => onOpen(t.id)}>
                  Відкрити
                </button>
              )}
            </div>
          )
        })}
      </div>
      <p className="hint small">Натисніть на назву, щоб прочитати, що вміє модуль.</p>
    </div>
  )
}
