// Web replica of Clipplic's floating HUD, kept in step with the macOS app
// (clipplic/FloatingHUDView.swift, v1.5): compact list by default, expandable
// side-by-side preview, icon filter chips, Pinned / Recent sections, ⌘1–9 hints.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  CircleX,
  Maximize2,
  Minimize2,
  Ellipsis,
  LayoutGrid,
  Image as ImageIcon,
  Folder,
  FileText,
  Link2,
  Code2,
  Type,
  Star,
  Pin,
  ClipboardPaste,
  Check,
  Clipboard
} from 'lucide-react';
import { AppIcon, type SourceApp } from './AppIcons';
import { GithubIcon } from './icons';

export type ItemContentType = 'text' | 'url' | 'code' | 'rtf' | 'image' | 'file';

interface HUDItem {
  id: string;
  type: ItemContentType;
  app: SourceApp;
  appName: string;
  /** minutes before "now" the clip was copied */
  ageMinutes: number;
  isPinned?: boolean;
  isSnippet?: boolean;
  text?: string;
  /** links: page title and favicon, as the app fetches them */
  linkTitle?: string;
  image?: { src: string; width: number; height: number; bytes: number };
  file?: { path: string; kind: 'pdf' | 'movie' };
}

const ACCENT = '#007AFF';

const HISTORY: HUDItem[] = [
  { id: 'color', type: 'text', app: 'figma', appName: 'Figma', ageMinutes: 60 * 26, isPinned: true, text: '#0071E3' },
  {
    id: 'swift',
    type: 'code',
    app: 'xcode',
    appName: 'Xcode',
    ageMinutes: 60 * 3 + 12,
    isPinned: true,
    text: `func restoreAndPaste(item: ClipboardItem, autoPaste: Bool = true) {
    NSPasteboard.general.clearContents()
    writeItemToPasteboard(item)
    if autoPaste { simulateCommandV() }
}`
  },
  {
    id: 'link',
    type: 'url',
    app: 'safari',
    appName: 'Safari',
    ageMinutes: 1,
    text: 'https://github.com/xzedm/clipplic',
    linkTitle: 'xzedm/clipplic: A calm, private clipboard history for macOS'
  },
  {
    id: 'shot',
    type: 'image',
    app: 'cleanshot',
    appName: 'CleanShot X',
    ageMinutes: 4,
    image: { src: '/bg-clipplic-poster.jpg', width: 1920, height: 1080, bytes: 2_480_120 }
  },
  { id: 'push', type: 'code', app: 'terminal', appName: 'Terminal', ageMinutes: 9, text: 'git push origin main' },
  { id: 'flight', type: 'text', app: 'safari', appName: 'Safari', ageMinutes: 38, text: 'Flight QR7 lands 18:25, gate B14' },
  {
    id: 'invoice',
    type: 'file',
    app: 'finder',
    appName: 'Finder',
    ageMinutes: 60 * 2,
    file: { path: '/Users/you/Documents/Invoice-0917.pdf', kind: 'pdf' }
  },
  {
    id: 'rtf',
    type: 'rtf',
    app: 'safari',
    appName: 'Safari',
    ageMinutes: 60 * 5,
    text: 'Keep your history on your Mac.\nClipplic never sends clips anywhere — no account, no cloud, no tracking.'
  },
  {
    id: 'movie',
    type: 'file',
    app: 'finder',
    appName: 'Finder',
    ageMinutes: 60 * 50,
    file: { path: '/Users/you/Movies/meadow-hero.mov', kind: 'movie' }
  },
  { id: 'todo', type: 'text', app: 'xcode', appName: 'Xcode', ageMinutes: 60 * 74, text: 'TODO: debounce search by 80 ms' }
];

const SNIPPETS: HUDItem[] = [
  { id: 's-sign', type: 'text', app: 'finder', appName: 'Snippet', ageMinutes: 0, isSnippet: true, text: 'Best,\nAlex — sent from my Mac' },
  { id: 's-addr', type: 'text', app: 'finder', appName: 'Snippet', ageMinutes: 0, isSnippet: true, text: '1 Infinite Loop, Cupertino, CA 95014' }
];

// ---------------------------------------------------------------------------
// Helpers mirroring ClipboardItem.swift / UIComponents.swift

const HEX = /^#?([0-9a-f]{6})$/i;
const parseColor = (text?: string) => {
  const m = text?.trim().match(HEX);
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return { hex: `#${m[1].toUpperCase()}`, rgb: `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})` };
};

const fileName = (path: string) => path.split('/').pop() ?? path;
const hostOf = (url?: string) => {
  try {
    return new URL(url ?? '').host.replace(/^www\./, '');
  } catch {
    return '';
  }
};

function previewTitle(item: HUDItem) {
  switch (item.type) {
    case 'image':
      return `Image (${item.image!.width} × ${item.image!.height})`;
    case 'file':
      return fileName(item.file!.path);
    case 'url': {
      if (item.linkTitle) return item.linkTitle;
      const u = new URL(item.text!);
      return u.host + u.pathname;
    }
    default:
      return (item.text ?? '').trim().split('\n')[0];
  }
}

/** Compact age for rows: "now", "5m", "3h", "Yesterday", "4d" (RelativeTimeLabel). */
function relativeAge(minutes: number) {
  if (minutes < 1) return 'now';
  if (minutes < 60) return `${minutes}m`;
  const now = new Date();
  const then = new Date(now.getTime() - minutes * 60_000);
  if (then.toDateString() === now.toDateString()) return `${Math.floor(minutes / 60)}h`;
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (then.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return `${Math.round(minutes / 1440)}d`;
}

const absoluteDate = (minutes: number) =>
  new Date(Date.now() - minutes * 60_000).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit'
  });

const formatBytes = (b: number) => `${(b / 1_000_000).toFixed(1)} MB`;

/** Search with the app's tokens: `app:Safari`, `date:today` / `date:yesterday`, plus free text. */
function matches(item: HUDItem, query: string) {
  const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const free: string[] = [];
  for (const w of words) {
    if (w.startsWith('app:')) {
      if (w.length > 4 && !item.appName.toLowerCase().startsWith(w.slice(4))) return false;
    } else if (w.startsWith('date:')) {
      const age = relativeAge(item.ageMinutes);
      const isToday = age === 'now' || /^\d+[mh]$/.test(age);
      if ('today'.startsWith(w.slice(5)) && w.length > 5 && !isToday) return false;
      if ('yesterday'.startsWith(w.slice(5)) && w.length > 6 && age !== 'Yesterday') return false;
    } else {
      free.push(w);
    }
  }
  if (free.length === 0) return true;
  const hay = [previewTitle(item), item.text, item.appName, item.file?.path, hostOf(item.text)].join(' ').toLowerCase();
  return hay.includes(free.join(' '));
}

// ---------------------------------------------------------------------------
// Small pieces

/** KeyHint: a quiet keycap for footer and row shortcut labels. */
export const KeyHint: React.FC<{ k: string; className?: string }> = ({ k, className = '' }) => (
  <span
    className={`inline-flex items-center justify-center min-w-[18px] h-4 px-1 rounded-[4px] text-[10px] font-medium leading-none text-slate-500 bg-slate-900/[0.07] ring-[0.5px] ring-inset ring-slate-900/10 ${className}`}
  >
    {k}
  </span>
);

const FILTERS: { label: string; type: ItemContentType | null; Icon: React.FC<{ className?: string }> }[] = [
  { label: 'All', type: null, Icon: LayoutGrid },
  { label: 'Images', type: 'image', Icon: ImageIcon },
  { label: 'Files', type: 'file', Icon: Folder },
  { label: 'Text', type: 'text', Icon: FileText },
  { label: 'Links', type: 'url', Icon: Link2 },
  { label: 'Code', type: 'code', Icon: Code2 },
  { label: 'Rich text', type: 'rtf', Icon: Type }
];

/** Filter chip: the selected one shows its name, the rest only an icon (name on hover). */
const Chip: React.FC<{
  label: string;
  Icon: React.FC<{ className?: string }>;
  selected: boolean;
  onClick: () => void;
}> = ({ label, Icon, selected, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    title={label}
    aria-label={label}
    aria-pressed={selected}
    className={`shrink-0 h-7 inline-flex items-center justify-center gap-1.5 rounded-[7px] text-[11.5px] font-medium border-[0.75px] transition-all duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[#007AFF] ${
      selected
        ? 'px-[9px] text-[#007AFF] bg-[#007AFF]/[0.14] border-[#007AFF]/30'
        : 'w-8 text-slate-900/80 bg-slate-900/[0.04] border-slate-900/[0.08] hover:bg-slate-900/[0.07]'
    }`}
  >
    <Icon className="w-3.5 h-3.5" />
    {selected && <span>{label}</span>}
  </button>
);

const FileIcon: React.FC<{ kind: 'pdf' | 'movie'; size: number }> = ({ kind, size }) => (
  <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden="true">
    <path d="M6 2.5h11l6 6v16a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 5 24.5v-21A1 1 0 0 1 6 2.5Z" fill="#fff" stroke="#CBD2DC" />
    <path d="M17 2.5v5a1 1 0 0 0 1 1h5" fill="#EEF1F5" stroke="#CBD2DC" />
    <rect x="7.5" y="15" width="13" height="6" rx="1.5" fill={kind === 'pdf' ? '#E5484D' : '#6E56CF'} />
    <text x="14" y="19.6" textAnchor="middle" fontSize="4.6" fontWeight="700" fill="#fff" fontFamily="-apple-system, sans-serif">
      {kind === 'pdf' ? 'PDF' : 'MOV'}
    </text>
  </svg>
);

const LeadingVisual: React.FC<{ item: HUDItem }> = ({ item }) => {
  const color = parseColor(item.text);
  if (item.isSnippet) return <Star className="w-[17px] h-[17px]" style={{ color: ACCENT }} />;
  if (color)
    return <span className="w-7 h-7 rounded-[7px] ring-1 ring-inset ring-black/10" style={{ background: color.hex }} />;
  if (item.type === 'url')
    return (
      <span className="w-[22px] h-[22px] rounded-[5px] bg-slate-950 text-white flex items-center justify-center">
        <GithubIcon className="w-3.5 h-3.5" />
      </span>
    );
  if (item.type === 'image')
    return (
      <img
        src={item.image!.src}
        alt=""
        className="w-9 h-9 rounded-md object-cover ring-[0.5px] ring-inset ring-slate-900/10"
      />
    );
  if (item.type === 'file') return <FileIcon kind={item.file!.kind} size={28} />;
  const Icon = item.type === 'code' ? Code2 : item.type === 'rtf' ? Type : FileText;
  return <Icon className="w-[17px] h-[17px] text-slate-500" />;
};

const Row: React.FC<{
  item: HUDItem;
  index: number;
  selected: boolean;
  onSelect: () => void;
  onPaste: () => void;
  onTogglePin: () => void;
}> = ({ item, index, selected, onSelect, onPaste, onTogglePin }) => {
  const host = item.type === 'url' && item.linkTitle ? hostOf(item.text) : null;
  return (
    <div
      role="option"
      aria-selected={selected}
      onClick={onSelect}
      onDoubleClick={onPaste}
      data-row={item.id}
      className={`group flex items-center gap-3 px-3 py-2.5 rounded-lg cursor-default transition-colors ${
        selected ? 'bg-[#007AFF]/[0.12]' : 'hover:bg-slate-900/[0.04]'
      }`}
    >
      <span className="w-9 h-9 shrink-0 flex items-center justify-center">
        <LeadingVisual item={item} />
      </span>

      <span className="flex-1 min-w-0">
        <span className="block text-[13px] font-medium text-slate-900 truncate">{previewTitle(item)}</span>
        <span className="mt-1 flex items-center gap-[5px] text-[11px] text-slate-500 min-w-0">
          {host && <span className="truncate shrink-0">{host} ·</span>}
          {!item.isSnippet && <AppIcon app={item.app} size={14} />}
          <span className="truncate">{item.isSnippet ? 'Snippet' : item.appName}</span>
          {!item.isSnippet && <span className="shrink-0">· {relativeAge(item.ageMinutes)}</span>}
        </span>
      </span>

      {!item.isSnippet && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onTogglePin();
          }}
          aria-label={item.isPinned ? 'Unpin' : 'Pin'}
          title={item.isPinned ? 'Unpin (⌘P)' : 'Pin to top (⌘P)'}
          className={`w-[26px] h-[26px] shrink-0 flex items-center justify-center rounded-md ${
            item.isPinned || selected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
          }`}
        >
          <Pin
            className={`w-[11px] h-[11px] transition-transform ${item.isPinned ? 'text-orange-500 fill-orange-500' : 'text-slate-400 rotate-45'}`}
          />
        </button>
      )}

      {index < 9 && (
        <KeyHint k={`⌘${index + 1}`} className={selected ? 'opacity-100' : 'opacity-60 group-hover:opacity-100'} />
      )}
    </div>
  );
};

const PreviewPane: React.FC<{ item: HUDItem }> = ({ item }) => {
  const color = parseColor(item.text);
  const mono = item.type === 'code';
  return (
    <div className="h-full flex flex-col gap-4 p-5 min-w-0">
      <div className="flex items-center gap-2.5">
        {item.isSnippet ? <Star className="w-5 h-5" style={{ color: ACCENT }} /> : <AppIcon app={item.app} size={20} />}
        <span className="text-[12px] font-medium text-slate-900">{item.isSnippet ? 'Snippet' : item.appName}</span>
        <span className="flex-1" />
        {!item.isSnippet && <span className="text-[11px] text-slate-500">{absoluteDate(item.ageMinutes)}</span>}
      </div>

      <div className="flex-1 min-h-0 overflow-auto">
        {item.type === 'image' ? (
          <div className="h-full flex flex-col gap-3">
            <img src={item.image!.src} alt="" className="flex-1 min-h-0 w-full object-contain rounded-md" />
            <div className="flex items-center gap-3 text-[11px] text-slate-500">
              <span>
                {item.image!.width} × {item.image!.height} px
              </span>
              <span>{formatBytes(item.image!.bytes)}</span>
              <span className="flex-1" />
              <span style={{ color: ACCENT }}>Open in Preview</span>
            </div>
          </div>
        ) : item.type === 'file' ? (
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-3">
              <FileIcon kind={item.file!.kind} size={28} />
              <div className="min-w-0">
                <p className="text-[13px] font-medium text-slate-900">{fileName(item.file!.path)}</p>
                <p className="text-[11px] text-slate-500 truncate">{item.file!.path}</p>
              </div>
            </div>
            <span className="text-[12px]" style={{ color: ACCENT }}>
              Reveal in Finder
            </span>
          </div>
        ) : color ? (
          <div className="flex flex-col gap-3.5">
            <span className="w-[120px] h-[120px] rounded-[14px] ring-1 ring-inset ring-black/10" style={{ background: color.hex }} />
            <div className="font-mono">
              <p className="text-[15px] font-semibold text-slate-900">{color.hex}</p>
              <p className="text-[12px] text-slate-500">{color.rgb}</p>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {item.type === 'url' && item.linkTitle && (
              <p className="text-[15px] font-semibold text-slate-900">{item.linkTitle}</p>
            )}
            <p
              className={`text-[14px] leading-[1.5] text-slate-800 whitespace-pre-wrap break-words select-text ${
                mono ? 'font-mono text-[13px]' : ''
              }`}
            >
              {item.text}
            </p>
          </div>
        )}
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------

export interface FloatingHUDViewProps {
  isEmbedded?: boolean;
  onClose?: () => void;
  className?: string;
  autoFocusSearch?: boolean;
  defaultExpanded?: boolean;
}

export const FloatingHUDView: React.FC<FloatingHUDViewProps> = ({
  isEmbedded = false,
  onClose,
  className = '',
  autoFocusSearch = false,
  defaultExpanded = false
}) => {
  const [history, setHistory] = useState<HUDItem[]>(HISTORY);
  const [showSnippets, setShowSnippets] = useState(false);
  const [filter, setFilter] = useState<ItemContentType | null>(null);
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [quickLook, setQuickLook] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const toastTimer = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (!autoFocusSearch) return;
    const t = setTimeout(() => searchRef.current?.focus(), 50);
    return () => clearTimeout(t);
  }, [autoFocusSearch]);

  // Pinned first, then recent — like the app's Pinned / Recent sections
  const items = useMemo(() => {
    const source = showSnippets
      ? SNIPPETS
      : [...history.filter((i) => i.isPinned), ...history.filter((i) => !i.isPinned)];
    return source.filter((i) => (showSnippets || filter === null || i.type === filter) && matches(i, query));
  }, [history, showSnippets, filter, query]);

  // Selection falls back to the first visible match, so Enter never pastes a hidden clip
  const selected = items.find((i) => i.id === selectedId) ?? items[0] ?? null;
  const hasPinned = !showSnippets && items[0]?.isPinned === true;

  useEffect(() => {
    if (!selected) return;
    listRef.current?.querySelector(`[data-row="${selected.id}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [selected]);

  const flash = useCallback((message: string) => {
    window.clearTimeout(toastTimer.current);
    setToast(message);
    toastTimer.current = window.setTimeout(() => setToast(null), 2200);
  }, []);
  useEffect(() => () => window.clearTimeout(toastTimer.current), []);

  const paste = useCallback(
    (item: HUDItem) => {
      const text = item.text ?? previewTitle(item);
      navigator.clipboard?.writeText(text).catch(() => {});
      setQuickLook(false);
      flash(`Pasted “${previewTitle(item).slice(0, 34)}”`);
    },
    [flash]
  );

  const togglePin = useCallback((item: HUDItem) => {
    if (item.isSnippet) return;
    setSelectedId(item.id);
    setHistory((prev) => prev.map((i) => (i.id === item.id ? { ...i, isPinned: !i.isPinned } : i)));
  }, []);

  const remove = useCallback(
    (item: HUDItem) => {
      if (item.isSnippet) return;
      const index = items.findIndex((i) => i.id === item.id);
      const next = items[index + 1] ?? items[index - 1];
      setHistory((prev) => prev.filter((i) => i.id !== item.id));
      setSelectedId(next?.id ?? null);
    },
    [items]
  );

  const move = useCallback(
    (delta: number) => {
      if (!items.length) return;
      const index = selected ? items.findIndex((i) => i.id === selected.id) : -1;
      const next = items[Math.min(Math.max(index + delta, 0), items.length - 1)];
      setSelectedId(next.id);
    },
    [items, selected]
  );

  // Keyboard map from the app's local key monitor
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const cmd = e.metaKey || e.ctrlKey;
      const typing = document.activeElement === searchRef.current;

      if (e.key === 'Escape') {
        if (menuOpen) setMenuOpen(false);
        else if (quickLook) setQuickLook(false);
        else if (onClose && !isEmbedded) onClose();
        else return;
        e.preventDefault();
        return;
      }
      if (e.key === ' ' && (quickLook || !typing || query === '') && selected) {
        e.preventDefault();
        setQuickLook((q) => !q);
        return;
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        searchRef.current?.blur();
        move(e.key === 'ArrowDown' ? 1 : -1);
        return;
      }
      if (e.key === 'Enter' && selected) {
        e.preventDefault();
        paste(selected);
        return;
      }
      if (cmd && /^[1-9]$/.test(e.key)) {
        const target = items[Number(e.key) - 1];
        if (target) {
          e.preventDefault();
          paste(target);
        }
        return;
      }
      if (cmd && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setQuickLook(false);
        searchRef.current?.focus();
        return;
      }
      if (cmd && e.key.toLowerCase() === 'p' && selected) {
        e.preventDefault();
        togglePin(selected);
        return;
      }
      if (cmd && e.key === 'Backspace' && selected && !typing) {
        e.preventDefault();
        remove(selected);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [items, selected, quickLook, query, menuOpen, onClose, isEmbedded, move, paste, togglePin, remove]);

  const resetSelection = () => {
    setSelectedId(null);
    setQuickLook(false);
  };

  const list = (
    <div ref={listRef} role="listbox" aria-label="Clipboard history" className="h-full overflow-y-auto p-2 flex flex-col gap-0.5">
      {items.map((item, index) => (
        <React.Fragment key={item.id}>
          {hasPinned && (index === 0 || items[index - 1].isPinned !== item.isPinned) && (
            <p className={`px-3 pb-0.5 text-[10px] font-semibold uppercase text-slate-500 ${index === 0 ? 'pt-0.5' : 'pt-2.5'}`}>
              {item.isPinned ? 'Pinned' : 'Recent'}
            </p>
          )}
          <Row
            item={item}
            index={index}
            selected={selected?.id === item.id}
            onSelect={() => setSelectedId(item.id)}
            onPaste={() => paste(item)}
            onTogglePin={() => togglePin(item)}
          />
        </React.Fragment>
      ))}
    </div>
  );

  const empty = (
    <div className="h-full flex flex-col items-center justify-center gap-2.5 text-center px-6">
      <Search className="w-7 h-7 text-slate-400" strokeWidth={1.25} />
      <p className="text-[14px] font-medium text-slate-900">{showSnippets ? 'No matching snippets' : 'No matching items'}</p>
      <p className="text-[12px] text-slate-500">Try another search or choose All.</p>
    </div>
  );

  return (
    <div
      className={`relative flex flex-col w-full h-[460px] max-h-[calc(100dvh-2rem)] rounded-2xl overflow-hidden select-none text-slate-900 bg-[#F6F7F9]/[0.86] backdrop-blur-2xl backdrop-saturate-150 ring-1 ring-slate-900/10 shadow-[0_24px_60px_-16px_rgba(15,30,60,0.35),0_2px_6px_rgba(15,30,60,0.06)] transition-[max-width] duration-300 ease-out ${className}`}
      style={{ maxWidth: expanded ? 860 : 560, fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", system-ui, sans-serif' }}
    >
      {toast && (
        <div className="absolute top-3 left-1/2 -translate-x-1/2 z-30 px-3.5 py-1.5 rounded-full bg-slate-950/90 text-white text-xs font-medium flex items-center gap-1.5 shadow-xl animate-fade-in whitespace-nowrap">
          <Check className="w-3.5 h-3.5 text-emerald-400" />
          <span>{toast}</span>
        </div>
      )}

      {/* Search header */}
      <div className="flex items-center gap-3 px-4 pt-3 pb-2">
        <Search className="w-4 h-4 text-slate-500 shrink-0" />
        <input
          ref={searchRef}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            resetSelection();
          }}
          placeholder={showSnippets ? 'Search snippets' : 'Search — try app:Safari or date:today'}
          aria-label="Search clipboard history"
          className="flex-1 min-w-0 bg-transparent text-[15px] text-slate-900 placeholder:text-slate-400 outline-hidden"
          spellCheck={false}
        />
        {query && (
          <button
            type="button"
            onClick={() => {
              setQuery('');
              resetSelection();
              searchRef.current?.focus();
            }}
            aria-label="Clear search"
            className="w-7 h-8 flex items-center justify-center text-slate-400 hover:text-slate-600"
          >
            <CircleX className="w-4 h-4 fill-slate-400 text-white" />
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            setQuickLook(false);
            setExpanded((x) => !x);
          }}
          aria-label={expanded ? 'Collapse HUD' : 'Expand HUD with preview'}
          title={expanded ? 'Switch to compact HUD' : 'Expand HUD with automatic preview'}
          className={`hidden sm:flex w-8 h-8 shrink-0 items-center justify-center rounded-[7px] transition-colors ${
            expanded ? 'text-[#007AFF] bg-slate-900/[0.08]' : 'text-slate-500 bg-slate-900/[0.04] hover:bg-slate-900/[0.07]'
          }`}
        >
          {expanded ? <Minimize2 className="w-[13px] h-[13px]" /> : <Maximize2 className="w-[13px] h-[13px]" />}
        </button>
        <div className="relative">
          <button
            type="button"
            onClick={() => setMenuOpen((m) => !m)}
            aria-label="More actions"
            aria-expanded={menuOpen}
            className="w-8 h-8 flex items-center justify-center text-slate-500 hover:text-slate-700"
          >
            <Ellipsis className="w-4 h-4" />
          </button>
          {menuOpen && (
            <div
              role="menu"
              className="absolute right-0 top-9 z-40 w-56 py-1 rounded-lg bg-white/95 backdrop-blur-xl ring-1 ring-slate-900/10 shadow-xl text-[13px] text-slate-800"
            >
              {[
                selected && { label: quickLook ? 'Close Preview (Space)' : 'Preview (Space)', run: () => setQuickLook((q) => !q) },
                selected && !selected.isSnippet && { label: selected.isPinned ? 'Unpin (⌘P)' : 'Pin (⌘P)', run: () => togglePin(selected) },
                selected && !selected.isSnippet && { label: 'Delete (⌘⌫)', run: () => remove(selected), danger: true },
                {
                  label: 'Clear Unpinned History…',
                  run: () => {
                    setHistory((h) => h.filter((i) => i.isPinned));
                    resetSelection();
                  },
                  danger: true
                },
                onClose && !isEmbedded && { label: 'Close (Esc)', run: onClose }
              ]
                .filter(Boolean)
                .map((entry) => {
                  const { label, run, danger } = entry as { label: string; run: () => void; danger?: boolean };
                  return (
                    <button
                      key={label}
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        run();
                      }}
                      className={`w-full text-left px-3 py-1 hover:bg-[#007AFF] hover:text-white ${danger ? 'text-red-600' : ''}`}
                    >
                      {label}
                    </button>
                  );
                })}
            </div>
          )}
        </div>
      </div>

      {/* Filter chips */}
      <div className="flex items-center gap-1.5 px-4 pb-3 overflow-x-auto [scrollbar-width:none]">
        {FILTERS.map((f) => (
          <Chip
            key={f.label}
            label={f.label}
            Icon={f.Icon}
            selected={!showSnippets && filter === f.type}
            onClick={() => {
              setShowSnippets(false);
              setFilter(f.type);
              resetSelection();
            }}
          />
        ))}
        <span className="flex-1" />
        <Chip
          label="Snippets"
          Icon={Star}
          selected={showSnippets}
          onClick={() => {
            setShowSnippets(true);
            setFilter(null);
            resetSelection();
          }}
        />
      </div>

      <div className="h-px bg-slate-900/[0.07]" />

      {/* Body: compact list, Quick Look, or expanded list + preview */}
      <div className="flex-1 min-h-0">
        {quickLook && selected ? (
          <PreviewPane item={selected} />
        ) : items.length === 0 ? (
          empty
        ) : expanded && selected ? (
          <div className="h-full flex">
            <div className="w-[360px] shrink-0 border-r border-slate-900/[0.07]">{list}</div>
            <div className="flex-1 min-w-0">
              <PreviewPane item={selected} />
            </div>
          </div>
        ) : (
          list
        )}
      </div>

      <div className="h-px bg-slate-900/[0.07]" />

      {/* Footer hints + Paste */}
      <div className="flex items-center gap-3.5 px-4 py-2.5 text-[11px] text-slate-500">
        {quickLook ? (
          <span className="flex items-center gap-[5px]">
            <KeyHint k="esc" /> Back
          </span>
        ) : (
          <>
            <span className="flex items-center gap-[5px]">
              <KeyHint k="↵" /> Paste
            </span>
            {selected?.type === 'rtf' && (
              <span className="hidden sm:flex items-center gap-[5px]">
                <KeyHint k="⇧↵" /> Plain text
              </span>
            )}
            <span className="flex items-center gap-[5px]">
              <KeyHint k="space" /> Preview
            </span>
            {!showSnippets && (
              <span className="hidden sm:flex items-center gap-[5px]">
                <KeyHint k="⌘P" /> {selected?.isPinned ? 'Unpin' : 'Pin'}
              </span>
            )}
            {!showSnippets && items.length > 1 && (
              <span className="hidden md:flex items-center gap-[5px]">
                <KeyHint k="⌘-click" /> Stack
              </span>
            )}
          </>
        )}
        <span className="flex-1" />
        <button
          type="button"
          disabled={!selected}
          onClick={() => selected && paste(selected)}
          title="Paste selected item (Return)"
          className="h-[26px] px-2.5 inline-flex items-center gap-1.5 rounded-md text-[12px] font-medium text-white bg-[#007AFF] shadow-[inset_0_0.5px_0_rgba(255,255,255,0.35),0_0.5px_1.5px_rgba(0,0,0,0.25)] hover:bg-[#0A6FE6] disabled:opacity-50 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[#007AFF]/40"
        >
          {selected?.isSnippet ? <Clipboard className="w-3.5 h-3.5" /> : <ClipboardPaste className="w-3.5 h-3.5" />}
          Paste
        </button>
      </div>
    </div>
  );
};

export default FloatingHUDView;
