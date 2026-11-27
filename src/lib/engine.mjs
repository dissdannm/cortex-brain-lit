/* ============================================================================
 * 脑科文献精细化检索引擎  ·  engine.mjs
 * ----------------------------------------------------------------------------
 * 设计要点（与"关键词检索"的差别都落在这里）：
 * 1) 语料入索引时先做「概念归类」：把题名/摘要/MeSH/关键词里的英文表述映射到
 *    知识树的类目节点，而不是只保留字符串。检索时可沿层级上下扩展。
 * 2) 每个命中都保留归因：命中了哪个类目、哪个词、落在哪个字段、原文片段是什么。
 * 3) 分数可拆解：类目匹配 / 文本相关 / 时效 / 影响力 / 证据等级 各自独立计分。
 * 4) 全部为确定性计算：同一输入必得同一输出，便于复核。
 * ==========================================================================*/

/* ------------------------------ 文本工具 -------------------------------- */

const STOP = new Set(("a an the of in on for and or with without to from by as at is are was were be been " +
  "this that these those we our study studies result results method methods conclusion conclusions " +
  "background objective objectives aim aims purpose here using used can may might have has had not no " +
  "than between among during after before more less most such also both all any each other into over " +
  "under about across within compared comparison group groups patient patients case cases year years " +
  "however therefore thus while although because it its their they them there these those").split(/\s+/));

export function tokenize(text) {
  if (!text) return [];
  return String(text)
    .toLowerCase()
    .replace(/[\u2018\u2019\u201c\u201d]/g, "'")
    .replace(/[^a-z0-9\u4e00-\u9fff']+/g, " ")
    .split(" ")
    .filter(Boolean);
}

/** 轻量词形归一：复数、-ing/-ed 只做保守处理，避免把 nucleus 和 nuclei 搞混的误伤 */
export function stem(t) {
  if (t.length <= 3) return t;
  if (t.endsWith("ies") && t.length > 4) return t.slice(0, -3) + "y";
  if (t.endsWith("ses") || t.endsWith("xes") || t.endsWith("ches") || t.endsWith("shes")) return t.slice(0, -2);
  if (t.endsWith("s") && !t.endsWith("ss") && !t.endsWith("us")) return t.slice(0, -1);
  return t;
}

const CJK = /[\u4e00-\u9fff]/;
export function hasCJK(s) { return CJK.test(s || ""); }

/* ------------------------------ 数据装载 -------------------------------- */

/** 把精简存储格式（n/d/p/c/t）还原成带 path/children 的完整节点 */
export function hydrateTaxonomy(raw) {
  const nodes = raw.nodes.map(n => ({
    id: n.id, name: n.n, depth: n.d, parent: n.p, code: n.c, terms: n.t || [],
    path: [], children: [],
  }));
  const byId = new Map(nodes.map(n => [n.id, n]));
  for (const n of nodes) {
    if (n.parent && byId.has(n.parent)) {
      byId.get(n.parent).children.push(n.id);
    }
    const path = [n.name];
    let cur = n;
    while (cur.parent && byId.has(cur.parent)) { cur = byId.get(cur.parent); path.unshift(cur.name); }
    n.path = path;
  }
  return { nodes, roots: raw.roots, byId };
}

export function pathOf(id, index) { return index.byId.get(id)?.path || []; }

/* ------------------------------ 索引构建 -------------------------------- */

export const FIELD_WEIGHTS = { title: 3.0, abstract: 1.0, mesh: 2.0, keywords: 1.8, journal: 0.6 };

/** 把类目树展开成可匹配的词条表 */
export function buildTermIndex(taxonomy) {
  const nodes = taxonomy.nodes;
  const byId = new Map(nodes.map(n => [n.id, n]));
  // 词条 -> 节点
  const phrases = []; // { nodeId, toks:[...], raw }
  for (const n of nodes) {
    for (const term of n.terms || []) {
      const toks = tokenize(term).map(stem);
      if (!toks.length) continue;
      if (toks.length > 5) continue; // 过长短语匹配收益低
      phrases.push({ nodeId: n.id, toks, raw: term });
    }
  }
  // 首词倒排，减少扫描量
  const byFirst = new Map();
  for (const p of phrases) {
    const k = p.toks[0];
    if (!byFirst.has(k)) byFirst.set(k, []);
    byFirst.get(k).push(p);
  }
  // 层级关系
  const children = new Map();
  for (const n of nodes) {
    if (n.parent) {
      if (!children.has(n.parent)) children.set(n.parent, []);
      children.get(n.parent).push(n.id);
    }
  }
  return { nodes, byId, phrases, byFirst, children, roots: taxonomy.roots };
}

/* ------------------------------ 单篇归因 -------------------------------- */

/**
 * 对一篇文献做概念归类。
 * @returns {{ nodeScores: Map, assignments: Array, l1: Map, matchedTerms: Array }}
 */
export function classifyDoc(doc, index) {
  const fields = {
    title: tokenize(doc.title).map(stem),
    abstract: tokenize(doc.abstract).map(stem),
    mesh: (doc.mesh || []).flatMap(m => tokenize(m).map(stem)),
    keywords: (doc.keywords || []).flatMap(m => tokenize(m).map(stem)),
    journal: tokenize(doc.journal).map(stem),
  };
  const nodeScores = new Map();   // nodeId -> score
  const matchedTerms = [];        // { nodeId, term, field, count, snippet }

  for (const [field, toks] of Object.entries(fields)) {
    if (!toks.length) continue;
    const w = FIELD_WEIGHTS[field];
    for (let i = 0; i < toks.length; i++) {
      const bucket = index.byFirst.get(toks[i]);
      if (!bucket) continue;
      for (const p of bucket) {
        let ok = true;
        for (let j = 1; j < p.toks.length; j++) {
          if (toks[i + j] !== p.toks[j]) { ok = false; break; }
        }
        if (!ok) continue;
        const gain = w * (1 + Math.log(1 + 1)); // 每次命中基础增益
        nodeScores.set(p.nodeId, (nodeScores.get(p.nodeId) || 0) + gain);
        matchedTerms.push({ nodeId: p.nodeId, term: p.raw, field, index: i });
      }
    }
  }

  // 词条去重合并，保留字段来源与次数
  const termAgg = new Map();
  for (const m of matchedTerms) {
    const k = m.nodeId + "|" + m.term + "|" + m.field;
    if (!termAgg.has(k)) termAgg.set(k, { ...m, count: 0 });
    termAgg.get(k).count++;
  }
  const terms = [...termAgg.values()];

  // 长文惩罚：以 200 词为基准做对数归一
  const len = fields.title.length + fields.abstract.length + fields.mesh.length;
  const norm = 1 / (1 + Math.log(1 + len / 200));
  for (const [k, v] of nodeScores) nodeScores.set(k, v * norm);

  // 向上聚合：父类得分 = 自身 + 0.5 × 子类聚合
  const agg = new Map(nodeScores);
  const order = [...index.nodes].sort((a, b) => b.depth - a.depth);
  for (const n of order) {
    if (!n.parent) continue;
    const v = agg.get(n.id) || 0;
    if (v > 0) agg.set(n.parent, (agg.get(n.parent) || 0) + v * 0.5);
  }

  return { nodeScores, agg, terms, norm };
}

/** 选择"归类结果"：概念承载节点按得分排序，取前若干 */
export function assignmentsFrom(cls, index, { minScore = 0.9, max = 8 } = {}) {
  const raw = [...cls.nodeScores.entries()]
    .map(([id, s]) => ({ id, score: +s.toFixed(3), node: index.byId.get(id) }))
    .filter(x => x.node && (x.node.terms || []).length && x.score >= minScore)
    .sort((a, b) => b.score - a.score);

  // 同一路径上的祖先与后代同分（同一词条挂在多个层级）时，只保留最具体的那一层
  const picked = [];
  for (const cand of raw) {
    if (picked.length >= max) break;
    let skip = false;
    for (const p of picked) {
      if (p.score >= cand.score * 0.92 && isAncestor(cand.id, p.id, index)) { skip = true; break; }
      if (cand.score >= p.score * 0.92 && isAncestor(p.id, cand.id, index)) { skip = true; break; }
    }
    if (!skip) picked.push(cand);
  }
  return picked;
}

function isAncestor(maybeAncestor, id, index) {
  let cur = index.byId.get(id);
  while (cur && cur.parent) {
    if (cur.parent === maybeAncestor) return true;
    cur = index.byId.get(cur.parent);
  }
  return false;
}

/* ------------------------------ 研究类型 -------------------------------- */

const STUDY_RULES = [
  ["meta",    /\b(meta-?analysis|systematic review|pooled analysis|network meta)\b/i],
  ["rct",     /\b(randomi[sz]ed|randomised controlled|placebo-controlled|double-blind|phase (1|2|3|i{1,3})\b|clinical trial)\b/i],
  ["cohort",  /\b(cohort|longitudinal|prospective study|follow-up study|registry)\b/i],
  ["casecontrol", /\b(case-control|case control)\b/i],
  ["crosssec",/\b(cross-sectional|cross sectional|survey)\b/i],
  ["case",    /\b(case report|case series|a case of|we report a)\b/i],
  ["animal",  /\b(mice|mouse|rat|rats|murine|zebrafish|primate|in vivo|knockout|transgenic)\b/i],
  ["review",  /\b(review|overview|perspective|consensus|guideline|recommendations?|primer|seminar)\b/i],
  ["model",   /\b(machine learning|deep learning|neural network|computational model|simulation|algorithm|classifier)\b/i],
  ["diagnostic", /\b(diagnostic accuracy|sensitivity and specificity|roc curve|auc)\b/i],
];

const STUDY_LABEL = {
  meta: "系统综述 / Meta", rct: "随机对照试验", cohort: "队列研究", casecontrol: "病例对照",
  crosssec: "横断面研究", case: "病例报告", animal: "动物/离体实验", review: "综述/共识",
  model: "计算建模", diagnostic: "诊断准确性", other: "其他",
};

export function detectStudyType(doc) {
  const text = `${doc.title || ""} ${doc.abstract || ""} ${(doc.mesh || []).slice(0, 12).join(" ")}`;
  for (const [key, re] of STUDY_RULES) if (re.test(text)) return { key, label: STUDY_LABEL[key] };
  return { key: "other", label: STUDY_LABEL.other };
}

const EVIDENCE = { meta: 1, rct: 1, cohort: 2, casecontrol: 2, crosssec: 3, diagnostic: 2, case: 4, animal: 4, model: 4, review: 2, other: 3 };
export const EVIDENCE_LABEL = { 1: "I 级", 2: "II 级", 3: "III 级", 4: "IV 级" };

/* ------------------------------ 语料装配 -------------------------------- */

export function buildCorpus(corpusRaw, index, opts = {}) {
  const docs = [];
  const termFreq = new Map(); // 供 BM25 用
  for (const raw of corpusRaw) {
    const doc = {
      id: raw.pmid ? "pmid:" + raw.pmid : "doi:" + (raw.doi || raw.title),
      pmid: raw.pmid || "",
      year: Number(raw.year) || null,
      journal: raw.journal || "",
      title: raw.title || "",
      doi: raw.doi || "",
      mesh: raw.mesh || [],
      keywords: raw.keywords || [],
      abstract: raw.abstract || "",
      url: raw.pmid ? `https://europepmc.org/article/MED/${raw.pmid}` : (raw.doi ? `https://doi.org/${raw.doi}` : ""),
    };
    const cls = classifyDoc(doc, index);
    doc.concepts = assignmentsFrom(cls, index, opts);
    doc.agg = cls.agg;
    doc.study = detectStudyType(doc);
    doc.evidence = EVIDENCE[doc.study.key] || 3;
    doc.l1 = primaryL1(cls, index);
    doc.tokens = tokenize(`${doc.title} ${doc.abstract}`).map(stem).filter(t => !STOP.has(t) && t.length > 2);
    doc.tf = new Map();
    for (const t of doc.tokens) doc.tf.set(t, (doc.tf.get(t) || 0) + 1);
    for (const t of new Set(doc.tokens)) termFreq.set(t, (termFreq.get(t) || 0) + 1);
    docs.push(doc);
  }
  // IDF
  const N = docs.length || 1;
  const idf = new Map();
  for (const [t, df] of termFreq) idf.set(t, Math.log(1 + (N - df + 0.5) / (df + 0.5)));
  const avgLen = docs.reduce((s, d) => s + d.tokens.length, 0) / N;
  return { docs, idf, avgLen, N };
}

/**
 * 主类目：作为主题归类用的"主轴"。
 * 方法型类目（影像/量表/研究方法）在判断"这篇文献属于哪个学科方向"时会被打折，
 * 但它们仍然作为并列概念出现在归类结果里（不做隐藏）。
 */
const METHOD_CODES = new Set(["12", "13", "16"]);
export const METHOD_WEIGHT = 0.55;

export function primaryL1(cls, index) {
  let best = null;
  for (const r of index.roots) {
    const node = index.byId.get(r);
    const raw = cls.agg.get(r) || 0;
    const v = raw * (METHOD_CODES.has(node.code) ? METHOD_WEIGHT : 1);
    if (!best || v > best.score) best = { id: r, score: v, raw };
  }
  return best && best.score > 0 ? best.id : null;
}

export function isMethodCategory(node) { return node && METHOD_CODES.has(node.code); }

/* ------------------------------ 检索 ----------------------------------- */

export function expandNodes(nodeIds, index, mode = "subtree") {
  const set = new Set();
  const walk = (id) => {
    if (set.has(id)) return;
    set.add(id);
    for (const c of index.children.get(id) || []) walk(c);
  };
  for (const id of nodeIds) {
    if (mode === "exact") set.add(id);
    else walk(id);
  }
  return set;
}

export function ancestorsOf(id, index) {
  const out = [];
  let cur = index.byId.get(id);
  while (cur && cur.parent) { out.push(cur.parent); cur = index.byId.get(cur.parent); }
  return out;
}

/**
 * 检索主函数
 * @param {object} q  { text, nodeIds, nodeMode, yearFrom, yearTo, studyTypes, minEvidence, sort }
 */
export function search(q, corpus, index) {
  const { docs, idf, avgLen } = corpus;
  const nodeSet = q.nodeIds && q.nodeIds.length ? expandNodes(q.nodeIds, index, q.nodeMode || "subtree") : null;
  const qTokens = tokenize(q.text || "").map(stem).filter(t => !STOP.has(t) && t.length > 1);
  const results = [];

  for (const doc of docs) {
    if (q.yearFrom && (!doc.year || doc.year < q.yearFrom)) continue;
    if (q.yearTo && (!doc.year || doc.year > q.yearTo)) continue;
    if (q.studyTypes && q.studyTypes.length && !q.studyTypes.includes(doc.study.key)) continue;
    if (q.minEvidence && doc.evidence > q.minEvidence) continue;

    // 类目得分
    let nodeScore = 0, nodeHit = null;
    if (nodeSet) {
      let best = 0, bestId = null;
      for (const id of nodeSet) {
        const v = doc.agg.get(id) || 0;
        if (v > best) { best = v; bestId = id; }
      }
      if (!bestId || best <= 0.05) continue;   // 选了类目就必须真有类目证据
      nodeScore = Math.min(1, best / 6);
      nodeHit = bestId;
    }

    // 文本得分（BM25，标题加权）
    let textScore = 0;
    const hits = [];
    if (qTokens.length) {
      const k1 = 1.5, b = 0.75;
      for (const t of qTokens) {
        const f = doc.tf.get(t) || 0;
        if (!f) continue;
        const titleBoost = (doc.title || "").toLowerCase().includes(t) ? 1.8 : 1;
        const idfv = idf.get(t) || 0.5;
        textScore += titleBoost * idfv * (f * (k1 + 1)) / (f + k1 * (1 - b + b * doc.tokens.length / (avgLen || 1)));
        hits.push(t);
      }
      textScore = Math.min(1, textScore / Math.max(3, qTokens.length * 1.6));
    }

    if (nodeSet && qTokens.length && nodeScore === 0 && textScore === 0) continue;
    const browse = !nodeSet && !qTokens.length;

    // 时效 / 影响力
    const nowYear = corpus.maxYear || 2026;
    const recency = doc.year ? Math.max(0, 1 - (nowYear - doc.year) / 12) : 0.2;
    const impact = 0; // 语料未含被引数时保持 0，避免编造
    const evid = (5 - doc.evidence) / 4;

    const weights = q.weights || { node: 0.5, text: 0.3, recency: 0.12, evid: 0.08 };
    const score = browse
      ? 0.6 * recency + 0.4 * evid
      : nodeSet && qTokens.length
        ? weights.node * nodeScore + weights.text * textScore + weights.recency * recency + weights.evid * evid
        : nodeSet
          ? 0.72 * nodeScore + 0.2 * recency + 0.08 * evid
          : 0.78 * textScore + 0.14 * recency + 0.08 * evid;

    results.push({ doc, score, parts: { node: nodeScore, text: textScore, recency, impact, evid }, nodeHit, textHits: hits });
  }

  const sortKey = q.sort || "relevance";
  results.sort((a, b) => {
    if (sortKey === "year") return (b.doc.year || 0) - (a.doc.year || 0) || b.score - a.score;
    if (sortKey === "evidence") return a.doc.evidence - b.doc.evidence || b.score - a.score;
    return b.score - a.score;
  });
  return results;
}

/* ------------------------------ 统计分析 -------------------------------- */

/** 覆盖度：每个类目下有多少篇（仅统计承载概念的节点） */
export function coverage(corpus, index) {
  const counts = new Map();
  for (const doc of corpus.docs) {
    for (const [id, v] of doc.agg) {
      if (v <= 0.6) continue;
      counts.set(id, (counts.get(id) || 0) + 1);
    }
  }
  return counts;
}

/**
 * 关键词基线对照：同一类目下，
 *   classified = 被归入该类目的文献数
 *   literal    = 标题或摘要字面出现该类目英文词条的文献数
 * 差值即"纯字面检索会漏掉"的量。
 */
export function keywordBaseline(corpus, index, nodeId) {
  const node = index.byId.get(nodeId);
  if (!node) return { classified: 0, literal: 0, missRate: 0 };
  const sub = new Set([nodeId, ...expandNodes([nodeId], index, "subtree")]);
  const terms = [];
  for (const id of sub) {
    const n = index.byId.get(id);
    for (const t of n.terms || []) terms.push(tokenize(t).map(stem));
  }
  let classified = 0, literal = 0;
  for (const doc of corpus.docs) {
    let c = 0;
    for (const id of sub) c = Math.max(c, doc.agg.get(id) || 0);
    if (c <= 0.6) continue;
    classified++;
    const toks = [...tokenize(doc.title).map(stem), ...tokenize(doc.abstract).map(stem)];
    let hit = false;
    for (const p of terms) {
      for (let i = 0; i + p.length <= toks.length && !hit; i++) {
        let ok = true;
        for (let j = 0; j < p.length; j++) if (toks[i + j] !== p[j]) { ok = false; break; }
        if (ok) hit = true;
      }
      if (hit) break;
    }
    if (hit) literal++;
  }
  return { classified, literal, missRate: classified ? 1 - literal / classified : 0 };
}

/** 语料级统计：用于首页数字与验证报告 */
export function corpusStats(corpus, index) {
  const years = corpus.docs.map(d => d.year).filter(Boolean);
  const covered = new Set();
  for (const doc of corpus.docs) {
    for (const [id, v] of doc.agg) if (v > 0.6) covered.add(id);
  }
  const leaves = index.nodes.filter(n => !n.children.length);
  const conceptNodes = index.nodes.filter(n => (n.terms || []).length);
  const l1 = index.roots.map(id => {
    let n = 0;
    for (const doc of corpus.docs) if ((doc.agg.get(id) || 0) > 0.6) n++;
    return { id, name: index.byId.get(id).name, count: n };
  }).sort((a, b) => b.count - a.count);
  const noConcept = corpus.docs.filter(d => !d.concepts.length).length;
  return {
    docs: corpus.docs.length,
    years: years.length ? [Math.min(...years), Math.max(...years)] : [0, 0],
    nodes: index.nodes.length,
    conceptNodes: conceptNodes.length,
    leafNodes: leaves.length,
    coveredNodes: covered.size,
    coverageRate: covered.size / conceptNodes.length,
    l1,
    unclassified: noConcept,
    avgConcepts: corpus.docs.reduce((a, d) => a + d.concepts.length, 0) / Math.max(1, corpus.docs.length),
    terms: index.phrases.length,
  };
}
