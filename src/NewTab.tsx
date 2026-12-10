// Порожня вкладка після «+»: створити нове, знайти чи відкрити недавнє. Те, що відкриєте далі, стане цією вкладкою.
import { FilePlus, FileText, FolderPlus, LayoutDashboard, ListTree, PenTool, Search } from 'lucide-react'
import type { Kind } from './Create'
import { dirName } from './vault'
import { isCanvas, isDrawing, stem } from './md'
import { mineralOf, mineralStyle } from './strata'
import { Logo } from './ui'

type Props = { recent: string[]; onOpen(path: string): void; onSearch(): void; onNav(): void; onCreate(kind: Kind): void }

export function NewTab({ recent, onOpen, onSearch, onNav, onCreate }: Props) {
  return (
    <div className="newtab">
      <Logo size={44} />
      <h2>Нова вкладка</h2>
      <p className="faint">Створіть щось нове або виберіть нотатку — вона відкриється тут. Можна й просто натиснути на файл у панелі збоку.</p>
      <div className="newtab-acts">
        <button className="btn primary" onClick={() => onCreate('note')}>
          <FilePlus size={17} /> Нова нотатка
        </button>
        <button className="btn" onClick={onSearch}>
          <Search size={17} /> Знайти й відкрити
        </button>
        <button className="btn" onClick={onNav}>
          <ListTree size={17} /> Пласти й папки
        </button>
        <button className="btn" onClick={() => onCreate('drawing')}>
          <PenTool size={17} /> Малюнок
        </button>
        <button className="btn" onClick={() => onCreate('canvas')}>
          <LayoutDashboard size={17} /> Дошка
        </button>
        <button className="btn" onClick={() => onCreate('folder')}>
          <FolderPlus size={17} /> Папка
        </button>
      </div>
      {recent.length > 0 && (
        <div className="newtab-recent">
          <div className="create-label">Недавні</div>
          {recent.map((p) => (
            <button key={p} className="list-row" data-open={p} style={mineralStyle(mineralOf(p))} onClick={() => onOpen(p)}>
              {isDrawing(p) ? <PenTool size={16} /> : isCanvas(p) ? <LayoutDashboard size={16} /> : <FileText size={16} />}
              <span className="list-name">{stem(p)}</span>
              <span className="list-hint">{dirName(p)}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
