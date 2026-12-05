import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Cloud,
  CloudOff,
  Command as CommandIcon,
  FilePlus,
  FolderPlus,
  HardDrive,
  Hash,
  House,
  Link2,
  ListTree,
  LogOut,
  Maximize2,
  Minimize2,
  Monitor,
  Moon,
  PanelLeft,
  PanelRight,
  PenTool,
  RefreshCw,
  Search,
  Sun,
  Undo2,
  X,
} from 'lucide-react'
import { baseName, canOpenFolders, dirName, forgetVault, freeName, IdbVault, join, lastVault, pickFolder, rememberVault, reopenFolder, type Entry, type Vault } from './vault'
import { DRAW_EXT, headings, isDrawing, isNote, linksTo, NOTE_EXT, outgoing, renameLinks, resolve, snippet, stem, tags } from './md'
import { fill, STARTER_FOLDERS, TEMPLATES, WELCOME, type Template } from './templates'
import { layerOf, mineralOf, mineralStyle, MINERALS, setMineral } from './strata'
import { badName, Logo, NameDialog, NewNoteDialog, Strata, THEME_NAMES, useTheme } from './ui'
import { FileTree } from './Sidebar'
import { NoteEditor } from './NoteEditor'
import { Home } from './Home'
import { Palette, type Command } from './Palette'
import { captureToken, clearLinks, dropLink, fetchAccount, getLink, getToken, saveLink, signOut, syncVault, SyncError, type Account, type CloudVault, type Link } from './sync'
import { STATUS_TEXT, SyncPanel, type SyncStatus } from './SyncPanel'

const DrawingView = lazy(() => import('./DrawingView'))

type Dialog = { type: 'name'; title: string; value: string; onSubmit(v: string): void } | { type: 'note'; dir: string; template?: Template } | { type: 'palette' } | { type: 'sync' }

const flatFiles = (list: Entry[]): string[] => list.flatMap((e) => (e.kind === 'dir' ? flatFiles(e.children ?? []) : [e.path]))
const useStored = (key: string, init: boolean) => {
  const [v, setV] = useState(() => (localStorage.getItem(key) ?? String(init)) === 'true')
  useEffect(() => localStorage.setItem(key, String(v)), [key, v])
  return [v, setV] as const
}
const words = (md: string) => (md.replace(/[#>*_`[\]|-]/g, ' ').match(/[\p{L}\p{N}’']+/gu) ?? []).length

export default function App() {
  const theme = useTheme()
  const [vault, setVault] = useState<Vault | null>(null)
  const [last, setLast] = useState<Awaited<ReturnType<typeof lastVault>>>()
  const [tree, setTree] = useState<Entry[]>([])
  const [index, setIndex] = useState<Map<string, string>>(new Map())
  const [current, setCurrent] = useState<string | null>(null)
  const [content, setContent] = useState<string | null>(null)
  const [version, setVersion] = useState(0)
  const [selectedDir, setSelectedDir] = useState('')
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState<'saved' | 'saving' | 'error'>('saved')
  const [recent, setRecent] = useState<string[]>([])
  const [sideOpen, setSideOpen] = useStored('bedrock.side', true)
  const [inspOpen, setInspOpen] = useStored('bedrock.insp', true)
  const [focus, setFocus] = useState(false)
  const [, repaint] = useState(0)
  const searchRef = useRef<HTMLInputElement>(null)
  const pending = useRef<{ path: string; data: string } | null>(null)
  const timer = useRef(0)

  // синхронізація
  const justConnected = useRef(captureToken())
  const [token, setToken] = useState(() => getToken())
  const [account, setAccount] = useState<Account | null>(null)
  const [link, setLink] = useState<Link | null>(null)
  const [sync, setSync] = useState<SyncStatus>('idle')
  const [syncErr, setSyncErr] = useState<string | null>(null)
  const syncing = useRef(false)
  const syncAgain = useRef(false)
  const syncTimer = useRef(0)
  const runSync = useRef<() => Promise<void>>(async () => {})
  const live = useRef({ vault, link, current })
  live.current = { vault, link, current }
  const syncSoon = (ms = 3000) => {
    clearTimeout(syncTimer.current)
    syncTimer.current = window.setTimeout(() => void runSync.current(), ms)
  }

  const files = useMemo(() => flatFiles(tree), [tree])

  useEffect(() => {
    lastVault().then(async (l) => {
      if (l?.kind === 'idb') return openVault(new IdbVault())
      if (l?.kind === 'fs' && (await l.handle.queryPermission({ mode: 'readwrite' })) === 'granted') {
        const v = await reopenFolder(l.handle)
        if (v) return openVault(v)
      }
      setLast(l)
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ---------- Збереження ----------

  const flush = useCallback(async () => {
    clearTimeout(timer.current)
    const p = pending.current
    if (!p || !vault) return
    pending.current = null
    try {
      await vault.write(p.path, p.data)
      setStatus(pending.current ? 'saving' : 'saved')
      syncSoon()
    } catch (e) {
      console.error(e)
      setStatus('error')
    }
  }, [vault])

  const change = (data: string) => {
    if (!current) return
    pending.current = { path: current, data }
    setStatus('saving')
    if (isNote(current)) setIndex((m) => new Map(m).set(current, data))
    clearTimeout(timer.current)
    timer.current = window.setTimeout(flush, 500)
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
    return t
  }

  async function openVault(v: Vault) {
    await rememberVault(v)
    setVault(v)
    let t = await load(v)
    if (!t.length) {
      await v.write('Ласкаво просимо.md', WELCOME)
      t = await load(v)
    }
    const lastFile = localStorage.getItem(`bedrock.last:${v.name}`)
    if (lastFile && flatFiles(t).includes(lastFile)) openFile(lastFile, v)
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
    if (!navigator.onLine) return setSync('offline')
    syncing.current = true
    setSync('syncing')
    try {
      await flush()
      const work: Link = structuredClone(l)
      const report = await syncVault(v, work)
      // поки синхронізували, сейф могли закрити або від'єднати
      if (live.current.vault !== v || live.current.link?.vaultId !== l.vaultId) return
      await saveLink(v.name, work)
      setLink(work)
      setSync('idle')
      setSyncErr(null)
      if (report.pulled.length || report.conflicts.length) {
        await load(v)
        const cur = live.current.current
        if (cur && report.pulled.includes(cur) && !pending.current) {
          const text = await v.read(cur).catch(() => null)
          if (text === null) setCurrent(null)
          else (setContent(text), setVersion((x) => x + 1))
        }
      }
    } catch (e) {
      const err = e instanceof SyncError ? e : new SyncError('server', (e as Error).message)
      if (err.kind === 'offline') setSync('offline')
      else if (err.kind === 'auth') (setToken(null), setAccount(null))
      else (setSync('error'), setSyncErr(err.message))
    } finally {
      syncing.current = false
      if (syncAgain.current) (syncAgain.current = false), syncSoon(500)
    }
  }

  useEffect(() => {
    if (!token) return
    fetchAccount()
      .then(setAccount)
      .catch((e) => e instanceof SyncError && e.kind === 'auth' && setToken(null))
  }, [token])

  useEffect(() => {
    setLink(null)
    if (vault) getLink(vault.name).then((l) => live.current.vault === vault && setLink(l ?? null))
    if (vault && justConnected.current) (justConnected.current = false), setDialog({ type: 'sync' })
  }, [vault])

  const linkedId = link?.vaultId
  useEffect(() => {
    if (!vault || !linkedId || !token) return
    void runSync.current()
    const t = setInterval(() => document.visibilityState === 'visible' && void runSync.current(), 30_000)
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

  async function linkCloud(cv: CloudVault) {
    if (!vault) return
    const l: Link = { vaultId: cv.id, vaultName: cv.name, lastRev: 0, synced: {} }
    await saveLink(vault.name, l)
    setLink(l)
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

  const syncState: SyncStatus = !token || !link ? 'off' : sync

  // ---------- Файли ----------

  async function openFile(path: string, v = vault) {
    if (!v) return
    await flush()
    const text = await v.read(path).catch(() => '')
    setCurrent(path)
    setContent(text)
    setVersion((x) => x + 1)
    setSelectedDir(dirName(path))
    localStorage.setItem(`bedrock.last:${v.name}`, path)
    setRecent((r) => {
      const next = [path, ...r.filter((x) => x !== path)].slice(0, 20)
      localStorage.setItem(recentKey(v), JSON.stringify(next))
      return next
    })
  }

  async function goHome() {
    await flush()
    setCurrent(null)
    if (vault) localStorage.removeItem(`bedrock.last:${vault.name}`)
  }

  async function createNote(dir: string, name: string, t: Template) {
    if (!vault) return
    const path = await freeName(vault, dir, name, NOTE_EXT)
    await vault.write(path, fill(t, name))
    await load(vault)
    await openFile(path)
    syncSoon()
  }

  function createDrawing() {
    if (!vault) return
    const dir = selectedDir || (files.some((f) => f.startsWith('Малюнки/')) ? 'Малюнки' : '')
    setDialog({
      type: 'name',
      title: 'Новий малюнок',
      value: 'Схема',
      onSubmit: async (name) => {
        const path = await freeName(vault, dir, name, DRAW_EXT)
        await vault.write(path, JSON.stringify({ type: 'excalidraw', version: 2, source: 'bedrock', elements: [], appState: {}, files: {} }))
        await load(vault)
        await openFile(path)
        syncSoon()
      },
    })
  }

  function createFolder() {
    if (!vault) return
    setDialog({
      type: 'name',
      title: selectedDir ? `Нова папка в «${baseName(selectedDir)}»` : 'Новий пласт (папка верхнього рівня)',
      value: '',
      onSubmit: async (name) => {
        const path = join(selectedDir, name)
        await vault.mkdir(path)
        await load(vault)
        setSelectedDir(path)
      },
    })
  }

  async function createStarter() {
    if (!vault) return
    for (const f of STARTER_FOLDERS) await vault.mkdir(f)
    // Різні кольори для стартових пластів
    const picks = ['lapis', 'malachite', 'ochre', 'amethyst', 'amber'] as const
    STARTER_FOLDERS.map(layerOf)
      .filter((l, i, a) => a.indexOf(l) === i)
      .forEach((l, i) => setMineral(l, picks[i % picks.length]))
    await load(vault)
  }

  function recolor(layer: string) {
    const ids = MINERALS.map((m) => m.id)
    const now = mineralOf(layer + '/')
    setMineral(layer, ids[(ids.indexOf(now as (typeof ids)[number]) + 1) % ids.length])
    repaint((x) => x + 1)
  }

  // Перенести/перейменувати й оновити [[посилання]] в інших нотатках.
  async function move(from: string, to: string) {
    if (!vault || from === to) return
    if (await vault.exists(to)) return alert('Тут уже є файл або папка з такою назвою.')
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
    await load(vault)
    if (current && (current === from || current.startsWith(from + '/'))) await openFile(to + current.slice(from.length))
    syncSoon()
  }

  function rename(path: string) {
    const isFile = files.includes(path)
    const ext = isFile ? (isDrawing(path) ? DRAW_EXT : isNote(path) ? NOTE_EXT : '') : ''
    setDialog({ type: 'name', title: 'Нова назва', value: isFile ? stem(path) : baseName(path), onSubmit: (name) => move(path, join(dirName(path), name + ext)) })
  }

  async function remove(path: string) {
    if (!vault) return
    const isDir = !files.includes(path)
    if (!confirm(isDir ? `Видалити папку «${baseName(path)}» з усім вмістом?` : `Видалити «${stem(path)}»?`)) return
    if (pending.current?.path.startsWith(path)) pending.current = null
    await vault.remove(path)
    await load(vault)
    if (current && (current === path || current.startsWith(path + '/'))) setCurrent(null)
    syncSoon()
  }

  async function openLink(name: string) {
    if (!vault) return
    const found = resolve(name, files)
    if (found) return openFile(found)
    await createNote(current ? dirName(current) : '', name, TEMPLATES[0])
  }

  const newNote = (dir = selectedDir, template?: Template) => setDialog({ type: 'note', dir, template })
  const toggleFocus = () => setFocus((f) => !f)

  // ---------- Клавіші ----------

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!vault) return
      if (e.key === 'Escape' && focus && !dialog) return setFocus(false)
      if (e.altKey && !e.ctrlKey && e.code === 'KeyN') return (e.preventDefault(), newNote())
      if (!(e.ctrlKey || e.metaKey)) return
      const c = e.code
      if ((c === 'KeyK' || c === 'KeyP' || c === 'KeyO') && !e.shiftKey) (e.preventDefault(), setDialog({ type: 'palette' }))
      else if (c === 'KeyF' && e.shiftKey) (e.preventDefault(), setSideOpen(true), setFocus(false), setTimeout(() => searchRef.current?.focus()))
      else if (c === 'KeyS') (e.preventDefault(), flush())
      else if (c === 'Backslash') (e.preventDefault(), e.shiftKey ? setInspOpen((v) => !v) : setSideOpen((v) => !v))
      else if (c === 'Period') (e.preventDefault(), toggleFocus())
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  // ---------- Похідні дані ----------

  const noteText = current && isNote(current) ? (index.get(current) ?? '') : ''
  const outline = useMemo(() => headings(noteText), [noteText])
  const outLinks = useMemo(() => outgoing(noteText), [noteText])
  const noteTags = useMemo(() => tags(noteText), [noteText])
  const wordCount = useMemo(() => words(noteText), [noteText])
  const backlinks = useMemo(() => (current ? [...index].filter(([p, t]) => p !== current && linksTo(t, stem(current))).map(([p]) => p) : []), [index, current])
  const allTags = useMemo(() => {
    const c = new Map<string, number>()
    for (const t of index.values()) for (const tag of tags(t)) c.set(tag, (c.get(tag) ?? 0) + 1)
    return [...c].sort((a, b) => b[1] - a[1])
  }, [index])
  const results = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return null
    if (q.startsWith('#')) return [...index].filter(([, t]) => tags(t).includes(q.slice(1))).map(([p]) => ({ path: p, text: '' }))
    return files
      .map((p) => ({ path: p, byName: stem(p).toLowerCase().includes(q), text: snippet(index.get(p) ?? '', q) }))
      .filter((r) => r.byName || r.text)
      .sort((a, b) => Number(b.byName) - Number(a.byName))
  }, [query, files, index])

  const jumpTo = (i: number) => document.querySelectorAll('.editor .ProseMirror :is(h1,h2,h3,h4,h5,h6)')[i]?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  const ThemeIcon = theme.pref === 'system' ? Monitor : theme.pref === 'light' ? Sun : Moon

  const commands: Command[] = [
    { id: 'new', label: 'Нова нотатка', icon: <FilePlus size={16} />, keys: 'Alt N', run: () => newNote() },
    { id: 'draw', label: 'Новий малюнок', icon: <PenTool size={16} />, run: createDrawing },
    { id: 'folder', label: 'Нова папка', icon: <FolderPlus size={16} />, run: createFolder },
    { id: 'home', label: 'Огляд сейфу', icon: <House size={16} />, run: goHome },
    { id: 'search', label: 'Пошук по тексту', icon: <Search size={16} />, keys: 'Ctrl Shift F', run: () => (setSideOpen(true), setTimeout(() => searchRef.current?.focus())) },
    { id: 'focus', label: focus ? 'Вийти з режиму фокусу' : 'Режим фокусу', icon: <Maximize2 size={16} />, keys: 'Ctrl .', run: toggleFocus },
    { id: 'side', label: sideOpen ? 'Сховати бічну панель' : 'Показати бічну панель', icon: <PanelLeft size={16} />, keys: 'Ctrl \\', run: () => setSideOpen((v) => !v) },
    { id: 'insp', label: inspOpen ? 'Сховати панель зв’язків' : 'Показати панель зв’язків', icon: <PanelRight size={16} />, keys: 'Ctrl Shift \\', run: () => setInspOpen((v) => !v) },
    ...(['system', 'light', 'dark'] as const).map((p) => ({ id: 'theme-' + p, label: `Тема: ${THEME_NAMES[p].toLowerCase()}`, icon: p === 'system' ? <Monitor size={16} /> : p === 'light' ? <Sun size={16} /> : <Moon size={16} />, run: () => theme.setPref(p) })),
    { id: 'sync', label: 'Синхронізація…', icon: <Cloud size={16} />, run: () => setDialog({ type: 'sync' }) },
    ...(syncState !== 'off' ? [{ id: 'sync-now', label: 'Синхронізувати зараз', icon: <RefreshCw size={16} />, run: () => void runSync.current() }] : []),
    { id: 'refresh', label: 'Оновити з диска', icon: <RefreshCw size={16} />, run: refresh },
    { id: 'close', label: 'Закрити сейф', icon: <LogOut size={16} />, run: closeVault },
  ]

  // ---------- Вхід ----------

  if (!vault)
    return (
      <div className="welcome" style={mineralStyle('ochre')}>
        <Strata seed="Бедрок" height={260} layers={9} className="welcome-strata" />
        <div className="welcome-card">
          <Logo size={64} />
          <h1>Бедрок</h1>
          <p className="lead">Тверда основа для ваших досліджень. Нотатки й малюнки — у звичайних файлах, які належать вам.</p>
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
          {canOpenFolders() ? (
            <button className={`btn big ${last?.kind === 'fs' ? '' : 'primary'}`} onClick={() => pickFolder().then(openVault).catch(() => {})}>
              <HardDrive size={18} /> Відкрити папку на диску
            </button>
          ) : (
            <p className="note">Цей браузер не відкриває папки на диску. Для роботи з файлами використовуйте Chrome або Edge.</p>
          )}
          <button className="btn ghost big" onClick={() => openVault(new IdbVault())}>
            Почати в браузері
          </button>
          <p className="faint small">Ту саму папку можна відкрити й в Obsidian — файли сумісні.</p>
        </div>
      </div>
    )

  const curMineral = current ? mineralOf(current) : 'ochre'
  const crumbs = current ? dirName(current).split('/').filter(Boolean) : []
  const showSide = sideOpen && !focus
  const showInsp = inspOpen && !focus && !!current && isNote(current)

  return (
    <div className={`app ${focus ? 'focus' : ''}`}>
      {!focus && (
        <nav className="rail">
          <button className="rail-logo" title="Огляд" onClick={goHome}>
            <Logo size={26} />
          </button>
          <RailBtn title="Огляд" on={!current} onClick={goHome}>
            <House size={19} />
          </RailBtn>
          <RailBtn title="Дерево нотаток (Ctrl \)" on={sideOpen} onClick={() => setSideOpen(!sideOpen)}>
            <PanelLeft size={19} />
          </RailBtn>
          <RailBtn title="Знайти або виконати (Ctrl K)" onClick={() => setDialog({ type: 'palette' })}>
            <CommandIcon size={19} />
          </RailBtn>
          <div className="rail-sep" />
          <RailBtn title="Нова нотатка (Alt N)" onClick={() => newNote()}>
            <FilePlus size={19} />
          </RailBtn>
          <RailBtn title="Новий малюнок" onClick={createDrawing}>
            <PenTool size={19} />
          </RailBtn>
          <div className="rail-fill" />
          <RailBtn title={STATUS_TEXT[syncState]} onClick={() => setDialog({ type: 'sync' })}>
            {syncState === 'off' ? <CloudOff size={19} /> : <Cloud size={19} />}
            <i className={`sync-dot ${syncState}`} />
          </RailBtn>
          <RailBtn title={`Тема: ${THEME_NAMES[theme.pref]} (натисніть, щоб змінити)`} onClick={theme.cycle}>
            <ThemeIcon size={19} />
          </RailBtn>
          <RailBtn title="Закрити сейф" onClick={closeVault}>
            <LogOut size={19} />
          </RailBtn>
        </nav>
      )}

      {showSide && (
        <aside className="sidebar slab">
          <div className="side-head">
            <div className="vault">
              <span className="vault-name">{vault.name}</span>
              <span className="vault-kind">{vault.kind === 'fs' ? 'папка на диску' : 'у браузері'}</span>
            </div>
            <button className="icon" title="Оновити з диска" onClick={refresh}>
              <RefreshCw size={15} />
            </button>
          </div>
          <div className="search">
            <Search size={15} />
            <input ref={searchRef} placeholder="Пошук або #тег" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setQuery('')} />
            {query && (
              <button className="icon tiny" onClick={() => setQuery('')}>
                <X size={13} />
              </button>
            )}
          </div>
          <div className="side-tools">
            <button className="chip" onClick={() => newNote()}>
              <FilePlus size={14} /> Нотатка
            </button>
            <button className="chip" onClick={createFolder}>
              <FolderPlus size={14} /> Папка
            </button>
            <button className="chip" onClick={createDrawing}>
              <PenTool size={14} /> Малюнок
            </button>
          </div>
          {selectedDir && (
            <div className="target" style={mineralStyle(mineralOf(selectedDir + '/'))}>
              Створюється в: <b>{selectedDir.split('/').join(' / ')}</b>
              <button onClick={() => setSelectedDir('')} title="Створювати в корені">
                <X size={12} />
              </button>
            </div>
          )}
          {results ? (
            <div className="results">
              <div className="side-label">Знайдено · {results.length}</div>
              {results.map((r) => (
                <button key={r.path} className={`result ${r.path === current ? 'active' : ''}`} style={mineralStyle(mineralOf(r.path))} onClick={() => openFile(r.path)}>
                  <b>{stem(r.path)}</b>
                  {dirName(r.path) && <span className="faint small">{dirName(r.path)}</span>}
                  {r.text && <span className="small muted">{r.text}</span>}
                </button>
              ))}
              {!results.length && <div className="tree-empty">Нічого не знайдено</div>}
            </div>
          ) : (
            <>
              <div className="side-label">Пласти</div>
              <FileTree
                tree={tree}
                current={current}
                selectedDir={selectedDir}
                onOpen={openFile}
                onSelectDir={setSelectedDir}
                onRename={rename}
                onDelete={remove}
                onMove={(from, dir) => move(from, join(dir, baseName(from)))}
                onRecolor={recolor}
              />
            </>
          )}
        </aside>
      )}

      <main className="main slab" style={mineralStyle(curMineral)}>
        {current && content !== null ? (
          <>
            <div className="topbar">
              <div className="crumbs">
                {crumbs.length ? (
                  <>
                    <span className="layer-chip">{crumbs[0]}</span>
                    {crumbs.slice(1).map((c, i) => (
                      <span key={i} className="crumb">
                        / {c}
                      </span>
                    ))}
                  </>
                ) : (
                  <span className="crumb">Корінь сейфу</span>
                )}
              </div>
              <span className={`status ${status}`} title={status === 'saved' ? 'Усе збережено у файл' : ''}>
                <i /> {status === 'saving' ? 'Зберігаю…' : status === 'error' ? 'Помилка збереження!' : 'Збережено'}
              </span>
              {isNote(current) && (
                <button className={`icon ${showInsp ? 'on' : ''}`} title="Панель зв’язків (Ctrl Shift \)" onClick={() => setInspOpen(!inspOpen)}>
                  <PanelRight size={16} />
                </button>
              )}
              <button className="icon" title={focus ? 'Вийти з фокусу (Esc)' : 'Режим фокусу (Ctrl .)'} onClick={toggleFocus}>
                {focus ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
              </button>
            </div>
            {isDrawing(current) ? (
              <Suspense fallback={<div className="empty-state">Завантажуємо полотно…</div>}>
                <DrawingView key={current + version} initial={content} dark={theme.dark} onChange={change} />
              </Suspense>
            ) : isNote(current) ? (
              <div className="doc">
                <div className="cover">
                  <Strata seed={current} height={110} />
                </div>
                <div className="doc-head">
                  <TitleInput key={current} value={stem(current)} onRename={(name) => move(current, join(dirName(current), name + NOTE_EXT))} />
                  <div className="doc-meta">
                    <span>{wordCount} слів</span>
                    {wordCount > 0 && <span>~{Math.max(1, Math.round(wordCount / 180))} хв читання</span>}
                    {backlinks.length > 0 && <span>{backlinks.length} посилань сюди</span>}
                    {noteTags.map((t) => (
                      <button key={t} className="tag" onClick={() => (setQuery('#' + t), setSideOpen(true), setFocus(false))}>
                        #{t}
                      </button>
                    ))}
                  </div>
                </div>
                <NoteEditor key={current + version} initial={content} onChange={change} onOpenLink={openLink} />
              </div>
            ) : (
              <div className="empty-state">Цей тип файлу Бедрок поки не відкриває.</div>
            )}
          </>
        ) : (
          <Home
            vaultName={vault.name}
            tree={tree}
            files={files}
            index={index}
            recent={recent}
            onOpen={openFile}
            onPalette={() => setDialog({ type: 'palette' })}
            onNewNote={(dir, t) => newNote(dir, t)}
            onStarter={createStarter}
            onSelectDir={(d) => (setSelectedDir(d), setSideOpen(true))}
          />
        )}
      </main>

      {showInsp && (
        <aside className="inspector slab" style={mineralStyle(curMineral)}>
          <Section icon={<ListTree size={14} />} title="Зміст">
            {outline.length ? (
              outline.map((h, i) => (
                <button key={i} className={`plink h${h.level}`} style={{ paddingLeft: 10 + (h.level - 1) * 12 }} onClick={() => jumpTo(i)}>
                  {h.text}
                </button>
              ))
            ) : (
              <p className="hint">Додайте заголовки — тут з’явиться зміст.</p>
            )}
          </Section>
          <Section icon={<Link2 size={14} />} title="Посилання сюди" count={backlinks.length}>
            {backlinks.length ? (
              backlinks.map((p) => (
                <button key={p} className="plink card" style={mineralStyle(mineralOf(p))} onClick={() => openFile(p)}>
                  <b>{stem(p)}</b>
                  <span>{snippet(index.get(p) ?? '', `[[${stem(current!)}`, 80)}</span>
                </button>
              ))
            ) : (
              <p className="hint">Ще ніхто не посилається на цю нотатку.</p>
            )}
          </Section>
          <Section icon={<Link2 size={14} />} title="Посилання звідси" count={outLinks.length}>
            {outLinks.length ? (
              outLinks.map((n) => {
                const f = resolve(n, files)
                return (
                  <button key={n} className={`plink ${f ? '' : 'missing'}`} style={f ? mineralStyle(mineralOf(f)) : undefined} onClick={() => openLink(n)} title={f ? '' : 'Ще не створено — клік створить нотатку'}>
                    <span className="dot" /> {n}
                  </button>
                )
              })
            ) : (
              <p className="hint">
                Напишіть <code>[[Назва]]</code>, щоб пов’язати нотатки.
              </p>
            )}
          </Section>
          <Section icon={<Hash size={14} />} title="Теги сейфу">
            <div className="tags">
              {allTags.length ? (
                allTags.map(([t, n]) => (
                  <button key={t} className={`tag ${noteTags.includes(t) ? 'on' : ''}`} onClick={() => (setQuery('#' + t), setSideOpen(true))}>
                    #{t} <span>{n}</span>
                  </button>
                ))
              ) : (
                <p className="hint">Теги пишуться як #пророцтво</p>
              )}
            </div>
          </Section>
        </aside>
      )}

      {dialog?.type === 'name' && <NameDialog {...dialog} onClose={() => setDialog(null)} />}
      {dialog?.type === 'note' && <NewNoteDialog dir={dialog.dir} template={dialog.template} onClose={() => setDialog(null)} onCreate={(name, t) => createNote(dialog.dir, name, t)} />}
      {dialog?.type === 'sync' && (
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
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.type === 'palette' && <Palette files={files} recent={recent} commands={commands} onOpen={openFile} onCreate={(name) => createNote(selectedDir, name, TEMPLATES[0])} onClose={() => setDialog(null)} />}
    </div>
  )
}

// ---------- Дрібні компоненти ----------

function RailBtn({ title, on, onClick, children }: { title: string; on?: boolean; onClick(): void; children: React.ReactNode }) {
  return (
    <button className={`rail-btn ${on ? 'on' : ''}`} title={title} aria-label={title} onClick={onClick}>
      {children}
    </button>
  )
}

function Section({ icon, title, count, children }: { icon: React.ReactNode; title: string; count?: number; children: React.ReactNode }) {
  return (
    <section className="isec">
      <h4>
        {icon} {title} {count !== undefined && <span className="count">{count}</span>}
      </h4>
      {children}
    </section>
  )
}

function TitleInput({ value, onRename }: { value: string; onRename(v: string): void }) {
  const [v, setV] = useState(value)
  const commit = () => {
    const name = v.trim()
    if (name === value) return
    if (badName(name)) return (alert('Назва не може бути порожньою чи містити \\ / : * ? " < > |'), setV(value))
    onRename(name)
  }
  return <input className="title" value={v} onChange={(e) => setV(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === 'Enter' && (e.currentTarget as HTMLInputElement).blur()} />
}
