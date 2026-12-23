"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { ArrowUpRight, X } from "lucide-react";
import { sourceLabel } from "@/lib/assistant-meta";

export type SourceDrawerItem = {
  index: number;
  title: string;
  section?: string;
  source: string;
  url?: string;
  excerpt?: string;
  similarity?: number;
  meta?: string;
};

export function SourceDrawer({ item, onClose }: { item: SourceDrawerItem | null; onClose: () => void }) {
  const closeRef = React.useRef<HTMLButtonElement>(null);

  React.useEffect(() => {
    if (!item) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    closeRef.current?.focus();
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [item, onClose]);

  if (!item || typeof document === "undefined") return null;

  return createPortal(
    <div className="source-drawer" role="presentation" onMouseDown={onClose}>
      <article
        className="source-drawer__panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="source-drawer-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="source-drawer__head">
          <span className="source-drawer__index" aria-hidden="true">{item.index}</span>
          <div>
            <span className="source-drawer__eyebrow">依据原文</span>
            <h3 id="source-drawer-title">{item.title}</h3>
          </div>
          <button ref={closeRef} type="button" className="source-drawer__close" aria-label="关闭原文" onClick={onClose}>
            <X size={16} aria-hidden="true" />
          </button>
        </header>
        {item.excerpt ? (
          <blockquote className="source-drawer__excerpt">{item.excerpt}</blockquote>
        ) : (
          <p className="source-drawer__empty">这条历史记录没有保存原文片段，可以通过下方出处查看。</p>
        )}
        <footer className="source-drawer__foot">
          <p>{[item.section, sourceLabel(item.source)].filter(Boolean).join(" · ") || item.meta}</p>
          <div className="source-drawer__footrow">
            {typeof item.similarity === "number" && item.similarity > 0 && (
              <span className="source-drawer__score">检索相关度 {item.similarity.toFixed(2)}</span>
            )}
            {item.url && (
              <a href={item.url} target="_blank" rel="noreferrer">
                打开出处
                <ArrowUpRight size={13} aria-hidden="true" />
              </a>
            )}
          </div>
        </footer>
      </article>
    </div>,
    document.body,
  );
}