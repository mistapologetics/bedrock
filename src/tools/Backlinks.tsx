// Зворотні посилання: хто посилається на цю нотатку, де її назву згадано без посилання, і нотатки-«сироти».
import { useMemo, useState } from 'react'
import { isNote, linksTo, outgoing, resolve, snippet, stem } from '../md'
import type { ToolCtx } from './registry'

const plain = (t: string) => t.replace(/\[\[([^\]|]*)(\|[^\]]*)?\]\]/g, '$1').replace(/[*_`>#]+/g, '').replace(/\s+/g, ' ')

export default function Backlinks(c: ToolCtx) {
  const [tab, setTab] = useState<'in' | 'orphan'>(c.note ? 'in' : 'orphan')
  const name = c.note ? stem(c.note) : ''

  const incoming = useMemo(() => {
    if (!c.note) return { linked: [], mentions: [] as [string, string][] }
    const linked: [string, string][] = []
    const mentions: [string, string][] = []
    const low = name.toLowerCase()
    for (const [p, md] of c.index) {
      if (p === c.note || !isNote(p)) continue
      if (linksTo(md, name) || linksTo(md, c.note.replace(/\.md$/i, ''))) linked.push([p, plain(snippet(md, `[[${name}`, 110))])
      else if (low.length > 3 && md.toLowerCase().includes(low)) mentions.push([p, plain(snippet(md, name, 110))])
    }
    return { linked, mentions: mentions.slice(0, 30) }
  }, [c.index, c.note, name])

  const orphans = useMemo(() => {
    const notes = c.files.filter(isNote)
    const hasIn = new Set<string>()
    const hasOut = new Set<string>()
    for (const [p, md] of c.index) {
      if (!isNote(p)) continue
      for (const t of outgoing(md)) {
        const to = resolve(t, notes)
        if (to && to !== p) (hasIn.add(to), hasOut.add(p))
      }
    }
    return notes.filter((p) => !hasIn.has(p) && !hasOut.has(p) && (c.index.get(p) ?? '').trim().length > 0)
  }, [c.files, c.index])

  const row = (p: string, hint: string) => (
    <button key={p} className="list-row" onClick={() => c.open(p)}>
      <span className="list-name">{stem(p)}</span>
      <span className="list-hint">{hint}</span>
    </button>
  )
  return (
    <div className="tool backlinks">
      <div className="seg">
        <button className={tab === 'in' ? 'on' : ''} onClick={() => setTab('in')}>Хто посилається</button>
        <button className={tab === 'orphan' ? 'on' : ''} onClick={() => setTab('orphan')}>Без зв’язків ({orphans.length})</button>
      </div>
      {tab === 'in' ? (
        !c.note ? <p className="hint">Відкрийте нотатку, щоб побачити, хто на неї посилається.</p> : (
          <>
            <h4 className="look-h">Посилаються на «{name}» — {incoming.linked.length}</h4>
            <div className="list">{incoming.linked.map(([p, s]) => row(p, s))}</div>
            {!incoming.linked.length && <p className="faint small">Поки ніхто. Напишіть [[{name}]] в іншій нотатці.</p>}
            {!!incoming.mentions.length && (
              <>
                <h4 className="look-h">Згадують без посилання — {incoming.mentions.length}</h4>
                <div className="list">{incoming.mentions.map(([p, s]) => row(p, s))}</div>
              </>
            )}
          </>
        )
      ) : (
        <>
          <p className="hint">Нотатки, які ні на що не посилаються й на які ніхто не посилається. Може, їх варто з’єднати з іншими.</p>
          <div className="list">{orphans.map((p) => row(p, p.includes('/') ? p.split('/')[0] : ''))}</div>
          {!orphans.length && <p className="faint small">Усі нотатки з’єднані.</p>}
        </>
      )}
    </div>
  )
}
