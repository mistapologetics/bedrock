// Плагін Vite для роботи без інтернету:
// 1) шрифти Excalidraw віддаються з нашого сервера (/fonts/…), а не з CDN;
// 2) під час збірки створюється sw.js, який кешує весь застосунок.
import { createReadStream, existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join, relative, sep } from 'node:path'
import type { Plugin } from 'vite'

const FONTS = join(process.cwd(), 'node_modules/@excalidraw/excalidraw/dist/prod/fonts')
// Xiaolai — китайський рукописний шрифт на 13 МБ; потрібен лише для ієрогліфів, тож не кешуємо наперед.
const SKIP = new Set(['Xiaolai'])

// Що кешувати наперед. Решта (мови інтерфейсу малювання, запасні формати шрифтів) докешується при першому використанні.
const precache = (f: string) => {
  const name = f.split('/').pop()!
  if (/^[a-z]{2,3}-[A-Z]{2,4}-[A-Z0-9]{8}-/.test(name) && !name.startsWith('uk-UA-')) return false // мови Excalidraw, крім української
  if (/^KaTeX_.*\.(woff|ttf)$/.test(name)) return false // формули: достатньо woff2
  if (/-(greek|greek-ext|vietnamese)-wght/.test(name)) return false // непотрібні алфавіти шрифтів
  if (/^(inter|pt-sans)-/.test(name)) return false // додаткові шрифти нотаток: кешуються, коли людина їх вибере
  if (f.startsWith('dict/')) return false // лексикон Стронга (2 МБ) — лише тим, хто відкрив словник; далі він живе в IndexedDB
  return true
}

const walk =(dir: string): string[] => readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? walk(join(dir, n)) : [join(dir, n)]))
const rel = (base: string, file: string) => relative(base, file).split(sep).join('/')

export function offline(): Plugin {
  return {
    name: 'bedrock-offline',

    configureServer(server) {
      server.middlewares.use('/fonts', (req, res, next) => {
        const file = join(FONTS, decodeURIComponent((req.url ?? '').split('?')[0]))
        if (!file.startsWith(FONTS) || !existsSync(file)) return next()
        res.setHeader('Content-Type', 'font/woff2')
        createReadStream(file).pipe(res)
      })
    },

    generateBundle(_, bundle) {
      const fonts: string[] = []
      for (const file of walk(FONTS)) {
        const path = rel(FONTS, file)
        if (SKIP.has(path.split('/')[0])) continue
        fonts.push(`fonts/${path}`)
        this.emitFile({ type: 'asset', fileName: `fonts/${path}`, source: readFileSync(file) })
      }
      const pub = join(process.cwd(), 'public')
      const files = [...Object.keys(bundle), ...fonts, ...(existsSync(pub) ? walk(pub).map((f) => rel(pub, f)) : [])]
        .filter((f) => f !== 'sw.js' && !f.endsWith('.map') && precache(f))
        .map((f) => '/' + f)
      files.push('/index.html')
      const version = createHash('sha256').update(files.sort().join('\n')).digest('hex').slice(0, 12)
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: SW.replace('__VERSION__', version).replace('__FILES__', JSON.stringify(files)) })
    },
  }
}

const SW = `// Згенеровано під час збірки (offline.ts). Кешує весь Бедрок для роботи без інтернету.
const CACHE = 'bedrock-__VERSION__'
const FILES = __FILES__

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)))
})

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      // попередню версію лишаємо: відкрита зараз сторінка ще бере з неї свої файли
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('bedrock-') && k !== CACHE).slice(0, -1).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('message', (e) => {
  if (e.data === 'update') self.skipWaiting()
})

// Нагадування з сервера (push) — приходять, навіть коли Бедрок закрито
self.addEventListener('push', (e) => {
  let m = {}
  try {
    m = e.data ? e.data.json() : {}
  } catch (_) {}
  const hit = /#open=(.+)$/.exec(m.url || '')
  const path = hit ? decodeURIComponent(hit[1]) : ''
  e.waitUntil(self.registration.showNotification(m.title || 'Бедрок', { body: m.body || '', tag: m.tag, data: { path }, icon: '/icon-192.png' }))
})

// Нагадування: натиснули на сповіщення — відкриваємо (або показуємо) Бедрок на потрібній нотатці
self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  const path = e.notification.data && e.notification.data.path
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      const c = list[0]
      if (c) return c.focus().then(() => path && c.postMessage({ open: path }))
      return self.clients.openWindow('/' + (path ? '#open=' + encodeURIComponent(path) : ''))
    }),
  )
})

const timeout = (ms) => new Promise((_, no) => setTimeout(() => no(new Error('timeout')), ms))

// «Поділитися» з телефону: Бедрок у списку програм. Дані (текст, посилання, файли) кладемо в кеш і відкриваємо застосунок —
// він сам перенесе їх у «Вхідні».
self.addEventListener('fetch', (e) => {
  const req = e.request
  if (req.method === 'POST' && new URL(req.url).pathname === '/share-target') {
    e.respondWith(
      (async () => {
        try {
          const fd = await req.formData()
          const cache = await caches.open('share-inbox')
          for (const k of await cache.keys()) await cache.delete(k)
          const files = fd.getAll('files').filter((f) => f && f.name)
          const meta = { title: String(fd.get('title') || ''), text: String(fd.get('text') || ''), url: String(fd.get('url') || ''), n: files.length }
          await cache.put('/share-meta', new Response(JSON.stringify(meta)))
          for (let i = 0; i < files.length; i++) {
            await cache.put('/share-file/' + i, new Response(files[i], { headers: { 'content-type': files[i].type || 'application/octet-stream', 'x-name': encodeURIComponent(files[i].name) } }))
          }
        } catch (_) {}
        return Response.redirect('/?share=1', 303)
      })(),
    )
    return
  }
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== location.origin) return

  // Сторінка: спершу мережа (щоб бачити оновлення), без мережі — з кешу.
  if (req.mode === 'navigate') {
    e.respondWith(Promise.race([fetch(req), timeout(4000)]).catch(() => caches.open(CACHE).then((c) => c.match('/index.html'))))
    return
  }

  // Файли застосунку: з кешу, інакше з мережі (і покласти в кеш).
  e.respondWith(
    caches.match(req).then(
      (hit) =>
        hit ||
        fetch(req).then((res) => {
          if (res.ok) {
            const copy = res.clone()
            caches.open(CACHE).then((c) => c.put(req, copy))
          }
          return res
        }),
    ),
  )
})
`
