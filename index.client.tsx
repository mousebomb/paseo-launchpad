import type {
  PluginClientContext,
  PluginSidebarItemProps,
} from "@getpaseo/plugin/client";
import { SidebarRow } from "@getpaseo/plugin/client/ui";
import { LaunchpadScreen } from "./client/Launchpad";

/** 侧边栏顶部入口按钮 */
function LaunchpadSidebarItem({ currentScreen, openScreen }: PluginSidebarItemProps) {
  return (
    <SidebarRow
      id="launchpad"
      icon="LayoutGrid"
      label="启动台"
      active={currentScreen?.screenId === "launchpad"}
      onPress={() => openScreen({ screenId: "launchpad" })}
    />
  );
}

export default function contribute(client: PluginClientContext) {
  // 整页启动台
  client.addScreen({ id: "launchpad", title: "启动台", Component: LaunchpadScreen });

  // 入口 1：侧边栏顶部按钮
  client.addSidebarHeaderItem({
    id: "launchpad",
    title: "启动台",
    Component: LaunchpadSidebarItem,
  });

  // 入口 2：全局动作 + 快捷键（默认 Mod+Shift+L，macOS 上是 Cmd+Shift+L）
  // 已核对 Paseo 0.22.1 内置默认快捷键，未占用该组合
  client.addAction({
    id: "open",
    title: "打开启动台",
    icon: "LayoutGrid",
    context: "global",
    run: ({ openScreen }) => openScreen({ screenId: "launchpad" }),
  });
  client.addKeybinding({ action: "open", combo: "Mod+Shift+L" });

  // 入口 3：⌘K 命令中心
  client.addCommandCenterItem({
    id: "open-launchpad",
    action: "open",
    keywords: ["launchpad", "启动台", "项目", "project"],
  });

  // 翻页动作本身不发指令，由启动台页面的 useActionHandler 接管
  client.addAction({ id: "page.prev", title: "启动台：上一页", context: "global" });
  client.addAction({ id: "page.next", title: "启动台：下一页", context: "global" });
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
