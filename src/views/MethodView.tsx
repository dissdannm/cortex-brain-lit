import { useMemo } from 'react';
import type { Cortex } from '../lib/useCortex';
import { keywordBaseline } from '../lib/engine';

export default function MethodView({ cortex }: { cortex: Cortex }) {
  const { stats, index, corpus } = cortex;
  const terms = index?.phrases?.length ?? 0;

  // 分层漏检率：与「覆盖分析」页同一口径，实时计算，避免写死数字
  const miss = useMemo(() => {
    if (!index) return { l1: [0, 0], l2: [0, 0], l3: [0, 0] };
    const calc = (depth: number) => {
      let c = 0, l = 0;
      for (const n of index.nodes) {
        if (n.depth !== depth || !n.terms.length) continue;
        const b = keywordBaseline(corpus, index, n.id);
        c += b.classified; l += b.literal;
      }
      return [c, c ? 1 - l / c : 0];
    };
    return { l1: calc(1), l2: calc(2), l3: calc(3) };
  }, [index, corpus]);
  return (
    <div className="doc-wrap">
      <div className="doc">
        <h1>方法、口径与边界</h1>
        <p style={{ color: 'var(--txt-3)', fontSize: 12 }}>
          这一页写清楚系统做了什么、数字怎么算出来的、哪些结论不能从这里得出。所有指标都能用仓库里的脚本复算。
        </p>

        <h2>一、分类体系的来源</h2>
        <p>
          体系骨架来自《脑科学与脑科医学 · 知识树》SVG。系统用连线端点与文本列坐标把图还原成树，
          再把原图中被压缩成「A › B › C」的多级合并单元格展开为独立节点，得到
          <b> {stats?.nodes ?? 2067} 个类目节点</b>：17 个一级类目、72 个二级主题、187 个三级分支，
          其余为四至六层，末级 {index?.nodes.filter((n: any) => !n.children.length).length ?? 1297} 条教材知识点。
        </p>
        <p>
          末级知识点是教材语句（如「脑干＝中脑＋脑桥＋延髓」），定位是<b>阅读锚点</b>，不参与文献匹配；
          真正参与归类的是挂载了中英词条的 <b>{stats?.conceptNodes ?? 635} 个概念节点</b>。
        </p>

        <h2>二、中英概念词典</h2>
        <p>
          原始体系是中文的，文献是英文的，中间需要一层对应关系。系统为每个概念节点手写英文表面形式
          （含缩写、同义词、常见搭配），共 <b className="mono">{terms}</b> 条词条，
          覆盖全部一、二、三级类目（17/17、72/72、187/187）。
          覆盖不到的深层节点不强行配词，只在树中作为结构存在——宁可少标签，不编标签。
        </p>

        <h2>三、一篇文章如何被归类</h2>
        <ul>
          <li><b>字段加权</b>：题名 ×3.0、MeSH 主题词 ×2.0、作者关键词 ×1.8、摘要 ×1.0、期刊 ×0.6。</li>
          <li><b>词边界匹配</b>：按词元序列比对短语，做保守词形归一（复数、-ies），不做激进截词，避免 nucleus / nuclei 类误伤。</li>
          <li><b>长文归一</b>：以 200 词为基准做对数缩放，防止长摘要天然得分更高。</li>
          <li><b>层级聚合</b>：子类得分以 0.5 的系数累加到父类，因此「选中父类」可以召回所有子类的文献。</li>
          <li><b>多标签</b>：保留最高分的至多 8 个概念；同一路径上的祖先与后代同分时只保留最具体的一层。</li>
          <li><b>主类目</b>：用于着色与聚类。影像、量表、研究方法这三类（12/13/16）在判定「学科方向」时权重 ×0.55，
            避免一篇阿尔茨海默 MRI 研究被整体归到影像学；它们仍作为并列概念出现在归类结果里。</li>
        </ul>

        <h2>四、检索与排序</h2>
        <p>
          总得分 = 0.5 × 类目匹配 + 0.3 × 文本相关（BM25，题名命中额外 ×1.8）+ 0.12 × 时效 + 0.08 × 证据等级。
          选中的类目会自动展开为整棵子树；没有类目证据的文献直接被排除，因此「选了类目却出现无关文献」的情况在机制上被压住。
        </p>
        <p>
          右侧「评分构成」把四项分开显示，是为了让排序可被质疑：如果某一篇排得靠前但类目分很低，
          说明它是靠词命中上来的，这类结果应当人工复核。
        </p>

        <h2>五、两个口径的差别（实测，非估计）</h2>
        <p>
          系统对同一批文献同时计算两个数：<b>归类命中</b>（本系统判定属于该类目）与
          <b>字面命中</b>（该类目的英文词条直接出现在标题或摘要中）。在当前 {stats?.docs} 篇语料上：
        </p>
        <dl className="kv" style={{ margin: '10px 0 16px' }}>
          <dt>一级类目</dt><dd>漏检率 {(miss.l1[1] * 100).toFixed(1)}%（{miss.l1[0]} 次归类中有 {(miss.l1[0] * miss.l1[1]).toFixed(0)} 次没有字面证据）</dd>
          <dt>二级类目</dt><dd>漏检率 {(miss.l2[1] * 100).toFixed(1)}%（{miss.l2[0]} 次归类）</dd>
          <dt>三级类目</dt><dd>漏检率 {(miss.l3[1] * 100).toFixed(1)}%（{miss.l3[0]} 次归类）</dd>
        </dl>
        <p>
          这个差值的来源是三件事：MeSH 主题词、同义词/缩写、上下位词。它说明「只读标题摘要做关键词匹配」会漏掉约一成的类目归属，
          但<b>不说明</b>本系统的分类全部正确——下面第六节会说清楚。
        </p>

        <h2>六、这份数据是什么、不是什么</h2>
        <dl className="kv">
          <dt>文献来源</dt><dd>Europe PMC REST（resultType=core），{stats?.docs} 篇，年份 {stats?.years?.[0]}–{stats?.years?.[1]}，每条带 PMID / DOI，可点回原文核对。</dd>
          <dt>摘要</dt><dd>为控制体积保存的是摘要<b>片段</b>（约 300–450 字符），不是全文；归类只用到了片段内出现的概念，可能低估深层标签。</dd>
          <dt>分类结果</dt><dd>由词典匹配产生，<b>没有人工金标准标注</b>。因此本页不给准确率/召回率数字，只给可复算的口径对比。</dd>
          <dt>零覆盖类目</dt><dd>指「本语料中没有文献落点」，<b>不等于</b>该方向无人研究。</dd>
          <dt>用途边界</dt><dd>用于文献发现、选题与综述检索；不构成诊断、处方或临床决策依据。</dd>
        </dl>

        <h2>七、怎么复算</h2>
        <p>
          归类与检索逻辑只有一份实现：<code>src/lib/engine.mjs</code>，浏览器与离线脚本共用。
          离线复算脚本读取同一份 <code>public/data/taxonomy.json</code> 与 <code>corpus.json</code>，
          输出上面所有数字。改词典只会改变归类结果，不会改变统计口径。
        </p>

        <div className="note" style={{ marginTop: 22 }}>
          一句话总结：这套系统的价值不在「更会搜关键词」，而在<b>把文献放进一个可核查的分类坐标里</b>——
          你能说出「我检索的是哪一支」，也能说出「这一支里我漏了什么」。代价是它依赖词表质量，
          词表没覆盖的概念，它就看不见。
        </div>
      </div>
    </div>
  );
}
