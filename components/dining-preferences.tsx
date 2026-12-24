"use client";

import * as React from "react";
import type { MealFeedback } from "@/lib/behavior-signals";
import { Check, ChevronDown, CircleAlert, Loader2, Pencil, Plus, Sparkles, X } from "lucide-react";
import {
  activeMemories, addMemory, diningDefaults, maxMemories, memoryLabels, sceneNames, scopeLabels,
  type DiningScene, type DiningSettings, type FoodMemory,
} from "@/lib/dining";
import { mergeDiningText, parseDiningText, type DiningIntent } from "@/lib/dining-intent";
import { readAvoidance } from "@/lib/food-rules";
import { priceSources } from "@/lib/meal-catalog";
import { searchPrices } from "@/lib/price-search";
import type { DietDecision } from "@/lib/meal-planner";
import type { SpaceProfile } from "@/lib/space";

const blank: FoodMemory = { food: "", kind: "prefer", scope: "always" };

function MemoryEditor({ settings, onChange }: {
  settings: DiningSettings; onChange: (memories: FoodMemory[]) => void;
}) {
  const [entry, setEntry] = React.useState<FoodMemory>(blank);
  const [editing, setEditing] = React.useState<number | null>(null);
  const [notice, setNotice] = React.useState("");
  const memories = activeMemories(settings);
  const input = React.useRef<HTMLInputElement>(null);
  function reset() {
    setEntry(blank);
    setEditing(null);
    setNotice("");
  }
  function save() {
    const food = entry.food.trim();
    const scan = readAvoidance(food);
    if (!food || !scan.keys.length || scan.unknown.length) {
      setNotice("请填一个能识别的食材名，例如鸡蛋、豆腐或西兰花。");
      input.current?.focus();
      return;
    }
    const next = addMemory(memories.filter((_, i) => i !== editing), { ...entry, food });
    if (next.length > maxMemories) {
      setNotice("最多可保留 " + maxMemories + " 条偏好，请先整理已有记录。");
      return;
    }
    onChange(next);
    reset();
    setNotice("已加入草稿，保存资料后生效。");
  }
  return (
    <details className="dm-fold">
      <summary><span>食物偏好</span><small>{memories.length ? memories.length + " 条" : "告诉我喜欢吃什么"}</small><ChevronDown size={16} /></summary>
      <p className="dm-hint">“少选”只影响排序。“避开”会排除相关组合。过敏原请填写在上方专栏。</p>
      <div className="dm-entry">
        <input ref={input} aria-label="偏好食材" maxLength={30} placeholder="如西兰花" value={entry.food}
          onChange={e => setEntry({ ...entry, food: e.target.value })} onKeyDown={e => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); save(); }
          }} />
        <select aria-label="偏好方式" value={entry.kind} onChange={e => setEntry({ ...entry, kind: e.target.value as FoodMemory["kind"] })}>
          {Object.entries(memoryLabels).map(([key, text]) => <option key={key} value={key}>{text}</option>)}
        </select>
        <select aria-label="生效时间" value={entry.scope} onChange={e => setEntry({ ...entry, scope: e.target.value as FoodMemory["scope"] })}>
          {Object.entries(scopeLabels).map(([key, text]) => <option key={key} value={key}>{text}</option>)}
        </select>
        <button type="button" className="dm-submit" onClick={save}>
          {editing === null ? <Plus size={14} /> : <Check size={14} />}{editing === null ? "添加" : "更新"}
        </button>
      </div>
      {editing !== null && <button className="dm-link" type="button" onClick={reset}>取消编辑</button>}
      {notice && <p className="dm-hint" role="status">{notice}</p>}
      <ul className="dm-memory-list">
        {memories.map((m, i) => (
          <li key={m.food + i}>
            <strong>{m.food}</strong>
            <span>{memoryLabels[m.kind]} · {scopeLabels[m.scope]}</span>
            <button type="button" aria-label={"编辑偏好 " + m.food} onClick={() => {
              setEditing(i); setEntry(m); setNotice(""); input.current?.focus();
            }}><Pencil size={14}/></button>
            <button type="button" aria-label={"删除偏好 " + m.food} onClick={() => {
              onChange(memories.filter((_, n) => n !== i)); reset();
            }}><X size={16}/></button>
          </li>
        ))}
      </ul>
      <div className="dm-foot">
        <p className="dm-hint">本周到周日结束（北京时间）。一次偏好只在成功生成后移除。</p>
        {memories.length > 0 && <button type="button" className="dm-link" onClick={() => { reset(); onChange([]); }}>清空偏好</button>}
      </div>
    </details>
  );
}

function PriceEditor({ settings, onChange, market, city, pricing }: {
  market: DietDecision["market"]; city: string; pricing?: boolean;
  settings: DiningSettings; onChange: (prices: Record<string, number>) => void;
}) {
  const [filter, setFilter] = React.useState("");
  const [open, setOpen] = React.useState(false);
  const count = Object.keys(settings.prices).length;
  const rows = React.useMemo(() => open ? searchPrices(filter, settings.prices) : [], [open, filter, settings.prices]);
  const fallbackCount = market ? Object.keys(market.fallback ?? {}).length : 0;
  const localCount = market ? Object.keys(market.values).length - fallbackCount : 0;
  return (
    <details className="dm-fold" onToggle={e => setOpen(e.currentTarget.open)}>
      <summary><span>本地单价</span><small role="status">{pricing ? "正在获取地区报价…" : market ?
        market.area + " · " + localCount + " 项" + (market.stale ? "近期" : "") + (fallbackCount ? " · " + fallbackCount + " 项全国参考" : "") + (market.cached ? "（缓存）" : "") :
        city ? "暂无地区报价 · 使用内置参考价" : "填写城市后匹配报价"}</small><ChevronDown size={16} /></summary>
      {open && <>
        {market && <div className="dm-source-links">
          <a href={market.url} target="_blank" rel="noreferrer">{market.source} · {market.period ?? market.date}</a>
          {market.weekly && <a href={market.weekly.url} target="_blank" rel="noreferrer">重庆蔬菜零售周报 · {market.weekly.date}</a>}
          <span className="dm-hint">{market.area.endsWith("市") && !city.includes(market.area.slice(0,-1)) && market.area !== "重庆市" ? "同省城市样本，" : ""}{market.stale ? "最新公告已超出时效，当前优先用该地区最近一次采集价；" : "按公告更新；"}公告没覆盖的品种依次用本省近期采集价、其他地区近期采集中位价、内置参考价或通用估算价补齐，均不是当地公示价。{market.cached && "当前为缓存报价。"}</span>
        </div>}
        <p className="dm-hint">按所列单位填写人民币价格，留空使用自动匹配价（手填优先）。设置预算后按估算价筛选组合。</p>
        <input type="search" className="dm-find" aria-label="查找食材单价" placeholder="搜猪肉、鸡胸肉、西红柿，或输入「食堂 猪肉」" value={filter}
          onChange={e => setFilter(e.target.value)} onKeyDown={e => { if (e.key === "Enter") e.preventDefault(); }} />
        <div className="dm-price-filters" role="group" aria-label="单价快捷筛选">
          {["全部", "肉类", "水产", "蛋奶", "蔬菜", "主食", "水果", "食堂", "已填"].map(label => {
            const value = label === "全部" ? "" : label;
            return <button type="button" key={label} aria-pressed={filter === value}
              onClick={() => setFilter(filter === value ? "" : value)}>{label}</button>;
          })}
          <small role="status">{rows.length} 项</small>
        </div>
        <div key={filter} className="dm-prices" tabIndex={0} role="region" aria-label="价格清单">
          {!rows.length && <p className="dm-hint">{filter === "已填" ? "还没有填写本地单价。" : "暂无匹配项，可从上方分类查看已收录的食材。"}</p>}
          {rows.map(({ id, quote: p }) => {
            const local = market?.values[id];
            const fallback = market?.fallback?.[id];
            const weekly = market?.weekly?.items.includes(id) ?? false;
            const recent = market?.recent?.[id];
            return <label key={id}>
              <span>{p.name}<small>{id.startsWith("campus-") ? "食堂" : "采购"} · 每{p.unit}</small></span>
              <span>{local !== undefined ? (fallback ? <>全国中位 ¥{local.toFixed(2)}
                  <small>{fallback.areas} 个地区 · {fallback.date}</small></> : <>{market?.area} ¥{local.toFixed(2)}
                  <small>{weekly ? market?.weekly?.date + " 周报" : recent ?? market?.period ?? market?.date}{market?.stale || recent ? " · 近期" : ""}</small></>) :
                p.price === null ? "待填单价" : (p.source === "generic" ? "通用 ¥" : "参考 ¥") + p.price.toFixed(2)}
                {settings.prices[id] !== undefined && <small>优先用手填价</small>}</span>
              <input type="number" aria-label={p.name + "每" + p.unit + "价格"} min={0} max={9999} step="0.01" inputMode="decimal"
                placeholder="元" value={settings.prices[id] ?? ""} onChange={e => {
                  const prices = { ...settings.prices };
                  if (e.target.value === "") delete prices[id];
                  else if (Number.isFinite(e.target.valueAsNumber)) prices[id] = e.target.valueAsNumber;
                  onChange(prices);
                }}/>
            </label>;
          })}
        </div>
        <div className="dm-foot">
          <div className="dm-source-links">
            {Object.values(priceSources).filter(s => s.url).map(s =>
              <a href={s.url} key={s.label} target="_blank" rel="noreferrer">{s.label}</a>)}
          </div>
          {!!count && <button type="button" className="dm-link" onClick={() => onChange({})}>恢复参考价</button>}
        </div>
      </>}
    </details>
  );
}

export function DiningPreferences({ profile, onChange, preview, disabled, feedback, pricing }: {
  pricing?: boolean;
  feedback?: MealFeedback;
  profile: SpaceProfile; onChange: (next: SpaceProfile) => void; preview: DietDecision; disabled: boolean;
}) {
  const settings = profile.dining ?? diningDefaults();
  const patch = (data: Partial<DiningSettings>) => onChange({ ...profile, dining: { ...settings, ...data } });
  const [description, setDescription] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [result, setResult] = React.useState<{ intent: DiningIntent; modelUsed: boolean } | null>(null);
  const [message, setMessage] = React.useState("");
  async function interpret() {
    if (!description.trim() || busy) return;
    setBusy(true); setResult(null); setMessage("");
    try {
      const response = await fetch("/api/profile/interpret", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: description.trim() }),
      });
      if (!response.ok) throw new Error();
      setResult(await response.json());
    } catch {
      setResult({ intent: parseDiningText(description), modelUsed: false });
    } finally { setBusy(false); }
  }
  const info = result?.intent;
  const observations = !info ? [] : [
    ...(info.scene ? ["用餐 · " + sceneNames[info.scene]] : []),
    ...(info.vegetarian ? ["按纯素筛选"] : []),
    ...(info.budget ? ["每日上限 ¥" + info.budget] : []),
    ...info.allergies.map(food => "过敏原 · " + food),
    ...info.exclusions.map(food => "避开 · " + food),
    ...info.memories.map(m => memoryLabels[m.kind] + " · " + m.food + "（" + scopeLabels[m.scope] + "）"),
  ];
  return (
    <fieldset className="dm-profile" disabled={disabled}>
      <legend className="sr-only">用餐条件与偏好</legend>
      <div className="dm-scene" role="group" aria-label="常用餐方式">
        <span>通常在哪儿吃？</span>
        <div>
          {Object.entries(sceneNames).map(([key, name]) => (
            <button type="button" key={key} aria-pressed={settings.scene === key} onClick={() => patch({ scene: key as DiningScene })}>{name}</button>
          ))}
        </div>
      </div>
      <label className="dm-allergies">食物过敏原
        <input className="ms-input" value={settings.allergies} maxLength={100} placeholder="如花生、牛奶。没有可留空"
          onChange={e => patch({ allergies: e.target.value })} />
      </label>
      <p className="dm-hint">系统仅核对已知食材。调味料、隐藏配料和交叉接触仍需向商家确认。</p>
      <details className="dm-fold">
        <summary><Sparkles size={15} /><span>用一句话填条件</span><small>先核对，再填入</small><ChevronDown size={16} /></summary>
        <textarea aria-label="描述饮食需求" maxLength={240} rows={3} disabled={busy} value={description}
          placeholder="我对花生过敏，平时吃食堂，每天预算 30 元，这周少吃牛肉。"
          onChange={e => { setDescription(e.target.value); setResult(null); setMessage(""); }}/>
        <div className="dm-foot">
          <p className="dm-hint">仅发送这段文字做解析，别填写身份信息。</p>
          <button className="dm-submit" type="button" onClick={interpret} disabled={busy || !description.trim()}>
            {busy && <Loader2 size={14} className="animate-spin" />}{busy ? "提取中…" : "提取条件"}
          </button>
        </div>
        {result && info && <div className="dm-review" role="status">
          <strong>{result.modelUsed ? "AI 与规则提取" : "规则提取"} · 请逐项核对</strong>
          {observations.length ? <ul>{observations.map((line,i) => <li key={i}>{line}</li>)}</ul> : <p>未找到明确条件，可直接填写上方的表单。</p>}
          {!!info.uncertain.length && <p>未识别，需手动核对「{info.uncertain.join("、")}」</p>}
          <div className="dm-foot">
            <button type="button" className="dm-link" onClick={() => setResult(null)}>取消</button>
            {!!observations.length && <button type="button" className="dm-submit" onClick={() => {
              const next = mergeDiningText(profile, info);
              if (!next) { setMessage("现有内容过长，请先整理偏好或忌口。"); return; }
              onChange(next); setResult(null); setDescription(""); setMessage("已填入草稿，核对后请保存资料。");
            }}>填入草稿</button>}
          </div>
        </div>}
        {message && <p className="dm-hint" role="status">{message}</p>}
      </details>
      {feedback?.removed.filter(s => !settings.memories.some(m => m.food === s.food) && settings.memories.length < maxMemories).map(s =>
        <div className="dm-foot dm-history" key={s.food}>
          <p>最近的主动换餐中，有 {s.count} 次换掉了含{s.food}的搭配。要先试一周吗？</p>
          <button className="dm-link" type="button" onClick={() => patch({
            memories: addMemory(settings.memories, { food: s.food, scope: "week", kind: "limit" }),
          })}>本周少选{s.food}</button>
        </div>
      )}
      {feedback && feedback.campusChoices >= 2 && settings.scene === "auto" && (
        <div className="dm-foot dm-history">
          <p>你有 {feedback.campusChoices} 次主动选择了食堂搭配。</p>
          <button className="dm-link" type="button" onClick={() => patch({ scene: "campus" })}>改为食堂用餐</button>
        </div>
      )}
      <MemoryEditor settings={settings} onChange={memories => patch({ memories })} />
      <PriceEditor settings={settings} onChange={prices => patch({ prices })} market={preview.market} city={profile.city.trim()} pricing={pricing} />
      {profile.diet && <div className={"dm-live" + (preview.notice ? " is-warning" : "")} role="status">
        {preview.notice ? <CircleAlert size={16}/> : <Check size={16}/>}
        <span>{preview.notice || "草稿可组合 " + preview.options.length + " 套方案" +
          (preview.excluded ? "，已排除 " + preview.excluded + " 个冲突组合" : "") +
          (preview.budget !== null && preview.unpriced ? "，跳过 " + preview.unpriced + " 个缺价组合" : "") + "。"}</span>
      </div>}
    </fieldset>
  );
}
