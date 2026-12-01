# AI 外交倾向

每个 AI 国家在生成时固定获得一种外交倾向。倾向只有五个 1–5 轴数值：它只移动决策阈值，不改变规则，也不读写任何额外的关系状态。AI 与玩家走同一套 `GameEngine` 门面和领域函数校验；随机性一律来自 `LCGRandom(seed ^ 常量)`。

## 1. 代码结构

```
src/game/ai/
  types.ts            AIController / AIAction / AITendencyId / AITendencyProfile / AITuning
  tendencies/         每种倾向一个模块，加 tuning / traits / combatPolicy
    index.ts          注册表、默认倾向、种子洗牌
    steward.ts / balanced.ts / expansionist.ts / trader.ts / cooperative.ts
    tuning.ts         五轴 → 阈值换算
    traits.ts         tooltip 文案
    combatPolicy.ts   战斗侧阈值：进攻比、最低组织度、守边偏好
  tendencies.ts       稳定门面，兼容旧 import
  standard.ts         StandardAI：建造、工厂生产、省份部队征兵
  index.ts            统一出口
src/game/diplomacy.ts       宣战 / 和平 / 战争目标阈值
src/game/defensePact.ts     双边共同防御条约提议、接受、解除与被动参战
src/game/trade.ts           贸易协定、请求与接受判定
src/game/requestHandlers.ts 待处理请求接受 / 拒绝 / 过期的统一入口
```

## 2. 五种倾向与五轴基线

五轴为进攻性、防御性、扩张欲、条约意愿、战争容忍；3 为中性，1/5 为两端。

| 倾向（ID） | 进攻性 | 防御性 | 扩张欲 | 条约意愿 | 战争容忍 |
| --- | --- | --- | --- | --- | --- |
| 守成 `steward` | 1 | 5 | 1 | 1 | 2 |
| 均衡 `balanced`（默认） | 3 | 2 | 4 | 2 | 3 |
| 扩张 `expansionist` | 5 | 3 | 5 | 2 | 5 |
| 商贸 `trader` | 2 | 3 | 2 | 4 | 2 |
| 协作 `cooperative` | 2 | 3 | 1 | 5 | 2 |

## 3. `tendencyTuning()` 换算

由五个轴上“偏离 3”的值钳制得到，集中定义在 `tendencies.ts`，便于审计与测试。

| 阈值 | 作用点 | 换算（近似） |
| --- | --- | --- |
| `attackRatio` | 省份部队进攻所需的攻/守力量比 | 1.1 − 0.08×进攻性偏离 − 0.03×扩张欲偏离 + 0.02×防御性偏离 |
| `attackMinOrg` | 低于此组织度的省份部队改为休整 | 30 − 3×进攻性偏离 + 4×防御性偏离 |
| `warPowerRatio` | 对邻国宣战所需的力量优势 | 1.15 − 0.07×进攻性偏离 − 0.05×扩张欲偏离 + 0.04×条约意愿偏离 |
| `warMinDay` | 最早考虑开战的回合 | 5 − 进攻性偏离 − ⌊扩张欲偏离/2⌋ |
| `fatigueDays` | 战争持续多久后主动求和 | 10 + 2×容忍偏离 + 防御性偏离 |
| `peacePowerRatio` | 弱于对手多少时接受和平 | 0.85 − 0.05×容忍偏离 − 0.02×防御性偏离 |
| `offerMinDays` / `offerPowerRatio` | 向玩家求和的时机与力量比 | 5 + 容忍偏离 / 0.65 − 0.05×容忍偏离 − 0.02×防御性偏离（各自计算） |
| `fortAppetite` | 边境要塞与工事偏好 | (防御性 − 1) / 4 |

## 4. 已落地行为

- **外交**：宣战力量比、最早开战日、战争疲劳、和平接受 / 提出、目标国选择；双边共同防御条约（仅被动参战，不共享通行权，不参与主动进攻）与拒绝冷却；贸易协定及待处理请求。发给玩家的请求在顶栏下方显示旗帜 + 条约图标，答复走统一确认框，不答复则按期失效。
- **战斗**：省份部队统一参战；进攻力量比、休整组织度、受威胁城市回防。
- **建造**：防御优先基础设施 / 要塞，贸易 / 和平优先农场，其余优先工厂。
- **征兵**：在己方省份即时招募，进攻倾向提高坦克 / 火炮比例，防御倾向保留步兵；没有独立野战军，也没有训练队列。

## 5. 观察入口与 tooltip

倾向描述与特质短语通过 `tendencyHelpBody()` 展示；五轴数值和阈值只保留在本文档，不出现在玩家文案中。

- 省份 / 州情报面板：外交倾向 `(i)`；
- 外交面板国家卡片：外交倾向 `(i)`；
- 开局巡视的「国家详情」面板：同上。

## 6. 世界生成

国家总数始终等于设定的 `nationCount`。每个国家只生成五轴 `tendency`，不再额外生成附属国或拆分小国；大国与小国的差异来自地图与资源分布。
