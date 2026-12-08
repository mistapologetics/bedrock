// Словник: одне поле, мова визначається сама (або вибирається), відповідь — справжня стаття, розібрана на частини.
//  • українська — Вікісловник: наголос, граматика, значення з прикладами, синоніми й антоніми до кожного значення,
//    відмінювання, фразеологізми, споріднені слова, етимологія, переклади;
//  • англійська — значення, вимова, приклади (dictionaryapi.dev / Вікісловник) + переклади українською + біблійні слова Стронга;
//  • грецька й гебрейська — лексикон Стронга на пристрої (працює без інтернету), значення з Вікісловника,
//    розгорнута стаття Тайєра/BDB; відмінкові форми («ἀγάπην») зводяться до словникової («ἀγάπη»).
import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowLeft, CornerDownLeft, ExternalLink, Search, Volume2 } from 'lucide-react'
import type { ToolCtx } from './registry'
import { derivedFrom, isGreek, isHebrew, parseId, searchStrong, type Lang, type Strong } from './dict/strongs'
import { enToUk, enWiki, hebrewTitle, ukLookup, ukSuggest, type WikiPos } from './dict/wiki'
import { equivalents } from './dict/equiv'
import { ukGloss } from './dict/ukgloss'
import { SumCard } from './dict/Sum'

type Mode = 'auto' | 'uk' | 'en' | 'G' | 'H'
type Kind = 'uk' | 'en' | 'G' | 'H'
const MODES: [Mode, string][] = [
  ['auto', 'Авто'],
  ['uk', 'Українська'],
  ['en', 'Англійська'],
  ['G', 'Грецька'],
  ['H', 'Гебрейська'],
]
export function detect(q: string, mode: Mode = 'auto'): Kind {
  if (mode !== 'auto') return mode
  const id = parseId(q)
  if (id) return id.lang
  if (isGreek(q)) return 'G'
  if (isHebrew(q)) return 'H'
  if (/[а-яіїєґ]/i.test(q)) return 'uk'
  return 'en'
}

type Go = (word: string, mode?: Mode) => void
type Insert = (md: string) => void

const POS: Record<string, string> = {
  noun: 'іменник',
  verb: 'дієслово',
  adjective: 'прикметник',
  adverb: 'прислівник',
  pronoun: 'займенник',
  preposition: 'прийменник',
  conjunction: 'сполучник',
  interjection: 'вигук',
  article: 'артикль',
  particle: 'частка',
  numeral: 'числівник',
  'proper noun': 'власна назва',
  participle: 'дієприкметник',
  determiner: 'означальне слово',
}
const pos = (p: string) => POS[p.toLowerCase()] ?? p.toLowerCase()
const RECENT = 'bedrock.dict.recent'
const recentList = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(RECENT) ?? '[]')
  } catch {
    return []
  }
}

function Chips({ list, go, mode }: { list: string[]; go: Go; mode?: Mode }) {
  return (
    <span className="dict-chips">
      {list.map((w) => (
        <button key={w} className="dict-chip" onClick={() => go(w, mode)}>
          {w}
        </button>
      ))}
    </span>
  )
}
const Loading = ({ what }: { what: string }) => <p className="hint dict-wait">{what}</p>

/** Завантажити щось для слова — з помилкою й скасуванням, коли слово змінилося. */
function useLoad<T>(key: string, run: () => Promise<T>) {
  const [st, setSt] = useState<{ key: string; data?: T; err?: string } | null>(null)
  useEffect(() => {
    let on = true
    setSt(null)
    run().then(
      (data) => on && setSt({ key, data }),
      (e: Error) => on && setSt({ key, err: e.message || 'Помилка' }),
    )
    return () => void (on = false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return st?.key === key ? st : null
}

export default function Dictionary(c: ToolCtx) {
  const [q, setQ] = useState('')
  const [mode, setMode] = useState<Mode>('auto')
  const [stack, setStack] = useState<{ word: string; mode: Mode }[]>([])
  const [recent, setRecent] = useState(recentList)
  const input = useRef<HTMLInputElement>(null)
  const cur = stack[stack.length - 1]
  const kind = cur ? detect(cur.word, cur.mode) : null

  useEffect(() => {
    if (c.arg) go(c.arg)
    else input.current?.focus()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const go: Go = (w, m = 'auto') => {
    const word = w.trim()
    if (!word) return
    setQ(word)
    setMode(m)
    setStack((s) => [...s.slice(-30), { word, mode: m }])
    const next = [word, ...recentList().filter((x) => x !== word)].slice(0, 12)
    localStorage.setItem(RECENT, JSON.stringify(next))
    setRecent(next)
  }
  const back = () => {
    const n = stack.slice(0, -1)
    const last = n[n.length - 1]
    if (last) (setQ(last.word), setMode(last.mode))
    setStack(n)
  }
  const insert: Insert = (md) => {
    if (!c.note) return c.say('Спершу відкрийте нотатку')
    void c.append(c.note, md).then(() => c.say('Додано в нотатку', c.note!))
  }

  return (
    <div className="tool dict">
      <form className="tool-bar" onSubmit={(e) => (e.preventDefault(), go(q, mode))}>
        {stack.length > 1 && (
          <button type="button" className="icon" title="Назад" onClick={back}>
            <ArrowLeft size={18} />
          </button>
        )}
        <input ref={input} className="input grow" value={q} onChange={(e) => setQ(e.target.value)} placeholder="благодать, grace, ἀγάπη, חֶסֶד, G26…" autoComplete="off" spellCheck={false} />
        <button className="btn primary" disabled={!q.trim()}>
          <Search size={16} /> Знайти
        </button>
      </form>
      <div className="seg mini dict-modes" aria-label="Мова">
        {MODES.map(([m, label]) => (
          <button key={m} type="button" className={mode === m ? 'on' : ''} onClick={() => (setMode(m), q.trim() && go(q, m))}>
            {label}
          </button>
        ))}
      </div>

      {!cur && (
        <>
          <ul className="dict-help">
            <li>
              <b>Українська</b> — значення з прикладами, наголос, відмінювання, синоніми й антоніми, фразеологізми, етимологія (Вікісловник).
            </li>
            <li>
              <b>Англійська</b> — значення, вимова, приклади, переклад українською й відповідні біблійні слова.
            </li>
            <li>
              <b>Грецька й гебрейська</b> — слово (можна без наголосів і голосних), номер Стронга (<code>G26</code>, <code>H430</code>) або транслітерація (<code>agape</code>, вибравши «Грецька»). Лексикон Стронга працює й без інтернету.
            </li>
          </ul>
          {!!recent.length && (
            <div className="dict-recent">
              <span className="faint small">Нещодавно:</span> <Chips list={recent} go={go} />
            </div>
          )}
        </>
      )}

      {cur && kind === 'uk' && (
        <>
          <EquivCard key={'eq' + cur.word} word={cur.word} go={go} insert={insert} />
          <UkCard key={cur.word} word={cur.word} go={go} insert={insert} />
          <SumCard key={"sum" + cur.word} word={cur.word} insert={insert} />
        </>
      )}
      {cur && kind === 'en' && <EnCard key={cur.word} word={cur.word} go={go} insert={insert} />}
      {cur && (kind === 'G' || kind === 'H') && <StrongCard key={cur.word + kind} q={cur.word} lang={kind} go={go} insert={insert} />}
    </div>
  )
}

// ---------- Українська ----------

/** Як це слово в мовах Біблії й англійській — без потреби писати грецькою чи гебрейською. */
function EquivCard({ word, go, insert }: { word: string; go: Go; insert: Insert }) {
  const st = useLoad(word, async () => equivalents(word, await ukLookup(word).catch(() => null)))
  if (!st) return <Loading what="Шукаю грецькі, гебрейські й англійські відповідники…" />
  if (st.err || !st.data) return null
  const { en, greek, hebrew, curated } = st.data
  if (!en.length && !greek.length && !hebrew.length) return null
  const md = () =>
    `\n> **${word}**` +
    (en.length ? ` — англ. ${en.join(', ')}` : '') +
    [...greek, ...hebrew].map((e) => `\n> - ${e.lemma} (${e.translit}, ${e.id}) — ${ukGloss(e.id) ? ukGloss(e.id) + '; ' : ''}${e.def.replace(/^[\s,;]+/, '').split(';')[0]}`).join('') +
    '\n'
  return (
    <section className="dict-sec dict-equiv">
      <header>
        <span className="dict-lang">Відповідники{curated ? '' : ' · підібрано автоматично'}</span>
        <h3>{word}</h3>
      </header>
      {!!en.length && (
        <p className="dict-rel">
          <span className="faint">Англійською:</span> <Chips list={en} go={go} mode="en" />
        </p>
      )}
      {!!greek.length && (
        <div>
          <h4 className="dict-sub">Грецькою (Новий Заповіт)</h4>
          <StrongList list={greek} go={go} />
        </div>
      )}
      {!!hebrew.length && (
        <div>
          <h4 className="dict-sub">Гебрейською (Старий Заповіт)</h4>
          <StrongList list={hebrew} go={go} />
        </div>
      )}
      <footer>
        <span className="faint small">{curated ? 'Ключові біблійні поняття · Стронг' : 'Через переклади Вікісловника — перевіряйте за статтею'}</span>
        <button className="btn ghost" onClick={() => insert(md())}>
          <CornerDownLeft size={15} /> У нотатку
        </button>
      </footer>
    </section>
  )
}

function UkCard({ word, go, insert }: { word: string; go: Go; insert: Insert }) {
  const st = useLoad(word, async () => {
    const ok = (x: Awaited<ReturnType<typeof ukLookup>>) => (x && (x.senses.length || x.grammar) ? x : null)
    let e = ok(await ukLookup(word))
    if (!e && word !== word.toLowerCase()) e = ok(await ukLookup(word.toLowerCase()))
    let form: { note: string; lemma: string } | null = null
    let en: WikiPos[] = []
    if (!e) {
      // запасне джерело — український розділ англійського Вікісловника: значення англійською й зведення форм («благодаттю» → «благодать»)
      en = await enWiki(word.toLowerCase(), ['Ukrainian']).catch(() => [])
      const f = en.find((x) => x.formOf)
      if (f?.formOf) {
        form = { note: f.defs[0]?.text ?? '', lemma: f.formOf }
        e = ok(await ukLookup(f.formOf))
        if (!e) en = await enWiki(f.formOf, ['Ukrainian']).catch(() => [])
      }
      en = en.filter((x) => !x.formOf)
    }
    return { e, form, en, sugg: e || en.length ? [] : await ukSuggest(word) }
  })
  if (!st) return <Loading what="Шукаю у Вікісловнику…" />
  if (st.err) return <p className="error">{st.err}</p>
  const { e, form, en, sugg } = st.data!
  const formNote = form && (
    <p className="dict-form">
      <b>{word}</b> — {form.note || 'форма слова'}
    </p>
  )
  if (!e && en.length)
    return (
      <>
        {formNote}
        <section className="dict-sec">
          <header>
            <span className="dict-lang">Українська · англійський Вікісловник</span>
            <h3>{form?.lemma ?? word}</h3>
          </header>
          <p className="faint small">В українському Вікісловнику статті немає — значення подано англійською.</p>
          {en.map((m, i) => (
            <div key={i} className="dict-pos">
              <h4>{pos(m.pos)}</h4>
              <ol>
                {m.defs.slice(0, 8).map((d, j) => (
                  <li key={j}>
                    {d.text}
                    {d.examples[0] && <i className="dict-ex">«{d.examples[0]}»</i>}
                  </li>
                ))}
              </ol>
            </div>
          ))}
          <footer>
            <a className="faint small" href={`https://en.wiktionary.org/wiki/${encodeURIComponent(form?.lemma ?? word.toLowerCase())}#Ukrainian`} target="_blank" rel="noreferrer">
              Стаття у Вікісловнику <ExternalLink size={12} />
            </a>
            <a className="faint small" href={`https://sum.in.ua/?swrd=${encodeURIComponent(form?.lemma ?? word.toLowerCase())}`} target="_blank" rel="noreferrer">
              СУМ <ExternalLink size={12} />
            </a>
          </footer>
        </section>
      </>
    )
  if (!e)
    return (
      <section className="dict-sec">
        <header>
          <span className="dict-lang">Українська</span>
          <h3>{word}</h3>
        </header>
        <p className="hint">
          У Вікісловнику немає статті «{word}».{sugg.length ? ' Можливо, ви шукали:' : ' Спробуйте початкову форму слова (називний відмінок, неозначена форма).'}
        </p>
        {!!sugg.length && <Chips list={sugg} go={go} mode="uk" />}
        <p className="faint small">
          Інші словники:{' '}
          <a href={`https://sum.in.ua/?swrd=${encodeURIComponent(word.toLowerCase())}`} target="_blank" rel="noreferrer">
            СУМ <ExternalLink size={12} />
          </a>{' '}
          ·{' '}
          <a href={`https://goroh.pp.ua/Тлумачення/${encodeURIComponent(word.toLowerCase())}`} target="_blank" rel="noreferrer">
            Горох <ExternalLink size={12} />
          </a>
        </p>
      </section>
    )
  const md = () =>
    `\n> **${e.stressed}**${e.grammar ? ` — *${e.grammar.toLowerCase()}*` : ''}\n` +
    e.senses
      .slice(0, 6)
      .map((s, i) => `> ${i + 1}. ${s.text}${s.syn.length ? ` (≈ ${s.syn.slice(0, 4).join(', ')})` : ''}`)
      .join('\n') +
    '\n'
  const rels: [string, keyof Pick<(typeof e.senses)[0], 'syn' | 'ant' | 'hyper' | 'hypo'>][] = [
    ['Синоніми', 'syn'],
    ['Антоніми', 'ant'],
    ['Ширше поняття', 'hyper'],
    ['Вужчі поняття', 'hypo'],
  ]
  return (
    <>
    {formNote}
    <section className="dict-sec">
      <header>
        <span className="dict-lang">Українська · Вікісловник</span>
        <h3>{e.stressed}</h3>
        {e.syllables && e.syllables !== e.stressed && <span className="faint">{e.syllables}</span>}
      </header>
      {e.grammar && <p className="dict-gram">{e.grammar}</p>}
      {!!e.senses.length && (
        <ol className="dict-senses">
          {e.senses.map((s, i) => (
            <li key={i}>
              <span>{s.text}</span>
              {s.examples.slice(0, 2).map((x, j) => (
                <span key={j} className="dict-ex">
                  «{x.text}»{x.source && <span className="faint"> — {x.source}</span>}
                </span>
              ))}
              {rels.map(([label, k]) =>
                s[k].length ? (
                  <span key={k} className="dict-rel">
                    <span className="faint">{label}:</span> <Chips list={s[k]} go={go} mode="uk" />
                  </span>
                ) : null,
              )}
            </li>
          ))}
        </ol>
      )}
      {e.table.length > 1 && (
        <details className="dict-more">
          <summary>Відмінювання</summary>
          <div className="dict-table-wrap">
            <table className="dict-table">
              <tbody>
                {e.table.map((r, i) => (
                  <tr key={i}>{r.map((cell, j) => (i === 0 || j === 0 ? <th key={j}>{cell}</th> : <td key={j}>{cell}</td>))}</tr>
                ))}
              </tbody>
            </table>
          </div>
          {e.morphemes && <p className="faint small">{e.morphemes}</p>}
        </details>
      )}
      {!!e.phrases.length && (
        <details className="dict-more">
          <summary>Вислови й фразеологізми ({e.phrases.length})</summary>
          <ul>
            {e.phrases.map((p, i) => (
              <li key={i}>{p}</li>
            ))}
          </ul>
        </details>
      )}
      {!!e.related.length && (
        <details className="dict-more">
          <summary>Споріднені слова ({e.related.length})</summary>
          <Chips list={e.related} go={go} mode="uk" />
        </details>
      )}
      {e.etymology && (
        <details className="dict-more">
          <summary>Етимологія</summary>
          <p>{e.etymology}</p>
        </details>
      )}
      {!!e.translations.length && (
        <details className="dict-more">
          <summary>Переклади</summary>
          {e.translations.map((t, i) => (
            <div key={i} className="dict-tr">
              {t.gloss && <p className="faint small">{t.gloss}</p>}
              {t.items.map((it) => (
                <p key={it.lang} className="dict-rel">
                  <span className="faint">{it.lang}:</span> <Chips list={it.words} go={go} />
                </p>
              ))}
            </div>
          ))}
        </details>
      )}
      <footer>
        <a className="faint small" href={e.url} target="_blank" rel="noreferrer">
          Стаття у Вікісловнику <ExternalLink size={12} />
        </a>
        <button className="btn ghost" onClick={() => insert(md())}>
          <CornerDownLeft size={15} /> У нотатку
        </button>
      </footer>
    </section>
    </>
  )
}

// ---------- Англійська ----------

type EnEntry = {
  word: string
  phonetic?: string
  phonetics?: { text?: string; audio?: string }[]
  meanings: { partOfSpeech: string; definitions: { definition: string; example?: string }[]; synonyms?: string[]; antonyms?: string[] }[]
}

async function dictApi(word: string): Promise<EnEntry[]> {
  const res = await fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word.toLowerCase())}`).catch(() => null)
  if (!res || !res.ok) return []
  return (await res.json()) as EnEntry[]
}

function EnCard({ word, go, insert }: { word: string; go: Go; insert: Insert }) {
  const st = useLoad(word, async () => {
    const [api, uk, bible] = await Promise.all([dictApi(word), enToUk(word).catch(() => []), /\s/.test(word.trim()) ? [] : searchStrong(word).catch(() => [])])
    // запасний варіант, якщо dictionaryapi.dev слова не знає
    const wiki = api.length ? [] : await enWiki(word, ['English']).catch(() => [])
    return { api, uk, bible: bible.slice(0, 8), wiki }
  })
  if (!st) return <Loading what="Шукаю…" />
  if (st.err) return <p className="error">{st.err}</p>
  const { api, uk, bible, wiki } = st.data!
  if (!api.length && !wiki.length && !uk.length && !bible.length) return <p className="hint">Нічого не знайдено. Перевірте написання.</p>
  const meanings = api.length
    ? api
        .flatMap((e) => e.meanings)
        .map((m) => ({ pos: m.partOfSpeech, defs: m.definitions.map((d) => ({ text: d.definition, example: d.example })), syn: m.synonyms ?? [], ant: m.antonyms ?? [] }))
    : wiki.map((w) => ({ pos: w.pos, defs: w.defs.map((d) => ({ text: d.text, example: d.examples[0] })), syn: [] as string[], ant: [] as string[] }))
  const audio = api.flatMap((e) => e.phonetics ?? []).find((p) => p.audio)?.audio
  const phonetic = api[0]?.phonetic ?? api.flatMap((e) => e.phonetics ?? []).find((p) => p.text)?.text
  const md = () =>
    `\n> **${word}** ${phonetic ?? ''}${uk.length ? ` — ${uk[0].words.slice(0, 3).join(', ')}` : ''}\n` +
    meanings
      .slice(0, 3)
      .map((m) => `> *${pos(m.pos)}* — ${m.defs[0]?.text ?? ''}`)
      .join('\n') +
    '\n'
  return (
    <>
      {(meanings.length > 0 || uk.length > 0) && (
        <section className="dict-sec">
          <header>
            <span className="dict-lang">Англійська</span>
            <h3>{api[0]?.word ?? word}</h3>
            {phonetic && <span className="faint">{phonetic}</span>}
            {audio && (
              <button className="icon" title="Вимова" onClick={() => void new Audio(audio).play().catch(() => {})}>
                <Volume2 size={17} />
              </button>
            )}
          </header>
          {!!uk.length && (
            <div className="dict-uk">
              <h4>Українською</h4>
              {uk.map((g, i) => (
                <p key={i} className="dict-rel">
                  {g.gloss && <span className="faint">{g.gloss}:</span>} <Chips list={g.words} go={go} mode="uk" />
                </p>
              ))}
            </div>
          )}
          {meanings.slice(0, 6).map((m, i) => (
            <div key={i} className="dict-pos">
              <h4>{pos(m.pos)}</h4>
              <ol>
                {m.defs.slice(0, 4).map((d, j) => (
                  <li key={j}>
                    {d.text}
                    {d.example && <i className="dict-ex">«{d.example}»</i>}
                  </li>
                ))}
              </ol>
              {!!m.syn.length && (
                <p className="dict-rel">
                  <span className="faint">Синоніми:</span> <Chips list={m.syn.slice(0, 8)} go={go} mode="en" />
                </p>
              )}
              {!!m.ant.length && (
                <p className="dict-rel">
                  <span className="faint">Антоніми:</span> <Chips list={m.ant.slice(0, 6)} go={go} mode="en" />
                </p>
              )}
            </div>
          ))}
          <footer>
            <span className="faint small">dictionaryapi.dev · Вікісловник</span>
            <button className="btn ghost" onClick={() => insert(md())}>
              <CornerDownLeft size={15} /> У нотатку
            </button>
          </footer>
        </section>
      )}
      {!!bible.length && (
        <section className="dict-sec">
          <header>
            <span className="dict-lang">Біблійні слова · Стронг</span>
          </header>
          <StrongList list={bible} go={go} />
        </section>
      )}
    </>
  )
}

// ---------- Грецька й гебрейська ----------

function StrongList({ list, go }: { list: Strong[]; go: Go }) {
  return (
    <ul className="dict-strongs">
      {list.map((e) => (
        <li key={e.id}>
          <button onClick={() => go(e.id)}>
            <code>{e.id}</code>
            <b lang={e.lang === 'H' ? 'he' : 'grc'} dir={e.lang === 'H' ? 'rtl' : undefined}>
              {e.lemma}
            </b>
            <span className="faint">{e.translit}</span>
            <span>
              {ukGloss(e.id) && <b className="dict-ukg">{ukGloss(e.id)}. </b>}
              {e.def.replace(/^[\s,;]+/, '').slice(0, 110)}
            </span>
          </button>
        </li>
      ))}
    </ul>
  )
}

const plainId = (id: string) => id.replace(/^([GH])0+/, '$1')
/** Посилання «G1537», «H08012» у тексті походження — кнопки. */
function withRefs(s: string, go: Go): ReactNode {
  return s.split(/\b([GH]0*\d{1,5})\b/).map((p, i) =>
    i % 2 ? (
      <button key={i} className="linkish" onClick={() => go(plainId(p))}>
        {plainId(p)}
      </button>
    ) : (
      <Fragment key={i}>{p}</Fragment>
    ),
  )
}

const WIKI_LANGS: Record<Lang, string[]> = { G: ['Ancient Greek', 'Koine Greek'], H: ['Hebrew', 'Aramaic'] }
const LANG_NAME: Record<string, string> = { 'Ancient Greek': 'давньогрецька', 'Koine Greek': 'койне', Hebrew: 'гебрейська', Aramaic: 'арамейська' }

function StrongCard({ q, lang, go, insert }: { q: string; lang: Lang; go: Go; insert: Insert }) {
  const st = useLoad(`${lang}:${q}`, async () => {
    let list = await searchStrong(q, lang)
    let formOf: { form: string; lemma: string; note: string } | null = null
    // відмінкова чи дієслівна форма — Вікісловник скаже, від якого слова
    if (!parseId(q) && (isGreek(q) || isHebrew(q))) {
      const same = (a: string) => (lang === 'G' ? a.normalize('NFC') === q.normalize('NFC') : hebrewTitle(a) === hebrewTitle(q))
      if (!list.some((e) => same(e.lemma))) {
        const w = await enWiki(lang === 'H' ? hebrewTitle(q) : q, WIKI_LANGS[lang]).catch(() => [] as WikiPos[])
        const f = w.find((x) => x.formOf)
        if (f?.formOf) {
          const hits = await searchStrong(f.formOf, lang)
          if (hits.length) {
            formOf = { form: q, lemma: f.formOf, note: f.defs[0]?.text ?? '' }
            list = [...hits, ...list.filter((e) => !hits.includes(e))]
          }
        }
      }
    }
    return { list, formOf }
  })
  if (!st) return <Loading what="Шукаю в лексиконі Стронга…" />
  if (st.err) return <p className="error">{st.err}</p>
  const { list, formOf } = st.data!
  if (!list.length)
    return (
      <p className="hint">
        У лексиконі Стронга такого слова немає. Спробуйте словникову форму, номер (G26, H430) або транслітерацію з вибраною мовою «{lang === 'G' ? 'Грецька' : 'Гебрейська'}».
      </p>
    )
  return (
    <>
      {formOf && (
        <p className="dict-form">
          <b lang={lang === 'H' ? 'he' : 'grc'}>{formOf.form}</b> — {formOf.note || 'форма слова'}
        </p>
      )}
      <StrongArticle key={list[0].id} e={list[0]} go={go} insert={insert} />
      {list.length > 1 && (
        <section className="dict-sec">
          <header>
            <span className="dict-lang">Інші збіги</span>
          </header>
          <StrongList list={list.slice(1, 15)} go={go} />
        </section>
      )}
    </>
  )
}

function StrongArticle({ e, go, insert }: { e: Strong; go: Go; insert: Insert }) {
  const he = e.lang === 'H'
  const st = useLoad(e.id, async () => {
    const [derived, wiki] = await Promise.all([derivedFrom(e), enWiki(he ? hebrewTitle(e.lemma) : e.lemma, WIKI_LANGS[e.lang]).catch(() => [] as WikiPos[])])
    return { derived, wiki: wiki.filter((w) => !w.formOf) }
  })
  const [full, setFull] = useState<ReactNode>(null)
  const [fullBusy, setFullBusy] = useState(false)
  const loadFull = async () => {
    if (full || fullBusy) return
    setFullBusy(true)
    try {
      const res = await fetch(`https://bolls.life/dictionary-definition/BDBT/${e.id}/`)
      const data = (await res.json()) as { topic: string; definition: string }[]
      const hit = data.find((d) => plainId(d.topic) === e.id) ?? data[0]
      setFull(hit ? clean(defPart(hit.definition), go) : <p className="hint">Розгорнутої статті немає.</p>)
    } catch {
      setFull(<p className="hint">Не вдалося завантажити. Перевірте інтернет.</p>)
    } finally {
      setFullBusy(false)
    }
  }
  const def = e.def.replace(/^[\s,;]+/, '')
  const uk = ukGloss(e.id)
  const md = `\n> **${e.lemma}** (${e.translit}${e.pron ? `, [${e.pron}]` : ''}, ${e.id}) — ${uk ? uk + '; ' : ''}${def}${e.kjv ? `\n> *KJV:* ${e.kjv}` : ''}\n`
  return (
    <section className="dict-sec">
      <header>
        <span className="dict-lang">
          {he ? 'Гебрейська' : 'Грецька'} · Стронг {e.id}
        </span>
      </header>
      <div className="dict-word">
        <b lang={he ? 'he' : 'grc'} dir={he ? 'rtl' : undefined}>
          {e.lemma}
        </b>
        <span>{e.translit}</span>
        {e.pron && <span className="faint">[{e.pron}]</span>}
      </div>
      {uk && <p className="dict-uk-main">{uk}</p>}
      <p className="dict-short">{def}</p>
      {e.kjv && (
        <p className="dict-rel">
          <span className="faint">У KJV перекладено як:</span> {e.kjv}
        </p>
      )}
      {e.deriv && (
        <p className="dict-rel">
          <span className="faint">Походження:</span> {withRefs(e.deriv, go)}
        </p>
      )}
      {!!st?.data?.wiki.length && (
        <div className="dict-wiki">
          {st.data.wiki.slice(0, 3).map((w, i) => (
            <div key={i} className="dict-pos">
              <h4>
                {pos(w.pos)} <span className="faint">· {LANG_NAME[w.language] ?? w.language} · Вікісловник</span>
              </h4>
              <ol>
                {w.defs.slice(0, 5).map((d, j) => (
                  <li key={j}>{d.text}</li>
                ))}
              </ol>
            </div>
          ))}
        </div>
      )}
      {!!st?.data?.derived.length && (
        <details className="dict-more">
          <summary>Слова, утворені від нього ({st.data.derived.length})</summary>
          <StrongList list={st.data.derived} go={go} />
        </details>
      )}
      <details className="dict-more" onToggle={(ev) => ev.currentTarget.open && void loadFull()}>
        <summary>Розгорнута стаття ({he ? 'BDB' : 'Тайєр'})</summary>
        {fullBusy ? <p className="hint">Завантажую…</p> : <div className="dict-def">{full}</div>}
      </details>
      <footer>
        <span className="faint small">Стронг (Open Scriptures, CC BY-SA) · Вікісловник · bolls.life</span>
        <button className="btn ghost" onClick={() => insert(md)}>
          <CornerDownLeft size={15} /> У нотатку
        </button>
      </footer>
    </section>
  )
}

/** Безпечно переносимо статтю bolls.life: лише списки, абзаци, жирний/курсив; посилання S:G123 — на пошук. */
function clean(html: string, go: Go): ReactNode {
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
        <button key={key} className="linkish" onClick={() => go(plainId(m[1].toUpperCase()))}>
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
/** Лише «Визначення» зі статті (без службових рядків «Original/Transliteration…», які показані окремо). */
const defPart = (html: string) => {
  const i = html.search(/Definition\s*(<\/b>)?\s*:?/i)
  let s = i >= 0 ? html.slice(html.indexOf(':', i) + 1) : html
  s = s.replace(/^\s*<\/p>/, '')
  const end = s.search(/<p[^>]*>\s*-?\s*(Origin|TWOT|TDNT|Part\(s\) of speech|Strongs)\b|<p class="origin"/i)
  return end > 0 ? s.slice(0, end) : s
}
