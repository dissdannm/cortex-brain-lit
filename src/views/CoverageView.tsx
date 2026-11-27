import { useMemo, useState } from 'react';
import type { Cortex } from '../lib/useCortex';
import { keywordBaseline } from '../lib/engine';

const HUES = ['#43dbe8', '#7dd3fc', '#8b7bff', '#c084fc', '#f472b6', '#fb7185', '#f5b567',
  '#fbbf24', '#a3e635', '#4ade9b', '#2dd4bf', '#38bdf8', '#818cf8', '#e879f9', '#fca5a5', '#fcd34d', '#5eead4'];

export default function CoverageView({ cortex, onUseInSearch }: { cortex: Cortex; onUseInSearch: (ids: string[]) => void }) {
  const { index, cov, corpus, stats } = cortex;
  const [tab, setTab] = useState<'matrix' | 'baseline' | 'blank'>('matrix');

  const l1: any[] = useMemo(() => {
    return index.roots.map((id: string, i: number) => {
      const n = index.byId.get(id);
      const count = cov.get(id) || 0;
      const kids = n.children.map((c: string) => ({
        id: c, name: index.byId.get(c).name, count: cov.get(c) || 0,
      }));
      return { id, name: n.name, count, kids, hue: HUES[i % HUES.length] };
    });
  }, [index, cov]);

  const maxL1 = Math.max(1, ...l1.map(x => x.count));
  const maxKid = Math.max(1, ...l1.flatMap((x: any) => x.kids.map((k: any) => k.count)));

  const baseline: any = useMemo(() => {
    let c = 0, l = 0;
    const rows = index.roots.map((id: string) => {
      const b = keywordBaseline(corpus, index, id);
      c += b.classified; l += b.literal;
      return { id, name: index.byId.get(id).name, ...b };
    });
    return { rows, total: { c, l, miss: c ? 1 - l / c : 0 } };
  }, [index, corpus]);

  const blanks = useMemo(() => {
    const out: any[] = [];
    for (const n of index.nodes) {
      if (n.depth > 3 || !n.terms.length) continue;
      if ((cov.get(n.id) || 0) > 0) continue;
      out.push(n);
    }
    return out;
  }, [index, cov]);

  return (
    <div className="cov-wrap">
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 10, marginBottom: 14 }}>
        {[
          ['入库文献', stats?.docs ?? 0, 'Europe PMC 真实记录'],
          ['类目节点', stats?.nodes ?? 0, '含 1297 条教材知识点'],
          ['概念节点', stats?.conceptNodes ?? 0, '挂载中英词条'],
          ['平均概念/篇', (stats?.avgConcepts ?? 0).toFixed(1), '多标签归类的平均标签数'],
        ].map(([k, v, s]) => (
          <div key={k as string} className="panel" style={{ padding: '14px 16px' }}>
            <div className="label">{k}</div>
            <div className="mono" style={{ fontSize: 26, lineHeight: 1.3, color: 'var(--txt)' }}>{v as any}</div>
            <div style={{ fontSize: 10.5, color: 'var(--txt-3)' }}>{s}</div>
          </div>
        ))}
      </div>

      <div className="panel" style={{ marginBottom: 14 }}>
        <div className="panel-hd">
          <h3>覆盖分析</h3>
          <span className="spacer" />
          <div className="seg">
            {[['matrix', '覆盖矩阵'], ['baseline', '字面检索对照'], ['blank', '零覆盖类目']].map(([k, l]) => (
              <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k as any)}>{l}</button>
            ))}
          </div>
        </div>

        {tab === 'matrix' && (
          <div style={{ padding: 14 }}>
            <div style={{ fontSize: 11.5, color: 'var(--txt-3)', marginBottom: 12 }}>
              每行一个一级类目，色块为二级主题；亮度代表本语料中该主题下的文献数（深 = 多，空心 = 0）。
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {l1.map((row: any) => (
                <div key={row.id} style={{ display: 'grid', gridTemplateColumns: '150px 1fr 46px', gap: 10, alignItems: 'center' }}>
                  <div
                    style={{ fontSize: 11.5, color: 'var(--txt-2)', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6 }}
                    onClick={() => onUseInSearch([row.id])}
                  >
                    <i style={{ width: 6, height: 6, borderRadius: '50%', background: row.hue, boxShadow: `0 0 8px ${row.hue}` }} />
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{row.name}</span>
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 3 }}>
                    {row.kids.map((k: any) => {
                      const t = k.count / maxKid;
                      const bg = k.count === 0
                        ? 'rgba(120,170,220,.05)'
                        : `color-mix(in srgb, ${row.hue} ${Math.round(18 + t * 62)}%, transparent)`;
                      return (
                        <div key={k.id} title={`${k.name} · ${k.count} 篇`}
                          onClick={() => onUseInSearch([k.id])}
                          style={{
                            width: 19, height: 19, borderRadius: 4, background: bg,
                            border: '1px solid rgba(120,170,220,.14)', cursor: 'pointer',
                            transition: 'transform .12s',
                          }}
                          onMouseEnter={e => (e.currentTarget.style.transform = 'scale(1.35)')}
                          onMouseLeave={e => (e.currentTarget.style.transform = 'none')}
                        />
                      );
                    })}
                  </div>
                  <div className="mono" style={{ fontSize: 12, textAlign: 'right', color: row.count ? 'var(--txt)' : 'var(--txt-3)' }}>
                    {row.count}
                  </div>
                </div>
              ))}
            </div>
            <div style={{ display: 'flex', gap: 16, marginTop: 16, fontSize: 10.5, color: 'var(--txt-3)' }}>
              <span>一级类目文献数（含子类，去重）</span>
              <span style={{ marginLeft: 'auto' }}>最大值 {maxL1}</span>
            </div>
          </div>
        )}

        {tab === 'baseline' && (
          <div style={{ padding: '4px 0 10px' }}>
            <div style={{ padding: '10px 16px 14px', fontSize: 11.5, color: 'var(--txt-2)', lineHeight: 1.85 }}>
              同一批文献、同一个类目，两种口径的差别：<b style={{ color: 'var(--txt)' }}>归类命中</b>是本系统把文献映射到该类目（可来自题名、摘要、MeSH、关键词任一字段，含同义词与上下位）；
              <b style={{ color: 'var(--txt)' }}>字面命中</b>只统计该类目英文词条直接出现在标题或摘要里的情况。差值即纯词面检索会漏掉的部分。
            </div>
            <table className="grid">
              <thead>
                <tr><th>一级类目</th><th style={{ textAlign: 'right' }}>归类命中</th><th style={{ textAlign: 'right' }}>字面命中</th><th style={{ textAlign: 'right' }}>漏检率</th><th>分布</th></tr>
              </thead>
              <tbody>
                {baseline.rows.map((r: any) => (
                  <tr key={r.id}>
                    <td>{r.name}</td>
                    <td className="num" style={{ textAlign: 'right' }}>{r.classified}</td>
                    <td className="num" style={{ textAlign: 'right' }}>{r.literal}</td>
                    <td className="num" style={{ textAlign: 'right', color: r.missRate > 0.15 ? 'var(--amber)' : 'var(--txt-2)' }}>
                      {(r.missRate * 100).toFixed(0)}%
                    </td>
                    <td>
                      <div style={{ display: 'flex', height: 6, borderRadius: 3, overflow: 'hidden', background: 'rgba(120,170,220,.08)', width: 160 }}>
                        <div style={{ width: `${r.classified ? (r.literal / r.classified) * 100 : 0}%`, background: 'var(--cyan)' }} />
                        <div style={{ flex: 1, background: 'rgba(245,181,103,.55)' }} />
                      </div>
                    </td>
                  </tr>
                ))}
                <tr>
                  <td style={{ color: 'var(--txt)', fontWeight: 600 }}>合计</td>
                  <td className="num" style={{ textAlign: 'right' }}>{baseline.total.c}</td>
                  <td className="num" style={{ textAlign: 'right' }}>{baseline.total.l}</td>
                  <td className="num" style={{ textAlign: 'right', color: 'var(--amber)' }}>{(baseline.total.miss * 100).toFixed(1)}%</td>
                  <td style={{ fontSize: 10.5, color: 'var(--txt-3)' }}>青色 = 字面可命中，橙色 = 仅归类可命中</td>
                </tr>
              </tbody>
            </table>
          </div>
        )}

        {tab === 'blank' && (
          <div style={{ padding: 16 }}>
            <div className="note" style={{ marginBottom: 14 }}>
              这里统计的是<b>本语料</b>（{stats?.docs} 篇）中尚无文献落点的二、三级类目，
              用于发现语料缺口与后续入库方向。<b>它不代表该方向没有研究</b> —— 结论只在当前语料范围内成立。
            </div>
            <div style={{ display: 'flex', gap: 12, marginBottom: 14 }}>
              <div><span className="mono" style={{ fontSize: 22 }}>{blanks.length}</span>
                <span style={{ fontSize: 11, color: 'var(--txt-3)', marginLeft: 6 }}>个类目在本语料中为 0</span></div>
              <div style={{ marginLeft: 'auto', fontSize: 11, color: 'var(--txt-3)' }}>
                共 {index.nodes.filter((n: any) => n.depth <= 3 && n.terms.length).length} 个可检索的二/三级类目
              </div>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, maxHeight: 420, overflowY: 'auto' }}>
              {blanks.map((n: any) => (
                <span key={n.id} className="chip" title={n.path.join(' › ')} onClick={() => onUseInSearch([n.id])}
                  style={{ cursor: 'pointer' }}>
                  {n.name}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>

      <TopNodes index={index} cov={cov} onUseInSearch={onUseInSearch} />
    </div>
  );
}

function TopNodes({ index, cov, onUseInSearch }: { index: any; cov: Map<string, number>; onUseInSearch: (ids: string[]) => void }) {
  const rows = index.nodes
    .filter((n: any) => n.depth === 3 && (cov.get(n.id) || 0) > 0)
    .map((n: any) => ({ id: n.id, name: n.name, path: n.path, count: cov.get(n.id) || 0 }))
    .sort((a: any, b: any) => b.count - a.count)
    .slice(0, 14);
  const max = Math.max(1, ...rows.map((r: any) => r.count));
  return (
    <div className="panel" style={{ marginTop: 14 }}>
      <div className="panel-hd">
        <h3>文献最集中的三级分支</h3>
        <span className="spacer" />
        <span style={{ fontSize: 10.5, color: 'var(--txt-3)' }}>点击进入该类目检索</span>
      </div>
      <div style={{ padding: '12px 16px 16px', display: 'flex', flexDirection: 'column', gap: 9 }}>
        {rows.map((r: any) => (
          <div key={r.id} style={{ display: 'grid', gridTemplateColumns: '240px 1fr 42px', gap: 12, alignItems: 'center', cursor: 'pointer' }}
            onClick={() => onUseInSearch([r.id])}>
            <div style={{ fontSize: 12, color: 'var(--txt-2)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
              title={r.path.join(' › ')}>
              {r.name}
            </div>
            <div style={{ height: 6, background: 'rgba(120,170,220,.08)', borderRadius: 3, overflow: 'hidden' }}>
              <div style={{ width: `${(r.count / max) * 100}%`, height: '100%', borderRadius: 3, background: 'linear-gradient(90deg, rgba(139,123,255,.85), rgba(67,219,232,.9))' }} />
            </div>
            <div className="mono" style={{ fontSize: 12, textAlign: 'right' }}>{r.count}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
