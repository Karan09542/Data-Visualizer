import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Search, Sparkles, X } from 'lucide-react';
import type { CandidatePath } from '../utils/curlParser';
import { useModalBackHandler } from '../utils/modalBackHandler';

interface ExtractPathVirtualListProps {
  extractPath: string;
  onSelect: (path: string) => void;
  candidates: CandidatePath[];
  maxHeight?: number;
  autoFocusFilter?: boolean;
  borderless?: boolean;
}

const ROW_HEIGHT = 34;
const OVERSCAN = 5;

const TYPE_BADGE_MAP: Record<CandidatePath['valueType'], { label: string; cls: string }> = {
  string: { label: 'str', cls: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400' },
  number: { label: 'num', cls: 'bg-amber-500/10 text-amber-600 dark:text-amber-400' },
  boolean: { label: 'bool', cls: 'bg-purple-500/10 text-purple-600 dark:text-purple-400' },
  array: { label: 'arr', cls: 'bg-blue-500/10 text-blue-600 dark:text-blue-400' },
  object: { label: 'obj', cls: 'bg-slate-500/10 text-slate-600 dark:text-slate-400' },
  null: { label: 'null', cls: 'bg-rose-500/10 text-rose-500' },
};

/**
 * Shared windowed-virtualized list of JSON paths with inline search filter.
 */
export const ExtractPathVirtualList: React.FC<ExtractPathVirtualListProps> = ({
  extractPath,
  onSelect,
  candidates,
  maxHeight = 220,
  autoFocusFilter = false,
  borderless = false,
}) => {
  const [pathFilter, setPathFilter] = useState('');
  const [scrollTop, setScrollTop] = useState(0);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  const filteredCandidates = useMemo(() => {
    const q = pathFilter.trim().toLowerCase();
    if (!q) return candidates;
    return candidates.filter(
      (c) =>
        c.path.toLowerCase().includes(q) ||
        c.preview.toLowerCase().includes(q) ||
        c.label.toLowerCase().includes(q)
    );
  }, [candidates, pathFilter]);

  const totalHeight = filteredCandidates.length * ROW_HEIGHT;
  const containerHeight = Math.min(maxHeight, Math.max(ROW_HEIGHT, totalHeight));
  const startIndex = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN);
  const endIndex = Math.min(
    filteredCandidates.length,
    Math.ceil((scrollTop + containerHeight) / ROW_HEIGHT) + OVERSCAN
  );
  const visibleSlice = filteredCandidates.slice(startIndex, endIndex);

  return (
    <div
      className={`flex flex-col overflow-hidden bg-white dark:bg-[#0b1120] ${
        borderless ? '' : 'rounded-lg border border-slate-200 dark:border-slate-800'
      }`}
    >
      <div className="flex items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/50 px-2.5 py-1.5">
        <div className="relative flex-1 min-w-0">
          <Search size={11} className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
          <input
            type="text"
            autoFocus={autoFocusFilter}
            value={pathFilter}
            onChange={(e) => {
              setPathFilter(e.target.value);
              setScrollTop(0);
              if (scrollContainerRef.current) {
                scrollContainerRef.current.scrollTop = 0;
              }
            }}
            placeholder="Filter available paths or values..."
            className="h-6 w-full rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 pl-6 pr-6 text-[11px] text-slate-800 dark:text-slate-200 placeholder:text-slate-400 outline-none focus:border-blue-500"
          />
          {pathFilter && (
            <button
              type="button"
              onClick={() => setPathFilter('')}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
            >
              <X size={11} />
            </button>
          )}
        </div>
        <span className="shrink-0 text-[10px] font-mono text-slate-400">
          {filteredCandidates.length}/{candidates.length}
        </span>
      </div>

      {filteredCandidates.length === 0 ? (
        <div className="py-5 text-center text-[11px] text-slate-400">
          No paths match &quot;{pathFilter}&quot;
        </div>
      ) : (
        <div
          ref={scrollContainerRef}
          onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
          style={{ height: containerHeight }}
          className="relative overflow-y-auto custom-scrollbar"
        >
          <div style={{ height: totalHeight, position: 'relative' }}>
            <div
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                right: 0,
                transform: `translateY(${startIndex * ROW_HEIGHT}px)`,
              }}
            >
              {visibleSlice.map((cand) => {
                const isSelected = extractPath === cand.path;
                const typeMeta = TYPE_BADGE_MAP[cand.valueType] || TYPE_BADGE_MAP.string;
                return (
                  <button
                    key={cand.path}
                    type="button"
                    onClick={() => onSelect(cand.path)}
                    style={{ height: ROW_HEIGHT }}
                    className={`flex w-full items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800/60 px-2.5 text-left transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-indigo-500/10 text-indigo-600 dark:text-indigo-300'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-900/60 text-slate-700 dark:text-slate-200'
                    }`}
                    title={`${cand.path} = ${cand.preview}`}
                  >
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <span
                        className={`w-8 shrink-0 rounded px-1 py-px text-center font-mono text-[9px] font-bold uppercase ${typeMeta.cls}`}
                      >
                        {typeMeta.label}
                      </span>
                      <span className="font-mono text-[11px] font-semibold truncate">
                        {cand.path}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0 max-w-[42%]">
                      <span className="truncate font-mono text-[10px] text-slate-400 dark:text-slate-500">
                        {cand.preview}
                      </span>
                      {isSelected && <Check size={12} className="shrink-0 text-indigo-500" />}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

interface ExtractPathPickerProps {
  extractPath: string;
  onChange: (path: string) => void;
  candidates: CandidatePath[];
  liveExtractedValue?: any;
  hasResponseData?: boolean;
}

/**
 * Virtualized JSONPath / key selector for extracting response values cleanly at scale.
 */
export const ExtractPathPicker: React.FC<ExtractPathPickerProps> = ({
  extractPath,
  onChange,
  candidates,
  liveExtractedValue,
  hasResponseData,
}) => {
  return (
    <div className="flex flex-col gap-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/30 p-3.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <label className="text-xs font-semibold text-slate-700 dark:text-slate-200">
            Extract JSONPath / Key
          </label>
          {candidates.length > 0 && (
            <span className="rounded-md bg-slate-200/70 dark:bg-slate-800 px-1.5 py-0.5 text-[10px] font-mono font-semibold text-slate-500 dark:text-slate-400">
              {candidates.length} paths
            </span>
          )}
        </div>
        {extractPath && (
          <button
            type="button"
            onClick={() => onChange('')}
            className="text-[11px] font-medium text-rose-500 hover:underline cursor-pointer"
          >
            Clear
          </button>
        )}
      </div>

      {/* Main path input */}
      <div className="relative">
        <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
        <input
          type="text"
          value={extractPath}
          onChange={(e) => onChange(e.target.value)}
          placeholder="e.g. message.content or choices[0].message.content or data.items"
          className="h-9 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 pl-8 pr-8 font-mono text-xs text-slate-900 dark:text-slate-100 outline-none focus:border-blue-500"
        />
        {extractPath && (
          <button
            type="button"
            onClick={() => onChange('')}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
            title="Clear path"
          >
            <X size={13} />
          </button>
        )}
      </div>

      {candidates.length > 0 && (
        <ExtractPathVirtualList
          extractPath={extractPath}
          onSelect={onChange}
          candidates={candidates}
        />
      )}

      {/* Live Preview */}
      {hasResponseData && extractPath.trim() && (
        <div className="rounded-lg border border-slate-200 bg-white p-2.5 font-mono text-[11px] dark:border-slate-800 dark:bg-slate-950">
          <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">
            Live Preview for &quot;{extractPath.trim()}&quot;
          </div>
          {liveExtractedValue !== undefined ? (
            <div className="custom-scrollbar max-h-24 overflow-y-auto whitespace-pre-wrap break-all text-slate-800 dark:text-slate-200">
              {typeof liveExtractedValue === 'string'
                ? liveExtractedValue
                : JSON.stringify(liveExtractedValue, null, 2)}
            </div>
          ) : (
            <span className="text-amber-500 italic">Key not found in current response.</span>
          )}
        </div>
      )}
    </div>
  );
};

interface ExtractPathPopoverProps {
  isOpen: boolean;
  anchorRect: DOMRect | null;
  extractPath: string;
  candidates: CandidatePath[];
  onSelect: (path: string) => void;
  onClear?: () => void;
  onClose: () => void;
}

/**
 * Compact floating portal popover for picking any response body path directly from an API node card.
 */
export const ExtractPathPopover: React.FC<ExtractPathPopoverProps> = ({
  isOpen,
  anchorRect,
  extractPath,
  candidates,
  onSelect,
  onClear,
  onClose,
}) => {
  const popoverRef = useRef<HTMLDivElement>(null);

  useModalBackHandler(isOpen, onClose, 'api-node-extract-picker');

  useEffect(() => {
    if (!isOpen) return;
    const handlePointerDown = (e: Event) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('pointerdown', handlePointerDown, true);
    window.addEventListener('mousedown', handlePointerDown, true);
    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown, true);
      window.removeEventListener('mousedown', handlePointerDown, true);
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [isOpen, onClose]);

  if (!isOpen || !anchorRect || typeof document === 'undefined') return null;

  const width = Math.min(340, window.innerWidth - 16);
  const estimatedHeight = 290;
  const openAbove =
    anchorRect.bottom + estimatedHeight > window.innerHeight - 12 &&
    anchorRect.top > estimatedHeight;
  const left = Math.max(8, Math.min(anchorRect.left, window.innerWidth - width - 8));
  const top = openAbove ? Math.max(8, anchorRect.top - estimatedHeight - 6) : anchorRect.bottom + 6;

  return createPortal(
    <div
      ref={popoverRef}
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      style={{ position: 'fixed', top, left, width, zIndex: 10020 }}
      className="flex flex-col overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0f172a] shadow-2xl pointer-events-auto"
    >
      <div className="flex items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 px-3 py-2 bg-slate-50/90 dark:bg-slate-900/80">
        <div className="flex items-center gap-1.5 min-w-0">
          <Sparkles size={13} className="text-indigo-500 shrink-0" />
          <span className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">
            Extract Response Path
          </span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {extractPath && onClear && (
            <button
              type="button"
              onClick={() => {
                onClear();
                onClose();
              }}
              className="text-[11px] font-medium text-rose-500 hover:underline cursor-pointer"
            >
              Reset
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="rounded p-0.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200 cursor-pointer"
            title="Close"
          >
            <X size={13} />
          </button>
        </div>
      </div>

      <ExtractPathVirtualList
        extractPath={extractPath}
        onSelect={(selected) => {
          onSelect(selected);
          onClose();
        }}
        candidates={candidates}
        maxHeight={225}
        autoFocusFilter
        borderless
      />
    </div>,
    document.body
  );
};
