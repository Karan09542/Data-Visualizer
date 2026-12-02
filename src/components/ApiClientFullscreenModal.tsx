import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import MonacoEditor from '@monaco-editor/react';
import { Highlight, themes } from 'prism-react-renderer';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import rehypeRaw from 'rehype-raw';
import { useStore, useEffectiveTheme, type ApiNodeDiagnosticError } from '../store/useStore';
import {
  parseCurl,
  buildCurl,
  isCurlCommand,
  getNestedValue,
  detectCandidatePaths,
  type KeyValueParam,
  type AuthConfig,
  type BodyConfig,
  type AuthType,
  type BodyType,
} from '../utils/curlParser';
import {
  interpolateVariables,
  interpolateJsonString,
  analyzeVariablesInText,
  substituteInParamList,
  substituteInAuth,
  substituteInBody,
  getAvailableNodeVariables,
  type ApiVariable,
  type AvailableNodeVariable,
} from '../utils/variableInterpolator';
import { type ApiResponseView } from '../utils/transformer';
import { useModalBackHandler } from '../utils/modalBackHandler';
import CustomSelect from './CustomSelect';
import { ModernCheckbox } from './image-workspace/components/shared/ModernCheckbox';
import JsonImageBase64Modal from './JsonImageBase64Modal';
import { FreeApiModal } from './FreeApiModal';
import { PrettierIcon } from './InlineApiEditor';
import { ExploreCompassIcon } from './icons';
import { describeResponse, formatBytes, LINES_PER_PAGE, looksLikeMarkdown } from './ApiResponseNodeRenderer';
import { getMatchingHeaderKeys, getMatchingHeaderValues } from '../constants/httpHeaders';
import type { FreeApiPreset } from '../constants/freeApis';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  Box,
  Braces,
  Check,
  ChevronDown,
  ChevronRight,
  ClipboardPaste,
  Code,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileCode,
  FileJson,
  FileText,
  Folder,
  Globe,
  Image as ImageIcon,
  Infinity as InfinityIcon,
  KeyRound,
  Lightbulb,
  Link2,
  ListFilter,
  ListOrdered,
  Loader2,
  Lock,
  Minimize2,
  Music,
  PanelBottom,
  PanelLeft,
  PanelRight,
  Play,
  Plus,
  RefreshCw,
  Search,
  Send,
  Settings2,
  Shield,
  ShieldCheck,
  Sparkles,
  Square,
  Tags,
  Terminal,
  Timer,
  TimerOff,
  Trash2,
  Unlock,
  Upload,
  Variable,
  WrapText,
  X,
  Zap,
} from 'lucide-react';

export interface ApiClientConfig {
  method: string;
  responseType: string;
  timeout?: number;
  view?: ApiResponseView;
  params?: KeyValueParam[];
  headers?: KeyValueParam[];
  auth?: AuthConfig;
  body?: BodyConfig;
  extractPath?: string;
  responseFormat?: 'auto' | 'json' | 'markdown' | 'text';
  streamEnabled?: boolean;
  variables?: ApiVariable[];
  activeVariableGroup?: string;
}

interface ApiClientFullscreenModalProps {
  isOpen: boolean;
  onClose: () => void;
  path: string;
  currentUrl: string;
  config: ApiClientConfig;
  meta?: {
    status?: number;
    statusText?: string;
    duration?: number;
    size?: number;
    headers?: Record<string, string>;
  };
  error: ApiNodeDiagnosticError | null;
  isLoading: boolean;
  hasData: boolean;
  responseData: any;
  useProxy: boolean;
  isLocalEndpoint: boolean;
  suggestedFixedUrl: string;
  suggestedMethod: string;
  onSendRequest: (forceProxy?: boolean, overrideConfig?: ApiClientConfig, overrideUrl?: string) => void;
  onAbort: () => void;
  onClearData: () => void;
  onSyncDraft: (nextUrl: string, nextConfig: ApiClientConfig) => void;
}

type RequestTabKey = 'params' | 'headers' | 'auth' | 'body' | 'variables' | 'config';
type ResponseTabKey = 'pretty' | 'raw' | 'extracted' | 'headers';
type ResponseDockPosition = 'left' | 'bottom' | 'right';

const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'] as const;

const METHOD_COLORS: Record<string, { text: string; bg: string; dot: string }> = {
  GET: { text: 'text-emerald-600 dark:text-emerald-400', bg: 'bg-emerald-500/10', dot: 'bg-emerald-500' },
  POST: { text: 'text-blue-600 dark:text-blue-400', bg: 'bg-blue-500/10', dot: 'bg-blue-500' },
  PUT: { text: 'text-amber-600 dark:text-amber-400', bg: 'bg-amber-500/10', dot: 'bg-amber-500' },
  PATCH: { text: 'text-violet-600 dark:text-violet-400', bg: 'bg-violet-500/10', dot: 'bg-violet-500' },
  DELETE: { text: 'text-red-600 dark:text-red-400', bg: 'bg-red-500/10', dot: 'bg-red-500' },
  HEAD: { text: 'text-cyan-600 dark:text-cyan-400', bg: 'bg-cyan-500/10', dot: 'bg-cyan-500' },
  OPTIONS: { text: 'text-slate-600 dark:text-slate-300', bg: 'bg-slate-500/10', dot: 'bg-slate-400' },
};

const METHOD_SELECT_OPTIONS = METHODS.map((m) => ({
  value: m,
  label: m,
  icon: <span className={`inline-block h-2 w-2 rounded-full ${METHOD_COLORS[m]?.dot || 'bg-slate-400'}`} />,
}));

const COMMON_HEADERS = [
  'Accept',
  'Content-Type',
  'Authorization',
  'User-Agent',
  'Cache-Control',
  'X-API-Key',
];

const RESPONSE_TYPES = [
  { value: 'auto', label: 'Auto' },
  { value: 'json', label: 'JSON' },
  { value: 'text', label: 'Text' },
  { value: 'blob', label: 'Blob' },
] as const;

const RESPONSE_VIEWS = [
  { value: 'auto', label: 'Auto', hint: 'File card by default (switchable anytime)' },
  { value: 'nodes', label: 'Child Nodes', hint: 'Expand payload into graph nodes' },
  { value: 'file', label: 'File Card', hint: 'Attach as single formatted file node' },
] as const;

interface AiProviderPreset {
  id: string;
  label: string;
  description: string;
  url: string;
  hostHint: string;
  method: string;
  extractPath: string;
  responseFormat: 'auto' | 'json' | 'markdown' | 'text';
  streamEnabled?: boolean;
  headers?: Array<{ key: string; value: string }>;
  body: Record<string, any>;
}

const AI_PROVIDER_PRESETS: AiProviderPreset[] = [
  {
    id: 'ollama',
    label: 'Ollama (Local)',
    description: 'Local chat API · extracts message.content',
    url: 'http://localhost:11434/api/chat',
    hostHint: 'localhost:11434',
    method: 'POST',
    extractPath: 'message.content',
    responseFormat: 'markdown',
    streamEnabled: false,
    headers: [{ key: 'Content-Type', value: 'application/json' }],
    body: {
      model: 'gemma4:e2b',
      messages: [{ role: 'user', content: 'Why is the sky blue?' }],
      stream: false,
    },
  },
  {
    id: 'openai',
    label: 'OpenAI',
    description: 'Chat Completions · extracts choices[0].message.content',
    url: 'https://api.openai.com/v1/chat/completions',
    hostHint: 'api.openai.com',
    method: 'POST',
    extractPath: 'choices[0].message.content',
    responseFormat: 'markdown',
    streamEnabled: false,
    headers: [
      { key: 'Content-Type', value: 'application/json' },
      { key: 'Authorization', value: 'Bearer {{OPENAI_API_KEY}}' },
    ],
    body: {
      model: 'gpt-4o-mini',
      messages: [{ role: 'user', content: 'Why is the sky blue?' }],
      stream: false,
    },
  },
  {
    id: 'anthropic',
    label: 'Anthropic Claude',
    description: 'Messages API · extracts content[0].text',
    url: 'https://api.anthropic.com/v1/messages',
    hostHint: 'api.anthropic.com',
    method: 'POST',
    extractPath: 'content[0].text',
    responseFormat: 'markdown',
    headers: [
      { key: 'Content-Type', value: 'application/json' },
      { key: 'x-api-key', value: '{{ANTHROPIC_API_KEY}}' },
      { key: 'anthropic-version', value: '2023-06-01' },
    ],
    body: {
      model: 'claude-3-5-sonnet-latest',
      max_tokens: 1024,
      messages: [{ role: 'user', content: 'Why is the sky blue?' }],
    },
  },
  {
    id: 'gemini',
    label: 'Google Gemini',
    description: 'GenerateContent · extracts candidates[0].content.parts[0].text',
    url: 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent',
    hostHint: 'generativelanguage.googleapis.com',
    method: 'POST',
    extractPath: 'candidates[0].content.parts[0].text',
    responseFormat: 'markdown',
    headers: [
      { key: 'Content-Type', value: 'application/json' },
      { key: 'x-goog-api-key', value: '{{GEMINI_API_KEY}}' },
    ],
    body: {
      contents: [{ parts: [{ text: 'Why is the sky blue?' }] }],
    },
  },
];

const getStatusBadgeStyle = (status?: number) => {
  if (!status) return 'bg-slate-500/10 text-slate-600 dark:text-slate-400 border-slate-300/60 dark:border-slate-700';
  if (status >= 200 && status < 300) return 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30';
  if (status >= 300 && status < 400) return 'bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/30';
  if (status >= 400 && status < 500) return 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30';
  return 'bg-red-500/10 text-red-600 dark:text-red-400 border-red-500/30';
};

function parseParamsFromUrl(rawUrl: string): KeyValueParam[] {
  const qIdx = rawUrl.indexOf('?');
  if (qIdx === -1) return [];
  try {
    const sp = new URLSearchParams(rawUrl.slice(qIdx + 1));
    const list: KeyValueParam[] = [];
    sp.forEach((val, key) => {
      list.push({ id: Math.random().toString(36).substring(2, 9), enabled: true, key, value: val });
    });
    return list;
  } catch {
    return [];
  }
}

interface AutocompleteOption {
  value: string;
  subtitle?: string;
  badge?: string;
}

interface AutocompleteInputProps {
  value: string;
  onChange: (val: string) => void;
  placeholder?: string;
  className?: string;
  getSuggestions: (query: string) => AutocompleteOption[];
}

function renderHighlightedMatch(text: string, query: string) {
  const q = query.trim();
  if (!q) return text;
  const idx = text.toLowerCase().indexOf(q.toLowerCase());
  if (idx === -1) return text;
  return (
    <>
      {text.slice(0, idx)}
      <span className="font-bold text-blue-600 dark:text-blue-400">{text.slice(idx, idx + q.length)}</span>
      {text.slice(idx + q.length)}
    </>
  );
}

function AutocompleteInput({ value, onChange, placeholder, className, getSuggestions }: AutocompleteInputProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [coords, setCoords] = useState<{ top: number; left: number; width: number; maxHeight: number } | null>(null);

  const suggestions = useMemo(() => (isOpen ? getSuggestions(value) : []), [isOpen, value, getSuggestions]);

  const updatePosition = useCallback(() => {
    const el = inputRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const width = Math.min(Math.max(rect.width, 230), Math.min(360, vw - 16));
    const left = Math.max(8, Math.min(rect.left, vw - width - 8));
    const spaceBelow = vh - rect.bottom - 10;
    const spaceAbove = rect.top - 10;
    const preferAbove = spaceBelow < 160 && spaceAbove > spaceBelow;
    const maxHeight = Math.min(240, Math.max(110, preferAbove ? spaceAbove : spaceBelow));
    const top = preferAbove ? Math.max(8, rect.top - Math.min(maxHeight, suggestions.length * 44 + 12) - 4) : rect.bottom + 4;
    setCoords({ top, left, width, maxHeight });
  }, [suggestions.length]);

  useEffect(() => {
    if (!isOpen || suggestions.length === 0) return;
    updatePosition();
    window.addEventListener('scroll', updatePosition, true);
    window.addEventListener('resize', updatePosition);
    return () => {
      window.removeEventListener('scroll', updatePosition, true);
      window.removeEventListener('resize', updatePosition);
    };
  }, [isOpen, suggestions.length, updatePosition]);

  useEffect(() => {
    setActiveIndex(0);
  }, [value, isOpen]);

  useEffect(() => {
    if (!isOpen || !listRef.current) return;
    const activeEl = listRef.current.querySelector<HTMLElement>(`[data-idx="${activeIndex}"]`);
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, isOpen]);

  const selectOption = (opt: AutocompleteOption) => {
    onChange(opt.value);
    setIsOpen(false);
  };

  return (
    <>
      <input
        ref={inputRef}
        type="text"
        value={value}
        onFocus={() => setIsOpen(true)}
        onBlur={() => setIsOpen(false)}
        onChange={(e) => {
          onChange(e.target.value);
          if (!isOpen) setIsOpen(true);
        }}
        onKeyDown={(e) => {
          if (!isOpen || suggestions.length === 0) return;
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setActiveIndex((prev) => (prev + 1) % suggestions.length);
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActiveIndex((prev) => (prev - 1 + suggestions.length) % suggestions.length);
          } else if (e.key === 'Enter') {
            const chosen = suggestions[activeIndex];
            if (chosen) {
              e.preventDefault();
              e.stopPropagation();
              selectOption(chosen);
            }
          } else if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            setIsOpen(false);
          }
        }}
        placeholder={placeholder}
        autoComplete="off"
        spellCheck={false}
        className={className}
      />
      {isOpen &&
        suggestions.length > 0 &&
        coords &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={listRef}
            onMouseDown={(e) => e.preventDefault()}
            style={{
              position: 'fixed',
              top: coords.top,
              left: coords.left,
              width: coords.width,
              maxHeight: coords.maxHeight,
              zIndex: 999999,
            }}
            className="overflow-y-auto overscroll-contain custom-scrollbar rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-[#0f172a] p-1 shadow-2xl shadow-slate-950/20 dark:shadow-black/60 select-none"
          >
            {suggestions.map((opt, idx) => {
              const isActive = idx === activeIndex;
              return (
                <button
                  key={`${opt.value}-${idx}`}
                  type="button"
                  data-idx={idx}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => selectOption(opt)}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-blue-500/12 text-slate-900 dark:bg-blue-500/20 dark:text-white'
                      : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/70'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-mono text-xs font-medium">
                      {renderHighlightedMatch(opt.value, value)}
                    </div>
                    {opt.subtitle && (
                      <div className="truncate text-[10px] text-slate-400 dark:text-slate-400/80 mt-0.5">
                        {opt.subtitle}
                      </div>
                    )}
                  </div>
                  {opt.badge && (
                    <span className="shrink-0 rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-px font-mono text-[9px] font-semibold text-slate-500 dark:text-slate-400">
                      {opt.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>,
          document.body
        )}
    </>
  );
}

export function ApiClientFullscreenModal({
  isOpen,
  onClose,
  path,
  currentUrl,
  config,
  meta,
  error,
  isLoading,
  hasData,
  responseData,
  useProxy,
  isLocalEndpoint,
  suggestedFixedUrl,
  suggestedMethod,
  onSendRequest,
  onAbort,
  onClearData,
  onSyncDraft,
}: ApiClientFullscreenModalProps) {
  useModalBackHandler(isOpen, onClose, `api-client-fullscreen-${path}`);

  const appTheme = useEffectiveTheme();
  const isDark = appTheme === 'dark';
  const apiNodeResponses = useStore((s) => s.apiNodeResponses);
  const jsNodeResponses = useStore((s) => s.jsNodeResponses);
  const parsedData = useStore((s) => s.parsedData);

  // Local editable draft synchronized smoothly with store
  const [url, setUrl] = useState(currentUrl);
  const [method, setMethod] = useState(config.method || 'GET');
  const [responseType, setResponseType] = useState(config.responseType || 'auto');
  const [timeoutVal, setTimeoutVal] = useState(() =>
    config.timeout === undefined || config.timeout === null || config.timeout <= 0
      ? ''
      : config.timeout.toString()
  );
  const [view, setView] = useState<ApiResponseView>(config.view ?? 'auto');
  const [params, setParams] = useState<KeyValueParam[]>(() =>
    config.params && config.params.length > 0 ? config.params : parseParamsFromUrl(currentUrl)
  );
  const [headers, setHeaders] = useState<KeyValueParam[]>(() => config.headers || []);
  const [auth, setAuth] = useState<AuthConfig>(() => config.auth || { type: 'none' });
  const [body, setBody] = useState<BodyConfig>(() => config.body || { type: 'none' });
  const [extractPath, setExtractPath] = useState(config.extractPath || '');
  const [responseFormat, setResponseFormat] = useState<'auto' | 'json' | 'markdown' | 'text'>(
    config.responseFormat || 'auto'
  );
  const [streamEnabled, setStreamEnabled] = useState<boolean | undefined>(config.streamEnabled);
  const [variables, setVariables] = useState<ApiVariable[]>(() => config.variables || []);
  const [activeVariableGroup, setActiveVariableGroup] = useState<string>(
    () => config.activeVariableGroup || 'All'
  );

  // UI & layout state
  const [requestTab, setRequestTab] = useState<RequestTabKey>('params');
  const [responseTab, setResponseTab] = useState<ResponseTabKey>('pretty');
  const [mobilePane, setMobilePane] = useState<'request' | 'response'>(() =>
    hasData || error || isLoading ? 'response' : 'request'
  );
  const [responseDock, setResponseDock] = useState<ResponseDockPosition | null>('right');
  const lastResponseDockRef = useRef<ResponseDockPosition>('right');
  const [splitPercent, setSplitPercent] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('apiClientSplitPct'));
      if (Number.isFinite(saved) && saved >= 22 && saved <= 78) return saved;
    } catch { }
    return 48;
  });
  const [splitYPercent, setSplitYPercent] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('apiClientSplitYPct'));
      if (Number.isFinite(saved) && saved >= 22 && saved <= 78) return saved;
    } catch { }
    return 50;
  });
  const [isDraggingSplit, setIsDraggingSplit] = useState(false);
  const splitPercentRef = useRef(splitPercent);
  const splitYPercentRef = useRef(splitYPercent);
  const dragRectRef = useRef<{ left: number; right: number; top: number; width: number; height: number } | null>(null);

  // Request options & tools
  const [forceProxyMode, setForceProxyMode] = useState(useProxy);
  const [showToken, setShowToken] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showSecretMap, setShowSecretMap] = useState<Record<string, boolean>>({});
  const [variableSearch, setVariableSearch] = useState('');
  const [selectedVarGroupFilter, setSelectedVarGroupFilter] = useState('All');
  const [showAddGroupInput, setShowAddGroupInput] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');
  const [showChainedDropdown, setShowChainedDropdown] = useState(false);
  const [showQuickAddHeaders, setShowQuickAddHeaders] = useState(false);
  const [selectedAiProvider, setSelectedAiProvider] = useState<string>('ollama');

  // Modals & notifications
  const [showFreeApiModal, setShowFreeApiModal] = useState(false);
  const [showCurlModal, setShowCurlModal] = useState(false);
  const [curlInput, setCurlInput] = useState('');
  const [curlError, setCurlError] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ text: string; tone: 'success' | 'error' } | null>(null);
  const [showImageBase64Modal, setShowImageBase64Modal] = useState(false);
  const [droppedImages, setDroppedImages] = useState<File[]>([]);

  // JSON Body Editor state
  const [bodyWrap, setBodyWrap] = useState(true);
  const [jsonSyntaxError, setJsonSyntaxError] = useState<string | null>(null);
  const [cursorPosition, setCursorPosition] = useState<{ lineNumber: number; column: number } | null>(null);
  const [copiedBody, setCopiedBody] = useState(false);
  const [copiedCurl, setCopiedCurl] = useState(false);
  const [copiedVarKey, setCopiedVarKey] = useState<string | null>(null);
  const monacoEditorRef = useRef<any>(null);

  // Response Inspector state
  const [respWrap, setRespWrap] = useState(true);
  const [respRenderMarkdown, setRespRenderMarkdown] = useState(true);
  const [respSearchOpen, setRespSearchOpen] = useState(false);
  const [respSearchQuery, setRespSearchQuery] = useState('');
  const [visibleLines, setVisibleLines] = useState(LINES_PER_PAGE);
  const [copiedResponse, setCopiedResponse] = useState(false);
  const [copiedHeaderKey, setCopiedHeaderKey] = useState<string | null>(null);
  const [copiedHint, setCopiedHint] = useState<string | null>(null);
  const [showDiagStack, setShowDiagStack] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);

  const workbenchRef = useRef<HTMLDivElement>(null);

  // Sync external updates when reopened
  useEffect(() => {
    if (!isOpen) return;
    setUrl(currentUrl);
    setMethod(config.method || 'GET');
    setResponseType(config.responseType || 'auto');
    setTimeoutVal(
      config.timeout === undefined || config.timeout === null || config.timeout <= 0
        ? ''
        : config.timeout.toString()
    );
    setView(config.view ?? 'auto');
    setParams(config.params && config.params.length > 0 ? config.params : parseParamsFromUrl(currentUrl));
    setHeaders(config.headers || []);
    setAuth(config.auth || { type: 'none' });
    setBody(config.body || { type: 'none' });
    setExtractPath(config.extractPath || '');
    setResponseFormat(config.responseFormat || 'auto');
    setStreamEnabled(config.streamEnabled);
    setVariables(config.variables || []);
    setActiveVariableGroup(config.activeVariableGroup || 'All');
    setForceProxyMode(useProxy);
    setVisibleLines(LINES_PER_PAGE);
  }, [isOpen]);

  // Live timer while request is loading
  useEffect(() => {
    if (!isLoading) {
      setElapsedMs(0);
      return;
    }
    const start = performance.now();
    const id = window.setInterval(() => {
      setElapsedMs(Math.round(performance.now() - start));
    }, 100);
    return () => window.clearInterval(id);
  }, [isLoading]);

  // Build normalized current config object
  const buildDraftConfig = useCallback((): ApiClientConfig => {
    const trimmedTimeout = timeoutVal.trim();
    const parsedTimeout = trimmedTimeout === '' ? undefined : Math.round(Number(trimmedTimeout));
    const validTimeout =
      parsedTimeout !== undefined && Number.isFinite(parsedTimeout) && parsedTimeout >= 100 && parsedTimeout <= 120000
        ? parsedTimeout
        : undefined;
    return {
      method,
      responseType,
      timeout: validTimeout,
      view,
      params,
      headers,
      auth,
      body,
      extractPath: extractPath.trim() || undefined,
      responseFormat,
      streamEnabled,
      variables,
      activeVariableGroup,
    };
  }, [
    method,
    responseType,
    timeoutVal,
    view,
    params,
    headers,
    auth,
    body,
    extractPath,
    responseFormat,
    streamEnabled,
    variables,
    activeVariableGroup,
  ]);

  // Debounced sync to store so canvas card stays up-to-date smoothly
  const latestSyncRef = useRef<{ url: string; config: ApiClientConfig }>({
    url,
    config: buildDraftConfig(),
  });
  useEffect(() => {
    const draftCfg = buildDraftConfig();
    latestSyncRef.current = { url, config: draftCfg };
    if (!isOpen) return;
    const t = window.setTimeout(() => {
      onSyncDraft(url.trim(), draftCfg);
    }, 220);
    return () => window.clearTimeout(t);
  }, [url, buildDraftConfig, isOpen, onSyncDraft]);

  const handleClose = useCallback(() => {
    onSyncDraft(latestSyncRef.current.url.trim(), latestSyncRef.current.config);
    onClose();
  }, [onClose, onSyncDraft]);

  // Zero-re-render 60/120fps DOM-direct drag resize for desktop split pane (vertical or horizontal)
  useEffect(() => {
    splitPercentRef.current = splitPercent;
  }, [splitPercent]);

  useEffect(() => {
    splitYPercentRef.current = splitYPercent;
  }, [splitYPercent]);

  useEffect(() => {
    if (!isDraggingSplit || !responseDock) return;

    const isVerticalSplit = responseDock === 'bottom';
    const prevCursor = document.body.style.cursor;
    const prevSelect = document.body.style.userSelect;
    document.body.style.cursor = isVerticalSplit ? 'row-resize' : 'col-resize';
    document.body.style.userSelect = 'none';

    let rafId: number | null = null;
    let pendingClientX: number | null = null;
    let pendingClientY: number | null = null;

    const applyResize = () => {
      rafId = null;
      if (!workbenchRef.current) return;
      const rect = dragRectRef.current ?? workbenchRef.current.getBoundingClientRect();
      if (isVerticalSplit) {
        if (pendingClientY === null || rect.height <= 0) return;
        const rawPct = ((pendingClientY - rect.top) / rect.height) * 100;
        const clamped = Math.round(Math.min(78, Math.max(22, rawPct)) * 100) / 100;
        splitYPercentRef.current = clamped;
        workbenchRef.current.style.setProperty('--api-split-y-pct', `${clamped}%`);
      } else {
        if (pendingClientX === null || rect.width <= 0) return;
        const rawPct =
          responseDock === 'left'
            ? ((rect.right - pendingClientX) / rect.width) * 100
            : ((pendingClientX - rect.left) / rect.width) * 100;
        const clamped = Math.round(Math.min(78, Math.max(22, rawPct)) * 100) / 100;
        splitPercentRef.current = clamped;
        workbenchRef.current.style.setProperty('--api-split-pct', `${clamped}%`);
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      pendingClientX = e.clientX;
      pendingClientY = e.clientY;
      if (rafId === null) {
        rafId = window.requestAnimationFrame(applyResize);
      }
    };

    const finishDrag = () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        applyResize();
      }
      if (isVerticalSplit) {
        const finalY = splitYPercentRef.current;
        setSplitYPercent(finalY);
        try {
          localStorage.setItem('apiClientSplitYPct', String(finalY));
        } catch { }
      } else {
        const finalPct = splitPercentRef.current;
        setSplitPercent(finalPct);
        try {
          localStorage.setItem('apiClientSplitPct', String(finalPct));
        } catch { }
      }
      dragRectRef.current = null;
      setIsDraggingSplit(false);
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerup', finishDrag);
    window.addEventListener('pointercancel', finishDrag);
    window.addEventListener('blur', finishDrag);
    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevSelect;
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', finishDrag);
      window.removeEventListener('pointercancel', finishDrag);
      window.removeEventListener('blur', finishDrag);
    };
  }, [isDraggingSplit, responseDock]);

  // Escape key closes submodals first, then fullscreen
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (showFreeApiModal) {
          setShowFreeApiModal(false);
          return;
        }
        if (showImageBase64Modal) return;
        if (showCurlModal) {
          setShowCurlModal(false);
          return;
        }
        if (showChainedDropdown) {
          setShowChainedDropdown(false);
          return;
        }
        handleClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, showFreeApiModal, showImageBase64Modal, showCurlModal, showChainedDropdown, handleClose]);

  const chainingContext = useMemo(
    () => ({
      apiNodeResponses,
      jsNodeResponses,
      parsedData,
      currentNodePath: path,
    }),
    [apiNodeResponses, jsNodeResponses, parsedData, path]
  );

  const availableNodeVars = useMemo<AvailableNodeVariable[]>(
    () => getAvailableNodeVariables(chainingContext),
    [chainingContext]
  );

  const resolvedUrl = useMemo(
    () => interpolateVariables(url, variables, activeVariableGroup, chainingContext),
    [url, variables, activeVariableGroup, chainingContext]
  );
  const urlVariableAnalysis = useMemo(
    () => analyzeVariablesInText(url, variables, activeVariableGroup, chainingContext),
    [url, variables, activeVariableGroup, chainingContext]
  );
  const hasUnresolvedUrlVars = urlVariableAnalysis.some((v) => !v.isResolved);

  const availableGroups = useMemo(() => {
    const set = new Set<string>(['All', 'General']);
    for (const v of variables) {
      if (v.group && v.group.trim()) set.add(v.group.trim());
    }
    return Array.from(set);
  }, [variables]);

  const filteredVariables = useMemo(() => {
    const q = variableSearch.trim().toLowerCase();
    return variables.filter((v) => {
      const groupMatch = selectedVarGroupFilter === 'All' || (v.group || 'General') === selectedVarGroupFilter;
      if (!groupMatch) return false;
      if (!q) return true;
      return (
        v.key.toLowerCase().includes(q) ||
        v.value.toLowerCase().includes(q) ||
        (v.description || '').toLowerCase().includes(q)
      );
    });
  }, [variables, selectedVarGroupFilter, variableSearch]);

  const showToastBanner = (text: string, tone: 'success' | 'error' = 'success') => {
    setBanner({ text, tone });
    window.setTimeout(() => setBanner(null), 4000);
  };

  // Bidirectional Query Param Sync
  const updateUrlWithParams = (nextParams: KeyValueParam[]) => {
    const base = url.split('?')[0];
    const enabled = nextParams.filter((p) => p.enabled && p.key.trim());
    if (enabled.length === 0) {
      setUrl(base);
      return;
    }
    const sp = new URLSearchParams();
    enabled.forEach((p) => sp.append(p.key.trim(), p.value));
    setUrl(`${base}?${sp.toString()}`);
  };

  const handleImportCurlText = (rawCmd: string) => {
    try {
      const parsed = parseCurl(rawCmd);
      setUrl(parsed.url);
      setMethod(parsed.method);
      if (parsed.params.length > 0) setParams(parsed.params);
      if (parsed.headers.length > 0) setHeaders(parsed.headers);
      if (parsed.auth.type !== 'none') setAuth(parsed.auth);
      if (parsed.body.type !== 'none') setBody(parsed.body);
      setShowCurlModal(false);
      setCurlInput('');
      setCurlError(null);
      showToastBanner(
        `Imported ${parsed.method} request (${parsed.headers.length} headers, ${parsed.params.length} params)`
      );
    } catch (e: any) {
      const msg = e?.message || 'Could not parse cURL command';
      setCurlError(msg);
      if (!showCurlModal) showToastBanner(`cURL parse error: ${msg}`, 'error');
    }
  };

  const handleUrlInputChange = (val: string) => {
    if (isCurlCommand(val)) {
      handleImportCurlText(val);
      return;
    }
    setUrl(val);
    if (val.includes('?')) {
      setParams(parseParamsFromUrl(val));
    }
  };

  const handleCopyCurl = async () => {
    try {
      const cmd = buildCurl(
        interpolateVariables(url, variables, activeVariableGroup, chainingContext),
        method,
        substituteInParamList(params, variables, activeVariableGroup, chainingContext),
        substituteInParamList(headers, variables, activeVariableGroup, chainingContext),
        substituteInAuth(auth, variables, activeVariableGroup, chainingContext),
        substituteInBody(body, variables, activeVariableGroup, chainingContext)
      );
      await navigator.clipboard.writeText(cmd);
      setCopiedCurl(true);
      setTimeout(() => setCopiedCurl(false), 1800);
    } catch { }
  };

  const toggleResponseDock = (pos: ResponseDockPosition) => {
    setResponseDock((prev) => {
      if (prev === pos) return null;
      lastResponseDockRef.current = pos;
      return pos;
    });
  };

  const triggerSend = (overrideProxy?: boolean) => {
    const trimmed = url.trim();
    if (!trimmed) return;
    const draft = buildDraftConfig();
    onSyncDraft(trimmed, draft);
    setVisibleLines(LINES_PER_PAGE);
    setMobilePane('response');
    setResponseDock((prev) => prev ?? lastResponseDockRef.current);
    onSendRequest(overrideProxy ?? forceProxyMode, draft, trimmed);
  };

  // JSON Body editing helpers
  const validateJsonBody = (val: string) => {
    setBody({ ...body, type: 'json', rawJson: val });
    if (!val.trim()) {
      setJsonSyntaxError(null);
      return;
    }
    try {
      const interpolated = interpolateJsonString(val, variables, activeVariableGroup, chainingContext);
      const masked = interpolated
        .replace(/:\s*\{\{\s*([a-zA-Z0-9_.\[\]"-]+)\s*\}\}/g, ': "__placeholder__"')
        .replace(/\{\{\s*([a-zA-Z0-9_.\[\]"-]+)\s*\}\}/g, '__placeholder__');
      JSON.parse(masked);
      setJsonSyntaxError(null);
    } catch (e: any) {
      setJsonSyntaxError(e.message);
    }
  };

  const handlePrettifyJson = () => {
    if (!body.rawJson) return;
    try {
      const tokenMap = new Map<string, string>();
      let idx = 0;
      const protectedJson = body.rawJson.replace(
        /(:\s*|\,\s*|\[\s*)(\{\{\s*[a-zA-Z0-9_.\[\]"-]+\s*\}\})/g,
        (_m, prefix, placeholder) => {
          const token = `__AGY_VAR_${idx++}__`;
          tokenMap.set(token, placeholder);
          return `${prefix}"${token}"`;
        }
      );
      const parsed = JSON.parse(protectedJson);
      let formatted = JSON.stringify(parsed, null, 2);
      for (const [token, placeholder] of tokenMap.entries()) {
        formatted = formatted.replace(`"${token}"`, placeholder);
      }
      setBody({ ...body, type: 'json', rawJson: formatted });
      setJsonSyntaxError(null);
      if (monacoEditorRef.current && monacoEditorRef.current.getValue() !== formatted) {
        monacoEditorRef.current.setValue(formatted);
      }
    } catch (e: any) {
      setJsonSyntaxError(e.message || 'Invalid JSON syntax');
    }
  };

  const insertTextInBodyEditor = (text: string) => {
    const editor = monacoEditorRef.current;
    if (editor) {
      const selection = editor.getSelection();
      if (selection) {
        editor.executeEdits('api-client', [{ range: selection, text, forceMoveMarkers: true }]);
        editor.focus();
        return;
      }
    }
    const next = (body.rawJson || '') + text;
    validateJsonBody(next);
  };

  const handleSelectFreeApi = (preset: FreeApiPreset, autoRun: boolean) => {
    setShowFreeApiModal(false);
    const newHeaders: KeyValueParam[] = (preset.headers || []).map((h) => ({
      id: h.id || Math.random().toString(36).substring(2, 9),
      key: h.key,
      value: h.value,
      enabled: h.enabled,
    }));
    const newBody: BodyConfig = preset.body
      ? { type: preset.body.type, rawJson: preset.body.rawJson || '' }
      : { type: 'none' };
    const newParams = parseParamsFromUrl(preset.url);
    const newStream = preset.method === 'POST' && preset.id === 'ollama-chat' ? false : undefined;

    setUrl(preset.url);
    setMethod(preset.method);
    setHeaders(newHeaders);
    setBody(newBody);
    setParams(newParams);
    setExtractPath(preset.extractPath || '');
    if (preset.responseFormat) setResponseFormat(preset.responseFormat);
    setStreamEnabled(newStream);

    const nextCfg: ApiClientConfig = {
      ...buildDraftConfig(),
      method: preset.method,
      params: newParams,
      headers: newHeaders,
      body: newBody,
      extractPath: preset.extractPath || undefined,
      responseFormat: preset.responseFormat || responseFormat,
      streamEnabled: newStream,
    };
    onSyncDraft(preset.url.trim(), nextCfg);
    showToastBanner(`Loaded preset: ${preset.name} (${preset.method})`);
    if (autoRun) {
      setMobilePane('response');
      setVisibleLines(LINES_PER_PAGE);
      onSendRequest(false, nextCfg, preset.url.trim());
    }
  };

  const applyAiProviderPreset = (providerId: string) => {
    const preset = AI_PROVIDER_PRESETS.find((p) => p.id === providerId);
    if (!preset) return;

    let nextUrl = url.trim().replace(':11343', ':11434');
    if (preset.id === 'ollama' && (nextUrl.startsWith('https://localhost') || nextUrl.startsWith('https://127.0.0.1'))) {
      nextUrl = nextUrl.replace(/^https:\/\//i, 'http://');
    }
    if (!nextUrl || !nextUrl.includes(preset.hostHint)) {
      nextUrl = preset.url;
    }

    setUrl(nextUrl);
    setMethod(preset.method);
    setExtractPath(preset.extractPath);
    setResponseFormat(preset.responseFormat);
    setStreamEnabled(preset.streamEnabled);

    if (preset.headers && preset.headers.length > 0) {
      setHeaders((prev) => {
        const next = [...prev];
        for (const h of preset.headers!) {
          const exists = next.some((item) => item.key.trim().toLowerCase() === h.key.toLowerCase());
          if (!exists) {
            next.push({
              id: Math.random().toString(36).substring(2, 9),
              enabled: true,
              key: h.key,
              value: h.value,
            });
          }
        }
        return next;
      });
    }

    setBody({
      type: 'json',
      rawJson: JSON.stringify(preset.body, null, 2),
    });
    showToastBanner(`Applied ${preset.label} preset`);
  };

  // Response formatting & inspection helpers
  const respInfo = useMemo(
    () => (hasData ? describeResponse(responseData, responseFormat) : null),
    [hasData, responseData, responseFormat]
  );

  const rawText = useMemo(() => {
    if (!hasData) return '';
    if (typeof responseData === 'string') return responseData;
    try {
      return JSON.stringify(responseData, null, 2) ?? String(responseData);
    } catch {
      return String(responseData);
    }
  }, [hasData, responseData]);

  const extractedValue = useMemo(() => {
    if (!hasData || !extractPath.trim()) return undefined;
    return getNestedValue(responseData, extractPath.trim());
  }, [hasData, responseData, extractPath]);

  const extractedText = useMemo(() => {
    if (extractedValue === undefined) return '';
    if (typeof extractedValue === 'string') return extractedValue;
    try {
      return JSON.stringify(extractedValue, null, 2) ?? String(extractedValue);
    } catch {
      return String(extractedValue);
    }
  }, [extractedValue]);

  const detectedCandidates = useMemo(() => {
    if (!hasData) return [];
    return detectCandidatePaths(responseData);
  }, [hasData, responseData]);

  const responseLines = useMemo(() => (respInfo?.text !== undefined ? respInfo.text.split('\n') : []), [respInfo?.text]);
  const shownLines = useMemo(() => responseLines.slice(0, visibleLines), [responseLines, visibleLines]);
  const hiddenLineCount = responseLines.length - shownLines.length;
  const shownText = shownLines.join('\n');

  const responseHeadersList = useMemo(() => {
    if (!meta?.headers) return [];
    return Object.entries(meta.headers);
  }, [meta?.headers]);

  const canRenderRespMarkdown =
    respInfo?.kind === 'markdown' ||
    (respInfo?.kind === 'text' && looksLikeMarkdown(respInfo.text || '')) ||
    (typeof responseData?._combinedMessage === 'string' && looksLikeMarkdown(responseData._combinedMessage));

  const searchMatchCount = useMemo(() => {
    const q = respSearchQuery.trim().toLowerCase();
    if (!q || !respInfo?.text) return 0;
    const source = responseTab === 'raw' ? rawText : responseTab === 'extracted' ? extractedText : respInfo.text;
    if (!source) return 0;
    return source.toLowerCase().split(q).length - 1;
  }, [respSearchQuery, respInfo?.text, responseTab, rawText, extractedText]);

  const handleCopyResponse = async () => {
    const toCopy =
      responseTab === 'extracted'
        ? extractedText
        : responseTab === 'raw'
          ? rawText
          : respInfo?.text || rawText;
    if (!toCopy) return;
    try {
      await navigator.clipboard.writeText(toCopy);
      setCopiedResponse(true);
      setTimeout(() => setCopiedResponse(false), 1800);
    } catch { }
  };

  const handleDownloadResponse = () => {
    if (!hasData) return;
    if (respInfo?.src) {
      const a = document.createElement('a');
      a.href = respInfo.src;
      a.download = `response.${respInfo.extension || 'bin'}`;
      a.click();
      return;
    }
    const content =
      responseTab === 'extracted'
        ? extractedText
        : responseTab === 'raw'
          ? rawText
          : respInfo?.text || rawText;
    const ext = responseTab === 'raw' ? 'json' : respInfo?.extension || 'txt';
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const objUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = objUrl;
    a.download = `api-response.${ext}`;
    a.click();
    URL.revokeObjectURL(objUrl);
  };

  const handleMonacoBeforeMount = useCallback((monaco: any) => {
    try {
      monaco?.languages?.json?.jsonDefaults?.setDiagnosticsOptions({
        validate: false,
        allowComments: true,
        trailingCommas: 'ignore',
      });
      monaco.editor.defineTheme('api-fs-dark', {
        base: 'vs-dark',
        inherit: true,
        rules: [
          { token: 'string.key.json', foreground: '9cdcfe' },
          { token: 'string.value.json', foreground: 'ce9178' },
          { token: 'number.json', foreground: 'b5cea8' },
          { token: 'keyword.json', foreground: '569cd6' },
        ],
        colors: {
          'editor.background': '#0b1120',
          'editorGutter.background': '#0b1120',
          'editorLineNumber.foreground': '#475569',
          'editorLineNumber.activeForeground': '#94a3b8',
          'editor.lineHighlightBackground': '#1e293b44',
          'editorCursor.foreground': '#38bdf8',
        },
      });
      monaco.editor.defineTheme('api-fs-light', {
        base: 'vs',
        inherit: true,
        rules: [],
        colors: {
          'editor.background': '#ffffff',
          'editorGutter.background': '#ffffff',
          'editorLineNumber.foreground': '#94a3b8',
          'editorLineNumber.activeForeground': '#475569',
          'editor.lineHighlightBackground': '#f1f5f9',
        },
      });
    } catch { }
  }, []);

  const monacoOptions = useMemo(
    () => ({
      minimap: { enabled: false },
      lineNumbers: 'on' as const,
      scrollBeyondLastLine: false,
      fontSize: 12.5,
      lineHeight: 20,
      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
      tabSize: 2,
      wordWrap: (bodyWrap ? 'on' : 'off') as 'on' | 'off',
      automaticLayout: true,
      renderLineHighlight: 'line' as const,
      overviewRulerBorder: false,
      hideCursorInOverviewRuler: true,
      padding: { top: 10, bottom: 10 },
    }),
    [bodyWrap]
  );

  // Quick live preview while typing cURL in import sub-modal
  const liveCurlPreview = useMemo(() => {
    if (!curlInput.trim()) return null;
    try {
      const p = parseCurl(curlInput);
      return { valid: true, method: p.method, url: p.url, headersCount: p.headers.length, bodyType: p.body.type };
    } catch {
      return { valid: false as const };
    }
  }, [curlInput]);

  if (!isOpen || typeof document === 'undefined') return null;

  const activeParamsCount = params.filter((p) => p.enabled && p.key.trim()).length;
  const activeHeadersCount = headers.filter((h) => h.enabled && h.key.trim()).length;
  const activeVarsCount = variables.filter((v) => v.enabled !== false && v.key.trim()).length;
  const isTimeoutEmpty = timeoutVal.trim() === '';
  const parsedTimeoutNum = isTimeoutEmpty ? 0 : Number(timeoutVal);

  const requestTabs: Array<{ id: RequestTabKey; label: string; shortLabel?: string; icon: any; count?: number; badge?: string | null }> = [
    { id: 'params', label: 'Params', icon: ListFilter, count: activeParamsCount },
    { id: 'headers', label: 'Headers', icon: Tags, count: activeHeadersCount },
    { id: 'auth', label: 'Auth', icon: KeyRound, badge: auth.type !== 'none' ? auth.type.toUpperCase() : null },
    { id: 'body', label: 'Body', icon: Braces, badge: body.type !== 'none' ? body.type.toUpperCase() : null },
    { id: 'variables', label: 'Variables', shortLabel: 'Vars', icon: Variable, count: activeVarsCount },
    { id: 'config', label: 'Extract & Settings', shortLabel: 'Config', icon: Settings2, badge: extractPath.trim() ? 'EXT' : null },
  ];

  // Reusable Key-Value Editor (stacked cards on mobile < sm, sharp table on desktop sm+)
  const renderKeyValueSection = (
    items: KeyValueParam[],
    setItems: (next: KeyValueParam[], syncUrl?: boolean) => void,
    options: {
      emptyText: string;
      addLabel: string;
      syncUrl?: boolean;
      supportsFile?: boolean;
      keyPlaceholder?: string;
      valuePlaceholder?: string;
      commonKeys?: string[];
      enableHeaderAutocomplete?: boolean;
    }
  ) => {
    const getHeaderKeySuggestions = (q: string): AutocompleteOption[] =>
      getMatchingHeaderKeys(q).map((h) => ({
        value: h.key,
        subtitle: h.description,
        badge: h.values.length > 0 ? `${h.values.length}` : undefined,
      }));
    const getHeaderValueSuggestions = (headerKey: string, q: string): AutocompleteOption[] =>
      getMatchingHeaderValues(headerKey, q).map((v) => ({ value: v }));
    const addRow = (initialKey = '', initialVal = '') => {
      const next = [
        ...items,
        { id: Math.random().toString(36).substring(2, 9), enabled: true, key: initialKey, value: initialVal },
      ];
      setItems(next, options.syncUrl);
    };

    return (
      <div className="flex flex-col gap-3">
        {options.commonKeys && (
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => setShowQuickAddHeaders((p) => !p)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/70 px-2.5 py-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:border-blue-500/40 hover:text-blue-600 dark:hover:text-blue-400 transition-colors cursor-pointer"
                aria-expanded={showQuickAddHeaders}
              >
                <Plus size={11} className="text-blue-500" />
                <span>Quick Add Presets</span>
                <span className="rounded bg-slate-200/80 dark:bg-slate-800 px-1 py-px text-[9px] font-mono text-slate-500 dark:text-slate-400">
                  {options.commonKeys.length}
                </span>
                <ChevronDown
                  size={12}
                  className={`text-slate-400 transition-transform duration-150 ${showQuickAddHeaders ? 'rotate-180' : ''}`}
                />
              </button>
            </div>
            {showQuickAddHeaders && (
              <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-200/80 dark:border-slate-800/80 bg-slate-50/50 dark:bg-slate-900/40 p-2 animate-in fade-in slide-in-from-top-1 duration-150">
                {options.commonKeys.map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => addRow(k, '')}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2 py-0.5 text-[11px] font-mono text-slate-600 dark:text-slate-300 hover:border-blue-500/50 hover:text-blue-600 dark:hover:text-blue-400 transition-colors cursor-pointer"
                  >
                    <Plus size={10} />
                    {k}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {items.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-slate-200 dark:border-slate-800 py-10 text-center">
            <p className="text-xs text-slate-400">{options.emptyText}</p>
            <button
              type="button"
              onClick={() => addRow()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-500/10 px-3 py-1.5 text-xs font-semibold text-blue-600 dark:text-blue-400 hover:bg-blue-500/15 transition-colors cursor-pointer"
            >
              <Plus size={13} />
              {options.addLabel}
            </button>
          </div>
        ) : (
          <>
            {/* Desktop / Tablet Table */}
            <div className="hidden sm:block overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0c1220]">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-slate-50/90 dark:bg-slate-900/70 text-[11px] font-semibold text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="w-10 px-3 py-2 text-center">
                      <div className="flex justify-center">
                        <ModernCheckbox
                          checked={items.length > 0 && items.every((i) => i.enabled !== false)}
                          onChange={(checked: boolean) => {
                            const next = items.map((i) => ({ ...i, enabled: checked }));
                            setItems(next, options.syncUrl);
                          }}
                        />
                      </div>
                    </th>
                    <th className="px-2.5 py-2">Key</th>
                    <th className="px-2.5 py-2">Value</th>
                    <th className="px-2.5 py-2 w-1/4">Description</th>
                    <th className="w-9 px-2 py-2" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {items.map((item) => (
                    <tr key={item.id} className="group hover:bg-slate-50/70 dark:hover:bg-slate-900/30 transition-colors">
                      <td className="px-3 py-1.5 text-center">
                        <div className="flex justify-center">
                          <ModernCheckbox
                            checked={item.enabled !== false}
                            onChange={(checked: boolean) => {
                              const next = items.map((i) => (i.id === item.id ? { ...i, enabled: checked } : i));
                              setItems(next, options.syncUrl);
                            }}
                          />
                        </div>
                      </td>
                      <td className="px-2 py-1.5">
                        <div className="flex items-center gap-1">
                          {options.enableHeaderAutocomplete ? (
                            <AutocompleteInput
                              value={item.key}
                              onChange={(val) => {
                                const next = items.map((i) => (i.id === item.id ? { ...i, key: val } : i));
                                setItems(next, options.syncUrl);
                              }}
                              getSuggestions={getHeaderKeySuggestions}
                              placeholder={options.keyPlaceholder || 'Key'}
                              className="h-7 w-full rounded-md border border-transparent bg-transparent px-2 font-mono text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-blue-500/60 focus:bg-slate-50 dark:focus:bg-slate-900 outline-none"
                            />
                          ) : (
                            <input
                              type="text"
                              value={item.key}
                              onChange={(e) => {
                                const next = items.map((i) => (i.id === item.id ? { ...i, key: e.target.value } : i));
                                setItems(next, options.syncUrl);
                              }}
                              placeholder={options.keyPlaceholder || 'Key'}
                              className="h-7 w-full rounded-md border border-transparent bg-transparent px-2 font-mono text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-blue-500/60 focus:bg-slate-50 dark:focus:bg-slate-900 outline-none"
                            />
                          )}
                          {options.supportsFile && (
                            <button
                              type="button"
                              onClick={() => {
                                const next = items.map((i) =>
                                  i.id === item.id ? { ...i, type: i.type === 'file' ? ('text' as const) : ('file' as const) } : i
                                );
                                setItems(next);
                              }}
                              className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold border cursor-pointer ${
                                item.type === 'file'
                                  ? 'border-purple-500/40 bg-purple-500/10 text-purple-600 dark:text-purple-400'
                                  : 'border-slate-200 dark:border-slate-700 text-slate-500'
                              }`}
                              title="Toggle Text / File"
                            >
                              {item.type === 'file' ? 'File' : 'Text'}
                            </button>
                          )}
                        </div>
                      </td>
                      <td className="px-2 py-1.5">
                        {options.supportsFile && item.type === 'file' ? (
                          <label className="inline-flex h-7 items-center gap-1.5 rounded-md border border-dashed border-slate-300 dark:border-slate-700 px-2.5 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:border-blue-500 cursor-pointer max-w-full truncate">
                            <Upload size={11} className="shrink-0 text-blue-500" />
                            <span className="truncate">{item.fileName || 'Select file…'}</span>
                            <input
                              type="file"
                              className="hidden"
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                if (!file) return;
                                const reader = new FileReader();
                                reader.onload = () => {
                                  const next = items.map((i) =>
                                    i.id === item.id
                                      ? {
                                          ...i,
                                          fileName: file.name,
                                          fileSize: file.size,
                                          fileData: reader.result as string,
                                          value: file.name,
                                        }
                                      : i
                                  );
                                  setItems(next);
                                };
                                reader.readAsDataURL(file);
                              }}
                            />
                          </label>
                        ) : options.enableHeaderAutocomplete ? (
                          <AutocompleteInput
                            value={item.value}
                            onChange={(val) => {
                              const next = items.map((i) => (i.id === item.id ? { ...i, value: val } : i));
                              setItems(next, options.syncUrl);
                            }}
                            getSuggestions={(q) => getHeaderValueSuggestions(item.key, q)}
                            placeholder={options.valuePlaceholder || 'Value'}
                            className="h-7 w-full rounded-md border border-transparent bg-transparent px-2 font-mono text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-blue-500/60 focus:bg-slate-50 dark:focus:bg-slate-900 outline-none"
                          />
                        ) : (
                          <input
                            type="text"
                            value={item.value}
                            onChange={(e) => {
                              const next = items.map((i) => (i.id === item.id ? { ...i, value: e.target.value } : i));
                              setItems(next, options.syncUrl);
                            }}
                            placeholder={options.valuePlaceholder || 'Value'}
                            className="h-7 w-full rounded-md border border-transparent bg-transparent px-2 font-mono text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-blue-500/60 focus:bg-slate-50 dark:focus:bg-slate-900 outline-none"
                          />
                        )}
                      </td>
                      <td className="px-2 py-1.5">
                        <input
                          type="text"
                          value={item.description || ''}
                          onChange={(e) => {
                            const next = items.map((i) => (i.id === item.id ? { ...i, description: e.target.value } : i));
                            setItems(next);
                          }}
                          placeholder="Optional note"
                          className="h-7 w-full rounded-md border border-transparent bg-transparent px-2 text-xs text-slate-500 dark:text-slate-400 placeholder:text-slate-400/60 focus:border-blue-500/60 focus:bg-slate-50 dark:focus:bg-slate-900 outline-none"
                        />
                      </td>
                      <td className="px-2 py-1.5 text-center">
                        <button
                          type="button"
                          onClick={() => {
                            const next = items.filter((i) => i.id !== item.id);
                            setItems(next, options.syncUrl);
                          }}
                          className="inline-flex h-6 w-6 items-center justify-center rounded-md text-slate-400 hover:bg-rose-500/10 hover:text-rose-500 transition-colors cursor-pointer"
                          aria-label="Remove row"
                        >
                          <Trash2 size={13} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile Flush Hairline List (< sm) */}
            <div className="sm:hidden overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0c1220] divide-y divide-slate-200 dark:divide-slate-800">
              {items.map((item) => (
                <div key={item.id} className="flex flex-col">
                  {/* Key Row */}
                  <div className="flex items-center border-b border-slate-100 dark:border-slate-800/70 focus-within:bg-blue-500/[0.04] transition-colors">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center border-r border-slate-100 dark:border-slate-800/70 bg-slate-50/70 dark:bg-slate-900/40">
                      <ModernCheckbox
                        checked={item.enabled !== false}
                        onChange={(checked: boolean) => {
                          const next = items.map((i) => (i.id === item.id ? { ...i, enabled: checked } : i));
                          setItems(next, options.syncUrl);
                        }}
                      />
                    </div>
                    <span className="pl-2.5 pr-1.5 text-[10px] font-mono font-semibold uppercase tracking-wider text-slate-400 select-none shrink-0">
                      Key
                    </span>
                    {options.enableHeaderAutocomplete ? (
                      <AutocompleteInput
                        value={item.key}
                        onChange={(val) => {
                          const next = items.map((i) => (i.id === item.id ? { ...i, key: val } : i));
                          setItems(next, options.syncUrl);
                        }}
                        getSuggestions={getHeaderKeySuggestions}
                        placeholder={options.keyPlaceholder || 'key'}
                        className="h-9 flex-1 min-w-0 bg-transparent pr-2 font-mono text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400/70 outline-none"
                      />
                    ) : (
                      <input
                        type="text"
                        value={item.key}
                        onChange={(e) => {
                          const next = items.map((i) => (i.id === item.id ? { ...i, key: e.target.value } : i));
                          setItems(next, options.syncUrl);
                        }}
                        placeholder={options.keyPlaceholder || 'key'}
                        className="h-9 flex-1 min-w-0 bg-transparent pr-2 font-mono text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400/70 outline-none"
                      />
                    )}
                    {options.supportsFile && (
                      <button
                        type="button"
                        onClick={() => {
                          const next = items.map((i) =>
                            i.id === item.id ? { ...i, type: i.type === 'file' ? ('text' as const) : ('file' as const) } : i
                          );
                          setItems(next);
                        }}
                        className={`mr-1.5 h-6 shrink-0 rounded px-1.5 text-[10px] font-semibold border cursor-pointer ${
                          item.type === 'file'
                            ? 'border-purple-500/40 bg-purple-500/10 text-purple-600 dark:text-purple-400'
                            : 'border-slate-200 dark:border-slate-700 text-slate-500'
                        }`}
                      >
                        {item.type === 'file' ? 'File' : 'Text'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        const next = items.filter((i) => i.id !== item.id);
                        setItems(next, options.syncUrl);
                      }}
                      className="flex h-9 w-9 shrink-0 items-center justify-center border-l border-slate-100 dark:border-slate-800/70 text-slate-400 hover:bg-rose-500/10 hover:text-rose-500 transition-colors cursor-pointer"
                      aria-label="Remove row"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>

                  {/* Value Row */}
                  <div className="flex items-center focus-within:bg-blue-500/[0.04] transition-colors">
                    <div
                      className="flex h-9 w-9 shrink-0 items-center justify-center border-r border-slate-100 dark:border-slate-800/70 bg-slate-50/70 dark:bg-slate-900/40 font-mono text-[11px] text-slate-400 select-none"
                      aria-hidden="true"
                    >
                      =
                    </div>
                    <span className="pl-2.5 pr-1.5 text-[10px] font-mono font-semibold uppercase tracking-wider text-slate-400 select-none shrink-0">
                      Val
                    </span>
                    {options.supportsFile && item.type === 'file' ? (
                      <label className="inline-flex h-9 flex-1 min-w-0 items-center gap-1.5 pr-3 text-xs font-medium text-blue-600 dark:text-blue-400 cursor-pointer truncate">
                        <Upload size={12} className="shrink-0" />
                        <span className="truncate">{item.fileName || 'Tap to choose file…'}</span>
                        <input
                          type="file"
                          className="hidden"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (!file) return;
                            const reader = new FileReader();
                            reader.onload = () => {
                              const next = items.map((i) =>
                                i.id === item.id
                                  ? {
                                      ...i,
                                      fileName: file.name,
                                      fileSize: file.size,
                                      fileData: reader.result as string,
                                      value: file.name,
                                    }
                                  : i
                              );
                              setItems(next);
                            };
                            reader.readAsDataURL(file);
                          }}
                        />
                      </label>
                    ) : options.enableHeaderAutocomplete ? (
                      <AutocompleteInput
                        value={item.value}
                        onChange={(val) => {
                          const next = items.map((i) => (i.id === item.id ? { ...i, value: val } : i));
                          setItems(next, options.syncUrl);
                        }}
                        getSuggestions={(q) => getHeaderValueSuggestions(item.key, q)}
                        placeholder={options.valuePlaceholder || 'value'}
                        className="h-9 flex-1 min-w-0 bg-transparent pr-3 font-mono text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400/70 outline-none"
                      />
                    ) : (
                      <input
                        type="text"
                        value={item.value}
                        onChange={(e) => {
                          const next = items.map((i) => (i.id === item.id ? { ...i, value: e.target.value } : i));
                          setItems(next, options.syncUrl);
                        }}
                        placeholder={options.valuePlaceholder || 'value'}
                        className="h-9 flex-1 min-w-0 bg-transparent pr-3 font-mono text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400/70 outline-none"
                      />
                    )}
                  </div>
                </div>
              ))}
            </div>

            <div className="flex items-center justify-between pt-1">
              <button
                type="button"
                onClick={() => addRow()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-blue-600 dark:text-blue-400 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <Plus size={13} />
                {options.addLabel}
              </button>
              <button
                type="button"
                onClick={() => setItems([], options.syncUrl)}
                className="text-[11px] font-medium text-slate-400 hover:text-rose-500 transition-colors cursor-pointer"
              >
                Clear all
              </button>
            </div>
          </>
        )}
      </div>
    );
  };

  const renderRequestPane = () => (
    <div className="flex flex-col h-full min-h-0 bg-white dark:bg-[#0b1120]">
      {/* Sub-Tabs Strip */}
      <div
        className="flex shrink-0 items-center gap-0.5 border-b border-slate-200 dark:border-slate-800/90 bg-slate-50/70 dark:bg-[#090e1a] px-2.5 sm:px-4 overflow-x-auto no-scrollbar scrollbar-none"
        style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}
      >
        {requestTabs.map((tab) => {
          const Icon = tab.icon;
          const active = requestTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setRequestTab(tab.id)}
              className={`relative flex items-center gap-1.5 px-2.5 sm:px-3 py-2.5 text-xs font-semibold border-b-2 -mb-px whitespace-nowrap transition-colors cursor-pointer ${
                active
                  ? 'border-blue-600 text-blue-600 dark:border-blue-400 dark:text-blue-400'
                  : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <Icon size={13} className="shrink-0" />
              <span className="hidden sm:inline">{tab.label}</span>
              <span className="sm:hidden">{tab.shortLabel || tab.label}</span>
              {typeof tab.count === 'number' && tab.count > 0 && (
                <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-md bg-blue-500/15 px-1 text-[10px] font-bold text-blue-600 dark:text-blue-400">
                  {tab.count}
                </span>
              )}
              {tab.badge && (
                <span className="inline-flex items-center rounded bg-emerald-500/15 px-1.5 py-px text-[9px] font-bold uppercase text-emerald-600 dark:text-emerald-400">
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Tab Content */}
      <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar p-3 sm:p-4 select-text">
        {requestTab === 'params' &&
          renderKeyValueSection(
            params,
            (next, sync) => {
              setParams(next);
              if (sync) updateUrlWithParams(next);
            },
            {
              emptyText: 'No query parameters configured. Add parameters to append ?key=value to the URL.',
              addLabel: 'Add Parameter',
              syncUrl: true,
              keyPlaceholder: 'param_key',
              valuePlaceholder: 'value or {{var}}',
            }
          )}

        {requestTab === 'headers' &&
          renderKeyValueSection(
            headers,
            (next) => setHeaders(next),
            {
              emptyText: 'No custom HTTP headers yet. Add Authorization, Content-Type, or Accept.',
              addLabel: 'Add Header',
              keyPlaceholder: 'Header-Name',
              valuePlaceholder: 'Header value',
              commonKeys: COMMON_HEADERS,
              enableHeaderAutocomplete: true,
            }
          )}

        {requestTab === 'auth' && (
          <div className="flex flex-col gap-4 w-full">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300 mr-1">Type:</span>
              <div
                className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900 p-0.5 overflow-x-auto no-scrollbar max-w-full"
                style={{ scrollbarWidth: 'none' }}
              >
                {(['none', 'bearer', 'basic', 'apiKey'] as AuthType[]).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setAuth({ ...auth, type: t })}
                    className={`px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${
                      auth.type === t
                        ? 'bg-white dark:bg-slate-800 text-blue-600 dark:text-blue-400 shadow-xs'
                        : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                    }`}
                  >
                    {t === 'none' ? 'No Auth' : t === 'bearer' ? 'Bearer Token' : t === 'basic' ? 'Basic Auth' : 'API Key'}
                  </button>
                ))}
              </div>
            </div>

            {auth.type === 'none' && (
              <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-800 py-10 text-center text-xs text-slate-400">
                This request will be sent without authentication headers.
              </div>
            )}

            {auth.type === 'bearer' && (
              <div className="flex flex-col gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40 p-4">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-200">Bearer Token</label>
                <div className="relative">
                  <input
                    type={showToken ? 'text' : 'password'}
                    value={auth.bearerToken || ''}
                    onChange={(e) => setAuth({ ...auth, bearerToken: e.target.value })}
                    placeholder="eyJhbGciOiJIUzI1NiIs... or {{token}}"
                    className="h-9 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 pr-10 font-mono text-xs text-slate-900 dark:text-slate-100 outline-none focus:border-blue-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowToken((p) => !p)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                  >
                    {showToken ? <EyeOff size={14} /> : <Eye size={14} />}
                  </button>
                </div>
                <p className="text-[11px] text-slate-500">
                  Injected automatically as <code className="text-blue-600 dark:text-blue-400">Authorization: Bearer &lt;token&gt;</code>
                </p>
              </div>
            )}

            {auth.type === 'basic' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40 p-4">
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-200">Username</label>
                  <input
                    type="text"
                    value={auth.basicUsername || ''}
                    onChange={(e) => setAuth({ ...auth, basicUsername: e.target.value })}
                    placeholder="username"
                    className="h-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 font-mono text-xs outline-none focus:border-blue-500"
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-200">Password</label>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={auth.basicPassword || ''}
                      onChange={(e) => setAuth({ ...auth, basicPassword: e.target.value })}
                      placeholder="••••••••"
                      className="h-9 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 pr-9 font-mono text-xs outline-none focus:border-blue-500"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((p) => !p)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      {showPassword ? <EyeOff size={14} /> : <Eye size={14} />}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {auth.type === 'apiKey' && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40 p-4">
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-200">Key Name</label>
                  <input
                    type="text"
                    value={auth.apiKeyName || ''}
                    onChange={(e) => setAuth({ ...auth, apiKeyName: e.target.value })}
                    placeholder="X-API-Key"
                    className="h-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 font-mono text-xs outline-none focus:border-blue-500"
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-200">Key Value</label>
                  <input
                    type="text"
                    value={auth.apiKeyValue || ''}
                    onChange={(e) => setAuth({ ...auth, apiKeyValue: e.target.value })}
                    placeholder="secret_123 or {{apiKey}}"
                    className="h-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 font-mono text-xs outline-none focus:border-blue-500"
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-200">Add To</label>
                  <CustomSelect
                    value={auth.apiKeyLocation || 'header'}
                    onChange={(val) => setAuth({ ...auth, apiKeyLocation: val as 'header' | 'query' })}
                    options={[
                      { label: 'Header', value: 'header' },
                      { label: 'Query Params', value: 'query' },
                    ]}
                  />
                </div>
              </div>
            )}
          </div>
        )}

        {requestTab === 'body' && (
          <div className="flex flex-col gap-3 h-full">
            <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div
                className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900 p-0.5 overflow-x-auto no-scrollbar max-w-full"
                style={{ scrollbarWidth: 'none' }}
              >
                {(['none', 'json', 'x-www-form-urlencoded', 'formData', 'raw'] as BodyType[]).map((bt) => (
                  <button
                    key={bt}
                    type="button"
                    onClick={() => {
                      setBody({ ...body, type: bt });
                      if (bt !== 'none' && method === 'GET') setMethod('POST');
                    }}
                    className={`px-2.5 py-1 rounded-md text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${
                      body.type === bt
                        ? 'bg-white dark:bg-slate-800 text-blue-600 dark:text-blue-400 shadow-xs'
                        : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                    }`}
                  >
                    {bt === 'none'
                      ? 'None'
                      : bt === 'json'
                        ? 'JSON'
                        : bt === 'x-www-form-urlencoded'
                          ? 'Form URL'
                          : bt === 'formData'
                            ? 'Multipart'
                            : 'Raw'}
                  </button>
                ))}
              </div>
            </div>

            {method === 'GET' && body.type !== 'none' && (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300 shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <AlertCircle size={14} className="shrink-0 text-amber-500" />
                  <span className="truncate">GET requests ignore body payloads. Switch method to POST?</span>
                </div>
                <button
                  type="button"
                  onClick={() => setMethod('POST')}
                  className="shrink-0 rounded-lg bg-amber-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-amber-500 cursor-pointer"
                >
                  Use POST
                </button>
              </div>
            )}

            {body.type === 'none' && (
              <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-800 py-12 text-center text-xs text-slate-400">
                No request body payload. Select <strong>JSON</strong>, <strong>Multipart</strong>, or <strong>Raw</strong> above.
              </div>
            )}

            {body.type === 'json' && (
              <div
                className="flex flex-col flex-1 min-h-[260px] overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0b1120]"
                onDragOver={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  const files = Array.from(e.dataTransfer.files || []).filter((f) => f.type.startsWith('image/'));
                  if (files.length > 0) {
                    setDroppedImages(files);
                    setShowImageBase64Modal(true);
                  }
                }}
              >
                {/* JSON Editor Header */}
                <div className="flex items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-900/60 px-3 py-1.5 shrink-0">
                  <div className="flex items-center gap-2 min-w-0">
                    <FileJson size={14} className="text-emerald-500 shrink-0" />
                    <span className="font-mono text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                      application/json
                    </span>
                    {jsonSyntaxError ? (
                      <span className="truncate rounded bg-rose-500/10 px-1.5 py-0.5 text-[10px] font-mono text-rose-500 max-w-[140px]">
                        Syntax error
                      </span>
                    ) : (
                      <span className="rounded bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                        Valid
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setDroppedImages([]);
                        setShowImageBase64Modal(true);
                      }}
                      className="inline-flex h-7 items-center gap-1 rounded-md bg-purple-500/10 px-2 text-[11px] font-semibold text-purple-600 dark:text-purple-400 hover:bg-purple-500/20 transition-colors cursor-pointer"
                      title="Convert image to Base64 & insert"
                    >
                      <ImageIcon size={12} />
                      <span className="hidden xs:inline">Base64 Img</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setBodyWrap((p) => !p)}
                      className={`inline-flex h-7 w-7 items-center justify-center rounded-md transition-colors cursor-pointer ${
                        bodyWrap
                          ? 'bg-blue-500/15 text-blue-600 dark:text-blue-400'
                          : 'text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800'
                      }`}
                      title="Toggle Word Wrap"
                    >
                      <WrapText size={13} />
                    </button>
                    <button
                      type="button"
                      onClick={handlePrettifyJson}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:text-blue-500 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                      title="Format JSON (Preserves {{variables}})"
                    >
                      <PrettierIcon size={13} />
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        if (!body.rawJson) return;
                        await navigator.clipboard.writeText(body.rawJson);
                        setCopiedBody(true);
                        setTimeout(() => setCopiedBody(false), 1500);
                      }}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                      title="Copy JSON Body"
                    >
                      {copiedBody ? <Check size={13} className="text-emerald-500" /> : <Copy size={13} />}
                    </button>
                    <button
                      type="button"
                      onClick={() => validateJsonBody('{\n  \n}')}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:text-rose-500 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                      title="Reset JSON Body"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>

                {/* Monaco Code Canvas */}
                <div className="flex-1 min-h-[200px]">
                  <MonacoEditor
                    height="100%"
                    language="json"
                    theme={isDark ? 'api-fs-dark' : 'api-fs-light'}
                    value={body.rawJson || ''}
                    onChange={(val) => validateJsonBody(val || '')}
                    beforeMount={handleMonacoBeforeMount}
                    onMount={(editor) => {
                      monacoEditorRef.current = editor;
                      editor.onDidChangeCursorPosition((e: any) => setCursorPosition(e.position));
                    }}
                    options={monacoOptions}
                  />
                </div>

                {/* Variable quick-insert footer */}
                {variables.filter((v) => v.enabled !== false && v.key.trim()).length > 0 && (
                  <div
                    className="flex items-center gap-1.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 px-2.5 py-1.5 overflow-x-auto no-scrollbar shrink-0"
                    style={{ scrollbarWidth: 'none' }}
                  >
                    <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider shrink-0">Insert:</span>
                    {variables
                      .filter((v) => v.enabled !== false && v.key.trim())
                      .map((v) => (
                        <button
                          key={v.id}
                          type="button"
                          onClick={() => insertTextInBodyEditor(`{{${v.key.trim()}}}`)}
                          className="rounded-md bg-blue-500/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-blue-600 dark:text-blue-400 hover:bg-blue-500/20 whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          + {`{{${v.key.trim()}}}`}
                        </button>
                      ))}
                  </div>
                )}
              </div>
            )}

            {body.type === 'x-www-form-urlencoded' &&
              renderKeyValueSection(
                body.urlEncoded || [],
                (next) => setBody({ ...body, type: 'x-www-form-urlencoded', urlEncoded: next }),
                {
                  emptyText: 'No URL-encoded form fields yet.',
                  addLabel: 'Add Form Field',
                }
              )}

            {body.type === 'formData' &&
              renderKeyValueSection(
                body.formData || [],
                (next) => setBody({ ...body, type: 'formData', formData: next }),
                {
                  emptyText: 'No multipart form fields yet. Supports text and file uploads.',
                  addLabel: 'Add Field / File',
                  supportsFile: true,
                }
              )}

            {body.type === 'raw' && (
              <div className="flex flex-col flex-1 min-h-[240px] rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden bg-white dark:bg-[#090d16]">
                <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 px-3 py-1.5 text-[11px] font-mono text-slate-500">
                  <span>text/plain</span>
                  <span>{(body.rawText || '').length} chars</span>
                </div>
                <textarea
                  value={body.rawText || ''}
                  onChange={(e) => setBody({ ...body, type: 'raw', rawText: e.target.value })}
                  placeholder="Enter raw payload text…"
                  spellCheck={false}
                  className="flex-1 w-full resize-none bg-transparent p-3 font-mono text-xs text-slate-900 dark:text-slate-100 outline-none custom-scrollbar"
                />
              </div>
            )}
          </div>
        )}

        {requestTab === 'variables' && (
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 p-3">
              <div className="flex items-center gap-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-500/10 text-blue-600 dark:text-blue-400">
                  <Braces size={15} />
                </div>
                <div>
                  <div className="text-xs font-bold text-slate-800 dark:text-slate-100">Environment & Variables</div>
                  <div className="text-[11px] text-slate-500">Use <code className="text-blue-600 dark:text-blue-400">{`{{key}}`}</code> anywhere in URL, Headers, Auth, or Body</div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-semibold text-slate-500">Active scope:</span>
                <div className="min-w-[120px]">
                  <CustomSelect
                    value={activeVariableGroup}
                    onChange={(val) => setActiveVariableGroup(val)}
                    options={availableGroups.map((g) => ({ label: g, value: g }))}
                  />
                </div>
              </div>
            </div>

            {/* Filter & Add Variable */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar max-w-full" style={{ scrollbarWidth: 'none' }}>
                {availableGroups.map((grp) => (
                  <button
                    key={grp}
                    type="button"
                    onClick={() => setSelectedVarGroupFilter(grp)}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                      selectedVarGroupFilter === grp
                        ? 'bg-blue-600 text-white'
                        : 'bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800'
                    }`}
                  >
                    {grp}
                  </button>
                ))}
                {showAddGroupInput ? (
                  <form
                    className="inline-flex items-center gap-1"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const clean = newGroupName.trim();
                      if (clean) {
                        setVariables([
                          ...variables,
                          {
                            id: Math.random().toString(36).substring(2, 9),
                            enabled: true,
                            key: 'NEW_VAR',
                            value: '',
                            group: clean,
                          },
                        ]);
                        setSelectedVarGroupFilter(clean);
                        setActiveVariableGroup(clean);
                      }
                      setNewGroupName('');
                      setShowAddGroupInput(false);
                    }}
                  >
                    <input
                      autoFocus
                      value={newGroupName}
                      onChange={(e) => setNewGroupName(e.target.value)}
                      placeholder="Group name"
                      className="h-7 w-24 rounded-md border border-blue-500 bg-white dark:bg-slate-950 px-2 text-[11px] outline-none"
                    />
                    <button type="submit" className="rounded-md bg-blue-600 px-2 py-1 text-[10px] font-bold text-white cursor-pointer">
                      Add
                    </button>
                  </form>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowAddGroupInput(true)}
                    className="inline-flex items-center gap-1 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 px-2 py-1 text-[11px] font-medium text-slate-500 hover:text-blue-600 cursor-pointer"
                  >
                    <Folder size={11} />
                    <span>+ Group</span>
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2 ml-auto">
                <div className="relative">
                  <Search size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={variableSearch}
                    onChange={(e) => setVariableSearch(e.target.value)}
                    placeholder="Filter vars..."
                    className="h-7 w-32 sm:w-40 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 pl-7 pr-2 text-xs outline-none focus:border-blue-500"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const targetGroup = selectedVarGroupFilter === 'All' ? 'General' : selectedVarGroupFilter;
                    setVariables([
                      ...variables,
                      {
                        id: Math.random().toString(36).substring(2, 9),
                        enabled: true,
                        key: '',
                        value: '',
                        group: targetGroup,
                      },
                    ]);
                  }}
                  className="inline-flex h-7 items-center gap-1 rounded-lg bg-blue-600 px-2.5 text-xs font-semibold text-white hover:bg-blue-500 cursor-pointer"
                >
                  <Plus size={12} /> Add Var
                </button>
              </div>
            </div>

            {filteredVariables.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-800 py-8 text-center text-xs text-slate-400">
                No variables in this view. Click <strong>Add Var</strong> to create one.
              </div>
            ) : (
              <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0c1220] divide-y divide-slate-200 dark:divide-slate-800">
                {filteredVariables.map((v) => {
                  const revealed = !!showSecretMap[v.id];
                  return (
                    <div
                      key={v.id}
                      className="flex flex-col sm:flex-row sm:items-center"
                    >
                      <div className="flex items-center flex-1 min-w-0 border-b sm:border-b-0 sm:border-r border-slate-100 dark:border-slate-800/70 focus-within:bg-blue-500/[0.04]">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center border-r border-slate-100 dark:border-slate-800/70 bg-slate-50/70 dark:bg-slate-900/40">
                          <ModernCheckbox
                            checked={v.enabled !== false}
                            onChange={(checked: boolean) =>
                              setVariables(variables.map((item) => (item.id === v.id ? { ...item, enabled: checked } : item)))
                            }
                          />
                        </div>
                        <span className="sm:hidden pl-2.5 pr-1.5 text-[10px] font-mono font-semibold uppercase tracking-wider text-slate-400 select-none shrink-0">
                          Var
                        </span>
                        <input
                          type="text"
                          value={v.key}
                          onChange={(e) =>
                            setVariables(variables.map((item) => (item.id === v.id ? { ...item, key: e.target.value } : item)))
                          }
                          placeholder="VARIABLE_NAME"
                          className="h-9 flex-1 min-w-0 bg-transparent px-2 sm:px-3 font-mono text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400/70 outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => setVariables(variables.filter((item) => item.id !== v.id))}
                          className="sm:hidden flex h-9 w-9 shrink-0 items-center justify-center border-l border-slate-100 dark:border-slate-800/70 text-slate-400 hover:bg-rose-500/10 hover:text-rose-500 cursor-pointer"
                          title="Delete variable"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                      <div className="flex items-center flex-[1.3] min-w-0 focus-within:bg-blue-500/[0.04]">
                        <div className="sm:hidden flex h-9 w-9 shrink-0 items-center justify-center border-r border-slate-100 dark:border-slate-800/70 bg-slate-50/70 dark:bg-slate-900/40 font-mono text-[11px] text-slate-400 select-none">
                          =
                        </div>
                        <span className="sm:hidden pl-2.5 pr-1.5 text-[10px] font-mono font-semibold uppercase tracking-wider text-slate-400 select-none shrink-0">
                          Val
                        </span>
                        <div className="relative flex-1 min-w-0">
                          <input
                            type={v.isSecret && !revealed ? 'password' : 'text'}
                            value={v.value}
                            onChange={(e) =>
                              setVariables(variables.map((item) => (item.id === v.id ? { ...item, value: e.target.value } : item)))
                            }
                            placeholder="value"
                            className="h-9 w-full bg-transparent px-2 sm:px-3 pr-8 font-mono text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400/70 outline-none"
                          />
                          {v.isSecret && (
                            <button
                              type="button"
                              onClick={() => setShowSecretMap((m) => ({ ...m, [v.id]: !m[v.id] }))}
                              className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                            >
                              {revealed ? <EyeOff size={12} /> : <Eye size={12} />}
                            </button>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setVariables(variables.map((item) => (item.id === v.id ? { ...item, isSecret: !item.isSecret } : item)))
                          }
                          className={`h-9 w-8 shrink-0 inline-flex items-center justify-center border-l border-slate-100 dark:border-slate-800/70 cursor-pointer ${
                            v.isSecret
                              ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400'
                              : 'text-slate-400 hover:text-slate-600'
                          }`}
                          title={v.isSecret ? 'Secret enabled' : 'Mark as secret'}
                        >
                          {v.isSecret ? <Lock size={12} /> : <Unlock size={12} />}
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            if (!v.key.trim()) return;
                            await navigator.clipboard.writeText(`{{${v.key.trim()}}}`);
                            setCopiedVarKey(v.id);
                            setTimeout(() => setCopiedVarKey(null), 1500);
                          }}
                          className="h-9 w-8 shrink-0 inline-flex items-center justify-center border-l border-slate-100 dark:border-slate-800/70 text-slate-400 hover:text-blue-500 cursor-pointer"
                          title="Copy {{variable}}"
                        >
                          {copiedVarKey === v.id ? <Check size={12} className="text-emerald-500" /> : <Copy size={12} />}
                        </button>
                        <button
                          type="button"
                          onClick={() => setVariables(variables.filter((item) => item.id !== v.id))}
                          className="hidden sm:inline-flex h-9 w-9 shrink-0 items-center justify-center border-l border-slate-100 dark:border-slate-800/70 text-slate-400 hover:bg-rose-500/10 hover:text-rose-500 cursor-pointer"
                          title="Delete variable"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Upstream Chained Node Variables */}
            {availableNodeVars.length > 0 && (
              <div className="mt-2 flex flex-col gap-2 rounded-xl border border-cyan-500/25 bg-cyan-500/5 p-3">
                <div className="flex items-center gap-1.5 text-xs font-bold text-cyan-700 dark:text-cyan-300">
                  <Link2 size={14} />
                  <span>Available Chained Upstream Variables ({availableNodeVars.length})</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-48 overflow-y-auto custom-scrollbar">
                  {availableNodeVars.map((nv) => {
                    const token = `{{${nv.token}}}`;
                    return (
                      <button
                        key={nv.token}
                        type="button"
                        onClick={async () => {
                          await navigator.clipboard.writeText(token);
                          showToastBanner(`Copied ${token} to clipboard`);
                        }}
                        className="flex items-center justify-between gap-2 rounded-lg border border-cyan-500/20 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-left hover:border-cyan-500/50 transition-colors cursor-pointer"
                        title={`Click to copy ${token}`}
                      >
                        <span className="font-mono text-[11px] font-semibold text-slate-800 dark:text-slate-100 truncate">
                          {token}
                        </span>
                        <span className="font-mono text-[10px] text-slate-400 truncate max-w-[110px]">
                          = {nv.preview}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {requestTab === 'config' && (
          <div className="flex flex-col gap-4 w-full">
            {/* Compact Extensible AI / LLM Provider Preset */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 px-3.5 py-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-indigo-500/10 text-indigo-500">
                  <Sparkles size={14} />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-800 dark:text-slate-100">AI Provider Preset</div>
                  <div className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                    {AI_PROVIDER_PRESETS.find((p) => p.id === selectedAiProvider)?.description}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <div className="min-w-[150px] flex-1 sm:flex-initial">
                  <CustomSelect
                    value={selectedAiProvider}
                    onChange={(val) => setSelectedAiProvider(val)}
                    options={AI_PROVIDER_PRESETS.map((p) => ({
                      value: p.id,
                      label: p.label,
                      description: p.hostHint,
                    }))}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => applyAiProviderPreset(selectedAiProvider)}
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-indigo-500/30 bg-indigo-500/10 px-3 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:bg-indigo-500/20 active:scale-95 transition-all shrink-0 cursor-pointer"
                >
                  <Zap size={12} />
                  <span>Apply</span>
                </button>
              </div>
            </div>

            {/* Key Extraction */}
            <div className="flex flex-col gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/30 p-3.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Extract JSONPath / Key
                </label>
                {extractPath && (
                  <button
                    type="button"
                    onClick={() => setExtractPath('')}
                    className="text-[11px] font-medium text-rose-500 hover:underline cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>
              <input
                type="text"
                value={extractPath}
                onChange={(e) => setExtractPath(e.target.value)}
                placeholder="e.g. message.content or choices[0].message.content or data.items"
                className="h-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 font-mono text-xs outline-none focus:border-blue-500"
              />
              {detectedCandidates.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {detectedCandidates.map((c) => (
                    <button
                      key={c.path}
                      type="button"
                      onClick={() => setExtractPath(c.path)}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] font-mono cursor-pointer transition-colors ${
                        extractPath === c.path
                          ? 'border-indigo-500 bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 font-bold'
                          : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      <span>{c.path}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Streaming & Response Format */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="flex flex-col gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/30 p-3.5">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-200">Streaming Mode</label>
                <div className="grid grid-cols-3 gap-1.5">
                  {[
                    { val: false, label: 'Single' },
                    { val: true, label: 'Stream' },
                    { val: undefined, label: 'Auto' },
                  ].map((opt) => (
                    <button
                      key={String(opt.val)}
                      type="button"
                      onClick={() => setStreamEnabled(opt.val)}
                      className={`rounded-lg border py-1.5 text-xs font-semibold transition-all cursor-pointer ${
                        streamEnabled === opt.val
                          ? 'border-blue-500 bg-blue-500/10 text-blue-600 dark:text-blue-400'
                          : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-col gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/30 p-3.5">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-200">Response Format</label>
                <div className="grid grid-cols-4 gap-1.5">
                  {(['auto', 'markdown', 'json', 'text'] as const).map((fmt) => (
                    <button
                      key={fmt}
                      type="button"
                      onClick={() => setResponseFormat(fmt)}
                      className={`rounded-lg border py-1.5 text-[11px] font-semibold uppercase transition-all cursor-pointer ${
                        responseFormat === fmt
                          ? 'border-blue-500 bg-blue-500/10 text-blue-600 dark:text-blue-400'
                          : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {fmt}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Parse Type, Timeout, Canvas View */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="flex flex-col gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/30 p-3.5">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-200">Parse Response As</label>
                <div className="grid grid-cols-4 gap-1 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900 p-0.5">
                  {RESPONSE_TYPES.map((t) => (
                    <button
                      key={t.value}
                      type="button"
                      onClick={() => setResponseType(t.value)}
                      className={`rounded-md py-1 text-xs font-semibold transition-all cursor-pointer ${
                        responseType === t.value
                          ? 'bg-white dark:bg-slate-800 text-blue-600 dark:text-blue-400 shadow-xs'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-col gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/30 p-3.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-200">Timeout (ms)</label>
                  <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-slate-500">
                    {isTimeoutEmpty ? (
                      <>
                        <TimerOff size={11} /> No limit
                      </>
                    ) : (
                      <>
                        <Timer size={11} className="text-blue-500" /> {parsedTimeoutNum}ms
                      </>
                    )}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    min={100}
                    max={120000}
                    step={500}
                    value={timeoutVal}
                    onChange={(e) => setTimeoutVal(e.target.value)}
                    placeholder="Empty = ∞ No timeout"
                    className="h-8 flex-1 min-w-0 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 font-mono text-xs outline-none focus:border-blue-500"
                  />
                  {[
                    { label: '5s', val: '5000' },
                    { label: '30s', val: '30000' },
                    { label: '∞', val: '' },
                  ].map((p) => (
                    <button
                      key={p.label}
                      type="button"
                      onClick={() => setTimeoutVal(p.val)}
                      className={`h-8 px-2 rounded-lg border text-[11px] font-mono font-semibold cursor-pointer ${
                        timeoutVal === p.val
                          ? 'border-blue-500 bg-blue-500/10 text-blue-600 dark:text-blue-400'
                          : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-500'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/30 p-3.5">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-200">Canvas Node Output View</label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {RESPONSE_VIEWS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setView(opt.value)}
                    className={`flex flex-col items-start rounded-xl border p-2.5 text-left transition-all cursor-pointer ${
                      view === opt.value
                        ? 'border-blue-500/70 bg-blue-500/10'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 hover:border-slate-300'
                    }`}
                  >
                    <span className="text-xs font-bold text-slate-800 dark:text-slate-100">{opt.label}</span>
                    <span className="text-[10px] text-slate-500 mt-0.5 leading-snug">{opt.hint}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );

  const renderResponsePane = () => {
    const activeText =
      responseTab === 'raw'
        ? rawText
        : responseTab === 'extracted'
          ? extractedText
          : shownText;

    return (
      <div className="flex flex-col h-full min-h-0 bg-white dark:bg-[#0b1120]">
        {/* Response Status & Metrics Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800/90 bg-slate-50/70 dark:bg-[#090e1a] px-3 sm:px-4 py-2 shrink-0">
          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            <span className="text-xs font-bold text-slate-700 dark:text-slate-200 mr-1">Response</span>
            {isLoading && (
              <span className="inline-flex items-center gap-1.5 rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 font-mono text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                <Loader2 size={11} className="animate-spin" />
                <span>{(elapsedMs / 1000).toFixed(1)}s</span>
              </span>
            )}
            {meta?.status !== undefined && !isLoading && (
              <span className={`rounded-md border px-2 py-0.5 font-mono text-[11px] font-bold ${getStatusBadgeStyle(meta.status)}`}>
                {meta.status} {meta.statusText || ''}
              </span>
            )}
            {meta?.duration !== undefined && !isLoading && (
              <span className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2 py-0.5 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                <Zap size={10} className="text-amber-500" />
                <span>{meta.duration} ms</span>
              </span>
            )}
            {meta?.size !== undefined && meta.size > 0 && !isLoading && (
              <span className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2 py-0.5 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                <Box size={10} className="text-blue-500" />
                <span>{formatBytes(meta.size)}</span>
              </span>
            )}
            {useProxy && (
              <span className="rounded-md bg-orange-500/10 border border-orange-500/25 px-1.5 py-0.5 text-[10px] font-semibold text-orange-600 dark:text-orange-400">
                Proxied
              </span>
            )}
          </div>

          {/* Inspector Actions */}
          {(hasData || responseHeadersList.length > 0) && (
            <div className="flex items-center gap-1 shrink-0">
              {canRenderRespMarkdown && responseTab === 'pretty' && (
                <button
                  type="button"
                  onClick={() => setRespRenderMarkdown((p) => !p)}
                  className={`inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[11px] font-semibold cursor-pointer ${
                    respRenderMarkdown
                      ? 'border-purple-500/40 bg-purple-500/10 text-purple-600 dark:text-purple-400'
                      : 'border-slate-200 dark:border-slate-800 text-slate-500'
                  }`}
                  title="Toggle Markdown Preview"
                >
                  <Sparkles size={11} />
                  <span className="hidden sm:inline">MD</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setRespSearchOpen((p) => !p)}
                className={`inline-flex h-7 w-7 items-center justify-center rounded-md transition-colors cursor-pointer ${
                  respSearchOpen
                    ? 'bg-blue-500/15 text-blue-600 dark:text-blue-400'
                    : 'text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200'
                }`}
                title="Search in response"
              >
                <Search size={13} />
              </button>
              <button
                type="button"
                onClick={() => setRespWrap((p) => !p)}
                className={`inline-flex h-7 w-7 items-center justify-center rounded-md transition-colors cursor-pointer ${
                  respWrap
                    ? 'bg-blue-500/15 text-blue-600 dark:text-blue-400'
                    : 'text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200'
                }`}
                title={respWrap ? 'Word wrap: on' : 'Word wrap: off'}
              >
                <WrapText size={13} />
              </button>
              <button
                type="button"
                onClick={handleCopyResponse}
                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200 transition-colors cursor-pointer"
                title="Copy response"
              >
                {copiedResponse ? <Check size={13} className="text-emerald-500" /> : <Copy size={13} />}
              </button>
              <button
                type="button"
                onClick={handleDownloadResponse}
                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200 transition-colors cursor-pointer"
                title="Download response"
              >
                <Download size={13} />
              </button>
              {hasData && (
                <button
                  type="button"
                  onClick={onClearData}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-rose-500/10 hover:text-rose-500 transition-colors cursor-pointer"
                  title="Clear response data"
                >
                  <Trash2 size={13} />
                </button>
              )}
            </div>
          )}
        </div>

        {/* Sub-Tabs for Response Inspector */}
        {(hasData || responseHeadersList.length > 0) && !error && (
          <div className="flex items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800/90 px-3 sm:px-4 bg-white dark:bg-[#0b1120] shrink-0">
            <div className="flex items-center gap-1 overflow-x-auto no-scrollbar" style={{ scrollbarWidth: 'none' }}>
              {[
                { id: 'pretty' as const, label: 'Pretty', icon: respInfo?.icon || FileJson },
                { id: 'raw' as const, label: 'Raw', icon: FileText },
                ...(extractPath.trim() ? [{ id: 'extracted' as const, label: 'Extracted', icon: Sparkles }] : []),
                { id: 'headers' as const, label: 'Headers', icon: ListOrdered, count: responseHeadersList.length },
              ].map((rt) => {
                const RIcon = rt.icon;
                const active = responseTab === rt.id;
                return (
                  <button
                    key={rt.id}
                    type="button"
                    onClick={() => setResponseTab(rt.id)}
                    className={`flex items-center gap-1.5 px-2.5 py-2 text-xs font-semibold border-b-2 -mb-px whitespace-nowrap transition-colors cursor-pointer ${
                      active
                        ? 'border-blue-600 text-blue-600 dark:border-blue-400 dark:text-blue-400'
                        : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                    }`}
                  >
                    <RIcon size={12} />
                    <span>{rt.label}</span>
                    {typeof rt.count === 'number' && rt.count > 0 && (
                      <span className="inline-flex h-4 min-w-4 items-center justify-center rounded bg-slate-200/80 dark:bg-slate-800 px-1 text-[10px] font-bold text-slate-600 dark:text-slate-300">
                        {rt.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Optional Search Strip inside Response */}
        {respSearchOpen && hasData && (
          <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 px-3 py-1.5 shrink-0">
            <Search size={13} className="text-slate-400 shrink-0" />
            <input
              autoFocus
              type="text"
              value={respSearchQuery}
              onChange={(e) => setRespSearchQuery(e.target.value)}
              placeholder="Find text or key in response…"
              className="h-7 flex-1 min-w-0 bg-transparent font-mono text-xs text-slate-900 dark:text-slate-100 outline-none"
            />
            {respSearchQuery && (
              <span className="font-mono text-[11px] text-slate-500 shrink-0">
                {searchMatchCount} {searchMatchCount === 1 ? 'match' : 'matches'}
              </span>
            )}
            <button
              type="button"
              onClick={() => {
                setRespSearchQuery('');
                setRespSearchOpen(false);
              }}
              className="p-1 text-slate-400 hover:text-slate-600 cursor-pointer"
            >
              <X size={13} />
            </button>
          </div>
        )}

        {/* Response Body Content */}
        <div className="flex-1 min-h-0 overflow-auto custom-scrollbar select-text relative">
          {/* Loading state (only full overlay if not currently showing live streaming chunks) */}
          {isLoading && !responseData?._isStreaming && (
            <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
              <div className="relative flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-500/10 text-blue-500 border border-blue-500/20">
                <Loader2 size={24} className="animate-spin" />
              </div>
              <div>
                <div className="text-sm font-semibold text-slate-800 dark:text-slate-100">Sending {method} Request…</div>
                <div className="mt-1 font-mono text-xs text-slate-500 truncate max-w-[320px] sm:max-w-[440px]">
                  {resolvedUrl || url}
                </div>
              </div>
              <button
                type="button"
                onClick={onAbort}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-500/20 cursor-pointer"
              >
                <Square size={11} className="fill-current" />
                <span>Cancel Request</span>
              </button>
            </div>
          )}

          {/* Error Diagnostics State */}
          {!isLoading && error && (
            <div className="flex flex-col gap-3 p-4 sm:p-5 w-full">
              <div className="flex items-start gap-3 rounded-xl border border-rose-500/30 bg-rose-500/5 dark:bg-rose-500/10 p-4">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-rose-500/15 text-rose-500">
                  <AlertCircle size={18} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold text-rose-600 dark:text-rose-400">{error.type}</span>
                    {error.code && (
                      <span className="rounded-md border border-rose-500/25 bg-rose-500/10 px-1.5 py-0.5 font-mono text-[10px] font-bold text-rose-600 dark:text-rose-400">
                        {error.code}
                      </span>
                    )}
                  </div>
                  <p className="mt-2 whitespace-pre-wrap text-xs leading-relaxed text-slate-700 dark:text-slate-200">
                    {error.userMessage}
                  </p>
                </div>
              </div>

              {/* Actionable resolution buttons */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => triggerSend(isLocalEndpoint ? false : error.requestInfo.proxyUsed)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-blue-600 px-3 text-xs font-semibold text-white hover:bg-blue-500 cursor-pointer"
                >
                  <RefreshCw size={13} />
                  <span>Retry Request</span>
                </button>
                {!isLocalEndpoint && !error.requestInfo.proxyUsed && (
                  <button
                    type="button"
                    onClick={() => triggerSend(true)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <Shield size={13} className="text-orange-500" />
                    <span>Retry via Proxy</span>
                  </button>
                )}
                {(error.code === '405' || meta?.status === 405) && (
                  <button
                    type="button"
                    onClick={() => {
                      setMethod(suggestedMethod);
                      const nextCfg = { ...buildDraftConfig(), method: suggestedMethod };
                      onSyncDraft(url.trim(), nextCfg);
                      onSendRequest(error.requestInfo.proxyUsed, nextCfg, url.trim());
                    }}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-amber-600 px-3 text-xs font-semibold text-white hover:bg-amber-500 cursor-pointer"
                  >
                    Switch to {suggestedMethod} & Retry
                  </button>
                )}
                {isLocalEndpoint && (url.toLowerCase().startsWith('https://') || url.includes(':11343')) && (
                  <button
                    type="button"
                    onClick={() => {
                      setUrl(suggestedFixedUrl);
                      const nextCfg = buildDraftConfig();
                      onSyncDraft(suggestedFixedUrl, nextCfg);
                      onSendRequest(false, nextCfg, suggestedFixedUrl);
                    }}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-amber-600 px-3 text-xs font-semibold text-white hover:bg-amber-500 cursor-pointer"
                  >
                    Fix URL & Retry
                  </button>
                )}
              </div>

              {isLocalEndpoint && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      const isWin = typeof navigator !== 'undefined' && /Win/i.test(navigator.userAgent);
                      const cmd = isWin ? `$env:OLLAMA_ORIGINS="*"; ollama serve` : `OLLAMA_ORIGINS="*" ollama serve`;
                      navigator.clipboard.writeText(cmd);
                      setCopiedHint('Ollama CORS command copied!');
                      setTimeout(() => setCopiedHint(null), 2500);
                    }}
                    className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-purple-500/30 bg-purple-500/10 px-2.5 text-[11px] font-semibold text-purple-600 dark:text-purple-400 cursor-pointer"
                  >
                    <Copy size={11} /> Copy Ollama CORS Command
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText('cloudflared tunnel --url http://localhost:11434 --http-host-header="localhost:11434"');
                      setCopiedHint('Cloudflare Tunnel command copied!');
                      setTimeout(() => setCopiedHint(null), 2500);
                    }}
                    className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-blue-500/30 bg-blue-500/10 px-2.5 text-[11px] font-semibold text-blue-600 dark:text-blue-400 cursor-pointer"
                  >
                    <Copy size={11} /> Copy Tunnel Command
                  </button>
                  {copiedHint && <span className="text-[11px] font-semibold text-emerald-500">✓ {copiedHint}</span>}
                </div>
              )}

              <div>
                <button
                  type="button"
                  onClick={() => setShowDiagStack((p) => !p)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                >
                  {showDiagStack ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                  <span>Technical Diagnostics</span>
                </button>
                {showDiagStack && (
                  <div className="mt-2 rounded-xl border border-slate-800 bg-slate-950 p-3 font-mono text-[11px] text-slate-300 space-y-2 break-all">
                    <div><span className="text-blue-400 font-semibold">URL:</span> {error.requestInfo.url}</div>
                    <div><span className="text-blue-400 font-semibold">Method:</span> {error.requestInfo.method}</div>
                    <div><span className="text-blue-400 font-semibold">Proxy:</span> {error.requestInfo.proxyUsed ? 'Yes' : 'No'}</div>
                    <div><span className="text-blue-400 font-semibold">Message:</span> {error.message}</div>
                    {error.details && (
                      <div className="whitespace-pre-wrap text-[10px] text-slate-400 pt-1 border-t border-slate-800">{error.details}</div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Empty state */}
          {!isLoading && !error && !hasData && (
            <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 text-slate-400">
                <Send size={20} />
              </div>
              <div className="space-y-1 max-w-xs">
                <div className="text-sm font-bold text-slate-800 dark:text-slate-100">Ready to Send Request</div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Configure URL, headers, auth, or body and press <strong>Send</strong> to inspect status, timing, headers, and formatted response.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={!url.trim()}
                  onClick={() => triggerSend()}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-40 cursor-pointer"
                >
                  <Play size={12} className="fill-current" />
                  <span>Send Request</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowFreeApiModal(true)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-indigo-500/30 bg-indigo-500/10 px-3 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:bg-indigo-500/15 cursor-pointer"
                >
                  <ExploreCompassIcon size={14} />
                  <span>Explore Free APIs</span>
                </button>
              </div>
            </div>
          )}

          {/* Loaded / Streaming Response Content */}
          {hasData && !error && (!isLoading || responseData?._isStreaming) && (
            <>
              {responseTab === 'headers' && (
                <div className="p-3 sm:p-4">
                  {responseHeadersList.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-800 py-10 text-center text-xs text-slate-400">
                      No readable HTTP response headers exposed (CORS-safelisted only).
                    </div>
                  ) : (
                    <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800">
                      <table className="w-full text-left text-xs border-collapse">
                        <thead className="bg-slate-50 dark:bg-slate-900/70 text-[11px] font-semibold text-slate-500 border-b border-slate-200 dark:border-slate-800">
                          <tr>
                            <th className="px-3 py-2 w-1/3">Header</th>
                            <th className="px-3 py-2">Value</th>
                            <th className="w-9 px-2 py-2" />
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 font-mono">
                          {responseHeadersList.map(([hk, hv]) => (
                            <tr key={hk} className="hover:bg-slate-50/70 dark:hover:bg-slate-900/30">
                              <td className="px-3 py-2 font-semibold text-slate-700 dark:text-slate-200 break-all">{hk}</td>
                              <td className="px-3 py-2 text-slate-600 dark:text-slate-300 break-all">{hv}</td>
                              <td className="px-2 py-2 text-center">
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await navigator.clipboard.writeText(hv);
                                    setCopiedHeaderKey(hk);
                                    setTimeout(() => setCopiedHeaderKey(null), 1500);
                                  }}
                                  className="inline-flex h-6 w-6 items-center justify-center rounded text-slate-400 hover:text-blue-500 cursor-pointer"
                                >
                                  {copiedHeaderKey === hk ? <Check size={12} className="text-emerald-500" /> : <Copy size={12} />}
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {responseTab === 'extracted' && (
                <div className="p-4">
                  <div className="mb-2 flex items-center justify-between text-xs text-slate-500">
                    <span className="font-mono">Path: <strong className="text-indigo-600 dark:text-indigo-400">{extractPath}</strong></span>
                  </div>
                  {extractedValue === undefined ? (
                    <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-700 dark:text-amber-300">
                      Path <code>{extractPath}</code> was not found in this response.
                    </div>
                  ) : looksLikeMarkdown(extractedText) ? (
                    <div className="prose prose-sm dark:prose-invert max-w-none rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-900/30 p-4">
                      <ReactMarkdown remarkPlugins={[remarkGfm, remarkMath]} rehypePlugins={[rehypeRaw, rehypeKatex]}>
                        {extractedText}
                      </ReactMarkdown>
                    </div>
                  ) : (
                    <pre className={`rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950 p-4 font-mono text-xs text-slate-800 dark:text-slate-200 ${respWrap ? 'whitespace-pre-wrap break-words' : 'whitespace-pre overflow-x-auto'}`}>
                      {extractedText}
                    </pre>
                  )}
                </div>
              )}

              {responseTab === 'raw' && (
                <pre className={`p-3 sm:p-4 font-mono text-xs leading-[1.6] text-slate-700 dark:text-slate-200 ${respWrap ? 'whitespace-pre-wrap break-words' : 'whitespace-pre'}`}>
                  {rawText || <span className="italic text-slate-400">Empty response</span>}
                </pre>
              )}

              {responseTab === 'pretty' && respInfo && (
                <>
                  {respInfo.kind === 'image' && respInfo.src ? (
                    <div className="flex h-full items-center justify-center bg-[repeating-conic-gradient(rgba(148,163,184,0.12)_0%_25%,transparent_0%_50%)] bg-[length:16px_16px] p-4">
                      <img src={respInfo.src} alt="API Response" className="max-h-full max-w-full rounded-lg object-contain shadow-md" />
                    </div>
                  ) : respInfo.kind === 'video' && respInfo.src ? (
                    <div className="flex h-full items-center justify-center bg-black p-4">
                      <video src={respInfo.src} controls className="max-h-full max-w-full rounded-lg" />
                    </div>
                  ) : respInfo.kind === 'audio' && respInfo.src ? (
                    <div className="flex h-full flex-col items-center justify-center gap-3 p-6">
                      <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-amber-500/15 text-amber-500">
                        <Music size={22} />
                      </div>
                      <audio src={respInfo.src} controls className="w-full max-w-lg" />
                    </div>
                  ) : respInfo.kind === 'pdf' && respInfo.src ? (
                    <iframe src={respInfo.src} title="PDF Response" className="h-full w-full border-0 bg-white" />
                  ) : respInfo.kind === 'binary' || respInfo.kind === 'model' ? (
                    <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
                      <Box size={28} className="text-slate-400" />
                      <div className="text-sm font-semibold text-slate-700 dark:text-slate-200">{respInfo.label}</div>
                      <div className="text-xs text-slate-500">{[respInfo.mimeType, formatBytes(respInfo.size)].filter(Boolean).join(' · ')}</div>
                    </div>
                  ) : canRenderRespMarkdown && respRenderMarkdown ? (
                    <div className="prose prose-sm dark:prose-invert max-w-none p-4 sm:p-6">
                      <ReactMarkdown remarkPlugins={[remarkGfm, remarkMath]} rehypePlugins={[rehypeRaw, rehypeKatex]}>
                        {(typeof responseData?._combinedMessage === 'string' ? responseData._combinedMessage : shownText) || ''}
                      </ReactMarkdown>
                    </div>
                  ) : respInfo.kind === 'json' ? (
                    <div>
                      <Highlight theme={isDark ? themes.vsDark : themes.github} code={activeText || ''} language="json">
                        {({ tokens, getLineProps, getTokenProps }) => (
                          <pre className={`py-2 font-mono text-xs leading-[1.6] ${respWrap ? 'w-full' : 'min-w-max'}`}>
                            {tokens.map((line, idx) => {
                              const lineStr = line.map((t) => t.content).join('');
                              const q = respSearchQuery.trim().toLowerCase();
                              const isMatch = q.length > 0 && lineStr.toLowerCase().includes(q);
                              return (
                                <div
                                  key={idx}
                                  {...getLineProps({ line })}
                                  className={`flex px-3 sm:px-4 ${isMatch ? 'bg-amber-500/15 dark:bg-amber-400/15' : 'hover:bg-slate-500/5'}`}
                                >
                                  <span className="mr-3 inline-block w-9 shrink-0 select-none text-right text-slate-400/70 dark:text-slate-600">
                                    {idx + 1}
                                  </span>
                                  <span className={respWrap ? 'min-w-0 flex-1 whitespace-pre-wrap break-all' : ''}>
                                    {line.map((token, key) => (
                                      <span key={key} {...getTokenProps({ token })} />
                                    ))}
                                  </span>
                                </div>
                              );
                            })}
                          </pre>
                        )}
                      </Highlight>
                      {hiddenLineCount > 0 && (
                        <div className="sticky left-0 bottom-0 flex items-center justify-center gap-2 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-500">
                          <span>{hiddenLineCount.toLocaleString()} more lines</span>
                          <button
                            type="button"
                            onClick={() => setVisibleLines((n) => n + LINES_PER_PAGE)}
                            className="rounded-md px-2 py-0.5 font-semibold text-blue-600 dark:text-blue-400 hover:bg-blue-500/10 cursor-pointer"
                          >
                            Show more
                          </button>
                          <button
                            type="button"
                            onClick={() => setVisibleLines(responseLines.length)}
                            className="rounded-md px-2 py-0.5 font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-500/10 cursor-pointer"
                          >
                            Show all
                          </button>
                        </div>
                      )}
                    </div>
                  ) : (
                    <pre className={`p-3 sm:p-4 font-mono text-xs leading-[1.6] text-slate-700 dark:text-slate-200 ${respWrap ? 'whitespace-pre-wrap break-words' : 'whitespace-pre'}`}>
                      {shownText || <span className="italic text-slate-400">Empty response</span>}
                    </pre>
                  )}
                </>
              )}
            </>
          )}
        </div>
      </div>
    );
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Fullscreen API Client"
      className="fixed inset-0 z-[10000] flex flex-col w-screen h-[100dvh] overflow-hidden bg-slate-50 text-slate-900 dark:bg-[#080c14] dark:text-slate-100 select-none animate-in fade-in duration-150"
      onMouseDown={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
    >
      {/* Top Workbench Toolbar */}
      <header className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800/90 bg-white/95 dark:bg-[#0b1120]/95 backdrop-blur-md px-3 sm:px-4 py-2 pt-[max(0.5rem,env(safe-area-inset-top))]">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-500/10 border border-blue-500/20 text-blue-600 dark:text-blue-400">
            {isLoading ? <Loader2 size={16} className="animate-spin" /> : <Globe size={16} />}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-sm font-bold tracking-tight text-slate-900 dark:text-slate-100 truncate">
                API Client
              </span>
              {activeVariableGroup !== 'All' && (
                <span className="hidden xs:inline-flex items-center rounded-md border border-blue-500/25 bg-blue-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-blue-600 dark:text-blue-400">
                  {activeVariableGroup}
                </span>
              )}
            </div>
            <div className="hidden sm:block truncate font-mono text-[10.5px] text-slate-400 dark:text-slate-500 max-w-[320px]" title={path}>
              {path.replace(/^root\.?/, '') || 'root'}
            </div>
          </div>
        </div>

        {/* Right Header Controls */}
        <div className="flex items-center gap-1.5 shrink-0">
          {/* Desktop Response Dock Switcher (Left / Bottom-Middle / Right, click active to hide) */}
          <div className="hidden lg:inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100/80 dark:bg-slate-900 p-0.5 mr-1">
            {[
              { id: 'left' as const, icon: PanelLeft, title: responseDock === 'left' ? 'Hide Response panel' : 'Dock Response on Left' },
              { id: 'bottom' as const, icon: PanelBottom, title: responseDock === 'bottom' ? 'Hide Response panel' : 'Dock Response at Bottom (Middle)' },
              { id: 'right' as const, icon: PanelRight, title: responseDock === 'right' ? 'Hide Response panel' : 'Dock Response on Right' },
            ].map((l) => {
              const LIcon = l.icon;
              const active = responseDock === l.id;
              return (
                <button
                  key={l.id}
                  type="button"
                  onClick={() => toggleResponseDock(l.id)}
                  title={l.title}
                  aria-pressed={active}
                  className={`inline-flex h-7 w-7 items-center justify-center rounded-md transition-all cursor-pointer ${
                    active
                      ? 'bg-white dark:bg-slate-800 text-blue-600 dark:text-blue-400 shadow-xs'
                      : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  <LIcon size={14} />
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setShowFreeApiModal(true)}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-indigo-200 dark:border-indigo-800/60 bg-indigo-50/70 dark:bg-indigo-950/40 px-2.5 text-xs font-semibold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 transition-colors cursor-pointer"
            title="Explore Free APIs"
          >
            <ExploreCompassIcon size={14} />
            <span className="hidden sm:inline">Free APIs</span>
          </button>

          <button
            type="button"
            onClick={() => setShowCurlModal(true)}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            title="Import cURL"
          >
            <Terminal size={13} className="text-blue-500" />
            <span className="hidden sm:inline">Import cURL</span>
          </button>

          <button
            type="button"
            onClick={handleCopyCurl}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            title="Copy as cURL"
          >
            {copiedCurl ? <Check size={13} className="text-emerald-500" /> : <Copy size={13} />}
            <span className="hidden md:inline">{copiedCurl ? 'Copied!' : 'Copy cURL'}</span>
          </button>

          <button
            type="button"
            onClick={handleClose}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100/80 dark:bg-slate-800/80 px-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors cursor-pointer"
            title="Exit Fullscreen (Esc)"
            aria-label="Exit Fullscreen"
          >
            <Minimize2 size={14} />
            <span className="hidden sm:inline">Exit</span>
          </button>
        </div>
      </header>

      {/* Notification Banner */}
      {banner && (
        <div
          className={`flex shrink-0 items-center justify-between px-4 py-1.5 text-xs font-medium border-b animate-in slide-in-from-top-1 ${
            banner.tone === 'error'
              ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20'
              : 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20'
          }`}
        >
          <span className="flex items-center gap-1.5 truncate">
            {banner.tone === 'error' ? <AlertCircle size={13} /> : <Sparkles size={13} />}
            <span className="truncate">{banner.text}</span>
          </span>
          <button type="button" onClick={() => setBanner(null)} className="p-0.5 hover:opacity-75 cursor-pointer">
            <X size={13} />
          </button>
        </div>
      )}

      {/* Primary Method + URL + Send Command Bar */}
      <div className="flex flex-col gap-2 border-b border-slate-200 dark:border-slate-800/90 bg-slate-50/90 dark:bg-[#090e1a] px-3 sm:px-4 py-2.5 shrink-0">
        <div className="flex items-center gap-1.5 sm:gap-2">
          {/* Method Select */}
          <div className="shrink-0 w-[82px] sm:w-[106px]">
            <CustomSelect
              value={method}
              onChange={(val) => setMethod(val)}
              options={METHOD_SELECT_OPTIONS}
              renderTrigger={({ ref, isOpen: openMenu, props }) => (
                <button
                  ref={ref}
                  type="button"
                  {...props}
                  onClick={(e) => {
                    e.stopPropagation();
                    props.onClick?.(e);
                  }}
                  className={`flex h-9 w-full items-center justify-between gap-1 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f172a] px-2.5 font-mono text-xs font-bold outline-none transition-all cursor-pointer ${
                    METHOD_COLORS[method]?.text || 'text-slate-700'
                  } ${openMenu ? 'ring-2 ring-blue-500/25 border-blue-500' : 'hover:border-slate-300 dark:hover:border-slate-700'}`}
                >
                  <span className="truncate">{method}</span>
                  <ChevronDown size={12} className={`text-slate-400 shrink-0 transition-transform ${openMenu ? 'rotate-180' : ''}`} />
                </button>
              )}
            />
          </div>

          {/* URL Input */}
          <div className="relative flex-1 min-w-0">
            <Link2 size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={url}
              onChange={(e) => handleUrlInputChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && url.trim()) triggerSend();
              }}
              placeholder="https://api.example.com/v1/resource (or paste cURL)"
              spellCheck={false}
              className="h-9 w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f172a] pl-8 pr-14 font-mono text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 select-text"
            />
            <div className="absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center gap-0.5">
              {availableNodeVars.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowChainedDropdown((p) => !p)}
                  className={`p-1 rounded-md cursor-pointer transition-colors ${
                    showChainedDropdown
                      ? 'bg-cyan-500/20 text-cyan-600 dark:text-cyan-400'
                      : 'text-slate-400 hover:text-cyan-500 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                  title="Insert chained node variable"
                >
                  <Link2 size={13} />
                </button>
              )}
              {url && (
                <button
                  type="button"
                  onClick={() => handleUrlInputChange('')}
                  className="p-1 rounded-md text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                  title="Clear URL"
                >
                  <X size={13} />
                </button>
              )}
            </div>

            {showChainedDropdown && (
              <div className="absolute left-0 top-full mt-1.5 z-50 w-full max-w-md rounded-xl border border-cyan-500/30 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
                <div className="flex items-center justify-between px-3 py-2 bg-cyan-500/5 border-b border-cyan-500/15 text-xs font-bold text-cyan-700 dark:text-cyan-300">
                  <span className="flex items-center gap-1.5"><Link2 size={13} /> Insert Chained Variable</span>
                  <button type="button" onClick={() => setShowChainedDropdown(false)} className="cursor-pointer"><X size={13} /></button>
                </div>
                <div className="max-h-56 overflow-y-auto p-1.5 flex flex-col gap-1">
                  {availableNodeVars.map((v) => {
                    const tokenStr = `{{${v.token}}}`;
                    return (
                      <button
                        key={v.token}
                        type="button"
                        onClick={() => {
                          setUrl((prev) => (prev ? `${prev.replace(/\/+$/, '')}/${tokenStr}` : tokenStr));
                          setShowChainedDropdown(false);
                        }}
                        className="flex items-center justify-between gap-2 rounded-lg p-1.5 text-left hover:bg-cyan-500/10 cursor-pointer"
                      >
                        <span className="font-mono text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">{tokenStr}</span>
                        <span className="font-mono text-[10px] text-slate-400 truncate max-w-[120px]">= {v.preview}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Direct / Proxy Toggle */}
          <button
            type="button"
            onClick={() => setForceProxyMode((p) => !p)}
            disabled={isLocalEndpoint}
            className={`inline-flex h-9 w-9 sm:w-auto sm:px-2.5 items-center justify-center gap-1.5 rounded-lg border text-xs font-semibold transition-all shrink-0 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
              forceProxyMode && !isLocalEndpoint
                ? 'border-orange-500/40 bg-orange-500/10 text-orange-600 dark:text-orange-400'
                : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f172a] text-slate-600 dark:text-slate-300 hover:border-slate-300'
            }`}
            title={
              isLocalEndpoint
                ? 'Proxy disabled for localhost endpoints'
                : forceProxyMode
                  ? 'Proxy ON: routing requests through CORS proxy'
                  : 'Direct fetch (auto-fallbacks to proxy on CORS error)'
            }
          >
            {forceProxyMode && !isLocalEndpoint ? <ShieldCheck size={14} /> : <Shield size={14} />}
            <span className="hidden md:inline">{forceProxyMode && !isLocalEndpoint ? 'Proxy' : 'Direct'}</span>
          </button>

          {/* Send / Stop CTA */}
          {isLoading ? (
            <button
              type="button"
              onClick={onAbort}
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-rose-600 px-3 sm:px-4 text-xs font-bold text-white shadow-xs hover:bg-rose-500 active:scale-95 transition-all shrink-0 cursor-pointer"
            >
              <Square size={11} className="fill-current" />
              <span>Stop</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={!url.trim()}
              onClick={() => triggerSend()}
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-3 sm:px-4 text-xs font-bold text-white shadow-xs hover:bg-blue-500 active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed transition-all shrink-0 cursor-pointer"
            >
              <Send size={13} />
              <span>Send</span>
            </button>
          )}
        </div>

        {/* Variable Resolution Preview / Quick Tips */}
        {urlVariableAnalysis.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-blue-500/20 bg-blue-500/5 px-2.5 py-1 text-[11px]">
            <span className="font-semibold text-blue-600 dark:text-blue-400 flex items-center gap-1">
              <Braces size={11} /> Resolved:
            </span>
            <span className="font-mono text-slate-700 dark:text-slate-200 truncate max-w-[75vw]">{resolvedUrl}</span>
            {hasUnresolvedUrlVars && (
              <span className="ml-auto inline-flex items-center gap-1 text-[10px] font-semibold text-amber-600 dark:text-amber-400">
                <AlertTriangle size={11} /> Unresolved variable
              </span>
            )}
          </div>
        )}
      </div>

      {/* Mobile Request / Response Switcher (< lg) */}
      <div className="flex lg:hidden items-center gap-1 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0b1120] px-3 py-1.5 shrink-0">
        <button
          type="button"
          onClick={() => setMobilePane('request')}
          className={`flex-1 flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-bold transition-all cursor-pointer ${
            mobilePane === 'request'
              ? 'bg-blue-600 text-white shadow-xs'
              : 'bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-300'
          }`}
        >
          <ArrowUpRight size={14} />
          <span>Request</span>
        </button>
        <button
          type="button"
          onClick={() => setMobilePane('response')}
          className={`flex-1 flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-bold transition-all cursor-pointer ${
            mobilePane === 'response'
              ? 'bg-blue-600 text-white shadow-xs'
              : 'bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-300'
          }`}
        >
          <ArrowDownLeft size={14} />
          <span>Response</span>
          {isLoading ? (
            <Loader2 size={11} className="animate-spin" />
          ) : meta?.status !== undefined ? (
            <span
              className={`rounded px-1.5 py-px font-mono text-[10px] ${
                mobilePane === 'response' ? 'bg-white/20 text-white' : getStatusBadgeStyle(meta.status)
              }`}
            >
              {meta.status}
            </span>
          ) : error ? (
            <span className="h-2 w-2 rounded-full bg-rose-500" />
          ) : null}
        </button>
      </div>

      {/* Main Responsive Split Workbench */}
      <div
        ref={workbenchRef}
        style={
          {
            '--api-split-pct': `${splitPercent}%`,
            '--api-split-y-pct': `${splitYPercent}%`,
          } as React.CSSProperties
        }
        className={`flex flex-1 min-h-0 flex-col overflow-hidden ${
          responseDock === 'left'
            ? 'lg:flex-row-reverse'
            : responseDock === 'bottom'
              ? 'lg:flex-col'
              : 'lg:flex-row'
        }`}
      >
        {/* Request Pane (always visible on desktop) */}
        <div
          className={`min-h-0 min-w-0 flex-col overflow-hidden ${
            mobilePane === 'request' ? 'flex flex-1' : 'hidden'
          } ${
            responseDock === null
              ? 'lg:flex lg:flex-1'
              : responseDock === 'bottom'
                ? 'lg:flex lg:flex-none lg:h-[var(--api-split-y-pct)] lg:w-full'
                : 'lg:flex lg:flex-none lg:w-[var(--api-split-pct)]'
          } ${isDraggingSplit ? 'pointer-events-none select-none' : ''}`}
        >
          {renderRequestPane()}
        </div>

        {/* Desktop Draggable Split Divider (vertical for left/right, horizontal for bottom) */}
        {responseDock !== null && (
          <div
            role="separator"
            aria-orientation={responseDock === 'bottom' ? 'horizontal' : 'vertical'}
            onPointerDown={(e) => {
              e.preventDefault();
              if (workbenchRef.current) {
                const r = workbenchRef.current.getBoundingClientRect();
                dragRectRef.current = {
                  left: r.left,
                  right: r.right,
                  top: r.top,
                  width: r.width,
                  height: r.height,
                };
              }
              setIsDraggingSplit(true);
            }}
            onDoubleClick={() => {
              if (responseDock === 'bottom') {
                splitYPercentRef.current = 50;
                setSplitYPercent(50);
                workbenchRef.current?.style.setProperty('--api-split-y-pct', '50%');
                try {
                  localStorage.setItem('apiClientSplitYPct', '50');
                } catch { }
              } else {
                splitPercentRef.current = 50;
                setSplitPercent(50);
                workbenchRef.current?.style.setProperty('--api-split-pct', '50%');
                try {
                  localStorage.setItem('apiClientSplitPct', '50');
                } catch { }
              }
            }}
            style={{ touchAction: 'none' }}
            className={`group hidden lg:flex shrink-0 items-center justify-center bg-slate-100/80 dark:bg-[#090e1a] hover:bg-blue-500/15 transition-colors select-none ${
              responseDock === 'bottom'
                ? 'h-2 w-full cursor-row-resize border-y border-slate-200 dark:border-slate-800'
                : 'w-2 h-full cursor-col-resize border-x border-slate-200 dark:border-slate-800'
            } ${isDraggingSplit ? 'bg-blue-500/25 border-blue-500/40' : ''}`}
            title="Drag to resize panes (double-click to reset 50/50)"
          >
            <div
              className={`rounded-full transition-colors ${
                responseDock === 'bottom' ? 'h-0.5 w-10' : 'h-10 w-0.5'
              } ${
                isDraggingSplit
                  ? 'bg-blue-500'
                  : 'bg-slate-300 dark:bg-slate-700 group-hover:bg-blue-500'
              }`}
            />
          </div>
        )}

        {/* Response Pane */}
        <div
          className={`min-h-0 min-w-0 flex-col overflow-hidden ${
            mobilePane === 'response' ? 'flex flex-1' : 'hidden'
          } ${
            responseDock === null ? 'lg:hidden' : 'lg:flex lg:flex-1'
          } ${isDraggingSplit ? 'pointer-events-none select-none' : ''}`}
        >
          {renderResponsePane()}
        </div>
      </div>

      {/* Free APIs Modal */}
      <FreeApiModal
        isOpen={showFreeApiModal}
        onClose={() => setShowFreeApiModal(false)}
        onSelect={handleSelectFreeApi}
      />

      {/* Import cURL Sub-Modal */}
      {showCurlModal && (
        <div
          className="fixed inset-0 z-[10005] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-950/75 backdrop-blur-sm animate-in fade-in duration-150"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setShowCurlModal(false);
              setCurlError(null);
            }
          }}
        >
          <div
            role="dialog"
            aria-label="Import cURL Command"
            className="flex flex-col w-full sm:max-w-xl max-h-[90dvh] rounded-t-2xl sm:rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0b1120] shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50">
              <div className="flex items-center gap-2">
                <Terminal size={16} className="text-blue-500" />
                <span className="text-sm font-bold">Import cURL Command</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowCurlModal(false);
                  setCurlError(null);
                }}
                className="h-7 w-7 flex items-center justify-center rounded-lg text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>
            <div className="p-4 flex flex-col gap-3 overflow-y-auto">
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden bg-slate-50 dark:bg-[#070b14]">
                <div className="flex items-center justify-between px-3 py-1.5 border-b border-slate-200 dark:border-slate-800 bg-slate-100/70 dark:bg-slate-900/70">
                  <span className="font-mono text-[11px] font-semibold text-slate-500">bash · cURL</span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const txt = await navigator.clipboard.readText();
                          if (txt) setCurlInput(txt);
                        } catch { }
                      }}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1 text-[11px] font-medium cursor-pointer"
                    >
                      <ClipboardPaste size={11} className="text-blue-500" /> Paste
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setCurlInput(
                          `curl -X POST 'https://httpbin.org/post' \\\n  -H 'Content-Type: application/json' \\\n  -d '{"hello":"world"}'`
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1 text-[11px] font-medium cursor-pointer"
                    >
                      <Code size={11} className="text-amber-500" /> Sample
                    </button>
                  </div>
                </div>
                <textarea
                  autoFocus
                  rows={6}
                  value={curlInput}
                  onChange={(e) => {
                    setCurlInput(e.target.value);
                    if (curlError) setCurlError(null);
                  }}
                  placeholder="Paste curl -X POST 'https://...' here"
                  spellCheck={false}
                  className="w-full resize-none bg-transparent p-3 font-mono text-xs outline-none select-text"
                />
              </div>
              {curlError && (
                <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-500 font-mono">
                  {curlError}
                </div>
              )}
              {liveCurlPreview?.valid && (
                <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-2 text-xs">
                  <Check size={13} className="text-emerald-500" />
                  <span className="font-mono font-bold text-blue-500">{liveCurlPreview.method}</span>
                  <span className="font-mono truncate max-w-[260px]">{liveCurlPreview.url}</span>
                </div>
              )}
            </div>
            <div className="flex items-center justify-end gap-2 px-4 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50">
              <button
                type="button"
                onClick={() => {
                  setShowCurlModal(false);
                  setCurlError(null);
                }}
                className="h-8 rounded-lg px-3 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!curlInput.trim()}
                onClick={() => handleImportCurlText(curlInput)}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-40 cursor-pointer"
              >
                <ArrowRight size={13} /> Parse & Fill
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Insert Base64 Image Modal */}
      <JsonImageBase64Modal
        isOpen={showImageBase64Modal}
        onClose={() => {
          setShowImageBase64Modal(false);
          setDroppedImages([]);
        }}
        currentJson={body.rawJson || ''}
        initialFiles={droppedImages}
        cursorPosition={cursorPosition}
        onInsertAtCursor={(text) => insertTextInBodyEditor(text)}
        onUpdateFullJson={(next) => {
          validateJsonBody(next);
          if (monacoEditorRef.current && monacoEditorRef.current.getValue() !== next) {
            monacoEditorRef.current.setValue(next);
          }
        }}
      />
    </div>,
    document.body
  );
}
