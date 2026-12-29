import { useEffect, useState } from 'react';
import { NavLink, Route, Routes, Navigate, useLocation } from 'react-router-dom';
import { get } from './api';
import type { Health } from './types';
import { LoadingBar } from './components/common';
import HomePage from './pages/HomePage';
import DataPage from './pages/DataPage';
import ScoresPage from './pages/ScoresPage';
import BacktestPage from './pages/BacktestPage';

const NAV = [
  { to: '/', label: '首页', end: true },
  { to: '/data', label: '数据管理' },
  { to: '/scores', label: '每日打分' },
  { to: '/backtest', label: '回测中心' },
];

export default function App() {
  const location = useLocation();
  const [health, setHealth] = useState<Health | null>(null);
  const [statusError, setStatusError] = useState(false);

  useEffect(() => {
    let alive = true;
    get<Health>('/api/health')
      .then((data) => {
        if (!alive) return;
        setHealth(data);
        setStatusError(false);
      })
      .catch(() => {
        if (alive) setStatusError(true);
      });
    return () => {
      alive = false;
    };
  }, [location.pathname]);

  const latest = health?.datasets.bars.latest_date ?? null;
  const scoreDate = health?.score.latest_date ?? null;

  let statusNode;
  if (statusError) {
    statusNode = (
      <>
        <span className="df-dot warn" />
        服务异常
      </>
    );
  } else if (!health) {
    statusNode = (
      <>
        <span className="df-dot" />
        加载中
      </>
    );
  } else if (!latest) {
    statusNode = (
      <>
        <span className="df-dot warn" />
        数据未初始化
      </>
    );
  } else {
    statusNode = (
      <>
        <span className="df-dot ok" />
        数据截至 {latest}
        {scoreDate ? ` · 打分 ${scoreDate}` : ''}
      </>
    );
  }

  return (
    <div className="df-app">
      <LoadingBar />
      <header className="df-topbar">
        <div className="df-brand">
          <span className="df-brand-name">DeltaFStation</span>
          <span className="df-brand-sub">A股量化研究站</span>
        </div>
        <nav className="df-nav">
          {NAV.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) => (isActive ? 'active' : '')}
            >
              {item.label}
            </NavLink>
          ))}
        </nav>
        <div className="df-topbar-right">
          <span>{statusNode}</span>
          <span className="df-faint">v{health?.version ?? '2.0.0'}</span>
        </div>
      </header>
      <main className="df-container">
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/data" element={<DataPage />} />
          <Route path="/scores" element={<ScoresPage />} />
          <Route path="/backtest" element={<BacktestPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </div>
  );
}
