import React, { useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  ClipboardPaste,
  Code,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';

export interface CurlLivePreview {
  valid: boolean;
  method?: string;
  url?: string;
  headersCount?: number;
  hasAuth?: boolean;
  authType?: string;
  bodyType?: string;
}

interface ImportCurlModalProps {
  isOpen: boolean;
  curlText: string;
  onChangeText: (text: string) => void;
  curlError: string | null;
  onClearError: () => void;
  livePreview?: CurlLivePreview | null;
  onImport: (text: string) => void;
  onClose: () => void;
  zIndexClass?: string;
}

const SAMPLE_CURL = `curl -X POST 'https://api.example.com/v1/users' \\\n  -H 'Authorization: Bearer token' \\\n  -H 'Content-Type: application/json' \\\n  -d '{"name":"John"}'`;

/**
 * Shared clean modal for pasting and parsing cURL commands into API request config.
 */
export const ImportCurlModal: React.FC<ImportCurlModalProps> = ({
  isOpen,
  curlText,
  onChangeText,
  curlError,
  onClearError,
  livePreview,
  onImport,
  onClose,
  zIndexClass = 'z-[10000]',
}) => {
  const [pasteHint, setPasteHint] = useState<string | null>(null);

  if (!isOpen) return null;

  const handlePaste = async () => {
    try {
      const txt = await navigator.clipboard.readText();
      if (txt) {
        onChangeText(txt);
        onClearError();
        setPasteHint('Pasted');
        setTimeout(() => setPasteHint(null), 1500);
      }
    } catch {
      // Clipboard read may be denied by browser permissions
    }
  };

  return (
    <div
      className={`fixed inset-0 ${zIndexClass} flex items-end sm:items-center justify-center bg-black/60 p-0 sm:p-4 backdrop-blur-xs pointer-events-auto`}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-label="Import cURL Command"
        onClick={(e) => e.stopPropagation()}
        className="flex flex-col w-full sm:max-w-lg max-h-[90dvh] rounded-t-2xl sm:rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0b1120] text-slate-900 dark:text-slate-100 shadow-2xl overflow-hidden animate-in fade-in duration-150"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/50 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-blue-500/10 text-blue-600 dark:text-blue-400">
              <Terminal size={14} />
            </div>
            <div className="min-w-0">
              <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100 leading-tight">
                Import cURL
              </h3>
              <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                Paste from DevTools, Postman, or Swagger
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200 transition-colors cursor-pointer"
            aria-label="Close"
          >
            <X size={15} />
          </button>
        </div>

        {/* Body */}
        <div className="flex flex-col gap-3 p-4 overflow-y-auto">
          <div className="flex flex-col overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#070b14]">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 bg-slate-100/80 dark:bg-slate-900/60 px-3 py-1.5">
              <span className="font-mono text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                cURL / bash
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={handlePaste}
                  className="inline-flex h-6 items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-800/80 px-2 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:border-blue-500/50 transition-colors cursor-pointer"
                  title="Paste from clipboard"
                >
                  <ClipboardPaste size={11} className="text-blue-500" />
                  <span>{pasteHint || 'Paste'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onChangeText(SAMPLE_CURL);
                    onClearError();
                  }}
                  className="inline-flex h-6 items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-800/80 px-2 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:border-amber-500/50 transition-colors cursor-pointer"
                  title="Insert sample cURL"
                >
                  <Code size={11} className="text-amber-500" />
                  <span>Sample</span>
                </button>
                {curlText && (
                  <button
                    type="button"
                    onClick={() => {
                      onChangeText('');
                      onClearError();
                    }}
                    className="inline-flex h-6 w-6 items-center justify-center rounded-md text-slate-400 hover:bg-rose-500/10 hover:text-rose-500 transition-colors cursor-pointer"
                    title="Clear"
                    aria-label="Clear"
                  >
                    <Trash2 size={11} />
                  </button>
                )}
              </div>
            </div>

            <textarea
              autoFocus
              rows={6}
              value={curlText}
              onChange={(e) => {
                onChangeText(e.target.value);
                if (curlError) onClearError();
              }}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && curlText.trim()) {
                  e.preventDefault();
                  onImport(curlText);
                }
              }}
              placeholder={SAMPLE_CURL}
              spellCheck={false}
              className="w-full resize-none bg-transparent p-3 font-mono text-xs leading-relaxed text-slate-900 dark:text-slate-100 placeholder:text-slate-400/70 dark:placeholder:text-slate-600 outline-none select-text"
            />
          </div>

          {/* Error or Live Parsed Summary */}
          {curlError && (
            <div className="flex items-center gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs font-mono text-rose-600 dark:text-rose-400">
              <AlertCircle size={13} className="shrink-0" />
              <span className="truncate">{curlError}</span>
            </div>
          )}

          {!curlError && livePreview?.valid && (
            <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 px-2.5 py-2 text-xs">
              <Check size={13} className="shrink-0 text-emerald-500" />
              <span className="rounded bg-blue-500/10 px-1.5 py-0.5 font-mono text-[10px] font-bold text-blue-600 dark:text-blue-400 uppercase">
                {livePreview.method}
              </span>
              <span className="truncate font-mono text-[11px] text-slate-700 dark:text-slate-200 max-w-[240px]" title={livePreview.url}>
                {livePreview.url}
              </span>
              {Boolean(livePreview.headersCount) && (
                <span className="rounded bg-slate-200/70 dark:bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-500 dark:text-slate-400">
                  {livePreview.headersCount} {livePreview.headersCount === 1 ? 'header' : 'headers'}
                </span>
              )}
              {livePreview.hasAuth && livePreview.authType && (
                <span className="rounded bg-slate-200/70 dark:bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-500 dark:text-slate-400 uppercase">
                  {livePreview.authType}
                </span>
              )}
              {livePreview.bodyType && livePreview.bodyType !== 'none' && (
                <span className="rounded bg-slate-200/70 dark:bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-500 dark:text-slate-400 uppercase">
                  {livePreview.bodyType}
                </span>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-2 px-4 py-2.5 pb-5 sm:pb-2.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/50 shrink-0">
          <span className="hidden sm:inline text-[11px] text-slate-400">
            <kbd className="rounded border border-slate-300 dark:border-slate-700 px-1 py-px font-mono text-[10px]">Ctrl+Enter</kbd> to import
          </span>
          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={onClose}
              className="h-8 rounded-lg px-3 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!curlText.trim()}
              onClick={() => onImport(curlText)}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 px-3.5 text-xs font-semibold text-white transition-all active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
            >
              <span>Import Request</span>
              <ArrowRight size={13} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
