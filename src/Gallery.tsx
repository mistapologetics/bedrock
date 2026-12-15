// Перегляд зображень, як у Notion: усі картинки з однієї папки — наче в одному списку.
// Стрілки, клавіші ←/→ і колесо миші (на телефоні — свайп), стрічка мініатюр унизу, клік — збільшити.
// Три вигляди: по одному, «стрічка вниз» (усі підряд суцільною шкалою) та сітка.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, GalleryVertical, LayoutGrid, Square } from 'lucide-react'
import { fileUrl, isImage } from './attach'
import { baseName, dirName, type Vault } from './vault'

const collator = new Intl.Collator('uk', { numeric: true, sensitivity: 'base' })

// ---------- Мініатюри ----------
// Великі фото не показуємо в повному розмірі в стрічці: зменшуємо до ~240 px і пам'ятаємо. Не більше трьох одночасно.
const thumbs = new Map<string, Promise<string>>()
let busy = 0
const waiting: (() => void)[] = []

function slot<T>(job: () => Promise<T>): Promise<T> {
  return new Promise((ok, no) => {
    const run = () => {
      busy++
      job()
        .then(ok, no)
        .finally(() => {
          busy--
          waiting.shift()?.()
        })
    }
    if (busy < 3) run()
    else waiting.push(run)
  })
}

function thumbUrl(v: Vault, path: string): Promise<string> {
  const key = `${v.name}\u0000${path}`
  let p = thumbs.get(key)
  if (!p) {
    p = slot(async () => {
      try {
        const bmp = await createImageBitmap(await v.readBlob(path), { resizeWidth: 240, resizeQuality: 'medium' })
        const c = document.createElement('canvas')
        c.width = bmp.width
        c.height = bmp.height
        c.getContext('2d')!.drawImage(bmp, 0, 0)
        bmp.close()
        const out = await new Promise<Blob | null>((done) => c.toBlob(done, 'image/webp', 0.8))
        if (out) return URL.createObjectURL(out)
      } catch {
        /* не вдалося зменшити — покажемо оригінал */
      }
      return fileUrl(v, path)
    })
    thumbs.set(key, p)
  }
  return p
}

function Thumb({ vault, path, className }: { vault: Vault; path: string; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null)
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    let alive = true
    const io = new IntersectionObserver(
      (hits) => {
        if (!hits.some((h) => h.isIntersecting)) return
        io.disconnect()
        thumbUrl(vault, path)
          .then((u) => alive && setUrl(u))
          .catch(() => {})
      },
      { rootMargin: '200px' },
    )
    io.observe(el)
    return () => {
      alive = false
      io.disconnect()
    }
  }, [vault, path])
  return (
    <span ref={ref} className={`thumb ${className ?? ''}`}>
      {url && <img src={url} alt="" draggable={false} />}
    </span>
  )
}

// ---------- Стрічка вниз ----------

type Mode = 'one' | 'feed' | 'grid'
const MODE_KEY = 'bedrock.gallery'

function FeedItem({ vault, path, root, onSize, onOpenOne }: { vault: Vault; path: string; root: () => HTMLElement | null; onSize(el: HTMLElement, delta: number): void; onOpenOne(path: string): void }) {
  const ref = useRef<HTMLElement>(null)
  const [url, setUrl] = useState<string | null>(null)
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(false)
  const height = useRef(0)

  // Картинку вантажимо, коли до неї лишається ~ екран прокрутки
  useEffect(() => {
    const el = ref.current
    if (!el) return
    let alive = true
    const io = new IntersectionObserver(
      (hits) => {
        if (!hits.some((h) => h.isIntersecting)) return
        io.disconnect()
        fileUrl(vault, path)
          .then((u) => alive && setUrl(u))
          .catch(() => alive && setFailed(true))
      },
      { root: root(), rootMargin: '900px 0px' },
    )
    io.observe(el)
    return () => {
      alive = false
      io.disconnect()
    }
  }, [vault, path, root])

  // Коли картинка стала справжнього розміру, а вона вище за екран, — підсуваємо прокрутку, щоб те, що читаєш, не стрибнуло
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const now = el.offsetHeight
    if (height.current && now !== height.current) onSize(el, now - height.current)
    height.current = now
  }, [ready, failed, onSize])

  return (
    <figure ref={ref} className="feed-item" data-p={path}>
      {failed ? (
        <p className="faint feed-fail">Не вдалося відкрити «{baseName(path)}».</p>
      ) : (
        <img
          className={ready ? '' : 'wait'}
          src={url ?? undefined}
          alt={baseName(path)}
          draggable={false}
          onLoad={() => setReady(true)}
          onError={() => setFailed(true)}
          onClick={() => onOpenOne(path)}
          title="Відкрити по одному"
        />
      )}
      <figcaption className="faint small">{baseName(path)}</figcaption>
    </figure>
  )
}

function Feed({ vault, list, path, onScrolledTo, onOpenOne }: { vault: Vault; list: string[]; path: string; onScrolledTo(path: string): void; onOpenOne(path: string): void }) {
  const box = useRef<HTMLDivElement>(null)
  const seen = useRef('') // що ми самі показали лічильнику під час прокрутки
  const settle = useRef(0) // доки триває наше власне позиціювання, прокрутку не слухаємо
  const root = useCallback(() => box.current, [])

  const reveal = useCallback((p: string) => {
    const b = box.current
    const el = b && [...b.querySelectorAll<HTMLElement>('[data-p]')].find((x) => x.dataset.p === p)
    if (!b || !el) return
    settle.current = performance.now() + 500
    b.scrollTop = el.offsetTop - 4
  }, [])

  // Відкрили стрічку — стаємо на поточній картинці; змінили її ззовні — теж
  useLayoutEffect(() => {
    if (path === seen.current) return
    seen.current = path
    reveal(path)
  }, [path, reveal])

  const onSize = useCallback((el: HTMLElement, delta: number) => {
    const b = box.current
    if (!b) return
    if (el.offsetTop + (el.offsetHeight - delta) <= b.scrollTop + 1) {
      settle.current = performance.now() + 150
      b.scrollTop += delta
    }
  }, [])

  const raf = useRef(0)
  const onScroll = () => {
    if (performance.now() < settle.current) return
    cancelAnimationFrame(raf.current)
    raf.current = requestAnimationFrame(() => {
      const b = box.current
      if (!b) return
      // поточна — остання, що вже почалась вище за позначку на третині висоти
      const line = b.scrollTop + b.clientHeight * 0.3
      let hit: string | undefined
      for (const el of b.querySelectorAll<HTMLElement>('[data-p]')) {
        if (el.offsetTop <= line) hit = el.dataset.p
        else break
      }
      // докрутили до самого низу — це остання, навіть якщо вона коротка й не дотягнула до позначки
      const last = list[list.length - 1]
      if (b.scrollTop > 0 && b.scrollTop + b.clientHeight >= b.scrollHeight - 2) hit = last
      if (hit && hit !== seen.current) {
        seen.current = hit
        onScrolledTo(hit)
      }
    })
  }
  useEffect(() => () => cancelAnimationFrame(raf.current), [])

  return (
    <div className="gallery-feed" ref={box} onScroll={onScroll}>
      {list.map((p) => (
        <FeedItem key={p} vault={vault} path={p} root={root} onSize={onSize} onOpenOne={onOpenOne} />
      ))}
    </div>
  )
}

// ---------- Перегляд ----------

type Shown = { path: string; url: string | null; failed: boolean }

export function ImageGallery({ vault, files, current, onOpen }: { vault: Vault; files: string[]; current: string; onOpen(path: string): void }) {
  const [path, setPath] = useState(current)
  const [mode, setModeState] = useState<Mode>(() => (localStorage.getItem(MODE_KEY) === 'feed' ? 'feed' : 'one'))
  const back = useRef<Mode>(mode === 'grid' ? 'one' : mode) // з сітки повертаємось туди, звідки прийшли
  const setMode = (m: Mode) => {
    if (m !== 'grid') {
      back.current = m
      localStorage.setItem(MODE_KEY, m)
    }
    setModeState(m)
  }
  const [zoom, setZoom] = useState(false)
  const [shown, setShown] = useState<Shown>({ path: '', url: null, failed: false })
  const reported = useRef(current)
  const strip = useRef<HTMLDivElement>(null)
  const timer = useRef(0)

  // Хтось інший відкрив зображення (пошук, пласти, «Назад») — слідуємо за ним
  useEffect(() => {
    if (current === reported.current) return
    reported.current = current
    setPath(current)
    setZoom(false)
  }, [current])

  const dir = dirName(path)
  const list = useMemo(() => {
    const all = files.filter((f) => isImage(f) && dirName(f) === dir).sort((a, b) => collator.compare(baseName(a), baseName(b)))
    return all.includes(path) ? all : [path]
  }, [files, dir, path])
  const at = list.indexOf(path)

  // Завантажуємо картинку, лишаючи попередню на екрані, доки нова не готова — без блимання
  useEffect(() => {
    if (mode !== 'one') return
    let alive = true
    fileUrl(vault, path)
      .then(async (url) => {
        const probe = new Image()
        probe.src = url
        await probe.decode().catch(() => {})
        if (alive) setShown({ path, url, failed: false })
      })
      .catch(() => alive && setShown({ path, url: null, failed: true }))
    return () => {
      alive = false
    }
  }, [vault, path, mode])

  // Сусідні вже напоготові — гортається миттєво
  useEffect(() => {
    if (mode !== 'one') return
    for (const p of [list[at - 1], list[at + 1]]) if (p) void fileUrl(vault, p).catch(() => {})
  }, [vault, list, at, mode])

  const choose = useCallback(
    (next: string) => {
      setPath(next)
      setZoom(false)
      // у вкладки й історії потрапляє лише те, на чому зупинились, а не кожна проминута картинка
      clearTimeout(timer.current)
      timer.current = window.setTimeout(() => {
        reported.current = next
        onOpen(next)
      }, 250)
    },
    [onOpen],
  )
  useEffect(() => () => clearTimeout(timer.current), [])

  const go = useCallback(
    (d: number) => {
      const next = list[at + d]
      if (next) choose(next)
    },
    [list, at, choose],
  )

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return
      const t = e.target as HTMLElement | null
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return
      if (document.querySelector('.sheet, .scrim')) return
      if (mode !== 'one') return
      if (e.key === 'ArrowLeft') (e.preventDefault(), go(-1))
      else if (e.key === 'ArrowRight') (e.preventDefault(), go(1))
      else if (e.key === 'Home' && list.length) (e.preventDefault(), choose(list[0]))
      else if (e.key === 'End' && list.length) (e.preventDefault(), choose(list[list.length - 1]))
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [go, mode, list, choose])

  // Стрічка мініатюр сама підсувається до поточної (лише вона, без прокручування всієї сторінки)
  useEffect(() => {
    const box = strip.current
    const el = box?.querySelector<HTMLElement>('[aria-current="true"]')
    if (box && el) box.scrollTo({ left: el.offsetLeft - box.clientWidth / 2 + el.clientWidth / 2, behavior: 'smooth' })
  }, [at, mode, list.length])

  // Колесо миші гортає зображення. Одне обертання — одне зображення: інерцію трекпада не рахуємо
  const view = useRef<HTMLDivElement>(null)
  const zoomed = useRef(zoom)
  zoomed.current = zoom
  const goRef = useRef(go)
  goRef.current = go
  useEffect(() => {
    const el = view.current
    if (!el || mode !== 'one') return
    let acc = 0
    let lastEvent = 0
    let lastMag = 0
    let lastFlip = 0
    const wheel = (e: WheelEvent) => {
      if (e.ctrlKey || zoomed.current) return // щипок/збільшене зображення — пересувається звичайно
      e.preventDefault()
      const now = performance.now()
      const dy = e.deltaY * (e.deltaMode === 1 ? 16 : 1)
      const mag = Math.abs(dy)
      const fresh = now - lastEvent > 150 || mag > lastMag * 1.6
      if (now - lastEvent > 150) acc = 0
      lastEvent = now
      lastMag = mag
      if (!fresh && now - lastFlip < 700) return
      if (now - lastFlip < 180) return
      acc += dy
      if (Math.abs(acc) < 30) return
      goRef.current(acc > 0 ? 1 : -1)
      acc = 0
      lastFlip = now
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [mode])
  // Над стрічкою мініатюр колесо гортає її вбік
  useEffect(() => {
    const box = strip.current
    if (!box || mode !== 'one') return
    const wheel = (e: WheelEvent) => {
      if (e.ctrlKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return
      e.preventDefault()
      box.scrollLeft += e.deltaY
    }
    box.addEventListener('wheel', wheel, { passive: false })
    return () => box.removeEventListener('wheel', wheel)
  }, [mode, list.length])

  // Свайп пальцем
  const touch = useRef<{ x: number; y: number } | null>(null)
  const moved = useRef(false)
  const onDown = (e: React.PointerEvent) => {
    moved.current = false
    touch.current = e.pointerType === 'mouse' || zoom ? null : { x: e.clientX, y: e.clientY }
  }
  const onUp = (e: React.PointerEvent) => {
    const s = touch.current
    touch.current = null
    if (!s) return
    const dx = e.clientX - s.x
    const dy = e.clientY - s.y
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      moved.current = true
      go(dx < 0 ? 1 : -1)
    }
  }

  const many = list.length > 1
  const current_ = shown.url && shown.path ? shown : null
  const modes: [Mode, string, JSX.Element][] = [
    ['one', 'По одному', <Square size={16} key="o" />],
    ['feed', 'Стрічка вниз', <GalleryVertical size={16} key="f" />],
    ['grid', 'Усі зображення сіткою', <LayoutGrid size={16} key="g" />],
  ]

  return (
    <div className="gallery">
      <div className="gallery-bar">
        <b className="gallery-name" title={path}>
          {baseName(path)}
        </b>
        {many && (
          <span className="faint small gallery-count">
            {at + 1} з {list.length}
          </span>
        )}
        <span className="grow" />
        {many && (
          <span className="gallery-modes" role="group" aria-label="Вигляд">
            {modes.map(([m, label, icon]) => (
              <button key={m} className={mode === m ? 'on' : ''} title={label} aria-label={label} aria-pressed={mode === m} onClick={() => setMode(mode === m && m === 'grid' ? back.current : m)}>
                {icon}
              </button>
            ))}
          </span>
        )}
      </div>

      {mode === 'feed' ? (
        <Feed
          vault={vault}
          list={list}
          path={path}
          onScrolledTo={(p) => {
            // лічильник і вкладка слідують за прокруткою; у «по одному» повернемось на цю картинку
            setPath(p)
            clearTimeout(timer.current)
            timer.current = window.setTimeout(() => {
              reported.current = p
              onOpen(p)
            }, 250)
          }}
          onOpenOne={(p) => {
            choose(p)
            setMode('one')
          }}
        />
      ) : mode === 'grid' ? (
        <div className="gallery-grid">
          {list.map((p) => (
            <button
              key={p}
              className={`gallery-tile ${p === path ? 'on' : ''}`}
              title={baseName(p)}
              onClick={() => {
                choose(p)
                setModeState(back.current)
              }}
            >
              <Thumb vault={vault} path={p} />
              <span className="gallery-cap">{baseName(p)}</span>
            </button>
          ))}
        </div>
      ) : (
        <>
          <div className="gallery-view" ref={view}>
            <div className={`gallery-stage ${zoom ? 'zoom' : ''}`} onPointerDown={onDown} onPointerUp={onUp}>
              {shown.failed && shown.path === path ? (
                <p className="faint">Не вдалося відкрити «{baseName(path)}». Можливо, файл лишився на іншому пристрої.</p>
              ) : current_ ? (
                <img
                  src={current_.url!}
                  alt={baseName(current_.path)}
                  draggable={false}
                  onClick={() => (moved.current ? (moved.current = false) : setZoom((z) => !z))}
                  title={zoom ? 'Зменшити' : 'Збільшити'}
                />
              ) : (
                <div className="editor-wait" aria-label="Завантажую зображення" />
              )}
            </div>
            {many && at > 0 && (
              <button className="gallery-nav prev" aria-label="Попереднє зображення" title="Попереднє (←)" onClick={() => go(-1)}>
                <ChevronLeft size={24} />
              </button>
            )}
            {many && at < list.length - 1 && (
              <button className="gallery-nav next" aria-label="Наступне зображення" title="Наступне (→)" onClick={() => go(1)}>
                <ChevronRight size={24} />
              </button>
            )}
          </div>
          {many && (
            <div className="gallery-strip" ref={strip}>
              {list.map((p) => (
                <button key={p} className={`gallery-thumb ${p === path ? 'on' : ''}`} aria-current={p === path} aria-label={baseName(p)} title={baseName(p)} onClick={() => choose(p)}>
                  <Thumb vault={vault} path={p} />
                </button>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  )
}
