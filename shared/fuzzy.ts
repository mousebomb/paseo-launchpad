/**
 * 项目搜索匹配：规则对齐 Paseo 0.22.1 新建工作区「搜索项目」的文本匹配引擎。
 *
 * 规则摘要（按匹配质量从高到低分档）：
 * 0 完全相等
 * 1 完整词命中（命中片段首尾都是词边界）
 * 2 前缀命中
 * 3 词首命中（从某个词的边界开始，但后面不是词边界）
 * 4 词内命中（命中片段前后都在词内部）
 * 5 散落子序列（按顺序出现即可，可跨多个字符；但不跨候选文本里的空白）
 *
 * 查询按空白拆成多个词，每个词都要在任一字段里命中；
 * 多个词的分数累加后按 tier → offset → spread 升序排序。
 * 与 Paseo 项目选择器一致，不启用拼写容错（typoTolerant）。
 */

/** 匹配得分：tier 越小越好；offset 是命中起点；spread 是命中跨度 */
export interface MatchScore {
  readonly tier: number;
  readonly offset: number;
  /** 完全相等时没有跨度，累加时用 token 长度兜底 */
  readonly spread?: number;
}

/** 用于匹配的项目文本字段 */
export interface MatchableProject {
  readonly displayName: string;
  readonly rootPath: string;
}

const TIER_EXACT = 0;
const TIER_WORD = 1;
const TIER_PREFIX = 2;
const TIER_WORD_START = 3;
const TIER_INSIDE_WORD = 4;
const TIER_SUBSEQUENCE = 5;

/** 词边界字符判断：非字母数字（含字符串首尾）都算边界 */
function isBoundaryChar(char: string | undefined): boolean {
  return char === undefined || !/[a-z0-9]/.test(char);
}

/** 在文本里找一段连续子串，返回最靠前的匹配及分档 */
function matchSubstring(token: string, text: string): MatchScore | null {
  let best: MatchScore | null = null;
  let from = 0;
  while (from <= text.length - token.length) {
    const offset = text.indexOf(token, from);
    if (offset === -1) break;
    const before = offset > 0 ? text[offset - 1] : undefined;
    const after = text[offset + token.length];
    const atStart = offset === 0;
    const startsAtBoundary = atStart || isBoundaryChar(before);
    const endsAtBoundary = after === undefined || isBoundaryChar(after);
    let tier: number;
    if (startsAtBoundary && endsAtBoundary) {
      tier = TIER_WORD;
    } else if (atStart) {
      tier = TIER_PREFIX;
    } else if (startsAtBoundary) {
      tier = TIER_WORD_START;
    } else {
      tier = TIER_INSIDE_WORD;
    }
    const score: MatchScore = { tier, offset };
    if (!best || compareMatchScores(score, best) < 0) best = score;
    from = offset + 1;
  }
  return best;
}

/** 散落子序列匹配：字符按顺序出现即可；候选文本里的空白会把进度清零 */
function matchSubsequence(token: string, text: string): MatchScore | null {
  let matched = 0;
  let first = -1;
  let last = -1;
  for (let i = 0; i < text.length && matched < token.length; i += 1) {
    if (/\s/u.test(text[i])) {
      matched = 0;
      first = -1;
      last = -1;
    } else if (text[i] === token[matched]) {
      if (first === -1) first = i;
      last = i;
      matched += 1;
    }
  }
  if (matched !== token.length || first === -1) return null;
  return { tier: TIER_SUBSEQUENCE, offset: first, spread: last - first + 1 };
}

/** 单个查询词匹配单个字段：完全相等 > 连续子串 > 散落子序列 */
export function scoreMatch(token: string, text: string): MatchScore | null {
  if (!token) return { tier: TIER_EXACT, offset: 0 };
  const lowerToken = token.toLowerCase();
  const lowerText = text.toLowerCase();
  if (lowerText === lowerToken) return { tier: TIER_EXACT, offset: 0 };
  return matchSubstring(lowerToken, lowerText) ?? matchSubsequence(lowerToken, lowerText);
}

/** 匹配得分排序：tier → offset → spread 依次升序 */
export function compareMatchScores(a: MatchScore, b: MatchScore): number {
  if (a.tier !== b.tier) return a.tier - b.tier;
  if (a.offset !== b.offset) return a.offset - b.offset;
  return (a.spread ?? 0) - (b.spread ?? 0);
}

/** 把查询拆成小写查询词 */
export function tokenizeQuery(query: string): string[] {
  return query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter((token) => token.length > 0);
}

/**
 * 多字段整体打分：每个查询词必须在至少一个字段中命中（不同词可以命中不同字段）。
 * 任一词不命中返回 null；空查询返回最高分空匹配。
 */
export function scoreTextFields(
  query: string,
  fields: readonly string[],
): MatchScore | null {
  const tokens = tokenizeQuery(query);
  if (tokens.length === 0) return { tier: TIER_EXACT, offset: 0, spread: 0 };
  let totalTier = TIER_EXACT;
  let totalOffset = 0;
  let totalSpread = 0;
  for (const token of tokens) {
    let best: MatchScore | null = null;
    for (const field of fields) {
      const score = scoreMatch(token, field);
      if (score && (!best || compareMatchScores(score, best) < 0)) best = score;
    }
    if (!best) return null;
    totalTier += best.tier;
    totalOffset += best.offset;
    totalSpread += best.spread ?? token.length;
  }
  return { tier: totalTier, offset: totalOffset, spread: totalSpread };
}

/** 项目搜索打分：同时匹配显示名与根路径，取更好的结果 */
export function scoreProject(project: MatchableProject, query: string): MatchScore | null {
  return scoreTextFields(query, [project.displayName, project.rootPath]);
}

/** 项目是否匹配搜索词：空查询匹配全部 */
export function matchesProject(project: MatchableProject, query: string): boolean {
  if (!query.trim()) return true;
  return scoreProject(project, query) !== null;
}

/** 搜索结果排序：先比匹配得分，同分按显示名排序（与 Paseo 项目选择器一致） */
export function compareProjectsForQuery(
  query: string,
  a: MatchableProject,
  b: MatchableProject,
): number {
  const scoreA = scoreProject(a, query);
  const scoreB = scoreProject(b, query);
  // 进入排序的项都已通过 where 过滤，这里只做兜底
  if (!scoreA || !scoreB) return Number(Boolean(scoreB)) - Number(Boolean(scoreA));
  return compareMatchScores(scoreA, scoreB) || a.displayName.localeCompare(b.displayName);
}
