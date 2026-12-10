// Модулі Бедрока: що є, як групуються в «Модулях» і чим відкриваються.
// Модуль вмикається в налаштуваннях сейфу — вимкнений не з'являється ніде.
import { lazy, type ComponentType, type ReactNode } from 'react'
import { BookA, BookMarked, BookOpenCheck, BookOpenText, CalendarDays, CalendarRange, Columns3, FileText, Highlighter, Languages, Layers, Palette, Volume2, Timer, DatabaseBackup, ImageIcon, Link2, Table2, FolderSearch, BarChart3, Inbox as InboxIcon, ScanText, ListChecks, Mic, MonitorPlay, Network, NotebookPen, Printer, Quote, Repeat, Sun, GraduationCap, Library } from 'lucide-react'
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
  group: 'daily' | 'study' | 'notes' | 'bible' | 'speak' | 'look'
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
  { id: 'look', name: 'Вигляд', icon: <Palette size={18} /> },
]

const icon = (C: typeof Layers) => <C size={18} />

export const TOOLS: ToolDef[] = [
  { id: 'themes', group: 'look', name: 'Теми', short: 'Кольорові оформлення', about: 'Крім світлої й темної — папірус, океан, ліс, лаванда, графіт і висококонтрастна. Кожна має світлий і темний варіант.', icon: icon(Palette), view: lazy(() => import('./Themes')) },
  { id: 'cards', group: 'study', name: 'Картки', short: 'Повторення з інтервалами', about: 'Рядки «Питання :: Відповідь» у будь-якій нотатці стають картками для повторення — з інтервалами, як в Anki.', icon: icon(Layers), view: lazy(() => import('./Flashcards')) },
  { id: 'timeline', group: 'notes', name: 'Хронологія', short: 'Події на шкалі часу', about: 'Нотатки з властивістю «дата» або «період» вишиковуються на шкалі часу. Підходить для історії, біографій, подій.', icon: icon(CalendarRange), view: lazy(() => import('./Timeline')) },
  { id: 'dict', group: 'study', name: 'Словник', short: 'Українська, англійська, Стронг', about: 'Справжні словникові статті: українські (наголос, значення, синоніми, відмінювання, етимологія), англійські з перекладом, грецькі й гебрейські — лексикон Стронга на пристрої, Тайєр і BDB.', icon: icon(Languages), view: lazy(() => import('./Dictionary')) },
  { id: 'quotes', group: 'notes', name: 'Цитатник', short: 'Усі цитати в одному місці', about: 'Усі цитати з усіх нотаток (абзаци з «>») в одному місці: пошук, автори, теги, випадкова цитата, вставка в нотатку.', icon: icon(Quote), view: lazy(() => import('./Quotes')) },
  { id: 'mindmap', group: 'notes', name: 'Мапа думок', short: 'Нотатка деревом гілок', about: 'Заголовки й списки нотатки — гілками дерева. Гілки згортаються, мапу можна вставити в нотатку картинкою.', icon: icon(Network), view: lazy(() => import('./MindMap')) },
  { id: 'glossary', group: 'study', name: 'Глосарій', short: 'Пояснення термінів у тексті', about: 'Терміни з поясненнями в нотатці «Глосарій». У всіх нотатках вони підсвічуються, а наведення показує пояснення.', icon: icon(BookA), view: lazy(() => import('./Glossary')) },
  { id: 'booklet', group: 'notes', name: 'Збірка в PDF', short: 'Папка одним документом', about: 'Папка чи тег — одним документом: титульна сторінка, зміст, кожна нотатка з нової сторінки. Друк або «Зберегти як PDF».', icon: icon(Printer), view: lazy(() => import('./Booklet')) },
  { id: 'pdf', group: 'study', name: 'PDF з цитатами', short: 'Читалка PDF з виписками', about: 'PDF у сейфі відкривається у читалці: виділіть текст — і він ляже цитатою в нотатку з номером сторінки.', icon: icon(FileText) },
  { id: 'bibleside', group: 'bible', name: 'Біблія поруч', short: 'Два тексти й слова оригіналу', about: 'Розділ українською поруч із KJV, грецьким чи гебрейським текстом. Натисніть англійське слово — побачите слово оригіналу (Стронг) і його значення.', icon: icon(BookOpenText), view: lazy(() => import('./BibleSide')) },
  { id: 'parallels', group: 'bible', name: 'Паралелі в колонках', short: 'Кілька уривків поруч', about: 'Кілька уривків поруч («Мт 5:3-12; Лк 6:20-23») або один уривок у різних перекладах — і вставити в нотатку.', icon: icon(Columns3), view: lazy(() => import('./Parallels')) },
  { id: 'plan', group: 'bible', name: 'План читання', short: 'Біблія за рік чи Новий Заповіт', about: 'Уся Біблія за рік або Новий Завіт за 90 днів: читання на сьогодні, позначки й серія днів. План — звичайна нотатка зі списком.', icon: icon(BookOpenCheck), view: lazy(() => import('./ReadingPlan')) },
  { id: 'journal', group: 'daily', name: 'Щоденник', short: 'Календар записів дня', about: 'Календар записів дня («Щоденник/РРРР-ММ-ДД»), серія днів поспіль і що ви писали цього дня раніше.', icon: icon(CalendarDays), view: lazy(() => import('./Journal')) },
  { id: 'tasks', group: 'daily', name: 'Завдання', short: 'Усі справи з нотаток', about: 'Усі «- [ ] …» з усіх нотаток в одному списку: з датою чи без, прострочені, виконані. Позначка тут — позначка в нотатці.', icon: icon(ListChecks), view: lazy(() => import('./Tasks')) },
  { id: 'habits', group: 'daily', name: 'Звички', short: 'Щоденні позначки й серії', about: 'Щоденні звички з позначками, серіями й картою за 12 тижнів. Усе зберігається в нотатці «Звички».', icon: icon(Repeat), view: lazy(() => import('./Habits')) },
  { id: 'voice', group: 'speak', name: 'Голосові нотатки', short: 'Запис голосу в нотатку', about: 'Запис голосу у вкладення нотатки. У Chrome, Edge й на Android мовлення ще й одразу стає текстом.', icon: icon(Mic), view: lazy(() => import('./Voice')) },
  { id: 'sermon', group: 'speak', name: 'Конспект проповіді', short: 'Пункти з текстами', about: 'Тема, основний текст, головна думка, пункти з біблійними текстами, ілюстрації, заклик — і готова нотатка з підставленими текстами й часом виступу.', icon: icon(NotebookPen), view: lazy(() => import('./Sermon')) },
  { id: 'prompter', group: 'speak', name: 'Суфлер', short: 'Великий текст із прокруткою', about: 'Нотатка на весь екран великим шрифтом із плавною прокруткою й таймером — для проповіді, виступу чи читання вголос.', icon: icon(MonitorPlay), view: lazy(() => import('./Prompter')) },
  { id: 'readaloud', group: 'speak', name: 'Читання вголос', short: 'Нотатка озвучується', about: 'Бедрок читає відкриту нотатку вголос голосом вашого пристрою — абзац за абзацом, з паузою, швидкістю й вибором голосу. Без інтернету.', icon: icon(Volume2), view: lazy(() => import('./ReadAloud')) },
  { id: 'focus', group: 'daily', name: 'Таймер фокусу', short: 'Робота й перерви', about: 'Помодоро: 25 хвилин роботи й 5 перерви (можна змінити). Рахує слова, написані за сесію, і підсумок дня.', icon: icon(Timer), view: lazy(() => import('./Focus')) },
  { id: 'inbox', group: 'daily', name: 'Вхідні', short: 'Швидкі записи на розбір', about: 'Сюди потрапляє все, чим ви «Поділилися» з телефону чи надіслали з розширення браузера, і те, що записали швидко. Кожен запис — у нотатку, завдання або геть.', icon: icon(InboxIcon), view: lazy(() => import('./Inbox')) },
  { id: 'calendar', group: 'daily', name: 'Календар', short: 'Нотатки й завдання за датами', about: 'Місяць із нотатками, що мають дату (в назві чи властивості «дата»), і завданнями з 📅. Дотик до дня — що в ньому є; можна створити нотатку дня.', icon: icon(CalendarDays), view: lazy(() => import('./Calendar')) },
  { id: 'stats', group: 'daily', name: 'Статистика письма', short: 'Слова, серії, дні', about: 'Скільки слів ви дописали сьогодні, за тиждень і місяць, серія днів поспіль і графік за 30 днів. Рахується на пристрої з історії змін.', icon: icon(BarChart3), view: lazy(() => import('./Stats')) },
  { id: 'backlinks', group: 'notes', name: 'Зворотні посилання', short: 'Хто посилається на нотатку', about: 'Для відкритої нотатки — хто на неї посилається й де її назву згадано без посилання; плюс нотатки-«сироти», які ні з чим не з’єднані.', icon: icon(Link2), view: lazy(() => import('./Backlinks')) },
  { id: 'bases', group: 'notes', name: 'Таблиці', short: 'Властивості нотаток таблицею', about: 'Нотатки з папки чи тегу — рядками таблиці, а їхні властивості (автор, рік, статус…) — стовпцями. Фільтр, сортування й правка клітинок прямо в таблиці.', icon: icon(Table2), view: lazy(() => import('./Bases')) },
  { id: 'collections', group: 'notes', name: 'Колекції', short: 'Збережені пошуки', about: 'Збережіть пошук («#молитва -архів», «папка:Конспекти автор:Франко») під назвою — і він завжди показує свіжий список. Лежать у звичайній нотатці «Колекції».', icon: icon(FolderSearch), view: lazy(() => import('./Collections')) },
  { id: 'backup', group: 'notes', name: 'Резервні копії', short: 'Увесь сейф одним .zip', about: 'Зберігає все (або лише нотатки) одним файлом .zip і нагадує робити це раз на тиждень. Великі сейфи пишуться потоком — гігабайти не лягають у пам’ять.', icon: icon(DatabaseBackup), view: lazy(() => import('./Backup')) },
  { id: 'versecard', group: 'bible', name: 'Картки з текстом', short: 'Картинка з біблійним текстом', about: 'Введіть «Ів 3:16» — вийде гарна картка з цим текстом і посиланням: поділитися, зберегти чи вставити в нотатку. П’ять стилів, квадрат або історія.', icon: icon(ImageIcon), view: lazy(() => import('./VerseCard')) },
  { id: 'ocr', group: 'notes', name: 'Текст на фото й у PDF', short: 'Пошук за словами з картинок', about: 'Бедрок читає текст на фото, скріншотах і в PDF (навіть сканах) і шукає за ним у загальному пошуку. Розпізнавання відбувається на пристрої.', icon: icon(ScanText), view: lazy(() => import('./Ocr')) },
]

export const BIBLE_MODULE = { id: 'bible', icon: <BookMarked size={18} /> }
export const toolById = (id: string) => TOOLS.find((t) => t.id === id)
