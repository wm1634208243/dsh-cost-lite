# dsh-cost-lite

一个**轻量、可审计**的 [DeepSeek Harness（DSH）](https://github.com/deepseek-ai) 费用账本插件。它只做一件事：把宿主上报的每次模型调用用量，按 DeepSeek 官方人民币峰谷价换算成费用，追加写进本机账本，并提供一个模型工具、一个只读 HTTP 路由和一个独立 CLI 来查账。

- 零第三方依赖、无网络访问、不读取对话正文/工具参数
- 侧栏玻璃风格卡片（macOS 液态玻璃质感：半透明渐变、高光描边、柔和内阴影、背景模糊、蓝紫/青色氛围光、状态胶囊、渐变进度条）：**余额**、**本机今日**（本机 DSH 账本估算）、**官方今日**（平台账号全量）三行数字、**峰谷进度条**与「平价 · 56 分钟后进入高峰」提示；「官方今日」后带 ↗，点一下直接打开 DeepSeek 官方用量信息页面；点卡片其它区域打开明细弹窗（今日 / 近 7 天 / 全部、Token 构成、按模型拆分、按天趋势、峰谷状态与倒计时）
- 明细弹窗内附 **官方平台 · 今日（账号全量）**：通过宿主登录的 DeepSeek 账号授权读取 platform.deepseek.com 官方用量（消费金额 / API 请求次数 / Tokens），并与本机 DSH 估算并排显示差额
- 每条助手回复下方显示「本轮 ¥x · N 次调用」；输入区底部显示「本会话 ¥x · N 次」
- 模型工具 `cost_lite_report` / HTTP 路由 / CLI 三种查账方式
- 每次调用一行 JSON，随时可以用 `grep`/`jq` 审计
- 内置 DeepSeek 官方 CNY 峰谷价表 + 可选单价覆盖

> 状态：**v0.10.6 / 早期版本**。这是本地估算工具，不是 DeepSeek 官方账单。请把平台账单作为最终依据。

---

## 它解决什么问题

[dsh-cost-meter](https://github.com/Han-1413141/dsh-cost-meter) 功能全但体量大；如果你只想要：

1. 按 **DeepSeek 官方人民币价** 估算 DSH 费用；
2. 每次调用的 token、档位、单价、金额都能逐条查；
3. 一个模型可以直接调用的查账工具 + 一个终端报表脚本；

那么这个插件足够，而且代码量小（核心约 700 行，含注释）方便自己改价表。

## 计费口径

内置价表来自 DeepSeek 官方中文定价页的 **2026-09 档期**，单位：人民币元 / 每百万 token。

| 模型族 | 档位 | 缓存读取 `cacheHit` | 未缓存输入 `cacheMiss` | 输出 `output` |
|---|---|---|---|---|
| Flash（`deepseek-flash`、`deepseek-v4.1-flash`、`deepseek-v4-flash`、`deepseek-v4-flash-vision-exp`） | 谷价 off-peak | ¥0.02 | ¥1 | ¥4 |
| Flash | 峰价 peak | ¥0.04 | ¥2 | ¥8 |
| Pro（`deepseek-v4-pro`） | 谷价 | ¥0.15 | ¥4.5 | ¥13.5 |
| Pro | 峰价 | ¥0.30 | ¥9 | ¥27 |

**公式（每次调用）：**

```
costCny = ( input   × cacheMiss
          + output  × output
          + cacheRead × cacheHit
          + cacheWrite × (cacheWrite价 ?? cacheHit价)
          + reasoning × reasoning价(默认 0) ) / 1_000_000
```

- `input` 指**未命中缓存**的输入 token（宿主上报的 `inputTokens`）；`cacheReadTokens` 单列。
- `reasoningTokens` 仅在内置或覆盖价表给出 `reasoning` 单价时才另计；DeepSeek 内置表不另计。
- 费用以 **CNY** 记账；不做汇率换算。
- **峰谷按请求发起时刻判定**，不是完成时刻。
- 峰时段：UTC 01:00–04:00、06:00–10:00（北京 09:00–12:00、14:00–18:00），半开区间。
- 周末（2026-08-23 起，北京日历日）与配置的中国法定节假日全天谷价。
- 历史档位：`2026-08-16 16:00 UTC` 之前用 legacy base 价；`2026-08-16` 至 `2026-09-10 04:00 UTC` 之间用 2026-08 档期（Flash 谷价为 ¥0.05/¥1.5/¥4.5）；之后用上表。详见 `lib/pricing.js` 注释。
- 只有**provider id 含 `deepseek`** 的调用才会被计价。其他渠道或未知模型仍会记一行，但 `priced:false`、`costCny:0`，报告里会提示“未定价”，不会假装免费。

## 安装

DSH Desktop 使用自带 CLI 和 `desktop` profile：

```sh
dsh plugin --profile desktop add github:wm1634208243/dsh-cost-lite
```

或直接从本地目录安装（开发时）：

```sh
dsh plugin --profile desktop add /absolute/path/to/dsh-cost-lite
```

安装后**重启 DSH**。本插件是 host-only（无前端界面），加载后会：

1. 监听 `llm/stream` 瀑布，捕获 `usage` 块；必要时用 `session/event` 的 `assistant/message` 兜底；
2. 往 `$DSH_HOME/storages/dsh-cost-lite/calls/YYYY-MM-DD.jsonl` 追加记录；
3. 注册模型工具 `cost_lite_report`；
4. 注册只读路由 `GET /dsh-cost-lite/report`、`GET /dsh-cost-lite/turn`、`GET /dsh-cost-lite/balance`、`GET /dsh-cost-lite/platform`（受 DSH webserver 的 `auth: 'required'` 保护；余额读取宿主 `deepseekAccount` 服务，读取失败回退环境变量 `DEEPSEEK_API_KEY`；平台官方用量经宿主 `deepseekAccount.getPlatformSession()` 的账号授权以 `x-dsh-auth-token` 访问 `platform.deepseek.com/api/v0/usage/{cost,amount}`，token 只在内存请求头中使用，不落盘、不记录、不打日志）；
5. Client 半边注入四处界面：`sidebar.footer.action` 侧栏余额/今日/峰谷进度条卡片、`shell.overlay` 明细弹窗、`conversation.chat.turnTail` 每轮费用、`conversation.composer.dock` 本会话费用。

## 怎么用

### 1. 在对话里让模型查账

对 agent 说：

> 跑一下 `cost_lite_report`，period 用 today。

工具参数：

| 参数 | 说明 |
|---|---|
| `period` | `today`（默认） / `7d`（含今天近 7 个自然日） / `total`（全部保留记录） |
| `sessionId` | 可选，只统计指定会话 |

返回一份文本报告：调用次数、估算费用、各 token 桶、按模型拆分、未定价提示。

### 2. 界面

安装并重启后：

- **侧栏底部卡片**：三行数字 `余额 ¥44.08` / `本机今日 ¥2.0407`（本机 DSH 账本估算）/ `官方今日 ¥6.30 ↗`（平台账号全量），下面一条峰谷进度条和 `平价 · 21 分钟后进入高峰`（高峰时整条变橙色；周末/节假日标注全天平价）。「官方今日」是链接，点击直接打开 `https://platform.deepseek.com/usage`；点卡片其它区域打开明细弹窗。
- **点击卡片打开明细弹窗**：
  - 今日 / 近 7 天 / 全部 三个页签；
  - **Filling 风格玻璃（v0.10.5 侧栏 / v0.10.6 统计弹窗统一，暗色 F2 / 浅色 F3）**：参考 filling.initzo.com 的玻璃 token——克制、无噪点、无折射、无彩色氛围光。暗色用 F2：`rgba(10,22,38,.31)` 深蓝黑半透明底 + `blur(30px) saturate(1.18)` + `rgba(148,163,184,.24)` 细边 + 顶部 10% 白内高光 + 轻外阴影，文字 `#f1f5f9` / 标签 `#a8b4c4` / 链接 `#93c5fd`，胶囊深色底、峰谷条用淡灰轨道；浅色用 F3（网站浅色原味）：`rgba(255,255,255,.72)` 近白磨砂 + `blur(24px) saturate(1.12)` + 冷灰细边 + 白色内高光 + 极轻阴影，深色文字、`#2563eb` 链接。
  - **统计弹窗统一（v0.10.6）**：弹窗改为 Filling 同语言——暗色 `rgba(8,18,32,.82)` 深蓝黑玻璃底 + `blur(30px) saturate(1.18)` + 冷灰细边/顶部内高光/深阴影；浅色 `rgba(255,255,255,.86)` 近白磨砂 + `blur(24px) saturate(1.12)` + 冷灰边/极轻阴影。去掉了原来的蓝紫渐变/极光背景，金额改为平面白/墨色粗体，页签改为胶囊 chip，关闭按钮改为圆形；内部分区卡、渠道卡、按模型条、图例、坐标轴、页签、警告卡与按钮全部按 F2/F3 配色统一；标题栏仍固定在顶部、仅内容区滚动。

  - **数值平滑过渡**：侧栏「余额 / 本机今日 / 官方今日」和弹窗大号金额用 rAF 缓动补间（约 0.6s，三次缓出）从旧值滚动到新值，首次加载直接显示目标值不闪动；峰谷胶囊颜色、进度条宽度与配色带 CSS transition；支持 `prefers-reduced-motion` 关闭文字淡入动画。
  - **固定标题栏**：关闭按钮所在的头部固定在弹窗顶部不随内容滚动，仅下方内容区滚动；
  - **玻璃化重设计**：深蓝液态玻璃弹窗（半透明渐变 + 背景模糊 + 极光氛围光），顶部品牌冰柱标、大号渐变金额、分段胶囊页签、毛玻璃内容卡；
  - **费用趋势图**：今日按小时（24 小时 SVG 面积曲线 + 渐变描边 + 数据点），近 7 天 / 全部按天（SVG 柱状图，缺失日期自动补零，悬停看当天金额与调用次数）；
  - **Token 构成环形图**：缓存读取/未缓存输入/输出/缓存写入 分段圆环，中央缓存命中率，右侧图例带 Token 数与占比；
  - **按模型**：金额、次数、输入/缓存读/输出、占比条、未定价提示；
  - **官方平台 · 今日（账号全量）**：从 `platform.deepseek.com` 官方用量接口取当日消费金额、API 请求次数、Tokens，并给出与本机估算的差额；账号级全量可能包含其他客户端、插件启用前、或峰值时段的历史用量，和「本机 DSH 账本估算」不是同一口径；
  - 大号估算费用、调用次数、未定价次数；
  - 峰谷胶囊：`当前计价：平价 · 约 56 分钟后进入高峰`（高峰时变色；周末/节假日标注全天平价）；
  - Token 构成：未缓存输入、缓存读取、缓存写入、输出、缓存命中率；
  - 按模型：金额、次数、token 明细、占比条、未定价提示；
  - 按天趋势（近 7 天有多天记录时显示柱状图）；
  - 官方区带「打开官方用量信息页面 ↗」链接；
  - 底部显示数据更新时间与「立即刷新」；Esc、点击遮罩或 × 关闭。
- **每轮费用**：在每条助手回复的尾部显示 `本轮 ¥x.xxxx · N 次调用`（按 `turn` 号从账本聚合）。
- **本会话费用**：输入区底部 dock 显示 `本会话 ¥x.xxxx · N 次`，每 30 秒刷新。
- 这些数字都只来自本机 DSH 账本；尚未接入余额、套餐额度和价格同步。

### 3. HTTP 只读接口

```
GET /dsh-cost-lite/report?period=today
GET /dsh-cost-lite/report?period=7d&sessionId=<id>
GET /dsh-cost-lite/turn?sessionId=<id>&turn=<number>
GET /dsh-cost-lite/balance?refresh=1
GET /dsh-cost-lite/platform?refresh=1
```

返回 JSON（`summary` 结构，含 `calls`、`costCny`、`usage`、`byModel`、`bySession`、`byDay`）。与 DSH 其他私有路由一样需要登录态。

### 4. 终端 CLI

```sh
node bin/report.mjs --period today
node bin/report.mjs --period 7d --json
node bin/report.mjs --period total --session <session-id>
node bin/report.mjs --home /custom/dsh-home --period today
```

输出示例：

```
DSH Cost Lite · 今日（2026-12-24）
调用 46 次 · 估算费用 ¥0.5110（CNY；按内置峰谷价估算，不等于官方账单）
Token：未缓存输入 217,666 · 缓存读取 3,950,720 · 缓存写入 0 · 输出 53,589
按模型：
  - deepseek-flash：¥0.5110 · 46 次 · …
```

## 用户配置（可选）

编辑 `$DSH_HOME/storages/dsh-cost-lite/config.json`（默认 `~/.dsh/storages/dsh-cost-lite/config.json`），重载插件或重启 DSH 后生效：

```json
{
  "peakEnabled": true,
  "holidays": ["2026-10-01", "2026-10-02"],
  "models": {
    "deepseek-flash": { "cacheHit": 0.02, "cacheMiss": 1, "output": 4 },
    "deepseek-v4-pro": {
      "cacheHit": 0.15, "cacheMiss": 4.5, "output": 13.5,
      "peak": { "cacheHit": 0.30, "cacheMiss": 9, "output": 27 }
    }
  }
}
```

- `models` 的键是模型 id（如 `deepseek-flash`）。给了覆盖就以覆盖为准，**不再走内置档期**；把 `cacheHit/cacheMiss/output` 视为谷价，峰价默认翻倍，提供了 `peak` 对象则用 `peak` 里的值。
- 可选字段：`cacheWrite`（缺省跟 `cacheHit`）、`reasoning`（缺省 0）。
- `peakEnabled: false` 时始终按谷价。
- 改完价表后历史记录不会自动重算——旧调用保留当时写入的金额；要重算请自行处理 `calls/*.jsonl`（或开新账本目录）。

- **明暗主题自适应**：暗色下为深蓝液态玻璃；DSH 浅色主题（body 无 `data-ds-dark-theme`）下自动切为磨砂白玻璃 + 深色文字、浅蓝胶囊、较深蓝/青进度条，侧栏卡片与统计弹窗均覆盖。

### 未配置的第三方渠道：官方价兜底 + 一致性提醒

- 没有在 `providers` 里配置的非 DeepSeek provider，只要模型能识别为 DeepSeek Flash / Pro 系列，v0.9 起**直接按官方人民币价表与官方峰谷日历估算**（v0.10 起在汇总与界面中单列为 `third-party` 渠道，不与官方 API 混淆），记为 `priceSource:"official-fallback"`、`billing:"api"` 的按量估算（不再显示未定价 ¥0）。识别不了的模型仍按未定价记录 token。
- 配置了 `providers` 的渠道，会与该模型的**官方空闲价与高峰价**逐项比对：若缓存读/未缓存输入/输出任一项单价不同，或渠道没有采用官方峰谷（`peakEnabled !== true`），该调用记录会带上 `warnings`：
  - `price-mismatch`：渠道价目 vs 官方空闲/高峰价（每百万 token）
  - `peak-mismatch`：渠道为固定价、不随官方高峰/空闲变化
- 汇总 `warnings` 去重计数；侧栏/弹窗加载到带 warning 的今日数据时，**自动弹出「计费口径提醒」弹窗**，列出不一致项与受影响次数；点「知道了」关闭（签名保存在 localStorage，同一组提醒不再反复弹），点「查看费用明细」进入明细；弹窗内也会显示同样的提醒卡片。
- **检测范围说明**：插件只能比对“你配置的渠道价/峰谷 vs 官方价/峰谷”。未配置的第三方渠道因为拿不到该渠道真实报价，只能按官方价兜底估算，无法判断实际是否一致；要触发不一致提醒，需要把该渠道的实际单价/峰谷写进 `config.json` 的 `providers`。订阅 Plan 的 `billing:"plan"` 调用同样会做这套价目/峰谷比对（常见情况会提示价格与峰谷均不一致，因为订阅不按官方 token 单价/峰谷扣费）。

## 第三方渠道与订阅 Plan（阿里百炼 Coding Plan / MiniMax 等）

默认只给 DeepSeek 官方（provider 含 `deepseek`）按官方价计价；其它 provider 的调用会记 token 但标记未定价。要让订阅类渠道正确入账，在 `config.json` 加 `providers`：

```json
{
  "providers": {
    "alibaba": {
      "label": "阿里百炼 Coding Plan",
      "billing": "plan",
      "match": ["alibaba", "bailian", "dashscope"],
      "models": {
        "deepseek-v4.1-flash": { "cacheHit": 0.02, "cacheMiss": 1, "output": 4 }
      }
    },
    "minimax": {
      "label": "MiniMax 订阅",
      "billing": "plan",
      "models": {
        "*": { "cacheHit": 0.01, "cacheMiss": 0.5, "output": 2 }
      }
    }
  }
}
```

- **匹配**：host 上报的 provider id（小写）等于配置键、或包含 `match` / `providers` 数组里任一别名即匹配（最长别名优先）。所以 `alibaba`、`dsh-alibaba`、`dashscope` 之类都能命中。
- **未配置渠道的兜底**：非 DeepSeek provider 但模型属于 DeepSeek Flash/Pro 家族时，自动按官方价表 + 官方峰谷计价，`priceSource:"official-fallback"`；配置了 `providers` 的渠道优先走配置并做一致性检测。
- **`billing`**：`"plan"` 表示订阅制——该调用 `costCny = 0`（无按量实付），同时按 `models` 里的列表单价折算 `equivalentCny`（**API 等值，不是实付**）；省略或 `"api"` 则按列表价记 `costCny`，`equivalentCny = 0`。
- **`models`**：键是模型 id（原始名或规范化名均可，找不到时可用 `"*"` 通配）；单价单位 **CNY / 每百万 token**：`cacheHit`（缓存命中）、`cacheMiss`（未命中，也接受 `input`）、`output`；可选 `cacheWrite`、`reasoning`、`peak`（给了 `peak:true` 时峰价翻倍，或写显式 `peak:{...}`），`peakEnabled` 默认 `false`（订阅通常不分峰谷；设为 `true` 复用 DeepSeek 的峰谷日历）。
- **账本字段**：每条调用记录 `billing`（`api`/`plan`）、`planId`、`planLabel`、`costCny`（按量实付估算）、`equivalentCny`（订阅等值）、`apiCostCny`。
- **汇总与界面**：`本机今日` / 弹窗大数字 / 按模型 / 按天·小时图 = `按量 + 订阅等值` 的合计；弹窗顶部注明 `按量 ¥x + 订阅等值 ¥y（API 等值，非实付）`，并新增「订阅方案 · API 等值（非实付）」卡片列出每个 plan 的等值、次数与 token。CLI 报告同样输出「其中：按量… · 订阅等值…」。
- **官方 API vs 第三方 API 渠道拆分**（v0.10）：每条记录带 `channel: "official" | "third-party"`；汇总新增 `byChannel.official` / `byChannel['third-party']`。弹窗在峰谷胶囊下方新增两张渠道卡：**官方 DeepSeek API**（按量估算 · 次数 · 输入/输出）与**第三方渠道（API / 订阅）**（按量 + 订阅等值 · 次数）。「官方平台对账」的差额只与官方渠道成本比较，不再把第三方消费混进差额。CLI 报告输出「官方 DeepSeek 渠道 / 第三方渠道」两行。
- **未包含**：阿里百炼 / MiniMax 的订阅额度、剩余配额、月费回本倍数需要各厂商额度接口或手填额度，本版尚未接入；`equivalentCny` 只按你配置的模型列表价折算用量价值。未配置的 provider 仍按未定价记录（token 保留、费用 ¥0）。

## 轮询间隔与官方风控

三类刷新互相独立，单位秒，可在 `config.json` 的 `poll` 中调整（范围有下限保护，改完重载插件/重启 DSH 生效）：

```json
{
  "poll": {
    "reportSeconds": 30,
    "balanceSeconds": 120,
    "platformSeconds": 300
  }
}
```

| 参数 | 默认 | 范围 | 实际动作 |
|---|---|---|---|
| `reportSeconds` | 30 | 10–3600 | 重新读本机 `calls/*.jsonl` 聚合（**纯本地，无任何网络请求**） |
| `balanceSeconds` | 120 | 30–3600 | 宿主 `deepseekAccount.getBalance` → 上游账号余额接口 1 次；宿主缓存 TTL 略小于该间隔，多个组件共享同一份缓存 |
| `platformSeconds` | 300 | 60–3600 | 官方平台用量：`/api/v0/usage/cost` + `/api/v0/usage/amount` 共 2 个 HTTP 请求；宿主缓存 TTL 同样按该间隔 |

- v0.4 及之前是：本机 30 秒、余额 60 秒、**官方平台用量也 60 秒**（每分钟 2 次平台后台请求），确实偏频繁。
- v0.5 起默认：本机 30 秒、余额 120 秒、官方平台 300 秒（每 5 分钟 2 次请求），并加了宿主级缓存，重复打开弹窗不会重复打上游。
- **风控提示**：平台用量接口是 platform.deepseek.com 网页控制台使用的私有接口（非公开 API），余额接口是账号服务接口；官方没有承诺第三方轮询的配额。间隔过短（尤其 <60 秒）可能被限流/WAF 拦截或影响账号安全，v0.5 把下限锁到 余额 ≥30 秒、平台 ≥60 秒，**建议保持默认 300 秒或更长**，不要设成几秒级。即便被拦截，也只影响余额/官方今日显示（显示 `—`/不可用），不影响本机账本与费用估算。

## 账本与隐私

```
$DSH_HOME/storages/dsh-cost-lite/
├── config.json                 # 可选
└── calls/
    ├── 2026-12-24.jsonl        # 每行一次已入账调用
    └── ...
```

一行记录形如：

```json
{
  "at": 1798086532440,
  "day": "2026-12-24",
  "sessionId": "session-81c7…",
  "turn": null,
  "step": null,
  "provider": "deepseek-account",
  "model": "deepseek-flash",
  "responseModel": "deepseek-flash",
  "usage": { "input": 18334, "output": 464, "cacheRead": 16768, "cacheWrite": 0, "reasoning": 0 },
  "priced": true,
  "pricedModel": "deepseek-flash",
  "family": "flash",
  "tier": "offPeak",
  "rates": { "cacheHit": 0.02, "cacheMiss": 1, "output": 4 },
  "priceVersion": "cny-deepseek-2026-09",
  "reason": null,
  "costCny": 0.0319…
}
```

- 不记录对话内容、工具参数、系统提示、密钥、请求头。
- 不发起任何网络请求；不依赖第三方包（只用 `node:` 内置模块）。
- 日期按宿主机本地时区归入 `YYYY-MM-DD` 文件；峰谷判定固定用 UTC 窗口 + 北京日历。
- 删除某个 `calls/*.jsonl` 只会丢掉那天的明细与合计；**删对话不会删这里的账本**。
- 写入用 `appendFileSync` 追加整行；报告读取会跳过损坏/截断的行。

## 已知边界

- **是估算，不是账单**：平台账单还取决于官方是否调价、账号级其他消费、其他客户端/机器、结算延迟等；本插件只管本机 DSH 在加载期间观察到的调用。
- **内置价表是静态快照**：DeepSeek 调价后需要更新 `lib/pricing.js` 或写 `config.json` 覆盖。`priceVersion` 会随记录保存。
- **只支持 DeepSeek 官方 CNY 价**：非 `deepseek` provider 或未知模型记为未定价（token 保留、费用 0）。
- **UI 有侧栏余额/今日/峰谷进度条、明细弹窗、每轮与本会话费用**；还没有套餐额度/用量、输入框下方完整费用行、预算、多语言切换与图表库级别的可视化。
- **余额**来自宿主登录的 DeepSeek 账号钱包（与 设置→账号 同源）或环境变量 `DEEPSEEK_API_KEY` 的开放平台余额；未登录且无 API Key 时显示 `—`。其他厂商余额不支持。
- **官方平台用量**走 platform.deepseek.com 的私有后台接口（非公开 API），依赖宿主登录的 DeepSeek 账号 grant；未登录或接口变更时该区显示不可用，不影响本机估算。该接口返回的是账号级当日消费，不含逐条调用明细，所以不能用来逐条重算成本；逐条成本仍由本机账本按官方价表估算。
- **关于价格**：内置价表对应 DeepSeek 官方中文定价页 2026-09 起的价目（Flash 谷价 ¥0.02/¥1/¥4，Pro ¥0.15/¥4.5/¥13.5，峰价翻倍），截至 v0.4.0 与官网一致；尚未做自动价格同步，调价后需更新 `lib/pricing.js` 或写 `config.json` 覆盖。
- **没有跨进程锁**：假设单个 DSH 宿主进程写入；多进程同时写同一账本未验证。
- **嵌套包装路由去重是尽力而为**：用 `AsyncLocalStorage` 标记嵌套 `llm/stream`；若未来出现一次 pull 扇出多条上游流的包装路由，可能漏记或重复，需要按实际路由验证。
- **宿主机契约**：按 DSH 0.3.0-rc.5 的 `llm/stream` 瀑布、`session/event`、`tools.register`、`webServer.register` 接口实现；仓库内测试用 mock ctx 覆盖了这四类交互，**尚未在真实 DSH 桌面进程里加载回归**——首次安装后请用一条真实对话核对账本数字是否出现。
- 标题生成、时间线报告等辅助请求如果宿主把它们计入 `llm/stream` 的 usage，同样会被记账；它们也会真实消耗 token。

## 开发与测试

```sh
node --test test/*.test.mjs
# 28 tests: 计价公式、峰谷/周末/节假日、历史档期、Pro、别名、未定价、
#           覆盖配置、第三方 providers 官方价兜底/价格与峰谷一致性警告、订阅 Plan 等值、
#           轮询参数归一化、账本聚合与 warnings 去重、峰谷信息、按轮过滤、格式化、
#           插件流钩子、HTTP 路由、兜底去重、client.js 警告弹窗/订阅/图表烟测
```

目录：

```
index.js              宿主插件入口（llm/stream 钩子、兜底、工具、路由）
client.js             浏览器半边：侧栏徽标、明细弹窗、每轮费用、本会话费用
icon.svg              插件图标（package.json 的 icon / exports['./icon']）
lib/pricing.js        内置价表与估算公式
lib/store.js          追加写账本与聚合
lib/format.js         文本报告（含当前峰谷状态）
lib/platform.js       platform.deepseek.com 官方用量接口读取与解析
bin/report.mjs        终端报表 CLI
test/cost-lite.test.mjs
```

## Roadmap

- [ ] 可选的官方页面价格同步（目前故意保持静态，避免解析失败悄悄改账）
- [ ] 更细的报表：按天/模型/会话导出 CSV
- [ ] 峰谷提醒（可选）
- [ ] 在真实 DSH Desktop 宿主上的加载回归测试

## License

MIT
