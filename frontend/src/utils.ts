/* 格式化与常量 */
import type { DimKey } from './types';

export type Num = number | null | undefined;

export const CHART_COLORS = {
  axis: '#9ca3af',
  split: '#eef0f3',
  text: '#6b7280',
  primary: '#185fa5',
  up: '#d64545',
  down: '#2e9e6b',
} as const;

export const GRADES = ['强烈看多', '看多', '中性', '看空', '强烈看空'] as const;

export const GRADE_CLASS: Record<string, string> = {
  强烈看多: 'strong_buy',
  看多: 'buy',
  中性: 'neutral',
  看空: 'sell',
  强烈看空: 'strong_sell',
};

export const DIMS: ReadonlyArray<readonly [DimKey, string]> = [
  ['trend', '趋势'],
  ['momentum', '动量'],
  ['volume', '量能'],
  ['risk', '风险'],
  ['valuation', '估值'],
  ['quality', '质量'],
];

export const DATASET_LABEL: Record<string, string> = {
  bars: '日线行情',
  valuation: '估值指标',
  adj_factor: '复权因子',
  fundamental: '财务报表',
  universe: '标的清单',
  calendar: '交易日历',
};

export const JOB_STATUS: Record<string, string> = {
  pending: '等待中',
  running: '运行中',
  success: '成功',
  failed: '失败',
  partial: '部分成功',
  cancelled: '已取消',
  cancelling: '取消中',
};

export function isNum(value: Num): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export function fmtNum(value: Num, digits = 2): string {
  if (!isNum(value)) return '—';
  return value.toLocaleString('zh-CN', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

export function fmtPct(value: Num, digits = 2): string {
  return isNum(value) ? `${value.toFixed(digits)}%` : '—';
}

export function fmtFixed(value: Num, digits = 2): string {
  return isNum(value) ? value.toFixed(digits) : '—';
}

export function fmtSigned(value: Num, digits = 2): string {
  if (!isNum(value)) return '—';
  return `${value > 0 ? '+' : ''}${value.toFixed(digits)}%`;
}

export function shortDate(value: string | null | undefined): string {
  return value ? value.slice(0, 10) : '—';
}

export function toneOf(value: Num): 'up' | 'down' | 'faint' {
  if (!isNum(value)) return 'faint';
  return value >= 0 ? 'up' : 'down';
}

export function isoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function defaultDateRange(): { start: string; end: string } {
  const end = new Date();
  const start = new Date(end.getTime());
  start.setFullYear(start.getFullYear() - 5);
  return { start: isoDate(start), end: isoDate(end) };
}

export function heatColor(value: Num, lo: number, hi: number): string {
  if (!isNum(value)) return '#f3f4f6';
  const t = Math.max(0, Math.min(1, (value - lo) / (hi - lo || 1)));
  const mid = [243, 244, 246];
  const edge = t < 0.5 ? [46, 158, 107] : [214, 69, 69];
  const k = t < 0.5 ? t / 0.5 : (t - 0.5) / 0.5;
  const rgb = mid.map((m, i) => Math.round(m + (edge[i] - m) * k));
  return `rgb(${rgb.join(',')})`;
}

export function corrCellStyle(value: Num): { background: string; color?: string } {
  if (!isNum(value)) return { background: '#f3f4f6' };
  const v = Math.max(-1, Math.min(1, value));
  const intensity = Math.abs(v);
  const base = v >= 0 ? [214, 69, 69] : [46, 158, 107];
  const rgb = base.map((c) => Math.round(255 - (255 - c) * intensity));
  return {
    background: `rgb(${rgb.join(',')})`,
    ...(intensity > 0.55 ? { color: '#fff' } : {}),
  };
}
