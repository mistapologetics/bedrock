// Модулі Бедрока: що є, як групуються в «Модулях» і чим відкриваються.
// Модуль вмикається в налаштуваннях сейфу — вимкнений не з'являється ніде.
import { lazy, type ComponentType, type ReactNode } from 'react'
import { BookA, BookMarked, BookOpenCheck, BookOpenText, CalendarDays, CalendarRange, Columns3, FileText, Highlighter, Languages, Layers, ListChecks, Mic, MonitorPlay, Network, NotebookPen, Printer, Quote, Repeat, Sun, GraduationCap, Library } from 'lucide-react'
import type { TranslationId } from '../bible'
import type { Vault } from '../vault'

/** Що Бедрок дає модулю. */
export type ToolCtx = {
  vault: Vault
  index: Map<string, string>
  files: string[]
  /** нотатка, яку людина зараз читає або читала останньою */
  note: string | null
  open(path: string): void
  read(path: string): Promise<string>
  /** записати текст (створить папки; оновить відкриту нотатку й синхронізацію) */
  write(path: string, text: string): Promise<void>
  /** дописати в кінець нотатки (створить її, якщо нема) */
  append(path: string, md: string): Promise<void>
  /** зберегти файл у «Вкладення» — повертає шлях */
  /** compress: true — стиснути без запитання (для створених модулем картинок) */
  attach(file: File, opts?: { compress?: boolean }): Promise<string>
  say(text: string, open?: string): void
  bibleTr: TranslationId
  close(): void
  /** з чим відкрито модуль (напр., слово для словника, розділ для «Біблії поруч») */
  arg?: string
  /** відкрити інший модуль */
  openTool(id: string, arg?: string): void
  /** чи увімкнено модуль */
  hasTool(id: string): boolean
}

export type ToolDef = {
  id: string
  group: 'daily' | 'study' | 'notes' | 'bible' | 'speak'
  name: string
  /** кілька слів для плитки */
  short: string
  about: string
  icon: ReactNode
  /** відкривається з меню «Ще» й команд; без нього — модуль працює всередині Бедрока сам (напр., PDF) */
  view?: ComponentType<ToolCtx>
  /** потрібен модуль «Біблійні посилання» для текстів */
  note?: string
}

export const GROUPS: { id: ToolDef['group']; name: string; icon: ReactNode }[] = [
  { id: 'daily', name: 'Щодня', icon: <Sun size={18} /> },
  { id: 'study', name: 'Навчання', icon: <GraduationCap size={18} /> },
  { id: 'notes', name: 'Огляд нотаток', icon: <Library size={18} /> },
  { id: 'bible', name: 'Біблія', icon: <BookOpenText size={18} /> },
  { id: 'speak', name: 'Виступи й записи', icon: <Mic size={18} /> },
]

const icon = (C: typeof Layers) => <C size={18} />

export const TOOLS: ToolDef[] = [
  { id: 'cards', group: 'study', name: 'Картки', short: 'Повторення з інтервалами', about: 'Рядки «Питання :: Відповідь» у будь-якій нотатці стають картками для повторення — з інтервалами, як в Anki.', icon: icon(Layers), view: lazy(() => import('./Flashcards')) },
  { id: 'timeline', group: 'notes', name: 'Хронологія', short: 'Події на шкалі часу', about: 'Нотатки з властивістю «дата» або «період» вишиковуються на шкалі часу. Підходить для історії, біографій, подій.', icon: icon(CalendarRange), view: lazy(() => import('./Timeline')) },
  { id: 'dict', group: 'study', name: 'Словник', short: 'Українська, англійська, Стронг', about: 'Справжні словникові статті: українські (наголос, значення, синоніми, відмінювання, етимологія), англійські з перекладом, грецькі й гебрейські — лексикон Стронга на пристрої, Тайєр і BDB.', icon: icon(Languages), view: lazy(() => import('./Dictionary')) },
  { id: 'quotes', group: 'notes', name: 'Цитатник', short: 'Усі цитати в одному місці', about: 'Усі цитати з усіх нотаток (абзаци з «>») в одному місці: пошук, автори, теги, випадкова цитата, вставка в нотатку.', icon: icon(Quote), view: lazy(() => import('./Quotes')) },
  { id: 'mindmap', group: 'notes', name: 'Мапа думок', short: 'Нотатка деревом гілок', about: 'Заголовки й списки нотатки — гілками дерева. Гілки згортаються, мапу можна вставити в нотатку картинкою.', icon: icon(Network), view: lazy(() => import('./MindMap')) },
  { id: 'glossary', group: 'study', name: 'Глосарій', short: 'Пояснення термінів у тексті', about: 'Терміни з поясненнями в нотатці «Глосарій». У всіх нотатках вони підсвічуються, а наведення показує пояснення.', icon: icon(BookA), view: lazy(() => import('./Glossary')) },
  { id: 'booklet', group: 'notes', name: 'Збірка в PDF', short: 'Папка одним документом', about: 'Папка чи тег — одним документом: титульна сторінка, зміст, кожна нотатка з нової сторінки. Друк або «Зберегти як PDF».', icon: icon(Printer), view: lazy(() => import('./Booklet')) },
  { id: 'pdf', group: 'study', name: 'PDF з цитатами', short: 'Читалка PDF з виписками', about: 'PDF у сейфі відкривається у читалці: виділіть текст — і він ляже цитатою в нотатку з номером сторінки.', icon: icon(FileText) },
  { id: 'highlight', group: 'notes', name: 'Виділення кольором', short: 'Кольорові маркери в тексті', about: 'Виділіть текст у нотатці — біля нього з’явиться палітра з шести кольорів. У файлі це <mark>…</mark>, тож в Obsidian колір теж видно.', icon: icon(Highlighter) },
  { id: 'bibleside', group: 'bible', name: 'Біблія поруч', short: 'Два тексти й слова оригіналу', about: 'Розділ українською поруч із KJV, грецьким чи гебрейським текстом. Натисніть англійське слово — побачите слово оригіналу (Стронг) і його значення.', icon: icon(BookOpenText), view: lazy(() => import('./BibleSide')) },
  { id: 'parallels', group: 'bible', name: 'Паралелі в колонках', short: 'Кілька уривків поруч', about: 'Кілька уривків поруч («Мт 5:3-12; Лк 6:20-23») або один уривок у різних перекладах — і вставити в нотатку.', icon: icon(Columns3), view: lazy(() => import('./Parallels')) },
  { id: 'plan', group: 'bible', name: 'План читання', short: 'Біблія за рік чи Новий Заповіт', about: 'Уся Біблія за рік або Новий Завіт за 90 днів: читання на сьогодні, позначки й серія днів. План — звичайна нотатка зі списком.', icon: icon(BookOpenCheck), view: lazy(() => import('./ReadingPlan')) },
  { id: 'journal', group: 'daily', name: 'Щоденник', short: 'Календар записів дня', about: 'Календар записів дня («Щоденник/РРРР-ММ-ДД»), серія днів поспіль і що ви писали цього дня раніше.', icon: icon(CalendarDays), view: lazy(() => import('./Journal')) },
  { id: 'tasks', group: 'daily', name: 'Завдання', short: 'Усі справи з нотаток', about: 'Усі «- [ ] …» з усіх нотаток в одному списку: з датою чи без, прострочені, виконані. Позначка тут — позначка в нотатці.', icon: icon(ListChecks), view: lazy(() => import('./Tasks')) },
  { id: 'habits', group: 'daily', name: 'Звички', short: 'Щоденні позначки й серії', about: 'Щоденні звички з позначками, серіями й картою за 12 тижнів. Усе зберігається в нотатці «Звички».', icon: icon(Repeat), view: lazy(() => import('./Habits')) },
  { id: 'voice', group: 'speak', name: 'Голосові нотатки', short: 'Запис голосу в нотатку', about: 'Запис голосу у вкладення нотатки. У Chrome, Edge й на Android мовлення ще й одразу стає текстом.', icon: icon(Mic), view: lazy(() => import('./Voice')) },
  { id: 'sermon', group: 'speak', name: 'Конспект проповіді', short: 'Пункти з віршами', about: 'Тема, основний текст, головна думка, пункти з віршами, ілюстрації, заклик — і готова нотатка з підставленими віршами й часом виступу.', icon: icon(NotebookPen), view: lazy(() => import('./Sermon')) },
  { id: 'prompter', group: 'speak', name: 'Суфлер', short: 'Великий текст із прокруткою', about: 'Нотатка на весь екран великим шрифтом із плавною прокруткою й таймером — для проповіді, виступу чи читання вголос.', icon: icon(MonitorPlay), view: lazy(() => import('./Prompter')) },
]

export const BIBLE_MODULE = { id: 'bible', icon: <BookMarked size={18} /> }
export const toolById = (id: string) => TOOLS.find((t) => t.id === id)
