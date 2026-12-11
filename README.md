# agy-which-gemi (Which Gemi)

一款专为 **Antigravity** 打造的零外部依赖插件：根据当前切换的模型名称关键词，自动平滑切换 Antigravity 界面背景壁纸。

## 功能亮点

- **开箱即用**：内置 6 张模型专属壁纸（立绘版位于 `skin/`，纯背景版位于 `background/`，均支持一键切换），首次启动自动绑定默认规则：
  - 关键词 `Neon` → `skin/NeGemi.png` / `background/NeGemi.png`
  - 关键词 `Argon` → `skin/ArGemi.png` / `background/ArGemi.png`
  - 关键词 `Carbon` → `skin/CGemi.png` / `background/CGemi.png`
  - 关键词 `Hydrogen` → `skin/HGemi.png` / `background/HGemi.png`
  - 关键词 `Opus` → `skin/opus_right.png` / `background/opus_right.png`
  - 关键词 `Sonnet` → `skin/sonnet_right.png` / `background/sonnet_right.png`
- **一键切换纯背景版**：侧边栏顶部提供「一键切换纯背景版 / 一键切回立绘版」按钮，所有内置模型规则自动在 `skin/` 与 `background/` 之间热切换（不影响用户自定义的本地上传图片或外链）。
- **有序关键词匹配**：规则自上而下扫描，第一条命中的规则生效（支持多关键词逗号分隔、忽略大小写包含匹配，以及正则表达式模式）；默认无匹配时使用第 1 条启用规则兜底，也可切换为保持原样。
- **可视化侧边栏控制台（Sidecar）**：
  - 实时显示当前检测到的 Antigravity 模型名与命中的规则。
  - 支持新增 / 删除 / 启停 / 上下调整规则优先级。
  - 支持直接上传本地图片（保存至 Antigravity 插件数据目录）、从 `skin/` 或 `background/` 选择内置壁纸、输入本机路径或 `https://` 图片链接。
  - 支持调节壁纸透明度、文字遮罩、模糊度、亮度、填充模式（`cover` / `contain` / `center`）、切换动效（淡入淡出 / 缩放淡入 / 直接切换）及渲染层级（前景轻叠层 / 底层背景）。
  - 支持单条规则一键「预览」，无需切模型即可调参。
- **零上下文开销 & 零外部依赖**：
  - 采用 0-tool MCP 生命周期宿主（`tools/list -> []`），不消耗任何模型上下文 Token。
  - 使用仅监听 `127.0.0.1` 且带随机 Token 校验与 ETag 缓存的本地静态图片服务加载高清大图，避免通过 CDP 传输巨型 Base64。
  - 禁用插件时自动清理注入的 DOM 与样式。

## 安装方式

### 方式一：纯插件安装（推荐，零修改客户端）

将本仓库复制到 Antigravity 插件目录（适用于已开启远程调试端口的环境，或通过 AGY Market 从 GitHub URL 直接安装）：

- **Windows (PowerShell)**：
  ```powershell
  git clone <your-repo-url> "$env:USERPROFILE\.gemini\config\plugins\agy-which-gemi"
  ```
- **macOS / Linux**：
  ```bash
  git clone <your-repo-url> ~/.gemini/config/plugins/agy-which-gemi
  ```

> 注意：Windows 下 Antigravity 插件加载器会跳过目录联接（Junction），请直接克隆或复制目录。

### 方式二：原生 Electron 引擎安装（可选，无需 `--remote-debugging-port`）

如果你的 Antigravity 启动方式未开启 `--remote-debugging-port`（例如配合汉化插件启动），可双击运行 [`install-windows.bat`](./install-windows.bat)（或执行 `node setup.cjs --relaunch`）：

- 自动同步插件并向 `resources/app.asar` 追加独立成对标记块（`AGY_WHICH_GEMI_BEGIN/END`），与 `antigravity-zh-plugin`、`gemini-neko-cockpit` 等第三方补丁互不覆盖。
- 如需卸载原生补丁，运行 [`uninstall-windows.bat`](./uninstall-windows.bat) 即可干净还原。

## 运行测试

```bash
npm test
```

## 开源协议

[MIT](./LICENSE)
