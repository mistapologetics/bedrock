// Тлумачення з «Словника української мови в 11 томах» (СУМ-11). Сторінку slovnyk.ua браузер узяти не може (немає CORS),
// тож запит іде через сервер МІСТ, який розбирає статтю на значення, приклади й фразеологізми.
import { useEffect, useState } from 'react'
import { CornerDownLeft, ExternalLink } from 'lucide-react'
import { MIST_URL } from '../../sync'

type Example = { t: string; c?: string }
type Shade = { label?: string; text: string; ex: Example[] }
type Sense = { n?: string; label?: string; def: string; ex: Example[]; shades: Shade[] }
type Article = { head: string; gram: string; senses: Sense[]; phrases: { t: string; m: string }[] }
export type SumResult = { ok: true; word: string; source: string; url: string; articles: Article[] }

const cache = new Map<string, Promise<SumResult | null>>()
export function sumLookup(word: string): Promise<SumResult | null> {
  const w = word.trim().toLowerCase()
  let p = cache.get(w)
  if (!p) {
    p = fetch(`${MIST_URL}/api/bedrock/sum?w=${encodeURIComponent(w)}`).then(async (r) => {
      if (r.status === 404) return null
      const d = (await r.json().catch(() => null)) as (SumResult & { error?: string }) | null
      if (!r.ok || !d?.ok) throw new Error(d?.error || 'Словник не відповідає')
      return d
    })
    p.catch(() => cache.delete(w))
    cache.set(w, p)
  }
  return p
}

const Ex = ({ e }: { e: Example }) => (
  <i className="dict-ex">
    «{e.t}»{e.c && <span className="faint"> ({e.c})</span>}
  </i>
)

export function SumCard({ word, insert }: { word: string; insert(md: string): void }) {
  const [st, setSt] = useState<{ data?: SumResult | null; err?: string } | null>(null)
  const [more, setMore] = useState(false)
  useEffect(() => {
    let on = true
    setSt(null)
    sumLookup(word).then(
      (data) => on && setSt({ data }),
      (e: Error) => on && setSt({ err: e.message }),
    )
    return () => void (on = false)
  }, [word])
  if (!st) return <p className="hint dict-wait">Шукаю в Словнику української мови (СУМ)…</p>
  // словники не завжди відповідають серверу — тоді лише прямі посилання на статтю
  if (st.err)
    return (
      <p className="faint small dict-sum-links">
        Тлумачення СУМ:{' '}
        <a href={`https://goroh.pp.ua/Тлумачення/${encodeURIComponent(word.toLowerCase())}`} target="_blank" rel="noreferrer">
          Горох <ExternalLink size={12} />
        </a>{' '}
        ·{' '}
        <a href={`https://slovnyk.ua/${encodeURIComponent(word.toLowerCase())}`} target="_blank" rel="noreferrer">
          Словник.ua <ExternalLink size={12} />
        </a>
      </p>
    )
  const d = st.data
  if (!d) return null
  const md = () =>
    d.articles
      .map(
        (a) =>
          `\n> **${a.head}**${a.gram ? ` — *${a.gram}*` : ''}\n` +
          a.senses
            .slice(0, 6)
            .map((s, i) => `> ${s.n ?? i + 1 + '.'} ${s.label ? `*${s.label}* ` : ''}${s.def}`)
            .join('\n'),
      )
      .join('\n>') + `\n> — *СУМ*\n`
  return (
    <section className="dict-sec dict-sum">
      <header>
        <span className="dict-lang">Тлумачення · {d.source}</span>
        <h3>{d.word}</h3>
      </header>
      {d.articles.map((a, ai) => (
        <div key={ai} className="dict-pos">
          {(d.articles.length > 1 || a.gram) && (
            <h4>
              {a.head} {a.gram && <span className="faint">{a.gram}</span>}
            </h4>
          )}
          <ol>
            {a.senses.map((s, i) => (
              <li key={i}>
                {s.label && <em className="faint">{s.label} </em>}
                {s.def}
                {s.ex.slice(0, more ? 3 : 1).map((e, j) => (
                  <Ex key={j} e={e} />
                ))}
                {s.shades.map((sh, j) => (
                  <p key={j} className="dict-shade">
                    ‖ {sh.label && <em className="faint">{sh.label} </em>}
                    {sh.text}
                    {more && sh.ex[0] && <Ex e={sh.ex[0]} />}
                  </p>
                ))}
              </li>
            ))}
          </ol>
          {!!a.phrases.length && (
            <p className="dict-rel">
              <span className="faint">Фразеологізми:</span>{' '}
              {a.phrases.map((p, i) => (
                <span key={i}>
                  {i > 0 && ' · '}
                  <b>{p.t}</b> — {p.m}
                </span>
              ))}
            </p>
          )}
        </div>
      ))}
      <footer>
        <button className="btn ghost small" onClick={() => setMore((x) => !x)}>
          {more ? 'Менше прикладів' : 'Більше прикладів'}
        </button>
        <a className="faint small" href={d.url} target="_blank" rel="noreferrer">
          slovnyk.ua <ExternalLink size={12} />
        </a>
        <button className="btn ghost" onClick={() => insert(md())}>
          <CornerDownLeft size={15} /> У нотатку
        </button>
      </footer>
    </section>
  )
}
