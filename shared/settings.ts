/**
 * 启动台的主机级设置：自定义项目顺序。
 * scope 为 host，文档保存在 Paseo daemon 的 plugin-settings 目录下，
 * 桌面端、网页端和移动端共享同一份顺序；需要在 index.server.ts 注册。
 */
import { defineSettings, settingsRpc } from "@getpaseo/plugin";
import { z } from "zod";

/** 自定义顺序文档：projectOrder 是 `hostId:id` 形式的完整项目 key 列表 */
export const orderSettings = defineSettings({
  id: "order",
  scope: "host",
  version: 1,
  schema: z.object({
    projectOrder: z.array(z.string()).default([]),
  }),
});

export type OrderSettings = z.infer<typeof orderSettings.schema>;

/** 客户端直接读写设置文档用的 RPC 契约（保存失败时按最新 revision 重试） */
export const orderSettingsRpc = settingsRpc(orderSettings.id);
