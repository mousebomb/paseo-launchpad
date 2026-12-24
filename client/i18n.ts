import { defineTranslations } from "@getpaseo/plugin/client";

/**
 * 插件运行时文案资源。
 * - en 为默认语言与兜底语言，新增文案先写英文；
 * - zh-CN 与 en 的 key 必须完全一致，插值占位符（{{count}} 等）也必须同名；
 * - 注册给宿主的静态文案用 translations.message(key)（宿主会随语言切换重新解析），
 *   组件里的动态文案用 useTranslation(translations) 获取响应式 t。
 */
export const translations = defineTranslations({
  resources: {
    en: {
      app: {
        title: "Launchpad",
      },
      actions: {
        open: "Open Launchpad",
        prevPage: "Launchpad: Previous page",
        nextPage: "Launchpad: Next page",
      },
      search: {
        placeholder: "Search projects by name or path…",
        inputLabel: "Search projects",
        clearLabel: "Clear search",
        results_one: "{{count}} match",
        results_other: "{{count}} matches",
      },
      counts: {
        projects_one: "{{count}} project",
        projects_other: "{{count}} projects",
      },
      empty: {
        noProjectsTitle: "No projects yet",
        noProjectsHint:
          "Add projects in Paseo first, and they'll appear here in the order they were added.",
        noMatchesTitle: "No matching projects",
        noMatchesHint: "Try another keyword, or clear the search to see all projects.",
      },
      footer: {
        hint: "Click or press Enter: new workspace · Drag or long-press an icon to reorder · Arrows: select · Scroll / PageUp PageDown: turn pages",
      },
      order: {
        saveFailed: "Couldn't save the new order. Please try again.",
      },
      pager: {
        previous: "Previous page",
        next: "Next page",
        page: "Page {{page}}",
        indicator: "Page {{page}} of {{pageCount}}",
      },
      project: {
        openLabel: "Open {{project}} in a new workspace",
      },
      projectMenu: {
        openInNewWindow: "Open in new window",
        openInFileManager: "Open in file manager",
        moveToFront: "Move to front",
        moveToEnd: "Move to end",
        openInNewWindowFailed: "Couldn't open a new window",
        openInFileManagerFailed: "Couldn't open the project in the file manager",
      },
    },
    "zh-CN": {
      app: {
        title: "启动台",
      },
      actions: {
        open: "打开启动台",
        prevPage: "启动台：上一页",
        nextPage: "启动台：下一页",
      },
      search: {
        placeholder: "搜索项目名称或路径…",
        inputLabel: "搜索项目",
        clearLabel: "清除搜索",
        results_one: "找到 {{count}} 个",
        results_other: "找到 {{count}} 个",
      },
      counts: {
        projects_one: "共 {{count}} 个项目",
        projects_other: "共 {{count}} 个项目",
      },
      empty: {
        noProjectsTitle: "还没有项目",
        noProjectsHint: "先在 Paseo 里添加项目，它们会按添加时间出现在这里。",
        noMatchesTitle: "没有匹配的项目",
        noMatchesHint: "换个关键词，或清除搜索回到全部项目。",
      },
      footer: {
        hint: "点击或回车进入新建工作区 · 拖动或长按图标调整顺序 · 方向键选中 · 滚轮 / 触控板 / PageUp PageDown 翻页",
      },
      order: {
        saveFailed: "顺序保存失败，请重试",
      },
      pager: {
        previous: "上一页",
        next: "下一页",
        page: "第 {{page}} 页",
        indicator: "第 {{page}} / {{pageCount}} 页",
      },
      project: {
        openLabel: "打开 {{project}}，新建工作区",
      },
      projectMenu: {
        openInNewWindow: "在新窗口中打开",
        openInFileManager: "在文件管理器中打开",
        moveToFront: "移动到最前",
        moveToEnd: "移动到最末",
        openInNewWindowFailed: "无法在新窗口中打开",
        openInFileManagerFailed: "无法在文件管理器中打开项目",
      },
    },
  },
});
