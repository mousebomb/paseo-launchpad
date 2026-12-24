/**
 * 启动台拖拽排序的纯逻辑：合并主机保存的顺序、移动元素、指针坐标换算目标格、
 * 以及边缘自动翻页判定。不依赖 React Native，便于单元测试。
 */

/** 开始拖拽所需的最小指针位移（px），避免点击时的轻微抖动触发拖拽 */
export const DRAG_START_DISTANCE = 5;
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

/** 指针是否位于网格左右边缘的自动翻页区：-1 左边缘，1 右边缘，0 不在边缘 */
export function resolveEdgeFlip(x: number, width: number, margin = DRAG_EDGE_MARGIN): -1 | 0 | 1 {
  if (width <= 0 || margin <= 0) return 0;
  if (x <= margin) return -1;
  if (x >= width - margin) return 1;
  return 0;
}
