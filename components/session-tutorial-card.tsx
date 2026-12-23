/*
From Uiverse.io by chase2k25 - https://uiverse.io/chase2k25/witty-squid-83
MIT License, Copyright (c) Cobp (Fabio Cobb), chase2k25 (chandu.exe)
*/

import type { CSSProperties } from "react";
import type { SessionTutorial } from "@/lib/exercise-tutorials";

const chipColors = [
  "#567a62",
  "#a8793f",
  "#6b8796",
  "#a97456",
  "#8d9a5f",
  "#c2b184",
  "#9b8a94",
  "#7d948d",
  "#b98e7e",
  "#6f8f68",
];

export function SessionTutorialCard({ items }: { items: SessionTutorial[] }) {
  if (items.length === 0) return null;

  return (
    <div className="pp-tutorial-comic">
      <div className="pp-tutorial-chips">
        {items.map((item, index) => (
          <a
            key={`${item.action}-${item.bvid}`}
            className="pp-tutorial-chip"
            style={{ "--chip": chipColors[index % chipColors.length] } as CSSProperties}
            data-label={item.action}
            href={item.url}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`${item.action}：${item.name}（${item.author}，B 站）`}
            title={item.proxy ? `${item.action} · 参考 ${item.name}` : `${item.name} · ${item.author}`}
          />
        ))}
      </div>
    </div>
  );
}
