import React, { useEffect, useState } from 'react';
import { ExternalLink, Globe } from 'lucide-react';
import { extractFirstUrl, fetchLinkPreview, type LinkPreviewData } from '../utils/linkPreview';
import { getProxiedUrl } from '../utils/mediaUtils';

interface ChatLinkPreviewCardProps {
  text?: string | null;
  /** True when rendered inside a solid bg-indigo-600 outgoing text bubble. */
  isSolidOutgoing?: boolean;
  isDark: boolean;
}

/**
 * WhatsApp-style OpenGraph link preview card for chat messages containing URLs.
 */
export const ChatLinkPreviewCard: React.FC<ChatLinkPreviewCardProps> = ({
  text,
  isSolidOutgoing = false,
  isDark,
}) => {
  const firstUrl = extractFirstUrl(text);
  const [preview, setPreview] = useState<LinkPreviewData | null>(null);
  const [imgStage, setImgStage] = useState<'direct' | 'proxied' | 'hidden'>('direct');
  const [faviconFailed, setFaviconFailed] = useState(false);

  useEffect(() => {
    setImgStage('direct');
    setFaviconFailed(false);
    if (!firstUrl) {
      setPreview(null);
      return;
    }
    let cancelled = false;
    fetchLinkPreview(firstUrl).then((data) => {
      if (!cancelled) {
        setPreview(data);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [firstUrl]);

  if (!firstUrl || !preview) return null;

  const imgSrc =
    imgStage === 'hidden' || !preview.image
      ? null
      : imgStage === 'proxied'
        ? getProxiedUrl(preview.image)
        : preview.image;

  const cardSurface = isSolidOutgoing
    ? 'bg-black/20 hover:bg-black/25 border-white/15 text-white'
    : isDark
      ? 'bg-black/25 hover:bg-black/35 border-white/10 text-slate-100'
      : 'bg-slate-100/90 hover:bg-slate-200/75 border-slate-200/90 text-slate-800';

  if (preview.isFallback && !imgSrc) {
    return (
      <a
        href={preview.url}
        target="_blank"
        rel="noopener noreferrer nofollow"
        referrerPolicy="no-referrer"
        onClick={(e) => e.stopPropagation()}
        className={`mx-0.5 mt-0.5 mb-0.5 flex items-center gap-2.5 rounded-[14px] border px-2.5 py-2 transition-colors cursor-pointer select-none ${cardSurface}`}
      >
        <div
          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg overflow-hidden ${
            isSolidOutgoing ? 'bg-white/15' : isDark ? 'bg-white/10' : 'bg-white border border-slate-200'
          }`}
        >
          {preview.favicon && !faviconFailed ? (
            <img
              src={preview.favicon}
              alt={preview.hostname}
              className="h-4 w-4 object-contain"
              onError={() => setFaviconFailed(true)}
            />
          ) : (
            <Globe size={14} className="opacity-75" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[12px] font-bold leading-tight">
            {preview.title || preview.hostname}
          </div>
          {preview.description && (
            <div className="truncate font-mono text-[10px] opacity-70 mt-0.5">
              {preview.description}
            </div>
          )}
        </div>
        <ExternalLink size={12} className="shrink-0 opacity-65" />
      </a>
    );
  }

  return (
    <a
      href={preview.url}
      target="_blank"
      rel="noopener noreferrer nofollow"
      referrerPolicy="no-referrer"
      onClick={(e) => e.stopPropagation()}
      className={`mx-0.5 mt-0.5 mb-1 flex flex-col overflow-hidden rounded-[14px] border transition-colors cursor-pointer select-none ${cardSurface}`}
    >
      {imgSrc && (
        <div className="relative w-full max-h-[175px] overflow-hidden bg-black/20">
          <img
            src={imgSrc}
            alt={preview.title || preview.hostname}
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => {
              setImgStage((prev) => (prev === 'direct' ? 'proxied' : 'hidden'));
            }}
            className="w-full max-h-[175px] object-cover block"
          />
        </div>
      )}

      <div className="flex flex-col gap-0.5 px-3 py-2 min-w-0">
        {preview.title && (
          <div className="text-[12.5px] font-bold leading-snug line-clamp-2">
            {preview.title}
          </div>
        )}
        {preview.description && (
          <div className="text-[11px] leading-snug line-clamp-2 opacity-80">
            {preview.description}
          </div>
        )}
        <div className="mt-0.5 flex items-center justify-between gap-2 text-[10px] font-medium opacity-65">
          <span className="inline-flex items-center gap-1 truncate">
            {preview.favicon && !faviconFailed ? (
              <img
                src={preview.favicon}
                alt=""
                className="h-3 w-3 shrink-0 rounded-xs object-contain"
                onError={() => setFaviconFailed(true)}
              />
            ) : (
              <Globe size={10} className="shrink-0" />
            )}
            <span className="truncate">{preview.siteName || preview.hostname}</span>
          </span>
          <ExternalLink size={10} className="shrink-0" />
        </div>
      </div>
    </a>
  );
};
