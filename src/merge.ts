// Тристороннє злиття тексту за рядками: спільний предок (base) + дві зміни (ours, theirs).
// Якщо правили різні місця нотатки — повертаємо злитий текст. Якщо той самий рядок по-різному — null
// (тоді синхронізація збереже обидві версії, як і раніше).

type Hunk = { start: number; end: number; lines: string[] } // замінити base[start..end) на lines

function hunks(base: string[], other: string[]): Hunk[] | null {
  const n = base.length
  const m = other.length
  // спільні початок і кінець відкидаємо — зазвичай змінено небагато
  let pre = 0
  while (pre < n && pre < m && base[pre] === other[pre]) pre++
  let suf = 0
  while (suf < n - pre && suf < m - pre && base[n - 1 - suf] === other[m - 1 - suf]) suf++
  const a = base.slice(pre, n - suf)
  const b = other.slice(pre, m - suf)
  if (!a.length && !b.length) return []
  if ((a.length + 1) * (b.length + 1) > 6_000_000) return null // завелике — не ризикуємо
  // найдовша спільна підпослідовність (таблиця з кінця)
  const W = b.length + 1
  const L = new Uint32Array((a.length + 1) * W)
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--) L[i * W + j] = a[i] === b[j] ? L[(i + 1) * W + j + 1] + 1 : Math.max(L[(i + 1) * W + j], L[i * W + j + 1])
  const out: Hunk[] = []
  let i = 0
  let j = 0
  let cur: Hunk | null = null
  const flush = () => cur && (out.push(cur), (cur = null))
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      flush()
      i++
      j++
    } else if (j < b.length && (i === a.length || L[i * W + j + 1] >= L[(i + 1) * W + j])) {
      cur ??= { start: pre + i, end: pre + i, lines: [] }
      cur.lines.push(b[j++])
    } else {
      cur ??= { start: pre + i, end: pre + i, lines: [] }
      i++
      cur.end = pre + i
    }
  }
  flush()
  return out
}

const same = (x: Hunk, y: Hunk) => x.start === y.start && x.end === y.end && x.lines.join('\n') === y.lines.join('\n')

export function merge3(base: string, ours: string, theirs: string): string | null {
  if (ours === theirs) return ours
  if (base === ours) return theirs
  if (base === theirs) return ours
  const B = base.split('\n')
  const ha = hunks(B, ours.split('\n'))
  const hb = hunks(B, theirs.split('\n'))
  if (!ha || !hb) return null
  const all: Hunk[] = []
  let x = 0
  let y = 0
  const ins = (h: Hunk) => h.start === h.end
  const before = (p: Hunk, q: Hunk) => p.end <= q.start && !(ins(p) && ins(q) && p.start === q.start)
  while (x < ha.length || y < hb.length) {
    const a = ha[x]
    const b = hb[y]
    if (!b || (a && before(a, b))) {
      all.push(a)
      x++
    } else if (!a || before(b, a)) {
      all.push(b)
      y++
    } else if (same(a, b)) {
      all.push(a)
      x++
      y++
    } else if (ins(a) && ins(b) && a.start === b.start) {
      // обидва дописали в одне місце (часто — в кінець нотатки): лишаємо обидва дописи
      all.push({ start: a.start, end: a.end, lines: [...a.lines, ...b.lines] })
      x++
      y++
    } else return null // той самий фрагмент змінено по-різному
  }
  if (x < ha.length || y < hb.length) return null
  let res: string[] = []
  let pos = 0
  for (const h of all) {
    res = res.concat(B.slice(pos, h.start), h.lines)
    pos = h.end
  }
  res = res.concat(B.slice(pos))
  return res.join('\n')
}
