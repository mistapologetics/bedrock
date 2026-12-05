// Завдання й нагадування в нотатках: рядок «- [ ] Подзвонити 📅 2026-12-06 14:00».
// Такий самий запис розуміє плагін Tasks в Obsidian.

export type Task = { path: string; line: number; text: string; done: boolean; date: string; time?: string; due: number }

const TASK = /^\s*[-*+]\s+\[( |x|X)\]\s+(.*)$/
const WHEN = /\s*📅\s*(\d{4}-\d{2}-\d{2})(?:\s+(\d{1,2}):(\d{2}))?/u

const pad = (n: number) => String(n).padStart(2, '0')
export const dayKey = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

export function findTasks(index: Map<string, string>): Task[] {
  const out: Task[] = []
  for (const [path, md] of index) {
    if (!md.includes('📅')) continue
    md.split('\n').forEach((raw, line) => {
      const t = TASK.exec(raw)
      const w = t && WHEN.exec(t[2])
      if (!t || !w) return
      const [y, m, d] = w[1].split('-').map(Number)
      const time = w[2] ? `${pad(Number(w[2]))}:${w[3]}` : undefined
      const due = new Date(y, m - 1, d, w[2] ? Number(w[2]) : 0, w[3] ? Number(w[3]) : 0).getTime()
      out.push({ path, line, text: t[2].replace(WHEN, '').replace(/\\/g, '').trim() || 'Без назви', done: t[1] !== ' ', date: w[1], time, due })
    })
  }
  return out.sort((a, b) => a.due - b.due)
}

/** Позначити завдання виконаним (або навпаки) прямо в тексті нотатки. */
export function toggleTask(md: string, line: number) {
  const lines = md.split('\n')
  lines[line] = lines[line]?.replace(/\[( |x|X)\]/, (_, c: string) => (c === ' ' ? '[x]' : '[ ]'))
  return lines.join('\n')
}

export const whenText = (t: Task) => {
  const today = dayKey()
  const tomorrow = dayKey(new Date(Date.now() + 86400_000))
  const day = t.date === today ? 'сьогодні' : t.date === tomorrow ? 'завтра' : new Date(t.due).toLocaleDateString('uk-UA', { day: 'numeric', month: 'short' })
  return t.time ? `${day}, ${t.time}` : day
}

export const reminderText = (date: string, time?: string) => ` 📅 ${date}${time ? ' ' + time : ''}`
