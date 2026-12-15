import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowRight,
  ArrowUpRight,
  ChevronDown,
  Archive,
  Bell,
  Cloud,
  CloudOff,
  History,
  Ellipsis,
  FilePlus,
  FolderInput,
  Waypoints,
  Table2,
  Puzzle,
  HardDrive,
  House,
  Layers,
  ListTree,
  LogOut,
  Maximize2,
  Minimize2,
  ImageDown,
  Monitor,
  Moon,
  Pencil,
  PenTool,
  Pin,
  PinOff,
  Copy,
  Plus,
  Printer,
  Users,
  Globe,
  RefreshCw,
  Search as SearchIcon,
  Languages,
  Sun,
  Trash2,
  Undo2,
  Columns2,
  ChevronLeft,
  ChevronRight,
  LayoutDashboard,
  FileInput,
  FolderOutput,
  Type,
  X,
} from 'lucide-react'
import { ATTACH_DIR, cleanTrash, emptySettings, moveHistory, purgeTrash, readSettings, restoreTrash, SETTINGS, snapshot, toTrash, writeSettings, type Settings, type TrashItem } from './data'
import { fileUrl, forgetUrls, isAudio, isImage, isPdf, resolveImage, saveAttachment } from './attach'
import { findTasks, reminderText, toggleTask, type Task } from './tasks'
import { GLOSSARY_FILE, parseGlossary } from './glossary'
import { exportZip } from './exporter'
import { EditorBar, HistorySheet, ReminderSheet, TrashSheet } from './Extras'
import { Properties, TableSheet, TagRow } from './Props'
import { NewTab } from './NewTab'
import { BibleCard } from './BibleCard'
import { TRANSLATIONS, type Ref, type TranslationId } from './bible'
import type { EditorApi, Embed } from './NoteEditor'
import { baseName, canOpenFolders, DEFAULT_IDB, dirName, forgetVault, freeName, IdbVault, join, lastVault, listIdbVaults, newIdbVault, openIdb, pickFolder, rememberVault, reopenFolder, type Entry, type IdbInfo, type Vault } from './vault'
import { setProp, splitFrontmatter, stringifyFrontmatter, withoutTag, withTags, type Prop } from './md'
import { CANVAS_EXT, DRAW_EXT, headings, isCanvas, isDrawing, isNote, linksTo, NOTE_EXT, outgoing, renameLinks, resolve, snippet, stem, tags } from './md'
import { fill, STARTER_FOLDERS, TEMPLATES, WELCOME, type Template } from './templates'
import { forgetLegacyColors, layerOf, legacyColors, mineralOf, mineralStyle, MINERALS, setColors, type Mineral } from './strata'
import { Logo, NameDialog, plural, Sheet, Strata, THEME_NAMES, useMedia, useTheme, type ThemePref } from './ui'
import { Navigator, revealInNav } from './Navigator'
import { Home } from './Home'
import { Search, type Command } from './Search'
import { Modules } from './Modules'
import { CreateSheet, type Kind } from './Create'
import { captureInvite, createVault, deleteVault, dropInvite, listVaults, loginUrl, type Role } from './sync'
import { codecFor, loadMaster, saveMaster, type VaultKeys } from './crypto'
import { InviteSheet } from './Share'
import { PublishSheet, PushToggle, PUBLISHED_PROP } from './Publish'
import { ImportSheet } from './ImportSheet'
import { MigrateSheet } from './Migrate'
import { CompressSheet, ImgAskSheet } from './Compress'
import { compressibleType, getImgPref, mb, setImgPref, toWebp } from './imagePack'
import { pushEnabled, reminderKey, uploadReminders } from './cloud'
import type { LiveRoom } from './live'
import { TOOLS, toolById, type ToolCtx } from './tools/registry'
import { Look } from './LookSheet'
import { ImageGallery } from './Gallery'
import { takeShare } from './shareIn'
import { addToInbox, INBOX } from './inbox'
import { SKINS, activeSkin } from './look'
import { captureToken, SIGNED_OUT, clearLinks, dropLink, fetchAccount, getLink, getToken, saveLink, signOut, syncVault, SyncError, type Account, type CloudVault, type Link } from './sync'
import { STATUS_TEXT, SyncPanel, type SyncStatus } from './SyncPanel'
import { BINARY, isAtt } from './sync'
import { buildCatalog, forgetRemote, loadRemote, placeholderUrl, remoteAll, stopCatalog } from './catalog'
import { enablePeer } from './peer'
import { fetchForNote, onFetched, refreshMissing, setFetchContext } from './fetcher'

const DrawingView = lazy(() => import('./DrawingView'))
// Редактор (з CodeMirror і формулами) важкий — вантажимо окремо, щоб огляд відкривався одразу
const loadEditor = () => import('./NoteEditor')
const NoteEditor = lazy(() => loadEditor().then((m) => ({ default: m.NoteEditor })))
const Pane = lazy(() => import('./Pane').then((m) => ({ default: m.Pane })))
const CanvasView = lazy(() => import('./CanvasView'))
const PdfReader = lazy(() => import('./tools/PdfReader'))
const Graph = lazy(() => import('./Graph').then((m) => ({ default: m.Graph })))

type Panel =
  | { type: 'nav' }
  | { type: 'search'; q?: string }
  | { type: 'create'; dir: string; kind?: Kind; template?: Template }
  | { type: 'more' }
  | { type: 'sync' }
  | { type: 'links' }
  | { type: 'item'; path: string; isDir: boolean }
  | { type: 'move'; path: string }
  | { type: 'name'; title: string; value: string; onSubmit(v: string): void }
  | { type: 'trash' }
  | { type: 'history'; path: string }
  | { type: 'remind' }
  | { type: 'graph' }
  | { type: 'table'; dir: string }
  | { type: 'modules' }
  | { type: 'look' }
  | { type: 'movemany' }
  | { type: 'import' }
  | { type: 'migrate' }
  | { type: 'compress' }
  | { type: 'publish'; path: string }
  | { type: 'tool'; id: string; arg?: string }

const flatFiles = (list: Entry[]): string[] => list.flatMap((e) => (e.kind === 'dir' ? flatFiles(e.children ?? []) : [e.path]))
const flatDirs = (list: Entry[]): string[] => list.flatMap((e) => (e.kind === 'dir' ? [e.path, ...flatDirs(e.children ?? [])] : []))
const useStored = (key: string, init: boolean) => {
  const [v, setV] = useState(() => (localStorage.getItem(key) ?? String(init)) === 'true')
  useEffect(() => localStorage.setItem(key, String(v)), [key, v])
  return [v, setV] as const
}
const words = (md: string) => (md.replace(/[#>*_`[\]|-]/g, ' ').match(/[\p{L}\p{N}’']+/gu) ?? []).length
const pad = (n: number) => String(n).padStart(2, '0')
const DAILY_DIR = 'Щоденник'
const NL = String.fromCharCode(10)
const BLANK = '' // порожня вкладка

export default function App() {
  const theme = useTheme()
  const wide = useMedia('(min-width: 1100px)')
  const [vault, setVault] = useState<Vault | null>(null)
  const [last, setLast] = useState<Awaited<ReturnType<typeof lastVault>>>()
  // поки відкривається останній сейф — лого, а не екран вибору (інакше він блимав при кожному запуску)
  const [booting, setBooting] = useState(true)
  const [tree, setTree] = useState<Entry[]>([])
  const [index, setIndex] = useState<Map<string, string>>(new Map())
  const [current, setCurrent] = useState<string | null>(null)
  const [content, setContent] = useState<string | null>(null)
  const [version, setVersion] = useState(0)
  const [room, setRoom] = useState<LiveRoom | null>(null)
  const roomRef = useRef<LiveRoom | null>(null)
  roomRef.current = room
  const [peers, setPeers] = useState(0)
  const [shared, setShared] = useState(false)
  const [panel, setPanel] = useState<Panel | null>(null)
  const [status, setStatus] = useState<'saved' | 'saving' | 'error'>('saved')
  const [recent, setRecent] = useState<string[]>([])
  const [pinned, setPinned] = useStored('bedrock.pin', false)
  // прикріплену панель можна тимчасово сховати — вона лишається прикріпленою й повертається на місце
  const [sideHidden, setSideHidden] = useStored('bedrock.side-hidden', false)
  const [focus, setFocus] = useState(false)
  useEffect(() => {
    const t = setTimeout(() => void loadEditor(), 1200)
    return () => clearTimeout(t)
  }, [])
  // вкладки (відкриті файли) і друга нотатка поруч — лише на широкому екрані
  const [tabs, setTabs] = useState<string[]>([])
  const [blank, setBlank] = useState(false) // відкрита порожня вкладка (BLANK у списку вкладок)
  const [split, setSplit] = useState<string | null>(null)
  const [splitRev, setSplitRev] = useState(0)
  const [typing, setTyping] = useState(false)
  const [caretLink, setCaretLink] = useState<string | null>(null)
  // виділене в нотатці слово (1–3 слова) — для «Знайти в словнику»
  const [selWord, setSelWord] = useState<string | null>(null)
  const [toast, setToast] = useState<{ text: string; open?: string; action?: { label: string; run(): void } } | null>(null)
  const [settings, setSettings] = useState<Settings>(emptySettings)
  const [inEditor, setInEditor] = useState(false)
  const [editor, setEditor] = useState<EditorApi | null>(null)
  /** схема, яку зараз малюють поверх нотатки (файл .excalidraw поруч із нотаткою) */
  const [draw, setDraw] = useState<{ path: string; name: string; json: string } | null>(null)
  const [fileView, setFileView] = useState<string | null>(null)
  const photoInput = useRef<HTMLInputElement>(null)
  // властивості нотатки (frontmatter) живуть окремо від тексту в редакторі
  const fmRaw = useRef('')
  const bodyRef = useRef('')
  const [props, setProps] = useState<Prop[]>([])
  const [caretRef, setCaretRef] = useState<Ref | null>(null)
  const [, repaint] = useState(0)
  const pending = useRef<{ path: string; data: string } | null>(null)
  const timer = useRef(0)
  const toastTimer = useRef(0)

  // синхронізація
  const justConnected = useRef(captureToken())
  const [token, setToken] = useState(() => getToken())
  const [account, setAccount] = useState<Account | null>(null)
  const [link, setLink] = useState<Link | null>(null)
  const [hasKey, setHasKey] = useState(true)
  const [inviteCode, setInviteCode] = useState(() => captureInvite())
  useEffect(() => {
    // посилання-запрошення чи вхід відкрили в уже відкритій вкладці
    const onHash = () => {
      const code = captureInvite()
      if (code) setInviteCode(code)
      if (captureToken()) setToken(getToken())
    }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])
  const [idbList, setIdbList] = useState<IdbInfo[]>([])
  const [sync, setSync] = useState<SyncStatus>('idle')
  const [syncErr, setSyncErr] = useState<string | null>(null)
  const syncing = useRef(false)
  const syncAgain = useRef(false)
  const syncTimer = useRef(0)
  const runSync = useRef<() => Promise<void>>(async () => {})
  const live = useRef({ vault, link, current, split })
  live.current = { vault, link, current, split }
  const treeRef = useRef<Entry[]>([])
  // історія відкритих файлів для кнопок «назад / вперед»
  const navHist = useRef<{ list: string[]; i: number }>({ list: [], i: -1 })
  const navMove = useRef(false)
  const [, setNavTick] = useState(0)
  treeRef.current = tree
  const syncSoon = (ms = 1500) => {
    clearTimeout(syncTimer.current)
    syncTimer.current = window.setTimeout(() => void runSync.current(), ms)
  }

  const files = useMemo(() => flatFiles(tree), [tree])
  const dirs = useMemo(() => flatDirs(tree), [tree])
  // Вибрані в навігаторі нотатки, теки й пласти (для пакетного переміщення й кошика)
  const [selected, setSelected] = useState<string[]>([])
  useEffect(() => {
    // після змін у сейфі прибираємо з вибору те, чого вже нема
    setSelected((old) => {
      if (!old.length) return old
      const keep = old.filter((x) => files.includes(x) || dirs.includes(x))
      return keep.length === old.length ? old : keep
    })
  }, [files, dirs])
  const close = useCallback(() => setPanel(null), [])

  useEffect(() => {
    const slow = setTimeout(() => setBooting(false), 5000)
    lastVault()
      .then(async (l) => {
        listIdbVaults().then(setIdbList)
        if (l?.kind === 'idb') return openVault(openIdb(l))
        if (l?.kind === 'fs' && (await l.handle.queryPermission({ mode: 'readwrite' })) === 'granted') {
          const v = await reopenFolder(l.handle)
          if (v) return openVault(v)
        }
        setLast(l)
      })
      .finally(() => (clearTimeout(slow), setBooting(false)))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const say = (text: string, open?: string, action?: { label: string; run(): void }) => {
    clearTimeout(toastTimer.current)
    setToast({ text, open, action })
    toastTimer.current = window.setTimeout(() => setToast(null), action ? 6000 : 4000)
  }

  // ---------- Збереження ----------

  const flush = useCallback(async () => {
    clearTimeout(timer.current)
    const p = pending.current
    if (!p || !vault) return
    pending.current = null
    try {
      await vault.write(p.path, p.data)
      if (isNote(p.path)) void snapshot(vault.name, p.path, p.data).catch(() => {})
      setStatus(pending.current ? 'saving' : 'saved')
      syncSoon()
    } catch (e) {
      console.error(e)
      setStatus('error')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vault])

  const change = (data: string) => {
    if (!current) return
    pending.current = { path: current, data }
    setStatus('saving')
    if (isNote(current)) setIndex((m) => new Map(m).set(current, data))
    clearTimeout(timer.current)
    timer.current = window.setTimeout(flush, 500)
  }

  const parsed = useMemo(() => (content !== null && current && isNote(current) ? splitFrontmatter(content) : null), [content, current, version]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    fmRaw.current = parsed?.raw ?? ''
    bodyRef.current = parsed?.body ?? ''
    setProps(parsed?.props ?? [])
  }, [parsed])
  const noteChange = (md: string) => {
    bodyRef.current = md
    change(fmRaw.current + md)
  }
  const addTags = (list: string[]) => propsChange(withTags(props, list))
  // прибрати тег: і з властивості, і з тексту (посеред речення зникає лише «#», слово лишається)
  const removeTag = (tag: string) => {
    const next = withoutTag(props, tag)
    if (next !== props) propsChange(next)
    editor?.removeTag(tag)
  }
  const propsChange = (next: Prop[]) => {
    setProps(next)
    fmRaw.current = stringifyFrontmatter(next)
    const body = bodyRef.current
    const gap = fmRaw.current && body && !body.startsWith(NL) ? NL : ''
    change(fmRaw.current + gap + body)
  }

  useEffect(() => {
    const bye = () => void flush()
    window.addEventListener('beforeunload', bye)
    document.addEventListener('visibilitychange', bye)
    return () => (window.removeEventListener('beforeunload', bye), document.removeEventListener('visibilitychange', bye))
  }, [flush])

  // ---------- Сейф ----------

  const recentKey = (v: Vault) => `bedrock.recent:${v.name}`

  async function load(v: Vault) {
    const t = await v.tree()
    const idx = new Map<string, string>()
    const all = flatFiles(t)
    await Promise.all(all.filter(isNote).map(async (f) => idx.set(f, await v.read(f).catch(() => ''))))
    setTree(t)
    setIndex(idx)
    setRecent((JSON.parse(localStorage.getItem(recentKey(v)) ?? '[]') as string[]).filter((f) => all.includes(f)))
    setTabs((old) => (old.length ? old : (JSON.parse(localStorage.getItem(`bedrock.tabs:${v.name}`) ?? '[]') as string[])).filter((f) => (f === BLANK && old.length) || all.includes(f)))
    setSplit((s) => (s && all.includes(s) ? s : null))
    return t
  }

  async function openVault(v: Vault, fresh = true) {
    await rememberVault(v)
    // нотатки в сховищі браузера: просимо браузер не видаляти їх самостійно (при нестачі місця чи «давно не заходили»)
    if (v.kind === 'idb') navigator.storage?.persisted?.().then((ok) => ok || navigator.storage.persist()).catch(() => {})
    setVault(v)
    navHist.current = { list: [], i: -1 }
    forgetUrls()
    await loadSettings(v)
    void cleanTrash(v).catch(() => {})
    let t = await load(v)
    // порожній новий сейф — з привітанням; а сейф, що зараз прийде з хмари (спільний), не чіпаємо
    if (!t.length && fresh && !(await getLink(v.name))) {
      await v.write('Ласкаво просимо.md', WELCOME)
      t = await load(v)
    }
    const lastFile = localStorage.getItem(`bedrock.last:${v.name}`)
    if (lastFile && flatFiles(t).includes(lastFile)) openFile(lastFile, v)
  }

  // ---------- Налаштування сейфу (синхронізуються) ----------

  async function loadSettings(v: Vault) {
    let s = await readSettings(v)
    // кольори, вибрані раніше (до налаштувань сейфу), переносимо один раз
    const old = legacyColors()
    if (Object.keys(old).length) {
      s = { ...s, colors: { ...old, ...s.colors } }
      await writeSettings(v, s).catch(() => {})
      forgetLegacyColors()
    }
    setColors(s.colors)
    setSettings(s)
    return s
  }

  async function saveSettings(next: Settings) {
    if (!vault) return
    setColors(next.colors)
    setSettings(next)
    await writeSettings(vault, next)
    syncSoon()
  }

  const bibleOn = settings.modules.includes('bible')
  const bibleTr = (TRANSLATIONS.some((t) => t.id === settings.bible) ? settings.bible : 'UBIO') as TranslationId
  const modOn = (id: string) => settings.modules.includes(id)
  const dictOn = modOn('dict')
  useEffect(() => {
    if (!dictOn) return setSelWord(null)
    const onSel = () => {
      const sel = document.getSelection()
      const node = sel?.anchorNode
      const el = node && (node.nodeType === 1 ? (node as Element) : node.parentElement)
      const raw = sel && !sel.isCollapsed ? sel.toString() : ''
      const text = raw.trim().replace(/\s+/g, ' ').replace(/^[^\p{L}]+|[^\p{L}'’]+$/gu, '')
      const ok = !!el?.closest('.ProseMirror') && !/\n/.test(raw.trim()) && text.length >= 2 && text.length <= 40 && text.split(' ').length <= 3
      setSelWord(ok ? text : null)
    }
    document.addEventListener('selectionchange', onSel)
    return () => document.removeEventListener('selectionchange', onSel)
  }, [dictOn])
  const toggleModule = (id: string) => void saveSettings({ ...settings, modules: settings.modules.includes(id) ? settings.modules.filter((m) => m !== id) : [...settings.modules, id] })
  const isPinned = (path: string) => settings.pinned.includes(path)
  const togglePin = (path: string) => {
    const on = isPinned(path)
    void saveSettings({ ...settings, pinned: on ? settings.pinned.filter((x) => x !== path) : [path, ...settings.pinned] })
    say(on ? 'Відкріплено' : 'Закріплено на огляді')
  }

  async function refresh() {
    if (!vault) return
    await flush()
    await load(vault)
  }

  async function closeVault() {
    await flush()
    await forgetVault()
    setVault(null)
    setCurrent(null)
    setTree([])
    setLast(await lastVault())
  }

  // ---------- Синхронізація ----------

  runSync.current = async () => {
    const { vault: v, link: l } = live.current
    if (!v || !l || !getToken()) return
    if (syncing.current) return void (syncAgain.current = true)
    // navigator.onLine не перевіряємо: на Windows із VPN/WARP чи віртуальними адаптерами він брехливо каже «офлайн». Справжню відповідь дає сам запит.
    syncing.current = true
    // коротка фонова синхронізація (кожні 15 с) не блимає значком — показуємо його, лише якщо вона затяглася
    const spin = window.setTimeout(() => setSync('syncing'), 1000)
    try {
      let codec
      if (l.encrypted) {
        const master = await loadMaster(l.vaultId)
        if (!master) return void (setHasKey(false), setSync('locked'))
        codec = await codecFor(master)
      }
      await flush()
      const work: Link = structuredClone(l)
      const report = await syncVault(v, work, {
        beforeOverwrite: (path, old) => (isNote(path) ? snapshot(v.name, path, old, true) : Promise.resolve()),
        remove: (path) => toTrash(v, path, false).then(() => {}),
        codec,
        // зроблене зберігаємо після кожної частини: обрив посеред великої синхронізації не змушує починати з нуля
        // і не «забуває», які файли вже в хмарі (інакше видалене поверталося б із неї)
        checkpoint: async (next) => {
          if (live.current.vault !== v || live.current.link?.vaultId !== l.vaultId) return
          await saveLink(v.name, next)
          setLink(next)
        },
      })
      clearTimeout(spin)
      // поки синхронізували, сейф могли закрити або від'єднати
      if (live.current.vault !== v || live.current.link?.vaultId !== l.vaultId) return
      await saveLink(v.name, work)
      setLink(work)
      setSync('idle')
      setSyncErr(null)
      if (report.pulled.includes(SETTINGS)) await loadSettings(v)
      // приїхали каталоги вкладень інших пристроїв — оновити ескізи й лічильник «забрати»
      if (report.pulled.some(isAtt)) void loadRemote(v).then(() => refreshMissing(treeRef.current))
      if (live.current.split && report.pulled.includes(live.current.split)) setSplitRev((x) => x + 1)
      if (report.pulled.length || report.conflicts.length) {
        forgetUrls()
        await load(v)
        const cur = live.current.current
        if (cur && report.pulled.includes(cur) && !pending.current) {
          const text = await v.read(cur).catch(() => null)
          if (text === null) setCurrent(null)
          // нотатку зараз правлять наживо — текст у редакторі вже свіжий, не перезапускаємо його
          else if (roomRef.current?.active) setContent(text)
          else (setContent(text), setVersion((x) => x + 1))
        }
      }
      if (report.merged.length && !report.conflicts.length) say(report.merged.length === 1 ? 'Зміни з іншого пристрою злито з вашими' : `Зміни з іншого пристрою злито з вашими (${report.merged.length})`)
      if (report.failed.length) say(`Не вдалося синхронізувати файлів: ${report.failed.length}. ${report.failed[0].slice(0, 160)}`)
      // про завеликі файли кажемо один раз (а не на кожній синхронізації) — і знову, лише якщо з'явиться новий
      const warnKey = `bedrock.toobig:${v.name}`
      const warned = new Set<string>(JSON.parse(localStorage.getItem(warnKey) ?? '[]'))
      const fresh = report.tooBig.filter((p) => !warned.has(p))
      localStorage.setItem(warnKey, JSON.stringify(report.tooBig))
      if (fresh.length) say(`${fresh.length === 1 ? 'Файл завеликий' : `Файлів завеликих: ${fresh.length}`} для хмари (понад ~6 МБ) — ${fresh.length === 1 ? 'він лишається' : 'вони лишаються'} лише на цьому пристрої: ${fresh.slice(0, 2).map((p) => p.split('/').pop()).join(', ')}`)
      if (report.conflicts.length) say(`Нотатку змінили на двох пристроях — збережено обидві версії (${report.conflicts.length})`, report.conflicts[0])
    } catch (e) {
      clearTimeout(spin)
      const err = e instanceof SyncError ? e : new SyncError('server', (e as Error).message)
      if (err.kind === 'offline') setSync('offline')
      else if (err.kind === 'auth') (setToken(null), setAccount(null))
      else if (err.status === 403 && l.role !== 'read') {
        // власник зробив нас «лише читачем» — далі тільки забираємо зміни
        const next = { ...l, role: 'read' as Role }
        await saveLink(v.name, next)
        setLink(next)
        setSync('error')
        setSyncErr(err.message)
      }
      else (setSync('error'), setSyncErr(err.message))
    } finally {
      clearTimeout(spin)
      syncing.current = false
      if (syncAgain.current) (syncAgain.current = false), syncSoon(500)
    }
  }

  useEffect(() => {
    const out = () => (setToken(null), setAccount(null))
    window.addEventListener(SIGNED_OUT, out)
    return () => window.removeEventListener(SIGNED_OUT, out)
  }, [])

  useEffect(() => {
    if (!token) return
    fetchAccount()
      .then(setAccount)
      .catch((e) => e instanceof SyncError && e.kind === 'auth' && setToken(null))
  }, [token, link?.lastSync])

  useEffect(() => {
    setLink(null)
    if (vault) getLink(vault.name).then((l) => live.current.vault === vault && setLink(l ?? null))
    if (vault && justConnected.current) (justConnected.current = false), inviteCode || setPanel({ type: 'sync' })
  }, [vault])

  useEffect(() => {
    if (link?.encrypted) loadMaster(link.vaultId).then((m) => setHasKey(!!m))
    else setHasKey(true)
  }, [link?.vaultId, link?.encrypted])

  const linkedId = link?.vaultId
  useEffect(() => {
    if (!vault || !linkedId || !token) return
    void runSync.current()
    const t = setInterval(() => document.visibilityState === 'visible' && void runSync.current(), 15_000)
    const wake = () => document.visibilityState === 'visible' && syncSoon(300)
    window.addEventListener('online', wake)
    window.addEventListener('focus', wake)
    document.addEventListener('visibilitychange', wake)
    return () => {
      clearInterval(t)
      window.removeEventListener('online', wake)
      window.removeEventListener('focus', wake)
      document.removeEventListener('visibilitychange', wake)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vault, linkedId, token])

  // ---------- Вкладення між власними пристроями (див. catalog.ts, fetcher.ts, peer.ts) ----------

  useEffect(() => void enablePeer(!!token), [token])

  const textOnly = !!link?.textOnly
  useEffect(() => {
    if (!vault || !linkedId) {
      void setFetchContext(null)
      forgetRemote()
      return
    }
    void setFetchContext(textOnly ? { vault, cloudId: linkedId } : null, treeRef.current)
    if (!textOnly) void loadRemote(vault)
    return () => void setFetchContext(null)
  }, [vault, linkedId, textOnly])

  // каталог цього пристрою: коли змінився набір вкладень
  const attSig = useMemo(() => {
    let n = 0
    let h = 0
    for (const p of files)
      if (BINARY.test(p) && !isAtt(p)) {
        n++
        for (let i = 0; i < p.length; i++) h = (Math.imul(h, 31) + p.charCodeAt(i)) | 0
      }
    return `${n}:${h}`
  }, [files])
  useEffect(() => {
    if (!vault || !linkedId || !textOnly || link?.role === 'read') return
    const t = setTimeout(() => {
      const l = live.current.link
      if (live.current.vault !== vault || !l?.textOnly) return
      void buildCatalog(vault, linkedId, treeRef.current, l.synced, () => syncSoon(500)).catch(() => {})
    }, 3000)
    return () => (clearTimeout(t), stopCatalog())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vault, linkedId, textOnly, attSig, link?.role])

  // відкрили нотатку — тихо підтягуємо її відсутні картинки з парного пристрою (якщо він у мережі)
  useEffect(() => {
    if (!current || content === null || !isNote(current) || !textOnly) return
    const t = setTimeout(() => void fetchForNote(current, content), 500)
    return () => clearTimeout(t)
  }, [current, content, textOnly, link?.lastSync])

  useEffect(() => {
    let t = 0
    const off = onFetched(() => {
      clearTimeout(t)
      t = window.setTimeout(() => {
        const v = live.current.vault
        if (v) void load(v).then((tr) => refreshMissing(tr))
      }, 1500)
    })
    return () => (clearTimeout(t), off())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function linkCloud(cv: CloudVault) {
    if (!vault) return
    const l: Link = { vaultId: cv.id, vaultName: cv.name, lastRev: 0, synced: {}, role: cv.role ?? 'owner', encrypted: !!cv.encrypted }
    await saveLink(vault.name, l)
    setHasKey(true)
    setLink(l)
  }

  // Зашифрувати вже під'єднаний сейф: новий зашифрований сейф у хмарі, все туди, а старий — геть із сервера
  async function encryptLinked(keys: VaultKeys, master: Uint8Array) {
    if (!vault || !link) return
    const old = link.vaultId
    const cv = await createVault(link.vaultName, keys)
    await saveMaster(cv.id, master)
    await linkCloud(cv)
    live.current = { ...live.current, link: { vaultId: cv.id, vaultName: cv.name, lastRev: 0, synced: {}, role: 'owner', encrypted: true } }
    await runSync.current()
    const after = await getLink(vault.name)
    if (after?.vaultId === cv.id && after.lastSync) {
      await deleteVault(old).catch(() => {})
      say('Сейф зашифровано. На інших пристроях під’єднайте його заново й введіть пароль.')
    } else say('Не вдалося перенести нотатки — незашифрований сейф у хмарі лишився. Спробуйте ще раз.')
  }

  async function setRole(role: Role) {
    if (!vault || !link || link.role === role) return
    const next = { ...link, role }
    await saveLink(vault.name, next)
    setLink(next)
  }

  // Прийняли запрошення: спільний сейф — окремо від своїх нотаток (новий сейф у браузері або вибрана папка)
  async function joinShared(cv: { id: number; name: string; role: Role }, where: 'browser' | 'folder') {
    let v: Vault
    try {
      v = where === 'folder' ? await pickFolder() : await newIdbVault(cv.name)
    } catch {
      return
    }
    if (vault) await flush()
    await saveLink(v.name, { vaultId: cv.id, vaultName: cv.name, lastRev: 0, synced: {}, role: cv.role })
    dropInvite()
    setInviteCode(null)
    setCurrent(null)
    await openVault(v, false)
    setIdbList(await listIdbVaults())
    say(`Ви приєдналися до «${cv.name}» — нотатки підтягуються`)
  }

  async function unlinkCloud() {
    if (!vault) return
    await dropLink(vault.name)
    setLink(null)
  }

  async function signOutCloud() {
    await signOut()
    await clearLinks()
    setToken(null)
    setAccount(null)
    setLink(null)
  }

  const readOnly = link?.role === 'read'
  const syncState: SyncStatus = !token || !link ? 'off' : sync

  // ---------- Файли ----------

  /** asNew — не замінювати поточну вкладку, а додати поруч (колесико миші). */
  async function openFile(path: string, v = vault, asNew = false) {
    if (!v) return
    await flush()
    const binary = isImage(path) || isPdf(path) || isAudio(path)
    const text = binary ? '' : await v.read(path).catch(() => '')
    if (binary) setFileView(await fileUrl(v, path).catch(() => null))
    else if (isNote(path)) void snapshot(v.name, path, text, true).catch(() => {})
    setCurrent(path)
    if (!navMove.current) {
      const h = navHist.current
      if (h.list[h.i] !== path) {
        h.list = [...h.list.slice(0, h.i + 1), path].slice(-60)
        h.i = h.list.length - 1
      }
    }
    setNavTick((x) => x + 1)
    setContent(text)
    setVersion((x) => x + 1)
    setPanel(null)
    revealInNav(path)
    localStorage.setItem(`bedrock.last:${v.name}`, path)
    if (path === split) setSplit(current && isNote(current) ? current : null)
    const fromBlank = blank && !current
    setBlank(false)
    setTabs((t) => {
      let next = t
      if (t.includes(path)) {
        if (!fromBlank) return t
        next = t.filter((x) => x !== BLANK)
      } else {
        // нотатка замінює поточну (чи порожню) вкладку; asNew — додається поруч
        const at = fromBlank ? t.indexOf(BLANK) : current ? t.indexOf(current) : -1
        next = at < 0 ? [...t, path] : asNew && !fromBlank ? [...t.slice(0, at + 1), path, ...t.slice(at + 1)] : t.map((x, i) => (i === at ? path : x))
        while (next.length > 10) next = next.filter((x, i) => i !== next.findIndex((y) => y !== path && y !== current))
      }
      localStorage.setItem(`bedrock.tabs:${v.name}`, JSON.stringify(next))
      return next
    })
    setRecent((r) => {
      const next = [path, ...r.filter((x) => x !== path)].slice(0, 20)
      localStorage.setItem(recentKey(v), JSON.stringify(next))
      return next
    })
  }

  /** Крок по історії відкритих файлів: -1 — назад, 1 — вперед (зниклі файли пропускаємо). */
  async function navGo(dir: -1 | 1) {
    const h = navHist.current
    let i = current ? h.i + dir : dir < 0 ? h.i : h.i + 1
    while (i >= 0 && i < h.list.length && !files.includes(h.list[i])) i += dir
    if (i < 0 || i >= h.list.length) return
    h.i = i
    navMove.current = true
    try {
      await openFile(h.list[i])
    } finally {
      navMove.current = false
    }
  }
  const navCan = (dir: -1 | 1) => {
    const h = navHist.current
    const from = current ? h.i + dir : dir < 0 ? h.i : h.i + 1
    for (let i = from; i >= 0 && i < h.list.length; i += dir) if (files.includes(h.list[i])) return true
    return false
  }
  const navBack = navCan(-1)
  const navFwd = navCan(1)
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
      e.preventDefault()
      void navGo(e.key === 'ArrowLeft' ? -1 : 1)
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  })

  function closeTab(path: string) {
    if (!vault) return
    const i = tabs.indexOf(path)
    const next = tabs.filter((t) => t !== path)
    setTabs(next)
    localStorage.setItem(`bedrock.tabs:${vault.name}`, JSON.stringify(next))
    if (path === BLANK ? blank && !current : path === current) {
      const neighbour = next[Math.min(i, next.length - 1)]
      if (neighbour === BLANK) void openBlank()
      else if (neighbour !== undefined) void openFile(neighbour)
      else void goHome()
    }
  }

  /** «+»: порожня вкладка, з якої створити чи відкрити; що відкриєте далі (хоч із панелі збоку) — стане нею. */
  async function openBlank() {
    await flush()
    setTabs((t) => {
      if (t.includes(BLANK)) return t
      const at = current ? t.indexOf(current) : -1
      return at < 0 ? [...t, BLANK] : [...t.slice(0, at + 1), BLANK, ...t.slice(at + 1)]
    })
    setCurrent(null)
    setBlank(true)
    setPanel(null)
  }

  // Колесико миші по будь-якій нотатці в списках (елемент із data-open) — відкрити в новій вкладці
  const middleTarget = (e: React.MouseEvent) => (e.button === 1 ? (e.target as HTMLElement).closest<HTMLElement>('[data-open]')?.dataset.open : undefined)

  // Відкрити нотатку в другій половині екрана (на вузькому — просто відкрити)
  function openBeside(path: string) {
    setPanel(null)
    if (!wide || !isNote(path)) return void openFile(path)
    if (path === current) {
      const other = recent.find((r) => r !== current && isNote(r) && files.includes(r))
      if (!other) return say('Відкрийте ще одну нотатку, щоб показати їх поруч')
      return setSplit(other)
    }
    setSplit(path)
  }
  const saveBeside = async (path: string, text: string) => {
    if (!vault) return
    await vault.write(path, text)
    setIndex((m) => new Map(m).set(path, text))
    void snapshot(vault.name, path, text).catch(() => {})
    syncSoon()
  }

  async function goHome() {
    await flush()
    setBlank(false)
    setCurrent(null)
    setPanel(null)
    setFocus(false)
    if (vault) localStorage.removeItem(`bedrock.last:${vault.name}`)
  }

  async function createNote(dir: string, name: string, t: Template, values?: Record<string, string>) {
    if (!vault) return
    const path = await freeName(vault, dir, name, NOTE_EXT)
    await vault.write(path, fill(t, name, values))
    await load(vault)
    await openFile(path)
    syncSoon()
  }

  async function create(kind: Kind, dir: string, name: string, t: Template, values?: Record<string, string>) {
    if (!vault) return
    if (kind === 'note') return createNote(dir, name, t, values)
    if (kind === 'canvas') {
      const path = await freeName(vault, dir, name, CANVAS_EXT)
      await vault.write(path, JSON.stringify({ nodes: [], edges: [] }, null, '	'))
      await load(vault)
      await openFile(path)
      return syncSoon()
    }
    if (kind === 'drawing') {
      const path = await freeName(vault, dir, name, DRAW_EXT)
      await vault.write(path, JSON.stringify({ type: 'excalidraw', version: 2, source: 'bedrock', elements: [], appState: {}, files: {} }))
      await load(vault)
      await openFile(path)
      return syncSoon()
    }
    const path = join(dir, name)
    if (await vault.exists(path)) return say('Тут уже є папка з такою назвою')
    await vault.mkdir(path)
    revealInNav(path + '/x')
    await load(vault)
    say(dir ? `Папку «${name}» створено` : `Пласт «${name}» створено`)
  }

  async function createStarter() {
    if (!vault) return
    for (const f of STARTER_FOLDERS) await vault.mkdir(f)
    // кольори пластів рахуються з назви — однакові на всіх пристроях
    await load(vault)
  }

  // Швидкий запис з огляду: додається рядком у нотатку дня «Щоденник/РРРР-ММ-ДД».
  async function capture(text: string) {
    if (!vault) return
    const d = new Date()
    const path = `${DAILY_DIR}/${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}${NOTE_EXT}`
    if (path === current) await flush()
    const old = await vault.read(path).catch(() => null)
    if (old === null) await vault.mkdir(DAILY_DIR).catch(() => {})
    const base = old ?? fill(TEMPLATES.find((t) => t.id === 'daily')!, stem(path))
    const line = `- ${pad(d.getHours())}:${pad(d.getMinutes())} — ${text.replace(/\n+/g, ' ')}`
    await vault.write(path, base.replace(/\s*$/, '') + '\n\n' + line + '\n')
    await load(vault)
    say('Записано в щоденник', path)
    syncSoon()
  }

  // Перенести/перейменувати й оновити [[посилання]] в інших нотатках.
  async function move(from: string, to: string) {
    if (!vault || from === to) return
    if (await vault.exists(to)) return say('Тут уже є файл або папка з такою назвою')
    await flush()
    await vault.move(from, to)
    const oldName = stem(from)
    const newName = stem(to)
    if (oldName !== newName && !isDrawing(from) && (isNote(from) || !from.includes('.'))) {
      for (const [path, text] of index) {
        if (!linksTo(text, oldName)) continue
        const target = path === from ? to : path.startsWith(from + '/') ? to + path.slice(from.length) : path
        await vault.write(target, renameLinks(text, oldName, newName))
      }
    }
    await moveHistory(vault.name, from, to, files).catch(() => {})
    const moved = (p: string) => (p === from || p.startsWith(from + '/') ? to + p.slice(from.length) : p)
    if (settings.pinned.some((p) => moved(p) !== p)) await saveSettings({ ...settings, pinned: settings.pinned.map(moved) })
    if (layerOf(from) === from && settings.colors[from] && !to.includes('/')) {
      const { [from]: c, ...rest } = settings.colors
      await saveSettings({ ...settings, pinned: settings.pinned.map(moved), colors: { ...rest, [to]: c } })
    }
    setTabs((t) => t.map(moved))
    setSplit((s) => s && moved(s))
    forgetUrls()
    await load(vault)
    if (current && (current === from || current.startsWith(from + '/'))) await openFile(to + current.slice(from.length))
    syncSoon()
  }

  /** Лишає з вибору тільки «верхні» елементи: якщо вибрана тека разом з її нотатками, нотатки окремо не рухаємо. */
  const topOnly = (paths: string[]) => paths.filter((x) => !paths.some((y) => y !== x && x.startsWith(y + '/')))

  // Кілька елементів у одну теку. Посилання [[…]] не міняються: назви лишаються ті самі.
  async function moveMany(paths: string[], dir: string) {
    if (!vault) return
    await flush()
    const done: [string, string][] = []
    let skipped = 0
    for (const from of topOnly(paths)) {
      const to = join(dir, baseName(from))
      if (dirName(from) === dir) continue // вже тут
      if (dir === from || dir.startsWith(from + '/')) {
        skipped++ // теку не покласти саму в себе
        continue
      }
      if (await vault.exists(to)) {
        skipped++
        continue
      }
      await vault.move(from, to)
      await moveHistory(vault.name, from, to, files).catch(() => {})
      done.push([from, to])
    }
    if (done.length) {
      const moved = (p: string) => {
        for (const [a, b] of done) if (p === a || p.startsWith(a + '/')) return b + p.slice(a.length)
        return p
      }
      if (settings.pinned.some((p) => moved(p) !== p)) await saveSettings({ ...settings, pinned: settings.pinned.map(moved) })
      setTabs((t) => t.map(moved))
      setSplit((x) => x && moved(x))
      forgetUrls()
      await load(vault)
      if (current && moved(current) !== current) await openFile(moved(current))
      syncSoon()
    }
    setSelected([])
    setPanel((x) => (x?.type === 'movemany' ? (wide && pinned ? null : { type: 'nav' }) : x)) // повертаємось до навігатора
    const where = dir ? `«${baseName(dir)}»` : 'корінь сейфу'
    say(done.length ? `Переміщено ${done.length} ${plural(done.length, 'елемент', 'елементи', 'елементів')} у ${where}${skipped ? `, ${skipped} пропущено: там уже є така назва` : ''}` : skipped ? 'Нічого не переміщено: там уже є такі назви' : 'Усе вже там')
  }

  // Кілька елементів у кошик одним рухом; «Повернути» відновлює всі
  async function removeMany(paths: string[]) {
    if (!vault) return
    const list = topOnly(paths)
    if (!list.length) return
    await flush()
    const items: TrashItem[] = []
    for (const path of list) {
      if (pending.current?.path.startsWith(path)) pending.current = null
      items.push(await toTrash(vault, path, !files.includes(path)))
    }
    const gone = (p: string) => list.some((x) => p === x || p.startsWith(x + '/'))
    if (settings.pinned.some(gone)) await saveSettings({ ...settings, pinned: settings.pinned.filter((p) => !gone(p)) })
    await load(vault)
    if (current && gone(current)) setCurrent(null)
    setSelected([])
    setPanel((x) => (x?.type === 'movemany' ? (wide && pinned ? null : { type: 'nav' }) : x)) // повертаємось до навігатора
    say(`${items.length} ${plural(items.length, 'елемент', 'елементи', 'елементів')} у кошику`, undefined, { label: 'Повернути', run: () => void restoreMany(items) })
    syncSoon()
  }
  async function restoreMany(items: TrashItem[]) {
    if (!vault) return
    for (const item of items) await restoreTrash(vault, item).catch(() => {})
    await load(vault)
    say(`Відновлено ${items.length} ${plural(items.length, 'елемент', 'елементи', 'елементів')}`)
    syncSoon()
  }

  function rename(path: string) {
    const isFile = files.includes(path)
    const ext = isFile ? (isDrawing(path) ? DRAW_EXT : isCanvas(path) ? CANVAS_EXT : isNote(path) ? NOTE_EXT : '') : ''
    setPanel({ type: 'name', title: 'Нова назва', value: isFile ? stem(path) : baseName(path), onSubmit: (name) => move(path, join(dirName(path), name + ext)) })
  }

  // Видалене йде в кошик (30 днів) — тож без «Ви впевнені?», натомість «Повернути» в підказці.
  async function remove(path: string) {
    if (!vault) return
    const isDir = !files.includes(path)
    await flush()
    if (pending.current?.path.startsWith(path)) pending.current = null
    const item = await toTrash(vault, path, isDir)
    if (settings.pinned.some((p) => p === path || p.startsWith(path + '/'))) await saveSettings({ ...settings, pinned: settings.pinned.filter((p) => p !== path && !p.startsWith(path + '/')) })
    await load(vault)
    if (current && (current === path || current.startsWith(path + '/'))) setCurrent(null)
    setPanel(null)
    say(`«${isDir ? baseName(path) : stem(path)}» у кошику`, undefined, { label: 'Повернути', run: () => void restore(item) })
    syncSoon()
  }

  async function restore(item: TrashItem) {
    if (!vault) return
    const to = await restoreTrash(vault, item)
    await load(vault)
    say(`Відновлено «${item.isDir ? baseName(to) : stem(to)}»`, item.isDir ? undefined : to)
    syncSoon()
  }

  // Повернути старішу версію нотатки (теперішня теж лишиться в історії)
  async function restoreVersion(path: string, text: string) {
    if (!vault) return
    await flush()
    const now = await vault.read(path).catch(() => '')
    await snapshot(vault.name, path, now, true)
    await vault.write(path, text)
    setIndex((m) => new Map(m).set(path, text))
    if (path === current) (setContent(text), setVersion((x) => x + 1))
    setPanel(null)
    say('Версію відновлено')
    syncSoon()
  }

  // ---------- Фото, завдання, нагадування, вивантаження ----------

  // Записати текстовий файл від модуля: створить папки, оновить відкриту нотатку, огляд і синхронізацію
  async function writeText(path: string, text: string) {
    if (!vault) return
    if (path === current) await flush()
    const dir = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : ''
    if (dir) await vault.mkdir(dir)
    const fresh = !(await vault.exists(path))
    if (!fresh && isNote(path)) await snapshot(vault.name, path, await vault.read(path).catch(() => ''), false).catch(() => {})
    await vault.write(path, text)
    setIndex((m) => new Map(m).set(path, text))
    if (fresh) await load(vault)
    if (path === current) (setContent(text), setVersion((x) => x + 1))
    syncSoon()
  }
  async function appendText(path: string, md: string) {
    if (!vault) return
    if (path === current) await flush()
    const old = await vault.read(path).catch(() => '')
    await writeText(path, old.replace(/\s*$/, '') + (old.trim() ? '\n' : '') + md.replace(/^\n+/, '\n'))
  }
  const quoteTo = async (path: string, md: string) => {
    await appendText(path, md)
    say(`Цитату додано в «${stem(path)}»`, path)
  }

  // Стискати зображення чи ні — питаємо (або як людина вибрала раз і назавжди). Кілька картинок одночасно — одне питання.
  const [imgAsk, setImgAsk] = useState<{ n: number; orig: number; comp: number } | null>(null)
  const askWaiters = useRef<((yes: boolean) => void)[]>([])
  const askCompress = (orig: number, comp: number) =>
    new Promise<boolean>((res) => {
      askWaiters.current.push(res)
      setImgAsk((a) => (a ? { n: a.n + 1, orig: a.orig + orig, comp: a.comp + comp } : { n: 1, orig, comp }))
    })
  const answerAsk = (yes: boolean, remember: boolean) => {
    if (remember) setImgPref(yes ? 'always' : 'never')
    const waiters = askWaiters.current
    askWaiters.current = []
    setImgAsk(null)
    for (const w of waiters) w(yes)
  }

  async function attach(file: File, opts?: { compress?: boolean }) {
    if (!vault) throw new Error('Сейф не відкрито')
    let webp: Blob | null = null
    const pref = getImgPref()
    if (pref !== 'never' && compressibleType(file.type)) {
      const out = await toWebp(file, file.name)
      if (out && (opts?.compress || pref === 'always' || (await askCompress(file.size, out.size)))) webp = out
    }
    const path = await saveAttachment(vault, file, webp)
    await load(vault)
    syncSoon()
    return path
  }

  async function pickPhotos(list: FileList | null) {
    if (!list?.length || !editor) return
    for (const f of [...list]) {
      try {
        editor.image(await attach(f))
      } catch (e) {
        say('Не вдалося додати фото: ' + (e as Error).message)
      }
    }
  }

  async function setTask(t: Task) {
    if (!vault) return
    if (t.path === current) await flush()
    const text = await vault.read(t.path).catch(() => null)
    if (text === null) return
    const next = toggleTask(text, t.line)
    await vault.write(t.path, next)
    setIndex((m) => new Map(m).set(t.path, next))
    if (t.path === current) (setContent(next), setVersion((x) => x + 1))
    syncSoon()
  }

  function addReminder(date: string, time?: string) {
    setPanel(null)
    if (!editor) return
    editor.task(true)
    editor.append(reminderText(date, time))
    if (time && 'Notification' in window && Notification.permission === 'default') void Notification.requestPermission()
  }

  async function downloadZip() {
    if (!vault) return
    await flush()
    say('Пакую сейф…')
    try {
      await exportZip(vault)
    } catch (e) {
      say('Не вдалося: ' + (e as Error).message)
    }
  }

  async function printNote(path: string) {
    if (path !== current) await openFile(path)
    setPanel(null)
    setTimeout(() => window.print(), 400)
  }

  async function openLink(name: string, asNew = false) {
    if (!vault) return
    const found = resolve(name, files)
    if (found) return openFile(found, vault, asNew)
    await createNote(current ? dirName(current) : '', name, TEMPLATES[0])
  }

  const here = current ? dirName(current) : ''
  const newHere = (dir = here, template?: Template, kind?: Kind) => setPanel({ type: 'create', dir, template, kind })
  /** Показати пласти (прикріплена панель лишається прикріпленою). */
  const showNav = () => (wide && pinned ? (setSideHidden(false), setFocus(false)) : setPanel({ type: 'nav' }))
  /** Шлях у шапці, кнопка «Пласти» й Ctrl+\: прикріплену панель згорнути чи повернути (прикріпленою). */
  const openNav = () => (wide && pinned && !sideHidden && !focus ? setSideHidden(true) : showNav())
  const toggleFocus = () => setFocus((f) => !f)

  // ---------- Клавіші й «пишу — сховай панель» ----------

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!vault) return
      if (e.key === 'Escape' && focus && !panel) return setFocus(false)
      if (e.altKey && !e.ctrlKey && e.code === 'KeyN') return (e.preventDefault(), newHere())
      if (e.key === 'F2' && current && !e.ctrlKey && !e.altKey && !e.shiftKey && !panel) return (e.preventDefault(), rename(current))
      if (!(e.ctrlKey || e.metaKey)) return
      const c = e.code
      if ((c === 'KeyK' || c === 'KeyP' || c === 'KeyO') && !e.shiftKey) (e.preventDefault(), setPanel({ type: 'search' }))
      else if (c === 'KeyF' && e.shiftKey) (e.preventDefault(), setPanel({ type: 'search' }))
      else if (c === 'KeyS') (e.preventDefault(), flush())
      else if (c === 'Backslash') (e.preventDefault(), openNav())
      else if (c === 'Period') (e.preventDefault(), toggleFocus())
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  // Вибране в навігаторі чи на головній: Esc скасовує вибір, Delete кидає в кошик
  useEffect(() => {
    if (!selected.length) return
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' && e.key !== 'Delete') return
      if ([...document.querySelectorAll('.sheet')].some((x) => !x.querySelector('.nav'))) return
      const t = e.target as HTMLElement | null
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return
      if (e.key === 'Delete') return (e.preventDefault(), void removeMany(selected))
      e.stopImmediatePropagation() // Esc лише скасовує вибір, а не закриває панель
      setSelected([])
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  })

  useEffect(() => {
    // Нижня панель ховається ЛИШЕ поки на екрані клавіатура телефона (інакше вона б висіла над клавіатурою).
    // Клавіатуру видно з того, що видима висота сторінки стала помітно меншою; закрилась — панель одразу повертається.
    const vv = window.visualViewport
    let full = 0
    const check = () => {
      const h = vv?.height ?? innerHeight
      full = Math.max(full, innerHeight, h)
      const el = document.activeElement
      const editing = el instanceof HTMLElement && (el.isContentEditable || el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')
      const kb = matchMedia('(pointer: coarse)').matches && editing && h < full * 0.8
      // скільки займає клавіатура знизу — щоб кнопки над нею не ховались за неї (iOS)
      document.documentElement.style.setProperty('--kb', kb ? `${Math.max(0, innerHeight - h - (vv?.offsetTop ?? 0))}px` : '0px')
      setTyping(kb)
      // iOS інколи лишає всю сторінку посунутою після клавіатури — повертаємо на місце
      if (!kb && (window.scrollX || window.scrollY)) window.scrollTo(0, 0)
      setInEditor(el instanceof HTMLElement && !!el.closest('.editor'))
    }
    const later = () => setTimeout(check, 350)
    const rotate = () => ((full = 0), setTimeout(check, 600))
    check() // повна висота екрана — ще до того, як з'явиться клавіатура
    vv?.addEventListener('resize', check)
    window.addEventListener('resize', check)
    window.addEventListener('orientationchange', rotate)
    document.addEventListener('focusin', later)
    document.addEventListener('focusout', later)
    return () => {
      vv?.removeEventListener('resize', check)
      window.removeEventListener('resize', check)
      window.removeEventListener('orientationchange', rotate)
      document.removeEventListener('focusin', later)
      document.removeEventListener('focusout', later)
    }
  }, [])

  // ---------- Похідні дані ----------

  const noteText = current && isNote(current) ? (index.get(current) ?? '') : ''
  const outline = useMemo(() => headings(noteText), [noteText])
  const outLinks = useMemo(() => outgoing(noteText), [noteText])
  const noteTags = useMemo(() => tags(noteText), [noteText])
  const wordCount = useMemo(() => words(splitFrontmatter(noteText).body), [noteText])
  const backlinks = useMemo(() => (current ? [...index].filter(([p, t]) => p !== current && linksTo(t, stem(current))).map(([p]) => p) : []), [index, current])

  const tasks = useMemo(() => findTasks(index), [index])
  // модуль «Глосарій»: терміни з «Глосарій.md» підсвічуються в редакторі
  const glossText = modOn('glossary') ? (index.get(GLOSSARY_FILE) ?? '') : ''
  const glossary = useMemo(() => parseGlossary(glossText), [glossText])
  // для підказок після «[[»: назви нотаток (без .md) і повні назви інших файлів
  const linkNames = useMemo(() => [...new Set(files.map((f) => (isNote(f) ? stem(f) : baseName(f))))].sort((a, b) => a.localeCompare(b, 'uk')), [files])
  // Модулі: що їм доступно з Бедрока
  const lastNote = current && isNote(current) ? current : (recent.find((r) => isNote(r) && files.includes(r)) ?? null)
  const toolDef = panel?.type === 'tool' ? toolById(panel.id) : undefined
  const toolView = toolDef?.view
  const toolCtx: ToolCtx | null = vault
    ? {
        vault,
        index,
        files,
        note: lastNote,
        open: (path) => (setPanel(null), void openFile(path)),
        read: (path) => (path === current ? flush().then(() => vault.read(path)) : vault.read(path)),
        write: writeText,
        append: appendText,
        attach,
        say,
        bibleTr,
        close,
        arg: panel?.type === 'tool' ? panel.arg : undefined,
        openTool: (id, arg) => setPanel({ type: 'tool', id, arg }),
        hasTool: modOn,
      }
    : null

  const embedOf = async (name: string): Promise<Embed | null> => {
    if (!vault) return null
    const path = resolve(name, files)
    if (!path) {
      // ![[фото.png]], яке лишилось на іншому пристрої: ескіз із позначкою «хмарка»
      for (const [p, items] of remoteAll()) if (isImage(p) && (p === name || p.endsWith('/' + name))) return { url: await placeholderUrl(vault, p, items[0]) }
      return null
    }
    if (isImage(path)) return { url: await fileUrl(vault, path) }
    if (isAudio(path)) return { url: await fileUrl(vault, path), audio: true }
    if (isDrawing(path)) {
      const { drawingSvg } = await import('./drawingSvg')
      const json = await vault.read(path)
      if (!/"elements"\s*:\s*\[\s*\{/.test(json)) return { text: 'Порожній малюнок — натисніть, щоб малювати' }
      return { url: await drawingSvg(json, theme.dark) }
    }
    if (isNote(path)) {
      const body = splitFrontmatter(index.get(path) ?? (await vault.read(path)))
        .body.replace(/^#{1,6}\s+/gm, '')
        .replace(/!\[\[[^\]]*\]\]|!\[[^\]]*\]\([^)]*\)/g, '')
        .replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, a: string, b?: string) => b ?? a)
        .replace(/(\*\*|__|`|~~)/g, '')
        .replace(/\n{3,}/g, '\n\n')
        .trim()
      return { text: body.length > 400 ? body.slice(0, 400) + '…' : body || '(порожня нотатка)' }
    }
    return { text: baseName(path) }
  }
  // ---------- Схема всередині нотатки ----------
  // Схема — звичайний файл .excalidraw поруч із нотаткою, а в тексті стоїть ![[Схема.excalidraw]] (так само в Obsidian).
  // Клік по малюнку відкриває полотно поверх нотатки; після «Готово» малюнок у тексті оновлюється.
  const drawSave = useRef<{ t: number; path: string; json: string } | null>(null)
  const saveDrawing = async () => {
    const p = drawSave.current
    if (!p || !vault) return
    drawSave.current = null
    clearTimeout(p.t)
    await vault.write(p.path, p.json)
    setIndex((m) => new Map(m).set(p.path, p.json))
    syncSoon()
  }
  const queueDrawing = (path: string, json: string) => {
    clearTimeout(drawSave.current?.t)
    drawSave.current = { path, json, t: window.setTimeout(() => void saveDrawing(), 600) }
  }
  const editDrawing = async (name: string) => {
    if (!vault) return
    const path = resolve(name, files)
    if (!path) return say('Не знайшов файл схеми')
    await flush()
    setDraw({ path, name, json: await vault.read(path) })
  }
  const closeDrawing = async () => {
    const d = draw
    await saveDrawing()
    setDraw(null)
    if (d) (editor?.refreshEmbed(d.name), editor?.focus())
  }
  const newDrawing = async () => {
    if (!vault || !current || !isNote(current) || !editor || readOnly) return
    const path = await freeName(vault, dirName(current), `${stem(current)} — схема`, DRAW_EXT)
    const json = JSON.stringify({ type: 'excalidraw', version: 2, source: 'bedrock', elements: [], appState: {}, files: {} })
    await vault.write(path, json)
    await load(vault)
    editor.embedBlock(baseName(path))
    setDraw({ path, name: baseName(path), json })
    syncSoon()
  }

  const propKeys = useMemo(() => {
    const c = new Map<string, number>()
    for (const t of index.values()) if (t.startsWith('---')) for (const p of splitFrontmatter(t).props) c.set(p.key, (c.get(p.key) ?? 0) + 1)
    return [...c].sort((a, b) => b[1] - a[1]).map(([k]) => k)
  }, [index])

  async function setPropIn(path: string, key: string, value: string) {
    if (!vault) return
    if (path === current) await flush()
    const text = await vault.read(path).catch(() => null)
    if (text === null) return
    const next = setProp(text, key, value)
    if (next === text) return
    await vault.write(path, next)
    setIndex((m) => new Map(m).set(path, next))
    if (path === current) (setContent(next), setVersion((x) => x + 1))
    syncSoon()
  }

  // Нагадування з часом: сповіщення, коли настав час (поки Бедрок відкритий чи працює як застосунок)
  useEffect(() => {
    if (!vault || !('Notification' in window)) return
    const KEY = 'bedrock.notified'
    const check = () => {
      if (Notification.permission !== 'granted') return
      const done = new Set<string>(JSON.parse(localStorage.getItem(KEY) ?? '[]'))
      const now = Date.now()
      for (const t of tasks) {
        const id = reminderKey(vault.name, t)
        if (t.done || !t.time || t.due > now || now - t.due > 6 * 3600_000 || done.has(id)) continue
        done.add(id)
        const body = `${t.time} · ${stem(t.path)}`
        const plain = () => void new Notification(t.text, { body, tag: id })
        Promise.resolve(navigator.serviceWorker?.getRegistration())
          .then((r) => (r ? r.showNotification(t.text, { body, tag: id, data: { path: t.path }, icon: '/icon.svg' }) : plain()))
          .catch(plain)
      }
      localStorage.setItem(KEY, JSON.stringify([...done].slice(-300)))
    }
    check()
    const timer = setInterval(check, 30_000)
    return () => clearInterval(timer)
  }, [vault, tasks])

  // Нагадування — на сервер, щоб сповіщення приходили й тоді, коли Бедрок закрито (якщо їх увімкнено)
  const [pushOn, setPushOn] = useState(pushEnabled)
  const sentReminders = useRef('')
  useEffect(() => {
    if (!vault || !link || !token || !pushOn || link.role === 'read') return
    const timer = window.setTimeout(() => {
      const sig = link.vaultId + JSON.stringify(tasks.filter((t) => !t.done && t.time && t.due > Date.now()).map((t) => [t.path, t.text, t.due]))
      if (sig === sentReminders.current) return
      uploadReminders(link.vaultId, vault.name, tasks, !!link.encrypted)
        .then(() => (sentReminders.current = sig))
        .catch(() => {})
    }, 3000)
    return () => clearTimeout(timer)
  }, [vault, link, token, pushOn, tasks])

  // Спільний сейф? (тоді нотатки можна правити разом наживо)
  useEffect(() => {
    if (!link || !token || link.encrypted) return setShared(false)
    if (link.role && link.role !== 'owner') return setShared(true)
    let on = true
    listVaults()
      .then((vs) => on && setShared((vs.find((v) => v.id === link.vaultId)?.members ?? 0) > 0))
      .catch(() => {})
    return () => {
      on = false
    }
  }, [link?.vaultId, link?.role, link?.encrypted, token, panel?.type === 'sync']) // eslint-disable-line react-hooks/exhaustive-deps

  // Кімната наживо для відкритої нотатки
  useEffect(() => {
    if (!shared || !link || !current || !isNote(current) || !account) return
    let r: LiveRoom | null = null
    let on = true
    void import('./live').then(({ LiveRoom }) => {
      if (!on) return
      r = new LiveRoom(link.vaultId, current, { name: account.name })
      r.onPeers = setPeers
      r.onLost = () => setVersion((x) => x + 1)
      setRoom(r)
    })
    return () => {
      on = false
      r?.stop()
      setRoom(null)
      setPeers(0)
    }
  }, [shared, link?.vaultId, current, version, account?.name]) // eslint-disable-line react-hooks/exhaustive-deps

  // Натиснули на сповіщення — відкриваємо нотатку
  useEffect(() => {
    if (!vault) return
    const onMsg = (e: MessageEvent) => typeof e.data?.open === 'string' && void openFile(e.data.open)
    navigator.serviceWorker?.addEventListener('message', onMsg)
    const m = /^#open=(.+)$/.exec(location.hash)
    if (m) {
      history.replaceState(null, '', location.pathname + location.search)
      void openFile(decodeURIComponent(m[1]))
    }
    return () => navigator.serviceWorker?.removeEventListener('message', onMsg)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vault])

  // Модуль «Резервні копії»: нагадуємо, коли минув тиждень
  const backupNagged = useRef('')
  useEffect(() => {
    if (!vault || !modOn('backup') || backupNagged.current === vault.name) return
    backupNagged.current = vault.name
    const last = Number(localStorage.getItem(`bedrock.backup:${vault.name}`)) || 0
    if (Date.now() - last > 7 * 86400_000) setTimeout(() => say(last ? 'Минуло понад тиждень від останньої резервної копії' : 'Резервної копії ще не було', undefined, { label: 'Зробити', run: () => setPanel({ type: 'tool', id: 'backup' }) }), 4000)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vault, settings.modules])

  // Поділилися з іншої програми (телефон, розширення браузера) — усе лягає у «Вхідні»
  useEffect(() => {
    if (!vault || !location.search.includes('share')) return
    void (async () => {
      const got = await takeShare()
      if (!got) return
      try {
        const lines: string[] = []
        for (const f of got.files) {
          if (/^text\//.test(f.type) || /\.(md|txt)$/i.test(f.name)) lines.push((await f.text()).slice(0, 4000))
          else {
            const path = await attach(f, { compress: getImgPref() === 'never' ? false : undefined })
            lines.push(f.type.startsWith('image/') ? `![](${path.replace(/[ ()]/g, encodeURIComponent)})` : `[[${path}]]`)
          }
        }
        await addToInbox(vault, { title: got.title, text: [got.text, ...lines].filter(Boolean).join(' '), url: got.url })
        await refresh()
        say('Додано у «Вхідні»', INBOX)
      } catch (e) {
        say('Не вдалося додати: ' + (e as Error).message)
      }
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vault])

  const jumpTo = (i: number) => {
    setPanel(null)
    document.querySelectorAll('.editor .ProseMirror :is(h1,h2,h3,h4,h5,h6)')[i]?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }
  const ThemeIcon = theme.pref === 'system' ? Monitor : theme.pref === 'light' ? Sun : Moon

  const commands: Command[] = [
    { id: 'new', label: 'Створити нотатку', icon: <FilePlus size={17} />, keys: 'Alt N', run: () => newHere() },
    { id: 'canvas', label: 'Нова дошка (картки й стрілки)', icon: <LayoutDashboard size={17} />, run: () => newHere(here, undefined, 'canvas') },
    ...(current && isNote(current) && editor && !readOnly ? [{ id: 'scheme', label: 'Схема в нотатці (малювати під текстом)', icon: <PenTool size={17} />, run: () => void newDrawing() }] : []),
    { id: 'draw', label: 'Новий малюнок', icon: <PenTool size={17} />, run: () => newHere(here, undefined, 'drawing') },
    { id: 'folder', label: 'Нова папка або пласт', icon: <Layers size={17} />, run: () => newHere(here, undefined, 'folder') },
    { id: 'home', label: 'Огляд сейфу', icon: <House size={17} />, run: goHome },
    { id: 'nav', label: 'Пласти й папки', icon: <ListTree size={17} />, keys: 'Ctrl \\', run: openNav },
    { id: 'focus', label: focus ? 'Вийти з режиму фокусу' : 'Режим фокусу', icon: <Maximize2 size={17} />, keys: 'Ctrl .', run: toggleFocus },
    ...(['system', 'light', 'dark'] as const).map((p) => ({ id: 'theme-' + p, label: `Тема: ${THEME_NAMES[p].toLowerCase()}`, icon: p === 'system' ? <Monitor size={17} /> : p === 'light' ? <Sun size={17} /> : <Moon size={17} />, run: () => theme.setPref(p) })),
    { id: 'sync', label: 'Синхронізація', icon: <Cloud size={17} />, run: () => setPanel({ type: 'sync' }) },
    ...(syncState !== 'off' ? [{ id: 'sync-now', label: 'Синхронізувати зараз', icon: <RefreshCw size={17} />, run: () => void runSync.current() }] : []),
    ...(current && isNote(current) && editor ? [{ id: 'remind', label: 'Додати нагадування', icon: <Bell size={17} />, run: () => setPanel({ type: 'remind' }) }] : []),
    ...(current && isNote(current) ? [{ id: 'history', label: 'Історія версій', icon: <History size={17} />, run: () => setPanel({ type: 'history', path: current }) }] : []),
    ...(current && isNote(current) ? [{ id: 'publish', label: 'Опублікувати як сторінку', icon: <Globe size={17} />, run: () => setPanel({ type: 'publish', path: current }) }] : []),
    ...(current && isNote(current) ? [{ id: 'print', label: 'Друк або PDF', icon: <Printer size={17} />, run: () => printNote(current) }] : []),
    { id: 'table', label: here ? `Таблиця папки «${baseName(here)}»` : 'Таблиця всіх нотаток', icon: <Table2 size={17} />, run: () => setPanel({ type: 'table', dir: here }) },
    ...(wide ? [{ id: 'split', label: split ? 'Закрити нотатку поруч' : 'Розділити екран: дві нотатки поруч', icon: <Columns2 size={17} />, run: () => (split ? setSplit(null) : current ? openBeside(current) : say('Спершу відкрийте нотатку')) }] : []),
    { id: 'graph', label: 'Граф зв’язків', icon: <Waypoints size={17} />, run: () => setPanel({ type: 'graph' }) },
    { id: 'look', label: 'Вигляд: теми, шрифт і розмір тексту', icon: <Type size={17} />, run: () => setPanel({ type: 'look' }) },
    { id: 'modules', label: 'Модулі', icon: <Puzzle size={17} />, run: () => setPanel({ type: 'modules' }) },
    ...TOOLS.filter((t) => t.view && modOn(t.id)).map((t) => ({ id: 'tool-' + t.id, label: t.name, group: 'Модулі', hint: 'модуль', icon: t.icon, run: () => setPanel({ type: 'tool', id: t.id }) })),
    { id: 'trash', label: 'Кошик', icon: <Trash2 size={17} />, run: () => setPanel({ type: 'trash' }) },
    { id: 'import', label: 'Імпорт нотаток (Notion, Google Keep, Obsidian, .zip, .rar, .md)', icon: <FileInput size={17} />, run: () => setPanel({ type: 'import' }) },
    { id: 'compress', label: 'Стиснути зображення (звільнити місце)', icon: <ImageDown size={17} />, run: () => setPanel({ type: 'compress' }) },
    { id: 'migrate', label: 'Перенести сейф: браузер ⇄ папка на диску', icon: <FolderOutput size={17} />, run: () => setPanel({ type: 'migrate' }) },
    { id: 'zip', label: 'Завантажити весь сейф (.zip)', icon: <Archive size={17} />, run: downloadZip },
    { id: 'refresh', label: 'Перечитати файли', icon: <RefreshCw size={17} />, run: refresh },
    { id: 'close', label: 'Закрити сейф', icon: <LogOut size={17} />, run: closeVault },
  ]

  // ---------- Вхід ----------

  if (booting)
    return (
      <div className="splash">
        <img src="/icon.svg?v=2" alt="Бедрок" />
      </div>
    )

  if (!vault)
    return (
      <div className="welcome" style={mineralStyle('ochre')}>
        <Strata seed="Бедрок" height={260} layers={9} className="welcome-strata" />
        <div className="welcome-card">
          <Logo size={56} />
          <h1>Бедрок</h1>
          <p className="lead">Тверда основа для ваших думок. Нотатки й малюнки — у звичайних файлах, які належать вам.</p>
          {last?.kind === 'fs' && (
            <button
              className="btn primary big"
              onClick={async () => {
                const v = await reopenFolder(last.handle)
                if (v) openVault(v)
              }}
            >
              <Undo2 size={18} /> Відкрити «{last.handle.name}»
            </button>
          )}
          {canOpenFolders() && (
            <button className={`btn big ${last?.kind === 'fs' ? '' : 'primary'}`} onClick={() => pickFolder().then(openVault).catch(() => {})}>
              <HardDrive size={18} /> Відкрити папку на диску
            </button>
          )}
          <button className={`btn big ${canOpenFolders() ? 'ghost' : 'primary'}`} onClick={() => openVault(new IdbVault())}>
            {idbList.length ? DEFAULT_IDB : 'Почати в браузері'}
          </button>
          {idbList.map((x) => (
            <button key={x.id} className="btn big ghost" onClick={() => openVault(openIdb(x))}>
              {x.name}
            </button>
          ))}
          <button
            className="link-btn"
            onClick={async () => {
              const name = prompt('Назва нового сейфу в браузері', 'Новий сейф')
              if (name?.trim()) openVault(await newIdbVault(name))
            }}
          >
            + Ще один сейф у браузері
          </button>
          <p className="faint small">{canOpenFolders() ? 'Ту саму папку можна відкрити й в Obsidian — файли сумісні.' : 'Нотатки зберігаються на цьому пристрої. Щоб вони були й на інших — увімкніть синхронізацію.'}</p>
        </div>
        {inviteCode && <InviteSheet code={inviteCode} signedIn={!!token} canFolder={canOpenFolders()} onLogin={() => (location.href = loginUrl())} onJoined={joinShared} onClose={() => (dropInvite(), setInviteCode(null))} />}
      </div>
    )

  const curMineral: Mineral = current ? mineralOf(current) : 'ochre'
  const crumbs = current ? dirName(current).split('/').filter(Boolean) : []
  const showPinned = wide && pinned && !sideHidden && !focus
  const itemPanel = panel?.type === 'item' ? panel : null
  const movePanel = panel?.type === 'move' ? panel : null

  const navPanel = (
    <Navigator
      tree={tree}
      current={current}
      pinned={pinned}
      canPin={wide}
      onOpen={openFile}
      onNew={(d) => newHere(d)}
      onNewLayer={() => newHere('', undefined, 'folder')}
      onMenu={(path, isDir) => setPanel({ type: 'item', path, isDir })}
      onMove={(from, dir) => move(from, join(dir, baseName(from)))}
      selected={selected}
      onSelect={setSelected}
      onMoveMany={(paths, dir) => void moveMany(paths, dir)}
      onPickMove={() => setPanel({ type: 'movemany' })}
      onDeleteMany={() => void removeMany(selected)}
      onOpenNew={(path) => void openFile(path, vault, true)}
      onPin={() => (setPinned(!pinned), setSideHidden(false), setPanel(null))}
      pinnedNotes={settings.pinned}
      onPinNote={togglePin}
      onDelete={remove}
    />
  )

  const linksBody = (
    <div className="sheet-body links">
      <button className="btn ghost small" onClick={() => setPanel({ type: 'graph' })}>
        <Waypoints size={16} /> Показати на графі
      </button>
      {outline.length > 0 && (
        <section>
          <h4>Зміст</h4>
          {outline.map((h, i) => (
            <button key={i} className={`toc h${h.level}`} onClick={() => jumpTo(i)}>
              {h.text}
            </button>
          ))}
        </section>
      )}
      <section>
        <h4>Посилаються сюди · {backlinks.length}</h4>
        {backlinks.length ? (
          backlinks.map((p) => (
            <button key={p} data-open={p} className="backlink" style={mineralStyle(mineralOf(p))} onClick={() => openFile(p)}>
              <b>{stem(p)}</b>
              <span>{snippet(index.get(p) ?? '', `[[${stem(current!)}`, 90)}</span>
            </button>
          ))
        ) : (
          <p className="hint">Ще жодна нотатка не посилається сюди.</p>
        )}
      </section>
      <section>
        <h4>Посилання звідси · {outLinks.length}</h4>
        {outLinks.length ? (
          <div className="chips">
            {outLinks.map((n) => {
              const f = resolve(n, files)
              return (
                <button key={n} data-open={f ?? undefined} className={`chip ${f ? '' : 'missing'}`} style={mineralStyle(f ? mineralOf(f) : 'granite')} onClick={() => openLink(n)} title={f ? '' : 'Ще не створено — натисніть, щоб створити'}>
                  <i /> {n}
                </button>
              )
            })}
          </div>
        ) : (
          <p className="hint">
            Напишіть <code>[[Назва]]</code>, щоб пов’язати нотатки.
          </p>
        )}
      </section>
    </div>
  )

  return (
    <div className={`app ${focus ? 'focus' : ''} ${typing ? 'typing' : ''} ${showPinned ? 'pinned' : ''}`} style={mineralStyle(curMineral)}
      // preventDefault — щоб браузер не вмикав прокручування колесиком
      onMouseDown={(e) => middleTarget(e) && e.preventDefault()}
      onAuxClick={(e) => {
        const path = middleTarget(e)
        if (path) (e.preventDefault(), void openFile(path, vault, true))
      }}
    >
      {showPinned && <aside className="side">{navPanel}</aside>}

      <main className="main">
        <header className="bar">
          {current ? (
            <span className={`crumb-wrap ${wide ? 'fixed' : ''}`}>
              <button className="crumb" onClick={() => (revealInNav(current), openNav())} title={wide ? `${current}
${showPinned ? 'Згорнути' : 'Показати'} пласти й папки` : 'Пласти й папки'}>
                <Logo size={20} />
                <span className="crumb-text">{crumbs.length ? crumbs.join(' / ') : 'Корінь сейфу'}</span>
              </button>
              <button
                className="crumb-copy"
                title="Скопіювати шлях"
                aria-label="Скопіювати шлях"
                onClick={() => void navigator.clipboard.writeText(current).then(() => say('Шлях скопійовано'), () => say('Не вдалося скопіювати'))}
              >
                <Copy size={14} />
              </button>
            </span>
          ) : (
            <button className="brand" onClick={openNav} title="Пласти й папки">
              <Logo size={22} />
              <span>{vault.name}</span>
            </button>
          )}
          {(
            <span className="nav-hist">
              <button className="icon" title="Назад (Alt+←)" aria-label="Назад" disabled={!navBack} onClick={() => void navGo(-1)}>
                <ChevronLeft size={19} />
              </button>
              <button className="icon" title="Вперед (Alt+→)" aria-label="Вперед" disabled={!navFwd} onClick={() => void navGo(1)}>
                <ChevronRight size={19} />
              </button>
            </span>
          )}
          {wide && !focus && tabs.length > 0 && (
            <nav className="tabs" aria-label="Відкриті файли">
              {tabs.map((t) => (
                <span key={t} className={`tab ${(t === BLANK ? blank && !current : t === current) ? 'on' : ''} ${t === split ? 'beside' : ''}`} style={mineralStyle(mineralOf(t))}>
                  <button className="tab-name" title={t || 'Нова вкладка'} onClick={(e) => (t === BLANK ? void openBlank() : e.ctrlKey || e.metaKey ? openBeside(t) : void openFile(t))} onAuxClick={(e) => e.button === 1 && closeTab(t)}>
                    <i />
                    <span>{t === BLANK ? 'Нова вкладка' : stem(t)}</span>
                  </button>
                  {isNote(t) && t !== current && t !== split && (
                    <button className="tab-x" title="Відкрити поруч" onClick={() => openBeside(t)}>
                      <Columns2 size={12} />
                    </button>
                  )}
                  <button className="tab-x" title="Закрити вкладку" onClick={() => closeTab(t)}>
                    <X size={12} />
                  </button>
                </span>
              ))}
              <button className="tab-add" title="Нова вкладка" aria-label="Нова вкладка" onClick={() => void openBlank()}>
                <Plus size={14} />
              </button>
            </nav>
          )}
          <span className="grow" />
          {peers > 0 && (
            <span className="live-peers" title="Цю нотатку зараз правлять разом із вами">
              <Users size={14} /> {peers + 1}
            </span>
          )}
          {current && <span className={`save ${status}`} title={status === 'saved' ? 'Збережено' : status === 'saving' ? 'Зберігаю…' : 'Помилка збереження!'} />}
          {!current && (
            <button className={`cloud ${syncState}`} title={STATUS_TEXT[syncState]} onClick={() => setPanel({ type: 'sync' })}>
              {syncState === 'off' ? <CloudOff size={18} /> : <Cloud size={18} />}
              <span>{syncState === 'off' ? 'Синхронізація' : account?.name ?? STATUS_TEXT[syncState]}</span>
            </button>
          )}
          {current && isNote(current) && (
            <button className="icon" title="Зміст і зв’язки" onClick={() => setPanel({ type: 'links' })}>
              <ListTree size={18} />
              {backlinks.length > 0 && <b className="badge">{backlinks.length}</b>}
            </button>
          )}
          {current && (
            <button className="icon" title="Дії з нотаткою" onClick={() => setPanel({ type: 'item', path: current, isDir: false })}>
              <Ellipsis size={19} />
            </button>
          )}
        </header>

        {current && content !== null ? (
          isCanvas(current) ? (
            <div className="drawing">
              <Suspense fallback={<div className="empty-state">Завантажуємо дошку…</div>}>
                <CanvasView key={current + version} initial={content} files={files} index={index} onChange={change} onOpen={openFile} />
              </Suspense>
            </div>
          ) : isDrawing(current) ? (
            <div className="drawing">
              <Suspense fallback={<div className="empty-state">Завантажуємо полотно…</div>}>
                <DrawingView key={current + version} initial={content} dark={theme.dark} onChange={change} />
              </Suspense>
            </div>
          ) : isNote(current) ? (
            <div className="doc">
              <div className="doc-head">
                <TitleInput key={current} value={stem(current)} onRename={(name) => move(current, join(dirName(current), name + NOTE_EXT))} />
                <span className="doc-mark" aria-hidden />
                <div className="doc-meta">
                  <span>{wordCount ? `${wordCount} слів` : 'Порожня'}</span>
                  {wordCount > 150 && <span>~{Math.round(wordCount / 180) || 1} хв</span>}
                  <TagRow tags={noteTags} readOnly={readOnly} onOpen={(t) => setPanel({ type: 'search', q: '#' + t })} onAdd={addTags} onRemove={removeTag} />
                </div>
              </div>
              {readOnly && <p className="readonly-note">Спільний сейф: ви можете лише читати. Зміни тут не підуть іншим.</p>}
              <fieldset className="props-box" disabled={readOnly}>
                <Properties props={props} onChange={propsChange} suggest={propKeys} />
              </fieldset>
              <Suspense fallback={<div className="editor-wait" aria-label="Завантажую редактор" />}>
              <NoteEditor
                key={current + version}
                initial={parsed?.body ?? content}
                onChange={noteChange}
                onOpenLink={openLink}
                onCaretLink={setCaretLink}
                onUpload={attach}
                resolveUrl={(url) => resolveImage(vault, url, current)}
                onReady={setEditor}
                bible={bibleOn}
                glossary={glossary}
                onCaretBible={setCaretRef}
                readOnly={readOnly}
                names={linkNames}
                embed={embedOf}
                onEditDrawing={readOnly ? undefined : (n) => void editDrawing(n)}
                onNewDrawing={readOnly ? undefined : () => void newDrawing()}
                collab={shared}
                live={room}
              />
              </Suspense>
              {(backlinks.length > 0 || outLinks.length > 0) && (
                <footer className="doc-links">
                  {backlinks.length > 0 && (
                    <section>
                      <h4>Посилаються сюди</h4>
                      <div className="backlinks">
                        {backlinks.map((p) => (
                          <button key={p} data-open={p} className="backlink" style={mineralStyle(mineralOf(p))} onClick={() => openFile(p)}>
                            <b>{stem(p)}</b>
                            <span>{snippet(index.get(p) ?? '', `[[${stem(current)}`, 90)}</span>
                          </button>
                        ))}
                      </div>
                    </section>
                  )}
                  {outLinks.length > 0 && (
                    <section>
                      <h4>Посилання звідси</h4>
                      <div className="chips">
                        {outLinks.map((n) => {
                          const f = resolve(n, files)
                          return (
                            <button key={n} data-open={f ?? undefined} className={`chip ${f ? '' : 'missing'}`} style={mineralStyle(f ? mineralOf(f) : 'granite')} onClick={() => openLink(n)}>
                              <i /> {n}
                            </button>
                          )
                        })}
                      </div>
                    </section>
                  )}
                </footer>
              )}
            </div>
          ) : isImage(current) ? (
            <ImageGallery vault={vault} files={files} current={current} onOpen={(p) => void openFile(p)} />
          ) : fileView && isAudio(current) ? (
            <div className="file-view">
              <audio src={fileView} controls />
              <p className="faint small">{baseName(current)}</p>
            </div>
          ) : fileView && isPdf(current) && modOn('pdf') ? (
            <Suspense fallback={<div className="editor-wait" />}>
              <PdfReader url={fileView} path={current} files={files} current={lastNote} onQuote={quoteTo} />
            </Suspense>
          ) : fileView && isPdf(current) ? (
            <div className="file-view pdf">
              <iframe src={fileView} title={baseName(current)} />
            </div>
          ) : (
            <div className="empty-state">Цей тип файлу Бедрок поки не відкриває.</div>
          )
        ) : (
          <div className="doc">
            {blank && wide ? (
              <NewTab
                recent={recent.filter((p) => files.includes(p)).slice(0, 6)}
                onOpen={(p) => void openFile(p)}
                onSearch={() => setPanel({ type: 'search' })}
                onNav={showNav}
                onCreate={(kind) => newHere(here, undefined, kind)}
              />
            ) : (
            <Home
              tree={tree}
              files={files}
              index={index}
              recent={recent}
              onOpen={openFile}
              onSearch={(q) => setPanel({ type: 'search', q })}
              onNew={(dir, t) => newHere(dir, t)}
              onLayer={(d) => (revealInNav(d + '/x'), showNav())}
              onStarter={createStarter}
              onCapture={capture}
              pinned={settings.pinned}
              tasks={tasks}
              onToggleTask={setTask}
              onPin={togglePin}
              onDelete={remove}
              selected={selected}
              onSelect={setSelected}
              onPickMove={() => setPanel({ type: 'movemany' })}
              onDeleteMany={() => void removeMany(selected)}
            />
            )}
          </div>
        )}
      </main>

      {draw && (
        <div className="draw-sheet" role="dialog" aria-label="Схема">
          <div className="draw-sheet-head">
            <b>Схема</b>
            <span>Зберігається сама</span>
            <button className="btn primary" onClick={() => void closeDrawing()}>
              Готово
            </button>
          </div>
          <Suspense fallback={<div className="empty-state">Завантажуємо полотно…</div>}>
            <DrawingView initial={draw.json} dark={theme.dark} onChange={(json) => queueDrawing(draw.path, json)} />
          </Suspense>
        </div>
      )}
      {wide && split && !focus && vault && (
        <Suspense fallback={null}>
        <Pane
          vault={vault}
          path={split}
          rev={splitRev}
          names={linkNames}
          embed={embedOf}
          bible={bibleOn}
          glossary={glossary}
          readOnly={readOnly}
          resolveUrl={(url) => resolveImage(vault, url, split)}
          onOpenLink={openLink}
          onSave={saveBeside}
          onSwap={() => {
            const other = current
            void openFile(split).then(() => setSplit(other && isNote(other) ? other : null))
          }}
          onClose={() => setSplit(null)}
        />
        </Suspense>
      )}

      {wide && !split && current && isNote(current) && outline.length > 1 && !focus && (
        <nav className="minimap" aria-label="Зміст">
          {outline.map((h, i) => (
            <button key={i} className={`h${h.level}`} onClick={() => jumpTo(i)}>
              <i />
              <span>{h.text}</span>
            </button>
          ))}
        </nav>
      )}

      {caretRef && bibleOn && !panel && current && isNote(current) && (
        <BibleCard refv={caretRef} tr={bibleTr} onTr={(t) => void saveSettings({ ...settings, bible: t })} onInsert={(md) => editor?.block(md)} onClose={() => setCaretRef(null)} onOpen={modOn('bibleside') ? () => setPanel({ type: 'tool', id: 'bibleside', arg: `${caretRef.book}:${caretRef.chapter}:${caretRef.verses[0] ?? ''}` }) : undefined} />
      )}

      {selWord && !caretLink && !panel && (
        <button className="link-chip" onMouseDown={(e) => e.preventDefault()} onClick={() => setPanel({ type: 'tool', id: 'dict', arg: selWord })}>
          <Languages size={16} /> Знайти в словнику «{selWord}»
        </button>
      )}

      {caretLink && !panel && (
        <button className="link-chip" onMouseDown={(e) => e.preventDefault()} onClick={() => openLink(caretLink)}>
          <ArrowUpRight size={16} /> {resolve(caretLink, files) ? 'Відкрити' : 'Створити'} «{caretLink}»
        </button>
      )}

      {typing && inEditor && editor && current && isNote(current) && (
        <EditorBar api={editor} onDraw={readOnly ? undefined : () => void newDrawing()} onPhoto={() => photoInput.current?.click()} onRemind={() => setPanel({ type: 'remind' })} onDone={() => (document.activeElement as HTMLElement | null)?.blur()} />
      )}
      <input ref={photoInput} type="file" accept="image/*" multiple hidden onChange={(e) => (void pickPhotos(e.target.files), (e.target.value = ''))} />

      {typing && !(inEditor && editor && current && isNote(current)) && (
        <button className="kb-done" onMouseDown={(e) => e.preventDefault()} onClick={() => (document.activeElement as HTMLElement | null)?.blur()}>
          <ChevronDown size={18} /> Готово
        </button>
      )}

      {focus ? (
        <button className="focus-exit" title="Вийти з фокусу (Esc)" onClick={toggleFocus}>
          <Minimize2 size={16} /> Вийти з фокусу
        </button>
      ) : (
        <nav className="dock" aria-label="Головне">
          <DockBtn label="Огляд" on={!current && !panel} onClick={goHome}>
            <House size={21} />
          </DockBtn>
          <DockBtn label="Пласти" on={panel?.type === 'nav' || showPinned} onClick={openNav}>
            <Layers size={21} />
          </DockBtn>
          <button className="dock-add" aria-label="Створити (Alt N)" title="Створити (Alt N)" onClick={() => newHere()}>
            <Plus size={24} />
          </button>
          <DockBtn label="Пошук" on={panel?.type === 'search'} onClick={() => setPanel({ type: 'search' })}>
            <SearchIcon size={21} />
          </DockBtn>
          <DockBtn label="Ще" on={panel?.type === 'more'} onClick={() => setPanel({ type: 'more' })}>
            <Ellipsis size={21} />
            <i className={`sync-dot ${syncState}`} />
          </DockBtn>
        </nav>
      )}

      {toast && (
        <div className="toast">
          <span>{toast.text}</span>
          {toast.open && (
            <button onClick={() => (openFile(toast.open!), setToast(null))}>
              Відкрити <ArrowRight size={14} />
            </button>
          )}
          {toast.action && (
            <button onClick={() => (toast.action!.run(), setToast(null))}>
              <Undo2 size={14} /> {toast.action.label}
            </button>
          )}
        </div>
      )}

      {/* ---------- Шторки ---------- */}

      {panel?.type === 'nav' && (
        <Sheet onClose={() => (selected.length ? setSelected([]) : close())} side="left" className="nav-sheet">
          {navPanel}
        </Sheet>
      )}
      {panel?.type === 'search' && <Search files={files} dirs={dirs} onDir={(d) => (revealInNav(d + '/x'), showNav())} index={index} recent={recent} commands={commands} initial={panel.q} onOpen={openFile} onCreate={(name) => createNote(here, name, TEMPLATES[0])} onClose={close} ocr={modOn('ocr') && vault ? (q) => import('./ocr').then((m) => m.searchOcr(vault.name, q)) : undefined} />}
      {panel?.type === 'create' && <CreateSheet dirs={dirs} dir={panel.dir} kind={panel.kind} template={panel.template} onCreate={create} onClose={close} />}
      {panel?.type === 'name' && <NameDialog {...panel} onClose={close} />}
      {panel?.type === 'links' && current && (
        <Sheet onClose={close} title={stem(current)}>
          {linksBody}
        </Sheet>
      )}
      {itemPanel && (
        <Sheet onClose={close} title={itemPanel.isDir ? baseName(itemPanel.path) : stem(itemPanel.path)}>
          <div className="sheet-body menu" style={mineralStyle(mineralOf(itemPanel.isDir ? itemPanel.path + '/' : itemPanel.path))}>
            {!itemPanel.isDir && itemPanel.path !== current && (
              <button onClick={() => openFile(itemPanel.path)}>
                <ArrowUpRight size={18} /> Відкрити
              </button>
            )}
            {wide && !itemPanel.isDir && isNote(itemPanel.path) && itemPanel.path !== split && (
              <button onClick={() => openBeside(itemPanel.path)}>
                <Columns2 size={18} /> {itemPanel.path === current ? 'Показати поруч іншу нотатку' : 'Відкрити поруч'}
              </button>
            )}
            {itemPanel.isDir && (
              <button onClick={() => newHere(itemPanel.path)}>
                <FilePlus size={18} /> Створити тут
              </button>
            )}
            {itemPanel.isDir && (
              <button onClick={() => setPanel({ type: 'table', dir: itemPanel.path })}>
                <Table2 size={18} /> Показати таблицею
              </button>
            )}
            <button onClick={() => rename(itemPanel.path)}>
              <Pencil size={18} /> Перейменувати
            </button>
            <button onClick={() => setPanel({ type: 'move', path: itemPanel.path })}>
              <FolderInput size={18} /> Перемістити…
            </button>
            {!itemPanel.isDir && (
              <button onClick={() => (togglePin(itemPanel.path), close())}>
                {isPinned(itemPanel.path) ? <PinOff size={18} /> : <Pin size={18} />} {isPinned(itemPanel.path) ? 'Відкріпити з огляду' : 'Закріпити на огляді'}
              </button>
            )}
            {!itemPanel.isDir && isNote(itemPanel.path) && (
              <button onClick={() => setPanel({ type: 'history', path: itemPanel.path })}>
                <History size={18} /> Історія версій
              </button>
            )}
            {!itemPanel.isDir && isNote(itemPanel.path) && (
              <button onClick={() => setPanel({ type: 'publish', path: itemPanel.path })}>
                <Globe size={18} /> Опублікувати
              </button>
            )}
            {!itemPanel.isDir && isNote(itemPanel.path) && (
              <button onClick={() => printNote(itemPanel.path)}>
                <Printer size={18} /> Друк або PDF
              </button>
            )}
            {itemPanel.path === current && (
              <button onClick={() => (close(), toggleFocus())}>
                <Maximize2 size={18} /> Режим фокусу
              </button>
            )}
            {itemPanel.isDir && !itemPanel.path.includes('/') && (
              <div className="swatches">
                <span>Колір пласту</span>
                <div>
                  {MINERALS.map((m) => (
                    <button key={m.id} title={m.name} className={mineralOf(itemPanel.path + '/') === m.id ? 'on' : ''} style={mineralStyle(m.id)} onClick={() => (void saveSettings({ ...settings, colors: { ...settings.colors, [itemPanel.path]: m.id } }), repaint((x) => x + 1))} />
                  ))}
                </div>
              </div>
            )}
            <button className="danger" onClick={() => remove(itemPanel.path)}>
              <Trash2 size={18} /> У кошик
            </button>
          </div>
        </Sheet>
      )}
      {movePanel && (
        <Sheet onClose={close} title={`Перемістити «${stem(baseName(movePanel.path))}»`}>
          <div className="sheet-body menu">
            {['', ...dirs]
              .filter((d) => d !== dirName(movePanel.path) && d !== movePanel.path && !d.startsWith(movePanel.path + '/'))
              .map((d) => (
                <button key={d || '/'} style={mineralStyle(d ? mineralOf(d + '/') : 'granite')} onClick={() => (close(), move(movePanel.path, join(d, baseName(movePanel.path))))}>
                  <i className="dot" /> {d ? d.split('/').join(' / ') : 'Корінь сейфу'}
                </button>
              ))}
          </div>
        </Sheet>
      )}
      {panel?.type === 'movemany' && (
        <Sheet onClose={() => setPanel(wide && pinned ? null : { type: 'nav' })} title={`Перемістити ${selected.length} ${plural(selected.length, 'елемент', 'елементи', 'елементів')}`}>
          <div className="sheet-body menu">
            {['', ...dirs]
              .filter((d) => !selected.some((x) => d === x || d.startsWith(x + '/')))
              .map((d) => (
                <button key={d || '/'} style={mineralStyle(d ? mineralOf(d + '/') : 'granite')} onClick={() => void moveMany(selected, d)}>
                  <i className="dot" /> {d ? d.split('/').join(' / ') : 'Корінь сейфу'}
                </button>
              ))}
          </div>
        </Sheet>
      )}
      {panel?.type === 'more' && (
        <Sheet onClose={close} title={vault.name}>
          <div className="sheet-body menu">
            <button onClick={() => setPanel({ type: 'sync' })}>
              {syncState === 'off' ? <CloudOff size={18} /> : <Cloud size={18} />}
              <span className="grow">Синхронізація</span>
              <span className={`menu-note ${syncState}`}>{syncState === 'off' ? 'вимкнено' : STATUS_TEXT[syncState]}</span>
            </button>
            <div className="seg theme">
              {(['system', 'light', 'dark'] as ThemePref[]).map((p) => (
                <button key={p} className={theme.pref === p ? 'on' : ''} onClick={() => theme.setPref(p)}>
                  {p === 'system' ? <Monitor size={16} /> : p === 'light' ? <Sun size={16} /> : <Moon size={16} />} {THEME_NAMES[p]}
                </button>
              ))}
            </div>
            {current && (
              <button onClick={() => (close(), toggleFocus())}>
                <Maximize2 size={18} /> Режим фокусу
              </button>
            )}
            <button onClick={() => setPanel({ type: 'graph' })}>
              <Waypoints size={18} /> Граф зв’язків
            </button>
            <button onClick={() => setPanel({ type: 'look' })}>
              <Type size={18} />
              <span className="grow">Теми, шрифт і розмір</span>
              <span className="menu-note">{SKINS.find((k) => k.id === activeSkin())?.name}</span>
            </button>
            {TOOLS.filter((t) => t.view && modOn(t.id)).map((t) => (
              <button key={t.id} onClick={() => setPanel({ type: 'tool', id: t.id })}>
                {t.icon} {t.name}
              </button>
            ))}
            <button onClick={() => setPanel({ type: 'modules' })}>
              <Puzzle size={18} />
              <span className="grow">Модулі</span>
              {TOOLS.some((t) => modOn(t.id)) && <span className="menu-note">увімкнено {TOOLS.filter((t) => modOn(t.id)).length}</span>}
            </button>
            <button onClick={() => setPanel({ type: 'trash' })}>
              <Trash2 size={18} /> Кошик
            </button>
            <button onClick={() => setPanel({ type: 'import' })}>
              <FileInput size={18} /> Імпорт з Notion, Google Keep, Obsidian…
            </button>
            <button onClick={() => setPanel({ type: 'migrate' })}>
              <FolderOutput size={18} /> Перенести сейф (браузер ⇄ папка)
            </button>
            <button onClick={() => (close(), downloadZip())}>
              <Archive size={18} /> Завантажити весь сейф (.zip)
            </button>
            <button onClick={() => (close(), refresh())}>
              <RefreshCw size={18} /> Перечитати файли
            </button>
            <button onClick={() => (close(), closeVault())}>
              <LogOut size={18} /> Закрити сейф
            </button>
            <p className="menu-foot">
              <ThemeIcon size={13} /> {vault.kind === 'fs' ? 'Папка на диску' : 'Зберігається в цьому браузері'}
            </p>
          </div>
        </Sheet>
      )}
      {inviteCode && !panel && <InviteSheet code={inviteCode} signedIn={!!token} canFolder={canOpenFolders()} onLogin={() => (location.href = loginUrl())} onJoined={joinShared} onClose={() => (dropInvite(), setInviteCode(null))} />}
      {panel?.type === 'look' && (
        <Sheet onClose={close} title="Вигляд">
          <Look />
        </Sheet>
      )}
      {panel?.type === 'modules' && (
        <Sheet onClose={close} title="Модулі">
          <Modules isOn={modOn} onToggle={toggleModule} onOpen={(id) => setPanel({ type: 'tool', id })} bibleTr={bibleTr} onTr={(t) => void saveSettings({ ...settings, bible: t })} />
        </Sheet>
      )}
      {panel?.type === 'tool' && vault && toolView && (
        <Sheet onClose={close} title={toolDef?.name} wide className="tool-sheet">
          <div className="sheet-body">
            <Suspense fallback={<div className="editor-wait" />}>{(() => { const V = toolView; return <V key={panel.id + '|' + (panel.arg ?? '')} {...toolCtx!} /> })()}</Suspense>
          </div>
        </Sheet>
      )}
      {panel?.type === 'import' && (
        <ImportSheet
          vault={vault}
          onClose={close}
          reload={async () => void (await load(vault))}
          onDone={(r) => (revealInNav(r.folder + '/x'), syncSoon())}
          say={say}
        />
      )}
      {panel?.type === 'compress' && (
        <CompressSheet
          vault={vault}
          beforeRun={flush}
          onClose={close}
          onDone={async (r) => {
            forgetUrls()
            await load(vault)
            const cur = live.current.current
            if (cur && isNote(cur)) {
              const text = await vault.read(cur).catch(() => null)
              if (text !== null) (setContent(text), setVersion((x) => x + 1))
            }
            close()
            say(r.done ? `Стиснуто зображень: ${r.done}, звільнено ${mb(r.saved)}` : 'Стискати не було чого — зображення вже легкі')
            syncSoon()
          }}
        />
      )}
      {imgAsk && <ImgAskSheet {...imgAsk} onAnswer={answerAsk} />}
      {panel?.type === 'migrate' && (
        <MigrateSheet
          vault={vault}
          onClose={close}
          say={say}
          onMoved={async (to, r) => {
            await flush()
            close()
            setCurrent(null)
            await openVault(to, false)
            setIdbList(await listIdbVaults())
            say(`Сейф перенесено в «${to.name}»: скопійовано ${r.copied}${r.skipped ? `, вже були — ${r.skipped}` : ''}${r.failed ? `, не вдалося — ${r.failed}` : ''}. Старий лишився на місці.`)
            syncSoon()
          }}
        />
      )}
      {panel?.type === 'table' && <TableSheet dir={panel.dir} index={index} onOpen={openFile} onSet={setPropIn} onClose={close} />}
      {panel?.type === 'graph' && (
        <Suspense fallback={null}>
          <Graph index={index} files={files} current={current && isNote(current) ? current : null} onOpen={openFile} onCreate={(n) => void openLink(n)} onTag={(t) => setPanel({ type: "search", q: "#" + t })} onClose={close} />
        </Suspense>
      )}
      {panel?.type === 'trash' && <TrashSheet vault={vault} onRestore={restore} onPurge={(ids) => purgeTrash(vault, ids)} onClose={close} />}
      {panel?.type === 'history' && (
        <HistorySheet vaultName={vault.name} path={panel.path} current={index.get(panel.path) ?? ''} onRestore={(text) => restoreVersion(panel.path, text)} onClose={close} />
      )}
      {panel?.type === 'remind' && <ReminderSheet onAdd={addReminder} onClose={close} extra={<PushToggle available={!!link && !!token} onChange={setPushOn} />} />}
      {panel?.type === 'publish' && vault && (
        <PublishSheet
          path={panel.path}
          read={async () => (panel.path === current && (await flush()), vault.read(panel.path))}
          signedIn={!!token}
          encrypted={!!link?.encrypted}
          onSignIn={() => (location.href = loginUrl())}
          onUrl={(url) => setPropIn(panel.path, PUBLISHED_PROP, url)}
          onCover={(v) => setPropIn(panel.path, 'обкладинка', v)}
          onClose={close}
        />
      )}
      {panel?.type === 'sync' && (
        <SyncPanel
          localName={vault.name}
          account={account}
          signedIn={!!token}
          link={link}
          status={syncState}
          error={syncErr}
          onLink={linkCloud}
          onUnlink={unlinkCloud}
          onSignOut={signOutCloud}
          onSyncNow={() => void runSync.current()}
          onClose={close}
          hasKey={hasKey}
          onUnlocked={() => (setHasKey(true), setSync('idle'), void runSync.current())}
          onRole={setRole}
          tree={tree}
          onTextOnly={async (on) => {
            if (!link) return
            const next = { ...link, textOnly: on }
            setLink(next)
            await saveLink(vault.name, next)
          }}
          onEncrypt={encryptLinked}
          onCompress={() => setPanel({ type: 'compress' })}
        />
      )}
    </div>
  )
}

// ---------- Дрібні компоненти ----------

function DockBtn({ label, on, onClick, children }: { label: string; on?: boolean; onClick(): void; children: React.ReactNode }) {
  return (
    <button className={`dock-btn ${on ? 'on' : ''}`} aria-label={label} title={label} onClick={onClick}>
      {children}
      <span>{label}</span>
    </button>
  )
}

function TitleInput({ value, onRename }: { value: string; onRename(v: string): void }) {
  const [v, setV] = useState(value)
  const ref = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    const t = ref.current
    if (t) (t.style.height = 'auto'), (t.style.height = t.scrollHeight + 'px')
  }, [v])
  const commit = () => {
    const t = v.trim()
    if (t && t !== value && !/[\\/:*?"<>|]/.test(t)) onRename(t)
    else setV(value)
  }
  return <textarea ref={ref} className="title" rows={1} value={v} spellCheck={false} onChange={(e) => setV(e.target.value.replace(/\n/g, ''))} onBlur={commit} onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), (e.target as HTMLTextAreaElement).blur())} />
}
