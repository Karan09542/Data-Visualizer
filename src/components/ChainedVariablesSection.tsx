import React, { useMemo, useRef, useState } from 'react';
import { Check, Copy, Link2, Search, X } from 'lucide-react';
import type { AvailableNodeVariable } from '../utils/variableInterpolator';

interface ChainedVariablesSectionProps {
  variables: AvailableNodeVariable[];
}

const ROW_HEIGHT = 34;
const LIST_MAX_HEIGHT = 210;
const OVERSCAN = 5;

/**
 * Shared virtualized list of upstream chained node variables with inline search & click-to-copy.
 */
export const ChainedVariablesSection: React.FC<ChainedVariablesSectionProps> = ({ variables }) => {
  const [query, setQuery] = useState('');
  const [scrollTop, setScrollTop] = useState(0);
  const [copiedToken, setCopiedToken] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return variables;
    return variables.filter(
      (nv) =>
        nv.token.toLowerCase().includes(q) ||
        nv.preview.toLowerCase().includes(q)
    );
  }, [variables, query]);

  if (variables.length === 0) return null;

  const totalHeight = filtered.length * ROW_HEIGHT;
  const containerHeight = Math.min(LIST_MAX_HEIGHT, Math.max(ROW_HEIGHT, totalHeight));
  const startIndex = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN);
  const endIndex = Math.min(
    filtered.length,
    Math.ceil((scrollTop + containerHeight) / ROW_HEIGHT) + OVERSCAN
  );
  const visibleSlice = filtered.slice(startIndex, endIndex);

  const handleCopy = async (tokenKey: string) => {
    await navigator.clipboard.writeText(`{{${tokenKey}}}`);
    setCopiedToken(tokenKey);
    setTimeout(() => setCopiedToken(null), 1500);
  };

  return (
    <div className="flex flex-col gap-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/30 p-3.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Link2 size={13} className="shrink-0 text-cyan-500" />
          <span className="text-xs font-semibold text-slate-700 dark:text-slate-200 truncate">
            Chained Upstream Variables
          </span>
          <span className="rounded-md bg-slate-200/70 dark:bg-slate-800 px-1.5 py-0.5 text-[10px] font-mono font-semibold text-slate-500 dark:text-slate-400">
            {variables.length}
          </span>
        </div>
        {copiedToken && (
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 shrink-0">
            <Check size={11} />
            Copied {`{{${copiedToken}}}`}
          </span>
        )}
      </div>

      <div className="flex flex-col overflow-hidden rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0b1120]">
        <div className="flex items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/50 px-2.5 py-1.5">
          <div className="relative flex-1 min-w-0">
            <Search size={11} className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setScrollTop(0);
                if (scrollRef.current) {
                  scrollRef.current.scrollTop = 0;
                }
              }}
              placeholder="Filter upstream variables or values..."
              className="h-6 w-full rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 pl-6 pr-6 text-[11px] text-slate-800 dark:text-slate-200 placeholder:text-slate-400 outline-none focus:border-blue-500"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
              >
                <X size={11} />
              </button>
            )}
          </div>
          <span className="shrink-0 text-[10px] font-mono text-slate-400">
            {filtered.length}/{variables.length}
          </span>
        </div>

        {filtered.length === 0 ? (
          <div className="py-5 text-center text-[11px] text-slate-400">
            No upstream variables match &quot;{query}&quot;
          </div>
        ) : (
          <div
            ref={scrollRef}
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
                {visibleSlice.map((nv) => {
                  const token = `{{${nv.token}}}`;
                  const isCopied = copiedToken === nv.token;
                  return (
                    <button
                      key={nv.token}
                      type="button"
                      onClick={() => handleCopy(nv.token)}
                      style={{ height: ROW_HEIGHT }}
                      className="flex w-full items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800/60 px-2.5 text-left transition-colors hover:bg-slate-50 dark:hover:bg-slate-900/60 cursor-pointer group"
                      title={`Click to copy ${token} (= ${nv.preview})`}
                    >
                      <div className="flex items-center gap-1.5 min-w-0 flex-1">
                        <span className="font-mono text-[11px] font-semibold text-cyan-600 dark:text-cyan-400 truncate">
                          {token}
                        </span>
                        {nv.isRelative && (
                          <span className="rounded bg-emerald-500/10 px-1 py-px text-[9px] font-semibold uppercase text-emerald-600 dark:text-emerald-400 shrink-0">
                            sibling
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0 max-w-[44%]">
                        <span className="truncate font-mono text-[10px] text-slate-400 dark:text-slate-500">
                          = {nv.preview}
                        </span>
                        {isCopied ? (
                          <Check size={12} className="shrink-0 text-emerald-500" />
                        ) : (
                          <Copy size={11} className="shrink-0 text-slate-400 opacity-0 group-hover:opacity-100 transition-opacity" />
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
