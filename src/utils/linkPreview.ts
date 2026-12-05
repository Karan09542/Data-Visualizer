import { useStore } from '../store/useStore';
import { getProxiedUrl } from './mediaUtils';

export interface LinkPreviewData {
  url: string;
  title?: string;
  description?: string;
  image?: string;
  siteName?: string;
  favicon?: string;
  hostname: string;
  isFallback?: boolean;
}

const DEFAULT_WORKER_PROXY = 'https://go.data-visualizer.workers.dev/?url=';
const previewCache = new Map<string, LinkPreviewData>();
const inflightCache = new Map<string, Promise<LinkPreviewData>>();

const URL_MATCH_REGEX = /https?:\/\/[^\s<>"'`]+/i;

/**
 * Extracts the first HTTP(S) URL from a text string, trimming trailing punctuation.
 */
export function extractFirstUrl(text?: string | null): string | null {
  if (!text) return null;
  const match = text.match(URL_MATCH_REGEX);
  if (!match) return null;
  let candidate = match[0];
  while (/[),.!?:;'"\]]$/.test(candidate)) {
    if (candidate.endsWith(')')) {
      const opens = (candidate.match(/\(/g) || []).length;
      const closes = (candidate.match(/\)/g) || []).length;
      if (closes <= opens) break;
    }
    candidate = candidate.slice(0, -1);
  }
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.href;
  } catch {
    return null;
  }
}

function getWorkerProxyBase(): string {
  try {
    const state = useStore.getState();
    const customProxy = state.proxyServers?.find((p) => p.isEnabled && p.url.trim());
    if (customProxy?.url?.trim()) return customProxy.url.trim();
    if (state.useDefaultProxy === false) return '';
  } catch {
    // Store may not be initialized in unit tests
  }
  return DEFAULT_WORKER_PROXY;
}

function getMetaContent(doc: Document, selectors: string[]): string | undefined {
  for (const sel of selectors) {
    const el = doc.querySelector(sel);
    const val = el?.getAttribute('content')?.trim();
    if (val) return val;
  }
  return undefined;
}

function resolveUrl(raw: string | undefined, baseUrl: string): string | undefined {
  if (!raw) return undefined;
  try {
    return new URL(raw, baseUrl).href;
  } catch {
    return undefined;
  }
}

function buildFallbackPreview(targetUrl: string): LinkPreviewData {
  const parsed = new URL(targetUrl);
  const hostname = parsed.hostname.replace(/^www\./i, '');
  const pathPreview =
    parsed.pathname && parsed.pathname !== '/'
      ? `${parsed.pathname}${parsed.search ? parsed.search.slice(0, 40) : ''}`
      : undefined;
  return {
    url: targetUrl,
    title: hostname,
    description: pathPreview,
    favicon: `https://www.google.com/s2/favicons?domain=${encodeURIComponent(hostname)}&sz=64`,
    hostname,
    isFallback: true,
  };
}

async function fetchViaWorker(targetUrl: string, hostname: string, signal: AbortSignal): Promise<LinkPreviewData | null> {
  const proxyBase = getWorkerProxyBase();
  const fetchUrl = proxyBase ? `${proxyBase}${encodeURIComponent(targetUrl)}` : targetUrl;
  const res = await fetch(fetchUrl, { signal });
  if (!res.ok) return null;

  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  if (contentType.startsWith('image/')) {
    return {
      url: targetUrl,
      image: getProxiedUrl(targetUrl),
      title: new URL(targetUrl).pathname.split('/').filter(Boolean).pop() || hostname,
      hostname,
    };
  }

  if (!contentType.includes('text/html') && !contentType.includes('application/xhtml')) {
    return null;
  }

  const html = await res.text();
  if (html.includes('_cf_chl_opt') || html.includes('challenges.cloudflare.com')) {
    return null;
  }

  const doc = new DOMParser().parseFromString(html, 'text/html');
  const title =
    getMetaContent(doc, [
      'meta[property="og:title"]',
      'meta[name="twitter:title"]',
      'meta[property="twitter:title"]',
    ]) || doc.querySelector('title')?.textContent?.trim();

  if (!title || /^just a moment/i.test(title)) {
    // Still check if description/image exist; otherwise treat as challenge
    const descCheck = getMetaContent(doc, ['meta[property="og:description"]', 'meta[name="description"]']);
    const imgCheck = getMetaContent(doc, ['meta[property="og:image"]', 'meta[name="twitter:image"]']);
    if (!descCheck && !imgCheck) return null;
  }

  const description = getMetaContent(doc, [
    'meta[property="og:description"]',
    'meta[name="twitter:description"]',
    'meta[property="twitter:description"]',
    'meta[name="description"]',
  ]);

  const rawImage = getMetaContent(doc, [
    'meta[property="og:image"]',
    'meta[property="og:image:secure_url"]',
    'meta[name="twitter:image"]',
    'meta[name="twitter:image:src"]',
    'meta[property="twitter:image"]',
  ]);
  const image = resolveUrl(rawImage, targetUrl);
  const siteName = getMetaContent(doc, ['meta[property="og:site_name"]']);

  if (!title && !description && !image) return null;

  return {
    url: targetUrl,
    title,
    description,
    image,
    siteName,
    favicon: `https://www.google.com/s2/favicons?domain=${encodeURIComponent(hostname)}&sz=64`,
    hostname,
  };
}

async function fetchViaMicrolink(targetUrl: string, hostname: string, signal: AbortSignal): Promise<LinkPreviewData | null> {
  try {
    const res = await fetch(`https://api.microlink.io/?url=${encodeURIComponent(targetUrl)}`, { signal });
    if (!res.ok) return null;
    const json = await res.json();
    if (json?.status !== 'success' || !json?.data) return null;
    const d = json.data;
    const title = typeof d.title === 'string' ? d.title.trim() : undefined;
    const description = typeof d.description === 'string' ? d.description.trim() : undefined;
    const image = typeof d.image?.url === 'string' ? d.image.url : undefined;
    const siteName = typeof d.publisher === 'string' ? d.publisher.trim() : undefined;
    if (!title && !description && !image) return null;
    return {
      url: targetUrl,
      title,
      description,
      image,
      siteName,
      favicon: typeof d.logo?.url === 'string'
        ? d.logo.url
        : `https://www.google.com/s2/favicons?domain=${encodeURIComponent(hostname)}&sz=64`,
      hostname,
    };
  } catch {
    return null;
  }
}

/**
 * Fetches OpenGraph / meta preview tags for a URL via the Cloudflare Worker proxy
 * (with Microlink & clean domain-card fallbacks), cached in memory.
 */
export async function fetchLinkPreview(targetUrl: string): Promise<LinkPreviewData> {
  const cached = previewCache.get(targetUrl);
  if (cached) return cached;

  const existing = inflightCache.get(targetUrl);
  if (existing) return existing;

  const task = (async (): Promise<LinkPreviewData> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const hostname = new URL(targetUrl).hostname.replace(/^www\./i, '');

    try {
      const workerResult = await fetchViaWorker(targetUrl, hostname, controller.signal).catch(() => null);
      if (workerResult) {
        previewCache.set(targetUrl, workerResult);
        return workerResult;
      }

      const microlinkResult = await fetchViaMicrolink(targetUrl, hostname, controller.signal);
      if (microlinkResult) {
        previewCache.set(targetUrl, microlinkResult);
        return microlinkResult;
      }
    } finally {
      clearTimeout(timer);
      inflightCache.delete(targetUrl);
    }

    const fallback = buildFallbackPreview(targetUrl);
    previewCache.set(targetUrl, fallback);
    return fallback;
  })();

  inflightCache.set(targetUrl, task);
  return task;
}
