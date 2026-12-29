/* 后端接口返回的数据契约（与 backend/api/*.py 对齐） */

export interface ApiEnvelope<T> {
  ok: boolean;
  data: T;
  error?: { code: string; message: string };
}

export interface HealthDataset {
  exists: boolean;
  latest_date: string | null;
}

export interface Health {
  version: string;
  datasets: Record<'bars' | 'valuation' | 'adj_factor' | 'fundamental' | 'universe' | 'calendar', HealthDataset>;
  universe_count: number;
  score: { versions: string[]; latest_date: string | null };
  schedule: { update_time: string | null; enabled: boolean };
}

export interface DatasetInfo {
  exists: boolean;
  rows?: number;
  first_date?: string | null;
  last_date?: string | null;
}

export interface QualityInfo {
  available: boolean;
  trade_date?: string;
  error_symbols?: number;
  warn_symbols?: number;
  symbols?: number;
  error_ratio?: number;
  degraded?: boolean;
  file?: string;
}

export interface CalendarInfo {
  exists: boolean;
  trading_days?: number;
  rows?: number;
  first_date?: string | null;
  last_date?: string | null;
}

export interface SymbolRow {
  code: string;
  name?: string | null;
  board?: string | null;
  industry?: string | null;
  first_date?: string | null;
  last_date?: string | null;
  rows?: number;
}

export interface DataStatus {
  datasets: Record<string, DatasetInfo>;
  symbols: SymbolRow[];
  symbol_count: number;
  quality: QualityInfo;
  calendar: CalendarInfo;
}

export interface CoverageSymbol {
  code: string;
  name?: string | null;
  total_days: number;
}

export interface Coverage {
  years: string[];
  year_days: Record<string, number>;
  matrix: Record<string, Record<string, number>>;
  symbols: CoverageSymbol[];
}

export interface Job {
  id: string;
  kind: string;
  status: string;
  progress: number | null;
  message?: string | null;
  created_at?: string | null;
  finished_at?: string | null;
}

export interface JobList {
  items: Job[];
}

export interface GapDataset {
  missing_count: number;
  missing_days?: string[];
}

export interface GapInfo {
  target?: string;
  complete: boolean;
  note?: string;
  days_to_fill_count?: number;
  days_to_fill?: string[];
  datasets?: Record<string, GapDataset>;
  calendar_last?: string | null;
  calendar_stale?: boolean;
}

export interface CatchupStatus {
  lookback_days: number;
  gap: GapInfo;
  score: {
    version?: string;
    latest_date?: string | null;
    dates?: number;
  };
  last_run: {
    job_id?: string;
    status?: string;
    message?: string;
    created_at?: string;
  };
}

export interface ScoreItem {
  code: string;
  name?: string | null;
  industry?: string | null;
  score_pct?: number | null;
  score_abs?: number | null;
  grade?: string | null;
  trade_date?: string | null;
  dim_trend?: number | null;
  dim_momentum?: number | null;
  dim_volume?: number | null;
  dim_risk?: number | null;
  dim_valuation?: number | null;
  dim_quality?: number | null;
}

export type DimKey = 'trend' | 'momentum' | 'volume' | 'risk' | 'valuation' | 'quality';

export interface ScoreMeta {
  count?: number;
  date?: string;
  version?: string;
  distribution?: Record<string, number>;
}

export interface ScoreList {
  items: ScoreItem[];
  meta: ScoreMeta;
  note?: string;
}

export interface IndustryScore {
  industry?: string | null;
  avg_score?: number | null;
  count?: number | null;
  strong_buy?: number | null;
  buy?: number | null;
}

export interface IndustryList {
  items: IndustryScore[];
}

export interface ScoreVersion {
  version: string;
  dates: number;
  latest_date?: string | null;
}

export interface ScoreVersions {
  items: ScoreVersion[];
  count: number;
}

export interface Indicators {
  valuation?: {
    pe_ttm?: number | null;
    pb_mrq?: number | null;
    ps_ttm?: number | null;
    total_mv?: number | null;
  };
  fundamental?: {
    roe_wa?: number | null;
    rev_yoy?: number | null;
    profit_yoy?: number | null;
    gross_margin?: number | null;
    div_yield?: number | null;
    report_date?: string;
  };
  atr?: { atr_pct?: number | null };
}

export interface KlineBar {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface HistoryPoint {
  date: string;
  score_pct: number | null;
}

export interface ScoreDetail {
  latest?: ScoreItem;
  meta?: {
    name?: string;
    industry_l1?: string;
    board?: string;
    list_date?: string;
  };
  indicators?: Indicators;
  kline?: KlineBar[];
  history?: HistoryPoint[];
  version?: string;
}

export interface FactorEvalItem {
  name: string;
  category?: string;
  ic_mean?: number | null;
  ic_tstat?: number | null;
  icir?: number | null;
  ic_win_rate?: number | null;
  monotonicity?: number | null;
  long_short?: number | null;
  turnover?: number | null;
  coverage?: number | null;
  passed?: boolean;
  failed_on?: string[];
}

export interface Correlation {
  index: string[];
  columns: string[];
  values: (number | null)[][];
}

export interface FactorEval {
  available: boolean;
  version?: string;
  default_version?: string;
  available_versions?: string[];
  items?: FactorEvalItem[];
  count?: number;
  passed?: number;
  correlation?: Correlation | null;
  thresholds?: Record<string, number>;
  note?: string;
}

export interface BacktestParams {
  top_n?: number;
  rebal_days?: number;
  max_weight?: number;
  weight_method?: string;
  regime?: boolean;
  regime_ma_fast?: number;
  regime_ma_slow?: number;
  min_score_pct?: number;
  exclude_st?: boolean;
  initial_cash?: number;
  is_ratio?: number;
}

export interface MetricsBlock {
  total_return?: number | null;
  annual_return?: number | null;
  annual_vol?: number | null;
  sharpe?: number | null;
  sortino?: number | null;
  max_drawdown?: number | null;
  calmar?: number | null;
  excess_return?: number | null;
  information_ratio?: number | null;
  month_win_rate?: number | null;
  trades?: number | null;
  blocked_trades?: number | null;
  days?: number | null;
  bench_return?: number | null;
}

export interface BacktestMetrics {
  full?: MetricsBlock;
  is?: MetricsBlock;
  oos?: MetricsBlock;
}

export interface EquityPoint {
  date: string;
  nav: number;
  bench?: number | null;
  drawdown?: number | null;
}

export interface Holding {
  date: string;
  code: string;
  weight?: number | null;
  amount?: number | null;
}

export interface Trade {
  date: string;
  code: string;
  side: 'buy' | 'sell';
  price?: number | null;
  shares?: number | null;
  amount?: number | null;
}

export interface GridRecord {
  top_n: number;
  rebal_days: number;
  regime?: boolean;
  is_sharpe?: number | null;
  oos_sharpe?: number | null;
  is_total_return?: number | null;
  oos_total_return?: number | null;
}

export interface BacktestSummary {
  id: string;
  created_at?: string;
  period?: {
    start?: string | null;
    end?: string | null;
    is_start?: string | null;
    is_end?: string | null;
    oos_start?: string | null;
    oos_end?: string | null;
  };
  params?: BacktestParams;
  total_return?: number | null;
  annual_return?: number | null;
  sharpe?: number | null;
  max_drawdown?: number | null;
}

export interface BacktestDetail extends BacktestSummary {
  metrics?: BacktestMetrics;
  equity?: EquityPoint[];
  holdings?: Holding[];
  trades?: Trade[];
  grid?: GridRecord[];
  warnings?: string[];
  turnover?: number | null;
  avg_positions?: number | null;
  rebalance_count?: number | null;
  score_version?: string;
  experiment_id?: string;
}

export interface BacktestList {
  items: BacktestSummary[];
  count: number;
}

export interface BacktestFormValues {
  start?: string;
  end?: string;
  version?: string;
  top_n: number;
  rebal_days: number;
  max_weight: number;
  initial_cash: number;
  weight_method: 'equal' | 'score';
  is_ratio: number;
  min_score_pct: number;
  exclude_st: boolean;
  regime: boolean;
  grid: boolean;
}
