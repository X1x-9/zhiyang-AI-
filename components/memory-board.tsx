"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { motion, useReducedMotion } from "framer-motion";
import { Loader2, NotebookPen, Plus, X } from "lucide-react";
import type { AgentMemoryDTO, AgentMemoryKind } from "@/lib/agent-memory";
import { dietLabels, type SpaceDiet } from "@/lib/space";

const KIND_OPTIONS: Array<{ kind: AgentMemoryKind; label: string }> = [
  { kind: "minutes", label: "单次训练时长" },
  { kind: "days", label: "每周训练天数" },
  { kind: "budget", label: "每日预算" },
  { kind: "diet", label: "饮食偏好" },
  { kind: "note", label: "备注" },
];

const VALUE_OPTIONS: Partial<Record<AgentMemoryKind, Array<{ value: string; label: string }>>> = {
  minutes: [
    { value: "15", label: "15 分钟" },
    { value: "25", label: "25 分钟" },
    { value: "40", label: "40 分钟" },
  ],
  days: [
    { value: "2", label: "2 天" },
    { value: "3", label: "3 天" },
    { value: "4", label: "4 天" },
    { value: "5", label: "5 天" },
  ],
  diet: (Object.keys(dietLabels) as SpaceDiet[]).map((key) => ({ value: key, label: dietLabels[key] })),
};

function kindLabel(kind: string) {
  return KIND_OPTIONS.find((item) => item.kind === kind)?.label ?? "备注";
}

function defaultValueFor(kind: AgentMemoryKind) {
  return VALUE_OPTIONS[kind]?.[0]?.value ?? "";
}

function dateText(iso: string | null) {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return `${date.getFullYear()} 年 ${date.getMonth() + 1} 月 ${date.getDate()} 日`;
}

async function loadMemories(): Promise<AgentMemoryDTO[]> {
  const response = await fetch("/api/agent/memories");
  if (!response.ok) return [];
  const data = (await response.json().catch(() => null)) as { memories?: AgentMemoryDTO[] } | null;
  return Array.isArray(data?.memories) ? data.memories : [];
}

async function sendMemory(url: string, init: RequestInit): Promise<{ ok: boolean; status: number; message?: string }> {
  try {
    const response = await fetch(url, init);
    const data = (await response.json().catch(() => null)) as { message?: string } | null;
    return { ok: response.ok, status: response.status, message: data?.message };
  } catch {
    return { ok: false, status: 0, message: "网络不太顺畅，请稍后重试。" };
  }
}

function ValueField({ id, kind, value, label = "内容", onChange }: {
  id: string;
  kind: AgentMemoryKind;
  value: string;
  label?: string;
  onChange: (value: string) => void;
}) {
  const options = VALUE_OPTIONS[kind];
  return (
    <label className="mem-board-field" htmlFor={id}>
      <span>{label}</span>
      {options ? (
        <select id={id} value={value} onChange={(event) => onChange(event.target.value)}>
          {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      ) : kind === "budget" ? (
        <input id={id} type="number" inputMode="decimal" min={0} max={1000} step="any" value={value} placeholder="例如 30" onChange={(event) => onChange(event.target.value)} />
      ) : (
        <input id={id} type="text" maxLength={120} value={value} placeholder="比如：周末尽量自己做饭" onChange={(event) => onChange(event.target.value)} />
      )}
    </label>
  );
}

export function MemoryBoard({ demo = false, onClose }: { demo?: boolean; onClose: () => void }) {
  const queryClient = useQueryClient();
  const reduce = useReducedMotion();
  const dialogRef = React.useRef<HTMLDivElement>(null);
  const titleId = React.useId();
  const valueId = React.useId();
  const query = useQuery({ queryKey: ["agent-memories"], queryFn: loadMemories, enabled: !demo, retry: false, staleTime: 30_000 });
  const [note, setNote] = React.useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [adding, setAdding] = React.useState(false);
  const [draft, setDraft] = React.useState<{ kind: AgentMemoryKind; value: string }>({ kind: "minutes", value: defaultValueFor("minutes") });
  const [editing, setEditing] = React.useState<{ id: string; kind: AgentMemoryKind; value: string } | null>(null);

  React.useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialogRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [onClose]);

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["agent-memories"] });

  const changeDraftKind = (kind: AgentMemoryKind) => {
    setDraft({ kind, value: defaultValueFor(kind) });
    setNote(null);
  };

  const submitAdd = async (event: React.FormEvent) => {
    event.preventDefault();
    if (adding) return;
    const value = draft.value.trim();
    if (!value) {
      setNote({ tone: "error", text: "先写下要记住的内容。" });
      return;
    }
    setAdding(true);
    const result = await sendMemory("/api/agent/memories", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: draft.kind, value }),
    });
    setAdding(false);
    if (!result.ok) {
      setNote({ tone: "error", text: result.message ?? "没能记下来，请稍后重试。" });
      return;
    }
    setNote({ tone: "ok", text: "已经记下这条长期记忆。" });
    setDraft({ kind: draft.kind, value: defaultValueFor(draft.kind) });
    void refresh();
  };

  const submitEdit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!editing || busyId) return;
    const value = editing.value.trim();
    if (!value) {
      setNote({ tone: "error", text: "内容不能为空。" });
      return;
    }
    setBusyId(editing.id);
    const result = await sendMemory(`/api/agent/memories/${editing.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ value }),
    });
    setBusyId(null);
    if (!result.ok) {
      setNote({ tone: "error", text: result.message ?? "没能保存修改，请稍后重试。" });
      if (result.status === 404 || result.status === 409) void refresh();
      return;
    }
    setEditing(null);
    setNote({ tone: "ok", text: "已经更新这条长期记忆。" });
    void refresh();
  };

  const runItemAction = async (id: string, action: "delete" | "confirm" | "reject", okText: string) => {
    if (busyId) return;
    setBusyId(id);
    const url = action === "delete" ? `/api/agent/memories/${id}` : `/api/agent/memories/${id}/${action}`;
    const result = await sendMemory(url, { method: action === "delete" ? "DELETE" : "POST" });
    setBusyId(null);
    if (!result.ok) {
      setNote({ tone: "error", text: result.message ?? "操作失败，请稍后重试。" });
      if (result.status === 404 || result.status === 409) void refresh();
      return;
    }
    if (editing?.id === id) setEditing(null);
    setNote({ tone: "ok", text: okText });
    void refresh();
  };

  if (typeof document === "undefined") return null;

  const memories = query.data ?? [];
  const active = memories.filter((item) => item.status === "active");
  const pending = memories.filter((item) => item.status === "pending");

  const renderItemMain = (memory: AgentMemoryDTO) => (
    <div className="mem-board-item-main">
      <span className="mem-board-kind">{kindLabel(memory.kind)}</span>
      <strong>{memory.label}</strong>
      <p className="mem-board-meta">
        {memory.source === "proposal" ? "确认调整建议时写入" : "你添加"}
        {memory.layer === "period" && memory.expiresAt ? ` · ${dateText(memory.expiresAt)} 到期` : ""}
      </p>
      {memory.evidence && <p className="mem-board-evidence">{memory.evidence}</p>}
    </div>
  );

  return createPortal(
    <div
      className="meal-result-overlay"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="meal-result-stage mem-board-stage">
        <motion.div
          ref={dialogRef}
          className="meal-result-card mem-board-card"
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          tabIndex={-1}
          initial={reduce ? false : { opacity: 0, y: 22, scale: 0.96, rotate: -1.4 }}
          animate={{ opacity: 1, y: 0, scale: 1, rotate: 0 }}
          transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 260, damping: 24 }}
        >
          <span className="meal-result-tape" aria-hidden="true" />
          <svg className="meal-result-doodle is-star" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 2.5l2.6 6.1 6.6.6-5 4.3 1.5 6.5L12 16.5 6.3 20l1.5-6.5-5-4.3 6.6-.6z" />
          </svg>
          <svg className="meal-result-doodle is-sparkle" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 2c.7 5.4 4 8.7 9.4 9.4-5.4.7-8.7 4-9.4 9.4-.7-5.4-4-8.7-9.4-9.4C7.9 10.7 11.2 7.4 12 2z" />
          </svg>
          <svg className="meal-result-doodle is-swirl" viewBox="0 0 48 48" aria-hidden="true">
            <path d="M8 34c2-9 9-14 17-12s12 10 8 16-13 6-16 0 1-12 8-12 10 5 9 10" />
          </svg>

          <header className="meal-result-head">
            <span className="meal-result-kicker">长期记忆 · LONG-TERM MEMORY</span>
            <button type="button" className="meal-result-close" onClick={onClose} aria-label="关闭长期记忆卡片">
              <X size={16} />
            </button>
          </header>

          <div className="meal-result-scroll mem-board-scroll">
            <h2 id={titleId} className="mem-board-title">
              <NotebookPen size={17} aria-hidden="true" />健康搭子记住的事
            </h2>
            <p className="mem-board-lede">这些是你确认过的长期策略，健康搭子回答时会参考。你可以随时添加、修改或删掉。</p>

            {note && (
              <p className={`mem-board-note is-${note.tone}`} role={note.tone === "error" ? "alert" : "status"}>
                <span>{note.text}</span>
                <button type="button" onClick={() => setNote(null)} aria-label="关闭提示">
                  <X size={12} aria-hidden="true" />
                </button>
              </p>
            )}

            {demo ? (
              <p className="mem-board-empty">演示沙盒不保存长期记忆；登录后可以查看和管理。</p>
            ) : (
              <>
                <section className="mem-board-sec" aria-labelledby={`${titleId}-active`}>
                  <div className="mem-board-sec-head">
                    <h3 id={`${titleId}-active`}>已生效</h3>
                    <span>{query.isPending ? "正在读取…" : `${active.length} 条`}</span>
                  </div>
                  {active.length === 0 ? (
                    <p className="mem-board-empty">
                      {query.isPending ? "正在读取长期记忆…" : "还没有长期记忆。确认调整建议时会自动记下一条，也可以在下面手动添加。"}
                    </p>
                  ) : (
                    <ul className="mem-board-list">
                      {active.map((memory) => (
                        <li key={memory.id} className="mem-board-item">
                          {editing?.id === memory.id ? (
                            <form className="mem-board-edit" onSubmit={(event) => void submitEdit(event)}>
                              <ValueField
                                id={`${valueId}-${memory.id}`}
                                kind={editing.kind}
                                value={editing.value}
                                label={kindLabel(editing.kind)}
                                onChange={(value) => setEditing({ ...editing, value })}
                              />
                              <div className="mem-board-item-actions">
                                <button type="submit" className="mem-board-btn is-primary" disabled={busyId === memory.id}>
                                  {busyId === memory.id ? <Loader2 size={12} className="pp-spin" aria-hidden="true" /> : null}
                                  保存
                                </button>
                                <button type="button" className="mem-board-btn" onClick={() => setEditing(null)} disabled={busyId === memory.id}>
                                  取消
                                </button>
                              </div>
                            </form>
                          ) : (
                            <>
                              {renderItemMain(memory)}
                              <div className="mem-board-item-actions">
                                <button type="button" className="mem-board-btn" onClick={() => { setEditing({ id: memory.id, kind: memory.kind, value: memory.value }); setNote(null); }}>
                                  改
                                </button>
                                <button type="button" className="mem-board-btn is-danger" onClick={() => void runItemAction(memory.id, "delete", "已删掉这条长期记忆。")} disabled={busyId === memory.id}>
                                  {busyId === memory.id ? <Loader2 size={12} className="pp-spin" aria-hidden="true" /> : "删"}
                                </button>
                              </div>
                            </>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                {pending.length > 0 && (
                  <section className="mem-board-sec" aria-labelledby={`${titleId}-pending`}>
                    <div className="mem-board-sec-head">
                      <h3 id={`${titleId}-pending`}>搭子想记住的</h3>
                      <span>{pending.length} 条待确认</span>
                    </div>
                    <ul className="mem-board-list">
                      {pending.map((memory) => (
                        <li key={memory.id} className="mem-board-item is-pending">
                          {renderItemMain(memory)}
                          <div className="mem-board-item-actions">
                            <button type="button" className="mem-board-btn is-primary" onClick={() => void runItemAction(memory.id, "confirm", "已确认，这条会作为长期策略。")} disabled={busyId === memory.id}>
                              确认
                            </button>
                            <button type="button" className="mem-board-btn" onClick={() => void runItemAction(memory.id, "reject", "已忽略这条建议。")} disabled={busyId === memory.id}>
                              不用
                            </button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}

                <form className="mem-board-add" onSubmit={(event) => void submitAdd(event)} noValidate>
                  <div className="mem-board-sec-head">
                    <h3>记一条新的</h3>
                  </div>
                  <div className="mem-board-add-row">
                    <label className="mem-board-field" htmlFor={`${valueId}-kind`}>
                      <span>类型</span>
                      <select id={`${valueId}-kind`} value={draft.kind} onChange={(event) => changeDraftKind(event.target.value as AgentMemoryKind)}>
                        {KIND_OPTIONS.map((option) => <option key={option.kind} value={option.kind}>{option.label}</option>)}
                      </select>
                    </label>
                    <ValueField id={valueId} kind={draft.kind} value={draft.value} onChange={(value) => setDraft({ ...draft, value })} />
                    <button type="submit" className="mem-board-btn is-primary mem-board-add-btn" disabled={adding || !draft.value.trim()}>
                      {adding ? <Loader2 size={13} className="pp-spin" aria-hidden="true" /> : <Plus size={13} aria-hidden="true" />}
                      记下来
                    </button>
                  </div>
                  <p className="mem-board-hint">同类型的旧策略会被新的一条替换；忌口和过敏请在资料里改，不走长期记忆。</p>
                </form>
              </>
            )}

            <p className="mem-board-foot">未经你确认的内容不会写进这里；这里的策略只用于解释和推荐，不会绕过你在计划页的确认。</p>
          </div>
        </motion.div>
      </div>
    </div>,
    document.body,
  );
}
