import { Platform } from "react-native";

// 本插件不引入 DOM 类型库，这里只声明用到的浏览器事件形状
interface WheelLikeEvent {
  deltaX: number;
  deltaY: number;
  deltaMode: number;
  ctrlKey: boolean;
  preventDefault(): void;
}

interface WheelTarget {
  addEventListener(
    type: "wheel",
    listener: (event: WheelLikeEvent) => void,
    options?: { passive?: boolean },
  ): void;
  removeEventListener(type: "wheel", listener: (event: WheelLikeEvent) => void): void;
}

export interface WheelPagerCallbacks {
  /** 该方向是否还有页可翻（1 下一页，-1 上一页） */
  canPage(direction: 1 | -1): boolean;
  /** 执行翻页 */
  onPage(direction: 1 | -1): void;
}

/** 累计滚动量达到该值（px）才触发一次翻页，避免触控板轻微移动就翻页 */
const PAGE_THRESHOLD = 40;
/** 多久没有新的 wheel 事件视为一次手势结束（ms）；惯性滚动期间保持锁定，一次手势最多翻一页 */
const GESTURE_QUIET_MS = 160;
/** deltaMode = 1（按行）时每行折算的像素 */
const LINE_PIXELS = 16;
/** deltaMode = 2（按页）时每页折算的像素 */
const PAGE_PIXELS = 400;

/**
 * 给网格区域挂上滚轮 / 触控板翻页手势：
 * - 鼠标滚轮：向下滚 → 下一页，向上滚 → 上一页
 * - 触控板横向双指滑动：向左滑（内容前进）→ 下一页，向右滑 → 上一页
 * - 触控板竖向双指滑动：向下 → 下一页，向上 → 上一页
 * 一次手势（含惯性阶段）只翻一页，手势结束后才允许下一次翻页，接近 macOS Launchpad 的翻页手感。
 *
 * target 在 Web 端是 View 对应的 DOM 元素；原生端直接返回空清理函数。
 */
export function attachWheelPager(target: unknown, callbacks: WheelPagerCallbacks): () => void {
  if (Platform.OS !== "web" || !target) return () => {};
  const element = target as Partial<WheelTarget>;
  if (typeof element.addEventListener !== "function" || typeof element.removeEventListener !== "function") {
    return () => {};
  }

  let accumulated = 0;
  let locked = false;
  let quietTimer: ReturnType<typeof setTimeout> | null = null;

  const endGesture = () => {
    locked = false;
    accumulated = 0;
    quietTimer = null;
  };

  const scheduleEnd = () => {
    if (quietTimer !== null) clearTimeout(quietTimer);
    quietTimer = setTimeout(endGesture, GESTURE_QUIET_MS);
  };

  const onWheel = (event: WheelLikeEvent) => {
    // 触控板捏合缩放不参与翻页
    if (event.ctrlKey) return;
    // 阻止页面滚动和 Electron 的横向历史导航手势
    event.preventDefault();

    if (locked) {
      // 还在惯性滚动：只续期锁定，丢弃这一段滚动量
      scheduleEnd();
      return;
    }

    // 把逐行 / 逐页的 delta 统一折算成像素
    const scale =
      event.deltaMode === 1 ? LINE_PIXELS : event.deltaMode === 2 ? PAGE_PIXELS : 1;
    const deltaX = event.deltaX * scale;
    const deltaY = event.deltaY * scale;
    // 取主导轴：横向滑动手势看 deltaX，普通滚轮看 deltaY
    const delta = Math.abs(deltaX) >= Math.abs(deltaY) ? deltaX : deltaY;
    accumulated += delta;

    if (Math.abs(accumulated) < PAGE_THRESHOLD) return;

    const direction: 1 | -1 = accumulated > 0 ? 1 : -1;
    accumulated = 0;
    // 已到第一页 / 最后一页：不翻页也不锁定，反向滚动可立即响应
    if (!callbacks.canPage(direction)) return;

    locked = true;
    callbacks.onPage(direction);
    scheduleEnd();
  };

  element.addEventListener("wheel", onWheel as (event: WheelLikeEvent) => void, { passive: false });
  return () => {
    element.removeEventListener?.("wheel", onWheel as (event: WheelLikeEvent) => void);
    if (quietTimer !== null) clearTimeout(quietTimer);
  };
}
