# 启动台 Launchpad（Paseo 插件）

类 macOS Launchpad 的项目启动台：把所有 Paseo 项目按大图标网格铺开，固定分页，靠位置肌肉记忆快速点开项目并进入「新建工作区」流程。

## 功能

- **整页大图标网格**：读取 Paseo 已加载的全部项目及其配置图标，每页 6 列 × 4 行 = 24 个。
- **固定分页**：不滚动，翻页方式有底栏左右按钮、页码圆点、`PageUp` / `PageDown`。空位保留占位，位置不漂移。
- **固定排序**：沿用 Paseo 原生项目列表顺序（即项目添加时间，旧 → 新），不按最近使用重排。
- **实时搜索**：按项目显示名或根路径过滤，忽略大小写；清空搜索后回到原来的页码。
- **点击即新建**：点击项目（或键盘聚焦后回车）调用原生「新建工作区」流程并预选该项目。
- **多主机**：连接多个主机时，项目下方显示所属主机名；悬停时底栏显示项目完整路径。

## 入口

| 入口 | 说明 |
| --- | --- |
| 侧边栏顶部「启动台」按钮 | 点击打开 |
| `Cmd+Shift+L`（`Mod+Shift+L`） | 全局打开快捷键，可在 **设置 → 快捷键** 中修改 |
| `⌘K` 命令中心 | 搜索「打开启动台」或「launchpad」 |

> 已核对 Paseo 0.22.1 内置默认快捷键与已装插件，`Mod+Shift+L` 未被占用。

## 安装

要求 Paseo ≥ 0.22.1。

在 **设置 → 插件 → Plugin source** 粘贴本目录绝对路径并安装，或使用 CLI：

```bash
paseo plugin install /Users/rhett/MyWork/2026/paseo-launchpad
```

修改源码后重新加载：

```bash
paseo plugin reload paseo-launchpad
```

## 开发

```bash
npm install
npm run typecheck
npm test
```

目录结构：

```text
paseo-plugin.json     # 插件清单：id、名称、描述、版本要求
index.client.tsx      # 注册页面、侧边栏入口、动作、快捷键、命令中心项
client/Launchpad.tsx  # 启动台界面
shared/grid.ts        # 纯函数：分页、页码钳制、搜索过滤、固定网格排布
tests/grid.test.ts    # grid.ts 的单元测试（node:test）
```

## 已知限制（来自插件 API）

- 只能注册为 Paseo 主内容区的整页路由，侧边栏和顶栏仍保留，无法做成覆盖全窗口的浮层。
- 视觉基于 Paseo 的 React Native 组件和主题色，没有毛玻璃和过渡动画。
- 项目图标放大质量取决于项目原图分辨率；字母占位图标不受影响。
