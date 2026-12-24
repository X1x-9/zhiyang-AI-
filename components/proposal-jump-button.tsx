"use client";

import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import AngoraBadge from "@/components/originkit/angora-badge";
import type { AgentProposalDTO } from "@/lib/agent-proposal";
import { useHealthStore } from "@/stores/health-store";

const CARD_SELECTOR = "[data-proposal-card]";
const LABEL_FONT = '"Noto Sans SC", "Microsoft YaHei", sans-serif';

async function loadProposals(): Promise<AgentProposalDTO[]> {
  const response = await fetch("/api/agent/proposals");
  if (!response.ok) return [];
  const data = (await response.json().catch(() => null)) as { proposals?: AgentProposalDTO[] } | null;
  return Array.isArray(data?.proposals) ? data.proposals : [];
}

/** The plan page mounts hidden, so wait for its card to become visible before scrolling. */
function revealCard() {
  const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let frames = 0;
  const step = () => {
    const card = Array.from(document.querySelectorAll<HTMLElement>(CARD_SELECTOR)).find((element) => element.offsetParent !== null);
    if (card) {
      card.scrollIntoView({ behavior: smooth ? "smooth" : "auto", block: "center" });
      card.focus({ preventScroll: true });
      return;
    }
    if (++frames < 45) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

export function ProposalJumpButton() {
  const queryClient = useQueryClient();
  const setPage = useHealthStore((state) => state.setPage);
  const query = useQuery({ queryKey: ["agent-proposals"], queryFn: loadProposals, retry: false, staleTime: 60_000 });
  const pending = React.useMemo(() => (query.data ?? []).find((item) => item.status === "pending") ?? null, [query.data]);

  if (!pending) return null;

  const go = () => {
    void queryClient.invalidateQueries({ queryKey: ["agent-proposals"] });
    setPage("plans");
    revealCard();
  };

  return (
    <div className="proposal-jump">
      <AngoraBadge
        label="确认这条建议"
        frameWidth={1200}
        frameHeight={420}
        buttonWidth={1040}
        buttonHeight={300}
        radius={150}
        furColor="#4f7a5c"
        textColor="#fff8e8"
        font={{ fontFamily: LABEL_FONT, fontWeight: 800, fontSize: 140 }}
        fur={{ density: 10, length: 2.2, lift: 1.1, frizz: 8 }}
        breeze={4}
        onClick={go}
        style={{ width: "min(100%, 210px)", height: "auto" }}
      />
    </div>
  );
}
