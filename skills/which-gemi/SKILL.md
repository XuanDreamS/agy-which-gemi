---
name: which-gemi
description: 打开 Which Gemi（agy-which-gemi）侧边栏背景设置面板，管理按模型名称关键词切换 Antigravity 背景壁纸的规则、自定义本地图片与外观参数。
---

# Which Gemi（按模型自动切换背景壁纸）

当用户想打开设置面板、查看当前检测到的模型与命中的壁纸规则，或自定义某个模型的背景图时使用此技能。

## 打开可视化设置面板

直接向用户输出侧边栏快捷入口（Antigravity 会渲染为一键打开的卡片）：

`[Which Gemi 背景设置](sidecar://agy-which-gemi/panel/)`

## 支持的功能

- **内置 6 套模型专属壁纸（立绘版 `skin/` + 纯背景版 `background/`）**：
  - `Neon` → `NeGemi.png`
  - `Argon` → `ArGemi.png`
  - `Carbon` → `CGemi.png`
  - `Hydrogen` → `HGemi.png`
  - `Opus` → `opus_right.png`
  - `Sonnet` → `sonnet_right.png`
- **一键切换纯背景版**：侧边栏支持在角色立绘版与纯背景版（仅保留渐变背景与右上角文字）之间一键热切换。
- **自上而下关键词优先匹配**：支持多个关键词（逗号分隔，忽略大小写）与正则表达式模式。
- **自定义图片**：支持在侧边栏直接上传本地图片、填入本机绝对路径或 `https://` 图片链接。
- **实时热生效**：修改规则、透明度、遮罩、模糊、亮度、填充方式、切换动效或预览规则后自动推送到所有 Antigravity 窗口，无需重启。
