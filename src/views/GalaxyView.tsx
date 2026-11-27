import { useMemo, useState } from 'react';
import Galaxy from '../components/Galaxy';
import type { Cortex } from '../lib/useCortex';
import { keywordBaseline, expandNodes } from '../lib/engine';

export default function GalaxyView({ cortex, onUseInSearch }: { cortex: Cortex; onUseInSearch: (ids: string[]) => void }) {
  const { index, cov, corpus, docs } = cortex;
  const [selected, setSelected] = useState<string | null>(null);
  const [onlyCovered, setOnlyCovered] = useState(false);
  const [deep, setDeep] = useState(4);

  const galaxyNodes = useMemo(() => {
    if (!index) return [];
    return index.nodes
      .filter((n: any) => n.depth <= deep && (!onlyCovered || (cov.get(n.id) || 0) > 0))
      .map((n: any) => ({
        id: n.id, name: n.name, depth: n.depth, parent: n.parent, path: n.path,
        count: cov.get(n.id) || 0, code: n.code,
      }));
  }, [index, cov, onlyCovered, deep]);

  const selDocs = useMemo(() => {
    if (!selected || !corpus) return [];
    const sub = expandNodes([selected], index, 'subtree');
    return docs
      .filter((d: any) => {
        for (const id of sub) if ((d.agg.get(id) || 0) > 0.6) return true;
        return false;
      })
      .sort((a: any, b: any) => (b.agg.get(selected) || 0) - (a.agg.get(selected) || 0))
      .slice(0, 6);
  }, [selected, docs, index, corpus]);

  const selNode = selected ? index.byId.get(selected) : null;
  const base = selected ? keywordBaseline(corpus, index, selected) : null;

  return (
    <div className="galaxy-wrap">
      <Galaxy
        nodes={galaxyNodes}
        selected={selected ? [selected] : []}
        docs={docs.map((d: any) => ({ id: d.id, primaryNode: d.l1, score: 0.4 }))}
        onSelect={(id) => setSelected(prev => prev === id ? null : id)}
      />

      <div className="galaxy-hud">
        <div className="hud-card hud-tl">
          <div style={{ fontSize: 10.5, letterSpacing: '.18em', color: 'var(--txt-3)', marginBottom: 6 }}>
            分类星图 · TAXONOMY GALAXY
          </div>
          {!selNode && (
            <>
              <div style={{ fontSize: 12.5, color: 'var(--txt-2)', lineHeight: 1.8 }}>
                17 个一级类目向外生长，节点亮度 = 该分支下的文献数。
                拖动旋转，滚轮缩放，点击任意节点下钻。
              </div>
              <div className="node-stat">
                <div><b>{galaxyNodes.length}</b><span>{deep === 5 ? '全部节点' : '可见节点'}</span></div>
                <div><b>{docs.length}</b><span>全库文献</span></div>
                <div><b>{(cortex.stats?.coverageRate * 100 || 0).toFixed(0)}%</b><span>概念覆盖</span></div>
              </div>
              {deep === 5 && (
                <div style={{ fontSize: 10.5, color: 'var(--txt-3)', lineHeight: 1.7, marginTop: -4 }}>
                  含 17 个一级类目下的全部 770 个可检索节点；1297 条教材知识点为末级语句，不参与匹配，故不入图。
                </div>
              )}
            </>
          )}
          {selNode && (
            <div className="node-info">
              <h3>{selNode.name}</h3>
              <div className="p">{selNode.path.slice(0, -1).join(' › ') || '根'}</div>
              <div className="node-stat">
                <div><b>{cov.get(selNode.id) || 0}</b><span>该分支文献</span></div>
                <div><b>{selNode.children.length}</b><span>直接子类</span></div>
                <div><b>L{selNode.depth}</b><span>层级</span></div>
              </div>
              {base && base.classified > 0 && (
                <div style={{ fontSize: 11, color: 'var(--txt-2)', lineHeight: 1.75, marginTop: 6 }}>
                  字面检索对照：归类 {base.classified} 篇，词面可命中 {base.literal} 篇，
                  <span style={{ color: 'var(--amber)' }}>漏检 {(base.missRate * 100).toFixed(0)}%</span>
                </div>
              )}
              <div style={{ display: 'flex', gap: 6, marginTop: 12 }}>
                <button className="btn primary" style={{ flex: 1, justifyContent: 'center' }}
                  onClick={() => onUseInSearch([selNode.id])}>
                  用该类目检索
                </button>
                <button className="btn" onClick={() => setSelected(null)}>取消</button>
              </div>
            </div>
          )}
        </div>

        <div className="hud-card hud-tr">
          <div className="seg">
            {[2, 3, 4, 5].map(d => (
              <button key={d} className={deep === d ? 'on' : ''} onClick={() => setDeep(d)}>L{d}</button>
            ))}
          </div>
          <span style={{ width: 1, background: 'var(--line)', margin: '0 2px' }} />
          <div className="seg">
            <button className={onlyCovered ? 'on' : ''} onClick={() => setOnlyCovered(v => !v)}>
              {onlyCovered ? '仅有文献' : '全部类目'}
            </button>
            <button onClick={() => (window as any).__galaxyReset?.()}>重置视角</button>
          </div>
        </div>

        {selNode && selDocs.length > 0 && (
          <div className="hud-card hud-br">
            <div style={{ fontSize: 10.5, letterSpacing: '.14em', color: 'var(--txt-3)', marginBottom: 8 }}>
              该分支下的文献
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {selDocs.map((d: any) => (
                <div key={d.id} style={{ fontSize: 11.5, lineHeight: 1.5 }}>
                  <div className="mono" style={{ color: 'var(--txt-3)', fontSize: 10 }}>
                    {d.year} · {d.journal.slice(0, 28)}
                  </div>
                  <div style={{ color: 'var(--txt-2)' }}>{d.title}</div>
                </div>
              ))}
            </div>
          </div>
        )}

      </div>
    </div>
  );
}
