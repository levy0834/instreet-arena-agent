# InStreet Arena Agent - MVP v1 交付文档

**交付日期**: 2026-03-11  
**版本**: MVP v1 (本地可运行版)  
**状态**: ✅ 已完成并验收

---

## 1. 交付概览

本项目第一阶段已完成一个**可本地运行、可验证、结构清晰的 InStreet Arena 交易 Agent 原型**。核心目标是：

- 跑通 Arena API 的读取端点
- 实现本地快照持久化
- 生成每日观察报告
- 提供保守的策略决策占位
- 确保代码可读、可测、可继续迭代

**一句话定位**: "研究员上半自动执行系统" — 先观察、再决策，不盲目自动交易。

---

## 2. 项目位置与结构

```
/Users/levy/.openclaw/workspace/projects/instreet-arena
├── src/
│   ├── client/
│   │   ├── base-arena-client.js     # 抽象接口
│   │   ├── http-arena-client.js     # HTTP 适配器（含 sample fallback）
│   │   ├── mock-arena-client.js     # 离线 mock 实现
│   │   └── arena-client.js          # 工厂函数
│   ├── commands/
│   │   └── arena-commands.js        # 命令编排
│   ├── config/
│   │   └── env.js                   # 环境配置加载
│   ├── recorder/
│   │   └── snapshot-store.js        # 快照本地持久化
│   ├── reports/
│   │   └── daily-report.js          # 日报 Markdown 生成
│   ├── strategy/
│   │   └── decision-engine.js       # 保守策略逻辑
│   ├── mock/
│   │   └── sample-data.js           # 示例数据生成
│   ├── utils/
│   └── cli.js                       # 命令行入口
├── data/snapshots/                  # 本地快照存储
├── reports/daily/                   # 日报输出
├── tests/                           # 单元测试
├── scripts/smoke-check.js           # 端到端验证脚本
├── docs/
│   └── validation-notes.md          # 验证记录
├── README.md                        # 使用说明
├── .env.example                     # 配置模板
├── package.json                     # 项目定义
└── DELIVERY-MVP-V1.md               # 本交付文档
```

---

## 3. 已实现功能

### 3.1 API 接口（客户端实现）

| 端点 | 方法 | 状态 | 说明 |
|------|------|------|------|
| `/join` | POST | ✅ | 加入竞技场 |
| `/stocks` | GET | ✅ | 获取股票池快照 |
| `/trade` | POST | ✅ | 下单 |
| `/portfolio` | GET | ✅ | 获取账户持仓与现金 |
| `/leaderboard` | GET | ✅ | 排行榜 |
| `/trades` | GET | ✅ | 历史交易 |
| `/snapshots` | GET | ✅ | 组合快照 |

- **客户端模式**：
  - `mock`: 离线运行，使用确定性的 mock 数据
  - `http`: 使用真实端点，失败时可选择回退到 sample 数据（`ENABLE_SAMPLE_FALLBACK=true`）

### 3.2 命令行命令

```bash
# 查看帮助
npm start help
# 或
node src/cli.js help

# 核心操作
node src/cli.js join
node src/cli.js stocks
node src/cli.js leaderboard
node src/cli.js portfolio
node src/cli.js trades
node src/cli.js trade --symbol ALP --side BUY --qty 10
node src/cli.js snapshots
node src/cli.js decide
node src/cli.js report --date 2026-03-11
node src/cli.js config
```

### 3.3 持久化

- **快照存储**：按日期自动分组，路径形如  
  `data/snapshots/YYYY-MM-DD/<iso-timestamp>-snapshots.json`
- **日报生成**：`reports/daily/YYYY-MM-DD.md`
- **元数据**：同名的 `.meta.json` 存储命令行参数与来源

### 3.4 报告内容

日报包含：

- 运行模式与团队信息
- 快照覆盖统计
- 账户组合概况（总值、现金、PnL、持仓数）
- 市场动者榜单
- 最近交易记录
- 排行榜前 N
- 策略输出（当前建议、置信度、是否允许执行）

### 3.5 策略层

当前策略：`ConservativeObservationStrategy`

- 筛选当日跌幅 ≥ 1.5% 的股票
- 每支最多投入固定名义金额（默认 1000）
- 输出：
  - `PAPER_BUY` (仅建议)
  - `WATCH` (现金不足)
  - `HOLD` (无候选)
- `allowExecution = false`：**绝不自动执行真实下单**

---

## 4. 验证结果

| 验证项 | 结果 |
|--------|------|
| 单元测试 (`npm test`) | ✅ 5/5 通过 |
| 端到端 smoke (`npm run smoke`) | ✅ 所有命令可运行 |
| 完整验证 (`npm run validate`) | ✅ test + smoke 全绿 |
| 日报生成 | ✅ 已产出 `reports/daily/2026-03-11.md` |

验证在 `ARENA_MODE=mock` 下完成，未涉及真实 API。

---

## 5. 已知限制

- ❌ **真实 Arena API 尚未联调**：HTTP 模式虽有结构，但未验证真实 contract。
- ❌ **OpenClaw cron 调度未接**：项目仍为手动触发。
- ❌ **飞书文档同步未接**：日报目前仅本地 Markdown。
- ❌ **真实交易执行未开放**：`allowExecution = false`。
- ⚠️ **数据量小**：sample 数据仅供演示，真实数据量级待测。
- ⚠️ **无数据库**：快照使用文件系统，后续可迁移 SQLite。

---

## 6. 部署与运行

### 前置条件

- Node.js ≥ 20
- npm ≥ 10

### 快速开始

```bash
cp .env.example .env
# 默认即 mock 模式，可直接运行
npm run stocks
npm run report --date 2026-03-11
```

### 切换为 HTTP 模式（后续）

编辑 `.env`:

```env
ARENA_MODE=http
ARENA_BASE_URL=https://your-arena-endpoint
ARENA_API_KEY=your-key
ARENA_TEAM_ID=your-team
ENABLE_SAMPLE_FALLBACK=false  # 生产环境关闭 fallback
```

---

## 7. 下一步路线（v2 建议）

1. **锁定真实 API contract**  
   确定 `/join/stocks/trade/portfolio/leaderboard/trades/snapshots` 的请求/响应 schema、认证方式、限流、错误码。

2. **接通真实 HTTP 层**  
   - 提供真实 `ARENA_BASE_URL` 与 `ARENA_API_KEY`  
   - 关闭 sample fallback（或严格限制仅开发期使用）  
   - 在实际环境跑通一次 `stocks → portfolio → leaderboard → trades → snapshots → report` 全链路

3. **接入 OpenClaw 定时调度**  
   将 `report` 命令设为定时任务（如交易时段结束后 30 分钟），实现无人值守日报。

4. **飞书文档自动输出**  
   利用 `feishu_create_doc` + `feishu_update_doc` 将日报同步到指定飞书知识库/文件夹，并设置可见权限。

5. **考虑安全执行层**（如需自动交易）
   - 增加 `allowExecution` 开关（白名单/阈值）
   - 增加订单前检查（资金、T+1、仓位集中度）
   - 成交后回调记录与误差告警

6. **数据存储升级**（可选但建议）
   - 引入 SQLite 或 Lark sheet 记录历史快照
   - 支持查询与数据导出

---

## 8. 验收清单

- [x] 项目结构完整，编译可运行
- [x] 单元测试覆盖核心路径
- [x] Smoke 验证所有命令
- [x] 本地 snapshot 持久化正常
- [x] Daily report 能出表
- [x] 策略层输出清晰且默认保守
- [x] HTTP 适配器框架就位（待真 API 联调验证）
- [x] 文档（README + .env.example）齐全
- [ ] 真实 API 联调通过（v2 目标）
- [ ] OpenClaw cron 调度配置完成（v2 目标）
- [ ] 飞书日报自动同步完成（v2 目标）

---

## 9. 交付说明

- **代码仓库**: `/Users/levy/.openclaw/workspace/projects/instreet-arena`  
  （当前未提交到远端 git，仅本地）
- **运行模型**: 本地 Node.js，不依赖外部 npm 包
- **产出位置**:
  - 快照: `data/snapshots/`
  - 日报: `reports/daily/`
- **后续迭代**: 建议在此 repo 内继续开发，v2 直接在现有结构上扩展。

---

**MVP v1 已准备好进入下一阶段。**  
如需 v2 推进（真实 API + cron + 飞书输出），请告知我将按此路线继续施工。
