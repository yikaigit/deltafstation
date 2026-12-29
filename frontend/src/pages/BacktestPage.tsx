import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  App as AntApp,
  Button,
  Checkbox,
  Col,
  Empty,
  Form,
  Input,
  InputNumber,
  Row,
  Select,
  Table,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { ReloadOutlined } from '@ant-design/icons';
import type { EChartsOption } from 'echarts';
import { del, get, post } from '../api';
import type {
  BacktestDetail,
  BacktestFormValues,
  BacktestList,
  BacktestSummary,
  EquityPoint,
  GridRecord,
  Holding,
  MetricsBlock,
  ScoreVersion,
  ScoreVersions,
  Trade,
} from '../types';
import { PageHeader, SectionCard, StatCard } from '../components/common';
import EChart from '../components/EChart';
import {
  CHART_COLORS,
  defaultDateRange,
  fmtFixed,
  fmtNum,
  fmtSigned,
  heatColor,
  shortDate,
  toneOf,
} from '../utils';
import type { Num } from '../utils';

const TRADE_PAGE = 150;

function yearChartOption(equity: EquityPoint[] | undefined): EChartsOption | null {
  const rows = (equity ?? []).filter((r) => r && r.date && r.nav != null);
  if (!rows.length) return null;
  const c = CHART_COLORS;
  const byYear = new Map<string, number[]>();
  rows.forEach((r) => {
    const y = String(r.date).slice(0, 4);
    if (!byYear.has(y)) byYear.set(y, []);
    byYear.get(y)!.push(r.nav);
  });
  const years = [...byYear.keys()].sort();
  const values: number[] = [];
  let prev: number | null = null;
  years.forEach((y) => {
    const arr = byYear.get(y)!;
    const last = arr[arr.length - 1];
    const first = arr[0];
    const startBase = prev != null ? prev : first;
    values.push(Number((((last / startBase) - 1) * 100).toFixed(2)));
    prev = last;
  });
  return {
    grid: { left: 48, right: 16, top: 16, bottom: 28 },
    tooltip: { trigger: 'axis', valueFormatter: (v) => (v == null ? '—' : `${v}%`) },
    xAxis: {
      type: 'category',
      data: years,
      axisLine: { lineStyle: { color: '#e5e7eb' } },
      axisLabel: { color: c.axis, fontSize: 11 },
    },
    yAxis: {
      type: 'value',
      axisLabel: { color: c.axis, fontSize: 11, formatter: '{value}%' },
      splitLine: { lineStyle: { color: c.split } },
    },
    series: [
      {
        type: 'bar',
        data: values.map((v) => ({ value: v, itemStyle: { color: v >= 0 ? c.up : c.down } })),
        barWidth: 26,
        label: { show: true, position: 'top', color: c.text, fontSize: 11, formatter: '{c}%' },
      },
    ],
  };
}

function navChartOption(payload: BacktestDetail): EChartsOption | null {
  const rows = (payload.equity ?? []).filter((r) => r && r.date && r.nav != null);
  if (!rows.length) return null;
  const base = rows[0].nav;
  const navData = rows.map((r) => [r.date, Number(((r.nav / base) * 100).toFixed(4))]);
  const benchRows = rows.filter((r) => r.bench != null);
  const bBase = benchRows.length ? (benchRows[0].bench as number) : null;
  const benchData = bBase
    ? benchRows.map((r) => [r.date, Number((((r.bench as number) / bBase) * 100).toFixed(4))])
    : [];
  const ddData = rows.map((r) => [
    r.date,
    r.drawdown != null ? Number((r.drawdown * 100).toFixed(3)) : null,
  ]);
  const period = payload.period ?? {};
  const c = CHART_COLORS;
  return {
    grid: { left: 48, right: 16, top: 28, bottom: 32 },
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'cross' },
      valueFormatter: (v) => (v == null ? '—' : Number(v).toFixed(2)),
    },
    legend: { top: 0, textStyle: { color: c.text, fontSize: 12 } },
    xAxis: {
      type: 'time',
      axisLine: { lineStyle: { color: '#e5e7eb' } },
      axisLabel: { color: c.axis, fontSize: 11 },
      splitLine: { show: false },
    },
    yAxis: [
      {
        type: 'value',
        scale: true,
        name: '净值',
        nameTextStyle: { color: c.text, fontSize: 11 },
        axisLabel: { color: c.axis, fontSize: 11, formatter: '{value}' },
        splitLine: { lineStyle: { color: c.split } },
      },
      {
        type: 'value',
        scale: true,
        name: '回撤%',
        nameTextStyle: { color: c.text, fontSize: 11 },
        axisLabel: { color: c.axis, fontSize: 11, formatter: '{value}' },
        splitLine: { show: false },
        max: 0,
      },
    ],
    series: [
      {
        name: '策略净值',
        type: 'line',
        data: navData,
        showSymbol: false,
        lineStyle: { width: 1.8, color: c.primary },
        itemStyle: { color: c.primary },
        areaStyle: { color: 'rgba(24,95,165,0.06)' },
      },
      {
        name: '沪深300',
        type: 'line',
        data: benchData,
        showSymbol: false,
        lineStyle: { width: 1.2, color: c.axis, type: 'dashed' },
        itemStyle: { color: c.axis },
      },
      {
        name: '回撤',
        type: 'line',
        yAxisIndex: 1,
        data: ddData,
        showSymbol: false,
        lineStyle: { width: 0 },
        areaStyle: { color: 'rgba(214,69,69,0.14)' },
        silent: true,
        markLine: period.oos_start
          ? {
              symbol: 'none',
              label: { formatter: 'OOS 起点', color: c.text, fontSize: 11 },
              lineStyle: { color: c.axis, type: 'dashed' },
              data: [{ xAxis: period.oos_start }],
            }
          : undefined,
      },
    ],
  };
}

function compareChartOption(a: BacktestDetail, b: BacktestDetail): EChartsOption {
  const c = CHART_COLORS;
  const series = [a, b].map((item, idx) => {
    const rows = (item.equity ?? []).filter((r) => r && r.date && r.nav != null);
    const base = rows.length ? rows[0].nav : 1;
    return {
      name: item.id,
      type: 'line' as const,
      showSymbol: false,
      smooth: false,
      itemStyle: { color: idx === 0 ? c.primary : c.up },
      lineStyle: {
        width: idx === 0 ? 2 : 1.6,
        type: idx === 0 ? ('solid' as const) : ('dashed' as const),
        color: idx === 0 ? c.primary : c.up,
      },
      data: rows.map((r) => [r.date, Number(((r.nav / base) * 100).toFixed(4))]),
    };
  });
  return {
    grid: { left: 48, right: 16, top: 28, bottom: 32 },
    tooltip: { trigger: 'axis', valueFormatter: (v) => (v == null ? '—' : Number(v).toFixed(2)) },
    legend: { top: 0, textStyle: { color: c.text, fontSize: 12 } },
    xAxis: {
      type: 'time',
      axisLine: { lineStyle: { color: '#e5e7eb' } },
      axisLabel: { color: c.axis, fontSize: 11 },
      splitLine: { show: false },
    },
    yAxis: {
      type: 'value',
      scale: true,
      axisLabel: { color: c.axis, fontSize: 11 },
      splitLine: { lineStyle: { color: c.split } },
    },
    series,
  };
}

interface MetricCard {
  label: string;
  value: string;
  hint: string;
  tone: string;
}

interface IsoosRow {
  key: string;
  label: string;
  full: string;
  is: string;
  oos: string;
  oosTone: string;
}

interface GridModel {
  lo: number;
  hi: number;
  topNs: number[];
  rebals: number[];
  bestIs: GridRecord | null;
}

interface HoldingRow {
  date: string;
  count: number;
  top: string;
}

interface CompareRow {
  label: string;
  a: string;
  b: string;
}

export default function BacktestPage() {
  const { message, modal } = AntApp.useApp();
  const [form] = Form.useForm<BacktestFormValues>();

  const [items, setItems] = useState<BacktestSummary[]>([]);
  const [versions, setVersions] = useState<ScoreVersion[]>([]);
  const [loading, setLoading] = useState(false);
  const [running, setRunning] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [detail, setDetail] = useState<BacktestDetail | null>(null);
  const [tradeShown, setTradeShown] = useState(0);
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [compare, setCompare] = useState<{ a: BacktestDetail; b: BacktestDetail } | null>(null);

  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const cacheRef = useRef(new Map<string, BacktestDetail>());
  const detailRef = useRef<HTMLDivElement>(null);
  const compareRef = useRef<HTMLDivElement>(null);

  const reloadList = useCallback(async () => {
    const data = await get<BacktestList>('/api/backtests');
    setItems(data.items);
  }, []);

  const loadVersions = useCallback(async () => {
    try {
      const data = await get<ScoreVersions>('/api/score-versions');
      setVersions(data.items);
      if (data.items.length && !form.getFieldValue('version')) {
        form.setFieldValue('version', data.items[data.items.length - 1].version);
      }
    } catch {
      setVersions([]);
    }
  }, [form]);

  useEffect(() => {
    (async () => {
      await loadVersions();
      setLoading(true);
      try {
        await reloadList();
      } catch (err) {
        message.error({ content: '回测列表加载失败：' + (err as Error).message, duration: 6 });
      } finally {
        setLoading(false);
      }
    })();
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [loadVersions, reloadList, message]);

  const showDetail = useCallback((data: BacktestDetail) => {
    setDetail(data);
    setTradeShown(0);
    setTimeout(() => {
      detailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 100);
  }, []);

  const openDetail = useCallback(
    async (id: string) => {
      try {
        const data = await get<BacktestDetail>('/api/backtests/' + encodeURIComponent(id));
        cacheRef.current.set(id, data);
        showDetail(data);
      } catch (err) {
        message.error({ content: '读取回测详情失败：' + (err as Error).message, duration: 6 });
      }
    },
    [message, showDetail]
  );

  const submit = async (values: BacktestFormValues) => {
    if (running) return;
    const payload: Record<string, unknown> = {
      ...values,
      start: values.start || null,
      end: values.end || null,
      top_n: Number(values.top_n),
      rebal_days: Number(values.rebal_days),
      initial_cash: Number(values.initial_cash),
      max_weight: Number(values.max_weight),
      is_ratio: Number(values.is_ratio),
      min_score_pct: Number(values.min_score_pct),
      exclude_st: Boolean(values.exclude_st),
      regime: Boolean(values.regime),
      grid: Boolean(values.grid),
    };
    if (!values.version) delete payload.version;

    setRunning(true);
    setElapsed(0);
    const started = Date.now();
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = setInterval(() => {
      setElapsed(Math.round((Date.now() - started) / 1000));
    }, 1000);
    try {
      const res = await post<BacktestDetail>('/api/backtests', payload);
      message.success('回测完成：' + res.id);
      await reloadList();
      if (res.id) {
        cacheRef.current.set(res.id, res);
        showDetail(res);
      }
    } catch (err) {
      message.error({ content: (err as Error).message, duration: 8 });
    } finally {
      setRunning(false);
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    }
  };

  const remove = (id: string) => {
    modal.confirm({
      title: `确认删除回测 ${id}？`,
      content: '该操作不可恢复。',
      okText: '删除',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: async () => {
        try {
          await del<{ deleted: string }>('/api/backtests/' + encodeURIComponent(id));
          message.success('已删除 ' + id);
          if (detail?.id === id) setDetail(null);
          setSelectedKeys((keys) => keys.filter((k) => k !== id));
          await reloadList();
        } catch (err) {
          message.error({ content: '删除失败：' + (err as Error).message, duration: 6 });
        }
      },
    });
  };

  const compareSelected = async () => {
    if (selectedKeys.length !== 2) return;
    const load = async (id: string) => {
      const cached = cacheRef.current.get(id);
      if (cached) return cached;
      const data = await get<BacktestDetail>('/api/backtests/' + encodeURIComponent(id));
      cacheRef.current.set(id, data);
      return data;
    };
    try {
      const [a, b] = await Promise.all([load(selectedKeys[0]), load(selectedKeys[1])]);
      setCompare({ a, b });
      setTimeout(() => {
        compareRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 100);
    } catch (err) {
      message.error({ content: '读取对比数据失败：' + (err as Error).message, duration: 6 });
    }
  };

  const columns: ColumnsType<BacktestSummary> = [
    { title: '回测 ID', dataIndex: 'id', render: (v: string) => <span className="df-mono df-small">{v}</span> },
    {
      title: '区间',
      key: 'range',
      render: (_, row) => (
        <span className="df-mono df-small">
          {row.period?.start && row.period.end
            ? `${shortDate(row.period.start)} ~ ${shortDate(row.period.end)}`
            : '—'}
        </span>
      ),
    },
    {
      title: '持仓',
      align: 'right',
      render: (_, row) => <span className="df-mono">{fmtNum(row.params?.top_n, 0)}</span>,
    },
    {
      title: '总收益',
      dataIndex: 'total_return',
      align: 'right',
      render: (v: Num) => <span className={`df-mono ${toneOf(v)}`}>{fmtSigned(v)}</span>,
    },
    {
      title: '年化',
      dataIndex: 'annual_return',
      align: 'right',
      render: (v: Num) => <span className={`df-mono ${toneOf(v)}`}>{fmtSigned(v)}</span>,
    },
    {
      title: '夏普',
      dataIndex: 'sharpe',
      align: 'right',
      render: (v: Num) => <span className="df-mono">{fmtFixed(v, 2)}</span>,
    },
    {
      title: '最大回撤',
      dataIndex: 'max_drawdown',
      align: 'right',
      render: (v: Num) => <span className="df-mono down">{fmtSigned(v)}</span>,
    },
    {
      title: '创建时间',
      dataIndex: 'created_at',
      render: (v: string | undefined) => <span className="df-mono df-small">{v || '—'}</span>,
    },
    {
      title: '',
      key: 'action',
      width: 70,
      align: 'right',
      render: (_, row) => (
        <Button
          size="small"
          danger
          onClick={(e) => {
            e.stopPropagation();
            remove(row.id);
          }}
        >
          删除
        </Button>
      ),
    },
  ];

  // ---- 详情派生数据 ----
  const full: MetricsBlock = detail?.metrics?.full ?? {};
  const params = detail?.params ?? {};
  const warnings = detail?.warnings ?? [];

  const navOption = useMemo(() => (detail ? navChartOption(detail) : null), [detail]);
  const yearOption = useMemo(() => (detail ? yearChartOption(detail.equity) : null), [detail]);
  const cmpOption = useMemo(() => (compare ? compareChartOption(compare.a, compare.b) : null), [compare]);

  const detailChips = useMemo(() => {
    if (!detail) return [];
    return [
      `持仓 ${params.top_n ?? '—'} 只`,
      `每 ${params.rebal_days ?? '—'} 交易日调仓`,
      `单票上限 ${params.max_weight != null ? params.max_weight.toFixed(2) : '—'}`,
      `权重 ${params.weight_method === 'score' ? '按打分占比' : '等权'}`,
      `择时 ${params.regime ? '开（MA' + params.regime_ma_fast + '/' + params.regime_ma_slow + '）' : '关'}`,
      `分位门槛 ${params.min_score_pct ?? 0}`,
      `ST ${params.exclude_st === false ? '不剔除' : '剔除'}`,
      `初始资金 ${fmtNum(params.initial_cash, 0)} 元`,
      `IS/OOS ${params.is_ratio != null ? params.is_ratio.toFixed(2) : '—'}`,
      `换手 ${detail.turnover != null ? detail.turnover.toFixed(2) : '—'}x/年`,
      `平均持仓 ${detail.avg_positions != null ? detail.avg_positions.toFixed(2) : '—'} 只`,
      `调仓 ${detail.rebalance_count ?? '—'} 次`,
    ];
  }, [detail, params]);

  const metricCards = useMemo<MetricCard[]>(() => {
    if (!detail) return [];
    return [
      {
        label: '全区间总收益',
        value: fmtSigned(full.total_return),
        hint: `基准 ${fmtSigned(full.bench_return)}`,
        tone: toneOf(full.total_return),
      },
      {
        label: '年化收益',
        value: fmtSigned(full.annual_return),
        hint: `年化波动 ${full.annual_vol != null ? full.annual_vol.toFixed(2) + '%' : '—'}`,
        tone: toneOf(full.annual_return),
      },
      { label: '夏普', value: fmtFixed(full.sharpe, 3), hint: `索提诺 ${fmtFixed(full.sortino, 3)}`, tone: '' },
      {
        label: '最大回撤',
        value: fmtSigned(full.max_drawdown),
        hint: `卡玛 ${fmtFixed(full.calmar, 3)}`,
        tone: 'down',
      },
      {
        label: '超额收益',
        value: fmtSigned(full.excess_return),
        hint: `信息比 ${fmtFixed(full.information_ratio, 3)}`,
        tone: toneOf(full.excess_return),
      },
      {
        label: '月胜率',
        value: full.month_win_rate != null ? full.month_win_rate.toFixed(1) + '%' : '—',
        hint: '月度收益为正占比',
        tone: '',
      },
      {
        label: '交易笔数',
        value: fmtNum(full.trades, 0),
        hint: `阻挡 ${full.blocked_trades ?? 0} 笔`,
        tone: '',
      },
      {
        label: '交易日',
        value: fmtNum(full.days, 0),
        hint: `平均持仓 ${detail.avg_positions != null ? detail.avg_positions.toFixed(2) : '—'} 只`,
        tone: '',
      },
    ];
  }, [detail, full]);

  const isoosRows = useMemo<IsoosRow[]>(() => {
    if (!detail) return [];
    const m = detail.metrics ?? {};
    const defs: [string, keyof MetricsBlock, (v: Num) => string][] = [
      ['总收益', 'total_return', (v) => fmtSigned(v)],
      ['年化收益', 'annual_return', (v) => fmtSigned(v)],
      ['年化波动', 'annual_vol', (v) => (v == null ? '—' : v.toFixed(2) + '%')],
      ['夏普', 'sharpe', (v) => fmtFixed(v, 3)],
      ['索提诺', 'sortino', (v) => fmtFixed(v, 3)],
      ['最大回撤', 'max_drawdown', (v) => fmtSigned(v)],
      ['卡玛', 'calmar', (v) => fmtFixed(v, 3)],
      ['月胜率', 'month_win_rate', (v) => (v == null ? '—' : v.toFixed(1) + '%')],
      ['交易日', 'days', (v) => (v == null ? '—' : String(v))],
    ];
    return defs.map(([label, key, fmt]) => {
      const fv = m.full?.[key];
      const iv = m.is?.[key];
      const ov = m.oos?.[key];
      return {
        key,
        label,
        full: fmt(fv),
        is: fmt(iv),
        oos: fmt(ov),
        oosTone: ov == null ? '' : toneOf(ov),
      };
    });
  }, [detail]);

  const gridRecords = detail?.grid ?? [];
  const gridModel = useMemo<GridModel | null>(() => {
    if (!gridRecords.length) return null;
    const sharpes = gridRecords
      .map((r) => r.oos_sharpe)
      .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    const lo = sharpes.length ? Math.min(...sharpes) : 0;
    const hi = sharpes.length ? Math.max(...sharpes) : 1;
    const topNs = [...new Set(gridRecords.map((r) => r.top_n))].sort((a, b) => a - b);
    const rebals = [...new Set(gridRecords.map((r) => r.rebal_days))].sort((a, b) => a - b);
    const bestIs = gridRecords.reduce<GridRecord | null>(
      (acc, r) => (r.is_sharpe != null && (acc === null || r.is_sharpe > (acc.is_sharpe ?? -Infinity)) ? r : acc),
      null
    );
    return { lo, hi, topNs, rebals, bestIs };
  }, [gridRecords]);

  const holdings: Holding[] = detail?.holdings ?? [];
  const holdingsRows = useMemo<HoldingRow[]>(() => {
    const byDate = new Map<string, Holding[]>();
    holdings.forEach((r) => {
      if (!byDate.has(r.date)) byDate.set(r.date, []);
      byDate.get(r.date)!.push(r);
    });
    return [...byDate.keys()]
      .sort()
      .reverse()
      .map((d) => {
        const list = byDate.get(d)!.slice().sort((a, b) => (b.amount ?? 0) - (a.amount ?? 0));
        const top = list
          .slice(0, 4)
          .map((it) => `${it.code} ${it.weight != null ? (it.weight * 100).toFixed(1) + '%' : ''}`)
          .join(' · ');
        return {
          date: d,
          count: list.length,
          top: top + (list.length > 4 ? ` · 等 ${list.length} 只` : ''),
        };
      });
  }, [holdings]);

  const trades: Trade[] = detail?.trades ?? [];
  const shownTrades = trades.slice(0, tradeShown || Math.min(TRADE_PAGE, trades.length));

  const compareRows = useMemo<CompareRow[]>(() => {
    if (!compare) return [];
    const { a, b } = compare;
    const defs: [string, keyof MetricsBlock | 'avg_positions' | null, ((v: Num) => string) | null][] = [
      ['总收益', 'total_return', (v) => fmtSigned(v)],
      ['年化收益', 'annual_return', (v) => fmtSigned(v)],
      ['夏普', 'sharpe', (v) => fmtFixed(v, 3)],
      ['最大回撤', 'max_drawdown', (v) => fmtSigned(v)],
      ['超额收益', 'excess_return', (v) => fmtSigned(v)],
      ['月胜率', 'month_win_rate', (v) => (v == null ? '—' : v.toFixed(1) + '%')],
      ['平均持仓', 'avg_positions', (v) => (v == null ? '—' : v.toFixed(2))],
      ['调仓间隔', null, null],
      ['持仓只数', null, null],
    ];
    const cell = (item: BacktestDetail, def: (typeof defs)[number]): string => {
      const [label, key, fmt] = def;
      if (key === null || fmt === null) {
        if (label === '调仓间隔') return `${item.params?.rebal_days ?? '—'} 交易日`;
        return `${item.params?.top_n ?? '—'} 只`;
      }
      const src: Num = key === 'avg_positions' ? item.avg_positions : item.metrics?.full?.[key];
      return fmt(src);
    };
    return defs.map((d) => ({ label: d[0], a: cell(a, d), b: cell(b, d) }));
  }, [compare]);

  const range = defaultDateRange();
  const initialValues: BacktestFormValues = {
    start: range.start,
    end: range.end,
    top_n: 20,
    rebal_days: 20,
    max_weight: 0.1,
    initial_cash: 1000000,
    weight_method: 'equal',
    is_ratio: 0.7,
    min_score_pct: 0,
    exclude_st: true,
    regime: true,
    grid: true,
  };

  return (
    <div>
      <PageHeader title="回测中心" desc="按打分选股、定期调仓，含交易成本与涨跌停约束">
        <Button
          icon={<ReloadOutlined />}
          loading={loading}
          onClick={async () => {
            setLoading(true);
            try {
              await reloadList();
            } catch (err) {
              message.error({ content: '回测列表加载失败：' + (err as Error).message, duration: 6 });
            } finally {
              setLoading(false);
            }
          }}
        >
          刷新
        </Button>
      </PageHeader>

      <div className="df-grid-2-1 df-mb-16">
        <SectionCard title="新建回测" sub="参数保存后可复现">
          <Form<BacktestFormValues>
            form={form}
            layout="vertical"
            initialValues={initialValues}
            onFinish={submit}
          >
            <Row gutter={12}>
              <Col span={8}>
                <Form.Item label="开始日期" name="start">
                  <Input type="date" />
                </Form.Item>
              </Col>
              <Col span={8}>
                <Form.Item label="结束日期" name="end">
                  <Input type="date" />
                </Form.Item>
              </Col>
              <Col span={8}>
                <Form.Item label="打分版本" name="version">
                  <Select
                    options={versions.map((v) => ({ value: v.version, label: v.version }))}
                    placeholder="（暂无打分版本）"
                  />
                </Form.Item>
              </Col>
            </Row>
            <Row gutter={12}>
              <Col span={8}>
                <Form.Item label="持仓只数" name="top_n">
                  <InputNumber min={1} max={200} style={{ width: '100%' }} />
                </Form.Item>
              </Col>
              <Col span={8}>
                <Form.Item label="调仓间隔（交易日）" name="rebal_days">
                  <InputNumber min={1} max={250} style={{ width: '100%' }} />
                </Form.Item>
              </Col>
              <Col span={8}>
                <Form.Item label="单票上限" name="max_weight">
                  <InputNumber min={0.01} max={1} step={0.01} style={{ width: '100%' }} />
                </Form.Item>
              </Col>
            </Row>
            <Row gutter={12}>
              <Col span={8}>
                <Form.Item label="初始资金（元）" name="initial_cash">
                  <InputNumber min={10000} step={10000} style={{ width: '100%' }} />
                </Form.Item>
              </Col>
              <Col span={8}>
                <Form.Item label="权重方式" name="weight_method">
                  <Select
                    options={[
                      { value: 'equal', label: '等权' },
                      { value: 'score', label: '按打分占比' },
                    ]}
                  />
                </Form.Item>
              </Col>
              <Col span={8}>
                <Form.Item
                  label="IS / OOS 切分"
                  name="is_ratio"
                  tooltip="前 70% 为样本内（IS），后 30% 为样本外（OOS）"
                >
                  <InputNumber min={0.1} max={0.9} step={0.05} style={{ width: '100%' }} />
                </Form.Item>
              </Col>
            </Row>
            <Row gutter={12}>
              <Col span={8}>
                <Form.Item
                  label="最低分位门槛"
                  name="min_score_pct"
                  tooltip="0 表示不筛选；填 50 则表示只买分位前 50% 的标的"
                >
                  <InputNumber min={0} max={100} step={1} style={{ width: '100%' }} />
                </Form.Item>
              </Col>
              <Col span={8}>
                <Form.Item label="股票剔除" name="exclude_st" valuePropName="checked">
                  <Checkbox>剔除 ST</Checkbox>
                </Form.Item>
              </Col>
              <Col span={8}>
                <Form.Item label="大盘择时" name="regime" valuePropName="checked">
                  <Checkbox>MA50/MA200 定敞口</Checkbox>
                </Form.Item>
              </Col>
            </Row>
            <div className="df-row df-mt-8">
              <Button type="primary" htmlType="submit" loading={running}>
                运行回测
              </Button>
              <Form.Item name="grid" valuePropName="checked" noStyle>
                <Checkbox>附带参数网格（32 组）</Checkbox>
              </Form.Item>
              <span className="df-faint df-small">
                {running
                  ? `回测运行中（含 32 组参数网格可能要几十秒）… 已等待 ${elapsed}s`
                  : '已接入：T 日收盘出信号、T+1 开盘成交'}
              </span>
            </div>
          </Form>
        </SectionCard>

        <SectionCard title="执行假设">
          <table className="df-kv">
            <tbody>
              <tr>
                <th>成交时点</th>
                <td>T 日收盘出信号，T+1 开盘成交</td>
              </tr>
              <tr>
                <th>不可买</th>
                <td>停牌、一字涨停</td>
              </tr>
              <tr>
                <th>不可卖</th>
                <td>停牌、一字跌停（顺延至下一交易日）</td>
              </tr>
              <tr>
                <th>涨跌幅限制</th>
                <td>主板 10%，创业板/科创板 20%</td>
              </tr>
              <tr>
                <th>佣金</th>
                <td>万 2.5，最低 5 元</td>
              </tr>
              <tr>
                <th>印花税</th>
                <td>万 5（卖出）</td>
              </tr>
              <tr>
                <th>滑点</th>
                <td>万 5</td>
              </tr>
              <tr>
                <th>最小单位</th>
                <td>100 股</td>
              </tr>
              <tr>
                <th>基准</th>
                <td>沪深 300（sh.000300）</td>
              </tr>
              <tr>
                <th>复权口径</th>
                <td>后复权价记账，股数按不复权价下单</td>
              </tr>
            </tbody>
          </table>
        </SectionCard>
      </div>

      {detail ? (
        <div ref={detailRef} className="df-mb-16">
          <SectionCard
            title="回测详情"
            sub={`${detail.id || '—'} · ${shortDate(detail.period?.start)} ~ ${shortDate(
              detail.period?.end
            )} · 打分 ${detail.score_version || '—'}`}
            extra={
              <Button size="small" onClick={() => setDetail(null)}>
                收起
              </Button>
            }
          >
            <div className="df-chips df-mb-16">
              {detailChips.map((c) => (
                <span className="df-chip" key={c}>
                  {c}
                </span>
              ))}
            </div>

            {warnings.length ? (
              <div className="df-warn-box df-mb-16">
                <div className="df-warn-title">引擎自检告警（{warnings.length}）</div>
                <ul>
                  {warnings.map((w) => (
                    <li key={w}>{w}</li>
                  ))}
                </ul>
              </div>
            ) : null}

            <div className="df-grid-4 df-mb-16">
              {metricCards.map((m) => (
                <StatCard key={m.label} label={m.label} value={m.value} hint={m.hint} tone={m.tone} />
              ))}
            </div>

            <SectionCard title="净值曲线（策略 vs 沪深300）" tight className="df-subcard df-mb-16">
              {navOption ? <EChart option={navOption} height={340} /> : <Empty description="无净值数据" />}
            </SectionCard>

            <Row gutter={[16, 16]} className="df-mb-16">
              <Col xs={24} lg={12}>
                <SectionCard title="年度收益" tight className="df-subcard" bodyClassName="df-chart-pad">
                  {yearOption ? <EChart option={yearOption} height={220} /> : <Empty description="无净值数据" />}
                </SectionCard>
              </Col>
              <Col xs={24} lg={12}>
                <SectionCard title="IS / OOS 对比" tight className="df-subcard">
                  <table className="df-table">
                    <thead>
                      <tr>
                        <th>指标</th>
                        <th className="df-right">全区间</th>
                        <th className="df-right">IS</th>
                        <th className="df-right">OOS</th>
                      </tr>
                    </thead>
                    <tbody>
                      {isoosRows.map((r) => (
                        <tr key={r.key}>
                          <td>{r.label}</td>
                          <td className="df-right df-mono">{r.full}</td>
                          <td className="df-right df-mono">{r.is}</td>
                          <td className={`df-right df-mono ${r.oosTone}`}>{r.oos}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </SectionCard>
              </Col>
            </Row>

            <SectionCard
              title="参数网格热力图"
              sub="颜色 = OOS 夏普；括号内为 IS 夏普，实线框为 IS 最优"
              className="df-subcard df-mb-16"
            >
              {!gridRecords.length || !gridModel ? (
                <Empty description="本次回测没有参数网格（网格默认开启 32 组；主回测太慢时会被自动跳过）" />
              ) : (
                <>
                  <div className="df-heat-grid">
                    {[true, false].map((regime) => {
                      const rows = gridRecords.filter((r) => Boolean(r.regime) === regime);
                      if (!rows.length) return null;
                      return (
                        <div className="df-heat-block" key={String(regime)}>
                          <div className="df-heat-title">大盘择时：{regime ? '开' : '关'}</div>
                          <table className="df-heat-table df-grid-heat">
                            <thead>
                              <tr>
                                <th />
                                {gridModel.rebals.map((d) => (
                                  <th key={d}>{d} 日</th>
                                ))}
                              </tr>
                            </thead>
                            <tbody>
                              {gridModel.topNs.map((n) => (
                                <tr key={n}>
                                  <th>{n} 只</th>
                                  {gridModel.rebals.map((d) => {
                                    const r = rows.find((x) => x.top_n === n && x.rebal_days === d);
                                    if (!r) {
                                      return (
                                        <td key={d} className="df-grid-cell">
                                          —
                                        </td>
                                      );
                                    }
                                    const oos = r.oos_sharpe != null ? r.oos_sharpe.toFixed(2) : '—';
                                    const is = r.is_sharpe != null ? r.is_sharpe.toFixed(2) : '—';
                                    const title =
                                      `top_n=${n} 调仓=${d} 择时=${r.regime ? '开' : '关'}\n` +
                                      `IS 夏普 ${is} / OOS 夏普 ${oos}\n` +
                                      `IS 收益 ${r.is_total_return != null ? r.is_total_return + '%' : '—'} / ` +
                                      `OOS 收益 ${r.oos_total_return != null ? r.oos_total_return + '%' : '—'}`;
                                    const isBest =
                                      gridModel.bestIs?.top_n === n && gridModel.bestIs?.rebal_days === d;
                                    return (
                                      <td
                                        key={d}
                                        className={`df-grid-cell ${isBest ? 'best' : ''}`}
                                        title={title}
                                        style={{ background: heatColor(r.oos_sharpe, gridModel.lo, gridModel.hi) }}
                                      >
                                        {oos}
                                        <span className="df-faint">({is})</span>
                                      </td>
                                    );
                                  })}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      );
                    })}
                  </div>
                  <div className="df-heat-scale">
                    <span>OOS 夏普 {gridModel.lo.toFixed(2)}</span>
                    <span
                      className="df-heat-bar"
                      style={{ background: 'linear-gradient(90deg,#2e9e6b,#f3f4f6,#d64546)' }}
                    />
                    <span>{gridModel.hi.toFixed(2)}</span>
                    <span>· 共 {gridRecords.length} 组</span>
                  </div>
                </>
              )}
            </SectionCard>

            <Row gutter={[16, 16]}>
              <Col xs={24} lg={12}>
                <SectionCard
                  title="持仓历史"
                  sub={holdings.length ? `${new Set(holdings.map((r) => r.date)).size} 个调仓日` : '—'}
                  tight
                  className="df-subcard"
                >
                  <Table<HoldingRow>
                    size="small"
                    rowKey="date"
                    pagination={false}
                    scroll={{ y: 420 }}
                    dataSource={holdingsRows}
                    locale={{ emptyText: <Empty description="无持仓记录" /> }}
                    columns={[
                      { title: '调仓日', dataIndex: 'date', render: (v: string) => <span className="df-mono">{v}</span> },
                      {
                        title: '持仓数',
                        dataIndex: 'count',
                        align: 'right',
                        render: (v: number) => <span className="df-mono">{v}</span>,
                      },
                      {
                        title: '重仓（权重）',
                        dataIndex: 'top',
                        render: (v: string) => <span className="df-small df-muted">{v}</span>,
                      },
                    ]}
                  />
                </SectionCard>
              </Col>
              <Col xs={24} lg={12}>
                <SectionCard
                  title="交易明细"
                  sub={trades.length ? `共 ${trades.length} 笔` : '—'}
                  tight
                  className="df-subcard"
                >
                  <Table<Trade>
                    size="small"
                    rowKey={(r, i) => `${r.date}-${r.code}-${r.side}-${i ?? 0}`}
                    pagination={false}
                    scroll={{ y: 420 }}
                    dataSource={shownTrades}
                    locale={{ emptyText: <Empty description="无成交" /> }}
                    columns={[
                      { title: '日期', dataIndex: 'date', render: (v: string) => <span className="df-mono">{v}</span> },
                      { title: '代码', dataIndex: 'code', render: (v: string) => <span className="df-mono">{v}</span> },
                      {
                        title: '方向',
                        dataIndex: 'side',
                        render: (v: Trade['side']) => (
                          <span className={v === 'buy' ? 'up' : 'down'}>{v === 'buy' ? '买入' : '卖出'}</span>
                        ),
                      },
                      {
                        title: '价格',
                        dataIndex: 'price',
                        align: 'right',
                        render: (v: Num) => <span className="df-mono">{fmtFixed(v, 2)}</span>,
                      },
                      {
                        title: '股数',
                        dataIndex: 'shares',
                        align: 'right',
                        render: (v: Num) => <span className="df-mono">{fmtNum(v, 0)}</span>,
                      },
                      {
                        title: '金额',
                        dataIndex: 'amount',
                        align: 'right',
                        render: (v: Num) => <span className="df-mono">{fmtNum(v, 2)}</span>,
                      },
                    ]}
                  />
                  {shownTrades.length < trades.length ? (
                    <div className="df-row" style={{ padding: 8 }}>
                      <Button size="small" onClick={() => setTradeShown(shownTrades.length + TRADE_PAGE)}>
                        显示更多交易
                      </Button>
                    </div>
                  ) : null}
                </SectionCard>
              </Col>
            </Row>
          </SectionCard>
        </div>
      ) : null}

      {compare ? (
        <div ref={compareRef} className="df-mb-16">
          <SectionCard
            title="回测对比"
            sub={`${compare.a.id} vs ${compare.b.id}`}
            extra={
              <Button size="small" onClick={() => setCompare(null)}>
                收起
              </Button>
            }
          >
            {cmpOption ? <EChart option={cmpOption} height={340} style={{ marginBottom: 16 }} /> : null}
            <table className="df-table">
              <thead>
                <tr>
                  <th>指标</th>
                  <th className="df-right">{compare.a.id}</th>
                  <th className="df-right">{compare.b.id}</th>
                </tr>
              </thead>
              <tbody>
                {compareRows.map((r) => (
                  <tr key={r.label}>
                    <td>{r.label}</td>
                    <td className="df-right df-mono">{r.a}</td>
                    <td className="df-right df-mono">{r.b}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </SectionCard>
        </div>
      ) : null}

      <SectionCard
        title="回测记录"
        sub={items.length ? `共 ${items.length} 条` : '暂无记录'}
        tight
        extra={
          selectedKeys.length ? (
            <div className="df-row">
              <span className="df-faint df-small">
                已选 {selectedKeys.length}/2{selectedKeys.length === 1 ? '，再选 1 条' : ''}
              </span>
              <Button size="small" disabled={selectedKeys.length !== 2} onClick={compareSelected}>
                对比所选
              </Button>
            </div>
          ) : null
        }
      >
        <Table<BacktestSummary>
          size="small"
          rowKey="id"
          loading={loading}
          columns={columns}
          dataSource={items}
          pagination={false}
          scroll={{ y: 520, x: 1000 }}
          locale={{ emptyText: <Empty description="尚无回测记录，填好上方参数点「运行回测」" /> }}
          rowSelection={{
            selectedRowKeys: selectedKeys,
            columnWidth: 38,
            onChange: (keys) => {
              const next = keys.map(String);
              setSelectedKeys(next.length > 2 ? next.slice(-2) : next);
            },
          }}
          onRow={(row) => ({
            onClick: (e) => {
              if (e.target instanceof Element && e.target.closest('.ant-table-selection-column')) return;
              openDetail(row.id);
            },
            style: { cursor: 'pointer' },
          })}
        />
      </SectionCard>
    </div>
  );
}
