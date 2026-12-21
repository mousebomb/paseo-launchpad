/**
 * 启动台键盘导航纯逻辑：方向键在图标矩阵里移动选中项，回车打开选中项。
 * DOM 监听在 client/web.ts，状态与翻页在 client/Launchpad.tsx。
 */

/** 方向键方向 */
export type GridDirection = "left" | "right" | "up" | "down";

/** 启动台需要接管的导航动作 */
export type NavigationAction = GridDirection | "confirm";

export interface NavigationKeyEvent {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  isComposing?: boolean;
}

/** 把键盘事件识别为导航动作；带修饰键或输入法组字中时忽略 */
export function classifyNavigationKey(event: NavigationKeyEvent): NavigationAction | null {
  if (event.ctrlKey || event.metaKey || event.altKey) return null;
  if (event.isComposing) return null;
  switch (event.key) {
    case "ArrowLeft":
      return "left";
    case "ArrowRight":
      return "right";
    case "ArrowUp":
      return "up";
    case "ArrowDown":
      return "down";
    case "Enter":
      return "confirm";
    default:
      return null;
  }
}

/**
 * 按方向键计算新的选中下标。
 * 矩阵按行优先铺开（页面只是连续列表的切分），因此：
 * - 左右 = 下标 ±1（可跨行、跨页）；
 * - 上下 = 下标 ±列数（同一列，可跨页）；
 * - 越界保持不动；当前没有选中项时任意方向都从第 0 项开始。
 */
export function moveGridIndex(
  current: number,
  direction: GridDirection,
  columns: number,
  count: number,
): number {
  if (count <= 0) return -1;
  if (current < 0 || current >= count) return 0;
  if (columns <= 0) return current;
  let next = current;
  switch (direction) {
    case "left":
      next = current - 1;
      break;
    case "right":
      next = current + 1;
      break;
    case "up":
      next = current - columns;
      break;
    case "down":
      next = current + columns;
      break;
  }
  if (next < 0 || next >= count) return current;
  return next;
}
