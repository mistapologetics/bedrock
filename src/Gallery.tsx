// Перегляд зображень, як у Notion: усі картинки з однієї папки — наче в одному списку.
// Стрілки й клавіші ←/→ (на телефоні — свайп), стрічка мініатюр унизу, ще «Усі зображення» сіткою, клік — збільшити.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, LayoutGrid, Rows3 } from 'lucide-react'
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

// ---------- Перегляд ----------

type Shown = { path: string; url: string | null; failed: boolean }

export function ImageGallery({ vault, files, current, onOpen }: { vault: Vault; files: string[]; current: string; onOpen(path: string): void }) {
  const [path, setPath] = useState(current)
  const [grid, setGrid] = useState(false)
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
  }, [vault, path])

  // Сусідні вже напоготові — гортається миттєво
  useEffect(() => {
    for (const p of [list[at - 1], list[at + 1]]) if (p) void fileUrl(vault, p).catch(() => {})
  }, [vault, list, at])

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
      if (grid) return
      if (e.key === 'ArrowLeft') (e.preventDefault(), go(-1))
      else if (e.key === 'ArrowRight') (e.preventDefault(), go(1))
      else if (e.key === 'Home' && list.length) (e.preventDefault(), choose(list[0]))
      else if (e.key === 'End' && list.length) (e.preventDefault(), choose(list[list.length - 1]))
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [go, grid, list, choose])

  // Стрічка мініатюр сама підсувається до поточної (лише вона, без прокручування всієї сторінки)
  useEffect(() => {
    const box = strip.current
    const el = box?.querySelector<HTMLElement>('[aria-current="true"]')
    if (box && el) box.scrollTo({ left: el.offsetLeft - box.clientWidth / 2 + el.clientWidth / 2, behavior: 'smooth' })
  }, [at, grid, list.length])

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
  const view = shown.url && shown.path ? shown : null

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
          <button className="icon" title={grid ? 'Показати по одному' : 'Усі зображення сіткою'} aria-label={grid ? 'Показати по одному' : 'Усі зображення сіткою'} onClick={() => setGrid((g) => !g)}>
            {grid ? <Rows3 size={18} /> : <LayoutGrid size={18} />}
          </button>
        )}
      </div>

      {grid ? (
        <div className="gallery-grid">
          {list.map((p) => (
            <button
              key={p}
              className={`gallery-tile ${p === path ? 'on' : ''}`}
              title={baseName(p)}
              onClick={() => {
                choose(p)
                setGrid(false)
              }}
            >
              <Thumb vault={vault} path={p} />
              <span className="gallery-cap">{baseName(p)}</span>
            </button>
          ))}
        </div>
      ) : (
        <>
          <div className="gallery-view">
            <div className={`gallery-stage ${zoom ? 'zoom' : ''}`} onPointerDown={onDown} onPointerUp={onUp}>
              {shown.failed && shown.path === path ? (
                <p className="faint">Не вдалося відкрити «{baseName(path)}». Можливо, файл лишився на іншому пристрої.</p>
              ) : view ? (
                <img
                  src={view.url!}
                  alt={baseName(view.path)}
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
