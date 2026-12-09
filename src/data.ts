// Службові дані сейфу:
//  - налаштування (кольори пластів, закріплені нотатки) — файл .bedrock/settings.json, синхронізується;
//  - кошик — видалене лежить у .bedrock/trash 30 днів (лише на цьому пристрої);
//  - історія версій нотаток — у сховищі браузера (лише на цьому пристрої).
import { createStore, del, entries, get, set } from 'idb-keyval'
import { dayKey } from './tasks'
import { baseName, dirName, join, type Vault } from './vault'
import type { Mineral } from './strata'

export const APP_DIR = '.bedrock'
export const SETTINGS = `${APP_DIR}/settings.json`
export const ATTACH_DIR = 'Вкладення'

// ---------- Налаштування ----------

/** modules — увімкнені модулі (напр. 'bible'), bible — вибраний переклад. */
export type Settings = { colors: Record<string, Mineral>; pinned: string[]; modules: string[]; bible?: string }
export const emptySettings = (): Settings => ({ colors: {}, pinned: [], modules: [] })

export function parseSettings(text: string | null): Settings {
  try {
    const o = JSON.parse(text ?? '') as Partial<Settings>
    return {
      colors: o.colors && typeof o.colors === 'object' ? o.colors : {},
      pinned: Array.isArray(o.pinned) ? o.pinned.filter((x): x is string => typeof x === 'string') : [],
      modules: Array.isArray(o.modules) ? o.modules.filter((x): x is string => typeof x === 'string') : [],
      ...(typeof o.bible === 'string' ? { bible: o.bible } : {}),
    }
  } catch {
    return emptySettings()
  }
}

export const stringifySettings = (s: Settings) => JSON.stringify(s, null, 2) + '\n'

export const readSettings = async (v: Vault) => parseSettings(await v.read(SETTINGS).catch(() => null))
export async function writeSettings(v: Vault, s: Settings) {
  await v.mkdir(APP_DIR).catch(() => {})
  await v.write(SETTINGS, stringifySettings(s))
}

/** Налаштування змінили на двох пристроях: беремо обидва (наші кольори важливіші, закріплене — об'єднуємо). */
export function mergeSettings(mine: string, theirs: string) {
  const a = parseSettings(mine)
  const b = parseSettings(theirs)
  return stringifySettings({
    colors: { ...b.colors, ...a.colors },
    pinned: [...new Set([...a.pinned, ...b.pinned])],
    modules: [...new Set([...a.modules, ...b.modules])],
    ...((a.bible ?? b.bible) ? { bible: a.bible ?? b.bible } : {}),
  })
}

// ---------- Кошик ----------

const TRASH_DIR = `${APP_DIR}/trash`
const TRASH_INDEX = `${APP_DIR}/trash.json`
export const TRASH_DAYS = 30
export type TrashItem = { id: string; path: string; isDir: boolean; t: number }

let queue: Promise<unknown> = Promise.resolve()
const locked = <T>(fn: () => Promise<T>): Promise<T> => {
  const run = queue.then(fn, fn)
  queue = run.catch(() => {})
  return run
}

const readIndex = async (v: Vault): Promise<TrashItem[]> => {
  try {
    const list = JSON.parse(await v.read(TRASH_INDEX))
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}
const writeIndex = async (v: Vault, list: TrashItem[]) => {
  await v.mkdir(APP_DIR).catch(() => {})
  await v.write(TRASH_INDEX, JSON.stringify(list))
}
const stored = (item: TrashItem) => join(TRASH_DIR, item.id, baseName(item.path))

export const listTrash = (v: Vault) => readIndex(v).then((l) => l.sort((a, b) => b.t - a.t))

/** Перенести файл або папку в кошик. */
export const toTrash = (v: Vault, path: string, isDir: boolean) =>
  locked(async () => {
    const item: TrashItem = { id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, path, isDir, t: Date.now() }
    await v.mkdir(join(TRASH_DIR, item.id))
    await v.move(path, stored(item))
    await writeIndex(v, [...(await readIndex(v)), item])
    return item
  })

/** Повернути з кошика на старе місце (якщо там уже щось є — з позначкою «відновлено»). Повертає новий шлях. */
export const restoreTrash = (v: Vault, item: TrashItem) =>
  locked(async () => {
    let to = item.path
    if (await v.exists(to)) {
      const ext = item.isDir ? '' : (/\.[^.]+$/.exec(baseName(to))?.[0] ?? '')
      const stemName = baseName(to).slice(0, baseName(to).length - ext.length)
      for (let i = 1; ; i++) {
        to = join(dirName(item.path), `${stemName} (відновлено${i > 1 ? ' ' + i : ''})${ext}`)
        if (!(await v.exists(to))) break
      }
    }
    if (dirName(to)) await v.mkdir(dirName(to))
    await v.move(stored(item), to)
    await v.remove(join(TRASH_DIR, item.id)).catch(() => {})
    await writeIndex(v, (await readIndex(v)).filter((x) => x.id !== item.id))
    return to
  })

/** Видалити назавжди: одне, кілька або все. */
export const purgeTrash = (v: Vault, ids?: string[]) =>
  locked(async () => {
    const list = await readIndex(v)
    const gone = ids ? list.filter((x) => ids.includes(x.id)) : list
    for (const x of gone) await v.remove(join(TRASH_DIR, x.id)).catch(() => {})
    await writeIndex(
      v,
      list.filter((x) => !gone.includes(x)),
    )
  })

/** Прибрати з кошика те, що лежить довше за 30 днів. */
export async function cleanTrash(v: Vault) {
  const old = (await readIndex(v)).filter((x) => Date.now() - x.t > TRASH_DAYS * 86400_000)
  if (old.length) await purgeTrash(
    v,
    old.map((x) => x.id),
  )
}

/** Прочитати текст файлу в кошику (для перегляду). */
export const peekTrash = (v: Vault, item: TrashItem) => v.read(stored(item))

// ---------- Історія версій ----------

export type Version = { t: number; text: string }
const history = createStore('bedrock-history', 'versions')
const hkey = (vault: string, path: string) => `${vault}\u0000${path}`
const KEEP = 60
const EVERY_MS = 10 * 60_000

export const versions = async (vault: string, path: string) => ((await get<Version[]>(hkey(vault, path), history)) ?? []).slice().reverse()

/**
 * Запам'ятати стан нотатки. Без force — не частіше ніж раз на 10 хвилин (щоб не зберігати кожну літеру).
 * Однакові версії поспіль не дублюються.
 */
export async function snapshot(vault: string, path: string, text: string, force = false) {
  const key = hkey(vault, path)
  const list = (await get<Version[]>(key, history)) ?? []
  const last = list[list.length - 1]
  if (last && last.text === text) return
  if (!force && last && Date.now() - last.t < EVERY_MS) return
  list.push({ t: Date.now(), text })
  await set(key, list.slice(-KEEP), history)
}

const countWords = (t: string) => (t.match(/[\p{L}\p{N}'’-]+/gu) ?? []).length
/** Скільки слів дописано за кожен день (за історією версій нотаток цього сейфу + нинішній стан). */
export async function writingByDay(vault: string, now: Map<string, string>) {
  const out = new Map<string, number>()
  const day = (t: number) => dayKey(new Date(t))
  const prefix = vault + '\u0000'
  for (const [k, v] of await entries<string, Version[]>(history)) {
    if (typeof k !== 'string' || !k.startsWith(prefix)) continue
    const path = k.slice(prefix.length)
    const list = v.slice().sort((a, b) => a.t - b.t)
    for (let i = 1; i < list.length; i++) {
      const d = countWords(list[i].text) - countWords(list[i - 1].text)
      if (d > 0) out.set(day(list[i].t), (out.get(day(list[i].t)) ?? 0) + d)
    }
    const last = list[list.length - 1]
    const cur = now.get(path)
    if (last && cur !== undefined) {
      const d = countWords(cur) - countWords(last.text)
      if (d > 0) out.set(day(Date.now()), (out.get(day(Date.now())) ?? 0) + d)
    }
  }
  return out
}

/** Нотатку перейменували чи перемістили — історія йде за нею. */
export async function moveHistory(vault: string, from: string, to: string, paths: string[]) {
  for (const p of paths) {
    if (p !== from && !p.startsWith(from + '/')) continue
    const list = await get<Version[]>(hkey(vault, p), history)
    if (!list) continue
    await set(hkey(vault, to + p.slice(from.length)), list, history)
    await del(hkey(vault, p), history)
  }
}
