import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { App as AntApp, Button, Checkbox, Col, Empty, Progress, Row, Table } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { ReloadOutlined, SyncOutlined } from '@ant-design/icons';
import type { EChartsOption } from 'echarts';
import { get, post } from '../api';
import type {
  CatchupStatus,
  DataStatus,
  Health,
  IndustryList,
  IndustryScore,
  Job,
  JobList,
  ScoreItem,
  ScoreList,
} from '../types';
import { DataChip, GradeTag, JobStatusTag, PageHeader, SectionCard, StatCard } from '../components/common';
import EChart from '../components/EChart';
import { CHART_COLORS, fmtNum, GRADES, heatColor, shortDate } from '../utils';

const DATASET_NAMES: Record<string, string> = {
  bars: '日线',
  valuation: '估值',
  adj_factor: '复权因子',
  fundamental: '财务',
  universe: '标的表',
  calendar: '交易日历',
};

const GAP_LABEL: Record<string, string> = { bars: '行情', index_bars: '指数', valuation: '估值' };

interface ProgressState {
  visible: boolean;
  percent: number;
  message: string;
}

export default function HomePage() {
  const navigate = useNavigate();
  const { message } = AntApp.useApp();

  const [health, setHealth] = useState<Health | null>(null);
  const [status, setStatus] = useState<DataStatus | null>(null);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [catchup, setCatchup] = useState<CatchupStatus | null>(null);
  const [scoreData, setScoreData] = useState<ScoreList | null>(null);
  const [industries, setIndustries] = useState<IndustryScore[]>([]);
  const [loading, setLoading] = useState(false);
  const [running, setRunning] = useState(false);
  const [quickLoading, setQuickLoading] = useState(false);
  const [withScore, setWithScore] = useState(true);
  const [progress, setProgress] = useState<ProgressState>({ visible: false, percent: 0, message: '' });

  const jobTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const aliveRef = useRef(true);
  const loadAllRef = useRef<(opts?: { silent?: boolean }) => Promise<void>>(async () => {});

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      if (jobTimerRef.current) clearTimeout(jobTimerRef.current);
    };
  }, []);

  const watchJob = useCallback(
    (jobId: string) => {
      setProgress({ visible: true, percent: 0, message: '' });
      if (jobTimerRef.current) clearTimeout(jobTimerRef.current);

      const tick = async () => {
        try {
          const job = await get<Job>('/api/jobs/' + encodeURIComponent(jobId));
          if (!aliveRef.current) return;
          const ratio = Math.max(0, Math.min(1, job.progress ?? 0));
          setProgress({
            visible: true,
            percent: Math.round(ratio * 100),
            message: `${job.message || ''}  ${Math.round(ratio * 100)}%`,
          });
          if (job.status === 'success' || job.status === 'failed' || job.status === 'cancelled') {
            setProgress({ visible: false, percent: 0, message: '' });
            jobTimerRef.current = null;
            await loadAllRef.current({ silent: true });
            if (job.status === 'success') {
              message.success('补齐完成：' + (job.message || ''));
            } else {
              message.error({ content: '补齐失败：' + (job.message || ''), duration: 6 });
            }
            return;
          }
          jobTimerRef.current = setTimeout(tick, 1500);
        } catch {
          jobTimerRef.current = setTimeout(tick, 3000);
        }
      };
      tick();
    },
    [message]
  );

  const loadAll = useCallback(
    async ({ silent = false }: { silent?: boolean } = {}) => {
      if (!silent) setLoading(true);
      try {
        const [healthData, statusData, jobsData, catchupData] = await Promise.all([
          get<Health>('/api/health'),
          get<DataStatus>('/api/data/status').catch(() => null),
          get<JobList>('/api/jobs', { limit: 8 }).catch(() => ({ items: [] })),
          get<CatchupStatus>('/api/catchup/status').catch(() => null),
        ]);
        if (!aliveRef.current) return;
        setHealth(healthData);
        setStatus(statusData);
        setJobs(jobsData.items);
        setCatchup(catchupData);

        const query: Record<string, string> = { date: 'latest' };
        if (healthData.score.versions.length) {
          query.version = healthData.score.versions[healthData.score.versions.length - 1];
        }
        const [scoreRes, industryRes] = await Promise.all([
          get<ScoreList>('/api/scores', query),
          get<IndustryList>('/api/scores/industries', query).catch(() => ({ items: [] })),
        ]);
        if (!aliveRef.current) return;
        setScoreData(scoreRes);
        setIndustries(industryRes.items);

        const last = catchupData?.last_run;
        if (last?.job_id && (last.status === 'pending' || last.status === 'running')) {
          watchJob(last.job_id);
        }
      } catch (err) {
        if (aliveRef.current) {
          message.error({ content: (err as Error).message, duration: 6 });
        }
      } finally {
        if (aliveRef.current) setLoading(false);
      }
    },
    [message, watchJob]
  );

  useEffect(() => {
    loadAllRef.current = loadAll;
  }, [loadAll]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const runCatchup = async () => {
    setRunning(true);
    try {
      const res = await post<{ job_id: string; already_running?: boolean; message?: string }>(
        '/api/catchup/run',
        { score: withScore }
      );
      if (res.already_running) {
        message.info(res.message || '已有一轮在跑');
      } else {
        message.success('已开始补齐：' + res.job_id);
      }
      watchJob(res.job_id);
    } catch (err) {
      message.error({ content: '提交失败：' + (err as Error).message, duration: 6 });
    } finally {
      setRunning(false);
    }
  };

  const quickUpdate = async () => {
    setQuickLoading(true);
    try {
      const res = await post<{ job_id: string }>('/api/jobs', { kind: 'update' });
      message.success('已提交数据更新任务：' + res.job_id);
      const data = await get<JobList>('/api/jobs', { limit: 8 }).catch(() => ({ items: [] }));
      setJobs(data.items);
    } catch (err) {
      message.error({ content: '提交失败：' + (err as Error).message, duration: 6 });
    } finally {
      setQuickLoading(false);
    }
  };

  const bars = health?.datasets.bars;
  const scoreMeta = scoreData?.meta ?? {};
  const scoreItems = scoreData?.items ?? [];
  const quality = status?.quality;

  const sortedItems = useMemo(
    () =>
      scoreItems
        .slice()
        .sort((a, b) => (b.score_pct ?? -Infinity) - (a.score_pct ?? -Infinity))
        .filter((r) => r.score_pct !== null && r.score_pct !== undefined),
    [scoreItems]
  );
  const topItems = sortedItems.slice(0, 10);
  const bottomItems = sortedItems.slice(-10).reverse();

  const rankColumns: ColumnsType<ScoreItem> = [
    {
      title: '#',
      width: 42,
      align: 'right',
      render: (_, __, idx) => <span className="df-mono df-faint">{idx + 1}</span>,
    },
    { title: '代码', dataIndex: 'code', render: (v: string) => <span className="df-mono">{v}</span> },
    { title: '名称', dataIndex: 'name', render: (v: string | null | undefined) => v || '—' },
    {
      title: '综合分',
      dataIndex: 'score_pct',
      align: 'right',
      render: (v: number | null | undefined) => <span className="df-mono df-strong">{fmtNum(v, 1)}</span>,
    },
    { title: '评级', dataIndex: 'grade', render: (v: string | null | undefined) => <GradeTag grade={v} /> },
  ];

  const jobColumns: ColumnsType<Job> = [
    { title: '任务', dataIndex: 'id', render: (v: string) => <span className="df-mono">{v}</span> },
    { title: '类型', dataIndex: 'kind' },
    { title: '状态', dataIndex: 'status', render: (v: string) => <JobStatusTag status={v} /> },
    {
      title: '进度',
      dataIndex: 'progress',
      align: 'right',
      render: (v: number | null) => `${Math.round((v ?? 0) * 100)}%`,
    },
    {
      title: '创建时间',
      dataIndex: 'created_at',
      render: (v: string | null | undefined) => <span className="df-small df-muted">{v || '—'}</span>,
    },
    {
      title: '完成时间',
      dataIndex: 'finished_at',
      render: (v: string | null | undefined) => <span className="df-small df-muted">{v || '—'}</span>,
    },
  ];

  const distribution = scoreMeta.distribution ?? {};
  const gradeOption = useMemo<EChartsOption>(() => {
    const order = [...GRADES];
    const color: Record<string, string> = {
      强烈看多: '#d64545',
      看多: '#e08a8a',
      中性: '#b4b2a9',
      看空: '#7fb79a',
      强烈看空: '#2e9e6b',
    };
    const values = order.map((g) => distribution[g] ?? 0);
    return {
      grid: { left: 40, right: 16, top: 16, bottom: 32 },
      xAxis: {
        type: 'category',
        data: order,
        axisLine: { lineStyle: { color: '#e5e7eb' } },
        axisLabel: { color: CHART_COLORS.text, fontSize: 12 },
      },
      yAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: CHART_COLORS.split } },
        axisLabel: { color: CHART_COLORS.axis, fontSize: 11 },
      },
      tooltip: { trigger: 'axis' },
      series: [
        {
          type: 'bar',
          data: values.map((v, i) => ({ value: v, itemStyle: { color: color[order[i]] } })),
          barWidth: 32,
          label: { show: true, position: 'top', color: CHART_COLORS.text, fontSize: 11 },
        },
      ],
    };
  }, [distribution]);

  const gap = catchup?.gap;
  const scoreInfo = catchup?.score;
  const lastRun = catchup?.last_run;

  const qualityNode = (() => {
    if (!quality?.available) {
      return { value: '—', hint: '尚未生成校验报告', tone: 'df-faint' };
    }
    if (quality.error_symbols) {
      return {
        value: `ERROR ${quality.error_symbols}`,
        hint: `WARN ${quality.warn_symbols ?? 0} / ${quality.symbols ?? 0} 只 · ${quality.trade_date ?? ''}`,
        tone: 'up',
      };
    }
    return {
      value: `WARN ${quality.warn_symbols ?? 0}`,
      hint: `ERROR 0 / ${quality.symbols ?? 0} 只 · ${quality.trade_date ?? ''}`,
      tone: '',
    };
  })();

  const versions = health?.score.versions ?? [];
  const latestVersion = versions.length ? versions[versions.length - 1] : '—';

  const heatValues = industries.map((r) => r.avg_score).filter((v): v is number => typeof v === 'number');
  const heatLo = heatValues.length ? Math.min(...heatValues) : 0;
  const heatHi = heatValues.length ? Math.max(...heatValues) : 100;

  return (
    <div>
      <PageHeader title="系统概览" desc="数据仓、打分与回测的运行状态一览">
        <Button icon={<ReloadOutlined />} loading={loading} onClick={() => loadAll()}>
          刷新
        </Button>
        <Button type="primary" onClick={() => navigate('/scores')}>
          查看今日打分
        </Button>
      </PageHeader>

      <Row gutter={[16, 16]} className="df-mb-16">
        <Col xs={24} sm={12} xl={6}>
          <StatCard
            label="数据覆盖标的"
            value={health ? fmtNum(health.universe_count, 0) : '—'}
            hint={health?.universe_count ? '标的表已建立' : '标的表尚未建立'}
          />
        </Col>
        <Col xs={24} sm={12} xl={6}>
          <StatCard
            label="行情最新交易日"
            value={bars?.latest_date || '—'}
            hint={bars?.exists ? 'bars 数据集' : '尚未回填数据'}
          />
        </Col>
        <Col xs={24} sm={12} xl={6}>
          <StatCard
            label="当前打分版本"
            value={latestVersion}
            hint={
              health?.score.latest_date
                ? '最新快照 ' + health.score.latest_date
                : versions.length
                ? '尚无快照'
                : '尚无打分版本'
            }
          />
        </Col>
        <Col xs={24} sm={12} xl={6}>
          <StatCard label="数据质量" value={qualityNode.value} hint={qualityNode.hint} tone={qualityNode.tone} />
        </Col>
      </Row>

      <SectionCard
        title="收盘后补齐"
        sub={
          catchup
            ? `回看 ${catchup.lookback_days} 个交易日，${gap?.complete ? '无缺口' : '发现缺口'}`
            : '检查数据缺口并补齐，然后打分'
        }
        className="df-mb-16"
        extra={
          catchup ? (
            gap?.calendar_stale ? (
              <span className="df-badge warn">日历过期</span>
            ) : (
              <span className={`df-badge ${gap?.complete ? 'ok' : 'warn'}`}>
                {gap?.complete ? '数据已齐' : `缺 ${gap?.days_to_fill_count ?? 0} 天`}
              </span>
            )
          ) : (
            <span className="df-badge muted">检查中</span>
          )
        }
      >
        <div className="df-row" style={{ alignItems: 'flex-start', gap: 20 }}>
          <div style={{ flex: 1, minWidth: 280 }}>
            <table className="df-kv">
              <tbody>
                <tr>
                  <th>目标交易日</th>
                  <td className="df-mono">{gap?.target || '—'}</td>
                </tr>
                <tr>
                  <th>交易日历</th>
                  <td>
                    {gap?.calendar_last ? (
                      <>
                        <span className={`df-mono ${gap.calendar_stale ? 'down' : ''}`}>
                          {gap.calendar_last}
                        </span>
                        {gap.calendar_stale ? (
                          <span className="df-faint df-small">
                            （已过期，点「补齐并打分」会自动刷新后再算目标日）
                          </span>
                        ) : (
                          <span className="df-faint df-small">（已覆盖到基准日之后）</span>
                        )}
                      </>
                    ) : (
                      '—'
                    )}
                  </td>
                </tr>
                <tr>
                  <th>数据缺口</th>
                  <td>
                    {gap?.complete ? (
                      <span className="up">{gap.note || ''}</span>
                    ) : (
                      <>
                        <span className="down">
                          {Object.entries(gap?.datasets ?? {})
                            .filter(([, g]) => g.missing_count > 0)
                            .map(([name, g]) => `${GAP_LABEL[name] || name} 缺 ${g.missing_count} 天`)
                            .join(' · ')}
                        </span>
                        <span className="df-faint df-small">
                          （{(gap?.days_to_fill ?? []).slice(0, 5).join(', ')}
                          {(gap?.days_to_fill_count ?? 0) > 5 ? ' …' : ''}）
                        </span>
                      </>
                    )}
                  </td>
                </tr>
                <tr>
                  <th>最新打分</th>
                  <td>
                    {scoreInfo?.latest_date ? (
                      <>
                        <span className="df-mono">{scoreInfo.version}</span> ·{' '}
                        <span className={`df-mono ${scoreInfo.latest_date !== gap?.target ? 'down' : ''}`}>
                          {scoreInfo.latest_date}
                        </span>
                        <span className="df-faint df-small">（{scoreInfo.dates} 个交易日）</span>
                      </>
                    ) : (
                      '尚无打分快照'
                    )}
                  </td>
                </tr>
                <tr>
                  <th>上次运行</th>
                  <td>
                    {lastRun?.job_id ? (
                      <>
                        <span
                          className={
                            lastRun.status === 'success' ? 'up' : lastRun.status === 'failed' ? 'down' : 'df-muted'
                          }
                        >
                          {lastRun.status}
                        </span>
                        <span className="df-faint df-small"> {lastRun.message || ''} </span>
                        <span className="df-faint df-small df-mono">{(lastRun.created_at || '').slice(0, 19)}</span>
                      </>
                    ) : (
                      <span className="df-faint df-small">尚未运行过</span>
                    )}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <div style={{ flex: '0 0 auto', display: 'flex', flexDirection: 'column', gap: 10, minWidth: 200 }}>
            <Button type="primary" icon={<SyncOutlined />} loading={running} onClick={runCatchup}>
              补齐并打分
            </Button>
            <Checkbox checked={withScore} onChange={(e) => setWithScore(e.target.checked)}>
              同时打分
            </Checkbox>
            <span className="df-faint df-small">baostock 通常 17:00 后才出当日数据</span>
          </div>
        </div>
        {progress.visible ? (
          <div className="df-mt-8">
            <Progress percent={progress.percent} status="active" showInfo={false} />
            <span className="df-faint df-small">{progress.message}</span>
          </div>
        ) : null}
      </SectionCard>

      <SectionCard title="快捷入口" sub="常用操作一键直达" className="df-mb-16">
        <div className="df-row">
          <Button loading={quickLoading} onClick={quickUpdate}>
            仅刷新今日行情
          </Button>
          <Button onClick={() => navigate('/scores')}>查看每日打分</Button>
          <Button onClick={() => navigate('/backtest')}>运行回测</Button>
          <Button onClick={() => navigate('/data')}>数据管理</Button>
          <span className="df-faint df-small">「补齐并打分」会按交易日历补所有缺口，通常用这个</span>
        </div>
      </SectionCard>

      <Row gutter={[16, 16]} className="df-mb-16">
        <Col xs={24} lg={12}>
          <SectionCard
            title="Top 10"
            sub={scoreMeta.date || '—'}
            tight
            extra={
              <Link className="df-small" to="/scores">
                全部榜单
              </Link>
            }
          >
            <Table<ScoreItem>
              size="small"
              rowKey="code"
              columns={rankColumns}
              dataSource={topItems}
              pagination={false}
              loading={loading}
              scroll={{ y: 380, x: 420 }}
              locale={{ emptyText: <Empty description="尚无打分数据" /> }}
              onRow={() => ({ onClick: () => navigate('/scores'), style: { cursor: 'pointer' } })}
            />
          </SectionCard>
        </Col>
        <Col xs={24} lg={12}>
          <SectionCard title="Bottom 10" sub={scoreMeta.date || '—'} tight>
            <Table<ScoreItem>
              size="small"
              rowKey="code"
              columns={rankColumns}
              dataSource={bottomItems}
              pagination={false}
              loading={loading}
              scroll={{ y: 380, x: 420 }}
              locale={{ emptyText: <Empty description="尚无打分数据" /> }}
              onRow={() => ({ onClick: () => navigate('/scores'), style: { cursor: 'pointer' } })}
            />
          </SectionCard>
        </Col>
      </Row>

      <Row gutter={[16, 16]} className="df-mb-16">
        <Col xs={24} lg={16}>
          <SectionCard title="行业平均分" sub="横截面百分位均值，红高绿低">
            {!industries.length ? (
              <Empty description="暂无行业数据" />
            ) : (
              industries.slice(0, 20).map((row, idx) => {
                const avg = row.avg_score ?? 0;
                const width = Math.max(2, Math.min(100, ((avg - heatLo) / (heatHi - heatLo || 1)) * 100));
                return (
                  <div
                    className="df-heat-row"
                    key={row.industry ?? idx}
                    title={`${row.industry ?? ''} 均分 ${avg.toFixed(2)} · ${row.count ?? 0} 只`}
                  >
                    <span className="df-small df-muted df-ellipsis">{row.industry || '—'}</span>
                    <span className="df-heat-track">
                      <i style={{ width: `${width}%`, background: heatColor(avg, heatLo, heatHi) }} />
                    </span>
                    <span className="df-small df-mono df-right">{avg.toFixed(1)}</span>
                  </div>
                );
              })
            )}
          </SectionCard>
        </Col>
        <Col xs={24} lg={8}>
          <SectionCard title="评级分布" sub={scoreMeta.date || '—'}>
            {!Object.keys(distribution).length ? (
              <Empty description="尚无打分数据" />
            ) : (
              <EChart option={gradeOption} height={260} />
            )}
          </SectionCard>
        </Col>
      </Row>

      <Row gutter={[16, 16]} className="df-mb-16">
        <Col xs={24} lg={16}>
          <SectionCard title="最近任务" sub="每日 18:00 自动更新" tight>
            <Table<Job>
              size="small"
              rowKey="id"
              columns={jobColumns}
              dataSource={jobs}
              pagination={false}
              scroll={{ y: 320, x: 600 }}
              locale={{ emptyText: <Empty description="暂无任务记录" /> }}
            />
          </SectionCard>
        </Col>
        <Col xs={24} lg={8}>
          <SectionCard title="数据集状态" sub="Parquet 数据湖">
            <div className="df-chips">
              {Object.entries(health?.datasets ?? {}).map(([key, info]) => {
                const label = DATASET_NAMES[key] || key;
                if (info.exists) {
                  return (
                    <DataChip
                      key={key}
                      label={label}
                      tone="ok"
                      sub={info.latest_date ? ` · ${shortDate(info.latest_date)}` : ''}
                    />
                  );
                }
                return <DataChip key={key} label={`${label} · 未建`} tone="miss" />;
              })}
            </div>
          </SectionCard>
        </Col>
      </Row>
    </div>
  );
}
