"use client";

import { useQuery } from "@tanstack/react-query";
import { History } from "lucide-react";
import type { AgentEvaluationDTO } from "@/lib/agent-reflection";
import { dietLabels, type SpaceDiet } from "@/lib/space";

const VERDICT_LABELS: Record<string, string> = {
  achieved: "达成",
  partial: "部分达成",
  not_met: "未达成",
  insufficient: "记录不足",
};

function patchSummary(patch: unknown) {
  if (!patch || typeof patch !== "object") return "";
  const record = patch as Record<string, unknown>;
  const parts: string[] = [];
  if (record.minutes !== undefined) parts.push(`单次训练 ${String(record.minutes)} 分钟`);
  if (record.days !== undefined) parts.push(`每周训练 ${String(record.days)} 天`);
  if (record.budget !== undefined) parts.push(`每日预算 ¥${String(record.budget)}`);
  if (record.diet !== undefined) parts.push(`饮食偏好 ${dietLabels[record.diet as SpaceDiet] ?? String(record.diet)}`);
  return parts.join("，");
}

function dateLabel(iso: string | null) {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return `${date.getMonth() + 1} 月 ${date.getDate()} 日`;
}

function daysLeft(dueAt: string) {
  const diff = new Date(dueAt).getTime() - Date.now();
  return Math.max(0, Math.ceil(diff / 86400000));
}

async function loadEvaluations(): Promise<AgentEvaluationDTO[]> {
  const response = await fetch("/api/agent/evaluations");
  if (!response.ok) return [];
  const data = (await response.json().catch(() => null)) as { evaluations?: AgentEvaluationDTO[] } | null;
  return Array.isArray(data?.evaluations) ? data.evaluations : [];
}

export function ReviewEvaluations() {
  const query = useQuery({ queryKey: ["agent-evaluations"], queryFn: loadEvaluations, retry: false, staleTime: 60_000 });
  const list = query.data ?? [];

  return (
    <section className="review-evals" aria-labelledby="review-evals-title">
      <div className="review-evals-head">
        <span className="review-evals-icon" aria-hidden="true"><History size={15} /></span>
        <strong id="review-evals-title">调整回看</strong>
        <small>只按真实记录</small>
      </div>
      <p className="review-evals-lede">确认调整建议后会进入观察期；观察期到了，这里按你真实的打卡和餐食记录写清楚有没有做到。</p>

      {query.isPending ? (
        <p className="review-evals-empty" role="status">正在整理回看…</p>
      ) : list.length === 0 ? (
        <p className="review-evals-empty">还没有需要回看的调整。想调整计划时，可以去健康搭子聊聊；确认建议后就会在这里等结果。</p>
      ) : (
        <ul className="review-eval-list">
          {list.map((item) => {
            const verdict = item.verdict;
            const tone = verdict ?? "pending";
            const badge = verdict ? VERDICT_LABELS[verdict] ?? "已回看" : "观察中";
            const summary = patchSummary(item.proposal?.patch);
            const left = daysLeft(item.dueAt);
            return (
              <li key={item.id} className={`review-eval is-${tone}`}>
                <div className="review-eval-top">
                  <span className={`review-eval-badge is-${tone}`}>{badge}</span>
                  <span className="review-eval-date">
                    {verdict
                      ? (item.evaluatedAt ? `${dateLabel(item.evaluatedAt)} 回看` : "已回看")
                      : left > 0 ? `还剩 ${left} 天` : "等待回看"}
                  </span>
                </div>
                <strong>{item.proposal?.reason || "计划调整"}</strong>
                {summary && <p className="review-eval-patch">调整内容：{summary}</p>}
                {item.summary
                  ? <p className="review-eval-summary">{item.summary}</p>
                  : <p className="review-eval-wait">确认后观察 {item.observationDays} 天，预计 {dateLabel(item.dueAt)} 按记录回看。</p>}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
