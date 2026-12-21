/**
 * 滚轮 / 触控板翻页手势状态机（纯逻辑，不依赖 DOM，便于单测）。
 * client/web.ts 负责监听 DOM wheel 事件并喂给这里。
 */

export type PageDirection = 1 | -1;

export interface WheelPagerCallbacks {
  /** 该方向是否还有页可翻（1 下一页，-1 上一页） */
  canPage(direction: PageDirection): boolean;
  /** 执行翻页 */
  onPage(direction: PageDirection): void;
}

/** 浏览器 WheelEvent 里本状态机用到的字段 */
export interface WheelDelta {
  deltaX: number;
  deltaY: number;
  deltaMode: number;
  ctrlKey: boolean;
}

export interface WheelPagerOptions {
  /** 累计滚动量（px）达到该值触发一次翻页 */
  threshold?: number;
  /** 多久没有新事件视为手势结束（ms） */
  quietMs?: number;
}

export interface WheelPagerMachine {
  /** 处理一次 wheel 事件；是否 preventDefault 由调用方决定 */
  handle(event: WheelDelta): void;
  /** 卸载时清理计时器 */
  dispose(): void;
}

/** 默认累计阈值（px） */
export const DEFAULT_PAGE_THRESHOLD = 28;
/** 默认手势结束静默时长（ms） */
export const DEFAULT_GESTURE_QUIET_MS = 130;
/** deltaMode = 1（按行）时每行折算的像素 */
const LINE_PIXELS = 16;
/** deltaMode = 2（按页）时每页折算的像素 */
const PAGE_PIXELS = 400;

/**
 * 翻页节奏：
 * - 同方向的一次手势（含惯性滚动阶段）只翻一页；事件停稳超过 quietMs 后解除锁定。
 * - 锁定期间反向滚动单独累计，达到阈值立即朝反方向翻页（无需等惯性结束），
 *   解决触控板左滑后马上右滑无反应的问题。
 * - 已到首/尾页时该方向不翻页也不锁定，可立即反向滚动。
 */
export function createWheelPager(
  callbacks: WheelPagerCallbacks,
  options: WheelPagerOptions = {},
): WheelPagerMachine {
  const threshold = options.threshold ?? DEFAULT_PAGE_THRESHOLD;
  const quietMs = options.quietMs ?? DEFAULT_GESTURE_QUIET_MS;

  /** 未锁定时的带符号累计量 */
  let accumulated = 0;
  /** 已翻页后的锁定方向；null 表示未锁定 */
  let lockedDirection: PageDirection | null = null;
  /** 锁定期间反向手势的带符号累计量（与 lockedDirection 反号） */
  let reverseAccumulated = 0;
  let quietTimer: ReturnType<typeof setTimeout> | null = null;

  const reset = () => {
    accumulated = 0;
    reverseAccumulated = 0;
    lockedDirection = null;
    quietTimer = null;
  };

  const scheduleEnd = () => {
    if (quietTimer !== null) clearTimeout(quietTimer);
    quietTimer = setTimeout(reset, quietMs);
  };

  const flip = (direction: PageDirection) => {
    accumulated = 0;
    reverseAccumulated = 0;
    lockedDirection = direction;
    callbacks.onPage(direction);
    scheduleEnd();
  };

  const handle = (event: WheelDelta) => {
    // 触控板捏合缩放不参与翻页
    if (event.ctrlKey) return;

    // 把逐行 / 逐页的 delta 统一折算成像素
    const scale =
      event.deltaMode === 1 ? LINE_PIXELS : event.deltaMode === 2 ? PAGE_PIXELS : 1;
    const deltaX = event.deltaX * scale;
    const deltaY = event.deltaY * scale;
    // 取主导轴：横向滑动手势看 deltaX，普通滚轮看 deltaY
    const delta = Math.abs(deltaX) >= Math.abs(deltaY) ? deltaX : deltaY;
    if (delta === 0) return;

    // 已翻页、仍在当前手势的尾巴或惯性滚动里
    if (lockedDirection !== null) {
      if (delta * lockedDirection > 0) {
        // 同向惯性：只续期锁定，丢弃这一段滚动量
        scheduleEnd();
        return;
      }
      // 反向手势：单独累计，够阈值就立刻反向翻页
      reverseAccumulated += delta;
      scheduleEnd();
      if (Math.abs(reverseAccumulated) >= threshold) {
        const direction: PageDirection = reverseAccumulated > 0 ? 1 : -1;
        reverseAccumulated = 0;
        if (!callbacks.canPage(direction)) {
          // 反向也到边界了：解除锁定，保持可响应
          reset();
          return;
        }
        flip(direction);
      }
      return;
    }

    accumulated += delta;
    if (Math.abs(accumulated) < threshold) return;

    const direction: PageDirection = accumulated > 0 ? 1 : -1;
    accumulated = 0;
    if (!callbacks.canPage(direction)) return;

    flip(direction);
  };

  return {
    handle,
    dispose() {
      if (quietTimer !== null) clearTimeout(quietTimer);
      quietTimer = null;
    },
  };
}
