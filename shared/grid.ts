/**
 * 启动台的纯计算逻辑：分页、页码钳制、搜索过滤。
 * 放在 shared/ 里是为了让屏幕组件和单元测试共用同一份实现。
 */

/** 每页列数：与 Launchpad 的 6 列视觉对齐 */
export const COLUMNS = 6;
/** 每页行数：桌面端 6 × 4 = 24 个图标 */
export const ROWS = 4;
/** 每页项目数 */
export const PAGE_SIZE = COLUMNS * ROWS;

/** 构建过滤条件所需的项目字段子集 */
export interface SearchableProject {
  readonly displayName: string;
  readonly rootPath: string;
}

/**
 * 把项目列表切成固定大小的页。
 * 不改变顺序：数组顺序即 Paseo 原生返回的添加时间顺序（旧 → 新）。
 */
export function chunkPages<T>(items: readonly T[], pageSize = PAGE_SIZE): T[][] {
  const pages: T[][] = [];
  for (let i = 0; i < items.length; i += pageSize) {
    pages.push(items.slice(i, i + pageSize));
  }
  return pages;
}

/** 把页码钳制到合法范围；没有任何页时固定返回 0。 */
export function clampPage(page: number, pageCount: number): number {
  if (pageCount <= 0) return 0;
  return Math.min(Math.max(page, 0), pageCount - 1);
}

/** 判断项目是否匹配搜索词：忽略大小写和首尾空格，匹配显示名或根路径。 */
export function matchesProject(project: SearchableProject, query: string): boolean {
  const keyword = query.trim().toLowerCase();
  if (!keyword) return true;
  return (
    project.displayName.toLowerCase().includes(keyword) ||
    project.rootPath.toLowerCase().includes(keyword)
  );
}

/**
 * 把一页的项目排成固定 ROWS × COLUMNS 的格子，空位用 null 占位。
 * 固定格子数保证「第几行第几个」的位置不随每页项目数量变化。
 */
export function layoutPage<T>(items: readonly T[]): (T | null)[][] {
  const rows: (T | null)[][] = [];
  for (let r = 0; r < ROWS; r++) {
    const row: (T | null)[] = [];
    for (let c = 0; c < COLUMNS; c++) {
      row.push(items[r * COLUMNS + c] ?? null);
    }
    rows.push(row);
  }
  return rows;
}
