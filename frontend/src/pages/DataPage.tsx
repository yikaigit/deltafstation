import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { App as AntApp, Button, Empty, Input, Select, Table } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { ReloadOutlined } from '@ant-design/icons';
import { get, post } from '../api';
import type { Coverage, DataStatus, DatasetInfo, Job, JobList, SymbolRow } from '../types';
import { DataChip, PageHeader, SectionCard, StatCard } from '../components/common';
import { DATASET_LABEL, fmtNum, fmtPct, shortDate } from '../utils';

type CoverSort = 'default' | 'code' | 'gap';

const JOB_STATUS_CLASS: Record<string, string> = {
  pending: 'muted',
  running: 'buy',
  success: 'ok',
  failed: 'sell',
  cancelled: 'muted',
};

function statusOf(row: SymbolRow): { text: string; cls: string } {
  if (!row.last_date || !row.rows) return { text: '无数据', cls: 'neutral' };
  const today = new Date();
  const last = new Date(row.last_date + 'T00:00:00');
  const lagDays = Math.round((today.getTime() - last.getTime()) / 86400000);
  if (lagDays <= 4) return { text: '最新', cls: 'strong_buy' };
  if (lagDays <= 15) return { text: `滞后 ${lagDays} 天`, cls: 'buy' };
  if (lagDays <= 60) return { text: `滞后 ${lagDays} 天`, cls: 'neutral' };
  return { text: '需更新', cls: 'sell' };
}

function coverColor(cell: number, capacity: number): string {
  if (!cell) return '#f3f4f6';
  const t = Math.max(0, Math.min(1, capacity ? cell / capacity : 0));
  const lo = [243, 244, 246];
  const hi = [46, 138, 96];
  const rgb = lo.map((l, i) => Math.round(l + (hi[i] - l) * t));
  return `rgb(${rgb.join(',')})`;
}

function datasetReady(info: DatasetInfo | undefined): boolean {
  return Boolean(info?.exists && (info.rows === undefined || info.rows > 0));
}

export default function DataPage() {
  const { message, modal } = AntApp.useApp();

  const [status, setStatus] = useState<DataStatus | null>(null);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [coverage, setCoverage] = useState<Coverage | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState('');
  const [keyword, setKeyword] = useState('');
  const [industry, setIndustry] = useState('');
  const [coverSearch, setCoverSearch] = useState('');
  const [coverSort, setCoverSort] = useState<CoverSort>('default');
  const [fillCode, setFillCode] = useState('');
  const [fillStart, setFillStart] = useState('');

  const aliveRef = useRef(true);
  const pollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      if (pollTimerRef.current) clearTimeout(pollTimerRef.current);
    };
  }, []);

  const refreshJobs = useCallback(async () => {
    const data = await get<JobList>('/api/jobs', { limit: 20 }).catch(() => ({ items: [] as Job[] }));
    if (aliveRef.current) setJobs(data.items);
  }, []);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [statusData, jobsData, coverData] = await Promise.all([
        get<DataStatus>('/api/data/status'),
        get<JobList>('/api/jobs', { limit: 20 }).catch(() => ({ items: [] as Job[] })),
        get<Coverage>('/api/data/coverage').catch(() => null),
      ]);
      if (!aliveRef.current) return;
      setStatus(statusData);
      setJobs(jobsData.items);
      setCoverage(coverData);
    } catch (err) {
      if (aliveRef.current) {
        message.error({ content: '数据状态加载失败：' + (err as Error).message, duration: 6 });
      }
    } finally {
      if (aliveRef.current) setLoading(false);
    }
  }, [message]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  // 有任务在跑时每 3 秒轮询一次任务列表
  useEffect(() => {
    if (pollTimerRef.current) clearTimeout(pollTimerRef.current);
    const active = jobs.some((j) => j.status === 'pending' || j.status === 'running');
    if (!active) return undefined;
    pollTimerRef.current = setTimeout(async () => {
      const data = await get<JobList>('/api/jobs', { limit: 20 }).catch(() => null);
      if (data && aliveRef.current) setJobs(data.items);
    }, 3000);
    return () => {
      if (pollTimerRef.current) clearTimeout(pollTimerRef.current);
    };
  }, [jobs]);

  const submitJob = async (kind: string, params: Record<string, unknown>) => {
    const res = await post<{ job_id: string }>('/api/jobs', { kind, params });
    message.success(`已创建任务 ${res.job_id}`);
    await refreshJobs();
    return res;
  };

  const triggerUpdate = async () => {
    setBusy('update');
    try {
      await submitJob('update', {});
    } catch (err) {
      message.error({ content: '创建任务失败：' + (err as Error).message, duration: 6 });
    } finally {
      setBusy('');
    }
  };

  const triggerBackfill = () => {
    modal.confirm({
      title: '全量回填',
      content: (
        <div>
          <p>全量回填会拉取沪深300 全部历史行情、复权因子、近 5 年估值与财务数据。</p>
          <p>首次运行约需 20~40 分钟（取决于网络），期间可继续使用其他页面。确认开始？</p>
        </div>
      ),
      okText: '确认开始',
      cancelText: '取消',
      onOk: async () => {
        setBusy('backfill');
        try {
          await submitJob('backfill', { start: '2008-01-01', valuation_years: 5 });
        } catch (err) {
          message.error({ content: '创建任务失败：' + (err as Error).message, duration: 6 });
        } finally {
          setBusy('');
        }
      },
    });
  };

  const fillOne = async () => {
    const code = fillCode.trim();
    if (!code) {
      message.error({ content: '请先填写标的代码，如 sh.600000', duration: 5 });
      return;
    }
    setBusy('fill');
    try {
      const payload: { code: string; start?: string } = { code };
      if (fillStart) payload.start = fillStart;
      const res = await post<{ job_id: string }>('/api/data/fill', payload);
      message.success('已提交补拉任务 ' + res.job_id);
      await refreshJobs();
    } catch (err) {
      message.error({ content: '补拉失败：' + (err as Error).message, duration: 6 });
    } finally {
      setBusy('');
    }
  };

  const datasets = status?.datasets ?? {};
  const symbols = status?.symbols ?? [];
  const bars = datasets.bars;
  const quality = status?.quality;
  const calendar = status?.calendar;

  const totalDatasets = Object.keys(datasets).length;
  const readyDatasets = Object.values(datasets).filter(datasetReady).length;

  const industryOptions = useMemo(() => {
    const names = Array.from(new Set(symbols.map((r) => r.industry).filter((x): x is string => Boolean(x)))).sort(
      (a, b) => a.localeCompare(b, 'zh-CN')
    );
    return names.map((n) => ({ value: n, label: n }));
  }, [symbols]);

  const filteredSymbols = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    return symbols.filter((row) => {
      if (industry && row.industry !== industry) return false;
      if (!kw) return true;
      return row.code.toLowerCase().includes(kw) || (row.name || '').toLowerCase().includes(kw);
    });
  }, [symbols, keyword, industry]);

  const symbolColumns: ColumnsType<SymbolRow> = [
    { title: '代码', dataIndex: 'code', render: (v: string) => <span className="df-mono">{v}</span> },
    { title: '名称', dataIndex: 'name', render: (v: string | null | undefined) => v || '—' },
    { title: '板块', dataIndex: 'board', render: (v: string | null | undefined) => v || '—' },
    { title: '行业', dataIndex: 'industry', render: (v: string | null | undefined) => v || '—' },
    {
      title: '起始日',
      dataIndex: 'first_date',
      render: (v: string | null | undefined) => <span className="df-mono">{shortDate(v)}</span>,
    },
    {
      title: '最新日',
      dataIndex: 'last_date',
      render: (v: string | null | undefined) => <span className="df-mono">{shortDate(v)}</span>,
    },
    {
      title: '行数',
      dataIndex: 'rows',
      align: 'right',
      render: (v: number | undefined) => <span className="df-mono">{fmtNum(v, 0)}</span>,
    },
    {
      title: '状态',
      key: 'status',
      render: (_, row) => {
        const st = statusOf(row);
        return <span className={`df-badge ${st.cls}`}>{st.text}</span>;
      },
    },
  ];

  const jobColumns: ColumnsType<Job> = [
    { title: '任务 ID', dataIndex: 'id', render: (v: string) => <span className="df-mono df-small">{v}</span> },
    { title: '类型', dataIndex: 'kind' },
    {
      title: '状态',
      dataIndex: 'status',
      render: (v: string) => <span className={`df-badge ${JOB_STATUS_CLASS[v] || 'muted'}`}>{v || '—'}</span>,
    },
    {
      title: '进度',
      dataIndex: 'progress',
      align: 'right',
      render: (v: number | null) => (v === null ? '—' : fmtPct(v * 100, 0)),
    },
    { title: '消息', dataIndex: 'message', render: (v: string | null | undefined) => <span className="df-small">{v || '—'}</span> },
    {
      title: '创建时间',
      dataIndex: 'created_at',
      render: (v: string | null | undefined) => <span className="df-mono df-small">{v || '—'}</span>,
    },
  ];

  // 覆盖矩阵
  const years = coverage?.years ?? [];
  const coverRows = useMemo(() => {
    if (!coverage || !years.length) return [];
    const kw = coverSearch.trim().toLowerCase();
    const list = coverage.symbols.filter((s) => {
      if (!kw) return true;
      return s.code.toLowerCase().includes(kw) || (s.name || '').toLowerCase().includes(kw);
    });
    const gapCount = (code: string) =>
      years.filter((y) => {
        const cell = coverage.matrix[code]?.[y] ?? 0;
        const cap = coverage.year_days[y] ?? 0;
        return cap > 0 && cell < cap * 0.95;
      }).length;
    let rows = list;
    if (coverSort === 'code') rows = rows.slice().sort((a, b) => a.code.localeCompare(b.code));
    else if (coverSort === 'gap') rows = rows.slice().sort((a, b) => gapCount(b.code) - gapCount(a.code));
    return rows.slice(0, 300);
  }, [coverage, years, coverSearch, coverSort]);

  return (
    <div>
      <PageHeader title="数据管理" desc="本地行情、估值、财务与复权因子的覆盖情况">
        <Button icon={<ReloadOutlined />} loading={loading} onClick={loadAll}>
          刷新
        </Button>
        <Button loading={busy === 'backfill'} onClick={triggerBackfill}>
          全量回填
        </Button>
        <Button type="primary" loading={busy === 'update'} onClick={triggerUpdate}>
          增量更新
        </Button>
      </PageHeader>

      <div className="df-grid-4 df-mb-16">
        <StatCard
          label="标的数量"
          value={status ? fmtNum(status.symbol_count, 0) : '—'}
          hint="沪深300 成分"
        />
        <StatCard label="行情行数" value={bars?.rows !== undefined ? fmtNum(bars.rows, 0) : '—'} hint="bars 数据集" />
        <StatCard
          label="数据区间"
          value={bars?.first_date && bars.last_date ? `${bars.first_date} ~ ${bars.last_date}` : '—'}
          hint="首末交易日"
          valueStyle={{ fontSize: 16 }}
        />
        <StatCard
          label="数据集就绪"
          value={totalDatasets ? `${readyDatasets} / ${totalDatasets}` : '—'}
          hint={`共 ${totalDatasets} 个数据集`}
        />
      </div>

      <SectionCard
        title="覆盖矩阵"
        sub="年份 × 标的；格内数字为该年有行情的交易日数，越绿越全"
        tight
        className="df-mb-16"
        extra={
          <div className="df-row">
            <Select<CoverSort>
              value={coverSort}
              onChange={setCoverSort}
              style={{ width: 170 }}
              options={[
                { value: 'default', label: '按覆盖天数降序' },
                { value: 'code', label: '按代码' },
                { value: 'gap', label: '按缺口数降序' },
              ]}
            />
            <Input
              value={coverSearch}
              onChange={(e) => setCoverSearch(e.target.value)}
              placeholder="只看某只标的"
              allowClear
              style={{ width: 180 }}
            />
          </div>
        }
      >
        {!coverage || !years.length ? (
          <Empty description="尚无覆盖数据" />
        ) : (
          <div className="df-table-wrap" style={{ maxHeight: 420 }}>
            <table className="df-table df-cover-table">
              <thead>
                <tr>
                  <th style={{ minWidth: 170 }}>标的</th>
                  {years.map((y) => (
                    <th key={y} className="df-right">
                      {y}
                    </th>
                  ))}
                  <th className="df-right">合计</th>
                </tr>
              </thead>
              <tbody>
                {coverRows.map((sym) => {
                  const map = coverage.matrix[sym.code] ?? {};
                  return (
                    <tr key={sym.code}>
                      <td className="df-nowrap df-small">
                        <span className="df-mono">{sym.code}</span> <span className="df-muted">{sym.name || ''}</span>
                      </td>
                      {years.map((y) => {
                        const cell = map[y] ?? 0;
                        const cap = coverage.year_days[y] ?? 0;
                        const ratio = cap ? cell / cap : 0;
                        return (
                          <td
                            key={y}
                            className="df-cover-cell"
                            style={{
                              background: coverColor(cell, cap),
                              color: cell && ratio > 0.6 ? '#fff' : undefined,
                            }}
                            title={`${sym.code} ${y}：${cell} 行 / 交易日 ${cap}`}
                          >
                            {cell || '·'}
                          </td>
                        );
                      })}
                      <td className="df-right df-mono df-small">{fmtNum(sym.total_days, 0)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>

      <SectionCard
        title="数据质量"
        sub={quality?.available ? quality.trade_date || '' : '—'}
        className="df-mb-16"
        extra={
          <Button size="small" href="/api/data/quality/export" target="_blank">
            导出校验报告
          </Button>
        }
      >
        {!quality?.available ? (
          <div className="df-faint df-small">尚未生成校验报告（回填或每日更新后自动产出）</div>
        ) : (
          <>
            <div className="df-row" style={{ justifyContent: 'space-between' }}>
              <span
                className={`df-badge ${
                  quality.degraded ? 'sell' : quality.error_symbols ? 'neutral' : 'strong_buy'
                }`}
              >
                {quality.degraded ? '已降级' : quality.error_symbols ? '有告警' : '正常'}
              </span>
              <span className="df-faint df-small">
                ERROR 占比 {((quality.error_ratio ?? 0) * 100).toFixed(2)}%（门禁 2%）
              </span>
            </div>
            <table className="df-kv df-mt-8">
              <tbody>
                <tr>
                  <th>校验标的</th>
                  <td className="df-mono">{fmtNum(quality.symbols, 0)} 只</td>
                </tr>
                <tr>
                  <th>ERROR</th>
                  <td className="df-mono">{fmtNum(quality.error_symbols ?? 0, 0)} 只</td>
                </tr>
                <tr>
                  <th>WARN</th>
                  <td className="df-mono">{fmtNum(quality.warn_symbols ?? 0, 0)} 只</td>
                </tr>
                <tr>
                  <th>报告文件</th>
                  <td className="df-mono df-small">{quality.file || '—'}</td>
                </tr>
              </tbody>
            </table>
          </>
        )}
      </SectionCard>

      <div className="df-grid-2 df-mb-16">
        <SectionCard title="单个标的补拉" sub="只补这一只的行情与复权因子">
          <div className="df-toolbar">
            <div className="df-field">
              <label>标的代码</label>
              <Input
                value={fillCode}
                onChange={(e) => setFillCode(e.target.value)}
                placeholder="如 sh.600000"
                style={{ width: 180 }}
              />
            </div>
            <div className="df-field">
              <label>起始日</label>
              <Input type="date" value={fillStart} onChange={(e) => setFillStart(e.target.value)} />
            </div>
            <Button loading={busy === 'fill'} onClick={fillOne}>
              补拉
            </Button>
          </div>
          <p className="df-faint df-small df-mt-8">
            会在后台创建 update 任务；代码需与标的表一致（sh./sz. 前缀）。
          </p>
        </SectionCard>

        <SectionCard
          title="交易日历"
          sub={calendar?.exists ? `${calendar.first_date || '—'} ~ ${calendar.last_date || '—'}` : '—'}
        >
          {!calendar?.exists ? (
            <div className="df-faint df-small">尚未建立交易日历，请执行全量回填</div>
          ) : (
            <table className="df-kv">
              <tbody>
                <tr>
                  <th>交易日</th>
                  <td className="df-mono">{fmtNum(calendar.trading_days, 0)} 天</td>
                </tr>
                <tr>
                  <th>日历行数</th>
                  <td className="df-mono">{fmtNum(calendar.rows, 0)} 行</td>
                </tr>
                <tr>
                  <th>起点</th>
                  <td className="df-mono">{calendar.first_date || '—'}</td>
                </tr>
                <tr>
                  <th>终点</th>
                  <td className="df-mono">{calendar.last_date || '—'}</td>
                </tr>
              </tbody>
            </table>
          )}
        </SectionCard>
      </div>

      <SectionCard title="数据集" sub="Parquet 数据湖" className="df-mb-16">
        <div className="df-chips">
          {Object.keys(datasets).length === 0 ? (
            <span className="df-faint df-small">尚无数据集</span>
          ) : (
            Object.entries(datasets).map(([name, info]) => {
              const label = DATASET_LABEL[name] || name;
              const ready = datasetReady(info);
              const tone = ready ? 'ok' : info.exists ? 'warn' : '';
              const rows = info.rows !== undefined ? `${fmtNum(info.rows, 0)} 行` : '未建立';
              const range = info.first_date && info.last_date ? `${info.first_date} ~ ${info.last_date}` : '';
              return (
                <DataChip
                  key={name}
                  label={label}
                  tone={tone}
                  sub={` ${rows}${range ? ` · ${range}` : ''}`}
                  title={name}
                />
              );
            })
          )}
        </div>
      </SectionCard>

      <SectionCard
        title="标的明细"
        sub={
          symbols.length
            ? filteredSymbols.length === symbols.length
              ? `共 ${symbols.length} 只`
              : `筛选 ${filteredSymbols.length} / ${symbols.length} 只`
            : '—'
        }
        tight
        className="df-mb-16"
        extra={
          <div className="df-row">
            <Input
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder="搜索代码或名称"
              allowClear
              style={{ width: 180 }}
            />
            <Select
              value={industry}
              onChange={setIndustry}
              style={{ width: 150 }}
              options={[{ value: '', label: '全部行业' }, ...industryOptions]}
            />
          </div>
        }
      >
        <Table<SymbolRow>
          size="small"
          rowKey="code"
          columns={symbolColumns}
          dataSource={filteredSymbols}
          pagination={false}
          loading={loading}
          scroll={{ y: 480, x: 880 }}
          locale={{ emptyText: <Empty description={symbols.length ? '没有匹配的标的' : '尚无标的行情'} /> }}
        />
      </SectionCard>

      <SectionCard title="任务记录" sub="最近 20 条" tight>
        <Table<Job>
          size="small"
          rowKey="id"
          columns={jobColumns}
          dataSource={jobs}
          pagination={false}
          scroll={{ y: 320, x: 760 }}
          locale={{ emptyText: <Empty description="暂无任务记录" /> }}
        />
      </SectionCard>
    </div>
  );
}
