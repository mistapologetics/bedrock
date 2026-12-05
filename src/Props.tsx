// Властивості нотатки (поля вгорі) і вигляд папки таблицею — як бази в Notion, але у звичайних .md-файлах.
import { useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, Plus, X } from 'lucide-react'
import { splitFrontmatter, stem, type Prop } from './md'
import { mineralOf, mineralStyle } from './strata'
import { Sheet } from './ui'

// ---------- Поля вгорі нотатки ----------

export function Properties({ props, onChange, suggest }: { props: Prop[]; onChange(p: Prop[]): void; suggest: string[] }) {
  const [adding, setAdding] = useState(false)
  const set = (i: number, patch: Partial<Prop>) => onChange(props.map((p, j) => (j === i ? { ...p, ...patch } : p)))
  const free = suggest.filter((k) => !props.some((p) => p.key === k)).slice(0, 6)
  const add = (key: string) => {
    setAdding(false)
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
    return [...rows].sort((a, b) => {
      const x = val(a)
      const y = val(b)
      if (!x !== !y) return x ? -1 : 1 // порожні — внизу
      return coll.compare(x, y) * (sort.up ? 1 : -1)
    })
  }, [rows, sort])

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
        {!rows.length ? (
          <p className="empty-note">У цій папці ще немає нотаток</p>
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
              <tbody>
                {sorted.map((r) => (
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
            </table>
          </div>
        )}
        <p className="hint">Колонки — це властивості нотаток (поля вгорі нотатки). Натисніть клітинку, щоб змінити; заголовок — щоб упорядкувати.</p>
      </div>
    </Sheet>
  )
}
