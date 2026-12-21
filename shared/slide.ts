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

/** 悬停完整标题胶囊与网格左右边缘保持的最小间距（px） */
export const OVERLAY_EDGE_MARGIN = 8;

/**
 * 计算完整标题胶囊的水平平移量。
 * 默认以图标中心居中；靠左/右边缘放不下时整体向网格内平移（允许不再居中于图标），
 * 保证胶囊边界留在可视区域内。
 * @param centerX 图标中心相对网格左边缘的 x（px）
 * @param pillWidth 胶囊总宽度（px）
 * @param gridWidth 网格区域宽度（px）
 * @returns 施加在胶囊上的 translateX 平移量（px）
 */
export function computeOverlayShift(
  centerX: number,
  pillWidth: number,
  gridWidth: number,
): number {
  if (gridWidth <= 0 || pillWidth <= 0) return 0;
  const centeredLeft = centerX - pillWidth / 2;
  const minLeft = OVERLAY_EDGE_MARGIN;
  const maxLeft = gridWidth - OVERLAY_EDGE_MARGIN - pillWidth;
  // 胶囊比可用宽度还宽（极端长标题）时贴左安全边距，尽量多显示
  const clampedLeft =
    maxLeft < minLeft ? minLeft : Math.min(Math.max(centeredLeft, minLeft), maxLeft);
  return clampedLeft - centeredLeft;
}
