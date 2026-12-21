/**
 * 页面条横向拖拽的视觉位移计算（纯函数，便于单测）。
 *
 * 符号约定：
 * - offset > 0 表示用户朝「下一页」拖（macOS 自然滚动下双指左滑，deltaX 为正）；
 * - 下一页的静止位置在更负的 translateX，所以页面条的 translateX = 静止位置 - 位移。
 */

/** 首尾页继续越界拖拽时的阻尼系数（橡皮筋效果） */
export const EDGE_RESISTANCE = 0.25;

/**
 * 计算拖拽时页面条的 translateX。
 * @param page 当前页码（0 起）
 * @param width 单页宽度（px）
 * @param pageCount 总页数
 * @param offset 横向拖拽位移（px，正 → 朝下一页）
 */
export function computeDragTranslateX(
  page: number,
  width: number,
  pageCount: number,
  offset: number,
): number {
  const base = -page * width;
  if (width <= 0) return 0;

  // offset < 0 是朝上一页：在第一页时越界；offset > 0 是朝下一页：在末页时越界
  const atStart = offset < 0 && page <= 0;
  const atEnd = offset > 0 && page >= pageCount - 1;
  const visual =
    atStart || atEnd
      ? offset * EDGE_RESISTANCE // 边界方向加阻尼
      : Math.max(-width, Math.min(width, offset)); // 正常方向最多拖一页宽

  // 朝下一页（visual > 0）时 translateX 更负，页面条向左移动
  return base - visual;
}
