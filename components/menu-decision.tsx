"use client";

import * as React from "react";
import { Check, ChevronDown, CircleAlert, ReceiptText, ArrowUpRight } from "lucide-react";
import { beanReference, priceSources } from "@/lib/meal-catalog";
import { costLabel, type DietDecision, type MenuOption, type PriceOrigin } from "@/lib/meal-planner";

function portionTag(source: PriceOrigin | undefined, cost: number | null, market?: DietDecision["market"]) {
  if (cost === null || !source) return "";
  if (source === "own") return "（手填）";
  if (source === "regional") return market ? "（" + market.area + "）" : "";
  if (source === "recent") return market ? "（" + market.area + "近期）" : "（近期采集）";
  if (source === "national") return "（全国中位）";
  return "";
}

function OptionBreakdown({ selected, market }: { selected: MenuOption; market?: DietDecision["market"] }) {
  const sources = Array.from(new Set(selected.meals.flatMap(m => m.sources)));
  return (
    <details className="dm-breakdown">
      <summary><ReceiptText size={15}/>分餐费用与估算依据<ChevronDown size={14}/></summary>
      <dl>
        {selected.meals.map(meal => <div key={meal.label}>
          <dt>{meal.label}</dt>
          <dd>{meal.portions.map(p => p.name + " " + costLabel(p.cost) + portionTag(p.source, p.cost, market)).join(" ＋ ")}</dd>
          <dd>{costLabel(meal.cost)}</dd>
        </div>)}
      </dl>
      <p>食材参考库按估计份量折算，实际份量、用油与做法可能不同。食堂价按整份购买，家常主料按估计采购量计算。参考价不代表所在城市的实时售价。</p>
      <ul>
        {selected.meals.some(m => m.title.includes("绿豆")) && <li>
          <a href={beanReference} target="_blank" rel="noreferrer">食物成分表 · 绿豆与绿豆芽<ArrowUpRight size={12}/></a>
          <span>干绿豆与熟豆按重量约 1 比 2.5 折算。</span>
        </li>}
        {sources.map(key => {
          if (key === "regional") return market ? <li key={key}>
            <a href={market.url} target="_blank" rel="noreferrer">{market.source} · {market.period ?? market.date}<ArrowUpRight size={12}/></a>
            {market.weekly && <a href={market.weekly.url} target="_blank" rel="noreferrer">重庆蔬菜零售周报 · {market.weekly.date}<ArrowUpRight size={12}/></a>}
            <span>采用生成时的{market.area}样本价{market.cached ? "（缓存）" : ""}，重新生成时更新。</span>
          </li> : null;
          if (key === "recent") return market ? <li key={key}>
            <a href={market.url} target="_blank" rel="noreferrer">{market.source} · {market.date}<ArrowUpRight size={12}/></a>
            <span>{market.stale ? `最新公告已超出时效，采用${market.area}近期采集价（数据截至 ${market.date}）` : `最新公告未覆盖的品种，沿用${market.area}最近一次采集价`}，属于近期参考，不是最新公示价。</span>
          </li> : null;
          if (key === "national") return <li key={key}>
            <strong>全国多地近期采集中位价</strong>
            <span>{market?.area ?? "当地"}公告和近期采集没覆盖的品种，取其他已接入地区最近一期公开价的中位数作通用参考，不是当地公示价。</span>
          </li>;
          const s = priceSources[key];
          return <li key={key}>
            {s.url ? <a target="_blank" rel="noreferrer" href={s.url}>{s.label}<ArrowUpRight size={12}/></a> : <strong>{s.label}</strong>}
            <span>{s.note}</span>
          </li>;
        })}
      </ul>
    </details>
  );
}

export function MenuDecision({ decision, busy, onChoose }: {
  decision: DietDecision;
  busy: boolean;
  onChoose: (id: string) => Promise<void>;
}) {
  const [pending, setPending] = React.useState<string | null>(null);
  const selected = decision.options.find(o => o.id === decision.selected);
  if (!selected) return null;
  const who = decision.selectedBy === "agent" ? "AI 选定" : decision.selectedBy === "user" ? "你选定的搭配" : "按条件匹配";
  return (
    <details className="dm-choice">
      <summary>
        <span className="dm-choice-label"><strong>为什么这样安排？</strong>
          <small>{who} · 方案 {selected.id} · {decision.options.length} 套可选</small>
        </span>
        <span className="dm-total">{costLabel(selected.cost)}<small>{decision.budget === null ? " 全天参考" : " / " + costLabel(decision.budget)}</small></span>
        <ChevronDown size={17}/>
      </summary>
      <div className="dm-choice-body">
        <p className="dm-constraints">{decision.constraints.join(" · ")}</p>
        <ul className="dm-reasons">
          {selected.reasons.map(t => <li key={t}>
            {t.includes("差距") ? <CircleAlert size={14}/> : <Check size={14}/>}{t}
          </li>)}
        </ul>
        <p className="dm-hint">排除了 {decision.excluded} 个已知食材冲突的组合。
          {decision.budget !== null && decision.unpriced > 0 && "另有 " + decision.unpriced + " 个组合缺价，未参与预算筛选。"}
        </p>
        <div className="dm-comparison" role="list" aria-label="可选的一日餐食">
          {decision.options.map(option => (
            <div key={option.id} role="listitem" className={"dm-option" + (selected.id === option.id ? " is-selected" : "")}>
              <div className="dm-opt-name"><b>{option.id}</b><strong>{option.label}</strong></div>
              <div className="dm-opt-list">
                {option.meals.map(m => <div key={m.label}><span>{m.label}</span>{m.title}</div>)}
              </div>
              <div className="dm-opt-metrics">
                <strong>{costLabel(option.cost)}</strong>
                {option.energy !== null && <span>约 {option.energy} kcal</span>}
                {option.protein !== null && <span>蛋白质约 {option.protein} g</span>}
              </div>
              {selected.id === option.id
                ? <span className="dm-opt-current"><Check size={14}/>当前搭配</span>
                : <button className="dm-select" type="button" disabled={busy} onClick={() => setPending(option.id)}
                    aria-label={"选择方案 " + option.id}>选这套</button>}
            </div>
          ))}
        </div>
        {pending && <div className="dm-confirm" role="group" aria-label="确认切换搭配">
          <p>选择方案 {pending} 会启用一个新版本，并结束临时调整。旧版仍可在历史中查看。</p>
          <button className="dm-link" type="button" onClick={() => setPending(null)} disabled={busy}>取消</button>
          <button className="dm-submit" type="button" disabled={busy} onClick={async () => {
            await onChoose(pending); setPending(null);
          }}>{busy ? "保存中…" : "确认并启用"}</button>
        </div>}
        <OptionBreakdown selected={selected} market={decision.market}/>
      </div>
    </details>
  );
}
