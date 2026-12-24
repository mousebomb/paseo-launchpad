# 脱敏宣传截图夹具

`index.html` 是按真实启动台界面重绘的纯前端模拟界面：项目名、路径、主机名、侧边栏工作区均为虚构数据，左侧侧边栏的工作区文字统一模糊打码；不读取任何真实 Paseo 数据。用于生成插件市场的 `assets/media/*.png`。

## 生成

```bash
chrome-cdp start
node tools/screenshot/render.mjs "file://$PWD/tools/screenshot/index.html?lang=en&page=1" assets/media/launchpad-en.png
node tools/screenshot/render.mjs "file://$PWD/tools/screenshot/index.html?lang=zh&page=1" assets/media/launchpad-zh-CN.png
node tools/screenshot/render.mjs "file://$PWD/tools/screenshot/index.html?lang=en&scene=menu" assets/media/launchpad-menu-en.png
node tools/screenshot/render.mjs "file://$PWD/tools/screenshot/index.html?lang=zh&scene=menu" assets/media/launchpad-menu-zh-CN.png
chrome-cdp stop --yes
```

默认输出 1338×1004 @2x（2676×2008）PNG；`?lang=zh|en` 切换中英文界面，`?scene=search` 可生成搜索状态，`?scene=menu` 生成项目右键菜单状态，`?page=2` 可生成第 2 页。
