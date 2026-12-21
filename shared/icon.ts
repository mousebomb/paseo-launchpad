/**
 * 项目图标的圆角规格。
 * Paseo 0.22.1 内置 ProjectIconView 的实现：
 *   border radius = Math.round(size * 0.25)
 * 即官方项目图标圆角为图标边长的 25%（四分之一圆角）。
 * 启动台大图标沿用同一比例，保证与 Paseo 原生图标观感一致。
 */

/** Paseo 官方项目图标圆角占边长的比例 */
export const PROJECT_ICON_RADIUS_RATIO = 0.25;

/** 按 Paseo 官方公式计算给定边长图标的圆角半径（px） */
export function projectIconRadius(size: number): number {
  return Math.round(size * PROJECT_ICON_RADIUS_RATIO);
}
