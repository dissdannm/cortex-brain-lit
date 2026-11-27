import { useState } from 'react';
import type { Cortex } from '../lib/useCortex';
import { classifyDoc, assignmentsFrom, detectStudyType } from '../lib/engine';

type Staged = {
  raw: any;
  concepts: { id: string; score: number; node: any }[];
  study: { key: string; label: string };
  terms: { nodeId: string; term: string; field: string }[];
};

const EPMC = 'https://www.ebi.ac.uk/europepmc/webservices/rest/search';

function pickFields(it: any) {
  const mesh = (it.meshHeadingList?.meshHeading || []).map((m: any) => m.descriptorName).filter(Boolean);
  const kw = (it.keywordList?.keyword || []);
  return {
    pmid: String(it.pmid || it.id || ''),
    year: Number(it.pubYear) || null,
    journal: it.journalInfo?.journal?.title || it.journalTitle || '',
    title: (it.title || '').replace(/<[^>]+>/g, ''),
    doi: it.doi || '',
    abstract: (it.abstractText || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(),
    mesh, keywords: Array.isArray(kw) ? kw : [kw].filter(Boolean),
  };
}

export default function IngestView({ cortex }: { cortex: Cortex }) {
  const { index, addRaw } = cortex;
  const [mode, setMode] = useState<'pmid' | 'doi' | 'query'>('pmid');
  const [value, setValue] = useState('37459141');
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState(-1);
  const [err, setErr] = useState<string | null>(null);
  const [staged, setStaged] = useState<Staged[]>([]);
  const [note, setNote] = useState<string | null>(null);

  const build = (raws: any[]): Staged[] => {
    return raws.map(raw => {
      const cls: any = classifyDoc(raw, index);
      const concepts = assignmentsFrom(cls, index, { minScore: 0.9, max: 6 });
      const terms = (cls.terms as any[])
        .sort(() => 0)
        .slice(0, 40)
        .map(t => ({ nodeId: t.nodeId, term: t.term, field: t.field }));
      return { raw, concepts, study: detectStudyType(raw) as any, terms } as Staged;
    });
  };

  const run = async () => {
    setBusy(true); setErr(null); setStaged([]); setNote(null); setStep(0);
    try {
      const q = mode === 'pmid' ? `EXT_ID:${value.trim()} AND SRC:MED`
        : mode === 'doi' ? `DOI:"${value.trim()}"`
          : value.trim();
      if (!value.trim()) throw new Error('请输入检索内容');

      setStep(1);
      const url = `${EPMC}?query=${encodeURIComponent(q)}&format=json&resultType=core&pageSize=${mode === 'query' ? 10 : 5}`;
      const res = await fetch(url, { signal: AbortSignal.timeout(12000) });
      if (!res.ok) throw new Error(`Europe PMC 返回 ${res.status}`);
      const json = await res.json();
      const items = json.resultList?.result || [];
      if (!items.length) throw new Error('没有匹配记录（检查 PMID/DOI 是否正确）');

      setStep(2);
      await new Promise(r => setTimeout(r, 220));
      const list = items.map(pickFields).filter((x: any) => x.title);
      const built = build(list);

      setStep(3);
      await new Promise(r => setTimeout(r, 220));
      setStaged(built);
      setStep(4);
      setNote(`已拉取 ${built.length} 条记录，完成概念归类，可核对后写入索引。`);
    } catch (e: any) {
      const msg = String(e?.message || e);
      setErr(/abort|timeout|network|failed/i.test(msg)
        ? '请求超时或网络不可达：浏览器无法直连 Europe PMC（12 秒内无响应）'
        : msg);
      setStep(-1);
    } finally {
      setBusy(false);
    }
  };

  const commit = () => {
    if (!staged.length) return;
    addRaw(staged.map(s => s.raw));
    setNote(`已入库 ${staged.length} 条，索引已重建，可直接在「检索」与「分类星图」中使用。`);
    setStaged([]);
    setStep(5);
  };

  const demo = () => {
    // 用库内已入索引的一条真实记录演示归类流程（不伪造网络请求）
    const d = cortex.docs[0];
    if (!d) return;
    setStaged([{
      raw: { pmid: d.pmid, year: d.year, journal: d.journal, title: d.title, doi: d.doi, abstract: d.abstract, mesh: d.mesh, keywords: d.keywords || [] },
      concepts: d.concepts, study: d.study, terms: [],
    }]);
    setNote('这是库里已有的一条记录，用于在断网时展示归类结果的呈现方式（未发起网络请求）。');
  };

  const steps = ['解析标识', '拉取元数据', '概念归类', '写入索引'];

  return (
    <div className="ingest-wrap">
      <div className="ingest-grid" style={{ height: 'calc(100vh - 92px)' }}>
        <div className="panel" style={{ padding: 16, overflowY: 'auto' }}>
          <div className="label" style={{ marginBottom: 8 }}>入库通道</div>
          <div className="seg" style={{ marginBottom: 12 }}>
            {[['pmid', 'PMID'], ['doi', 'DOI'], ['query', '检索式']].map(([k, l]) => (
              <button key={k} className={mode === k ? 'on' : ''} onClick={() => { setMode(k as any); setValue(k === 'pmid' ? '37459141' : k === 'doi' ? '10.1001/jama.2023.13239' : 'TITLE_ABS:"cortical thickness" AND PUB_YEAR:[2024 TO 2026]'); }}>
                {l}
              </button>
            ))}
          </div>
          <div className="drop">
            <div style={{ fontSize: 11.5, color: 'var(--txt-3)', marginBottom: 8 }}>
              {mode === 'pmid' ? '输入 PubMed 唯一编号' : mode === 'doi' ? '输入 DOI' : '输入 Europe PMC 查询式（可批量入库，最多 10 条）'}
            </div>
            <input className="input" value={value} onChange={e => setValue(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && !busy && run()}
              placeholder={mode === 'pmid' ? '如 37459141' : mode === 'doi' ? '如 10.1001/jama.2023.13239' : 'TITLE_ABS:"glioma"'} />
            <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
              <button className="btn primary" onClick={run} disabled={busy}>
                {busy ? '处理中…' : '拉取并归类'}
              </button>
              <button className="btn" onClick={demo} disabled={busy}>用库内记录看流程</button>
            </div>
          </div>

          <div style={{ marginTop: 16 }} className="pipeline">
            {steps.map((s, i) => (
              <div key={s} className={`step${step === i ? ' on' : ''}${step > i ? ' done' : ''}`}>
                <span className="num">{step > i ? '✓' : i + 1}</span>
                <div>
                  <div style={{ color: 'var(--txt-2)' }}>{s}</div>
                  <div style={{ fontSize: 10.5, color: 'var(--txt-3)' }}>
                    {[
                      '识别 PMID / DOI / 查询式，规范化转义',
                      'Europe PMC REST · resultType=core（题名/摘要/MeSH/关键词）',
                      '词条匹配 → 类目打分 → 多标签归属 + 命中依据留痕',
                      '重建倒排与类目计数，立即可检索',
                    ][i]}
                  </div>
                </div>
              </div>
            ))}
          </div>

          {err && (
            <div className="note" style={{ marginTop: 14, background: 'rgba(255,107,129,.08)', borderColor: 'rgba(255,107,129,.3)', color: '#ffb3bf' }}>
              {err}
              <div style={{ marginTop: 6, fontSize: 11, opacity: .8 }}>
                入库需要浏览器能直连 <span className="mono">europepmc.org</span>（CORS 开放接口）。
                若当前环境受限，可改用「用库内记录看流程」核对归类呈现。
              </div>
            </div>
          )}
          {note && (
            <div className="note" style={{ marginTop: 14, background: 'rgba(74,222,155,.07)', borderColor: 'rgba(74,222,155,.25)', color: '#b6f0d3' }}>
              {note}
            </div>
          )}
        </div>

        <div className="panel" style={{ padding: 16, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', marginBottom: 10 }}>
            <div className="label">归类预览</div>
            <span style={{ marginLeft: 'auto', fontSize: 11, color: 'var(--txt-3)' }}>
              {staged.length ? `${staged.length} 条待入库` : '尚无待处理记录'}
            </span>
          </div>
          <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 12 }}>
            {!staged.length && (
              <div className="empty">
                <b>等待入库</b>
                拉取成功后会在这里显示每条文献的类目归属、<br />命中词条与字段来源。
              </div>
            )}
            {staged.map((s, i) => (
              <div key={i} style={{ borderBottom: '1px solid var(--line)', paddingBottom: 12 }}>
                <div style={{ fontSize: 13, lineHeight: 1.55, color: 'var(--txt)' }}>{s.raw.title}</div>
                <div style={{ fontSize: 11, color: 'var(--txt-3)', margin: '5px 0 8px' }}>
                  <span className="mono">{s.raw.year || '—'}</span> · {s.raw.journal} · {s.study.label}
                  {s.raw.pmid && <> · PMID {s.raw.pmid}</>}
                </div>
                {s.concepts.length === 0 && (
                  <div style={{ fontSize: 11.5, color: 'var(--amber)' }}>未匹配到类目：词表中没有可用概念，需补充词典或人工标注。</div>
                )}
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {s.concepts.map(c => (
                    <div key={c.id}>
                      <div style={{ display: 'flex', gap: 6, fontSize: 11.5 }}>
                        <span style={{ color: 'var(--violet)' }}>›</span>
                        <span style={{ color: 'var(--txt-2)' }}>{c.node.path.join(' / ')}</span>
                        <span className="mono" style={{ marginLeft: 'auto', color: 'var(--cyan)' }}>{c.score.toFixed(1)}</span>
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 3 }}>
                        {s.terms.filter(t => t.nodeId === c.id).slice(0, 4).map((t, j) => (
                          <span key={j} style={{ fontSize: 10, padding: '0 5px', borderRadius: 3, background: 'rgba(120,170,220,.10)', color: 'var(--txt-2)' }}>
                            <span className="mono" style={{ color: 'var(--amber)' }}>{t.term}</span>
                            <span style={{ color: 'var(--txt-3)' }}> · {t.field}</span>
                          </span>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
          {staged.length > 0 && (
            <button className="btn primary" style={{ marginTop: 12, justifyContent: 'center' }} onClick={commit}>
              确认入库（{staged.length} 条）
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
