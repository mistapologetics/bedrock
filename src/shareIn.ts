// «Поділитися» → Бедрок: дані приходять або з адреси (?share=1&title=…&text=…&url=…, розширення браузера),
// або з кешу, куди їх поклав service worker (текст і файли з меню «Поділитися» на телефоні).
export type Shared = { title: string; text: string; url: string; files: File[] }

/** Забрати те, чим поділилися (і прибрати з адреси та з кешу). null — нічого не було. */
export async function takeShare(): Promise<Shared | null> {
  const q = new URLSearchParams(location.search)
  if (!q.has('share')) return null
  const out: Shared = { title: q.get('title') ?? '', text: q.get('text') ?? '', url: q.get('url') ?? '', files: [] }
  history.replaceState(null, '', location.pathname + location.hash)
  try {
    const cache = await caches.open('share-inbox')
    const meta = await cache.match('/share-meta')
    if (meta) {
      const m = (await meta.json()) as { title: string; text: string; url: string; n: number }
      out.title ||= m.title
      out.text ||= m.text
      out.url ||= m.url
      for (let i = 0; i < m.n; i++) {
        const r = await cache.match('/share-file/' + i)
        if (!r) continue
        const name = decodeURIComponent(r.headers.get('x-name') ?? 'файл')
        out.files.push(new File([await r.blob()], name, { type: r.headers.get('content-type') ?? '' }))
      }
      for (const k of await cache.keys()) await cache.delete(k)
    }
  } catch {
    /* кешу немає — лишається те, що в адресі */
  }
  return out.title || out.text || out.url || out.files.length ? out : null
}
