# Nitro Battle

[English](README-en.md) | 中文

一款**零运行时依赖**的单人回合制大战略游戏。程序把用 Voronoi 图生成的大陆划分为省与州；你招募军团、争夺相邻的州、经营六种资源的经济，并通过战争、和平、贸易与防御同盟与 AI 国家周旋。同一套代码既能运行在浏览器里，也能打包成 Electron 桌面应用。

## 🎮 什么是 Nitro Battle

- **程序化世界** —— 基于种子生成 Voronoi 大陆，包含地形、城市、州与国家；相同的种子加上相同的操作，永远得到同一场战役。
- **州级战争** —— 在省内即时招募，把军团分配到州，再从相邻州发起进攻；战斗每天自动结算。
- **经济与治理** —— 资金、人力、工业、政治力、原材料与粮食六种资源，以及省/州建设与政策切换。
- **外交** —— 战争目标、和平协议、双边防御同盟、贸易协定，以及 AI 提出的请求。
- **五种 AI 倾向** —— 敌对国家由可调校的 AI 画像驱动。
- **两种胜利方式** —— 消灭所有对手，或在战役截止日（第 800 天）到来时保持最高分。

## 🕹️ 如何游玩

1. 开始新游戏：选择国家、地图规模与种子。
2. 每天消耗资源：把军团招募进国家预备队、分配到州，并排队安排建设或政策变更。
3. 进攻相邻的敌州即可开战；增援按骰点加入。
4. 通过外交宣战、提出和平、签订防御同盟或贸易协定。
5. 点击 **结束回合**（或按 `E` / `Space`）结算当天 —— AI 行动、战斗、收入与建设一起推进。
6. 通过征服取胜，或在第 800 天结束时以最高分获胜（省份 + 工厂 ×3 + 军团 ×2 + 基础设施覆盖率）。

游戏内的作战手册收录了详细规则。调试时可以按 `` ` `` 打开终端 —— 使用 `?debug=1&seed=42&cells=600&nations=4&nation=0` 这类 URL 参数可以跳过菜单，直接用固定种子开始游戏。

## 🛠️ 如何构建

需要 Node.js 24+。

```bash
npm install

# Web
npm run dev        # 开发服务器 http://127.0.0.1:5000
npm run build      # 生产构建 → dist/
npm run preview    # 预览 dist/

# 桌面端（Electron）
npm run electron:dev     # Vite 开发服务器 + Electron 热更新
npm run electron:start   # 构建后在 dist/ 上运行 Electron
npm run electron:build   # 打包安装包 → release/（NSIS / dmg / AppImage）

# 检查
npm run typecheck
npm run lint
npm test                 # node --test src/tests/*-regression.ts
```

架构说明见 [`../.ai/PROJECT.md`](../.ai/PROJECT.md)；AI 倾向的文档在 [`ai-tendencies.md`](ai-tendencies.md)。

## 📜 许可证

[MIT](../LICENSE)

`public/assets/icons/` 下的 UI 图标来自 [Lucide](https://lucide.dev/)（`lucide-static` v1.79.0），以 **ISC** 许可证授权；每个 SVG 都保留了原始的 `@license` 头。`public/assets/flags/` 下的国家旗帜徽章是本项目的原创单色作品。
