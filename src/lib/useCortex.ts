import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { hydrateTaxonomy, buildTermIndex, buildCorpus, corpusStats, coverage } from './engine';

export type TaxNode = {
  id: string; name: string; depth: number; parent: string | null; code: string;
  terms: string[]; path: string[]; children: string[];
};

export type Concept = { id: string; score: number; node: TaxNode };
export type Doc = {
  id: string; pmid: string; year: number | null; journal: string; title: string; doi: string;
  mesh: string[]; keywords: string[]; abstract: string; url: string;
  concepts: Concept[]; study: { key: string; label: string }; evidence: number;
  l1: string | null; agg: Map<string, number>;
};

export type Cortex = {
  loading: boolean;
  error: string | null;
  index: any;
  corpus: any;
  stats: any;
  cov: Map<string, number>;
  docs: Doc[];
  addRaw: (raws: any[]) => void;
  l1Nodes: TaxNode[];
};

export function useCortex(): Cortex {
  const [state, setState] = useState<{ loading: boolean; error: string | null; index: any; corpus: any; stats: any; cov: Map<string, number> }>({
    loading: true, error: null, index: null, corpus: null, stats: null, cov: new Map(),
  });
  const raws = useRef<any[]>([]);

  const rebuild = useCallback((taxIndex: any, list: any[]) => {
    const corpus: any = buildCorpus(list, taxIndex, { minScore: 0.9, max: 8 });
    corpus.maxYear = Math.max(...list.map(r => Number(r.year) || 0), 2024);
    const stats = corpusStats(corpus, taxIndex);
    const cov = coverage(corpus, taxIndex);
    setState({ loading: false, error: null, index: taxIndex, corpus, stats, cov });
  }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [taxRaw, corpusRaw] = await Promise.all([
          fetch('data/taxonomy.json').then(r => r.json()),
          fetch('data/corpus.json').then(r => r.json()),
        ]);
        if (!alive) return;
        const tax: any = hydrateTaxonomy(taxRaw);
        const index: any = buildTermIndex(tax);
        raws.current = corpusRaw;
        rebuild(index, corpusRaw);
      } catch (e: any) {
        if (alive) setState(s => ({ ...s, loading: false, error: String(e?.message || e) }));
      }
    })();
    return () => { alive = false; };
  }, [rebuild]);

  const addRaw = useCallback((list: any[]) => {
    if (!state.index) return;
    const seen = new Set(raws.current.map(r => r.pmid || r.doi || r.title));
    const add = list.filter(r => !seen.has(r.pmid || r.doi || r.title));
    if (!add.length) return;
    raws.current = [...add, ...raws.current];
    rebuild(state.index, raws.current);
  }, [state.index, rebuild]);

  const docs: Doc[] = state.corpus?.docs || [];
  const l1Nodes: TaxNode[] = useMemo(
    () => (state.index ? state.index.roots.map((id: string) => state.index.byId.get(id)) : []),
    [state.index],
  );

  return { ...state, docs, addRaw, l1Nodes };
}

/** 类目下文献数：coverage 已把子类证据向上聚合，因此节点计数即子树并集计数 */
export function countUnder(nodeId: string, _index: any, cov: Map<string, number>) {
  return cov.get(nodeId) || 0;
}
