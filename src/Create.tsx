import { useState } from 'react'
import { FileText, LayoutDashboard, Layers, PenTool } from 'lucide-react'
import { fieldsOf, TEMPLATES, type Template } from './templates'
import { mineralOf, mineralStyle } from './strata'
import { badName, Sheet } from './ui'

export type Kind = 'note' | 'drawing' | 'canvas' | 'folder'

type Props = {
  dirs: string[]
  dir: string
  kind?: Kind
  template?: Template
  onCreate(kind: Kind, dir: string, name: string, t: Template, values?: Record<string, string>): void
  onClose(): void
}

const KINDS: { id: Kind; label: string; icon: React.ReactNode }[] = [
  { id: 'note', label: 'Нотатка', icon: <FileText size={17} /> },
  { id: 'drawing', label: 'Малюнок', icon: <PenTool size={17} /> },
  { id: 'canvas', label: 'Дошка', icon: <LayoutDashboard size={17} /> },
  { id: 'folder', label: 'Папка', icon: <Layers size={17} /> },
]

// «+»: що створити, де і з якого шаблону — в одному вікні.
export function CreateSheet(p: Props) {
  const [kind, setKind] = useState<Kind>(p.kind ?? 'note')
  const [dir, setDir] = useState(p.dir)
  const [name, setName] = useState('')
  const [tpl, setTpl] = useState(p.template ?? TEMPLATES[0])
  const [values, setValues] = useState<Record<string, string>>({})
  const fields = fieldsOf(tpl)
  const ok = !badName(name)
  // куди: корінь, усі пласти і вибрана папка (якщо глибше)
  const places = ['', ...p.dirs.filter((d) => !d.includes('/'))]
  if (dir && !places.includes(dir)) places.push(dir)
  const placeholder = kind === 'note' ? 'Назва, наприклад «План на тиждень»' : kind === 'drawing' ? 'Назва малюнка, наприклад «Схема проєкту»' : kind === 'canvas' ? 'Назва дошки, наприклад «Карта дослідження»' : dir ? 'Назва папки' : 'Назва пласту, наприклад «Навчання»'

  return (
    <Sheet onClose={p.onClose} title="Створити" wide>
      <form className="sheet-body create" onSubmit={(e) => (e.preventDefault(), ok && (p.onCreate(kind, dir, name.trim(), tpl, values), p.onClose()))}>
        <div className="seg">
          {KINDS.map((k) => (
            <button type="button" key={k.id} className={kind === k.id ? 'on' : ''} onClick={() => setKind(k.id)}>
              {k.icon} {k.label}
            </button>
          ))}
        </div>
        <input className="field big" autoFocus enterKeyHint="done" placeholder={placeholder} value={name} onChange={(e) => setName(e.target.value)} />
        <div className="create-label">{kind === 'folder' && !dir ? 'Де (порожньо — новий пласт)' : 'Де'}</div>
        <div className="chips">
          {places.map((d) => (
            <button type="button" key={d || '/'} className={`chip ${dir === d ? 'on' : ''}`} style={mineralStyle(d ? mineralOf(d + '/') : 'granite')} onClick={() => setDir(d)}>
              <i /> {d ? d.split('/').join(' / ') : 'Корінь сейфу'}
            </button>
          ))}
        </div>
        {kind === 'note' && (
          <>
            <div className="create-label">Шаблон</div>
            <div className="tpls">
              {TEMPLATES.map((t) => (
                <button type="button" key={t.id} className={`tpl ${t.id === tpl.id ? 'on' : ''}`} onClick={() => setTpl(t)}>
                  <b>{t.name}</b>
                  <span>{t.hint}</span>
                </button>
              ))}
            </div>
            {kind === 'note' && fields.length > 0 && (
              <>
                <div className="create-label">Заповніть (можна пропустити)</div>
                <div className="tpl-fields">
                  {fields.map((f) =>
                    f.options?.length ? (
                      <div key={f.label} className="chips">
                        <span className="faint small">{f.label}:</span>
                        {f.options.map((o) => (
                          <button type="button" key={o} className={`chip ${values[f.label] === o ? 'on' : ''}`} onClick={() => setValues({ ...values, [f.label]: values[f.label] === o ? '' : o })}>
                            {o}
                          </button>
                        ))}
                      </div>
                    ) : f.long ? (
                      <textarea key={f.label} className="field" rows={3} placeholder={f.label} value={values[f.label] ?? ''} onChange={(e) => setValues({ ...values, [f.label]: e.target.value })} />
                    ) : (
                      <input key={f.label} className="field" placeholder={f.label} value={values[f.label] ?? ''} onChange={(e) => setValues({ ...values, [f.label]: e.target.value })} />
                    ),
                  )}
                </div>
              </>
            )}
          </>
        )}
        <button className="btn primary big wide" disabled={!ok}>
          Створити
        </button>
      </form>
    </Sheet>
  )
}
