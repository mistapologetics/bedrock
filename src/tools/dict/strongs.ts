// Лексикон Стронга (грецька й гебрейська), що живе на пристрої: завантажується один раз (~0,75 МБ),
// далі лежить в IndexedDB і працює без інтернету. Джерело: Strong (1890/1894), JSON від Open Scriptures, CC BY-SA.
import { createStore, get, set } from 'idb-keyval'

export type Lang = 'G' | 'H'
/** freq — скільки разів номер трапляється в KJV із номерами Стронга (уживаність слова в Біблії) */
export type Strong = { id: string; lang: Lang; n: number; lemma: string; translit: string; pron: string; def: string; kjv: string; deriv: string; freq: number }
type Row = [number, string, string, string, string, string, string, number?]
type Lex = { list: Strong[]; byNum: Map<number, Strong>; byLemma: Map<string, Strong[]>; byTranslit: Map<string, Strong[]> }

const VERSION = 3
const store = createStore('bedrock-dict', 'data')
const loading: Partial<Record<Lang, Promise<Lex>>> = {}

/** Грецьке слово без наголосів і придихів, з однаковою сигмою — щоб «αγαπη» знаходило «ἀγάπη». */
export const foldGreek = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/ς/g, 'σ')
/** Гебрейське слово без голосних і наголосів, кінцеві літери — як звичайні. */
const FINAL: Record<string, string> = { ך: 'כ', ם: 'מ', ן: 'נ', ף: 'פ', ץ: 'צ' }
export const foldHebrew = (s: string) => s.replace(/[֑-ׇ]/g, '').replace(/[ךםןףץ]/g, (c) => FINAL[c])
const foldLatin = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[ʼʽʾʿ'’`-]/g, '')
export const isGreek = (s: string) => /[Ͱ-Ͽἀ-῿]/.test(s)
export const isHebrew = (s: string) => /[֐-׿]/.test(s)
const foldFor = (lang: Lang, s: string) => (lang === 'G' ? foldGreek(s) : foldHebrew(s))

async function load(lang: Lang): Promise<Lex> {
  const key = `strongs-${lang}-${VERSION}`
  let data = (await get<{ rows: Row[] }>(key, store).catch(() => undefined)) ?? null
  if (!data) {
    const res = await fetch(`/dict/strongs-${lang.toLowerCase()}.json`).catch(() => null)
    if (!res?.ok) throw new Error('Не вдалося завантажити лексикон Стронга. Потрібен інтернет — лише першого разу.')
    data = (await res.json()) as { rows: Row[] }
    await set(key, data, store).catch(() => {})
  }
  const lex: Lex = { list: [], byNum: new Map(), byLemma: new Map(), byTranslit: new Map() }
  const add = (m: Map<string, Strong[]>, k: string, e: Strong) => (m.get(k) ?? m.set(k, []).get(k)!).push(e)
  for (const [n, lemma, translit, pron, def, kjv, deriv, freq = 0] of data.rows) {
    const e: Strong = { id: `${lang}${n}`, lang, n, lemma, translit, pron, def, kjv, deriv, freq }
    lex.list.push(e)
    lex.byNum.set(n, e)
    add(lex.byLemma, foldFor(lang, lemma), e)
    add(lex.byTranslit, foldLatin(translit), e)
  }
  return lex
}
export const lexicon = (lang: Lang) => (loading[lang] ??= load(lang).catch((e) => (delete loading[lang], Promise.reject(e))))

/** «G26», «H0430», «g 26» → { lang, n } */
export const parseId = (q: string) => {
  const m = /^\s*([GHgh])\s*0*(\d{1,5})\s*$/.exec(q)
  return m ? { lang: m[1].toUpperCase() as Lang, n: Number(m[2]) } : null
}
export async function byId(id: string) {
  const p = parseId(id)
  return p ? ((await lexicon(p.lang)).byNum.get(p.n) ?? null) : null
}

/** Слова, утворені від цього (у кого в походженні є посилання на нього). */
export async function derivedFrom(e: Strong) {
  const lex = await lexicon(e.lang)
  const re = new RegExp(`\\b${e.lang}0*${e.n}\\b`)
  return lex.list
    .filter((x) => x !== e && re.test(x.deriv))
    .sort((a, b) => b.freq - a.freq)
    .slice(0, 30)
}

/**
 * Який зі збігів без огляду на голосні показати першим: точне написання; «майже» точне (сеґол≈цере, патах≈камец —
 * у Стронга слова часто в паузальній формі); звичайне слово раніше за власне ім’я.
 */
const looseVowels = (s: string) =>
  s
    .normalize('NFC')
    .replace(/[֑-ֽ֯]/g, '')
    .replace(/[ֱֶ]/g, 'ֵ')
    .replace(/[ֳַ]/g, 'ָ')
function rank(q: string, e: Strong) {
  let r = 0
  if (e.lemma.normalize('NFC') === q.normalize('NFC')) r += 3
  else if (e.lang === 'H' && looseVowels(e.lemma) === looseVowels(q)) r += 2
  if (!/^\p{Lu}/u.test(e.translit)) r += 2
  return r + uses(e)
}
/** Бал за вживаність: 0 (не трапляється) … ~2,5 (тисячі разів) — щоб звичне слово йшло раніше за рідкісне. */
export const uses = (e: Strong) => Math.log10(1 + e.freq) / 1.5

/**
 * Пошук: номер Стронга; грецьке/гебрейське слово (без огляду на наголоси, придихи й голосні);
 * латиницею — транслітерація («agape») або англійське значення («love»).
 */
export async function searchStrong(q: string, only?: Lang): Promise<Strong[]> {
  const id = await byId(q).catch(() => null)
  if (id) return [id]
  const s = q.trim()
  if (!s) return []
  const langs: Lang[] = only ? [only] : isGreek(s) ? ['G'] : isHebrew(s) ? ['H'] : ['G', 'H']
  const out: Strong[] = []
  const seen = new Set<string>()
  const push = (list: Strong[] | undefined) => list?.forEach((e) => !seen.has(e.id) && (seen.add(e.id), out.push(e)))
  for (const lang of langs) {
    const lex = await lexicon(lang)
    if (isGreek(s) || isHebrew(s)) {
      const k = foldFor(lang, s)
      push([...(lex.byLemma.get(k) ?? [])].sort((a, b) => rank(s, b) - rank(s, a)))
      // початок слова — якщо точного збігу немає або їх мало
      if (out.length < 8) push(lex.list.filter((e) => foldFor(lang, e.lemma).startsWith(k)).sort((a, b) => a.lemma.length - b.lemma.length || b.freq - a.freq).slice(0, 12))
    } else {
      const k = foldLatin(s)
      push(lex.byTranslit.get(k))
      const word = new RegExp(`(^|[^a-z])${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z]|$)`, 'i')
      // спершу ті, де це слово — серед перекладів KJV, потім — у визначенні
      // хто «справді» перекладається цим словом: окремий пункт у KJV, слово на початку визначення,
      // а з рівних — уживаніше (довший перелік перекладів KJV = частіше в тексті)
      const score = (e: Strong) => {
        const items = e.kjv.split(/[,;]/).map((x) => x.replace(/\[[^\]]*\]|\([^)]*\)|^X\s/g, '').trim().toLowerCase())
        let r = items.some((x) => x === k) ? 4 : items.some((x) => x.startsWith(k)) ? 2 : 0
        const head = e.def.split(/[;:]/)[0]
        if (word.test(head)) r += 2
        if (/^\p{Lu}/u.test(e.translit)) r -= 3
        return r + uses(e) * 1.5
      }
      push(lex.list.filter((e) => word.test(e.kjv)).sort((a, b) => score(b) - score(a)).slice(0, 12))
      push(lex.list.filter((e) => word.test(e.def)).sort((a, b) => b.freq - a.freq).slice(0, 8))
    }
  }
  return out.slice(0, 20)
}

/** Пункти перекладу KJV одного слова: «mount(-ain), hill [idiom]» → mount, mountain, hill. */
export const kjvItems = (e: Strong) =>
  e.kjv.split(/[,;]/).flatMap((raw) => {
    const x = raw
      .replace(/\[[^\]]*\]|^\s*X\s/g, '')
      .trim()
      .toLowerCase()
      .replace(/[.!?]+$/, '')
    const out = [x.replace(/\([^)]*\)/g, '').replace(/\s+/g, ' ').trim()]
    const m = /^([a-z' -]+)\(-([a-z]+)\)/.exec(x)
    if (m) out.push(m[1].trim() + m[2])
    return out.filter(Boolean)
  })

/** Усі слова лексикону, які KJV перекладає цим англійським словом. */
export async function byKjv(word: string, lang: Lang) {
  const k = word.trim().toLowerCase()
  const lex = await lexicon(lang)
  const stem = k.slice(0, Math.max(3, k.length - 4))
  return lex.list.filter((e) => e.kjv.toLowerCase().includes(stem) && kjvItems(e).includes(k))
}
