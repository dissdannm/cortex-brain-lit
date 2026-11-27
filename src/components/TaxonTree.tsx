import { useMemo, useState } from 'react';
import type { TaxNode } from '../lib/useCortex';
import { countUnder } from '../lib/useCortex';

type Props = {
  index: any;
  cov: Map<string, number>;
  selected: string[];
  onToggle: (id: string) => void;
};

export default function TaxonTree({ index, cov, selected, onToggle }: Props) {
  const [open, setOpen] = useState<Set<string>>(new Set(index.roots.slice(0, 0)));
  const sel = useMemo(() => new Set(selected), [selected]);

  const toggleOpen = (id: string) => {
    setOpen(prev => {
      const n = new Set(prev);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });
  };

  const Row = ({ id, depth }: { id: string; depth: number }) => {
    const node: TaxNode = index.byId.get(id);
    if (!node) return null;
    const hasKids = node.children.length > 0;
    const isOpen = open.has(id);
    const count = countUnder(id, index, cov);
    const isSel = sel.has(id);
    return (
      <>
        <div
          className={`tree-row${isSel ? ' sel' : ''}`}
          style={{ paddingLeft: 4 + depth * 11 }}
          onClick={() => onToggle(id)}
          title={node.path.join(' › ')}
        >
          <span
            className={`tree-caret${isOpen ? ' open' : ''}`}
            onClick={(e) => { e.stopPropagation(); if (hasKids) toggleOpen(id); }}
            style={{ cursor: hasKids ? 'pointer' : 'default', opacity: hasKids ? 1 : 0 }}
          >▶</span>
          <span
            className="tree-dot"
            style={{ background: depth === 1 ? '#43dbe8' : depth === 2 ? '#8b7bff' : 'rgba(120,170,220,.5)' }}
          />
          <span className="tree-name" style={{ fontWeight: depth === 1 ? 500 : 400 }}>{node.name}</span>
          <span className={`cnt${count > 0 ? ' hot' : ''}`}>{count || '·'}</span>
        </div>
        {isOpen && hasKids && node.children.map((c: string) => <Row key={c} id={c} depth={depth + 1} />)}
      </>
    );
  };

  return (
    <div className="tree">
      {index.roots.map((id: string) => <Row key={id} id={id} depth={0} />)}
    </div>
  );
}
