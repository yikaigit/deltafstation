# DeltaFStation 需求基线（结构化）

> 本文件是 v2.0 的**唯一可验收需求清单**，为后续自动化（需求 → 用例 → 执行 → 验收）做准备。
> `docs/system-spec.md` 保留为设计与实施历史，口径冲突时以本文件为准，并回头修 spec。
> 当前只做结构化梳理，未改动任何业务逻辑。

## 0. 使用约定

**编号规则**：`REQ-<模块>-<两位序号>`，编号一经分配不再复用；删除的需求标 `废弃` 并保留占位。

| 前缀 | 模块 | 条目数 |
|---|---|---|
| `REQ-DATA` | 数据采集、存储、校验 | 11 |
| `REQ-SCORE` | 打分引擎与快照 | 9 |
| `REQ-BT` | 回测引擎 | 10 |
| `REQ-JOB` | 任务与收盘后补齐 | 7 |
| `REQ-API` | REST 接口契约 | 7 |
| `REQ-UI` | 前端四页与交互 | 10 |
| `REQ-NFR` | 非功能约束 | 4 |
| `REQ-REG` | 回归基线（固定数值） | 2 |

**状态取值**：
- `已实现·待补用例`：代码已完成，但还没有能一一对应的自动化用例（当前大多数）。
- `已实现·已有用例`：已有对应用例（标在「关联」里）。
- `已知缺陷`：行为不符合预期，见文末「已知缺陷」。
- `设计稿`：规格里有、代码未落地，不计入当前基线（见「规格与实现差异」）。

**优先级**：`P0` 核心正确性（算错钱/算错分/数据坏）；`P1` 主流程可用；`P2` 体验与增强。

**验收标准写法**：每条需求至少 1 条 `GIVEN … WHEN … THEN …`，必须可观测、可判定（具体数值、具体字段、具体页面元素），避免「正常」「合理」这类词。后续每条验收标准对应至少一个用例。

**后续变更流程**：
1. 新需求 → 新增 `REQ-xxx` 条目（含验收标准）→ 再改代码。
2. 改口径 → 修改对应条目的「规则」与「验收标准」，旧版本快照/结果按 `REQ-SCORE-07` 处理。
3. 每条用例（pytest / E2E）标记对应 `REQ-xxx`，没有用例的条目在自动化门禁里应被标红。

---

## 1. 数据层（REQ-DATA）

### REQ-DATA-01 数据源分工与代码格式
- 优先级：P0 ｜ 状态：已实现·已有用例
- 规则：日线 OHLCV、复权因子、交易日历、HS300 成分、标的元信息来自 baostock；估值（日频横截面）与财务（含公告日）来自东方财富。内部代码统一 `sh.600000` / `sz.000001`，东财 `600000` 通过 `to_em_code()/to_bs_code()` 互转。
- 验收标准：
  1. GIVEN 任一标的 `sh.600000`，WHEN 转东财代码再转回，THEN 得到原值。
  2. GIVEN 回填流程，WHEN 拉取日线/估值/财务，THEN 分别命中 baostock / 东财接口，且落盘代码列全为 `sh.`/`sz.` 前缀。
- 关联：`backend/core/providers/`、`backend/core/codes.py`、`tests/unit/test_codes.py`、`tests/unit/test_providers.py`

### REQ-DATA-02 日线落盘口径
- 优先级：P0 ｜ 状态：已实现·已有用例
- 规则：`bars` 按年分区，主键 `(date, code)`；全部**不复权**；字段含 `open/high/low/close/preclose/volume/amount/turn/tradestatus/is_st`；`volume` 单位为股、`amount` 为元；停牌行 `tradestatus=0`，`volume/amount/turn` 落盘为 0（源接口给空串），OHLC 保留停牌前收盘价。
- 验收标准：
  1. GIVEN 任一已回填交易日，WHEN 读 `bars`，THEN 同一 `(date, code)` 只有一行且 `close` 等于源不复权收盘价。
  2. GIVEN 停牌标的当日，WHEN 读 `bars`，THEN `tradestatus=0` 且 `volume=0`、`amount=0`，不存在空串或 NaN。
- 关联：`backend/core/ingest.py`、`tests/unit/test_ingest.py`、`tests/unit/test_lake.py`

### REQ-DATA-03 复权事件表与后复权展开
- 优先级：P0 ｜ 状态：已实现·已有用例
- 规则：`adj_factor` 存 `code/ex_date/fore_factor/back_factor`。某日后复权因子 `f(d) = 最近一条 ex_date ≤ d 的 back_factor`，无事件为 1.0；后复权价 = 不复权价 × f(d)；前复权价 = 后复权价 / 最新 back_factor，**仅用于展示**。涨跌停/停牌判定必须用不复权价 + `preclose`；因子与回测用后复权。复权因子非单调（源数据重算）时原样保留，不本地修正，校验器 WARN 并在报告披露。
- 验收标准：
  1. GIVEN 一只发生过除权的股票，WHEN 计算除权日前一天与当天的后复权价，THEN 价格不出现假跳空（与官方后复权价逐位一致）。
  2. GIVEN 无任何复权事件的股票，WHEN 计算任意日 `f(d)`，THEN 等于 1.0。
  3. GIVEN 某股票 `back_factor` 非单调，WHEN 运行数据校验，THEN 产出 WARN 且不修改原始因子值。
- 关联：`backend/core/adjustment.py`、`tests/unit/test_adjustment.py`、`tests/unit/test_backtest_engine.py::TestBackFactorAccounting`

### REQ-DATA-04 交易日历
- 优先级：P0 ｜ 状态：已实现·已有用例
- 规则：日历来自 baostock `query_trade_dates`，落 `lake/calendar`（`date/is_trading_day`）；提供 `is_trading_day / trading_days / latest_trading_day / next_trading_day / prev_trading_day / shift / count_between`。本地无日历时退化为周一至周五并打日志告警。**日历必须覆盖到「今天之后至少 30 天」**：`update_daily`、`backfill_all`、`catch_up` 在推算目标日前都会调用 `Calendar.ensure()`（只在落后时联网，平时是本地读）；体检 `gap_report` 只读地给出 `calendar_last` 与 `calendar_stale`，过期时 `note` 明确提示，不再把旧日历当成「数据已齐」。
- 验收标准：
  1. GIVEN 本地日历最后一天为 2026-11-17、as_of 为 2026-12-29，WHEN 运行 `gap_report`，THEN `calendar_stale=true`、`calendar_last="2026-11-17"`、`note` 含「交易日历止于」。
  2. GIVEN 日历过期，WHEN 执行 `catch_up` 或 `update_daily`，THEN 先刷新日历（最后一天 ≥ 今天之后 30 天）再算目标日，`catch_up` 结果含 `calendar_refreshed=true`。
  3. GIVEN 已知 2026-10-01 为国庆休市日，WHEN 查 `is_trading_day("2026-10-01")`，THEN 返回 False。
  4. GIVEN 日历已覆盖，WHEN 求 2026-12-28 的下一交易日，THEN 返回 2026-12-29。
- 关联：`backend/core/calendar.py`、`backend/core/catchup.py`、`backend/core/ingest.py`、`tests/unit/test_calendar.py`、`tests/unit/test_p6.py`

### REQ-DATA-05 标的池与 HS300 成分
- 优先级：P0 ｜ 状态：已实现·已有用例
- 规则：`universe` 每标的一行，字段含 `code/name/board/industry_l1/list_date/delist_date/is_st/in_hs300/updated_at`；默认池为当前 HS300 成分（含创业板/科创板）。baostock 只提供当前成分，回测报告必须披露 `survivorship_bias=true`；成分按快照日落盘。
- 验收标准：
  1. GIVEN 已回填 universe，WHEN 取默认池，THEN 约 300 只、全部 `in_hs300=true`，`board` 覆盖 main/gem/star。
  2. GIVEN 任一回测结果，WHEN 查看 `warnings`，THEN 含 `survivorship_bias=true`。
- 关联：`backend/core/universe.py`、`tests/unit/test_universe.py`、`backend/core/backtest/runner.py`

### REQ-DATA-06 估值表
- 优先级：P1 ｜ 状态：已实现·已有用例
- 规则：`valuation` 按年分区，主键 `(date, code)`，字段含 `close/pe_ttm/pb_mrq/ps_ttm/peg/total_mv/float_mv/industry`；按日拉全市场横截面后筛出标的池；缺失允许（打分按 `REQ-SCORE-03` 处理）。
- 验收标准：
  1. GIVEN 任一已回填交易日，WHEN 读 `valuation`，THEN 该日行数 ≥ 标的池的 50%。
  2. GIVEN 某股票当日无估值，WHEN 读该行，THEN 对应字段为 NaN 而非 0。
- 关联：`backend/core/ingest.py`、`tests/unit/test_ingest.py`、`tests/unit/test_panels.py`

### REQ-DATA-07 财务表与公告日时点
- 优先级：P0 ｜ 状态：已实现·已有用例
- 规则：`fundamental` 主键 `(code, report_date)`，含 `notice_date` 及 `roe_wa/eps/bps/rev/rev_yoy/net_profit/profit_yoy/gross_margin/ocf_ps/div_yield`；`notice_date` 缺失时回退「报告期 + 法定披露截止日」（Q1/Q3 +30 天、H1 +60 天、年报 +90 天）并置 `notice_estimated=true`。**打分面板只能按 `notice_date` 展开，绝不能按 `report_date`**。
- 验收标准：
  1. GIVEN 某报告 `report_date=2026-06-30`、`notice_date=2026-08-15`，WHEN 取 2026-08-14 的财务面板，THEN 看不到该期数据；取 2026-08-15 及以后，THEN 可以看到。
  2. GIVEN 某记录缺 `notice_date`，WHEN 回填落盘，THEN `notice_estimated=true` 且日期按上述偏移推算。
- 关联：`backend/core/fundamental.py`、`backend/core/providers/eastmoney_provider.py`、`tests/unit/test_p5.py`

### REQ-DATA-08 落盘布局与幂等 upsert
- 优先级：P0 ｜ 状态：已实现·已有用例
- 规则：数据湖在 `data/lake/`（`bars`/`valuation` 按年分区，其余单表），快照在 `data/snapshots/`，回测在 `data/results/backtests/`，元数据在 `data/meta.db`。所有写入按主键 upsert：先读分区 → 合并去重 → 原子替换文件。
- 验收标准：
  1. GIVEN 已写入 2026-12-28 的日线，WHEN 同一天重复回填一次，THEN 总行数与重复前一致，不产生重复 `(date, code)`。
  2. GIVEN 写入过程中断，WHEN 重新执行，THEN 不产生半截文件或损坏分区（旧文件仍可读）。
- 关联：`backend/core/lake.py`、`tests/unit/test_lake.py`

### REQ-DATA-09 全量回填与每日增量
- 优先级：P1 ｜ 状态：已实现·已有用例
- 规则：`backfill_all` 顺序：日历 → 标的池 → 日线 → 指数 → 复权因子 → 估值 → 财务 → 校验。`update_daily` 语义为「只拉目标日当天」：非交易日直接跳过并返回 `skipped=true`；单只失败不中断整批，记录失败列表；写完后做当日校验与到位判定。历史缺口不由 `update_daily` 负责（由 `REQ-JOB-03` 负责）。
- 验收标准：
  1. GIVEN 2026-12-26（周六），WHEN 调用 `update_daily`，THEN 返回 `skipped=true`、`reason=非交易日` 且不写任何数据。
  2. GIVEN 标的池中 1 只拉取失败，WHEN 执行 `update_daily`，THEN 其余标的数据正常落盘，失败标的出现在结果里且任务不整体失败。
  3. GIVEN 昨日数据缺失，WHEN 只跑 `update_daily(今天)`，THEN 只写今天、不补昨天（验证职责边界）。
- 关联：`backend/core/ingest.py`、`scripts/update_daily.py`、`tests/unit/test_ingest.py`

### REQ-DATA-10 单只标的补拉
- 优先级：P2 ｜ 状态：已实现·待补用例
- 规则：`POST /api/data/fill` 接收代码，校验代码存在于 universe → 提交 `update` 任务并带 `params.code`，只补该标的的日线 + 复权因子 + 当日估值；代码不存在返回 400。
- 验收标准：
  1. GIVEN 合法代码 `sh.600000`，WHEN 调用 `/api/data/fill`，THEN 返回任务 ID，任务完成后该标的当日数据存在。
  2. GIVEN 不存在的代码 `sh.999999`，WHEN 调用，THEN 返回 4xx 与 `ok:false` 错误体。
- 关联：`backend/api/data_api.py`、`tests/unit/test_api_p4.py`

### REQ-DATA-11 数据校验与质量门禁
- 优先级：P0 ｜ 状态：已实现·已有用例
- 规则：L1 结构（列名、日期可解析、主键无重复、严格递增、关键列无 NaN）；L2 自洽（`High ≥ max(O,C)`、`Low ≤ min(O,C)`、价格为正、成交量非负、停牌填充行识别、涨跌幅硬阈值 35%、板块阈值 WARN、日期间隔 > 5 天告警、因子单调性 WARN）。输出 `data/quality/report_YYYYMMDD.json`，含每只标的 `ok/error_count/warn_count`；ERROR 标的占比 > 2% 时标记 `degraded=true`，打分任务摘要带降级提示，前端展示。支持 `GET /api/data/quality/export` 下载最近一次报告原文。
- 验收标准：
  1. GIVEN 人为构造 `high < close` 的日线，WHEN 跑校验，THEN 产生 ERROR 且该标的 `ok=false`。
  2. GIVEN 校验 ERROR 占比 3%，WHEN 任务汇总，THEN `degraded=true`。
  3. GIVEN 已有校验报告，WHEN 请求 `/api/data/quality/export`，THEN 返回 `Content-Disposition: attachment` 且内容与报告文件一致。
- 关联：`backend/core/validator.py`、`backend/core/ingest.py`、`backend/api/data_api.py`、`tests/unit/test_validator.py`、`tests/unit/test_api_p4.py`

---

## 2. 打分引擎（REQ-SCORE）

### REQ-SCORE-01 因子规范与注册
- 优先级：P1 ｜ 状态：已实现·已有用例
- 规则：因子是纯函数 `(Panels) -> DataFrame`，只读面板、不做 IO，输出 float32 面板（index=date, columns=code，缺失为 NaN）；元数据含 `name/category/direction/lookback/needs/neutralize/description/version`，统一在 registry 注册；`direction=1` 越大越好，`-1` 越小越好。
- 验收标准：
  1. GIVEN 任一已注册因子，WHEN 用合成面板计算，THEN 输出形状与面板一致、dtype 为 float32、缺失位置为 NaN。
  2. GIVEN 因子 `direction=-1`，WHEN 标准化，THEN 得分方向取反（值越小得分越高）。
- 关联：`backend/core/factors.py`、`tests/unit/test_factors.py`

### REQ-SCORE-02 默认版本 v2.0.0：六维权重与因子清单
- 优先级：P0 ｜ 状态：已实现·已有用例
- 规则：默认版本 `v2.0.0`，六维权重：趋势 0.24 / 动量 0.18 / 量能 0.14 / 风险 0.10 / 估值 0.18 / 质量 0.16，共 30 个因子。技术四维 19 个：`ma_bias_20/60/120`、`macd_hist_norm`、`adx_dir`、`slope_60`、`roc_20/60/120`、`rs_60`、`rsi_health`、`vol_ratio`、`obv_z`、`mfi_14`、`turn_rank`、`atr_pct_rank`、`hv_60`、`downside_vol`、`dd_1y`；估值 5 个：`ep`、`bp`、`sp`、`div_yield`、`peg`；质量 6 个：`roe_ttm`、`roe_slope`、`rev_yoy`、`profit_yoy`、`gross_margin`、`ocf_to_profit`。配置见 `config/scoring/v2.0.0.yaml`。
- 验收标准：
  1. GIVEN 默认配置，WHEN 读取打分版本，THEN 为 `v2.0.0` 且六维权重之和为 1.0。
  2. GIVEN `v2.0.0.yaml`，WHEN 统计因子，THEN 共 30 个且每个维度因子数与上表一致。
- 关联：`config/scoring/v2.0.0.yaml`、`backend/core/scoring.py`、`tests/unit/test_scoring.py`

### REQ-SCORE-03 缺失值口径（含 downside_vol 特例）
- 优先级：P0 ｜ 状态：已实现·已有用例
- 规则：缺失因子保持 NaN，不参与排名，最终按可用维度权重再归一；`downside_vol` 必须用 `ret.clip(upper=0.0)` 计算，**不得用 `where(ret<0, 0.0)` 把 NaN 变成 0**（该因子 `direction=-1`，零风险会变成最高分）。所有维度都缺失的标的不进入快照。
- 验收标准：
  1. GIVEN 一只尚未上市/无行情的股票，WHEN 计算 `downside_vol`，THEN 为 NaN 而非 0，且该股票不会因风险维拿满分进入 Top-N。
  2. GIVEN 某股票仅技术四维有值、估值/质量全缺失，WHEN 合成综合分，THEN 用其余维度权重再归一，不把缺失当 0 分。
- 关联：`backend/core/factors.py`、`config/scoring/v1.1.0.yaml`、`tests/unit/test_factors.py`

### REQ-SCORE-04 财务时点与 TTM
- 优先级：P0 ｜ 状态：已实现·已有用例
- 规则：财务因子按 `notice_date` 以 as-of 方式展开为日频，T 日只能看到 T 日已公告的最新一期；累计口径的 TTM 必须先差分还原单季、再滚 4 季，不能直接把累计值相加。
- 验收标准：
  1. GIVEN 某报告公告日为 T，WHEN 取 T-1 日的 `roe_ttm`，THEN 使用的是上一期已公告财报而非本期。
  2. GIVEN 四个季度累计值，WHEN 计算 TTM，THEN 等于最近 4 个单季之和（与手工按单季求和一致）。
- 关联：`backend/core/fundamental.py`、`tests/unit/test_p5.py`

### REQ-SCORE-05 标准化与综合分
- 优先级：P0 ｜ 状态：已实现·已有用例
- 规则：每个因子每个交易日做横截面处理：① median ± 5×MAD 去极值；② 行业内 rank → pct，行业内样本 < 5 时退回全市场分位；③ `direction=-1` 取 `1-pct`；④ 维度分 = 维度内因子 pct 等权平均 × 100；⑤ 综合分 = 维度分加权求和后再横截面 rank → `score_pct`（0~100）；`score_abs` = 维度分加权和（仅展示）。
- 验收标准：
  1. GIVEN 合成面板，WHEN 跑打分，THEN 每个维度分落在 0~100，`score_pct` 落在 0~100。
  2. GIVEN 某行业当日只有 3 只股票，WHEN 做行业中性，THEN 退回全市场分位而非行业内分位。
  3. GIVEN 两只股票各维度分相同，WHEN 合成，THEN `score_pct` 与 `score_abs` 排序一致（允许并列）。
- 关联：`backend/core/scoring.py`、`tests/unit/test_scoring.py`、`tests/unit/test_panels.py`

### REQ-SCORE-06 评级分档
- 优先级：P0 ｜ 状态：已实现·已有用例
- 规则：按 `score_pct` 固定分档：≥90 强烈看多；70~90 看多；30~70 中性；10~30 看空；<10 强烈看空。
- 验收标准：
  1. GIVEN `score_pct=95`，WHEN 分档，THEN `grade=强烈看多`；`score_pct=29` → 看空；`score_pct=10` → 看空；`score_pct=9.9` → 强烈看空。
  2. GIVEN 任一完整交易日快照，WHEN 按评级分组统计，THEN 五档均有数据且与分位阈值一致。
- 关联：`backend/core/scoring.py`、`tests/unit/test_scoring.py`

### REQ-SCORE-07 版本管理与快照隔离
- 优先级：P0 ｜ 状态：已实现·已有用例
- 规则：版本号 `v{major}.{minor}.{patch}`，配置存 `config/scoring/<version>.yaml`；`score_versions` 记录 `config_yaml/factor_set/data_snapshot/created_at/note`；因子口径或权重变更必须升版本，不同版本快照**不可混用/不可比**；旧版本快照原样保留；默认版本由 `scoring.default_version` 指定。
- 验收标准：
  1. GIVEN 已存在 v1.0.0 / v1.1.0 / v2.0.0，WHEN 请求 `/api/score-versions`，THEN 返回三个版本及元数据。
  2. GIVEN 请求打分时指定 `version=v1.1.0`，WHEN 返回结果，THEN 所有行 `version=v1.1.0`，不会混入 v2.0.0 的行。
  3. GIVEN 新版本首次打分，WHEN 写入，THEN 快照路径按 `version=<ver>/trade_date=<date>` 隔离。
- 关联：`backend/core/snapshots.py`、`backend/api/score_api.py`、`tests/unit/test_snapshots.py`

### REQ-SCORE-08 快照存储
- 优先级：P0 ｜ 状态：已实现·已有用例
- 规则：快照落 `data/snapshots/score/version=<v>/trade_date=<d>/part.parquet`，字段 `trade_date/code/version/score_pct/score_abs/grade/dim_trend/dim_momentum/dim_volume/dim_risk/dim_valuation/dim_quality/data_quality`；同一天重算覆盖当天分区、不影响其他日期；全量重算只写最近 `scoring.snapshot_days`（1250）个交易日。
- 验收标准：
  1. GIVEN 重跑同一交易日的打分，WHEN 读取快照，THEN 该日行数不变、无重复 `code`、其他日期文件未改动。
  2. GIVEN 完整交易日，WHEN 读 v2.0.0 快照，THEN 约 300 行且包含全部 12 个字段。
- 关联：`backend/core/snapshots.py`、`backend/core/scorer.py`、`tests/unit/test_snapshots.py`、`tests/unit/test_scorer.py`

### REQ-SCORE-09 因子评价报告
- 优先级：P1 ｜ 状态：已实现·待补用例
- 规则：`scripts/evaluate.py` 对指定版本输出 `data/reports/factor_eval_<version>.csv`（每因子一行：RankIC / ICIR / IC 胜率 / 分层单调性 / 多空收益 / 换手 / 相关性等）与 `factor_corr_<version>.csv`；评价结果只做报告与接口展示，当前**不自动阻断**因子进入合成（见「规格与实现差异」）。接口：`GET /api/factors?version=`、`GET /api/factors/eval?version=`。
- 验收标准：
  1. GIVEN 指定版本 v2.0.0，WHEN 运行评价脚本，THEN 两个 CSV 均生成且每因子一行、无缺失列。
  2. GIVEN 已有评价文件，WHEN 请求 `/api/factors/eval?version=v2.0.0`，THEN 返回该版本评价结果。
- 关联：`backend/core/evaluation.py`、`scripts/evaluate.py`、`backend/api/score_api.py`、`data/reports/`

---

## 3. 回测引擎（REQ-BT）

### REQ-BT-01 策略参数
- 优先级：P0 ｜ 状态：已实现·已有用例
- 规则：内置策略 `score_portfolio`，参数：`score_version`（默认配置版本）、`top_n=20`、`rebal_days=20`、`weight_method`（`equal` / `score`）、`regime`（大盘择时，默认 true）、`min_score_pct=0`、`max_weight=0.10`、`exclude_st=true`、`initial_cash=1_000_000`、`is_ratio=0.7`、`grid`（默认 true）。非法 `weight_method` 直接报错。
- 验收标准：
  1. GIVEN 不传参数，WHEN 发起回测，THEN 使用上述默认值且结果 `params` 字段与之一致。
  2. GIVEN `weight_method="hrp"`，WHEN 发起回测，THEN 返回参数错误（不支持），不产生回测记录。
- 关联：`backend/core/backtest/strategies.py`、`tests/unit/test_backtest_runner.py`、`tests/unit/test_api.py`

### REQ-BT-02 信号与成交时点
- 优先级：P0 ｜ 状态：已实现·已有用例
- 规则：T 日收盘后计算目标权重，T+1 日**开盘价**成交；不使用 T 日收盘价成交，不使用未来数据。
- 验收标准：
  1. GIVEN 某调仓信号日为 T，WHEN 查交易明细，THEN 成交日期为 T 的下一交易日且成交价等于该日不复权开盘价。
  2. GIVEN 任意回测，WHEN 检查所有成交，THEN 不存在成交日期早于信号日的记录。
- 关联：`backend/core/backtest/engine.py`、`tests/unit/test_backtest_engine.py`

### REQ-BT-03 可交易性：停牌与涨跌停
- 优先级：P0 ｜ 状态：已实现·已有用例
- 规则：停牌（`tradestatus=0` 或 `volume=0`）不可买不可卖；T+1 开盘价 ≥ `preclose×(1+limit)-0.002` 视为涨停 → 放弃买入、资金留存；开盘价 ≤ `preclose×(1-limit)+0.002` 视为跌停 → 卖不出、持仓顺延。涨跌停幅度：主板 10%；创业板 2020-08-24 前 10%、之后 20%；科创板 20%。判定必须用不复权价 + `preclose`。
- 验收标准：
  1. GIVEN 目标股 T+1 开盘一字涨停，WHEN 执行买入，THEN 不成交、现金不变、`blocked` 对应计数 +1。
  2. GIVEN 持仓股 T+1 开盘跌停，WHEN 执行卖出，THEN 不成交、持仓保留到下一交易日再尝试。
  3. GIVEN 创业板股票在 2020-08-24 之后涨幅 15%，WHEN 判定涨跌停，THEN 不视为涨停（20% 口径）。
- 关联：`backend/core/backtest/engine.py`、`tests/unit/test_backtest_engine.py`

### REQ-BT-04 整手、资金与权重约束
- 优先级：P0 ｜ 状态：已实现·已有用例
- 规则：按 T+1 不复权开盘价折算股数并向下取整到 100 股；不足一手的残值留在账上计净值但不参与交易；资金不足按权重比例等比缩减；单票超 `max_weight` 的部分按比例分给其余标的；被涨跌停/停牌/整手/资金挡下的权重**留在现金里，绝不临时补给其他股票**；卖出先于买入结算。
- 验收标准：
  1. GIVEN 目标买入金额折算 350 股，WHEN 成交，THEN 实际买入 300 股，差额留在现金。
  2. GIVEN 某标的被涨停挡下，WHEN 本轮调仓完成，THEN 该份资金留在现金，未分配给其他标的。
  3. GIVEN 任意交易日，WHEN 查成交明细，THEN 所有 `shares` 为 100 的整数倍。
- 关联：`backend/core/backtest/engine.py`、`tests/unit/test_backtest_engine.py`

### REQ-BT-05 交易费用
- 优先级：P0 ｜ 状态：已实现·已有用例
- 规则：费用按**名义金额**计算、以真实元计：佣金双边 `max(名义×0.025%, 5 元)`；印花税仅卖出 `名义×0.05%`；滑点双边 `名义×0.05%`。买入不扣印花税。
- 验收标准：
  1. GIVEN 单笔买入名义 1000 元，WHEN 计费，THEN 佣金为 5 元（最低佣金生效），无印花税。
  2. GIVEN 单笔卖出名义 100,000 元，WHEN 计费，THEN 佣金 25 元、印花税 50 元、滑点 50 元。
- 关联：`backend/core/backtest/costs.py`、`tests/unit/test_backtest_engine.py`

### REQ-BT-06 两层记账（核心口径）
- 优先级：P0 ｜ 状态：已实现·已有用例
- 规则：现金层 = 真实元；持仓层 = time-0 股数 `eff`：买入 `eff += 股数/back_factor(当日)`，卖出 `eff -= 股数/back_factor(当日)`；持仓市值 = `eff × 后复权价(t)`；对外股数 = `eff × 当日 back_factor` 再向下取整到一手。**禁止**用「后复权净值/后复权价」算股数；**禁止**把买入时原始股数当当前持股（除息后等效股数变化会导致幽灵持仓）。账本守恒：成交按「现金 ± 股数×不复权价 ± 费用」逐日回放应与引擎净值一致。
- 验收标准：
  1. GIVEN 非单位复权因子（`back_factor` 随时间变化）的合成面板，WHEN 回测，THEN 持仓市值 + 现金与独立账本回放逐日一致（HS300 5 年基线最大绝对偏差 ≤ 0.10 元）。
  2. GIVEN 某持仓除息后 `back_factor` 变化，WHEN 清仓，THEN `eff` 归零、不残留幽灵持仓。
  3. GIVEN 任意调仓日，WHEN 核对单笔成交，THEN 金额 = 股数 × 不复权开盘价，且费用符合 `REQ-BT-05`。
- 关联：`backend/core/backtest/engine.py`、`tests/unit/test_backtest_engine.py::TestBackFactorAccounting`

### REQ-BT-07 绩效指标
- 优先级：P0 ｜ 状态：已实现·已有用例
- 规则：输出总收益、年化收益、年化波动、Sharpe、Sortino、最大回撤、Calmar、月度胜率、超额收益、信息比率、换手率、交易笔数、被阻挡笔数（涨停/跌停/停牌）、平均持仓数；`metrics` 分 `is` / `oos` / `full` 三块。
- 验收标准：
  1. GIVEN 已知净值序列，WHEN 计算指标，THEN 总收益 = 末值/初值 - 1，最大回撤与手工计算一致（误差 < 1e-6）。
  2. GIVEN 任一回测结果，WHEN 读取 `metrics`，THEN 同时含 `is`、`oos`、`full` 三块且字段齐全。
- 关联：`backend/core/backtest/metrics.py`、`tests/unit/test_backtest_metrics.py`

### REQ-BT-08 IS / OOS 切分与自洽校验
- 优先级：P1 ｜ 状态：已实现·已有用例
- 规则：按交易日索引滚动切分 70/30（`is_ratio=0.7`）；参数网格在 IS 上按 Sharpe 寻优、汇报 OOS；自洽校验 `(1+IS累计)×(1+OOS累计)-1 == 全区间累计`，偏差 > 0.01pp 报错。
- 验收标准：
  1. GIVEN 一段净值，WHEN 切分 IS/OOS，THEN `is_end` 的下一交易日为 `oos_start`，且两段拼接等于全区间。
  2. GIVEN 构造不满足乘法自洽的指标，WHEN 校验，THEN 抛出/记录错误。
- 关联：`backend/core/backtest/metrics.py`、`backend/core/backtest/runner.py`、`tests/unit/test_backtest_metrics.py`

### REQ-BT-09 参数网格
- 优先级：P2 ｜ 状态：已实现·待补用例
- 规则：`top_n ∈ {5,10,20,30}` × `rebal_days ∈ {5,10,20,60}` × `regime ∈ {false,true}` 共 32 组；结果写入 `grid` 数组，含 `is_sharpe/oos_sharpe/is_total_return/oos_total_return`；`grid=false` 时跳过网格。
- 验收标准：
  1. GIVEN `grid=true` 且参数合法，WHEN 跑回测，THEN 返回 32 条 grid 记录。
  2. GIVEN `grid=false`，WHEN 跑回测，THEN `grid` 为空且只返回主回测结果。
- 关联：`backend/core/backtest/runner.py`、`backend/api/backtest_api.py`

### REQ-BT-10 结果输出、持久化与对比
- 优先级：P1 ｜ 状态：已实现·已有用例
- 规则：回测结果 JSON 落 `data/results/backtests/bt_<时间>_<随机>.json`，含 `id/created_at/params/period/equity/metrics/trades/holdings/blocked/rebalance_count/turnover/avg_positions/grid/warnings`；`equity` 默认按周降采样（上限约 1000 点），`trades` 全量；支持列表、详情、删除与两条净值曲线对比。
- 验收标准：
  1. GIVEN 一次回测完成，WHEN 请求 `/api/backtests`，THEN 列表包含新记录且按时间倒序。
  2. GIVEN 两个回测 ID，WHEN 在前端选择对比，THEN 同图显示两条归一化净值曲线。
  3. GIVEN 删除某回测，WHEN 再请求其详情，THEN 返回 404。
- 关联：`backend/core/backtest/runner.py`、`backend/api/backtest_api.py`、`frontend/src/pages/BacktestPage.tsx`、`tests/unit/test_api.py`

---

## 4. 任务与收盘后补齐（REQ-JOB）

### REQ-JOB-01 任务模型与异步执行
- 优先级：P1 ｜ 状态：已实现·已有用例
- 规则：任务类型 `update` / `backfill` / `score` / `evaluate` / `catchup`；提交后在线程池异步执行；`job_runs` 记录状态 `pending/running/success/failed/cancelled`、`progress`、`message`、`created_at/finished_at`；支持取消（`cancelling` → `cancelled`）。同一时刻已有 catchup 在跑时，再次提交返回 `already_running=true` 不重复排队。
- 验收标准：
  1. GIVEN 提交任一任务，WHEN 轮询 `/api/jobs/<id>`，THEN 状态从 pending/running 走到终态，`progress` 单调不减且 ≤ 1。
  2. GIVEN 运行中的任务，WHEN 调用取消，THEN 最终状态为 `cancelled`，且不会写半成品数据。
  3. GIVEN 已有 catchup 在运行，WHEN 再次 POST `/api/catchup/run`，THEN 返回 `already_running=true` 且不新增任务。
- 关联：`backend/core/jobs.py`、`backend/api/job_api.py`、`backend/api/catchup_api.py`、`tests/unit/test_p6.py`

### REQ-JOB-02 缺口体检
- 优先级：P0 ｜ 状态：已实现·已有用例
- 规则：`gap_report` 以「不晚于 as_of 的最近交易日」为 `target`，回看 `lookback_days=60` 个交易日，窗口内期望交易日（来自交易日历）分别减 `bars`/`index_bars`/`valuation` 已存在日期，并集为 `days_to_fill`；窗口外的缺口列 `stale_days` 只报告不自动补；该接口**只读、不发网络请求**。
- 验收标准：
  1. GIVEN 窗口内缺 2 个交易日，WHEN 调用 `/api/catchup/status`，THEN `gap.days_to_fill` 恰为这两天（升序），`complete=false`。
  2. GIVEN 三个数据集都齐全，WHEN 体检，THEN `complete=true`、`note` 含「共 N 个交易日，数据已齐」。
  3. GIVEN 某缺口早于回看窗口，WHEN 体检，THEN 出现在 `stale_days` 且不在 `days_to_fill`。
- 关联：`backend/core/catchup.py`、`backend/api/catchup_api.py`、`tests/unit/test_p6.py`

### REQ-JOB-03 补齐流水线
- 优先级：P0 ｜ 状态：已实现·已有用例
- 规则：`catch_up` 顺序：刷新交易日历 → 体检 → 逐日补 `bars`/`index_bars`/`valuation` → 有补拉时刷新复权因子（无新增则跳过）→ 对 `target` 做到位判定 → 若到位则对缺口区间每一天打分并写快照 → 自检。`status` 四态：`complete`（本来就齐）/ `updated`（补了 N 天并成功）/ `pending`（数据源尚未出当日数据，明确提示稍后重试）/ `partial`（补了部分但最新一天未到位）。到位判定不通过时**目标日本身不得打分、不得报成功**；但若缺口区间里还有早于 `target` 的完整交易日，仍需先给这些天打分（`pending/partial` 时也如此），并在 `message` 里说明「已先补齐并打分 N 天（至某日）」。
- 验收标准：
  1. GIVEN 缺 3 天且数据源已有数据，WHEN 跑补齐，THEN `filled_days` 为这 3 天、`status=updated`、三天都有快照。
  2. GIVEN 数据源尚未提供当日行情，WHEN 跑补齐，THEN `status=pending`（或 `partial`）、`message` 含「尚未提供」「请稍后重试」，且不为当日写快照。
  3. GIVEN 目标日未到位但更早缺口已补齐（如上午 10 点补到 12-28、12-29 未出），WHEN 跑补齐且 `score=true`，THEN 更早的交易日全部打分、`status=partial`、`message` 含「已先补齐并打分」。
  4. GIVEN 数据本来就齐，WHEN 跑补齐，THEN `status=complete`、不发起补拉，仅刷新当日打分。
- 关联：`backend/core/catchup.py`、`backend/core/jobs.py`、`tests/unit/test_p6.py`

### REQ-JOB-04 到位判定
- 优先级：P0 ｜ 状态：已实现·已有用例
- 规则：`landed_report` 对 `target` 判定：`bars` 当日有行情标的数 ≥ 标的池 80%（`bars_ok`）；`index_bars` 当日含基准 `sh.000300`（`index_ok`）；`valuation` 当日 ≥ 标的池 50%（`valuation_ok`，仅作 warning，不参与硬判定）；`ok = bars_ok and index_ok`。
- 验收标准：
  1. GIVEN 标的池 300 只、当日只有 239 只行情（79.7%），WHEN 判到位，THEN `bars_ok=false`、`ok=false`。
  2. GIVEN bars 与 index 到位但估值只有 10%，WHEN 判到位，THEN `ok=true` 且 `warning` 提示估值不足。
- 关联：`backend/core/catchup.py`、`tests/unit/test_p6.py`

### REQ-JOB-05 打分自检
- 优先级：P1 ｜ 状态：已实现·已有用例
- 规则：`self_check` 检查 `target` 快照：快照存在、`score_pct` 覆盖数、各 `dim_*` 非空率、`data_quality` 中位数；任一维度覆盖率 < 70% 记为 `weak_dimensions` 且 `ok=false`。
- 验收标准：
  1. GIVEN 当日估值整片缺失，WHEN 自检，THEN `weak_dimensions` 含 `valuation`、`ok=false`、`note` 指出覆盖不足。
  2. GIVEN 当日快照不存在，WHEN 自检，THEN `ok=false` 且 `note` 含「没有打分快照」。
- 关联：`backend/core/catchup.py`、`tests/unit/test_p6.py`

### REQ-JOB-06 收盘后补齐端到端（首页按钮）
- 优先级：P0 ｜ 状态：已实现·已有用例
- 规则：首页卡片展示「目标交易日 / 交易日历 / 数据缺口 / 最新打分 / 上次运行」，点「补齐并打分」→ `POST /api/catchup/run`（默认 `score=true`）→ 轮询任务 → 完成后刷新卡片与榜单；`target` 由交易日历推算，日历过期时卡片显示「日历过期」徽标与日历末日提示，补齐任务会先自动刷新日历（见 `REQ-DATA-04`）。
- 验收标准：
  1. GIVEN 今天是交易日 2026-12-29、数据缺 2026-11-18~2026-12-28，WHEN 点击「补齐并打分」，THEN 目标交易日为 2026-12-29（日历自动刷新后），补齐后最新打分日推进到最近已到位交易日。
  2. GIVEN 日历止于 2026-11-17，WHEN 打开首页，THEN 卡片显示「日历过期」徽标与「交易日历 2026-11-17（已过期…）」提示，不显示「数据已齐」。
  3. GIVEN 数据源未出当日数据，WHEN 点击，THEN 卡片明确显示待到位状态与「稍后重试」提示，且更早的缺口已打分。
- 关联：`frontend/src/pages/HomePage.tsx`、`backend/api/catchup_api.py`、`backend/core/catchup.py`

### REQ-JOB-07 手动触发、无内置定时器
- 优先级：P1 ｜ 状态：已实现·已有用例
- 规则：应用内不内置定时调度器（`schedule.enabled=false`）；所有数据更新/打分由页面按钮或命令行脚本（`scripts/update_daily.py` 等）触发；启动时只做自检提示（缺少 N 个交易日），不自动联网补数据。
- 验收标准：
  1. GIVEN 启动服务且数据缺失，WHEN 启动完成，THEN 仅打印缺少交易日提示，不自动发起任何网络请求或任务。
  2. GIVEN 配置 `schedule.enabled=false`，WHEN 应用运行超过一个调度周期，THEN 不产生自动任务记录。
- 关联：`run.py`、`config/app.yaml`、`scripts/update_daily.py`

---

## 5. 接口契约（REQ-API）

### REQ-API-01 统一响应与错误体
- 优先级：P0 ｜ 状态：已实现·已有用例
- 规则：成功 `{"ok": true, "data": ...}`；失败 `{"ok": false, "error": {"code": "...", "message": "..."}}` 并带合适 HTTP 状态码（参数/业务不合法 400，不存在 404，未预期 500）。前端请求层据此抛 `ApiError` 并全局提示。
- 验收标准：
  1. GIVEN 任一合法 GET 接口，WHEN 请求成功，THEN HTTP 200 且响应体含 `ok:true` 与 `data`。
  2. GIVEN 请求不存在的回测 ID，WHEN GET `/api/backtests/<id>`，THEN HTTP 404 且 `ok:false`、`error.code=not_found`。
- 关联：`backend/api/__init__.py`、`frontend/src/api.ts`、`tests/unit/test_api.py`

### REQ-API-02 健康检查与数据状态
- 优先级：P1 ｜ 状态：已实现·已有用例
- 规则：`GET /api/health` 返回版本与数据最新日期；`GET /api/data/status` 返回每个标的的区间、行数、缺失与校验状态、以及汇总（标的数、最新交易日、质量统计、日历覆盖、数据集信息）。
- 验收标准：
  1. GIVEN 服务启动，WHEN 请求 `/api/health`，THEN 返回 `version` 与 `latest` 日期字段。
  2. GIVEN 已回填，WHEN 请求 `/api/data/status`，THEN 返回的标的数与 universe 一致，且含 `quality`、`calendar`、`datasets` 汇总。
- 关联：`backend/api/data_api.py`、`tests/unit/test_api.py`

### REQ-API-03 标的、覆盖矩阵与质量导出
- 优先级：P1 ｜ 状态：已实现·已有用例
- 规则：`GET /api/universe` 标的列表；`GET /api/data/coverage` 年份 × 标的覆盖矩阵（格内为当年有行情的交易日数，附每年交易日容量 `year_days`）；`GET /api/data/quality` 最近一次校验摘要；`GET /api/data/quality/export` 下载报告原文。
- 验收标准：
  1. GIVEN 已有多年数据，WHEN 请求 `/api/data/coverage`，THEN 返回年份列表、标的列表与每格交易日数，且不超过该年 `year_days`。
  2. GIVEN 已有校验报告，WHEN 请求 `/api/data/quality/export`，THEN 响应头含 `attachment` 且可下载。
- 关联：`backend/api/data_api.py`、`tests/unit/test_api_p4.py`

### REQ-API-04 打分接口
- 优先级：P0 ｜ 状态：已实现·已有用例
- 规则：`GET /api/scores` 支持 `date/version/industry/grade/limit`，按 `score_pct` 降序；`GET /api/scores/industries?date=` 返回行业均分/中位数/家数/看多占比；`GET /api/scores/<code>?date=` 返回 `latest/meta/indicators/kline/history`；`GET /api/score-versions` 返回版本与元数据。
- 验收标准：
  1. GIVEN 存在 v2.0.0 快照，WHEN 请求 `/api/scores?version=v2.0.0&limit=10`，THEN 返回 ≤10 条且按 `score_pct` 降序。
  2. GIVEN 请求某只股票详情，WHEN 返回成功，THEN `latest` 含六维字段、`kline` 为前复权日线、`history` 为分数曲线，且日期基准为快照日。
  3. GIVEN 不存在的版本，WHEN 请求 `/api/scores?version=v9.9.9`，THEN 返回 4xx 或空列表并在错误体说明。
- 关联：`backend/api/score_api.py`、`tests/unit/test_api.py`、`tests/unit/test_api_p4.py`

### REQ-API-05 因子与评价接口
- 优先级：P2 ｜ 状态：已实现·待补用例
- 规则：`GET /api/factors?version=` 返回该版本因子清单（含维度、方向、说明）；`GET /api/factors/eval?version=` 返回评价报告内容（不存在时返回空或明确提示）。
- 验收标准：
  1. GIVEN 版本 v2.0.0，WHEN 请求 `/api/factors?version=v2.0.0`，THEN 返回 30 个因子及其维度与方向。
  2. GIVEN 尚未生成评价文件，WHEN 请求 `/api/factors/eval?version=v9.9.9`，THEN 不 500，返回空结果或明确错误。
- 关联：`backend/api/score_api.py`、`tests/unit/test_p5.py`

### REQ-API-06 任务与补齐接口
- 优先级：P1 ｜ 状态：已实现·已有用例
- 规则：`GET /api/jobs` 最近任务列表；`POST /api/jobs` 提交任务（`kind` + `params`）；`GET /api/jobs/<id>` 详情（状态/进度/消息）；`POST /api/jobs/<id>/cancel` 取消；`POST /api/data/fill` 单只补拉；`GET /api/catchup/status` 返回 `gap/score/last_run/default_version/lookback_days`；`POST /api/catchup/run` 提交补齐（防重复）。
- 验收标准：
  1. GIVEN 无任务，WHEN POST 一个非法 `kind`，THEN 返回 400 与明确错误码。
  2. GIVEN 提交 catchup，WHEN 请求 `/api/catchup/status`，THEN `last_run` 能反映该任务的状态与时间。
- 关联：`backend/api/job_api.py`、`backend/api/catchup_api.py`、`tests/unit/test_p6.py`

### REQ-API-07 回测接口
- 优先级：P1 ｜ 状态：已实现·已有用例
- 规则：`POST /api/backtests` 同步运行并返回 201 + 完整结果（`grid` 默认 true，可传 `grid:false`）；`GET /api/backtests` 列表；`GET /api/backtests/<id>` 详情；`DELETE /api/backtests/<id>` 删除。参数/数据问题返回 400 并带原因，未预期异常 500。
- 验收标准：
  1. GIVEN 合法参数，WHEN POST `/api/backtests`，THEN HTTP 201、`ok:true`、结果含 `id/metrics/equity/trades`。
  2. GIVEN 空快照或非法参数，WHEN POST，THEN HTTP 400、`error.code=backtest_failed`。
  3. GIVEN 已有回测，WHEN DELETE 后 GET，THEN 404。
- 关联：`backend/api/backtest_api.py`、`tests/unit/test_api.py`、`tests/unit/test_backtest_runner.py`

---

## 6. 前端（REQ-UI）

### REQ-UI-01 通用外壳与请求层
- 优先级：P1 ｜ 状态：已实现·待补用例
- 规则：React 18 + TypeScript（strict）+ Ant Design 5 + ECharts 5 + Vite；四个路由 `/`、`/data`、`/scores`、`/backtest` 由 Flask 托管 `frontend/dist`（`/assets/*` 静态资源，其余路由回退 `index.html`，dist 缺失返回提示页）；统一请求层 `api.ts` 带全局 loading 计数与顶部进度条，所有操作按钮有 loading/禁用态，失败用 `message` 提示，破坏性操作用 `modal` 确认。
- 验收标准：
  1. GIVEN 未构建 dist，WHEN 访问任意页面，THEN 返回可读的构建提示页而非 500。
  2. GIVEN 点击任一触发请求的按钮，WHEN 请求进行中，THEN 按钮进入 loading 且不可重复点击，顶部进度条出现；请求结束后恢复。
  3. GIVEN 接口返回错误，WHEN 请求失败，THEN 页面弹出错误提示且不白屏。
- 关联：`frontend/src/App.tsx`、`frontend/src/api.ts`、`backend/app.py`、`scripts/frontend_smoke.cjs`

### REQ-UI-02 首页：系统概览状态卡
- 优先级：P1 ｜ 状态：已实现·待补用例
- 规则：四张状态卡：数据覆盖标的数、行情最新交易日、当前打分版本（含最新快照日）、数据质量（WARN/ERROR 数与日期）；支持「刷新」按钮重取。
- 验收标准：
  1. GIVEN 数据已回填，WHEN 打开首页，THEN 四张卡分别显示标的数（331）、最新交易日、版本 `v2.0.0`、质量统计，且与 `/api/data/status`、`/api/catchup/status` 一致。
  2. GIVEN 点击「刷新」，WHEN 请求完成，THEN 卡片数据更新且按钮 loading 结束。
- 关联：`frontend/src/pages/HomePage.tsx`

### REQ-UI-03 首页：收盘后补齐卡片
- 优先级：P0 ｜ 状态：已实现·待补用例
- 规则：卡片显示目标交易日、数据缺口区间与天数（数据已齐/缺 N 天）、最新打分日与快照数、上次运行状态与时间；提供「补齐并打分」按钮（可勾选「同时打分」）；点击后显示进度并轮询，完成后刷新全页数据；数据源未到位时显示 pending 提示而非「数据已齐」。
- 验收标准：
  1. GIVEN 数据已齐，WHEN 查看卡片，THEN 显示「数据已齐」且缺口区间与 `gap.note` 一致。
  2. GIVEN 点击「补齐并打分」，WHEN 任务运行中，THEN 按钮 loading/禁用且显示进度；完成后最新打分日与榜单更新。
  3. GIVEN 目标日数据未到位，WHEN 任务结束，THEN 卡片显示待到位与稍后重试提示。
- 关联：`frontend/src/pages/HomePage.tsx`、`backend/api/catchup_api.py`

### REQ-UI-04 首页：今日概览
- 优先级：P2 ｜ 状态：已实现·待补用例
- 规则：评级分布柱状图、行业平均分热力条、Top10 / Bottom10 榜（综合分与评级）、最近任务列表、数据集 chips。
- 验收标准：
  1. GIVEN 当日有 300 条打分，WHEN 打开首页，THEN Top10 与 Bottom10 各 10 条且按综合分排序正确，评级分布总数等于 300。
  2. GIVEN 无当日快照，WHEN 打开首页，THEN 各区块显示空态而非报错。
- 关联：`frontend/src/pages/HomePage.tsx`

### REQ-UI-05 数据管理：标的表与覆盖矩阵
- 优先级：P1 ｜ 状态：已实现·待补用例
- 规则：标的表显示代码/名称/板块/行业/上市日/数据区间/行数/状态，支持搜索与按行业筛选；覆盖矩阵为「年份 × 标的」热力图，格内为当年交易日数，支持排序与搜索。
- 验收标准：
  1. GIVEN 331 只标的，WHEN 打开数据管理，THEN 表格显示全部标的且搜索 `600000` 能筛出对应行。
  2. GIVEN 多年数据，WHEN 查看覆盖矩阵，THEN 行列与 `/api/data/coverage` 一致，格内数值与接口返回相同。
- 关联：`frontend/src/pages/DataPage.tsx`、`backend/api/data_api.py`

### REQ-UI-06 数据管理：质量、补拉、日历与任务
- 优先级：P1 ｜ 状态：已实现·待补用例
- 规则：数据质量卡显示 ERROR/WARN 数与最近校验日；「导出校验报告」触发下载；单只标的可「补拉」；展示交易日历覆盖（首末日期、交易日数）与任务记录列表（状态、时间、消息）。
- 验收标准：
  1. GIVEN 有校验报告，WHEN 点击导出，THEN 浏览器下载报告文件且大小 > 0。
  2. GIVEN 点击某标的补拉，WHEN 提交成功，THEN 任务列表新增一条记录并轮询到终态。
- 关联：`frontend/src/pages/DataPage.tsx`

### REQ-UI-07 每日打分：筛选与榜单
- 优先级：P0 ｜ 状态：已实现·待补用例
- 规则：顶部支持日期、版本、行业、评级、搜索筛选；主表列：排名/代码/名称/行业/综合分/百分位/评级/六维迷你条；支持分页；底部展示行业均分；默认展示最新快照日。
- 验收标准：
  1. GIVEN v2.0.0 有 300 条快照，WHEN 打开每日打分，THEN 默认展示最新日期 300 条，排名按综合分降序。
  2. GIVEN 选择评级「看多」，WHEN 筛选，THEN 表格只剩该评级记录且条数与接口一致。
  3. GIVEN 切换版本，WHEN 选择 v1.1.0，THEN 榜单切换为该版本快照数据。
- 关联：`frontend/src/pages/ScoresPage.tsx`、`backend/api/score_api.py`

### REQ-UI-08 每日打分：个股抽屉
- 优先级：P0 ｜ 状态：已实现·待补用例
- 规则：点击行打开右侧抽屉，含综合分/评级/绝对分/交易日摘要、六维雷达图、维度得分条、关键指标（PE/PB/PS/总市值/ROE/营收·净利同比/毛利率/股息率/ATR%）、近 250 日分数曲线、前复权 K 线 + 成交量。**时间基准必须是所选打分快照日，不是 today**；前复权按日期对齐复权因子。
- 验收标准：
  1. GIVEN 查看 2026-10-16 快照的某股票，WHEN 打开抽屉，THEN K 线最后一日为 2026-10-16、分数曲线最后一点为 2026-10-16。
  2. GIVEN 版本无维度分，WHEN 打开抽屉，THEN 显示「该版本未输出维度得分」而非空白或报错。
  3. GIVEN 接口返回错误，WHEN 打开抽屉，THEN 显示错误空态。
- 关联：`frontend/src/pages/ScoresPage.tsx`、`backend/api/score_api.py`

### REQ-UI-09 回测中心：参数表单与结果详情
- 优先级：P0 ｜ 状态：已实现·待补用例
- 规则：左栏参数表单（版本/区间/top_n/调仓日/权重方式/择时/最小分位/单票上限/初始资金/IS 比例/网格开关），运行按钮带 loading 与计时；右栏结果七区块：指标卡、净值+回撤阴影（策略 vs 沪深300，OOS 起点标记）、年度收益、IS/OOS 对比表、参数网格热力图、持仓历史、交易明细。
- 验收标准：
  1. GIVEN 填合法参数，WHEN 点击运行，THEN 按钮禁用并计时，完成后显示指标卡与净值曲线，且指标与接口返回一致。
  2. GIVEN 运行失败（如无快照），WHEN 返回错误，THEN 显示错误提示且按钮恢复可用。
  3. GIVEN 结果含 grid，WHEN 查看网格热力图，THEN 显示 top_n × rebal_days 的颜色矩阵。
- 关联：`frontend/src/pages/BacktestPage.tsx`、`backend/api/backtest_api.py`

### REQ-UI-10 回测中心：历史列表与对比
- 优先级：P1 ｜ 状态：已实现·待补用例
- 规则：展示历史回测列表（ID、时间、区间、收益、夏普、回撤）；可选中两条进行净值对比；可查看单条详情、可删除（需确认）。
- 验收标准：
  1. GIVEN 存在 ≥2 条回测，WHEN 选中两条对比，THEN 显示两条归一化净值曲线且图例为各自 ID。
  2. GIVEN 点击删除并确认，WHEN 请求成功，THEN 列表移除该记录。
- 关联：`frontend/src/pages/BacktestPage.tsx`

---

## 7. 非功能约束（REQ-NFR）

### REQ-NFR-01 幂等与可重跑
- 优先级：P0 ｜ 状态：已实现·已有用例
- 规则：数据回填、打分、补齐在同一天重复执行不产生重复行、不覆盖无关日期；任务失败重跑结果一致。
- 验收标准：
  1. GIVEN 同一天连续跑两次补齐，WHEN 比较数据湖与快照，THEN 行数与关键数值完全一致。
- 关联：`backend/core/lake.py`、`backend/core/snapshots.py`

### REQ-NFR-02 性能基线
- 优先级：P1 ｜ 状态：已实现·待补用例
- 规则：HS300 全历史单版本打分 < 30s；单日增量打分 < 3s；`ScoreStore.read_tail` 进程内缓存（TTL 120s，写快照时失效）；`Lake.read(filters=...)` 行级下推 pyarrow。
- 验收标准：
  1. GIVEN 当前机器，WHEN 全量重算 v2.0.0，THEN 耗时 < 30s。
  2. GIVEN 已读取过最近 N 天，WHEN 第二次读同参数，THEN 命中缓存（耗时显著低于首次）。
- 关联：`backend/core/snapshots.py`、`backend/core/lake.py`

### REQ-NFR-03 单机离线可运行
- 优先级：P1 ｜ 状态：已实现·已有用例
- 规则：不引入数据库服务器；元数据用 SQLite；数据用 Parquet + DuckDB；后端仅监听本机/局域网由配置决定；前端静态资源由 Flask 托管；不依赖外网即可浏览已有数据、打分与回测（仅回填/更新需要外网）。
- 验收标准：
  1. GIVEN 断网环境，WHEN 启动服务并浏览四页、查看已有打分、跑一次回测，THEN 全部可用。
- 关联：`backend/core/lake.py`、`backend/core/meta_db.py`、`backend/app.py`

### REQ-NFR-04 可追溯性
- 优先级：P0 ｜ 状态：已实现·已有用例
- 规则：打分快照带 `version` 与 `trade_date`；回测结果记录 `score_version`、`params`、`period`、`warnings`；数据质量报告按日落盘；`score_versions` 记录配置与因子集。
- 验收标准：
  1. GIVEN 任一历史回测记录，WHEN 打开详情，THEN 能看到其打分版本、参数与区间。
  2. GIVEN 任一快照文件，WHEN 查看路径与字段，THEN 可唯一定位版本与交易日。
- 关联：`backend/core/snapshots.py`、`backend/core/backtest/runner.py`

---

## 8. 回归基线（REQ-REG）

### REQ-REG-01 回测基线（HS300 / 近 5 年 / v2.0.0）
- 优先级：P0 ｜ 状态：已实现·已有用例
- 规则：默认参数（top_n=20、rebal_days=20、equal、regime=true、max_weight=0.10、initial_cash=1,000,000、grid=false）下：总收益 +18.74%、年化 3.61%、Sharpe 0.340、最大回撤 −22.23%、交易约 1157 笔；账本守恒最大绝对偏差 ≤ 0.10 元。
- 验收标准：
  1. GIVEN 当前数据快照与默认配置，WHEN 重跑该回测，THEN 上述指标偏差 ≤ 0.5%（超过需说明原因）。
- 关联：`data/results/backtests/`、`scripts/backtest.py`

### REQ-REG-02 数据快照基线
- 优先级：P1 ｜ 状态：已实现·已有用例
- 规则：HS300 300 只、bars 约 1,048,825 行（2008-01-02 起）、v2.0.0 全量快照 367,714 行 / 1250 天；数据质量 ERROR 0 / WARN 20（19 只停牌填充 + 1 只新股无涨跌幅）；全量单测 686 例通过、约 30s。
- 验收标准：
  1. GIVEN 当前仓库与数据，WHEN 运行全量测试，THEN 全部通过且总数不低于 686。
- 关联：`tests/`、`data/quality/`

---

## 9. 已知缺陷（待修，不计入已实现）

### BUG-001（已修复 2026-12-29）交易日历不自动刷新，导致「补齐并打分」目标日停留在 2026-11-17
- 现象：2026-12-29 点击「补齐并打分」，卡片显示目标交易日 2026-11-17、缺口 2026-08-18~2026-11-17 共 60 个交易日「数据已齐」，最新打分停在 2026-11-16；12 月数据完全没补。
- 根因：本地 `lake/calendar` 最后一行是 2026-11-17（旧回填留下的）；`gap_report` 用 `calendar.latest_trading_day(today)` 推目标日，于是目标日被日历截断为 11-17，体检判定窗口内「数据已齐」，`catch_up` 直接跳过补拉与打分。`Calendar.ensure()` 已实现但没有任何调用点。
- 修复：
  1. `catch_up()` 开头构造 `Calendar(cfg, lake)` 并 `ensure(end=as_of)`，刷新失败只告警不阻断；结果新增 `calendar_refreshed`。
  2. `ingest.update_daily` 与 `backfill_all` 在推算日期前 `ensure` 日历，避免每日更新永远对齐旧日期。
  3. `gap_report` 新增 `calendar_last` / `calendar_stale`（只读判断），过期时 `note` 追加「交易日历止于 X…」；`Calendar` 改用传入的 `lake` 构造，临时湖与体检看同一份日历。
  4. 首页卡片在过期时显示「日历过期」徽标与「交易日历」行，不再显示「数据已齐」。
  5. 顺带修复：目标日未到位（上午点按钮）时，早于目标日的已补齐交易日仍会打分（`pending/partial` 不再把整段缺口的分拖着不写）。
- 回归用例：`tests/unit/test_p6.py`（`test_calendar_stale_flag`、`test_calendar_not_stale_when_covered`、`test_refreshes_stale_calendar_before_gap`、`test_calendar_ensure_failure_does_not_crash`、`test_pending_target_still_scores_earlier_days`）、`tests/unit/test_ingest.py`（`test_update_daily_ensures_calendar`）。

---

## 10. 规格与实现差异（设计稿，不计入当前基线）

| 项 | 规格描述 | 当前实现 | 处理建议 |
|---|---|---|---|
| 自定义策略 `custom`（类型 B） | spec §6.1 支持用户实现 `generate_target_weights` | 未实现，仅内置 `score_portfolio` | 从基线移除或降为 P2 新需求 |
| `weight_method=hrp` | spec §6.1 列 hrp(v2) | 仅支持 `equal` / `score` | 同上 |
| 复权因子按快照存档 `adj_factor_YYYYMMDD.parquet` | spec §4.4 要求按版本存档 | 仅全量 `adj_factor` 表 | 明确是否需要；不需要则改 spec |
| `POST /api/backtests` 超 60s 转异步 | spec §7 写「同步，超 60s 转异步」 | 始终同步，无超时转异步 | 按当前实现修正 spec |
| 因子评价门禁「未过线因子不进入合成」 | spec §5.7 | 评价只出报告，不阻断合成 | 明确是否要做；当前先保留为人工参考 |
| 内置定时调度（15:35/18:00 重试） | spec §4.5 | 明确不做内置定时器，手动按钮 + 系统计划任务 | 以 `REQ-JOB-07` 为准，spec 已注明 |
| 每日任务步骤 2/3（月度 universe 刷新） | spec §4.5 有独立步骤 | `update_daily` 仅 `refresh_universe(light=True)` | 以 `REQ-DATA-09` 为准 |
