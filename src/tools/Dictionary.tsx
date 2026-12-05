// Словник: одне поле, мова визначається сама, відповідь — у впорядкованій картці.
//  • англійське слово → значення за частинами мови (dictionaryapi.dev) + відповідні грецькі/гебрейські слова Стронга;
//  • грецьке/гебрейське слово або номер Стронга (G25, H430) → словникова стаття (bolls.life);
//  • українське слово → тлумачні словники (відкриваються на їхніх сайтах: вільного API в них немає).
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ExternalLink, Search, Volume2, CornerDownLeft } from 'lucide-react'
import type { ToolCtx } from './registry'

type Lang = 'en' | 'strong' | 'uk'
type EnEntry = { word: string; phonetic?: string; phonetics?: { text?: string; audio?: string }[]; meanings: { partOfSpeech: string; definitions: { definition: string; example?: string }[]; synonyms?: string[] }[] }
type StrongEntry = { topic: string; definition: string; lexeme: string; transliteration: string; pronunciation: string; short_definition: string }

const POS: Record<string, string> = { noun: 'іменник', verb: 'дієслово', adjective: 'прикметник', adverb: 'прислівник', pronoun: 'займенник', preposition: 'прийменник', conjunction: 'сполучник', interjection: 'вигук', article: 'артикль' }

export function detect(q: string): Lang {
  if (/^[GH]\d{1,5}$/i.test(q) || /[Ͱ-Ͽἀ-῿֐-׿]/.test(q)) return 'strong'
  if (/[а-яіїєґʼ’]/i.test(q)) return 'uk'
  return 'en'
}

const cache = new Map<string, unknown>()
async function getJson<T>(url: string): Promise<T | null> {
  if (cache.has(url)) return cache.get(url) as T
  const res = await fetch(url).catch(() => null)
  if (!res) throw new Error(navigator.onLine ? 'Словник не відповідає. Спробуйте ще раз.' : 'Немає інтернету.')
  if (res.status === 404) return null
  if (!res.ok) throw new Error('Словник не відповідає. Спробуйте ще раз.')
  const data = (await res.json()) as T
  cache.set(url, data)
  return data
}
const strongUrl = (q: string) => `https://bolls.life/dictionary-definition/BDBT/${encodeURIComponent(q)}/`

/** Безпечно переносимо статтю bolls.life: лише списки, абзаци, жирний/курсив; посилання S:G123 — на пошук. */
function clean(html: string, go: (q: string) => void): ReactNode {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  let k = 0
  const walk = (n: Node): ReactNode => {
    if (n.nodeType === Node.TEXT_NODE) return n.textContent
    if (!(n instanceof Element)) return null
    const kids = [...n.childNodes].map(walk)
    const tag = n.tagName.toLowerCase()
    const key = k++
    if (tag === 'a') {
      const m = /^S:([GH]\d+)$/i.exec(n.getAttribute('href') ?? '')
      return m ? (
        <button key={key} className="linkish" onClick={() => go(m[1].toUpperCase())}>
          {kids}
        </button>
      ) : (
        <span key={key}>{kids}</span>
      )
    }
    if (tag === 'ol' || tag === 'ul') return <ol key={key}>{kids}</ol>
    if (tag === 'li') return <li key={key}>{kids}</li>
    if (tag === 'p') return <p key={key}>{kids}</p>
    if (tag === 'b') return <b key={key}>{kids}</b>
    if (tag === 'i') return <i key={key}>{kids}</i>
    if (tag === 'br') return <br key={key} />
    return <span key={key}>{kids}</span>
  }
  return [...doc.body.childNodes].map(walk)
}

/** Лише «Визначення» зі статті (без службових рядків «Original/Transliteration…», які ми показуємо окремо). */
const defPart = (html: string) => {
  const i = html.search(/Definition\s*(<\/b>)?\s*:?/i)
  let s = i >= 0 ? html.slice(html.indexOf(':', i) + 1) : html
  s = s.replace(/^\s*<\/p>/, '')
  const end = s.search(/<p[^>]*>\s*-?\s*(Origin|TWOT|TDNT|Part\(s\) of speech|Strongs)\b|<p class="origin"/i)
  return end > 0 ? s.slice(0, end) : s
}
const strongMeta = (html: string, label: string) => {
  const m = new RegExp(`${label}:\\s*(.*?)<p`, 'i').exec(html)
  return m ? (new DOMParser().parseFromString(m[1], 'text/html').body.textContent ?? '').trim() : ''
}

export default function Dictionary(c: ToolCtx) {
  const [q, setQ] = useState('')
  const [word, setWord] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [en, setEn] = useState<EnEntry[] | null>(null)
  const [strong, setStrong] = useState<StrongEntry[] | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const lang = word ? detect(word) : null

  const go = (w: string) => {
    const s = w.trim()
    if (!s) return
    setQ(s)
    setWord(s)
  }
  useEffect(() => input.current?.focus(), [])
  useEffect(() => {
    if (!word) return
    let on = true
    setBusy(true)
    setError('')
    setEn(null)
    setStrong(null)
    const l = detect(word)
    const jobs: Promise<unknown>[] = []
    if (l === 'en') jobs.push(getJson<EnEntry[]>(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word.toLowerCase())}`).then((r) => on && setEn(r ?? [])))
    if (l === 'en' || l === 'strong') jobs.push(getJson<StrongEntry[]>(strongUrl(/^[gh]\d+$/i.test(word) ? word.toUpperCase() : word)).then((r) => on && setStrong(r ?? [])))
    Promise.all(jobs)
      .catch((e: Error) => on && setError(e.message))
      .finally(() => on && setBusy(false))
    return () => {
      on = false
    }
  }, [word])

  const insert = (md: string) => {
    if (!c.note) return c.say('Спершу відкрийте нотатку')
    void c.append(c.note, md).then(() => c.say('Додано в нотатку', c.note!))
  }

  const enCard = en && en.length > 0 && (
    <section className="dict-sec">
      <header>
        <span className="dict-lang">Англійська</span>
        <h3>{en[0].word}</h3>
        {en[0].phonetic && <span className="faint">{en[0].phonetic}</span>}
        {(() => {
          const audio = en.flatMap((e) => e.phonetics ?? []).find((p) => p.audio)?.audio
          return audio ? (
            <button className="icon" title="Вимова" onClick={() => void new Audio(audio).play().catch(() => {})}>
              <Volume2 size={17} />
            </button>
          ) : null
        })()}
      </header>
      {en
        .flatMap((e) => e.meanings)
        .slice(0, 5)
        .map((m, i) => (
          <div key={i} className="dict-pos">
            <h4>{POS[m.partOfSpeech] ?? m.partOfSpeech}</h4>
            <ol>
              {m.definitions.slice(0, 3).map((d, j) => (
                <li key={j}>
                  {d.definition}
                  {d.example && <i className="dict-ex">«{d.example}»</i>}
                </li>
              ))}
            </ol>
            {!!m.synonyms?.length && (
              <p className="dict-syn">
                Синоніми:{' '}
                {m.synonyms.slice(0, 6).map((s, j) => (
                  <button key={s} className="linkish" onClick={() => go(s)}>
                    {s}
                    {j < Math.min(6, m.synonyms!.length) - 1 ? ', ' : ''}
                  </button>
                ))}
              </p>
            )}
          </div>
        ))}
      <footer>
        <button
          className="btn ghost"
          onClick={() =>
            insert(
              `\n> **${en[0].word}** ${en[0].phonetic ?? ''}\n` +
                en
                  .flatMap((e) => e.meanings)
                  .slice(0, 3)
                  .map((m) => `> *${POS[m.partOfSpeech] ?? m.partOfSpeech}* — ${m.definitions[0]?.definition ?? ''}`)
                  .join('\n>\n') +
                '\n',
            )
          }
        >
          <CornerDownLeft size={15} /> У нотатку
        </button>
      </footer>
    </section>
  )

  // Англійське слово: схожі статті Стронга — коротким списком; грецьке/гебрейське — повна стаття першої
  const strongList = strong && strong.length > 0 && (
    <section className="dict-sec">
      <header>
        <span className="dict-lang">{lang === 'en' ? 'Грецька й гебрейська (Стронг)' : strong[0].topic.startsWith('H') ? 'Гебрейська (Стронг)' : 'Грецька (Стронг)'}</span>
      </header>
      {lang === 'strong' ? (
        <StrongArticle e={strong[0]} go={go} insert={insert} />
      ) : null}
      {(lang === 'en' ? strong : strong.slice(1)).length > 0 && (
        <ul className="dict-strongs">
          {(lang === 'en' ? strong : strong.slice(1)).slice(0, 12).map((e) => (
            <li key={e.topic}>
              <button onClick={() => go(e.topic)}>
                <code>{e.topic}</code>
                <b lang={e.topic.startsWith('H') ? 'he' : 'el'}>{e.lexeme}</b>
                <span className="faint">{e.transliteration}</span>
                <span>{e.short_definition}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )

  const ukCard = lang === 'uk' && (
    <section className="dict-sec">
      <header>
        <span className="dict-lang">Українська</span>
        <h3>{word}</h3>
      </header>
      <p className="hint small">Тлумачні словники відкриються на своїх сайтах:</p>
      <ul className="dict-links">
        {[
          ['Горох — тлумачення', `https://goroh.pp.ua/Тлумачення/${encodeURIComponent(word.toLowerCase())}`],
          ['СУМ — Словник української мови (11 т.)', `https://sum.in.ua/?swrd=${encodeURIComponent(word.toLowerCase())}`],
          ['Горох — синоніми', `https://goroh.pp.ua/Синонім/${encodeURIComponent(word.toLowerCase())}`],
          ['Горох — словозміна й наголос', `https://goroh.pp.ua/Словозміна/${encodeURIComponent(word.toLowerCase())}`],
        ].map(([t, u]) => (
          <li key={u}>
            <a href={u} target="_blank" rel="noreferrer">
              {t} <ExternalLink size={14} />
            </a>
          </li>
        ))}
      </ul>
    </section>
  )

  const nothing = !busy && !error && word && lang !== 'uk' && (!en || !en.length) && (!strong || !strong.length)

  return (
    <div className="tool dict">
      <form className="tool-bar" onSubmit={(e) => (e.preventDefault(), go(q))}>
        <input ref={input} className="input grow" value={q} onChange={(e) => setQ(e.target.value)} placeholder="grace, ἀγάπη, אֱלֹהִים, G25, благодать…" autoComplete="off" spellCheck={false} />
        <button className="btn primary" disabled={!q.trim()}>
          <Search size={16} /> Знайти
        </button>
      </form>
      {!word && (
        <ul className="dict-help">
          <li>
            <b>Англійська</b> — значення за частинами мови, приклади, вимова.
          </li>
          <li>
            <b>Грецька й гебрейська</b> — слово або номер Стронга (<code>G25</code>, <code>H430</code>): оригінал, транслітерація, значення.
          </li>
          <li>
            <b>Українська</b> — посилання на тлумачні словники.
          </li>
        </ul>
      )}
      {busy && <p className="hint">Шукаю…</p>}
      {error && <p className="error">{error}</p>}
      {nothing && <p className="hint">Нічого не знайдено. Перевірте написання.</p>}
      {enCard}
      {strongList}
      {ukCard}
      {word && lang !== 'uk' && <p className="faint small dict-src">Джерела: {lang === 'en' ? 'dictionaryapi.dev (Wiktionary), ' : ''}bolls.life (Strong’s, BDB, Thayer).</p>}
    </div>
  )
}

function StrongArticle({ e, go, insert }: { e: StrongEntry; go(q: string): void; insert(md: string): void }) {
  const pos = strongMeta(e.definition, 'Part\\(s\\) of speech')
  return (
    <div className="dict-strong">
      <div className="dict-word">
        <b lang={e.topic.startsWith('H') ? 'he' : 'el'}>{e.lexeme}</b>
        <span>{e.transliteration}</span>
        <span className="faint">[{e.pronunciation}]</span>
        <code>{e.topic}</code>
      </div>
      <p className="dict-short">
        {e.short_definition}
        {pos && <span className="faint"> · {pos}</span>}
      </p>
      <div className="dict-def">{clean(defPart(e.definition), go)}</div>
      <footer>
        <button className="btn ghost" onClick={() => insert(`\n> **${e.lexeme}** (${e.transliteration}, ${e.topic}) — ${e.short_definition}\n`)}>
          <CornerDownLeft size={15} /> У нотатку
        </button>
      </footer>
    </div>
  )
}
