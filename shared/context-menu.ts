/**
 * 项目图标右键菜单的纯逻辑：菜单项可用性、菜单定位夹取、文件管理器 target 选择。
 * 不依赖 React / DOM，便于单测。
 */

/** 项目格子 DOM id 前缀，用于右键时从事件目标反查实际被点击的项目 */
const PROJECT_CELL_ID_PREFIX = "launchpad-project-";

/** 生成项目格子的 DOM id（Web 端挂在 Pressable 的 nativeID 上） */
export function projectCellId(key: string): string {
  return `${PROJECT_CELL_ID_PREFIX}${key}`;
}

/** 从 DOM id 解析项目 key；不是项目格子或为空时返回 null */
export function parseProjectCellId(id: string | null | undefined): string | null {
  if (!id || !id.startsWith(PROJECT_CELL_ID_PREFIX)) return null;
  const key = id.slice(PROJECT_CELL_ID_PREFIX.length);
  return key.length > 0 ? key : null;
}

/** pointerdown 事件中与上下文菜单判定相关的最小字段 */
export interface PointerPressInput {
  pointerType: string;
  button: number;
  ctrlKey: boolean;
}

/**
 * 判断这次 pointerdown 是否按普通主键按压处理（用于项目格子的点击 / 长按 / 拖拽）。
 * 触摸始终算普通按压；鼠标 / 触控笔排除右键、中键以及 macOS 的 Ctrl+点击（等效右键菜单），
 * 避免弹出右键菜单的同时又在松手时打开项目。
 */
export function isPrimaryContextSafePress(input: PointerPressInput): boolean {
  if (input.pointerType === "touch") return true;
  return input.button === 0 && !input.ctrlKey;
}

/** 右键菜单可执行的项目动作 */
export type ProjectMenuAction =
  | "openNewWorkspace"
  | "openInFileManager"
  | "moveToFront"
  | "moveToEnd";

/**
 * 菜单项可用性输入：
 * - 是否桌面端（Electron）、本地 daemon 的 serverId、项目所属主机；
 * - 项目在完整自定义顺序中的下标与项目总数（搜索态传 -1 表示不参与排序）。
 */
export interface ProjectMenuContext {
  hasDesktopHost: boolean;
  localServerId: string | null;
  hostId: string;
  orderIndex: number;
  orderCount: number;
}

/**
 * 计算右键菜单应显示的动作列表。
 * 菜单只对桌面端本机 daemon 的项目开放（文件管理器动作依赖桌面端预加载桥接），
 * 其余情况不弹菜单。首项为与左键点击等价的「新建工作区」。
 * 排序类动作按当前顺序位置动态显示：最前项不显示「移动到最前」，
 * 最末项不显示「移动到最末」，单个项目或搜索态（orderIndex < 0）两项都不显示。
 */
export function resolveProjectMenuActions(input: ProjectMenuContext): ProjectMenuAction[] {
  if (!input.hasDesktopHost) return [];
  if (!input.localServerId || input.localServerId !== input.hostId) return [];
  const actions: ProjectMenuAction[] = ["openNewWorkspace", "openInFileManager"];
  if (input.orderIndex < 0 || input.orderCount <= 0) return actions;
  if (input.orderIndex > 0) actions.push("moveToFront");
  if (input.orderIndex < input.orderCount - 1) actions.push("moveToEnd");
  return actions;
}

/** 本地文件管理器 target 的最小形状（Paseo 桌面端 listTargets 返回值） */
export interface DesktopTargetLike {
  id: string;
  kind: string;
}

/** 从桌面端可用目标中挑选系统文件管理器（Finder / Explorer / Files） */
export function pickFileManagerTarget<T extends DesktopTargetLike>(
  targets: readonly T[],
): T | null {
  return targets.find((target) => target.kind === "file-manager") ?? null;
}

/** 右键菜单定位输入：指针坐标与尺寸均相对启动台容器左上角（px） */
export interface MenuPlacementInput {
  pointerX: number;
  pointerY: number;
  menuWidth: number;
  menuHeight: number;
  containerWidth: number;
  containerHeight: number;
  /** 菜单与容器边缘的最小间距，默认 8px */
  margin?: number;
  /** 菜单与鼠标指针的间距，默认 2px */
  gap?: number;
}

export interface MenuPlacement {
  left: number;
  top: number;
}

/**
 * 计算右键菜单在容器内的位置：
 * 默认出现在指针右下方；右侧或下方放不下时翻到指针左侧或上方；
 * 最后整体夹回容器内并保留边距（容器比菜单还小时退化为贴边距）。
 */
export function computeMenuPlacement(input: MenuPlacementInput): MenuPlacement {
  const margin = input.margin ?? 8;
  const gap = input.gap ?? 2;
  const maxLeft = Math.max(margin, input.containerWidth - input.menuWidth - margin);
  const maxTop = Math.max(margin, input.containerHeight - input.menuHeight - margin);

  let left = input.pointerX + gap;
  if (left + input.menuWidth > input.containerWidth - margin) {
    left = input.pointerX - gap - input.menuWidth;
  }
  let top = input.pointerY + gap;
  if (top + input.menuHeight > input.containerHeight - margin) {
    top = input.pointerY - gap - input.menuHeight;
  }

  return {
    left: Math.min(Math.max(left, margin), maxLeft),
    top: Math.min(Math.max(top, margin), maxTop),
  };
}
