# Nitro Battle · 硝基战役

零运行时依赖的单机回合制大战略游戏：Voronoi 程序生成大陆，省份即时征兵，省份自动争夺，政策外交、双边共同防御条约与六资源经济。同一份代码跑网页与 Electron 桌面端。

完整架构见 [`.ai/PROJECT.md`](.ai/PROJECT.md)，AI 倾向见 [`docs/ai-tendencies.md`](docs/ai-tendencies.md)。

## 网页版

```bash
npm install
npm run dev        # http://127.0.0.1:5000
npm run build      # → dist/（相对路径产物，可静态托管）
npm run preview    # 预览 dist/
```

## 桌面版（Electron）

```bash
npm run electron:dev     # Vite dev server + Electron，带热更新
npm run electron:start   # 构建后用 Electron 加载 dist/
npm run electron:build   # 打安装包 → release/（Windows NSIS / macOS dmg / Linux AppImage）
```

- 渲染进程零 Node 能力（`contextIsolation` + `sandbox`），桌面能力只经 preload 暴露的 `window.nitro`，浏览器版行为不变。
- 页面走自定义 `app://nitro/` 协议（`file://` 下 ESM 会被 CORS 拦、`localStorage` 为 opaque origin）。
- 下载慢时设镜像：`ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/`，打包再加 `ELECTRON_BUILDER_BINARIES_MIRROR=https://npmmirror.com/mirrors/electron-builder-binaries/`。
- 应用图标当前为 Electron 默认图标，放到 `build/icon.ico`（Windows）/ `build/icon.icns`（macOS）即可替换。

## 检查

```bash
npm run typecheck   # tsc -b（浏览器侧 + 脚本/测试/桌面侧）
npm run lint
npm test            # node --test src/tests/*-regression.ts
```

日常验证优先用 Playwright 做可视化检查；提交前按序跑 typecheck → lint → test → build。

## 图标来源

`public/assets/icons/` 下的单色 SVG 均取自 [Lucide](https://lucide.dev/)（`lucide-static` v1.79.0），采用 **ISC 许可证**，可免费商用、无需署名；每个文件顶部保留了原始 `@license` 注释。界面通过 CSS mask 渲染，颜色继承 `currentColor`；地图上的资源图标另经 canvas 绘制。建筑与定位图标同样来自 Lucide。若需署名，可标注「Icons by Lucide (ISC)」。

地图容量标签上的「工 / 农 / 基 / 政 / 补 / 防」为纯文本单字，不是 emoji，不涉及图标授权。

## 其他

```bash
npm run gen:names   # 地名池生成脚本：node scripts/gen-names.ts --seed 42 --count 8
```
