// Біблія поруч: розділ українською й поруч — KJV з номерами Стронга. Натиснете англійське слово —
// і видно, яке грецьке чи гебрейське слово стоїть в оригіналі й що воно означає (лексикон на пристрої).
// Можна також поставити поруч грецький (TR) чи гебрейський (WLC) текст. Вірш — у нотатку одним дотиком.
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { ArrowLeft, ChevronLeft, ChevronRight, CornerDownLeft, X } from 'lucide-react'
import { createStore, get, set } from 'idb-keyval'
import { bookName, CHAPTERS, chapter, findRefs, TRANSLATIONS } from '../bible'
import { byId, type Strong } from './dict/strongs'
import { ukGloss } from './dict/ukgloss'
import { queryRe, searchBible, type Hit } from './bibleSearch'
import type { ToolCtx } from './registry'

type Tok = { text: string; ids: string[] }
type Row = { verse: number; left?: string; right?: Tok[] | string }
const raw = createStore('bedrock-bible-raw', 'chapters')
const RIGHT = [
  { id: 'KJV', name: 'KJV + Стронг' },
  { id: 'NKJV', name: 'NKJV' },
  { id: 'TR', name: 'Грецький (TR)' },
  { id: 'WLC', name: 'Гебрейський (WLC)' },
]
type Found = { q: string; tr: string; list: Hit[]; shown: number; busy: boolean; err?: string }
const PAGE = 100
/** Текст знахідки з підсвіченими збігами. */
function marked(text: string, q: string) {
  const re = queryRe(q)
  if (!re) return text
  const out: ReactNode[] = []
  let last = 0
  for (const m of text.matchAll(re)) {
    if (m.index! > last) out.push(text.slice(last, m.index))
    out.push(<mark key={m.index}>{m[0]}</mark>)
    last = m.index! + m[0].length
  }
  out.push(text.slice(last))
  return out
}
const BOOKS = Array.from({ length: 66 }, (_, i) => i + 1)
const POS = 'bedrock.bibleside'

/** KJV з тегами <S>123</S>: фраза перед тегом перекладає слово з цим номером. */
function tokens(html: string, lang: 'G' | 'H'): Tok[] {
  const s = html.replace(/<sup>.*?<\/sup>/gi, '').replace(/<br\s*\/?>/gi, ' ').replace(/<(?!\/?S>)[^>]+>/g, '')
  const out: Tok[] = []
  // пробіл після тегу — це пробіл перед наступним словом, тож його не з'їдаємо (хіба що далі ще тег)
  const re = /([^<]*?)((?:<S>\d+<\/S>(?:\s+(?=<S>))?)+)/g
  let last = 0
  for (let m = re.exec(s); m; m = re.exec(s)) {
    const ids = [...m[2].matchAll(/<S>(\d+)<\/S>/g)].map((x) => lang + Number(x[1]))
    const text = m[1]
    const lead = /^\s*/.exec(text)![0]
    if (lead) out.push({ text: lead, ids: [] })
    if (text.trim()) out.push({ text: text.trim(), ids })
    last = re.lastIndex
  }
  if (last < s.length) out.push({ text: s.slice(last), ids: [] })
  return out
}

async function rawChapter(tr: string, book: number, ch: number): Promise<{ verse: number; text: string }[]> {
  const key = `${tr}/${book}/${ch}`
  const hit = await get<{ verse: number; text: string }[]>(key, raw)
  if (hit) return hit
  const res = await fetch(`https://bolls.life/get-text/${tr}/${book}/${ch}/`).catch(() => null)
  if (!res?.ok) throw new Error(navigator.onLine ? 'Не вдалося завантажити текст.' : 'Немає інтернету — цей розділ ще не завантажено.')
  const list = ((await res.json()) as { verse: number; text: string }[]).map((v) => ({ verse: v.verse, text: v.text }))
  if (!list.length) throw new Error('У цьому перекладі такого розділу немає.')
  await set(key, list, raw)
  return list
}

export default function BibleSide(c: ToolCtx) {
  const saved = JSON.parse(localStorage.getItem(POS) ?? 'null') as { book: number; ch: number; left: string; right: string } | null
  // c.arg — «книга:розділ[:вірш]» (відкрито з картки вірша, плану читання, пошуку)
  const start = /^(\d+):(\d+)(?::(\d+))?/.exec(c.arg ?? '')
  const [book, setBook] = useState(start ? Number(start[1]) : (saved?.book ?? 43))
  const [ch, setCh] = useState(start ? Number(start[2]) : (saved?.ch ?? 1))
  const [hl, setHl] = useState<number | null>(start?.[3] ? Number(start[3]) : null)
  const [found, setFound] = useState<Found | null>(null)
  const [left, setLeft] = useState(saved?.left ?? c.bibleTr)
  const [right, setRight] = useState(saved?.right ?? 'KJV')
  const [rows, setRows] = useState<Row[] | null>(null)
  const [err, setErr] = useState('')
  const [word, setWord] = useState<{ text: string; list: Strong[] } | null>(null)
  const [picked, setPicked] = useState<Set<number>>(new Set())
  const [jump, setJump] = useState('')
  const max = CHAPTERS[book - 1] ?? 1
  const lang: 'G' | 'H' = book >= 40 ? 'G' : 'H'
  // гебрейський текст є лише для Старого Заповіту, грецький — для Нового
  const rightOk = !(right === 'TR' && book < 40) && !(right === 'WLC' && book >= 40)

  useEffect(() => {
    localStorage.setItem(POS, JSON.stringify({ book, ch, left, right }))
    let on = true
    setRows(null)
    setErr('')
    setWord(null)
    setPicked(new Set())
    const l = chapter(left, book, ch).catch((e: Error) => (on && setErr(e.message), []))
    const r = rightOk
      ? right === 'KJV'
        ? rawChapter('KJV', book, ch).then((vs) => vs.map((v) => ({ verse: v.verse, toks: tokens(v.text, lang) })))
        : chapter(right, book, ch).then((vs) => vs.map((v) => ({ verse: v.verse, text: v.text })))
      : Promise.resolve([])
    void Promise.all([l, r.catch(() => [])]).then(([lv, rv]) => {
      if (!on) return
      const map = new Map<number, Row>()
      for (const v of lv) map.set(v.verse, { verse: v.verse, left: v.text })
      for (const v of rv as ({ verse: number; toks: Tok[] } | { verse: number; text: string })[]) {
        const row = map.get(v.verse) ?? map.set(v.verse, { verse: v.verse }).get(v.verse)!
        row.right = 'toks' in v ? v.toks : v.text
      }
      setRows([...map.values()].sort((a, b) => a.verse - b.verse))
    })
    return () => void (on = false)
  }, [book, ch, left, right, rightOk, lang])

  const go = (b: number, cc: number) => {
    if (cc < 1) {
      if (b > 1) (setBook(b - 1), setCh(CHAPTERS[b - 2]))
      return
    }
    if (cc > (CHAPTERS[b - 1] ?? 1)) {
      if (b < 66) (setBook(b + 1), setCh(1))
      return
    }
    setBook(b)
    setCh(cc)
  }
  // після завантаження розділу — прокрутити до вибраного вірша
  useEffect(() => {
    if (!rows || hl === null) return
    document.getElementById('bv-' + hl)?.scrollIntoView({ block: 'center' })
  }, [rows, hl])

  const doJump = () => {
    const q = jump.trim()
    if (!q) return
    const r = /\d/.test(q) ? findRefs(/\d+:\d+/.test(q) ? q : q + ':1')[0]?.ref : undefined
    if (r) {
      setBook(r.book)
      setCh(r.chapter)
      setHl(/\d+:\d+/.test(q) ? (r.verses[0] ?? null) : null)
      setJump('')
      setFound(null)
      return
    }
    void search(q)
  }
  // Пошук слова (з відмінками) по всій Біблії у вибраному перекладі — текст перекладу лежить на пристрої
  const search = async (q: string) => {
    setFound({ q, tr: left, list: [], shown: PAGE, busy: true })
    try {
      const list = await searchBible(left, q)
      setFound({ q, tr: left, list, shown: PAGE, busy: false })
    } catch (e) {
      setFound({ q, tr: left, list: [], shown: PAGE, busy: false, err: (e as Error).message })
    }
  }
  const openHit = (h: Hit) => {
    setBook(h.book)
    setCh(h.chapter)
    setHl(h.verse)
    setFound(null)
  }
  const showWord = async (t: Tok) => {
    const list = (await Promise.all(t.ids.map((id) => byId(id).catch(() => null)))).filter((e): e is Strong => !!e)
    setWord({ text: t.text, list })
  }
  const togglePick = (v: number) =>
    setPicked((p) => {
      const n = new Set(p)
      if (n.has(v)) n.delete(v)
      else n.add(v)
      return n
    })
  const leftName = TRANSLATIONS.find((t) => t.id === left)?.name ?? left
  const insertPicked = () => {
    const vs = (rows ?? []).filter((r) => picked.has(r.verse) && r.left)
    if (!vs.length) return
    const nums = vs.map((r) => r.verse)
    const label = `${bookName(book)} ${ch}:${nums.length > 1 && nums[nums.length - 1] - nums[0] === nums.length - 1 ? `${nums[0]}-${nums[nums.length - 1]}` : nums.join(',')}`
    const md = `\n> ${vs.map((r) => (vs.length > 1 ? `${r.verse} ` : '') + r.left).join(' ')}\n> — *${label}, ${leftName}*\n`
    if (!c.note) return c.say('Спершу відкрийте нотатку')
    void c.append(c.note, md).then(() => (c.say('Додано в нотатку', c.note!), setPicked(new Set())))
  }
  const insertWord = (e: Strong) => {
    if (!c.note) return c.say('Спершу відкрийте нотатку')
    const md = `\n> **${e.lemma}** (${e.translit}, ${e.id}) — ${ukGloss(e.id) ? ukGloss(e.id) + '; ' : ''}${e.def.replace(/^[\s,;]+/, '')}\n> *${bookName(book)} ${ch}* · у KJV: ${word?.text ?? ''}\n`
    void c.append(c.note, md).then(() => c.say('Додано в нотатку', c.note!))
  }
  const title = useMemo(() => `${bookName(book)} ${ch}`, [book, ch])

  return (
    <div className="tool bside">
      <div className="tool-bar">
        <button className="icon" title="Попередній розділ" onClick={() => go(book, ch - 1)}>
          <ChevronLeft size={18} />
        </button>
        <select className="input" value={book} onChange={(e) => go(Number(e.target.value), 1)} aria-label="Книга">
          {BOOKS.map((b) => (
            <option key={b} value={b}>
              {bookName(b)}
            </option>
          ))}
        </select>
        <select className="input" value={ch} onChange={(e) => go(book, Number(e.target.value))} aria-label="Розділ">
          {Array.from({ length: max }, (_, i) => (
            <option key={i + 1} value={i + 1}>
              {i + 1}
            </option>
          ))}
        </select>
        <button className="icon" title="Наступний розділ" onClick={() => go(book, ch + 1)}>
          <ChevronRight size={18} />
        </button>
        <form className="bside-jump" onSubmit={(e) => (e.preventDefault(), doJump())}>
          <input className="input" value={jump} onChange={(e) => setJump(e.target.value)} placeholder="Рим 8 або слово: благодать" aria-label="Перейти до місця або знайти слово" />
        </form>
      </div>
      <div className="tool-bar bside-trs">
        <select className="input" value={left} onChange={(e) => setLeft(e.target.value as typeof left)} aria-label="Переклад ліворуч">
          {TRANSLATIONS.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
        <span className="faint">поруч з</span>
        <select className="input" value={right} onChange={(e) => setRight(e.target.value)} aria-label="Текст праворуч">
          {RIGHT.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
        {right === 'KJV' && <span className="hint small">Натисніть англійське слово — побачите слово оригіналу.</span>}
      </div>

      {word && (
        <div className="bside-word">
          <button className="icon bside-close" title="Закрити" onClick={() => setWord(null)}>
            <X size={16} />
          </button>
          <p className="faint small">У KJV: «{word.text}»</p>
          {!word.list.length && <p className="hint">Номера Стронга в лексиконі не знайшлося.</p>}
          {word.list.map((e) => (
            <div key={e.id} className="bside-strong">
              <div className="dict-word">
                <b lang={e.lang === 'H' ? 'he' : 'grc'} dir={e.lang === 'H' ? 'rtl' : undefined}>
                  {e.lemma}
                </b>
                <span>{e.translit}</span>
                <code className="faint">{e.id}</code>
              </div>
              {ukGloss(e.id) && <p className="dict-uk-main">{ukGloss(e.id)}</p>}
              <p className="dict-short">{e.def.replace(/^[\s,;]+/, '')}</p>
              {e.kjv && (
                <p className="dict-rel">
                  <span className="faint">У KJV перекладено як:</span> {e.kjv}
                </p>
              )}
              <button className="btn ghost" onClick={() => insertWord(e)}>
                <CornerDownLeft size={15} /> У нотатку
              </button>
            </div>
          ))}
        </div>
      )}

      {found && (
        <div className="bside-found">
          <div className="bside-found-head">
            <button className="btn ghost" onClick={() => setFound(null)}>
              <ArrowLeft size={15} /> До розділу
            </button>
            <span>
              «{found.q}» · {TRANSLATIONS.find((t) => t.id === found.tr)?.name ?? found.tr}
              {!found.busy && !found.err && <span className="faint"> — текстів: {found.list.length}</span>}
            </span>
          </div>
          {found.err && <p className="error">{found.err}</p>}
          {!found.busy && !found.err && !found.list.length && <p className="hint">Нічого не знайдено. Спробуйте іншу форму слова або синонім.</p>}
          <ul className="bside-hits">
            {found.list.slice(0, found.shown).map((h) => (
              <li key={`${h.book}:${h.chapter}:${h.verse}`}>
                <button onClick={() => openHit(h)}>
                  <b>
                    {bookName(h.book)} {h.chapter}:{h.verse}
                  </b>{' '}
                  {marked(h.text, found.q)}
                </button>
              </li>
            ))}
          </ul>
          {found.busy && <p className="hint dict-wait">Шукаю… (першого разу переклад завантажується на пристрій — 2–3 МБ)</p>}
          {!found.busy && found.list.length > found.shown && (
            <button className="btn ghost" onClick={() => setFound({ ...found, shown: found.shown + PAGE })}>
              Показати ще ({found.list.length - found.shown})
            </button>
          )}
        </div>
      )}

      {!found && err && <p className="error">{err}</p>}
      {!found && !rows && !err && <p className="hint dict-wait">Завантажую {title}…</p>}
      {!found && rows && (
        <div className={`bside-text ${rightOk ? '' : 'one'}`}>
          <h3>{title}</h3>
          {!rightOk && <p className="hint small">{right === 'TR' ? 'Грецький текст є лише для Нового Заповіту.' : 'Гебрейський текст є лише для Старого Заповіту.'}</p>}
          {rows.map((r) => (
            <div key={r.verse} id={'bv-' + r.verse} className={`bside-row ${picked.has(r.verse) ? 'on' : ''} ${hl === r.verse ? 'hl' : ''}`}>
              <button className="bside-n" title="Позначити текст" onClick={() => togglePick(r.verse)}>
                {r.verse}
              </button>
              <p className="bside-l">{r.left}</p>
              {rightOk && (
                <p className="bside-r" lang={right === 'TR' ? 'grc' : right === 'WLC' ? 'he' : 'en'} dir={right === 'WLC' ? 'rtl' : undefined}>
                  {typeof r.right === 'string'
                    ? r.right
                    : r.right?.map((t, i) =>
                        t.ids.length ? (
                          <button key={i} className="bside-w" onClick={() => void showWord(t)}>
                            {t.text}
                          </button>
                        ) : (
                          <span key={i}>{t.text}</span>
                        ),
                      )}
                </p>
              )}
            </div>
          ))}
        </div>
      )}
      {picked.size > 0 && (
        <div className="bside-bar">
          <span>Позначено текстів: {picked.size}</span>
          <button className="btn primary" onClick={insertPicked}>
            <CornerDownLeft size={15} /> У нотатку
          </button>
          <button className="btn ghost" onClick={() => setPicked(new Set())}>
            Скасувати
          </button>
        </div>
      )}
    </div>
  )
}

