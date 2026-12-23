"use client";

import * as React from "react";

const CITATION_PATTERN = /\[(\d{1,2})\]/g;
const TRAILING_PUNCTUATION = /^[，。；、！？：,.;!?]/;

type CitationTextProps = {
  text: string;
  onCite: (index: number) => void;
  usable?: Set<number>;
  className: string;
};

export function CitationText({ text, onCite, usable, className }: CitationTextProps) {
  const nodes: React.ReactNode[] = [];
  const pattern = new RegExp(CITATION_PATTERN.source, "g");
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    const index = Number(match[1]);
    const before = text.slice(last, match.index);
    const after = text.slice(match.index + match[0].length);
    const punctuation = TRAILING_PUNCTUATION.exec(after)?.[0] ?? "";
    const readable = !usable || usable.has(index);
    const button = readable ? (
      <button
        type="button"
        className={className}
        key={`cite-${match.index}-${index}`}
        onClick={() => onCite(index)}
        aria-label={`查看第 ${index} 条依据原文`}
        title="查看原文"
      >
        {index}
      </button>
    ) : (
      <React.Fragment key={`cite-${match.index}-${index}`}>{match[0]}</React.Fragment>
    );

    if (readable) {
      const chars = Array.from(before);
      const anchor = chars.pop() ?? "";
      if (chars.length) nodes.push(chars.join(""));
      nodes.push(
        <span className="citation-group" key={`group-${match.index}`}>
          {anchor}
          {button}
          {punctuation}
        </span>,
      );
      last = match.index + match[0].length + punctuation.length;
    } else {
      nodes.push(before, button);
      last = match.index + match[0].length;
    }
  }
  if (last < text.length) nodes.push(text.slice(last));
  return <>{nodes}</>;
}