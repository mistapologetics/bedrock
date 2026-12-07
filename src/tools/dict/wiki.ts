// Вікісловник (CC BY-SA): справжні статті, розібрані на частини, а не посилання.
//  • uk.wiktionary.org — українські слова: наголос, граматика, значення з прикладами, синоніми/антоніми до кожного
//    значення, відмінювання, фразеологізми, споріднені слова, етимологія, переклади;
//  • en.wiktionary.org — значення англійських, давньогрецьких і гебрейських слів, «яка це форма якого слова»,
//    а також переклади англійських слів українською.
// Обидва сайти дозволяють запити з браузера (CORS).

const HEAD = { 'Api-User-Agent': 'Bedrock notes (https://bedrock.mistapologetics.com)' }
const cache = new Map<string, Promise<unknown>>()
function getJson<T>(url: string): Promise<T | null> {
  if (!cache.has(url))
    cache.set(
      url,
      (async () => {
        const res = await fetch(url, { headers: HEAD }).catch(() => null)
        if (!res) throw new Error('Немає зв’язку зі словником. Перевірте інтернет.')
        if (res.status === 404) return null
        if (!res.ok) throw new Error('Словник не відповідає. Спробуйте ще раз.')
        return res.json()
      })().catch((e) => (cache.delete(url), Promise.reject(e))),
    )
  return cache.get(url) as Promise<T | null>
}

const text = (n: Node | null | undefined) => (n?.textContent ?? '').replace(/\s+/g, ' ').trim()
const html2text = (h: string) => text(new DOMParser().parseFromString(h, 'text/html').body)
const tidy = (s: string) => s.replace(/\s+([,.;:!?])/g, '$1').replace(/\s+/g, ' ').trim()
/** «щедроти, дари; ласка» → ['щедроти','дари','ласка'] */
const words = (s: string) =>
  s
    .split(/[,;]/)
    .map((w) => w.replace(/[*?]+/g, '').trim())
    .filter((w) => w && w !== '-' && w.length < 60)

// ---------- Українська (uk.wiktionary) ----------

export type UkSense = { text: string; examples: { text: string; source: string }[]; syn: string[]; ant: string[]; hyper: string[]; hypo: string[] }
export type UkEntry = {
  title: string
  /** «бла-го-да́ть» — склади й наголос */
  syllables: string
  /** «благода́ть» */
  stressed: string
  grammar: string
  morphemes: string
  table: string[][]
  senses: UkSense[]
  phrases: string[]
  related: string[]
  etymology: string
  translations: { gloss: string; items: { lang: string; code: string; words: string[] }[] }[]
  url: string
}

const UK_API = 'https://uk.wiktionary.org/w/api.php?format=json&formatversion=2&origin=*'
const TR_LANGS: Record<string, string> = { en: 'Англійська', grc: 'Давньогрецька', el: 'Грецька', he: 'Іврит', hbo: 'Давньоєврейська', la: 'Латина', de: 'Німецька', pl: 'Польська' }

/** Розбити статтю на розділи за заголовками (усередині розділу мови «Українська»). */
function sections(root: Element) {
  const blocks = [...root.children]
  // розділ потрібної мови: від заголовка першого рівня «Українська» до наступного заголовка першого рівня
  const h1 = blocks.findIndex((b) => b.classList.contains('mw-heading1') && /українська/i.test(text(b.querySelector('h1'))))
  const anyH1 = blocks.some((b) => b.classList.contains('mw-heading1'))
  if (anyH1 && h1 < 0) return null
  let part = h1 >= 0 ? blocks.slice(h1 + 1) : blocks
  const next = part.findIndex((b) => b.classList.contains('mw-heading1'))
  if (next >= 0) part = part.slice(0, next)
  const map = new Map<string, Element[]>()
  let cur = ''
  for (const b of part) {
    if (b.classList.contains('mw-heading')) {
      cur = text(b.querySelector('h2, h3, h4, h5')).replace(/\[.*?\]$/, '').trim()
      continue
    }
    ;(map.get(cur) ?? map.set(cur, []).get(cur)!).push(b)
  }
  const all = document.createElement('div')
  part.forEach((b) => all.append(b.cloneNode(true)))
  return { map, all }
}
const pick = (map: Map<string, Element[]>, re: RegExp) => [...map].find(([k]) => re.test(k))?.[1] ?? []
const wrap = (els: Element[]) => {
  const d = document.createElement('div')
  els.forEach((e) => d.append(e.cloneNode(true)))
  return d
}
const listItems = (els: Element[]) =>
  [...wrap(els).querySelectorAll('li')]
    .map((li) => tidy(text(li)))
    .filter((s) => s && !/^\?+$/.test(s))

const ukCache = new Map<string, Promise<UkEntry | null>>()
/** Стаття українського Вікісловника (запит один на слово — і картка, і відповідники беруть із пам'яті). */
export function ukLookup(word: string): Promise<UkEntry | null> {
  const w = word.trim()
  let p = ukCache.get(w)
  if (!p) {
    p = ukFetch(w)
    p.catch(() => ukCache.delete(w))
    ukCache.set(w, p)
  }
  return p
}
async function ukFetch(w: string): Promise<UkEntry | null> {
  const data = await getJson<{ parse?: { title: string; text: string }; error?: unknown }>(`${UK_API}&action=parse&redirects=1&prop=text&page=${encodeURIComponent(w)}`)
  if (!data?.parse) return null
  const doc = new DOMParser().parseFromString(data.parse.text, 'text/html')
  const root = doc.querySelector('.mw-parser-output') ?? doc.body
  root.querySelectorAll('style, .mw-editsection, sup.reference, [style*="display: none"], [style*="display:none"]').forEach((n) => n.remove())
  const s = sections(root)
  if (!s) return null
  const { map, all } = s

  // наголос і граматика
  const morph = wrap(pick(map, /морфо/i))
  const paras = [...morph.querySelectorAll(':scope > p')].map((p) => tidy(text(p))).filter(Boolean)
  const syllables = text(morph.querySelector(':scope > p > b'))
  const grammar = (paras.find((p) => /іменник|дієслово|прикметник|прислівник|займенник|числівник|частка|сполучник|прийменник|вигук|присудков/i.test(p)) ?? '').replace(/\s*\(тип відмінювання.*?\)/i, '').replace(/\s*\.\s*$/, '')
  const morphemes = paras.find((p) => /^(корінь|префікс|суфікс)/i.test(p)) ?? ''
  const tbl = morph.querySelector('table')
  const table = tbl
    ? [...tbl.querySelectorAll('tr')].map((tr) => [...tr.querySelectorAll('th, td')].map((c) => tidy(text(c)))).filter((r) => r.some(Boolean))
    : []

  // синоніми / антоніми / гіпероніми / гіпоніми — окремо до кожного значення (виноски з групами ≈ ≠ ▲ ▼)
  const group = (g: string) => [...all.querySelectorAll(`ol.references[data-mw-group="${g}"] > li`)].map((li) => words(text(li.querySelector('.reference-text'))))
  const syn = group('≈'), ant = group('≠'), hyper = group('▲'), hypo = group('▼')

  const senses: UkSense[] = []
  const ol = wrap(pick(map, /^значення/i)).querySelector('ol')
  for (const li of ol ? [...ol.children].filter((c) => c.tagName === 'LI') : []) {
    const examples = [...li.querySelectorAll('.example-fullblock')].map((ex) => {
      const body = ex.querySelector('.example-block')
      const det = body?.querySelector('.example-details')
      const src = tidy(text(det))
      det?.remove()
      const t = tidy(text(body))
      body?.remove()
      if (src) return { text: t, source: src }
      return { text: t, source: tidy(text(ex).replace(/^[\s◆ ]+/, '')) }
    })
    const c = li.cloneNode(true) as Element
    c.querySelectorAll('ol, ul, .example-fullblock').forEach((n) => n.remove())
    const t = tidy(text(c).replace(/◆.*$/, ''))
    if (!t || /^\?+$/.test(t)) continue
    const i = senses.length
    senses.push({ text: t, examples: examples.filter((e) => e.text), syn: syn[i] ?? [], ant: ant[i] ?? [], hyper: hyper[i] ?? [], hypo: hypo[i] ?? [] })
  }

  const phrases = [...listItems(pick(map, /фразеолог|словосполуч/i)), ...listItems(pick(map, /колокац/i)), ...listItems(pick(map, /прислів/i))].slice(0, 20)
  const related = listItems(pick(map, /споріднені/i))
    .flatMap((l) => l.replace(/^[^:]{1,30}:\s*/, '').split(/[,;]/))
    .map((x) => x.trim())
    .filter(Boolean)
    .slice(0, 30)
  const etymology = tidy(text(wrap(pick(map, /етимолог/i))))
  const translations = [...wrap(pick(map, /^переклад/i)).querySelectorAll('table')]
    .map((t) => {
      const items: { lang: string; code: string; words: string[] }[] = []
      const by = new Map<string, string[]>()
      t.querySelectorAll('[lang]').forEach((el) => {
        const l = el.getAttribute('lang')!
        if (!TR_LANGS[l]) return
        const w = tidy(text(el))
        if (w && !(by.get(l) ?? []).includes(w)) (by.get(l) ?? by.set(l, []).get(l)!).push(w)
      })
      for (const [l, ws] of by) items.push({ lang: TR_LANGS[l], code: l, words: ws })
      return { gloss: tidy(text(t.querySelector('.block-head'))), items }
    })
    .filter((t) => t.items.length)

  const title = data.parse.title
  return {
    title,
    syllables,
    stressed: syllables.replace(/-/g, '') || title,
    grammar,
    morphemes,
    table,
    senses,
    phrases,
    related,
    etymology: /^(від\s*)?\?+$/i.test(etymology) ? '' : etymology,
    translations,
    url: `https://uk.wiktionary.org/wiki/${encodeURIComponent(title)}`,
  }
}

/** Схожі статті: спершу за початком слова, потім — сторінки, де це слово трапляється (напр., у таблиці відмінювання). */
export async function ukSuggest(word: string): Promise<string[]> {
  const w = word.trim()
  const [open, search] = await Promise.all([
    getJson<[string, string[]]>(`${UK_API}&action=opensearch&namespace=0&limit=8&search=${encodeURIComponent(w)}`).catch(() => null),
    getJson<{ query?: { search: { title: string }[] } }>(`${UK_API}&action=query&list=search&srnamespace=0&srlimit=8&srsearch=${encodeURIComponent(`"${w}"`)}`).catch(() => null),
  ])
  const out = [...(search?.query?.search.map((r) => r.title) ?? []), ...(open?.[1] ?? [])]
  return [...new Set(out)].filter((t) => t.toLowerCase() !== w.toLowerCase() && !t.includes(':')).slice(0, 10)
}

// ---------- en.wiktionary: англійська, давньогрецька, гебрейська ----------

export type WikiPos = { language: string; pos: string; defs: { text: string; examples: string[] }[]; formOf: string | null }
type RestDef = { partOfSpeech: string; language: string; definitions: { definition: string; examples?: string[] }[] }

const EN_REST = 'https://en.wiktionary.org/api/rest_v1/page/definition/'
/** Значення з англійського Вікісловника для потрібних мов («English», «Ancient Greek», «Koine Greek», «Hebrew»). */
export async function enWiki(word: string, languages: string[]): Promise<WikiPos[]> {
  const data = await getJson<Record<string, RestDef[]>>(EN_REST + encodeURIComponent(word.trim().replace(/ /g, '_')))
  if (!data) return []
  const out: WikiPos[] = []
  for (const list of Object.values(data))
    for (const e of list) {
      if (!languages.includes(e.language)) continue
      let formOf: string | null = null
      const defs = e.definitions
        .map((d) => {
          const doc = new DOMParser().parseFromString(d.definition, 'text/html')
          // посилання на словникову форму; «accusative», «singular» ведуть у глосарій — їх пропускаємо
          const link =
            doc.querySelector('.form-of-definition-link a') ??
            [...doc.querySelectorAll('.form-of-definition a[href*="/wiki/"]')].filter((a) => !/\/wiki\/(Appendix|Wiktionary):/.test(a.getAttribute('href') ?? '')).pop()
          if (link && !formOf) formOf = decodeURIComponent((link.getAttribute('href') ?? '').replace(/^\.?\/wiki\//, '').replace(/#.*$/, '')).replace(/_/g, ' ') || text(link)
          return { text: tidy(text(doc.body)), examples: (d.examples ?? []).map(html2text).filter(Boolean).slice(0, 2) }
        })
        .filter((d) => d.text)
      if (defs.length) out.push({ language: e.language, pos: e.partOfSpeech, defs, formOf })
    }
  return out
}

/** Переклади англійського слова українською, згруповані за значеннями (таблиці перекладів Вікісловника). */
export async function enToUk(word: string): Promise<{ gloss: string; words: string[] }[]> {
  const w = word.trim()
  const parse = (h: string) => {
    const doc = new DOMParser().parseFromString(h, 'text/html')
    return [...doc.querySelectorAll('table.translations')]
      .map((t) => ({
        gloss: (t.getAttribute('data-gloss') ?? '').trim(),
        words: [...new Set([...t.querySelectorAll('[lang="uk"]')].map((e) => tidy(text(e))).filter((x) => x && !/^\(/.test(x)))],
      }))
      .filter((g) => g.words.length)
  }
  const API = 'https://en.wiktionary.org/w/api.php?format=json&formatversion=2&origin=*&action=parse&prop=text&redirects=1&page='
  const main = await getJson<{ parse?: { text: string } }>(API + encodeURIComponent(w)).catch(() => null)
  let groups = main?.parse ? parse(main.parse.text) : []
  // у великих статтях переклади винесено на окрему сторінку «слово/translations»
  if (!groups.length && main?.parse?.text.includes('/translations')) {
    const sub = await getJson<{ parse?: { text: string } }>(API + encodeURIComponent(`${w}/translations`)).catch(() => null)
    if (sub?.parse) groups = parse(sub.parse.text)
  }
  // в англійському Вікісловнику української немає — шукаємо українські статті, де це слово стоїть серед перекладів
  if (!groups.length && /^[a-z][a-z -]*$/i.test(w)) {
    const r = await getJson<{ query?: { search: { title: string }[] } }>(`${UK_API}&action=query&list=search&srnamespace=0&srlimit=8&srsearch=${encodeURIComponent(`insource:"en=[[${w.toLowerCase()}]]"`)}`).catch(() => null)
    const words = r?.query?.search.map((x) => x.title).filter((t) => /[а-яіїєґ]/i.test(t)) ?? []
    if (words.length) groups = [{ gloss: '', words }]
  }
  return groups.slice(0, 8)
}

/** Гебрейські заголовки у Вікісловнику — без голосних (חסד, а не חֶסֶד). */
export const hebrewTitle = (s: string) => s.replace(/[֑-ׇ]/g, '')
