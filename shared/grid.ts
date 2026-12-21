/**
 * 启动台的纯计算逻辑：响应式档位、分页、页码钳制、搜索过滤。
 * 放在 shared/ 里是为了让屏幕组件和单元测试共用同一份实现。
 */

/** 桌面宽屏档位的列数与行数：7 × 5 = 35 个图标 */
export const DEFAULT_COLUMNS = 7;
export const DEFAULT_ROWS = 5;
/** 桌面宽屏档位每页项目数 */
export const PAGE_SIZE = DEFAULT_COLUMNS * DEFAULT_ROWS;

/** 响应式布局档位：按网格区域的实际宽高从宽到窄匹配 */
export interface LayoutTier {
  readonly id: "wide" | "medium" | "compact" | "mobile";
  readonly columns: number;
  readonly rows: number;
  /** 项目图标边长（px） */
  readonly iconSize: number;
  /** 进入该档位所需的最小网格宽度与高度（px）；最后兜底档位为 0 */
  readonly minWidth: number;
  readonly minHeight: number;
}

/**
 * 档位表，按从宽到窄排序。
 * 阈值按「图标 + 名称 + 上下留白」能放进一行算出来，低于阈值就降档并缩小图标。
 */
export const LAYOUT_TIERS: readonly LayoutTier[] = [
  { id: "wide", columns: 7, rows: 5, iconSize: 80, minWidth: 840, minHeight: 640 },
  { id: "medium", columns: 6, rows: 4, iconSize: 64, minWidth: 620, minHeight: 440 },
  { id: "compact", columns: 5, rows: 4, iconSize: 48, minWidth: 460, minHeight: 360 },
  { id: "mobile", columns: 4, rows: 5, iconSize: 40, minWidth: 0, minHeight: 0 },
];

/** 兜底档位（最小屏幕 / 首次测量前） */
export const MOBILE_TIER = LAYOUT_TIERS[LAYOUT_TIERS.length - 1];

/**
 * 按网格区域实际宽高选择档位：取第一个宽高都满足的档位，都不满足用最小档。
 * 宽高相等时优先更宽的档位（即两轴同时够才升级，避免高窗口宽不足时挤成一条）。
 */
export function resolveLayoutTier(width: number, height: number): LayoutTier {
  for (const tier of LAYOUT_TIERS) {
    if (width >= tier.minWidth && height >= tier.minHeight) return tier;
  }
  return MOBILE_TIER;
}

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
 * 把一页的项目排成固定 rows × columns 的格子，空位用 null 占位。
 * 固定格子数保证「第几行第几个」的位置不随每页项目数量变化。
 */
export function layoutPage<T>(
  items: readonly T[],
  columns = DEFAULT_COLUMNS,
  rows = DEFAULT_ROWS,
): (T | null)[][] {
  const grid: (T | null)[][] = [];
  for (let r = 0; r < rows; r++) {
    const row: (T | null)[] = [];
    for (let c = 0; c < columns; c++) {
      row.push(items[r * columns + c] ?? null);
    }
    grid.push(row);
  }
  return grid;
}
