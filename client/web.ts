import { Platform } from "react-native";
import { createWheelPager } from "../shared/wheel-pager";
import type { WheelPagerCallbacks } from "../shared/wheel-pager";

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

export type { WheelPagerCallbacks };

/** 文本节点里用于判断是否被截断的最小形状 */
interface TextMeasureTarget {
  scrollWidth?: number;
  clientWidth?: number;
}

/**
 * 判断一个 Text 元素当前是否被省略号截断（Web 端比较 scrollWidth 与 clientWidth）。
 * 原生端没有 hover 场景，直接返回 false。
 */
export function isTextTruncated(target: unknown): boolean {
  if (Platform.OS !== "web" || !target) return false;
  const element = target as TextMeasureTarget;
  if (typeof element.scrollWidth !== "number" || typeof element.clientWidth !== "number") {
    return false;
  }
  return element.scrollWidth > element.clientWidth + 1;
}

/**
 * 读取文本元素的完整单行内容宽度（不受省略号裁剪影响，即 scrollWidth）。
 * 用于估算悬停完整标题胶囊的宽度；非 Web 端返回 0。
 */
export function getTextContentWidth(target: unknown): number {
  if (Platform.OS !== "web" || !target) return 0;
  const element = target as TextMeasureTarget;
  return typeof element.scrollWidth === "number" ? element.scrollWidth : 0;
}

/**
 * 给网格区域挂上滚轮 / 触控板翻页手势（节奏逻辑见 shared/wheel-pager.ts）：
 * - 鼠标滚轮：向下滚 → 下一页，向上滚 → 上一页
 * - 触控板横向双指滑动：向左滑（内容前进）→ 下一页，向右滑 → 上一页
 * - 触控板竖向双指滑动：向下 → 下一页，向上 → 上一页
 * target 在 Web 端是 View 对应的 DOM 元素；原生端直接返回空清理函数。
 */
export function attachWheelPager(target: unknown, callbacks: WheelPagerCallbacks): () => void {
  if (Platform.OS !== "web" || !target) return () => {};
  const element = target as Partial<WheelTarget>;
  if (typeof element.addEventListener !== "function" || typeof element.removeEventListener !== "function") {
    return () => {};
  }

  const pager = createWheelPager(callbacks);

  const onWheel = (event: WheelLikeEvent) => {
    // 阻止页面滚动和 Electron 的横向历史导航手势（捏合缩放也一并拦住）
    event.preventDefault();
    pager.handle(event);
  };

  element.addEventListener("wheel", onWheel, { passive: false });
  return () => {
    element.removeEventListener?.("wheel", onWheel);
    pager.dispose();
  };
}
