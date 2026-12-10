// Властивості нотатки (поля вгорі) і вигляд папки таблицею — як бази в Notion, але у звичайних .md-файлах.
import { useEffect, useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, Columns3, Filter, Plus, Rows3, X } from 'lucide-react'
import { splitFrontmatter, stem, withTags, type Prop } from './md'
import { mineralOf, mineralStyle } from './strata'
import { Sheet } from './ui'

// ---------- Поля вгорі нотатки ----------

/** Теги під назвою нотатки: натиснути — знайти, «×» — прибрати, «+ тег» — додати. */
export function TagRow({ tags, readOnly, onOpen, onAdd, onRemove }: { tags: string[]; readOnly: boolean; onOpen(t: string): void; onAdd(list: string[]): void; onRemove(t: string): void }) {
  const [adding, setAdding] = useState(false)
  const add = (v: string) => {
    setAdding(false)
    const have = new Set(tags.map((t) => t.toLowerCase()))
    const list = v.split(/[\s,#]+/).filter((t) => t && !have.has(t.toLowerCase()))
    if (list.length) onAdd(list)
  }
  return (
    <>
      {tags.map((t) => (
        <span key={t} className="tag-chip">
          <button className="tag" onClick={() => onOpen(t)}>
            #{t}
          </button>
          {!readOnly && (
            <button className="tag-x" aria-label={`Прибрати тег ${t}`} title="Прибрати тег" onClick={() => onRemove(t)}>
              <X size={12} />
            </button>
          )}
        </span>
      ))}
      {!readOnly &&
        (adding ? (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              add(new FormData(e.currentTarget).get('t') as string)
            }}
          >
            <input name="t" className="tag-input" autoFocus placeholder="назва тегу" aria-label="Новий тег" onBlur={(e) => add(e.target.value)} />
          </form>
        ) : (
          <button className="tag-add" onClick={() => setAdding(true)}>
            + тег
          </button>
        ))}
    </>
  )
}

export function Properties({ props, onChange, suggest }: { props: Prop[]; onChange(p: Prop[]): void; suggest: string[] }) {
  const [adding, setAdding] = useState(false)
  const set = (i: number, patch: Partial<Prop>) => onChange(props.map((p, j) => (j === i ? { ...p, ...patch } : p)))
  const free = suggest.filter((k) => !props.some((p) => p.key === k)).slice(0, 6)
  const add = (key: string) => {
    setAdding(false)
    // «#Бог #Біблія» у полі назви — це теги, а не властивість із такою назвою
    if (key.trim().startsWith('#')) return onChange(withTags(props, key.split(/[\s,#]+/).filter(Boolean)))
    if (key.trim() && !props.some((p) => p.key === key.trim())) onChange([...props, { key: key.trim(), value: '' }])
  }
  if (!props.length && !adding)
    return (
      <button className="props-add solo" onClick={() => setAdding(true)}>
        <Plus size={14} /> Властивість
      </button>
    )
  return (
    <div className="props">
      {props.map((p, i) => (
        <div key={i} className="prop">
          <input className="prop-key" value={p.key} aria-label="Назва властивості" onChange={(e) => set(i, { key: e.target.value })} />
          <input
            className="prop-value"
            value={p.value}
            placeholder={p.list ? 'через кому' : 'порожньо'}
            aria-label={`Значення «${p.key}»`}
            onChange={(e) => set(i, { value: e.target.value })}
          />
          <button className="prop-del" aria-label="Прибрати властивість" onClick={() => onChange(props.filter((_, j) => j !== i))}>
            <X size={14} />
          </button>
        </div>
      ))}
      {adding ? (
        <form
          className="prop new"
          onSubmit={(e) => {
            e.preventDefault()
            add(new FormData(e.currentTarget).get('k') as string)
          }}
        >
          <input name="k" className="prop-key" placeholder="назва, напр. «автор»" autoFocus onBlur={(e) => add(e.target.value)} list="prop-keys" />
          <datalist id="prop-keys">
            {free.map((k) => (
              <option key={k} value={k} />
            ))}
          </datalist>
        </form>
      ) : (
        <button className="props-add" onClick={() => setAdding(true)}>
          <Plus size={14} /> Властивість
        </button>
      )}
    </div>
  )
}

// ---------- Папка як таблиця ----------

type Row = { path: string; props: Map<string, string> }

export function TableSheet({ dir, index, onOpen, onSet, onClose }: { dir: string; index: Map<string, string>; onOpen(p: string): void; onSet(path: string, key: string, value: string): void; onClose(): void }) {
  const [sort, setSort] = useState<{ key: string; up: boolean }>({ key: '', up: true })
  const [edit, setEdit] = useState<{ path: string; key: string; value: string } | null>(null)
  const [newCol, setNewCol] = useState('')
  const [extra, setExtra] = useState<string[]>([])
  // вигляд пам'ятаємо для кожної папки
  const viewKey = `bedrock.table:${dir}`
  const [view, setView] = useState<{ mode: 'table' | 'board'; group: string; fkey: string; fval: string }>(() => {
    try {
      return { mode: 'table', group: '', fkey: '', fval: '', ...JSON.parse(localStorage.getItem(viewKey) ?? '{}') }
    } catch {
      return { mode: 'table', group: '', fkey: '', fval: '' }
    }
  })
  useEffect(() => localStorage.setItem(viewKey, JSON.stringify(view)), [view, viewKey])
  const [drag, setDrag] = useState<string | null>(null)

  const rows: Row[] = useMemo(
    () =>
      [...index]
        .filter(([p]) => (dir ? p.startsWith(dir + '/') : true))
        .map(([path, text]) => ({ path, props: new Map(splitFrontmatter(text).props.map((p) => [p.key, p.value])) })),
    [index, dir],
  )
  const cols = useMemo(() => {
    const c = new Map<string, number>()
    for (const r of rows) for (const k of r.props.keys()) c.set(k, (c.get(k) ?? 0) + 1)
    return [...[...c].sort((a, b) => b[1] - a[1]).map(([k]) => k), ...extra.filter((k) => !c.has(k))]
  }, [rows, extra])

  const sorted = useMemo(() => {
    const val = (r: Row) => (sort.key ? (r.props.get(sort.key) ?? '') : stem(r.path))
    const coll = new Intl.Collator('uk', { numeric: true, sensitivity: 'base' })
    const q = view.fval.trim().toLowerCase()
    const shown = rows.filter((r) => {
      if (!q) return true
      const vals = view.fkey ? [r.props.get(view.fkey) ?? ''] : [stem(r.path), ...r.props.values()]
      return q === '—' ? vals.every((v) => !v) : vals.some((v) => v.toLowerCase().includes(q))
    })
    return shown.sort((a, b) => {
      const x = val(a)
      const y = val(b)
      if (!x !== !y) return x ? -1 : 1 // порожні — внизу
      return coll.compare(x, y) * (sort.up ? 1 : -1)
    })
  }, [rows, sort, view.fkey, view.fval])

  // групи: за значенням вибраної властивості (порожні — окремо, в кінці)
  const groupKey = view.mode === 'board' ? view.group || cols[0] || '' : view.group
  const groups = useMemo(() => {
    if (!groupKey) return [{ value: '', rows: sorted }]
    const m = new Map<string, Row[]>()
    for (const r of rows) {
      const v = r.props.get(groupKey) ?? ''
      if (!m.has(v)) m.set(v, [])
    }
    for (const r of sorted) m.get(r.props.get(groupKey) ?? '')!.push(r)
    const coll = new Intl.Collator('uk', { numeric: true, sensitivity: 'base' })
    return [...m]
      .sort(([a], [b]) => (!a !== !b ? (a ? -1 : 1) : coll.compare(a, b)))
      .map(([value, rs]) => ({ value, rows: rs }))
  }, [rows, sorted, groupKey])

  const head = (key: string, label: string) => (
    <th key={key || '·'}>
      <button onClick={() => setSort((s) => ({ key, up: s.key === key ? !s.up : true }))}>
        {label} {sort.key === key && (sort.up ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
      </button>
    </th>
  )
  const save = () => {
    if (edit) onSet(edit.path, edit.key, edit.value)
    setEdit(null)
  }

  return (
    <Sheet onClose={onClose} title={`${dir ? dir.split('/').pop() : 'Увесь сейф'} · таблиця`} wide className="table-sheet">
      <div className="sheet-body">
        {rows.length > 0 && (
          <div className="table-tools">
            <div className="seg">
              <button className={view.mode === 'table' ? 'on' : ''} onClick={() => setView({ ...view, mode: 'table' })}>
                <Rows3 size={14} /> Таблиця
              </button>
              <button className={view.mode === 'board' ? 'on' : ''} onClick={() => setView({ ...view, mode: 'board' })} disabled={!cols.length} title={cols.length ? '' : 'Спершу додайте властивість'}>
                <Columns3 size={14} /> Дошка
              </button>
            </div>
            <label className="tool">
              <span>{view.mode === 'board' ? 'Колонки за' : 'Групувати'}</span>
              <select value={view.mode === 'board' ? groupKey : view.group} onChange={(e) => setView({ ...view, group: e.target.value })}>
                {view.mode === 'table' && <option value="">без груп</option>}
                {cols.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
            <label className="tool filter">
              <Filter size={14} />
              <select value={view.fkey} onChange={(e) => setView({ ...view, fkey: e.target.value })} aria-label="Де шукати">
                <option value="">усюди</option>
                {cols.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <input value={view.fval} placeholder="містить… (— = порожньо)" onChange={(e) => setView({ ...view, fval: e.target.value })} aria-label="Фільтр" />
              {view.fval && (
                <button className="icon" title="Скинути фільтр" onClick={() => setView({ ...view, fval: '' })}>
                  <X size={14} />
                </button>
              )}
            </label>
            <span className="muted small">
              {sorted.length} з {rows.length}
            </span>
          </div>
        )}
        {!rows.length ? (
          <p className="empty-note">У цій папці ще немає нотаток</p>
        ) : view.mode === 'board' && groupKey ? (
          <div className="board">
            {groups.map((g) => (
              <section
                key={g.value || '·'}
                className={`board-col ${drag ? 'drop' : ''}`}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault()
                  if (drag) onSet(drag, groupKey, g.value)
                  setDrag(null)
                }}
              >
                <h4>
                  {g.value || <span className="faint">Без значення</span>} <small>{g.rows.length}</small>
                </h4>
                {g.rows.map((r) => (
                  <article key={r.path} className="board-card" style={mineralStyle(mineralOf(r.path))} draggable onDragStart={() => setDrag(r.path)} onDragEnd={() => setDrag(null)}>
                    <button className="board-title" onClick={() => onOpen(r.path)}>
                      <i /> {stem(r.path)}
                    </button>
                    {[...r.props]
                      .filter(([k, v]) => k !== groupKey && v)
                      .slice(0, 3)
                      .map(([k, v]) => (
                        <small key={k}>
                          {k}: <b>{v}</b>
                        </small>
                      ))}
                    <select className="board-move" value={g.value} onChange={(e) => onSet(r.path, groupKey, e.target.value)} aria-label={`${groupKey}: ${stem(r.path)}`}>
                      {groups.map((x) => (
                        <option key={x.value || '·'} value={x.value}>
                          {x.value || 'Без значення'}
                        </option>
                      ))}
                    </select>
                  </article>
                ))}
              </section>
            ))}
          </div>
        ) : (
          <div className="table-wrap">
            <table className="ptable">
              <thead>
                <tr>
                  {head('', 'Назва')}
                  {cols.map((c) => head(c, c))}
                  <th className="add-col">
                    <form
                      onSubmit={(e) => {
                        e.preventDefault()
                        if (newCol.trim()) setExtra((x) => [...x, newCol.trim()]), setNewCol('')
                      }}
                    >
                      <input value={newCol} placeholder="+ колонка" onChange={(e) => setNewCol(e.target.value)} aria-label="Нова колонка" />
                    </form>
                  </th>
                </tr>
              </thead>
              {groups.map((g) => (
              <tbody key={g.value || '·'}>
                {groupKey && (
                  <tr className="group-row">
                    <th colSpan={cols.length + 2}>
                      {g.value || <span className="faint">Без значення</span>} <small>{g.rows.length}</small>
                    </th>
                  </tr>
                )}
                {g.rows.map((r) => (
                  <tr key={r.path}>
                    <td className="pname" style={mineralStyle(mineralOf(r.path))}>
                      <button onClick={() => onOpen(r.path)} title={r.path}>
                        <i /> {stem(r.path)}
                      </button>
                    </td>
                    {cols.map((c) => {
                      const on = edit?.path === r.path && edit.key === c
                      return (
                        <td key={c} onClick={() => !on && setEdit({ path: r.path, key: c, value: r.props.get(c) ?? '' })}>
                          {on ? (
                            <input
                              autoFocus
                              value={edit.value}
                              onChange={(e) => setEdit({ ...edit, value: e.target.value })}
                              onBlur={save}
                              onKeyDown={(e) => (e.key === 'Enter' ? save() : e.key === 'Escape' && (e.stopPropagation(), setEdit(null)))}
                            />
                          ) : (
                            <span className={r.props.get(c) ? '' : 'faint'}>{r.props.get(c) || '—'}</span>
                          )}
                        </td>
                      )
                    })}
                    <td />
                  </tr>
                ))}
              </tbody>
              ))}
            </table>
          </div>
        )}
        <p className="hint">
          {view.mode === 'board'
            ? 'Колонки дошки — значення вибраної властивості. Перетягніть картку в іншу колонку (або виберіть унизу картки), щоб змінити значення.'
            : 'Колонки — це властивості нотаток (поля вгорі нотатки). Натисніть клітинку, щоб змінити; заголовок — щоб упорядкувати.'}
        </p>
      </div>
    </Sheet>
  )
}
