/**
 * 项目图标右键菜单的纯逻辑：菜单项可用性、菜单定位夹取、文件管理器 target 选择。
 * 不依赖 React / DOM，便于单测。
 */

/** 右键菜单可执行的项目动作 */
export type ProjectMenuAction = "openInNewWindow" | "openInFileManager";

/** 菜单项可用性输入：是否桌面端（Electron）、本地 daemon 的 serverId、项目所属主机 */
export interface ProjectMenuContext {
  hasDesktopHost: boolean;
  localServerId: string | null;
  hostId: string;
}

/**
 * 计算右键菜单应显示的动作列表。
 * 两项动作都依赖 Paseo 桌面端预加载桥接，且只对本机 daemon 的项目有意义，
 * 因此仅当处于桌面端且项目属于本地主机时返回动作；其余情况不弹菜单。
 */
export function resolveProjectMenuActions(input: ProjectMenuContext): ProjectMenuAction[] {
  if (!input.hasDesktopHost) return [];
  if (!input.localServerId || input.localServerId !== input.hostId) return [];
  return ["openInNewWindow", "openInFileManager"];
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
