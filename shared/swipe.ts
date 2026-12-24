import type { PageDirection } from "./wheel-pager";

/**
 * 移动端触摸滑动翻页的纯逻辑（不依赖 React Native，便于单测）。
 * 与桌面端滚轮 / 触控板共用同一套方向约定：
 * - 横向：手指向左滑（dx < 0）→ 下一页；向右滑 → 上一页；
 * - 竖向：手指向上滑（dy < 0）→ 下一页；向下滑 → 上一页。
 */
export type SwipeAxis = "horizontal" | "vertical";

/** 判定主轴前，主导轴至少需要移动的距离（px） */
export const SWIPE_START_SLOP = 8;
/** 判定主轴时主导轴至少要是另一轴的倍数，避免斜向误判 */
export const SWIPE_AXIS_DOMINANCE = 1.2;
/** 松手时位移达到该值即提交翻页（px） */
export const SWIPE_COMMIT_DISTANCE = 48;
/** 快速轻扫的速度阈值（px/ms） */
export const SWIPE_FLICK_VELOCITY = 0.35;
/** 轻扫判定还要求的最小位移（px），避免极短抖动被高速度误判 */
export const SWIPE_FLICK_MIN_DISTANCE = 16;

/** PanResponder 手势结束时用到的位移（px）与速度（px/ms） */
export interface SwipeSample {
  dx: number;
  dy: number;
  vx: number;
  vy: number;
}

/** 根据当前位移判断手势主轴；未超过起始死区或两轴接近时返回 null */
export function resolveSwipeAxis(dx: number, dy: number): SwipeAxis | null {
  const absX = Math.abs(dx);
  const absY = Math.abs(dy);
  if (absX >= SWIPE_START_SLOP && absX > absY * SWIPE_AXIS_DOMINANCE) {
    return "horizontal";
  }
  if (absY >= SWIPE_START_SLOP && absY > absX * SWIPE_AXIS_DOMINANCE) {
    return "vertical";
  }
  return null;
}

/**
 * 松手时决定是否翻页。
 * 位移达到提交距离，或位移达到轻扫最小距离且速度达到轻扫阈值，都算有效滑动；
 * 方向由位移符号决定（位移与速度反向时仍以实际拉动方向为准）；
 * 目标方向不可翻（首页 / 末页或只有一页）时返回 0。
 */
export function resolveSwipeDirection(
  axis: SwipeAxis,
  sample: SwipeSample,
  canPage: (direction: PageDirection) => boolean,
): PageDirection | 0 {
  const delta = axis === "horizontal" ? sample.dx : sample.dy;
  const velocity = axis === "horizontal" ? sample.vx : sample.vy;
  const absDelta = Math.abs(delta);
  const absVelocity = Math.abs(velocity);

  const farEnough = absDelta >= SWIPE_COMMIT_DISTANCE;
  const isFlick = absDelta >= SWIPE_FLICK_MIN_DISTANCE && absVelocity >= SWIPE_FLICK_VELOCITY;
  if (!farEnough && !isFlick) return 0;

  const direction: PageDirection = delta < 0 ? 1 : -1;
  return canPage(direction) ? direction : 0;
}

/** 横向拖拽时页面条的实时位移量（px，正 → 朝下一页），与滚轮横向手势符号一致 */
export function swipeDragOffset(dx: number): number {
  return -dx;
}

/**
 * 判断当前指针是否允许触发滑动翻页：
 * Web / 桌面端只允许触摸指针（触摸屏），鼠标与触控笔拖动一律不翻页，
 * 避免与图标长按拖拽争抢手势；原生端始终由触摸驱动，不做限制。
 */
export function canStartPageSwipe(
  pointerType: string | null | undefined,
  platform: string,
): boolean {
  if (platform !== "web") return true;
  return pointerType === "touch";
}
