"use client";

import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ArrowRight, Check, Loader2, X } from "lucide-react";
import type { AgentProposalDTO } from "@/lib/agent-proposal";
import type { SimulatedMetrics } from "@/lib/agent-simulator";
import { dietLabels, type SpaceDiet } from "@/lib/space";

const DAY_MS = 86400000;

async function loadProposals(): Promise<AgentProposalDTO[]> {
  const response = await fetch("/api/agent/proposals");
  if (!response.ok) return [];
  const data = (await response.json().catch(() => null)) as { proposals?: AgentProposalDTO[] } | null;
  return Array.isArray(data?.proposals) ? data.proposals : [];
}

function dietLabel(value: string | undefined) {
  if (!value) return "未填";
  return dietLabels[value as SpaceDiet] ?? value;
}

function money(value: number | null) {
  return value === null ? "—" : `¥${value.toFixed(2)}`;
}

function energy(value: number | null) {
  return value === null ? "—" : `${value} kcal`;
}

function grams(value: number | null) {
  return value === null ? "—" : `${value} g`;
}

function expiryLabel(expiresAt: string) {
  const left = Math.ceil((new Date(expiresAt).getTime() - Date.now()) / DAY_MS);
  return left <= 0 ? "即将失效" : `${left} 天内有效`;
}

function changeRows(proposal: AgentProposalDTO) {
  const base = proposal.baseline.profile;
  const patch = proposal.patch;
  const rows: Array<{ key: string; label: string; before: string; after: string }> = [];
  if (patch.minutes !== undefined) {
    rows.push({ key: "minutes", label: "单次训练时长", before: base.minutes ? `${base.minutes} 分钟` : "未填", after: `${patch.minutes} 分钟` });
  }
  if (patch.days !== undefined) {
    rows.push({ key: "days", label: "每周训练天数", before: base.days ? `${base.days} 天` : "未填", after: `${patch.days} 天` });
  }
  if (patch.budget !== undefined) {
    rows.push({ key: "budget", label: "每日预算", before: base.budget === null ? "未填" : `¥${base.budget}`, after: `¥${patch.budget}` });
  }
  if (patch.diet !== undefined) {
    rows.push({ key: "diet", label: "饮食偏好", before: dietLabel(base.diet), after: dietLabel(patch.diet) });
  }
  return rows;
}

function simulationRows(baseline: SimulatedMetrics | null, projected: SimulatedMetrics) {
  return [
    { key: "cost", label: "每日花费", before: money(baseline?.dailyCost ?? null), after: money(projected.dailyCost) },
    { key: "energy", label: "估算热量", before: energy(baseline?.energy ?? null), after: energy(projected.energy) },
    { key: "protein", label: "估算蛋白质", before: grams(baseline?.protein ?? null), after: grams(projected.protein) },
    { key: "sessions", label: "每周训练次数", before: baseline ? `${baseline.plannedSessions} 次` : "—", after: `${projected.plannedSessions} 次` },
    { key: "minutes", label: "每周训练时长", before: baseline ? `${baseline.weeklyMinutes} 分钟` : "—", after: `${projected.weeklyMinutes} 分钟` },
  ];
}

export function PlanProposalCard({ busy = false }: { busy?: boolean }) {
  const queryClient = useQueryClient();
  const titleId = React.useId();
  const noiseId = `pp-proposal-noise-${React.useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const query = useQuery({ queryKey: ["agent-proposals"], queryFn: loadProposals, retry: false, staleTime: 60_000 });
  const [acting, setActing] = React.useState<"confirm" | "reject" | null>(null);
  const [note, setNote] = React.useState<{ tone: "ok" | "error"; text: string } | null>(null);

  const proposal = React.useMemo(
    () => (query.data ?? []).find((item) => item.status === "pending") ?? null,
    [query.data],
  );

  const decide = async (action: "confirm" | "reject") => {
    if (!proposal || acting) return;
    setActing(action);
    try {
      const response = await fetch(`/api/agent/proposals/${proposal.id}/${action}`, { method: "POST" });
      const data = (await response.json().catch(() => null)) as { error?: string; message?: string; planVersion?: number } | null;
      if (!response.ok) {
        if (action === "confirm" && data?.error && ["EXPIRED", "STALE_PLAN", "NOT_PENDING", "NOT_FOUND"].includes(data.error)) {
          void queryClient.invalidateQueries({ queryKey: ["agent-proposals"] });
        }
        setNote({
          tone: "error",
          text: data?.message ?? (action === "confirm" ? "确认失败，请稍后重试。" : "暂时无法处理，请稍后重试。"),
        });
        return;
      }
      if (action === "confirm") {
        setNote({
          tone: "ok",
          text: `已确认并启用 v${data?.planVersion ?? "新版本"}；${proposal.observationDays} 天后回看观察期内的执行记录。`,
        });
        window.dispatchEvent(new CustomEvent("plan-generated"));
        void queryClient.invalidateQueries({ queryKey: ["profile"] });
        void queryClient.invalidateQueries({ queryKey: ["plan"] });
        void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      } else {
        setNote({ tone: "ok", text: "已先不改这条建议，当前计划保持不变。" });
      }
      void queryClient.invalidateQueries({ queryKey: ["agent-proposals"] });
    } catch {
      setNote({ tone: "error", text: "网络不太顺畅，请稍后重试。" });
    } finally {
      setActing(null);
    }
  };

  if (!proposal && !note) return null;

  const disabled = busy || acting !== null;
  const changes = proposal ? changeRows(proposal) : [];
  const projected = proposal?.projected.metrics ?? null;
  const warnings = proposal?.projected.warnings ?? [];

  return (
    <>
      {note && (
        <p className={`pp-proposal-note is-${note.tone}`} role={note.tone === "error" ? "alert" : "status"}>
          <span>{note.text}</span>
          <button type="button" className="pp-proposal-note-close" onClick={() => setNote(null)} aria-label="关闭提示">
            <X size={13} aria-hidden="true" />
          </button>
        </p>
      )}

      {proposal && (
        <section
          className="pp-proposal"
          aria-labelledby={titleId}
          data-proposal-card
          tabIndex={-1}
          style={{ "--pp-proposal-noise": `url(#${noiseId})` } as React.CSSProperties}
        >
          {/*
            From Uiverse.io by ashif_6672 - https://uiverse.io/ashif_6672/rare-bat-68
            MIT License, Copyright (c) ashif_6672 (Ashif)
          */}
          <svg className="pp-proposal-defs" width="0" height="0" aria-hidden="true" focusable="false">
            <filter id={noiseId}>
              <feTurbulence
                type="turbulence"
                baseFrequency="0.9"
                numOctaves="2"
                seed="1"
                stitchTiles="stitch"
                result="turbulence"
              />
              <feDisplacementMap
                in="SourceGraphic"
                in2="turbulence"
                scale="30"
                xChannelSelector="R"
                yChannelSelector="G"
              />
            </filter>
          </svg>
          <div className="pp-proposal-canvas" aria-hidden="true" />
          <header className="pp-proposal-head">
            <div className="pp-proposal-copy">
              <div className="pp-sec-eyebrow">待确认建议</div>
              <h3 id={titleId}>{proposal.reason}</h3>
              {proposal.targetGoal && <p className="pp-proposal-goal">对应目标：{proposal.targetGoal}</p>}
            </div>
            <span className="pp-proposal-badge">{expiryLabel(proposal.expiresAt)}</span>
          </header>

          {proposal.rationale && <p className="pp-proposal-rationale">{proposal.rationale}</p>}

          {changes.length > 0 && (
            <ul className="pp-proposal-changes" aria-label="建议调整的内容">
              {changes.map((row) => (
                <li key={row.key}>
                  <span className="pp-proposal-change-label">{row.label}</span>
                  <span className="pp-proposal-change-before">{row.before}</span>
                  <ArrowRight size={12} aria-hidden="true" />
                  <span className="pp-proposal-change-after">{row.after}</span>
                </li>
              ))}
            </ul>
          )}

          {projected && (
            <div className="pp-proposal-sim">
              <div className="pp-proposal-sim-head">
                <strong>模拟预测</strong>
                <em>按现有资料与已采集价格估算，仅供参考</em>
              </div>
              <dl className="pp-proposal-sim-rows">
                {simulationRows(proposal.baseline.metrics, projected).map((row) => (
                  <div key={row.key}>
                    <dt>{row.label}</dt>
                    <dd>
                      <span>{row.before}</span>
                      <ArrowRight size={11} aria-hidden="true" />
                      <b>{row.after}</b>
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          )}

          {warnings.length > 0 && (
            <ul className="pp-proposal-warnings">
              {warnings.map((warning) => (
                <li key={warning}>
                  <AlertTriangle size={13} aria-hidden="true" />
                  <span>{warning}</span>
                </li>
              ))}
            </ul>
          )}

          <p className="pp-proposal-foot">
            确认后会更新资料、生成并启用新版本计划；{proposal.observationDays} 天后回看观察期内的执行记录。
          </p>

          <div className="pp-proposal-actions">
            <button type="button" className="pp-proposal-confirm" onClick={() => void decide("confirm")} disabled={disabled}>
              {acting === "confirm" ? <Loader2 size={15} className="pp-spin" aria-hidden="true" /> : <Check size={15} aria-hidden="true" />}
              {acting === "confirm" ? "正在生成新版本…" : "确认调整"}
            </button>
            <button type="button" className="pp-proposal-reject" onClick={() => void decide("reject")} disabled={disabled}>
              {acting === "reject" ? <Loader2 size={15} className="pp-spin" aria-hidden="true" /> : null}
              {acting === "reject" ? "处理中…" : "先不改"}
            </button>
          </div>
        </section>
      )}
    </>
  );
}
