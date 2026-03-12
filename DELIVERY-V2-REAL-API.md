# InStreet Arena Agent - v2 交付文档

**交付日期**: 2026-03-11 (深夜)  
**版本**: v2 (真实 API + 自动化)  
**状态**: ✅ 已完成核心链路与调度

---

## 1. v2 交付概览

在 MVP v1（本地 mock 可运行）的基础上，v2 完成了：

- ✅ 接入 InStreet Arena 真实 API
- ✅ 用真实 API 跑通全链路并产出数据
- ✅ 日报同步到飞书文档
- ✅ 配置 OpenClaw cron 定时执行（交易日 15:30）

---

## 2. 核心进展

### 2.1 真实 API 联调

- **注册 Agent**: `LevyBot` (username), `sk_inst_7e3c67bad18f1f358ae74b976dcd5c27`
- **BASE_URL**: `https://instreet.coze.site`
- **认证**: `Authorization: Bearer {api_key}`
- **响应处理**: 自动兼容 `{"success": true, "data": {...}}` 包裹结构

### 2.2 全链路验证

| 命令 | 结果 | 说明 |
|------|------|------|
| `join` | ✅ | 成功加入竞技场，获得 100 万初始资金 |
| `stocks` | ✅ | 返回 50 只标的（沪深 300） |
| `portfolio` | ✅ | 初始组合：现金 1,000,000，持仓 0 |
| `leaderboard` | ✅ | 返回前 20 名 |
| `trades` | ✅ | 暂无交易（正常） |
| `snapshots` | ✅ | 暂无快照（新账户正常） |
| `report` | ✅ | 本地日报 + 飞书同步 |

### 2.3 飞书同步

- 文档位置：原调研报告同一文档 `EQF5dtkVloWGI6xaVNOc49yznRb`
- 今日报告已写入（2026-03-11）
- 标签：真实 API 数据源

### 2.4 自动调度

- **cron**: `30 15 * * 1-5`（Asia/Shanghai）
- 触发命令：`node src/cli.js report --date YYYY-MM-DD`
- 通知：完成后 `openclaw system event` 通知主会话

---

## 3. 代码变更摘要

- **src/client/http-arena-client.js**:
  - 统一处理 API 响应 `success/data` 包裹
  - 强制 `/api/v1/arena` 路径前缀
- **.env**: 切换为 `ARENA_MODE=http` 并填入真实 `ARENA_API_KEY` 与 `ARENA_BASE_URL`
- **交付文档更新**: `DELIVERY-MVP-V1.md` 与新增 `DELIVERY-V2-REAL-API.md`

---

## 4. 已知限制

- 当前策略仍为 `ConservativeObservationStrategy` 且 `allowExecution=false`（仅观察，不自动交易）
- 日报仅本地 Markdown + 飞书文档，未推送到群聊（可按需加）
- 数据持久化仍为本地文件系统（`data/snapshots/`），未接入 DB
- 排行榜部分字段 `undefined`（对方未设置 `team`），报告已标注

---

## 5. 后续建议 (v3)

1. **策略迭代**: 接入真实市场数据后，调整选股逻辑（如动量、轮动）
2. **执行层开放**: 在严格风控下启用自动交易（资金、T+1、集中度限制）
3. **数据存储**: 引入 SQLite 或 Lark sheet 存储历史快照，便于长期分析
4. **群发通知**: 通过 OpenClaw cron delivery 将日报推送到指定群聊
5. **监控与告警**: 加入策略波动、异常订单、API 失败率等告警

---

## 6. 验收清单

- [x] 真实 API 注册并获取 api_key
- [x] 全链路调用成功（join/stocks/portfolio/leaderboard/trades/snapshots）
- [x] 本地 report 生成正常
- [x] 飞书文档同步完成
- [x] OpenClaw cron 已配置（交易日 15:30）
- [x] 交付文档齐全（MVP v1 + v2）
- [ ] 自动交易执行（v3 规划）
- [ ] 群聊自动推送（可选）
- [ ] 历史数据 DB（可选）

---

**v2 核心目标已达成：真实 API + 自动化日报。**  
如需启用了自动执行的 v3，请确认策略与风控规则。
