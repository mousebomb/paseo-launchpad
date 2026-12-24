/**
 * 启动台拖拽排序的纯逻辑：合并主机保存的顺序、移动元素、指针坐标换算目标格、
 * 以及边缘自动翻页判定。不依赖 React Native，便于单元测试。
 */

/** 鼠标 / 触控笔按下后移动超过该距离（px）立即进入拖拽模式 */
export const DRAG_START_DISTANCE = 5;
/** 触屏长按进入拖拽模式的时长（ms），代码常量，可按手感调整 */
export const DRAG_LONG_PRESS_MS = 300;
/**
 * 长按候选期间允许的位移容差（px）：超过容差视为滑动而非长按。
 * 不大于翻页手势的起始死区（SWIPE_START_SLOP = 8），
 * 保证触屏上想翻页的滑动能先被网格翻页手势接管。
 */
export const DRAG_PRESS_MOVE_TOLERANCE = 8;
/** 指针进入网格左右边缘多宽的区域后开始计时自动翻页（px） */
export const DRAG_EDGE_MARGIN = 56;
/** 指针在边缘停留多久后自动翻页（ms） */
export const DRAG_EDGE_FLIP_DELAY_MS = 450;

/**
 * 把主机保存的项目顺序与 Paseo 当前项目列表合并：
 * - 保留已保存顺序中仍然存在的项目（去重）；
 * - 丢弃已不存在的项目；
 * - 新出现的项目按原生顺序追加到末尾。
 */
export function mergeProjectOrder(
  nativeKeys: readonly string[],
  savedKeys: readonly string[],
): string[] {
  const nativeSet = new Set(nativeKeys);
  const seen = new Set<string>();
  const merged: string[] = [];

  for (const key of savedKeys) {
    if (!nativeSet.has(key) || seen.has(key)) continue;
    seen.add(key);
    merged.push(key);
  }
  for (const key of nativeKeys) {
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(key);
  }
  return merged;
}

/** 判断两个顺序列表是否完全一致 */
export function sameOrder(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((key, index) => key === b[index]);
}

/**
 * 把 from 位置的元素移动到 to 位置，返回新数组（不修改原数组）。
 * 越界或原地移动时返回原数组的浅拷贝。
 */
export function moveItem<T>(items: readonly T[], from: number, to: number): T[] {
  const next = [...items];
  if (from === to || from < 0 || from >= items.length) return next;
  const [item] = next.splice(from, 1);
  const target = Math.min(Math.max(to, 0), next.length);
  next.splice(target, 0, item);
  return next;
}

/** 拖拽目标格计算所需的网格几何信息 */
export interface DropGeometry {
  /** 单页网格区域的宽高（px） */
  width: number;
  height: number;
  columns: number;
  rows: number;
  /** 当前页码（从 0 开始） */
  page: number;
  /** 每页格子数 */
  pageSize: number;
  /** 全部项目总数 */
  count: number;
}

/**
 * 把指针相对网格左上角的坐标换算成扁平列表中的插入边界下标 [0, count]。
 * 插在某个图标「之前」表示落在该图标左侧半边，落在右半边则插入到它之后；
 * 指针在空白格或网格外时按最近格子处理，落在末尾空白处返回 count（追加到最后）。
 */
export function resolveInsertionIndex(
  x: number,
  y: number,
  geometry: DropGeometry,
): number | null {
  const { width, height, columns, rows, page, pageSize, count } = geometry;
  if (count <= 0 || width <= 0 || height <= 0 || columns <= 0 || rows <= 0) return null;

  // 减一点余量，避免指针正好在右/下边缘时落到下一列/下一行
  const clampedX = Math.min(Math.max(x, 0), width - 0.001);
  const clampedY = Math.min(Math.max(y, 0), height - 0.001);
  const column = Math.min(columns - 1, Math.floor((clampedX / width) * columns));
  const row = Math.min(rows - 1, Math.floor((clampedY / height) * rows));
  const slot = page * pageSize + row * columns + column;
  // 末尾没有项目的空白格：追加到全部项目之后
  if (slot >= count) return count;

  // 按指针在格子左/右半边决定插到该图标之前还是之后
  const cellWidth = width / columns;
  const withinCellX = clampedX - column * cellWidth;
  return withinCellX < cellWidth / 2 ? slot : slot + 1;
}

/** 插入指示线几何计算参数 */
export interface InsertionLineGeometry {
  /** 当前页码（从 0 开始） */
  page: number;
  pageSize: number;
  columns: number;
  rows: number;
  /** 全部项目总数 */
  count: number;
  /** 单页宽度（px） */
  pageWidth: number;
  /** 单个格子宽高（px） */
  cellWidth: number;
  cellHeight: number;
}

/** 插入指示线在页面条中的位置（x 为竖线中心，top/height 已留出上下边距） */
export interface InsertionLinePosition {
  x: number;
  top: number;
  height: number;
}

/** 指示线上下各留出的内边距（px） */
const INSERT_LINE_INSET = 6;
/** 指示线半宽，用于把线条中心夹在页面左右边界内（px） */
const INSERT_LINE_HALF = 1.5;

/**
 * 把插入边界下标换算成页面条中当前页的竖线位置。
 * 边界指向本页某个项目时画在该项目左边框；指向本页末尾之后时画在最后一个项目右边框。
 * 返回的 x 是相对整条页面条的绝对坐标（已包含页码偏移），可直接放进页面条内渲染。
 */
export function resolveInsertionLine(
  insertIndex: number,
  geometry: InsertionLineGeometry,
): InsertionLinePosition | null {
  const { page, pageSize, columns, rows, count, pageWidth, cellWidth, cellHeight } = geometry;
  if (
    count <= 0 ||
    pageWidth <= 0 ||
    cellWidth <= 0 ||
    cellHeight <= 0 ||
    columns <= 0 ||
    rows <= 0
  ) {
    return null;
  }
  const pageFirst = page * pageSize;
  const pageLast = Math.min(count, pageFirst + pageSize) - 1;
  if (pageLast < pageFirst) return null;

  let boundaryX: number;
  let row: number;
  if (insertIndex <= pageLast) {
    // 夹在本页范围内，避免异常下标把线画到别的页
    const index = Math.max(insertIndex, pageFirst);
    const local = index - pageFirst;
    const column = local % columns;
    row = Math.min(rows - 1, Math.floor(local / columns));
    boundaryX = column * cellWidth;
  } else {
    // 本页末尾之后：画在最后一个项目的右边框
    const local = pageLast - pageFirst;
    const column = local % columns;
    row = Math.min(rows - 1, Math.floor(local / columns));
    boundaryX = (column + 1) * cellWidth;
  }

  const clampedX = Math.min(Math.max(boundaryX, INSERT_LINE_HALF), pageWidth - INSERT_LINE_HALF);
  return {
    x: page * pageWidth + clampedX,
    top: row * cellHeight + INSERT_LINE_INSET,
    height: Math.max(cellHeight - INSERT_LINE_INSET * 2, 1),
  };
}

/** 指针是否位于网格左右边缘的自动翻页区：-1 左边缘，1 右边缘，0 不在边缘 */
export function resolveEdgeFlip(x: number, width: number, margin = DRAG_EDGE_MARGIN): -1 | 0 | 1 {
  if (width <= 0 || margin <= 0) return 0;
  if (x <= margin) return -1;
  if (x >= width - margin) return 1;
  return 0;
}
