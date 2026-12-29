import { useEffect, useRef } from 'react';
import type { CSSProperties } from 'react';
import * as echarts from 'echarts';
import type { EChartsOption } from 'echarts';

interface EChartProps {
  option: EChartsOption | null;
  height?: number;
  style?: CSSProperties;
  notMerge?: boolean;
}

/** ECharts 封装：自动初始化、随容器尺寸 resize、卸载时 dispose。 */
export default function EChart({ option, height = 260, style, notMerge = true }: EChartProps) {
  const ref = useRef<HTMLDivElement>(null);
  const chartRef = useRef<echarts.ECharts | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const chart = echarts.init(el);
    chartRef.current = chart;
    const ro = new ResizeObserver(() => chart.resize());
    ro.observe(el);
    return () => {
      ro.disconnect();
      chart.dispose();
      chartRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (chartRef.current && option) {
      chartRef.current.setOption(option, notMerge);
    }
  }, [option, notMerge]);

  return <div ref={ref} style={{ width: '100%', height, ...style }} />;
}
