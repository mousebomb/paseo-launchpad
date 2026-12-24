import { Platform } from "react-native";
import { createWheelPager } from "../shared/wheel-pager";
import type { WheelPagerCallbacks } from "../shared/wheel-pager";
import { classifyTypeToSearchKey } from "../shared/type-to-search";
import { classifyNavigationKey } from "../shared/navigation";
import type { GridDirection } from "../shared/navigation";
import { isPrimaryContextSafePress, parseProjectCellId } from "../shared/context-menu";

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

/** 读取元素在窗口中的矩形；Web 端同步读取，原生端通过 measureInWindow 异步读取 */
export function measureWindowRect(target: unknown): Promise<ClientRect | null> {
  if (!target) return Promise.resolve(null);
  if (Platform.OS === "web") return Promise.resolve(getClientRect(target));
  const view = target as {
    measureInWindow?: (
      callback: (x: number, y: number, width: number, height: number) => void,
    ) => void;
  };
  if (typeof view.measureInWindow !== "function") return Promise.resolve(null);
  return new Promise((resolve) => {
    view.measureInWindow?.((left, top, width, height) => {
      resolve({ left, top, width, height });
    });
  });
}

// 指针拖拽需要区分鼠标（按下移动即拖拽）与触摸（长按后才拖拽），并识别右键 / Ctrl+点击菜单
interface PointerLikeEvent {
  pointerType?: string;
  button?: number;
  ctrlKey?: boolean;
}

interface PointerDocument {
  addEventListener(
    type: "pointerdown",
    listener: (event: PointerLikeEvent) => void,
    capture?: boolean,
  ): void;
  removeEventListener(
    type: "pointerdown",
    listener: (event: PointerLikeEvent) => void,
    capture?: boolean,
  ): void;
}

/** 最近一次按下指针的类型；Web 端默认按鼠标处理，原生端始终由调用方按触摸处理 */
let lastPointerType = "mouse";
/** 最近一次按下的鼠标按键（0 为主键） */
let lastPointerButton = 0;
/** 最近一次按下时是否按着 Ctrl（macOS 上 Ctrl+点击 等效右键菜单） */
let lastPointerCtrlKey = false;

/**
 * 监听 document 捕获阶段的 pointerdown，记录指针类型与按键：
 * - 网格翻页手势据此只响应触摸指针（Web / 桌面端鼠标与触控笔不翻页）；
 * - 项目格子据此判断是否为主键按下，避免右键抢占上下文菜单。
 * 原生端返回空清理函数。
 */
export function attachPointerTypeTracker(): () => void {
  if (Platform.OS !== "web") return () => {};
  const document = (globalThis as { document?: PointerDocument }).document;
  if (!document || typeof document.addEventListener !== "function") return () => {};
  const onPointerDown = (event: PointerLikeEvent) => {
    lastPointerType = event.pointerType || "mouse";
    lastPointerButton = typeof event.button === "number" ? event.button : 0;
    lastPointerCtrlKey = Boolean(event.ctrlKey);
  };
  document.addEventListener("pointerdown", onPointerDown, true);
  return () => {
    document.removeEventListener("pointerdown", onPointerDown, true);
  };
}

/** 读取最近一次按下指针的类型（mouse / touch / pen） */
export function getLastPointerType(): string {
  return lastPointerType;
}

/** 最近一次按下是否为可触发点击 / 拖拽的普通主键（右键、中键、macOS Ctrl+点击 不触发） */
export function isPrimaryPointerButton(): boolean {
  return isPrimaryContextSafePress({
    pointerType: lastPointerType,
    button: lastPointerButton,
    ctrlKey: lastPointerCtrlKey,
  });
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

/** 相对视口的矩形（px），用于把鼠标坐标换算到启动台容器内 */
export interface ClientRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * 读取元素相对视口的矩形；非 Web 端或 ref 尚未挂载时返回 null。
 */
export function getClientRect(target: unknown): ClientRect | null {
  if (Platform.OS !== "web" || !target) return null;
  const element = target as { getBoundingClientRect?: () => ClientRect };
  if (typeof element.getBoundingClientRect !== "function") return null;
  const rect = element.getBoundingClientRect();
  return { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
}

// 右键菜单监听用到的最小浏览器事件形状
interface ContextMenuEventLike {
  clientX: number;
  clientY: number;
  target: unknown;
  preventDefault(): void;
  stopPropagation(): void;
}

interface ContextMenuTargetElement {
  addEventListener(
    type: "contextmenu",
    listener: (event: ContextMenuEventLike) => void,
  ): void;
  removeEventListener(
    type: "contextmenu",
    listener: (event: ContextMenuEventLike) => void,
  ): void;
}

export interface ProjectContextMenuCallbacks {
  /** 右键落在项目格子上时触发；projectKey 为实际被右键的项目，返回 true 表示接管并屏蔽默认菜单 */
  onContextMenu(position: { x: number; y: number; projectKey: string }): boolean;
}

/** 右键目标元素的最小形状：项目格子 DOM 元素（读取 nativeID 映射出的 id） */
interface InteractiveElement {
  getAttribute?(name: string): string | null;
}

/** 向上找到最近的可交互元素（项目格子是 role="button" 的 Pressable） */
function closestInteractive(target: unknown): unknown {
  let node = target as
    | { closest?: (selector: string) => unknown; parentElement?: unknown }
    | null
    | undefined;
  // 文本节点等没有 closest，退回父元素再找
  if (node && typeof node.closest !== "function") {
    node = node.parentElement as typeof node;
  }
  if (!node || typeof node.closest !== "function") return null;
  return node.closest('[role="button"]') ?? null;
}

/**
 * 给网格区域挂上项目右键菜单监听：
 * 只在右键落在项目格子上时回调并阻止默认菜单；网格空白或空格子不接管。
 * 通过事件目标所在格子的 DOM id 确定被右键的项目，避免误用键盘/悬停的当前选中项。
 * target 在 Web 端是 View 对应的 DOM 元素；原生端直接返回空清理函数。
 */
export function attachProjectContextMenu(
  target: unknown,
  callbacks: ProjectContextMenuCallbacks,
): () => void {
  if (Platform.OS !== "web" || !target) return () => {};
  const element = target as Partial<ContextMenuTargetElement>;
  if (
    typeof element.addEventListener !== "function" ||
    typeof element.removeEventListener !== "function"
  ) {
    return () => {};
  }

  const onContextMenu = (event: ContextMenuEventLike) => {
    const cell = closestInteractive(event.target) as InteractiveElement | null;
    if (!cell) return;
    const cellId = typeof cell.getAttribute === "function" ? cell.getAttribute("id") : null;
    const cellKey = parseProjectCellId(cellId);
    if (!cellKey) return;
    const handled = callbacks.onContextMenu({
      x: event.clientX,
      y: event.clientY,
      projectKey: cellKey,
    });
    if (!handled) return;
    event.preventDefault();
    event.stopPropagation();
  };

  element.addEventListener("contextmenu", onContextMenu);
  return () => {
    element.removeEventListener?.("contextmenu", onContextMenu);
  };
}

// 阻止项目图标触发浏览器原生拖拽（否则鼠标拖动会被原生 dragstart 打断）
interface DragStartEventLike {
  target: unknown;
  preventDefault(): void;
}

interface DragStartTargetElement {
  addEventListener(type: "dragstart", listener: (event: DragStartEventLike) => void): void;
  removeEventListener(type: "dragstart", listener: (event: DragStartEventLike) => void): void;
}

/**
 * 在网格区域拦截浏览器原生 dragstart，让鼠标拖动交给 PanResponder 处理。
 * 只拦截落在项目格子上的原生拖拽；原生端返回空清理函数。
 */
export function attachNativeDragBlocker(target: unknown): () => void {
  if (Platform.OS !== "web" || !target) return () => {};
  const element = target as Partial<DragStartTargetElement>;
  if (
    typeof element.addEventListener !== "function" ||
    typeof element.removeEventListener !== "function"
  ) {
    return () => {};
  }
  const onDragStart = (event: DragStartEventLike) => {
    if (!closestInteractive(event.target)) return;
    event.preventDefault();
  };
  element.addEventListener("dragstart", onDragStart);
  return () => {
    element.removeEventListener?.("dragstart", onDragStart);
  };
}

/**
 * 右键菜单打开时按 Esc 关闭；只在 Web 端监听 document 捕获阶段。
 */
export function attachEscapeKey(isActive: () => boolean, onEscape: () => void): () => void {
  if (Platform.OS !== "web") return () => {};
  const document = (globalThis as { document?: KeyboardDocument }).document;
  if (!document || typeof document.addEventListener !== "function") return () => {};

  const onKeyDown = (event: KeyLikeEvent) => {
    if (!isActive() || event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    onEscape();
  };

  document.addEventListener("keydown", onKeyDown, true);
  return () => {
    document.removeEventListener("keydown", onKeyDown, true);
  };
}

// 直接打字即搜索用到的浏览器事件/焦点最小形状
interface KeyLikeEvent {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  isComposing?: boolean;
  preventDefault(): void;
  stopPropagation(): void;
}

interface EditableTarget {
  tagName?: string;
  isContentEditable?: boolean;
}

interface KeyboardDocument {
  activeElement: EditableTarget | null;
  addEventListener(
    type: "keydown",
    listener: (event: KeyLikeEvent) => void,
    capture?: boolean,
  ): void;
  removeEventListener(
    type: "keydown",
    listener: (event: KeyLikeEvent) => void,
    capture?: boolean,
  ): void;
}

export interface TypeToSearchCallbacks {
  /** 启动台屏幕当前是否处于前台且可交互 */
  isActive: () => boolean;
  /** 把单个字符填入搜索框 */
  onSeed: (text: string) => void;
  /** 把输入焦点交给搜索框（输入法起字时只聚焦，不代填） */
  onFocusRequest: () => void;
}

/** 当前焦点是否已在某个可编辑控件里（此时不拦截用户输入） */
function isEditableFocused(document: KeyboardDocument): boolean {
  const active = document.activeElement;
  if (!active) return false;
  if (active.isContentEditable) return true;
  const tag = active.tagName?.toUpperCase();
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

/**
 * 焦点不在搜索框时直接敲字：把字填入搜索框并聚焦它。
 * 挂在 document 捕获阶段，确保焦点在项目格子等按钮上也能接住输入；原生端返回空清理函数。
 */
export function attachTypeToSearch(callbacks: TypeToSearchCallbacks): () => void {
  if (Platform.OS !== "web") return () => {};
  const document = (
    globalThis as { document?: KeyboardDocument }
  ).document;
  if (!document || typeof document.addEventListener !== "function") return () => {};

  const onKeyDown = (event: KeyLikeEvent) => {
    if (!callbacks.isActive()) return;
    if (isEditableFocused(document)) return;
    const action = classifyTypeToSearchKey(event);
    if (action === "ignore") return;
    if (action === "focus") {
      callbacks.onFocusRequest();
      return;
    }
    // 可打印字符：阻止它触发快捷键/按钮激活，由搜索框接管
    event.preventDefault();
    event.stopPropagation();
    callbacks.onSeed(event.key);
  };

  document.addEventListener("keydown", onKeyDown, true);
  return () => {
    document.removeEventListener("keydown", onKeyDown, true);
  };
}

export interface NavigationKeyCallbacks {
  /** 启动台屏幕当前是否处于前台且可交互 */
  isActive: () => boolean;
  /** 当前可编辑焦点是否就是搜索框（是则方向键/回车仍由启动台接管） */
  isSearchInputFocused: () => boolean;
  /** 方向键移动选中项；调用方负责更新选择与跨页翻页 */
  onMove: (direction: GridDirection) => void;
  /** 回车打开选中项；返回是否确实打开了项目（决定是否拦截默认行为） */
  onConfirm: () => boolean;
}

/**
 * 键盘导航：上下左右移动选中项，回车打开选中项。
 * 挂在 document 捕获阶段，焦点在项目格子或搜索框时都能生效；
 * 焦点在其它可编辑控件时让给控件自己处理。原生端返回空清理函数。
 */
export function attachNavigationKeys(callbacks: NavigationKeyCallbacks): () => void {
  if (Platform.OS !== "web") return () => {};
  const document = (globalThis as { document?: KeyboardDocument }).document;
  if (!document || typeof document.addEventListener !== "function") return () => {};

  const onKeyDown = (event: KeyLikeEvent) => {
    if (!callbacks.isActive()) return;
    if (isEditableFocused(document) && !callbacks.isSearchInputFocused()) return;
    const action = classifyNavigationKey(event);
    if (!action) return;
    if (action === "confirm") {
      // IME 组字中的回车留给输入法上屏；没有选中项时不拦截
      if (callbacks.onConfirm()) {
        event.preventDefault();
        event.stopPropagation();
      }
      return;
    }
    // 方向键：阻止搜索框移动光标 / 页面滚动，统一由启动台移动选中项
    event.preventDefault();
    event.stopPropagation();
    callbacks.onMove(action);
  };

  document.addEventListener("keydown", onKeyDown, true);
  return () => {
    document.removeEventListener("keydown", onKeyDown, true);
  };
}
