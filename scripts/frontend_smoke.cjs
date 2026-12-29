/**
 * 前端冒烟（HTTP 级）：验证 SPA 页面、构建产物与关键接口可用。
 *
 * 运行：node scripts/frontend_smoke.cjs [baseUrl] [--data]
 *   --data  额外断言接口确实返回了数据（要求已完成回填/打分/回测）
 *
 * 前端页面交互（表格、抽屉、图表）由 React 组件保证，这里只做部署级冒烟。
 */
const BASE = process.argv[2] || 'http://127.0.0.1:5000';
const CHECK_DATA = process.argv.includes('--data');

let failed = 0;

async function check(name, fn) {
  try {
    const detail = await fn();
    console.log(`PASS  ${name}${detail ? '  ' + detail : ''}`);
  } catch (err) {
    failed += 1;
    console.log(`FAIL  ${name}  ${err.message}`);
  }
}

async function api(path) {
  const res = await fetch(BASE + path);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const payload = await res.json();
  if (!payload.ok) throw new Error((payload.error && payload.error.message) || 'not ok');
  return payload.data;
}

async function main() {
  const PAGES = ['/', '/data', '/scores', '/backtest'];
  for (const path of PAGES) {
    await check(`页面 ${path}`, async () => {
      const res = await fetch(BASE + path);
      const html = await res.text();
      if (res.status !== 200) throw new Error(`HTTP ${res.status}`);
      if (!/<html/i.test(html) || !html.includes('DeltaFStation')) throw new Error('返回的不是应用页面');
      return 'ok';
    });
  }

  let indexHtml = '';
  try {
    indexHtml = await (await fetch(BASE + '/')).text();
  } catch (err) {
    console.log(`FAIL  读取首页失败：${err.message}`);
    process.exit(1);
  }
  const assets = [...indexHtml.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]);
  if (!assets.length) {
    failed += 1;
    console.log('FAIL  首页未引用 /assets 资源（前端可能未构建，执行 df build）');
  }
  for (const url of assets) {
    await check(`资源 ${url}`, async () => {
      const res = await fetch(BASE + url);
      if (res.status !== 200) throw new Error(`HTTP ${res.status}`);
      const body = await res.text();
      if (body.length < 100) throw new Error('资源内容过小');
      return `${body.length} bytes`;
    });
  }

  await check('接口 /api/health', async () => {
    const data = await api('/api/health');
    return `v${data.version}`;
  });
  await check('接口 /api/data/status', async () => {
    const data = await api('/api/data/status');
    return `${data.symbol_count} 只标的`;
  });
  await check('接口 /api/scores', async () => {
    const data = await api('/api/scores');
    return `${(data.items || []).length} 条`;
  });
  await check('接口 /api/backtests', async () => {
    const data = await api('/api/backtests');
    return `${(data.items || []).length} 条`;
  });

  if (CHECK_DATA) {
    await check('数据断言：数据管理', async () => {
      const data = await api('/api/data/status');
      if ((data.symbols || []).length < 12) throw new Error(`标的仅 ${(data.symbols || []).length} 只`);
      return `${data.symbols.length} 只`;
    });
    await check('数据断言：每日打分', async () => {
      const data = await api('/api/scores');
      if ((data.items || []).length < 12) throw new Error(`榜单仅 ${(data.items || []).length} 条`);
      return `${data.items.length} 条`;
    });
    await check('数据断言：行业均分', async () => {
      const data = await api('/api/scores/industries');
      if (!(data.items || []).length) throw new Error('行业列表为空');
      return `${data.items.length} 个行业`;
    });
    await check('数据断言：回测记录', async () => {
      const data = await api('/api/backtests');
      if (!(data.items || []).length) throw new Error('没有回测记录');
      return `${data.items.length} 条`;
    });
  }

  console.log(failed ? `\nFAILED (${failed})` : '\nALL PASS');
  process.exit(failed ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
