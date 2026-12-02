# Nitro Battle

English | [中文](docs/README-zh.md)

A single-player, turn-based grand strategy game with zero runtime dependencies. A Voronoi-generated continent is split into provinces and states; you recruit regiments, contest neighbouring states, manage a six-resource economy, and deal with rival AI nations through war, peace, trade and defensive pacts. The same codebase runs in the browser and as an Electron desktop app.

<img width="500" height="450" alt="image" src="https://github.com/user-attachments/assets/d99d9ad3-0851-486e-9f95-c28568cfc769" />

<img width="500" height="400" alt="image" src="https://github.com/user-attachments/assets/12027ad8-75fb-4c46-9d22-9af9248384cf" />


## 🎮 What's Nitro Battle

- **Procedural world** — seeded Voronoi continents with terrain, cities, states and nations. The same seed plus the same actions always produce the same campaign.
- **State-level warfare** — recruit instantly in provinces, assign legions and launch assaults from adjacent states; battles resolve automatically every day.
- **Economy and governance** — funds, manpower, industry, political power, raw materials and food, plus province/state construction and policy switches.
- **Diplomacy** — war goals, peace deals, bilateral defensive pacts, trade agreements, and AI requests.
- **Five AI tendencies** — rival nations are driven by tunable AI profiles.
- **Two ways to win** — eliminate every rival, or hold the highest score when the campaign deadline (day 800) arrives.

## 🕹️ How to Play

1. Start a new game: pick a nation, map size and seed.
2. Each day, spend your resources: recruit regiments into the national reserve, assign them to states, and queue construction or policy changes.
3. Attack an adjacent enemy state to open a battle; reinforcements join on a dice roll.
4. Use diplomacy to declare war, propose peace, sign defensive pacts or trade agreements.
5. Press **End Turn** (or `E` / `Space`) to resolve the day — AI turns, battles, income and construction all advance together.
6. Win by conquest, or finish day 800 with the highest score (provinces + factories ×3 + regiments ×2 + infrastructure coverage).

The in-game field manual (作战手册) explains the detailed rules. For debugging, open the terminal with `` ` `` — URL flags such as `?debug=1&seed=42&cells=600&nations=4&nation=0` skip the menu and start a seeded game.

## 🛠️ How to Build

Requires Node.js 24+.

```bash
npm install

# Web
npm run dev        # dev server at http://127.0.0.1:5000
npm run build      # production build → dist/
npm run preview    # preview dist/

# Desktop (Electron)
npm run electron:dev     # Vite dev server + Electron with hot reload
npm run electron:start   # build, then run Electron against dist/
npm run electron:build   # package installers → release/ (NSIS / dmg / AppImage)

# Checks
npm run typecheck
npm run lint
npm test                 # node --test src/tests/*-regression.ts
```

Architecture notes live in [`.ai/PROJECT.md`](.ai/PROJECT.md); AI tendencies are documented in [`docs/ai-tendencies.md`](docs/ai-tendencies.md).

## 📜 License

[MIT](LICENSE)

UI icons under `public/assets/icons/` come from [Lucide](https://lucide.dev/) (`lucide-static` v1.79.0) and are licensed under **ISC**; every SVG keeps its original `@license` header. Nation flag emblems under `public/assets/flags/` are original monochrome artwork drawn for this project.
