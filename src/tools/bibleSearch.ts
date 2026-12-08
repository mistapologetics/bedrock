// Пошук слова по всій Біблії. Переклад завантажується один раз архівом із bolls.life (2–3 МБ) і лежить на пристрої,
// тож далі пошук миттєвий і без інтернету. Відмінки враховано тими самими правилами, що й у «Глосарії»:
// «благодать» знайде й «благодаті», «благодаттю».
import { unzipSync, strFromU8 } from 'fflate'
import { createStore, get, set } from 'idb-keyval'
import { wordPattern } from '../glossary'

export type Verse = [book: number, chapter: number, verse: number, text: string]
export type Hit = { book: number; chapter: number; verse: number; text: string }
const store = createStore('bedrock-bible-full', 'tr')
const loaded = new Map<string, Promise<Verse[]>>()

export function bibleText(tr: string): Promise<Verse[]> {
  let p = loaded.get(tr)
  if (!p) {
    p = (async () => {
      const hit = await get<Verse[]>(tr, store)
      if (hit?.length) return hit
      const res = await fetch(`https://bolls.life/static/translations/${tr}.zip`).catch(() => null)
      if (!res?.ok) throw new Error(navigator.onLine ? 'Не вдалося завантажити переклад для пошуку.' : 'Для першого пошуку потрібен інтернет — переклад завантажиться один раз.')
      const files = unzipSync(new Uint8Array(await res.arrayBuffer()))
      const name = Object.keys(files).find((n) => n.endsWith('.json'))
      if (!name) throw new Error('Архів перекладу без тексту.')
      const raw = JSON.parse(strFromU8(files[name])) as { book: number; chapter: number; verse: number; text: string }[]
      const list: Verse[] = raw.map((v) => [v.book, v.chapter, v.verse, v.text.replace(/<sup>.*?<\/sup>/gi, '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()])
      await set(tr, list, store)
      return list
    })()
    p.catch(() => loaded.delete(tr))
    loaded.set(tr, p)
  }
  return p
}

/** Регулярний вираз для запиту: кожне слово — з відмінками; кілька слів — підряд. */
export function queryRe(q: string): RegExp | null {
  const words = q.trim().split(/\s+/).filter(Boolean)
  if (!words.length) return null
  try {
    return new RegExp(`(?<![\\p{L}\\p{N}])${words.map(wordPattern).join('[\\s\\p{P}]+')}(?![\\p{L}\\p{N}])`, 'giu')
  } catch {
    return null
  }
}

export async function searchBible(tr: string, q: string): Promise<Hit[]> {
  const re = queryRe(q)
  if (!re) return []
  const out: Hit[] = []
  for (const [book, chapter, verse, text] of await bibleText(tr)) {
    re.lastIndex = 0
    if (re.test(text)) out.push({ book, chapter, verse, text })
  }
  return out
}
