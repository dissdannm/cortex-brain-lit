import { useEffect, useMemo, useState } from 'react';
import TaxonTree from '../components/TaxonTree';
import Galaxy from '../components/Galaxy';
import { search, classifyDoc, keywordBaseline } from '../lib/engine';
import type { Cortex, Doc } from '../lib/useCortex';

const STUDY_OPTS = [
  ['meta', '系统综述'], ['rct', 'RCT'], ['cohort', '队列'], ['casecontrol', '病例对照'],
  ['crosssec', '横断面'], ['case', '病例'], ['animal', '动物'], ['review', '综述'], ['model', '建模'],
];

const EXAMPLES = [
  { q: 'hippocampal', nodes: ['海马'] },
  { q: '', nodes: ['阿尔茨海默病'] },
  { q: '', nodes: ['癫痫持续状态'] },
  { q: 'deep brain stimulation', nodes: [] },
];

export default function SearchView({ cortex, preset }: { cortex: Cortex; preset?: { ids: string[]; k: number } }) {
  const { index, corpus, stats, cov } = cortex;
  const [text, setText] = useState('');
  const [nodes, setNodes] = useState<string[]>([]);
  const [yearFrom, setYearFrom] = useState<number | ''>('');
  const [yearTo, setYearTo] = useState<number | ''>('');
  const [study, setStudy] = useState<string[]>([]);
  const [minEv, setMinEv] = useState<number | ''>('');
  const [sort, setSort] = useState('relevance');
  const [selDoc, setSelDoc] = useState<Doc | null>(null);
  const [showGalaxy, setShowGalaxy] = useState(true);

  // 从星图/覆盖分析跳转过来时带入类目
  useEffect(() => {
    if (preset && preset.k > 0) {
      setNodes(preset.ids);
      setText('');
      setSelDoc(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preset?.k]);

  const nodeIdByLabel = (label: string) => {
    const hit = index.nodes.find((n: any) => n.name === label);
    return hit?.id;
  };

  const applyExample = (ex: { q: string; nodes: string[] }) => {
    setText(ex.q);
    setNodes(ex.nodes.map(nodeIdByLabel).filter(Boolean) as string[]);
  };

  const results = useMemo(() => {
    if (!corpus) return [];
    return search({
      text, nodeIds: nodes, nodeMode: 'subtree', sort,
      yearFrom: yearFrom || undefined, yearTo: yearTo || undefined,
      studyTypes: study.length ? study : undefined,
      minEvidence: minEv || undefined,
    }, corpus, index);
  }, [text, nodes, sort, yearFrom, yearTo, study, minEv, corpus, index]);

  const toggleNode = (id: string) => {
    setNodes(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);
  };

  const galaxyNodes = useMemo(() => {
    if (!index) return [];
    return index.nodes
      .filter((n: any) => n.depth <= 3)
      .map((n: any) => ({
        id: n.id, name: n.name, depth: n.depth, parent: n.parent, path: n.path,
        count: cov.get(n.id) || 0, code: n.code,
      }));
  }, [index, cov]);

  const galaxyDocs = useMemo(
    () => results.slice(0, 160).map((r: any) => ({ id: r.doc.id, primaryNode: r.nodeHit || r.doc.l1, score: r.score })),
    [results],
  );

  const ev = useMemo(() => {
    if (!selDoc || !index) return null;
    const cls: any = classifyDoc(selDoc, index);
    const byNode = new Map<string, { term: string; field: string; count: number }[]>();
    const rank: Record<string, number> = { title: 5, mesh: 4, keywords: 3, abstract: 2, journal: 1 };
    for (const t of cls.terms as any[]) {
      if (!byNode.has(t.nodeId)) byNode.set(t.nodeId, []);
      const arr = byNode.get(t.nodeId)!;
      const found = arr.find(x => x.term === t.term);
      if (found) {
        found.count++;
        if (rank[t.field] > rank[found.field]) found.field = t.field;
      } else arr.push({ term: t.term, field: t.field, count: 1 });
    }
    for (const arr of byNode.values()) arr.sort((a, b) => rank[b.field] - rank[a.field] || b.count - a.count);
    return byNode;
  }, [selDoc, index]);

  const baseCmp = useMemo(() => {
    if (!selDoc?.l1) return null;
    return keywordBaseline(corpus, index, selDoc.l1);
  }, [selDoc, corpus, index]);

  const hasFilter = text || nodes.length || study.length || yearFrom || yearTo || minEv;

  return (
    <div className="workbench">
      {/* ── 左：检索条件 ── */}
      <div className="col">
        <div className="panel filter-panel">
          <div className="panel-hd">
            <h3>检索条件</h3>
            <span className="spacer" />
            {hasFilter ? (
              <button className="btn ghost" style={{ padding: '2px 6px', fontSize: 11 }}
                onClick={() => { setText(''); setNodes([]); setStudy([]); setYearFrom(''); setYearTo(''); setMinEv(''); }}>
                重置
              </button>
            ) : null}
          </div>
          <div className="filter-body">
            <div className="field">
              <span className="label">自由词（可选）</span>
              <input className="input" value={text} onChange={e => setText(e.target.value)}
                placeholder="tau PET / hippocampal ripple" />
              <span style={{ fontSize: 10.5, color: 'var(--txt-3)' }}>
                与类目条件为“且”关系；类目内部自动包含全部子类
              </span>
            </div>

            <div className="field">
              <div style={{ display: 'flex', alignItems: 'center' }}>
                <span className="label">分类体系</span>
                <span className="spacer" style={{ marginLeft: 'auto', fontSize: 10.5, color: 'var(--txt-3)' }}>
                  {nodes.length ? `已选 ${nodes.length}` : '可多选'}
                </span>
              </div>
              {nodes.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginBottom: 4 }}>
                  {nodes.map(id => (
                    <span key={id} className="chip on">
                      {index.byId.get(id)?.name}
                      <span className="x" onClick={() => toggleNode(id)}>×</span>
                    </span>
                  ))}
                </div>
              )}
              <div style={{ maxHeight: 330, overflowY: 'auto', margin: '0 -6px', paddingRight: 4 }}>
                <TaxonTree index={index} cov={cov} selected={nodes} onToggle={toggleNode} />
              </div>
            </div>

            <div className="field">
              <span className="label">年份</span>
              <div className="field-row">
                <input className="input" type="number" placeholder="起" value={yearFrom}
                  onChange={e => setYearFrom(e.target.value ? +e.target.value : '')} />
                <input className="input" type="number" placeholder="止" value={yearTo}
                  onChange={e => setYearTo(e.target.value ? +e.target.value : '')} />
              </div>
            </div>

            <div className="field">
              <span className="label">研究类型</span>
              <div className="seg">
                {STUDY_OPTS.map(([k, label]) => (
                  <button key={k} className={study.includes(k) ? 'on' : ''}
                    onClick={() => setStudy(p => p.includes(k) ? p.filter(x => x !== k) : [...p, k])}>
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="field">
              <span className="label">证据等级上限</span>
              <div className="seg">
                {[1, 2, 3, 4].map(v => (
                  <button key={v} className={minEv === v ? 'on' : ''}
                    onClick={() => setMinEv(minEv === v ? '' : v)}>
                    ≤ {['I', 'II', 'III', 'IV'][v - 1]} 级
                  </button>
                ))}
              </div>
            </div>

            <div className="field">
              <span className="label">示例</span>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                {EXAMPLES.map((e, i) => (
                  <button key={i} className="chip" onClick={() => applyExample(e)}>
                    {e.nodes[0] || e.q}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ── 中：结果 ── */}
      <div className="col">
        <div className="panel" style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
          <div className="results-hd">
            <b>{results.length}</b>
            <span style={{ color: 'var(--txt-3)', fontSize: 11.5 }}>篇命中 / 全库 {stats?.docs ?? 0}</span>
            <span className="spacer" style={{ marginLeft: 'auto' }} />
            <div className="seg">
              {[['relevance', '相关度'], ['year', '年份'], ['evidence', '证据等级']].map(([k, l]) => (
                <button key={k} className={sort === k ? 'on' : ''} onClick={() => setSort(k)}>{l}</button>
              ))}
            </div>
            <button className="btn ghost" style={{ padding: '2px 8px', fontSize: 11 }}
              onClick={() => setShowGalaxy(v => !v)}>
              {showGalaxy ? '收起星图' : '展开星图'}
            </button>
          </div>
          {showGalaxy && (
            <div className="galaxy-slot" style={{ height: 320, flex: '0 0 320px', borderBottom: '1px solid var(--line)' }}>
              <Galaxy
                nodes={galaxyNodes}
                selected={nodes}
                docs={galaxyDocs}
                onSelect={(id) => id && toggleNode(id)}
                compact
              />
              <div style={{ position: 'absolute', right: 12, bottom: 10, fontSize: 10, color: 'var(--txt-3)', pointerEvents: 'none' }}>
                文献按主类目落点 · 点击类目可叠加筛选
              </div>
            </div>
          )}
          <div className="result-list">
            {results.length === 0 && (
              <div className="empty">
                <b>没有命中</b>
                当前条件下没有文献同时满足类目与词语约束。<br />
                可以放宽年份，或只保留类目条件。
              </div>
            )}
            {results.map((r: any, i: number) => {
              const d: Doc = r.doc;
              return (
                <div key={d.id} className={`paper fade-up${selDoc?.id === d.id ? ' sel' : ''}`}
                  style={{ animationDelay: `${Math.min(i, 12) * 18}ms` }}
                  onClick={() => setSelDoc(d)}>
                  <div className="paper-top">
                    <span className="paper-idx">{String(i + 1).padStart(2, '0')}</span>
                    <div style={{ minWidth: 0, flex: 1, paddingRight: 46 }}>
                      <div className="paper-title">{d.title}</div>
                      <div className="paper-meta">
                        <span className="mono">{d.year || '—'}</span>
                        <span className="j">{d.journal}</span>
                        <span style={{ color: 'var(--txt-3)' }}>·</span>
                        <span>{d.study.label}</span>
                        <span style={{ color: d.evidence <= 2 ? 'var(--green)' : 'var(--txt-3)' }}>
                          {['I', 'II', 'III', 'IV'][d.evidence - 1]} 级
                        </span>
                      </div>
                      <div className="paper-concepts">
                        {d.concepts.slice(0, 3).map(c => (
                          <span key={c.id} className="concept-tag" title={c.node.path.join(' › ')}>
                            {c.node.name}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>
                  <div className="paper-score">
                    {hasFilter ? (<><b>{(r.score * 100).toFixed(0)}</b><span>匹配</span></>) : (<><b style={{ fontSize: 13, color: 'var(--txt-2)' }}>{d.year}</b><span>年份</span></>)}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* ── 右：详情 ── */}
      <div className="col detail-col">
        <div className="panel detail">
          <div className="panel-hd">
            <h3>文献画像</h3>
            <span className="spacer" />
            {selDoc && <span style={{ fontSize: 10.5, color: 'var(--txt-3)' }} className="mono">PMID {selDoc.pmid}</span>}
          </div>
          {!selDoc && (
            <div className="empty" style={{ marginTop: 30 }}>
              <b>选择一篇文献</b>
              查看它在分类体系中的位置、命中依据与评分构成。
            </div>
          )}
          {selDoc && (
            <div className="detail-body">
              <h2>{selDoc.title}</h2>
              <div className="meta-row">
                <span className="mono">{selDoc.year}</span>
                <span>{selDoc.journal}</span>
                <span>{selDoc.study.label}</span>
                {selDoc.doi && <a href={`https://doi.org/${selDoc.doi}`} target="_blank" rel="noreferrer" style={{ color: 'var(--cyan)' }}>DOI ↗</a>}
                <a href={selDoc.url} target="_blank" rel="noreferrer" style={{ color: 'var(--cyan)' }}>Europe PMC ↗</a>
              </div>

              <h4>评分构成</h4>
              <div className="bars">
                {(() => {
                  const r = results.find((x: any) => x.doc.id === selDoc.id);
                  const p = r?.parts || { node: 0, text: 0, recency: 0, evid: 0 };
                  const w = hasFilter && text ? { node: 0.5, text: 0.3, recency: 0.12, evid: 0.08 }
                    : nodes.length ? { node: 0.72, text: 0, recency: 0.2, evid: 0.08 }
                      : { node: 0, text: 0.78, recency: 0.14, evid: 0.08 };
                  const rows = [
                    ['类目匹配', p.node * w.node, '#43dbe8'],
                    ['文本相关', p.text * w.text, '#8b7bff'],
                    ['时效', p.recency * w.recency, '#f5b567'],
                    ['证据等级', p.evid * w.evid, '#4ade9b'],
                  ] as const;
                  return rows.map(([label, v, c]) => (
                    <div className="bar-row" key={label}>
                      <span>{label}</span>
                      <div className="bar-track"><div className="bar-fill" style={{ width: `${Math.min(100, v * 130)}%`, background: c }} /></div>
                      <span className="bar-val">{v.toFixed(2)}</span>
                    </div>
                  ));
                })()}
              </div>

              <h4>分类归属（{selDoc.concepts.length} 个概念）</h4>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
                {selDoc.concepts.map(c => (
                  <div key={c.id}>
                    <div className="path-chain">
                      {c.node.path.map((s, i) => (
                        <span key={i}>
                          <span className="seg" style={{ color: i === c.node.path.length - 1 ? 'var(--txt)' : 'var(--txt-2)' }}>{s}</span>
                          {i < c.node.path.length - 1 && <span className="sep"> › </span>}
                        </span>
                      ))}
                      <span style={{ marginLeft: 'auto', fontFamily: 'var(--mono)', fontSize: 10.5, color: 'var(--cyan)' }}>
                        {c.score.toFixed(1)}
                      </span>
                    </div>
                    {ev?.get(c.id)?.length ? (
                      <div style={{ marginTop: 3, display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                        {ev.get(c.id)!.slice(0, 4).map((t, i) => (
                          <span key={i} style={{
                            fontSize: 10, padding: '1px 6px', borderRadius: 3,
                            background: 'rgba(120,170,220,.09)', color: 'var(--txt-2)',
                          }}>
                            <span className="mono" style={{ color: 'var(--amber)' }}>{t.term}</span>
                            <span style={{ color: 'var(--txt-3)' }}> · {fieldName(t.field)}</span>
                          </span>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>

              <h4>摘要片段</h4>
              <p className="abstract-text">{selDoc.abstract || '（本条记录未提供摘要，归类仅依据题名与主题词）'}</p>

              {selDoc.mesh.length > 0 && (
                <>
                  <h4>MeSH 主题词</h4>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                    {selDoc.mesh.map(m => <span key={m} className="chip">{m}</span>)}
                  </div>
                </>
              )}

              {baseCmp && (
                <>
                  <h4>该类目的字面检索对照</h4>
                  <div style={{ fontSize: 11.5, color: 'var(--txt-2)', lineHeight: 1.8 }}>
                    主类目 <b style={{ color: 'var(--txt)' }}>{index.byId.get(selDoc.l1!)?.name}</b> 下共归类 {baseCmp.classified} 篇；
                    若只用类目英文词在标题/摘要里做字面匹配，可命中 {baseCmp.literal} 篇，
                    <span style={{ color: 'var(--amber)' }}> 漏检 {(baseCmp.missRate * 100).toFixed(0)}%</span>。
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function fieldName(f: string) {
  return { title: '题名', abstract: '摘要', mesh: '主题词', keywords: '关键词', journal: '期刊' }[f] || f;
}
