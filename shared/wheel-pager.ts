/**
 * 滚轮 / 触控板翻页手势状态机（纯逻辑，不依赖 DOM，便于单测）。
 * client/web.ts 负责监听 DOM wheel 事件并喂给这里。
 *
 * 两类手势分开处理：
 * - 竖向（鼠标滚轮、竖向双指滑动）：累计到阈值就离散翻一页，一次手势只翻一页；
 * - 横向（触控板横向双指滑动）：持续输出位移让页面跟手拖动，手势结束再决定提交翻页还是回弹。
 */

export type PageDirection = 1 | -1;

export interface WheelPagerCallbacks {
  /** 该方向是否还有页可翻（1 下一页，-1 上一页） */
  canPage(direction: PageDirection): boolean;
  /** 竖向滚轮触发的离散翻页 */
  onPage(direction: PageDirection): void;
  /** 横向拖拽实时位移（px，正 → 朝下一页）；界面用它让页面跟手 */
  onDrag?(offset: number): void;
  /** 横向手势结束：direction=0 回弹，±1 提交翻页；offset 为最终位移（px） */
  onDragEnd?(direction: PageDirection | 0, offset: number): void;
}

/** 浏览器 WheelEvent 里本状态机用到的字段 */
export interface WheelDelta {
  deltaX: number;
  deltaY: number;
  deltaMode: number;
  ctrlKey: boolean;
}

export interface WheelPagerOptions {
  /** 竖向累计滚动量（px）达到该值触发一次翻页 */
  threshold?: number;
  /** 横向拖拽位移（px）超过该值，松手时提交翻页，否则回弹 */
  dragCommitThreshold?: number;
  /** 横向拖动速度（px/ms）达到该值时，位移过阈值就立即提交翻页（快速甩动），不等惯性结束 */
  flickVelocity?: number;
  /** 多久没有新事件视为手势结束（ms） */
  quietMs?: number;
  /** 时钟函数，测试可注入；默认 Date.now */
  now?: () => number;
}

export interface WheelPagerMachine {
  /** 处理一次 wheel 事件；是否 preventDefault 由调用方决定 */
  handle(event: WheelDelta): void;
  /** 卸载时清理计时器 */
  dispose(): void;
}

/** 默认竖向翻页阈值（px） */
export const DEFAULT_PAGE_THRESHOLD = 28;
/** 默认横向提交翻页阈值（px） */
export const DEFAULT_DRAG_COMMIT_THRESHOLD = 48;
/** 默认手势结束静默时长（ms） */
export const DEFAULT_GESTURE_QUIET_MS = 130;
/** 默认快速甩动判定速度（px/ms）：达到该速度且位移过阈值就立刻提交翻页 */
export const DEFAULT_FLICK_VELOCITY = 0.35;
/** 速度指数平滑权重（新事件占比），避免单个抖动事件误判为甩动 */
const VELOCITY_SMOOTHING = 0.4;
/** deltaMode = 1（按行）时每行折算的像素 */
const LINE_PIXELS = 16;
/** deltaMode = 2（按页）时每页折算的像素 */
const PAGE_PIXELS = 400;
/** 未判定主轴前，两轴累计位移之和至少达到该值才判定，避免首个抖动事件带偏整个手势 */
const AXIS_DECISION_PX = 6;
/** 判定主轴时主导轴至少要是另一轴的这么多倍（滞回，斜向抖动不会来回切） */
const AXIS_DOMINANCE = 1.2;
/** 竖向翻页锁定后，横向输入累计达到该值才切换为横向拖拽（防止零碎噪声误切） */
const HORIZONTAL_SWITCH_PX = 8;

/**
 * 当前手势状态：
 * - idle：没有进行中的手势
 * - undecided：刚收到事件，尚在累计判断主轴
 * - vertical：竖向离散翻页（含翻页后的惯性锁定阶段）
 * - horizontal：横向跟手拖动
 */
type GestureMode = "idle" | "undecided" | "vertical" | "horizontal";

export function createWheelPager(
  callbacks: WheelPagerCallbacks,
  options: WheelPagerOptions = {},
): WheelPagerMachine {
  const threshold = options.threshold ?? DEFAULT_PAGE_THRESHOLD;
  const dragCommitThreshold = options.dragCommitThreshold ?? DEFAULT_DRAG_COMMIT_THRESHOLD;
  const flickVelocity = options.flickVelocity ?? DEFAULT_FLICK_VELOCITY;
  const quietMs = options.quietMs ?? DEFAULT_GESTURE_QUIET_MS;
  const getNow = options.now ?? (() => Date.now());

  let mode: GestureMode = "idle";
  /** 未判定主轴期间两轴的绝对位移累计 */
  let axisX = 0;
  let axisY = 0;
  /** 未判定主轴期间两轴的带符号位移累计 */
  let pendingDx = 0;
  let pendingDy = 0;
  /** 竖向未锁定时的带符号累计量 */
  let accumulated = 0;
  /** 竖向翻页后的锁定方向；null 表示未锁定 */
  let lockedDirection: PageDirection | null = null;
  /** 竖向锁定期间反向滚动的带符号累计量 */
  let reverseAccumulated = 0;
  /** 竖向锁定期间横向输入的带符号累计量（达到阈值就切换为横向拖拽） */
  let horizontalSwitch = 0;
  /** 横向拖拽的带符号累计位移（px） */
  let dragOffset = 0;
  /** 横向快速甩动已提前提交的翻页方向；null 表示尚未提交 */
  let horizontalCommitted: PageDirection | null = null;
  /** 横向拖动的平滑速度（px/ms），用于判断快速甩动 */
  let smoothedVelocity = 0;
  /** 上一个事件的时间戳（ms），用于计算速度 */
  let lastEventTime: number | null = null;
  let quietTimer: ReturnType<typeof setTimeout> | null = null;

  const resetState = () => {
    mode = "idle";
    axisX = 0;
    axisY = 0;
    pendingDx = 0;
    pendingDy = 0;
    accumulated = 0;
    reverseAccumulated = 0;
    lockedDirection = null;
    horizontalSwitch = 0;
    dragOffset = 0;
    horizontalCommitted = null;
    smoothedVelocity = 0;
    lastEventTime = null;
    quietTimer = null;
  };

  /** 每次事件都续期；静默超过 quietMs 视为手势结束 */
  const scheduleEnd = () => {
    if (quietTimer !== null) clearTimeout(quietTimer);
    quietTimer = setTimeout(endGesture, quietMs);
  };

  /** 手势结束：横向手势在这里决定提交还是回弹，其它状态只清理 */
  const endGesture = () => {
    quietTimer = null;
    if (mode === "horizontal") {
      // 甩动时已经提前提交过翻页：惯性尾巴结束时只清理，不再重复回调
      if (horizontalCommitted !== null) {
        resetState();
        return;
      }
      const offset = dragOffset;
      let direction: PageDirection | 0 = 0;
      if (Math.abs(offset) >= dragCommitThreshold) {
        direction = offset > 0 ? 1 : -1;
      }
      // 已到首/尾页时不能继续翻：按未达阈值处理（界面会回弹）
      if (direction !== 0 && !callbacks.canPage(direction)) {
        direction = 0;
      }
      resetState();
      callbacks.onDragEnd?.(direction, offset);
      return;
    }
    resetState();
  };

  /** 竖向离散翻页：触发回调并进入锁定，惯性滚动期间同向不再翻页 */
  const flipVertical = (direction: PageDirection) => {
    accumulated = 0;
    reverseAccumulated = 0;
    lockedDirection = direction;
    callbacks.onPage(direction);
  };

  /** 处理一单位竖向位移（可由 pendingDy 回放，此时传 0） */
  const handleVertical = (deltaY: number) => {
    // 已翻页、仍在当前手势的惯性阶段
    if (lockedDirection !== null) {
      if (deltaY * lockedDirection > 0) return; // 同向惯性：忽略
      // 反向滚动：单独累计，够阈值就立即反向翻页（无需等惯性结束）
      reverseAccumulated += deltaY;
      if (Math.abs(reverseAccumulated) >= threshold) {
        const direction: PageDirection = reverseAccumulated > 0 ? 1 : -1;
        reverseAccumulated = 0;
        if (!callbacks.canPage(direction)) {
          // 反向也到边界：解除锁定，保持可响应
          lockedDirection = null;
          accumulated = 0;
          return;
        }
        flipVertical(direction);
      }
      return;
    }

    accumulated += deltaY;
    if (Math.abs(accumulated) < threshold) return;

    const direction: PageDirection = accumulated > 0 ? 1 : -1;
    accumulated = 0;
    // 已到第一页 / 最后一页：不翻页也不锁定，反向滚动可立即响应
    if (!callbacks.canPage(direction)) return;

    flipVertical(direction);
  };

  const handle = (event: WheelDelta) => {
    // 触控板捏合缩放不参与翻页
    if (event.ctrlKey) return;

    // 把逐行 / 逐页的 delta 统一折算成像素
    const scale =
      event.deltaMode === 1 ? LINE_PIXELS : event.deltaMode === 2 ? PAGE_PIXELS : 1;
    const deltaX = event.deltaX * scale;
    const deltaY = event.deltaY * scale;
    const absX = Math.abs(deltaX);
    const absY = Math.abs(deltaY);
    if (deltaX === 0 && deltaY === 0) return;

    // 事件间隔用于横向甩动速度计算；每个事件只推进一次时钟
    const now = getNow();
    const dt = lastEventTime === null ? 16 : Math.max(1, now - lastEventTime);
    lastEventTime = now;

    if (mode === "idle") {
      mode = "undecided";
    }

    if (mode === "horizontal") {
      scheduleEnd();

      if (horizontalCommitted !== null) {
        // 已提前提交翻页：同向惯性尾巴忽略；反向输入累计够了就作为新的拖动
        if (deltaX === 0) return;
        if (deltaX * horizontalCommitted < 0) {
          reverseAccumulated += deltaX;
          if (Math.abs(reverseAccumulated) >= HORIZONTAL_SWITCH_PX) {
            dragOffset = reverseAccumulated;
            reverseAccumulated = 0;
            horizontalCommitted = null;
            smoothedVelocity = 0;
            callbacks.onDrag?.(dragOffset);
          }
        }
        return;
      }

      // 横向手势已确定：无条件累计 deltaX，夹带竖向抖动也不丢失跟手位移
      if (deltaX === 0) return;
      const instantVelocity = Math.abs(deltaX) / dt;
      smoothedVelocity =
        smoothedVelocity === 0
          ? instantVelocity
          : smoothedVelocity * (1 - VELOCITY_SMOOTHING) + instantVelocity * VELOCITY_SMOOTHING;
      dragOffset += deltaX;
      callbacks.onDrag?.(dragOffset);

      // 快速甩动：位移达到提交阈值且速度够快，立刻提交翻页，不等松手/惯性结束
      if (Math.abs(dragOffset) >= dragCommitThreshold) {
        const direction: PageDirection = dragOffset > 0 ? 1 : -1;
        if (smoothedVelocity >= flickVelocity && callbacks.canPage(direction)) {
          const offsetSnapshot = dragOffset;
          dragOffset = 0;
          horizontalCommitted = direction;
          reverseAccumulated = 0;
          callbacks.onDragEnd?.(direction, offsetSnapshot);
        }
      }
      return;
    }

    if (mode === "vertical") {
      scheduleEnd();
      // 竖向翻页锁定后，若用户改做明确的横向滑动，切到横向拖拽而不是整段吞掉
      if (lockedDirection !== null && absX > absY) {
        horizontalSwitch += deltaX;
        if (Math.abs(horizontalSwitch) >= HORIZONTAL_SWITCH_PX) {
          mode = "horizontal";
          dragOffset = horizontalSwitch;
          accumulated = 0;
          reverseAccumulated = 0;
          lockedDirection = null;
          horizontalSwitch = 0;
          callbacks.onDrag?.(dragOffset);
        }
        return;
      }
      // 尚未锁定或竖向主导的事件：只把竖向位移喂给竖向逻辑
      if (absX > absY || deltaY === 0) return;
      handleVertical(deltaY);
      return;
    }

    // mode === "undecided"：用累计量判断主轴，带死区与滞回
    scheduleEnd();
    pendingDx += deltaX;
    pendingDy += deltaY;
    axisX += absX;
    axisY += absY;
    if (axisX + axisY < AXIS_DECISION_PX) return;

    if (axisX > axisY * AXIS_DOMINANCE) {
      // 判定为横向：把判定前累计的横向位移（含本次事件）一次性交给界面，避免丢位移
      const start = pendingDx;
      mode = "horizontal";
      axisX = 0;
      axisY = 0;
      pendingDx = 0;
      pendingDy = 0;
      dragOffset = start;
      callbacks.onDrag?.(dragOffset);
      return;
    }

    if (axisY > axisX * AXIS_DOMINANCE) {
      // 判定为竖向：把判定前累计的竖向位移作为起点，阈值不会被吞掉
      const start = pendingDy;
      mode = "vertical";
      axisX = 0;
      axisY = 0;
      pendingDx = 0;
      pendingDy = 0;
      horizontalSwitch = 0;
      accumulated = start;
      handleVertical(0);
    }
    // 两轴接近（斜向）：继续保持 undecided，等后续事件再判
  };

  return {
    handle,
    dispose() {
      if (quietTimer !== null) clearTimeout(quietTimer);
      quietTimer = null;
    },
  };
}
