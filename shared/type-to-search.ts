/**
 * 「直接打字即搜索」的按键判定：焦点不在搜索框时，把用户敲下的字送进搜索框。
 * 纯逻辑放在 shared/ 里，方便单测；DOM 监听在 client/web.ts。
 */

/** 一次按键的判定结果：consume=填进搜索框，focus=只把焦点交给搜索框，ignore=不处理 */
export type TypeToSearchAction = "consume" | "focus" | "ignore";

export interface TypeToSearchKey {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  isComposing?: boolean;
}

/** 判断按键是否应该触发/填入搜索框 */
export function classifyTypeToSearchKey(event: TypeToSearchKey): TypeToSearchAction {
  // 带 ⌘/Ctrl/Alt 的组合键留给全局快捷键
  if (event.ctrlKey || event.metaKey || event.altKey) return "ignore";
  // 输入法开始组字：只把焦点交给搜索框，后续候选字由输入法自然输入
  if (event.key === "Process") return "focus";
  if (event.isComposing) return "ignore";
  // 只接受可打印的单个字符（Enter、Esc、方向键、Tab 等长度都大于 1）
  if (event.key.length !== 1) return "ignore";
  // 空格留给当前聚焦的按钮/项目格子做激活
  if (event.key === " ") return "ignore";
  // 其他控制字符不当作搜索输入
  if (/[\u0000-\u001f\u007f]/.test(event.key)) return "ignore";
  return "consume";
}
