import type { CSSProperties, ReactNode } from 'react';
import { useSyncExternalStore } from 'react';
import { getPending, subscribeLoading } from '../api';
import type { DimKey, ScoreItem } from '../types';
import { DIMS, GRADE_CLASS, JOB_STATUS } from '../utils';

export function LoadingBar() {
  const pending = useSyncExternalStore(subscribeLoading, getPending);
  return <div className={'df-loading-bar' + (pending > 0 ? ' active' : '')} />;
}

interface PageHeaderProps {
  title: string;
  desc?: string;
  children?: ReactNode;
}

export function PageHeader({ title, desc, children }: PageHeaderProps) {
  return (
    <div className="df-page-head">
      <div>
        <h1 className="df-page-title">{title}</h1>
        {desc ? <p className="df-page-desc">{desc}</p> : null}
      </div>
      {children ? <div className="df-page-actions">{children}</div> : null}
    </div>
  );
}

interface SectionCardProps {
  title?: string;
  sub?: ReactNode;
  extra?: ReactNode;
  tight?: boolean;
  className?: string;
  bodyClassName?: string;
  children?: ReactNode;
}

export function SectionCard({
  title,
  sub,
  extra,
  tight,
  className = '',
  bodyClassName = '',
  children,
}: SectionCardProps) {
  return (
    <div className={`df-card ${className}`}>
      {(title || extra) && (
        <div className="df-card-head">
          {title ? <h2 className="df-card-title">{title}</h2> : null}
          {sub ? <span className="df-card-sub">{sub}</span> : null}
          <div className="df-spacer" />
          {extra}
        </div>
      )}
      <div className={`${tight ? 'df-card-body tight' : 'df-card-body'} ${bodyClassName}`}>
        {children}
      </div>
    </div>
  );
}

interface StatCardProps {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  tone?: string;
  valueStyle?: CSSProperties;
}

export function StatCard({ label, value, hint, tone = '', valueStyle }: StatCardProps) {
  return (
    <div className="df-card df-stat">
      <div className="df-stat-label">{label}</div>
      <div className={`df-stat-value ${tone}`} style={valueStyle}>
        {value}
      </div>
      <div className="df-stat-hint">{hint}</div>
    </div>
  );
}

export function GradeTag({ grade }: { grade?: string | null }) {
  const cls = (grade && GRADE_CLASS[grade]) || 'neutral';
  return <span className={`df-badge ${cls}`}>{grade || '—'}</span>;
}

export function JobStatusTag({ status }: { status?: string | null }) {
  const cls =
    status === 'success'
      ? 'ok'
      : status === 'failed'
      ? 'sell'
      : status === 'running' || status === 'cancelling'
      ? 'buy'
      : 'muted';
  return <span className={`df-badge ${cls}`}>{(status && JOB_STATUS[status]) || status || '—'}</span>;
}

export function dimValue(item: Partial<ScoreItem>, key: DimKey): number | null {
  const raw = item[`dim_${key}`];
  if (raw === null || raw === undefined) return null;
  return Math.max(0, Math.min(100, raw));
}

export function DimBars({ item }: { item: ScoreItem }) {
  const parts = DIMS.filter(([key]) => dimValue(item, key) !== null).map(([key, label]) => {
    const value = dimValue(item, key) ?? 0;
    return (
      <span className="df-dim" key={key} title={`${label} ${value.toFixed(1)}`}>
        <i style={{ width: `${value}%` }} />
      </span>
    );
  });
  return parts.length ? <div className="df-dims">{parts}</div> : <span className="df-faint df-small">—</span>;
}

interface DataChipProps {
  label: string;
  tone?: string;
  sub?: string;
  title?: string;
}

export function DataChip({ label, tone = '', sub, title }: DataChipProps) {
  return (
    <span className={`df-chip ${tone}`} title={title}>
      <span className="df-chip-dot" />
      {label}
      {sub ? <span className="df-chip-sub">{sub}</span> : null}
    </span>
  );
}
