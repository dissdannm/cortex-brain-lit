import { useEffect, useState } from 'react';
import { useCortex } from './lib/useCortex';
import SearchView from './views/SearchView';
import GalaxyView from './views/GalaxyView';
import CoverageView from './views/CoverageView';
import IngestView from './views/IngestView';
import MethodView from './views/MethodView';

type Tab = 'search' | 'galaxy' | 'coverage' | 'ingest' | 'method';

const TABS: [Tab, string][] = [
  ['search', '检索工作台'],
  ['galaxy', '分类星图'],
  ['coverage', '覆盖分析'],
  ['ingest', '文献入库'],
  ['method', '方法说明'],
];

export default function App() {
  const cortex = useCortex();
  const [tab, setTab] = useState<Tab>('search');
  const [preset, setPreset] = useState<{ ids: string[]; k: number }>({ ids: [], k: 0 });

  const useInSearch = (ids: string[]) => {
    setPreset(p => ({ ids, k: p.k + 1 }));
    setTab('search');
  };

  useEffect(() => { document.title = 'CORTEX · 脑科文献精检'; }, []);

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark"><i /><i /><i /></span>
          <span className="brand-txt">
            <b>CORTEX</b>
            <span>脑科文献精检 · 循证流光</span>
          </span>
        </div>

        <nav className="nav">
          {TABS.map(([k, l]) => (
            <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>
          ))}
        </nav>

        <div className="topbar-right">
          <div className="stat-mini">
            <b>{cortex.stats?.docs ?? '—'}</b>
            <span>文献</span>
          </div>
          <div className="divider-v" />
          <div className="stat-mini">
            <b>{cortex.stats?.nodes ?? '—'}</b>
            <span>类目</span>
          </div>
          <div className="divider-v" />
          <div className="stat-mini">
            <b>{cortex.stats ? (cortex.stats.coverageRate * 100).toFixed(0) + '%' : '—'}</b>
            <span>概念覆盖</span>
          </div>
        </div>
      </header>

      {cortex.loading && <div className="loading">正在装载分类体系与语料…</div>}
      {cortex.error && (
        <div className="empty" style={{ marginTop: 40 }}>
          <b>数据装载失败</b>
          {cortex.error}
        </div>
      )}

      {!cortex.loading && !cortex.error && (
        <>
          {tab === 'search' && <SearchView cortex={cortex} preset={preset} />}
          {tab === 'galaxy' && <GalaxyView cortex={cortex} onUseInSearch={useInSearch} />}
          {tab === 'coverage' && <CoverageView cortex={cortex} onUseInSearch={useInSearch} />}
          {tab === 'ingest' && <IngestView cortex={cortex} />}
          {tab === 'method' && <MethodView cortex={cortex} />}
        </>
      )}
    </div>
  );
}
