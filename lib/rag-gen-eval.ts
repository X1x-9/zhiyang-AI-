// Pure scoring helpers for the RAG generation-quality comparison (with vs without retrieval).
// These are proxy indicators only, not a substitute for human review.

export type GenEvalPassage = { index: number; content: string };
export type GenEvalSpec = { terms?: string[]; groups?: string[][] };

export function normalizeEvalText(text: string): string {
  return text.toLowerCase().replace(/\s+/g, "").replace(/[～~〜—–－−]/g, "-");
}

export function hasExpectedTerm(text: string, terms: string[]): boolean {
  const norm = normalizeEvalText(text);
  return terms.some(term => {
    const t = normalizeEvalText(term);
    return t.length > 0 && norm.includes(t);
  });
}

export function hitsExpected(answer: string, spec: GenEvalSpec): boolean {
  if (spec.groups?.length) return spec.groups.every(group => hasExpectedTerm(answer, group));
  return hasExpectedTerm(answer, spec.terms ?? []);
}

export function citationIndexes(answer: string): number[] {
  return [...new Set(Array.from(answer.matchAll(/\[(\d{1,2})\]/g), m => Number(m[1])))].sort((a, b) => a - b);
}

export function invalidCitations(answer: string, passages: GenEvalPassage[]): number[] {
  const allowed = new Set(passages.map(p => p.index));
  return citationIndexes(answer).filter(i => !allowed.has(i));
}

export function groundedCitations(answer: string, passages: GenEvalPassage[], spec: GenEvalSpec): boolean {
  const cited = citationIndexes(answer).filter(i => passages.some(p => p.index === i));
  if (!cited.length) return false;
  return cited.some(i => {
    const passage = passages.find(p => p.index === i);
    return passage ? hitsExpected(passage.content, spec) : false;
  });
}

export function looksLikeRefusal(answer: string): boolean {
  const norm = normalizeEvalText(answer);
  return /无法确认|无法判断|无法回答|无法提供|不能确定|不确定|没有找到|未找到|没有足够|没有相关|缺乏.{0,8}依据|没有依据|查不到|知识库.{0,6}没有|资料中?没有|无法给出|不能给出|无法评估|不能评估/.test(norm);
}

export function rate(flags: boolean[]): number {
  if (!flags.length) return 0;
  return Number((flags.filter(Boolean).length / flags.length).toFixed(4));
}
