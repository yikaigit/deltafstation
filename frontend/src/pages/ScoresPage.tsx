import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { App as AntApp, Button, Drawer, Empty, Input, Select, Spin, Table } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { ReloadOutlined } from '@ant-design/icons';
import type { EChartsOption } from 'echarts';
import { get, post } from '../api';
import type {
  FactorEval,
  FactorEvalItem,
  HistoryPoint,
  IndustryList,
  IndustryScore,
  KlineBar,
  ScoreDetail,
  ScoreItem,
  ScoreList,
  ScoreVersions,
  ScoreVersion,
} from '../types';
import { DimBars, GradeTag, PageHeader, SectionCard, StatCard, dimValue } from '../components/common';
import EChart from '../components/EChart';
import { CHART_COLORS, corrCellStyle, DIMS, fmtFixed, fmtNum, GRADES, shortDate } from '../utils';
import type { Num } from '../utils';

const EVAL_LABELS: Record<string, string> = {
  ic_mean: '|IC| ≥ 0.03',
  ic_tstat: '|t| ≥ 2',
  icir: 'ICIR ≥ 0.3',
  ic_win_rate: '胜率 ≥ 55%',
  monotonicity: '单调性 ≥ 0.6',
  long_short: '多空 ≥ 8%',
  turnover: '换手 < 60%',
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function evalCell(value: Num, digits = 3, suffix = ''): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  return value.toFixed(digits) + suffix;
}

function indicatorRows(ind: NonNullable<ScoreDetail['indicators']>): [string, string, string][] {
  const val = ind.valuation ?? {};
  const fund = ind.fundamental ?? {};
  const atr = ind.atr ?? {};
  const fixed2 = (v: Num) => (v === null || v === undefined ? '—' : v.toFixed(2));
  const pct = (v: Num) => (v === null || v === undefined ? '—' : v.toFixed(2) + '%');
  return [
    ['PE(TTM)', fixed2(val.pe_ttm), '估值'],
    ['PB(MRQ)', fixed2(val.pb_mrq), '估值'],
    ['PS(TTM)', fixed2(val.ps_ttm), '估值'],
    ['总市值', val.total_mv != null ? (val.total_mv / 1e8).toFixed(1) + ' 亿' : '—', '估值'],
    ['ROE(加权)', pct(fund.roe_wa), fund.report_date || '财务'],
    ['营收同比', pct(fund.rev_yoy), fund.report_date || '财务'],
    ['净利同比', pct(fund.profit_yoy), fund.report_date || '财务'],
    ['毛利率', pct(fund.gross_margin), fund.report_date || '财务'],
    ['股息率', pct(fund.div_yield), fund.report_date || '财务'],
    ['ATR%', pct(atr.atr_pct), '近 20 日均真实波幅'],
  ];
}

export default function ScoresPage() {
  const { message } = AntApp.useApp();

  const [versions, setVersions] = useState<ScoreVersion[]>([]);
  const [version, setVersion] = useState('');
  const [date, setDate] = useState('');
  const [items, setItems] = useState<ScoreItem[]>([]);
  const [meta, setMeta] = useState<ScoreList['meta']>({});
  const [industries, setIndustries] = useState<IndustryScore[]>([]);
  const [loading, setLoading] = useState(false);
  const [keyword, setKeyword] = useState('');
  const [industryFilter, setIndustryFilter] = useState('');
  const [gradeFilter, setGradeFilter] = useState('');

  const [evalData, setEvalData] = useState<FactorEval | null>(null);
  const [evalVersion, setEvalVersion] = useState('');
  const [evalLoading, setEvalLoading] = useState(false);
  const [evalRunning, setEvalRunning] = useState(false);
  const evalVersionRef = useRef('');

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerCode, setDrawerCode] = useState('');
  const [drawerLoading, setDrawerLoading] = useState(false);
  const [detail, setDetail] = useState<ScoreDetail | null>(null);

  const versionRef = useRef('');
  const dateRef = useRef('');
  useEffect(() => {
    versionRef.current = version;
  }, [version]);
  useEffect(() => {
    dateRef.current = date;
  }, [date]);

  const loadVersions = useCallback(async () => {
    try {
      const data = await get<ScoreVersions>('/api/score-versions');
      setVersions(data.items);
      return data.items;
    } catch {
      return [];
    }
  }, []);

  const loadScores = useCallback(
    async (q: { version?: string; date?: string } = {}) => {
      setLoading(true);
      try {
        const params: Record<string, string> = {};
        if (q.version) params.version = q.version;
        if (q.date) params.date = q.date;
        const [list, industryRes] = await Promise.all([
          get<ScoreList>('/api/scores', params),
          get<IndustryList>('/api/scores/industries', params).catch(() => ({ items: [] })),
        ]);
        setItems(list.items);
        setMeta(list.meta);
        setIndustries(industryRes.items);
        if (!q.version && list.meta.version) setVersion(list.meta.version);
        if (!q.date && list.meta.date) setDate(list.meta.date);
        if (list.note) message.info({ content: list.note, duration: 5 });
      } catch (err) {
        message.error({ content: '打分数据加载失败：' + (err as Error).message, duration: 6 });
        setItems([]);
        setMeta({});
        setIndustries([]);
      } finally {
        setLoading(false);
      }
    },
    [message]
  );

  const loadFactorEval = useCallback(async (ver?: string) => {
    setEvalLoading(true);
    try {
      let target = ver || evalVersionRef.current;
      if (!target) {
        const probe = await get<FactorEval>('/api/factors/eval', { version: '__probe__' }).catch(() => null);
        const available = probe?.available_versions ?? [];
        target = available[available.length - 1] || probe?.default_version || '';
      }
      const data = await get<FactorEval>('/api/factors/eval', target ? { version: target } : undefined);
      setEvalData(data);
      if (data.version) {
        setEvalVersion(data.version);
        evalVersionRef.current = data.version;
      }
    } catch (err) {
      setEvalData({ available: false, note: (err as Error).message });
    } finally {
      setEvalLoading(false);
    }
  }, []);

  useEffect(() => {
    (async () => {
      await loadVersions();
      await loadScores({});
      await loadFactorEval();
    })();
  }, [loadVersions, loadScores, loadFactorEval]);

  const changeVersion = (v: string) => {
    setVersion(v);
    loadScores({ version: v, date });
  };

  const changeDate = (value: string) => {
    setDate(value);
    loadScores({ version, date: value });
  };

  const runEval = async () => {
    setEvalRunning(true);
    try {
      const payload: { version?: string } = {};
      if (evalVersion) payload.version = evalVersion;
      const res = await post<{ job_id: string }>('/api/jobs', { kind: 'evaluate', params: payload });
      message.info('已提交评价任务 ' + res.job_id + '，完成后自动刷新');
      for (let i = 0; i < 60; i += 1) {
        await sleep(2000);
        const job = await get<{ status: string; message?: string }>('/api/jobs/' + encodeURIComponent(res.job_id));
        if (job.status === 'success') {
          message.success('因子评价完成');
          break;
        }
        if (job.status === 'failed') {
          message.error({ content: '因子评价失败：' + (job.message || ''), duration: 6 });
          break;
        }
      }
      await loadFactorEval(evalVersion);
    } catch (err) {
      message.error({ content: '提交失败：' + (err as Error).message, duration: 6 });
    } finally {
      setEvalRunning(false);
    }
  };

  const openDetail = async (code: string) => {
    setDrawerOpen(true);
    setDrawerCode(code);
    setDrawerLoading(true);
    setDetail(null);
    try {
      const params: Record<string, string> = {};
      if (versionRef.current) params.version = versionRef.current;
      if (dateRef.current) params.date = dateRef.current;
      const data = await get<ScoreDetail>('/api/scores/' + encodeURIComponent(code), params);
      setDetail(data);
    } catch (err) {
      setDetail({ error: (err as Error).message } as ScoreDetail & { error: string });
    } finally {
      setDrawerLoading(false);
    }
  };

  const scoreValues = useMemo(
    () => items.map((r) => r.score_pct).filter((v): v is number => typeof v === 'number' && !Number.isNaN(v)),
    [items]
  );
  const avgScore = scoreValues.length ? scoreValues.reduce((a, b) => a + b, 0) / scoreValues.length : null;
  const bullCount = items.filter((r) => r.grade === '强烈看多' || r.grade === '看多').length;
  const bearCount = items.filter((r) => r.grade === '看空' || r.grade === '强烈看空').length;

  const industryOptions = useMemo(
    () =>
      Array.from(new Set(items.map((r) => r.industry).filter((x): x is string => Boolean(x))))
        .sort((a, b) => a.localeCompare(b, 'zh-CN'))
        .map((n) => ({ value: n, label: n })),
    [items]
  );

  const filteredItems = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    return items.filter((row) => {
      if (industryFilter && row.industry !== industryFilter) return false;
      if (gradeFilter && row.grade !== gradeFilter) return false;
      if (!kw) return true;
      return row.code.toLowerCase().includes(kw) || (row.name || '').toLowerCase().includes(kw);
    });
  }, [items, keyword, industryFilter, gradeFilter]);

  const scoreColumns: ColumnsType<ScoreItem> = [
    {
      title: '#',
      width: 52,
      align: 'right',
      render: (_, __, idx) => <span className="df-mono df-faint">{idx + 1}</span>,
    },
    { title: '代码', dataIndex: 'code', render: (v: string) => <span className="df-mono">{v}</span> },
    { title: '名称', dataIndex: 'name', render: (v: string | null | undefined) => v || '—' },
    {
      title: '行业',
      dataIndex: 'industry',
      render: (v: string | null | undefined) => <span className="df-small">{v || '—'}</span>,
    },
    {
      title: '综合分',
      dataIndex: 'score_pct',
      align: 'right',
      render: (v: Num) => <span className="df-mono df-strong">{fmtFixed(v, 1)}</span>,
    },
    {
      title: '绝对分',
      dataIndex: 'score_abs',
      align: 'right',
      render: (v: Num) => <span className="df-mono df-faint">{fmtFixed(v, 1)}</span>,
    },
    { title: '评级', dataIndex: 'grade', render: (v: string | null | undefined) => <GradeTag grade={v} /> },
    { title: '维度', key: 'dims', width: 150, render: (_, row) => <DimBars item={row} /> },
  ];

  const industryColumns: ColumnsType<IndustryScore> = [
    {
      title: '行业',
      dataIndex: 'industry',
      render: (v: string | null | undefined) => <span className="df-small">{v || '—'}</span>,
    },
    {
      title: '只数',
      dataIndex: 'count',
      align: 'right',
      render: (v: Num) => <span className="df-mono">{fmtNum(v, 0)}</span>,
    },
    {
      title: '均分',
      dataIndex: 'avg_score',
      align: 'right',
      render: (v: Num) => <span className="df-mono df-strong">{fmtNum(v, 1)}</span>,
    },
    {
      title: '多头',
      key: 'bull',
      align: 'right',
      render: (_, row) => (
        <span className="df-mono">{fmtNum((row.strong_buy ?? 0) + (row.buy ?? 0), 0)}</span>
      ),
    },
  ];

  // ---- 因子评价 ----
  const evalRows = useMemo(() => {
    if (!evalData?.available) return [];
    return (evalData.items ?? []).slice().sort((a, b) => {
      if (Boolean(a.passed) !== Boolean(b.passed)) return a.passed ? -1 : 1;
      return Math.abs(b.ic_mean ?? 0) - Math.abs(a.ic_mean ?? 0);
    });
  }, [evalData]);

  const evalColumns: ColumnsType<FactorEvalItem> = [
    { title: '因子', dataIndex: 'name', render: (v: string) => <span className="df-mono">{v}</span> },
    {
      title: '维度',
      dataIndex: 'category',
      render: (v: string | undefined) => <span className="df-small df-muted">{v || '—'}</span>,
    },
    {
      title: 'IC 均值',
      dataIndex: 'ic_mean',
      align: 'right',
      render: (v: Num) => <span className={`df-mono ${(v ?? 0) >= 0 ? 'up' : 'down'}`}>{evalCell(v, 4)}</span>,
    },
    {
      title: 't 值',
      dataIndex: 'ic_tstat',
      align: 'right',
      render: (v: Num) => <span className="df-mono">{evalCell(v, 2)}</span>,
    },
    {
      title: 'ICIR',
      dataIndex: 'icir',
      align: 'right',
      render: (v: Num) => <span className="df-mono">{evalCell(v, 3)}</span>,
    },
    {
      title: 'IC 胜率',
      dataIndex: 'ic_win_rate',
      align: 'right',
      render: (v: Num) => (
        <span className="df-mono">{v == null ? '—' : (v * 100).toFixed(1) + '%'}</span>
      ),
    },
    {
      title: '单调性',
      dataIndex: 'monotonicity',
      align: 'right',
      render: (v: Num) => <span className="df-mono">{evalCell(v, 2)}</span>,
    },
    {
      title: '多空年化',
      dataIndex: 'long_short',
      align: 'right',
      render: (v: Num) => (
        <span className={`df-mono ${(v ?? 0) >= 0 ? 'up' : 'down'}`}>
          {v == null ? '—' : (v * 100).toFixed(1) + '%'}
        </span>
      ),
    },
    {
      title: '换手',
      dataIndex: 'turnover',
      align: 'right',
      render: (v: Num) => <span className="df-mono">{v == null ? '—' : (v * 100).toFixed(0) + '%'}</span>,
    },
    {
      title: '覆盖',
      dataIndex: 'coverage',
      align: 'right',
      render: (v: Num) => <span className="df-mono">{v == null ? '—' : (v * 100).toFixed(0) + '%'}</span>,
    },
    {
      title: '状态',
      key: 'passed',
      render: (_, row) =>
        row.passed ? (
          <span className="df-badge strong_buy">过线</span>
        ) : (
          <span className="df-badge warn" title={(row.failed_on ?? []).join('、')}>
            未过线
          </span>
        ),
    },
  ];

  const evalVersionOptions = useMemo(() => {
    const list = versions.map((v) => ({ value: v.version, label: v.version }));
    if (evalVersion && !list.some((o) => o.value === evalVersion)) {
      list.unshift({ value: evalVersion, label: evalVersion });
    }
    return list;
  }, [versions, evalVersion]);

  // ---- 抽屉图表配置 ----
  const latest: Partial<ScoreItem> = detail?.latest ?? {};
  const dMeta = detail?.meta ?? {};
  const drawerError = (detail as (ScoreDetail & { error?: string }) | null)?.error;

  const radarOption = useMemo<EChartsOption | null>(() => {
    const present = DIMS.filter(([key]) => dimValue(latest, key) !== null);
    if (!present.length) return null;
    return {
      tooltip: {},
      radar: {
        center: ['50%', '52%'],
        radius: '66%',
        indicator: present.map(([, label]) => ({ name: label, max: 100 })),
        axisName: { color: CHART_COLORS.text, fontSize: 11 },
        splitLine: { lineStyle: { color: CHART_COLORS.split } },
        splitArea: { areaStyle: { color: ['#ffffff', '#fafbfc'] } },
        axisLine: { lineStyle: { color: CHART_COLORS.split } },
      },
      series: [
        {
          type: 'radar',
          data: [
            {
              value: present.map(([key]) => dimValue(latest, key) ?? 0),
              name: '维度得分',
              areaStyle: { color: 'rgba(24,95,165,0.18)' },
              lineStyle: { color: CHART_COLORS.primary, width: 1.6 },
              itemStyle: { color: CHART_COLORS.primary },
            },
          ],
        },
      ],
    };
  }, [latest]);

  const klineOption = useMemo<EChartsOption | null>(() => {
    const bars: KlineBar[] = detail?.kline ?? [];
    if (!bars.length) return null;
    const c = CHART_COLORS;
    const upColor = '#d64545';
    const downColor = '#2e9e6b';
    return {
      grid: [
        { left: 48, right: 12, top: 16, height: 150 },
        { left: 48, right: 12, top: 180, height: 46 },
      ],
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'cross' },
        valueFormatter: (v) => (v == null ? '—' : Number(v).toFixed(2)),
      },
      axisPointer: { link: [{ xAxisIndex: 'all' }] },
      xAxis: [
        {
          type: 'category',
          data: bars.map((b) => b.date),
          boundaryGap: true,
          axisLine: { lineStyle: { color: c.split } },
          axisLabel: { show: false },
          axisTick: { show: false },
        },
        {
          type: 'category',
          gridIndex: 1,
          data: bars.map((b) => b.date),
          boundaryGap: true,
          axisLine: { lineStyle: { color: c.split } },
          axisLabel: { color: c.text, fontSize: 10 },
          axisTick: { show: false },
        },
      ],
      yAxis: [
        {
          scale: true,
          splitLine: { lineStyle: { color: c.split } },
          axisLabel: { color: c.text, fontSize: 11 },
        },
        {
          gridIndex: 1,
          splitNumber: 2,
          splitLine: { show: false },
          axisLabel: { show: false },
          axisLine: { show: false },
          axisTick: { show: false },
        },
      ],
      dataZoom: [{ type: 'inside', xAxisIndex: [0, 1], start: 0, end: 100 }],
      series: [
        {
          name: 'K线',
          type: 'candlestick',
          data: bars.map((b) => [b.open, b.close, b.low, b.high]),
          itemStyle: { color: upColor, color0: downColor, borderColor: upColor, borderColor0: downColor },
        },
        {
          name: '成交量',
          type: 'bar',
          xAxisIndex: 1,
          yAxisIndex: 1,
          data: bars.map((b) => ({
            value: b.volume,
            itemStyle: { color: b.close >= b.open ? 'rgba(214,69,69,0.5)' : 'rgba(46,158,107,0.5)' },
          })),
        },
      ],
    };
  }, [detail]);

  const historyOption = useMemo<EChartsOption | null>(() => {
    const history: HistoryPoint[] = detail?.history ?? [];
    if (!history.length) return null;
    return {
      grid: { left: 40, right: 16, top: 16, bottom: 28 },
      tooltip: { trigger: 'axis' },
      xAxis: {
        type: 'category',
        data: history.map((h) => h.date),
        axisLine: { lineStyle: { color: CHART_COLORS.split } },
        axisLabel: { color: CHART_COLORS.text, fontSize: 11 },
      },
      yAxis: {
        type: 'value',
        min: 0,
        max: 100,
        splitLine: { lineStyle: { color: CHART_COLORS.split } },
        axisLabel: { color: CHART_COLORS.text, fontSize: 11 },
      },
      series: [
        {
          type: 'line',
          data: history.map((h) => h.score_pct),
          showSymbol: false,
          lineStyle: { width: 1.6, color: CHART_COLORS.primary },
          areaStyle: { color: 'rgba(24,95,165,0.08)' },
        },
      ],
    };
  }, [detail]);

  const corr = evalData?.correlation;
  const evalThresholds = evalData?.thresholds ?? {};

  return (
    <div>
      <PageHeader title="每日打分" desc="横截面百分位综合评分，同日可比、跨日可追">
        <Select
          value={version || undefined}
          onChange={changeVersion}
          placeholder="打分版本"
          style={{ width: 160 }}
          options={versions.map((v) => ({ value: v.version, label: `${v.version}（${v.dates} 日）` }))}
        />
        <Input
          type="date"
          value={date}
          onChange={(e) => changeDate(e.target.value)}
          style={{ width: 150 }}
          title="交易日期"
        />
        <Button icon={<ReloadOutlined />} loading={loading} onClick={() => loadScores({ version, date })}>
          刷新
        </Button>
      </PageHeader>

      <div className="df-grid-4 df-mb-16">
        <StatCard
          label="覆盖标的"
          value={fmtNum(items.length, 0)}
          hint={meta.version ? `${meta.version}${meta.date ? ' · ' + meta.date : ''}` : '尚无打分版本'}
        />
        <StatCard label="平均分" value={avgScore === null ? '—' : fmtNum(avgScore, 1)} hint="横截面百分位均值" />
        <StatCard label="强烈看多 / 看多" value={fmtNum(bullCount, 0)} hint="评分 ≥ 90 / ≥ 70" />
        <StatCard label="看空 / 强烈看空" value={fmtNum(bearCount, 0)} hint="评分 < 30 / < 10" />
      </div>

      <div className="df-grid-2-1 df-mb-16">
        <SectionCard
          title="评分榜单"
          sub={
            items.length
              ? filteredItems.length === items.length
                ? `共 ${filteredItems.length} 只`
                : `筛选 ${filteredItems.length} / ${items.length} 只`
              : '—'
          }
          tight
          extra={
            <div className="df-row">
              <Input
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                placeholder="搜索代码或名称"
                allowClear
                style={{ width: 160 }}
              />
              <Select
                value={industryFilter}
                onChange={setIndustryFilter}
                style={{ width: 130 }}
                options={[{ value: '', label: '全部行业' }, ...industryOptions]}
              />
              <Select
                value={gradeFilter}
                onChange={setGradeFilter}
                style={{ width: 110 }}
                options={[{ value: '', label: '全部评级' }, ...GRADES.map((g) => ({ value: g, label: g }))]}
              />
            </div>
          }
        >
          <Table<ScoreItem>
            size="small"
            rowKey="code"
            columns={scoreColumns}
            dataSource={filteredItems}
            pagination={false}
            loading={loading}
            scroll={{ y: 620, x: 760 }}
            locale={{ emptyText: <Empty description={items.length ? '没有匹配的标的' : '尚无打分结果'} /> }}
            onRow={(row) => ({ onClick: () => openDetail(row.code), style: { cursor: 'pointer' } })}
          />
        </SectionCard>

        <SectionCard title="行业均分" sub="按综合分排序" tight>
          <Table<IndustryScore>
            size="small"
            rowKey={(row) => row.industry ?? ''}
            columns={industryColumns}
            dataSource={industries}
            pagination={false}
            loading={loading}
            scroll={{ y: 620 }}
            locale={{ emptyText: <Empty description="暂无行业数据" /> }}
          />
        </SectionCard>
      </div>

      <SectionCard
        title="因子评价"
        sub={
          evalData?.available
            ? `${evalData.version} · 过线 ${evalData.passed}/${evalData.count}`
            : 'IC / 分层 / 相关性'
        }
        extra={
          <div className="df-row">
            <Select
              value={evalVersion || undefined}
              onChange={(v: string) => {
                setEvalVersion(v);
                evalVersionRef.current = v;
                loadFactorEval(v);
              }}
              style={{ width: 140 }}
              options={evalVersionOptions}
              placeholder="打分版本"
            />
            <Button size="small" loading={evalRunning} onClick={runEval}>
              重新评价
            </Button>
          </div>
        }
      >
        {!evalData?.available ? (
          <Empty
            description={
              evalData?.note || '尚无因子评价报告，点右上角「重新评价」生成，或执行 scripts/evaluate.py'
            }
          />
        ) : (
          <>
            <div className="df-chips df-mb-16">
              {Object.entries(evalThresholds).map(([key]) => (
                <span className="df-chip" key={key} title="门禁阈值">
                  {EVAL_LABELS[key] || key}
                </span>
              ))}
            </div>
            <Table<FactorEvalItem>
              size="small"
              rowKey="name"
              columns={evalColumns}
              dataSource={evalRows}
              pagination={false}
              loading={evalLoading}
              scroll={{ y: 460, x: 980 }}
            />
            {corr && corr.index.length ? (
              <div className="df-mt-16">
                <h3 className="df-drawer-h3">因子相关性（IC 序列的秩相关，红正绿负）</h3>
                <div className="df-table-wrap" style={{ maxHeight: 420 }}>
                  <table className="df-table df-heat-table">
                    <thead>
                      <tr>
                        <th />
                        {corr.columns.map((n) => (
                          <th key={n}>{n}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {corr.index.map((rowName, i) => (
                        <tr key={rowName}>
                          <th className="df-corr-rowhead">{rowName}</th>
                          {corr.columns.map((_, j) => {
                            const value = corr.values[i]?.[j] ?? null;
                            return (
                              <td key={j} style={{ ...corrCellStyle(value), textAlign: 'center' }}>
                                {value === null ? '—' : value.toFixed(2)}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : null}
          </>
        )}
      </SectionCard>

      <Drawer
        title={dMeta.name ? `${drawerCode} ${dMeta.name}`.trim() : drawerCode}
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        width={600}
        destroyOnClose
      >
        {drawerLoading ? (
          <div style={{ padding: 48, textAlign: 'center' }}>
            <Spin />
          </div>
        ) : !detail ? (
          <Empty description="暂无数据" />
        ) : drawerError ? (
          <Empty description={drawerError} />
        ) : (
          <>
            <div className="df-drawer-summary">
              <div>
                <div className="df-stat-label">综合分</div>
                <div className="df-stat-value">{fmtNum(latest.score_pct, 1)}</div>
              </div>
              <div>
                <div className="df-stat-label">评级</div>
                <div style={{ marginTop: 6 }}>
                  <GradeTag grade={latest.grade} />
                </div>
              </div>
              <div>
                <div className="df-stat-label">绝对分</div>
                <div className="df-stat-value">{fmtNum(latest.score_abs, 1)}</div>
              </div>
              <div>
                <div className="df-stat-label">交易日</div>
                <div className="df-stat-value" style={{ fontSize: 16 }}>
                  {shortDate(latest.trade_date)}
                </div>
              </div>
            </div>

            <h3 className="df-drawer-h3">六维雷达</h3>
            {radarOption ? (
              <EChart option={radarOption} height={300} />
            ) : (
              <div className="df-faint df-small">该版本未输出维度得分</div>
            )}

            <h3 className="df-drawer-h3">维度得分</h3>
            <div className="df-dim-list">
              {DIMS.filter(([key]) => dimValue(latest, key) !== null).length ? (
                DIMS.filter(([key]) => dimValue(latest, key) !== null).map(([key, label]) => {
                  const value = dimValue(latest, key) ?? 0;
                  return (
                    <div className="df-dim-row" key={key}>
                      <span className="df-dim-label">{label}</span>
                      <span className="df-dim-track">
                        <i style={{ width: `${value}%` }} />
                      </span>
                      <span className="df-dim-value df-mono">{value.toFixed(1)}</span>
                    </div>
                  );
                })
              ) : (
                <div className="df-faint df-small">该版本仅输出综合分</div>
              )}
            </div>

            <h3 className="df-drawer-h3">关键指标</h3>
            <div className="df-metric-grid">
              {indicatorRows(detail.indicators ?? {}).map(([label, value, hint]) => (
                <div className="df-metric" key={label}>
                  <span className="df-metric-label">{label}</span>
                  <span className="df-metric-value" style={{ fontSize: 16 }}>
                    {value}
                  </span>
                  <span className="df-metric-hint">{hint}</span>
                </div>
              ))}
            </div>

            <h3 className="df-drawer-h3">K线（近 120 个交易日，前复权）</h3>
            {klineOption ? (
              <EChart option={klineOption} height={250} />
            ) : (
              <div className="df-faint df-small">暂无行情数据</div>
            )}

            <h3 className="df-drawer-h3">评分历史（近 250 个交易日）</h3>
            {historyOption ? (
              <EChart option={historyOption} height={200} />
            ) : (
              <div className="df-faint df-small">暂无历史</div>
            )}

            <h3 className="df-drawer-h3">基础信息</h3>
            <table className="df-kv">
              <tbody>
                <tr>
                  <th>代码</th>
                  <td className="df-mono">{drawerCode}</td>
                </tr>
                <tr>
                  <th>名称</th>
                  <td>{dMeta.name || '—'}</td>
                </tr>
                <tr>
                  <th>行业</th>
                  <td>{dMeta.industry_l1 || '—'}</td>
                </tr>
                <tr>
                  <th>板块</th>
                  <td>{dMeta.board || '—'}</td>
                </tr>
                <tr>
                  <th>上市日</th>
                  <td className="df-mono">{shortDate(dMeta.list_date)}</td>
                </tr>
                <tr>
                  <th>版本</th>
                  <td className="df-mono">{detail.version || '—'}</td>
                </tr>
              </tbody>
            </table>
          </>
        )}
      </Drawer>
    </div>
  );
}
