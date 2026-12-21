import type {
  PluginClientContext,
  PluginSidebarItemProps,
} from "@getpaseo/plugin/client";
import { SidebarRow } from "@getpaseo/plugin/client/ui";
import { LaunchpadScreen } from "./client/Launchpad";
import { translations } from "./client/i18n";

/** 侧边栏顶部入口按钮（label 留空时默认使用注册的标题，随语言切换） */
function LaunchpadSidebarItem({ currentScreen, openScreen }: PluginSidebarItemProps) {
  return (
    <SidebarRow
      id="launchpad"
      icon="LayoutGrid"
      active={currentScreen?.screenId === "launchpad"}
      onPress={() => openScreen({ screenId: "launchpad" })}
    />
  );
}

export default function contribute(client: PluginClientContext) {
  // 整页启动台
  client.addScreen({
    id: "launchpad",
    title: translations.message("app.title"),
    Component: LaunchpadScreen,
  });

  // 入口 1：侧边栏顶部按钮
  client.addSidebarHeaderItem({
    id: "launchpad",
    title: translations.message("app.title"),
    Component: LaunchpadSidebarItem,
  });

  // 入口 2：全局动作 + 快捷键（默认 Mod+Shift+L，macOS 上是 Cmd+Shift+L）
  // 已核对 Paseo 0.22.1 内置默认快捷键，未占用该组合
  client.addAction({
    id: "open",
    title: translations.message("actions.open"),
    icon: "LayoutGrid",
    context: "global",
    run: ({ openScreen }) => openScreen({ screenId: "launchpad" }),
  });
  client.addKeybinding({ action: "open", combo: "Mod+Shift+L" });

  // 入口 3：⌘K 命令中心
  // 关键词保持稳定（兼容两种语言的搜索习惯）
  client.addCommandCenterItem({
    id: "open-launchpad",
    action: "open",
    keywords: ["launchpad", "启动台", "项目", "project"],
  });

  // 翻页动作本身不发指令，由启动台页面的 useActionHandler 接管
  client.addAction({
    id: "page.prev",
    title: translations.message("actions.prevPage"),
    context: "global",
  });
  client.addAction({
    id: "page.next",
    title: translations.message("actions.nextPage"),
    context: "global",
  });
  client.addKeybinding({
    action: "page.prev",
    combo: "PageUp",
    when: { scope: "launchpad" },
  });
  client.addKeybinding({
    action: "page.next",
    combo: "PageDown",
    when: { scope: "launchpad" },
  });

  return () => {};
}
