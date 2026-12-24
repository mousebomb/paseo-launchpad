import type { PluginServerContext } from "@getpaseo/plugin/server";
import { orderSettings } from "./shared/settings";

export default function contribute(server: PluginServerContext) {
  // 注册主机级设置文档，数据落盘在 daemon 的 plugin-settings/paseo-launchpad/order.json
  server.registerSettings(orderSettings);
  return () => {};
}
