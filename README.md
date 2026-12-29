# DeltaFStation

> A 股量化研究站（v2.0.0）：本地数据仓 → 每日打分 → 策略回测，单机单用户。
> 完整需求与设计口径见 [docs/system-spec.md](docs/system-spec.md)。

## 快速开始

Windows（项目自带 `.venv`，无需激活虚拟环境）：

```bat
df            rem 启动服务，默认 http://127.0.0.1:5000
df test       rem 跑全量测试
```

首次启动前如果还没构建前端，执行一次 `df build`（生成 `frontend/dist`）；`df start` 会在缺失时自动构建。

> cmd 下直接输入 `df`；PowerShell 用 `.\df`；Git Bash 用 `./df.bat`。

其他命令：

| 命令 | 作用 |
|---|---|
| `df start` | 启动 Flask 服务（后台托管前端） |
| `df web` | 前端开发服务器（Vite，热更新，`/api` 代理到 5000） |
| `df build` | 构建前端到 `frontend/dist` |
| `df test` | 运行 pytest（约 20s） |
| `df score` | 全量重算打分快照（默认 v2.0.0） |
| `df backtest` | 命令行跑回测 |
| `df update` | 只补当天行情 |
| `df backfill` | 补历史缺口 |

也可直接调用 Python（等价）：

```bash
./.venv/Scripts/python.exe run.py
./.venv/Scripts/python.exe -m pytest
```

环境变量：`DELTAF_PORT` / `DELTAF_HOST` / `DELTAF_DEBUG` / `DELTAF_SELFTEST=0`（跳过启动自检）。

## 四个页面

- **首页 `/`**：数据仓 / 打分 / 任务状态总览；「补齐并打分」按钮触发收盘后补齐（体检 → 补缺 → 打分 → 自检），带进度条；Top/Bottom 10、行业均分、评级分布。
- **数据管理 `/data`**：数据集状态、覆盖矩阵（年份 × 标的）、数据质量校验、单标的补拉、交易日历、标的明细、任务记录。
- **每日打分 `/scores`**：按版本/日期查看横截面百分位榜单与行业均分；点击个股打开抽屉（六维雷达、关键指标、K 线、评分历史）；因子评价（IC / 分层 / 相关性）。
- **回测中心 `/backtest`**：参数化回测（打分选股、定期调仓、成本与涨跌停约束、大盘择时、IS/OOS、32 组参数网格）；结果详情与历史对比。

## 目录结构

```
backend/
  app.py                  Flask 入口（API + 托管 frontend/dist）
  api/                    data / score / backtest / job / catchup
  core/
    lake.py               Parquet 数据湖
    providers/            baostock / 东财适配
    adjustment.py         复权因子与事件
    universe.py           沪深300 成分与标的池
    validator.py          数据质量校验
    factors.py            30 因子计算
    scoring.py / scorer.py  打分引擎（去极值 → 行业中性 → 百分位）
    snapshots.py          打分快照存储
    fundamental.py        财务数据按公告日展开
    indicators.py         技术指标
    catchup.py            收盘后补齐
    jobs.py / meta_db.py  任务队列与 SQLite 元数据
    backtest/             自研回测引擎（engine / costs / metrics / runner / strategies）
    config.py             配置加载（config/app.yaml）
config/
  app.yaml                应用配置（唯一来源）
  scoring/v2.0.0.yaml     打分版本与因子权重（v1.0.0 / v1.1.0 / v2.0.0）
frontend/                 React + TypeScript + Vite + Ant Design + ECharts
docs/system-spec.md       设计与实施记录（历史/口径参考）
docs/requirements.md      结构化需求基线（REQ 编号 + 验收标准，自动化验收的唯一依据）
scripts/                  命令行脚本（回填、打分、回测、评价、冒烟）
tests/                    pytest（约 690 例）
data/                     本地数据（lake / snapshots / results / quality / meta.db）
```

## 数据与口径

- 数据源：baostock（日线、复权因子、交易日历、HS300 成分）+ 东方财富（估值、财务、行业）。
- 复权：落盘不复权 + 事件表；因子/回测用后复权；展示用前复权。
- 打分：默认 v2.0.0 六维（趋势 / 动量 / 量能 / 风险 / 估值 / 质量），横截面百分位，财务按公告日对齐。
- 回测：T 日收盘出信号、T+1 开盘成交；停牌/涨跌停不可成交；佣金万 2.5（最低 5 元）+ 卖出印花税万 5 + 滑点万 5；整手 100 股；基准沪深300。

## 测试

```bat
df test
```

前端冒烟（需先启动服务）：

```bash
node scripts/frontend_smoke.cjs http://127.0.0.1:5000 --data
```
