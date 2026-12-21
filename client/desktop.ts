import { pickFileManagerTarget } from "../shared/context-menu";
import type { DesktopTargetLike } from "../shared/context-menu";

/** 文件管理器 target（只声明本插件读取的字段） */
export type DesktopOpenTarget = DesktopTargetLike;

/**
 * Paseo 桌面端（Electron）预加载脚本用 contextBridge 挂在 window.paseoDesktop 上的内部桥接。
 * 这里只声明本插件用到的部分；非 Electron 环境（Web / 移动端）下不存在。
 * 不属于 @getpaseo/plugin 官方 API，升级 Paseo 后若桥接签名变化需同步调整。
 */
export interface PaseoDesktopHost {
  invoke(command: string, args?: unknown): Promise<unknown>;
  window: {
    openNew(options: { pendingOpenProjectPath?: string }): Promise<void>;
  };
  editor: {
    listTargets(input: { workspacePath?: string }): Promise<DesktopOpenTarget[]>;
    openTarget(input: { editorId: string; workspacePath: string }): Promise<void>;
  };
}

/**
 * 读取 window.paseoDesktop，并校验本插件依赖的方法都在。
 * 任何一项缺失（非 Electron、旧版本桥接变化）都返回 null，调用方据此隐藏右键菜单。
 */
export function getDesktopHost(): PaseoDesktopHost | null {
  const win = (globalThis as { window?: { paseoDesktop?: unknown } }).window;
  const host = win?.paseoDesktop;
  if (!host || typeof host !== "object") return null;
  const candidate = host as Partial<PaseoDesktopHost>;
  if (typeof candidate.invoke !== "function") return null;
  if (typeof candidate.window?.openNew !== "function") return null;
  if (typeof candidate.editor?.listTargets !== "function") return null;
  if (typeof candidate.editor?.openTarget !== "function") return null;
  return candidate as PaseoDesktopHost;
}

/** 读取桌面端本地 daemon 的 serverId，用来判断项目是否属于本机 */
export async function readLocalServerId(host: PaseoDesktopHost): Promise<string | null> {
  const status = await host.invoke("desktop_daemon_status");
  if (!status || typeof status !== "object") return null;
  const serverId = (status as { serverId?: unknown }).serverId;
  if (typeof serverId !== "string") return null;
  const trimmed = serverId.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/** 用项目根目录打开新的 Paseo 桌面窗口（与原生侧边栏项目菜单同一调用） */
export async function openProjectInNewWindow(
  host: PaseoDesktopHost,
  rootPath: string,
): Promise<void> {
  await host.window.openNew({ pendingOpenProjectPath: rootPath });
}

/** 用系统文件管理器（Finder / Explorer / Files）打开项目根目录 */
export async function openProjectInFileManager(
  host: PaseoDesktopHost,
  rootPath: string,
): Promise<void> {
  const targets = await host.editor.listTargets({ workspacePath: rootPath });
  const target = pickFileManagerTarget(Array.isArray(targets) ? targets : []);
  if (!target) {
    throw new Error("No file manager target available");
  }
  await host.editor.openTarget({ editorId: target.id, workspacePath: rootPath });
}
