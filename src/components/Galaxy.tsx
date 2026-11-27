import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

export type GalaxyNode = {
  id: string; name: string; depth: number; parent: string | null;
  path: string[]; count: number; code: string;
};

type Props = {
  nodes: GalaxyNode[];
  selected: string[];
  docs: { id: string; primaryNode: string | null; score: number }[];
  onSelect: (id: string | null) => void;
  onHover?: (id: string | null) => void;
  height?: number;
  compact?: boolean;
};

const HUES = [
  '#43dbe8', '#7dd3fc', '#8b7bff', '#c084fc', '#f472b6', '#fb7185',
  '#f5b567', '#fbbf24', '#a3e635', '#4ade9b', '#2dd4bf', '#38bdf8',
  '#818cf8', '#e879f9', '#fca5a5', '#fcd34d', '#5eead4',
];

/** 每层的半径与高度：形成向上收拢的“树冠”，层与层之间垂直分开，避免投影重叠 */
const LV_R = [0, 16, 29, 43, 58, 74, 92];
const LV_Y = [0, 0, 11, 22, 33, 43, 52];
/** 每层节点的基础像素尺寸（正交投影下就是屏幕像素，不受远近影响） */
const LV_PX = [0, 12, 8, 5.8, 4.2, 3, 2];

/** 一级类目的短名：图上只放 5–6 个字，全名放悬停与侧栏，避免外圈叠字 */
const SHORT: Record<string, string> = {
  '神经解剖': '神经解剖',
  '神经细胞、分子与病理机制': '细胞与分子',
  '脑功能与神经环路': '功能与环路',
  '脑血管病与神经重症': '脑血管与重症',
  '癫痫与发作': '癫痫与发作',
  '认知障碍与神经退行性疾病': '认知与退行',
  '运动障碍': '运动障碍',
  '神经免疫、感染与脑病': '神经免疫',
  '神经肿瘤与肿瘤病理': '神经肿瘤',
  '脑发育、颅脑创伤与脑脊液障碍': '发育与创伤',
  '头痛、睡眠与神经精神': '头痛与睡眠',
  '临床神经检查与量表': '检查与量表',
  '神经影像、神经电生理与检验': '影像与电生理',
  '神经治疗、外科、介入与麻醉': '治疗与外科',
  '神经康复与结局': '康复与结局',
  '神经科学研究与脑数据': '科研与数据',
  '神经眼科、神经耳科与自主神经': '眼耳与自主',
};
const shortName = (n: string) => SHORT[n] || (n.length > 7 ? n.slice(0, 6) + '…' : n);

function spriteTexture() {
  const s = 128;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.25, 'rgba(255,255,255,0.82)');
  grd.addColorStop(0.55, 'rgba(255,255,255,0.18)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, s, s);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export default function Galaxy({ nodes, selected, docs, onSelect, onHover, height, compact }: Props) {
  const mount = useRef<HTMLDivElement>(null);
  const state = useRef<any>({});
  const [tip, setTip] = useState<{ x: number; y: number; node: GalaxyNode } | null>(null);

  /* ───────────────── 初始化 ───────────────── */
  useEffect(() => {
    const el = mount.current!;
    const scene = new THREE.Scene();

    // 正交相机：不产生近大远小，取景只要覆盖包围盒，绝不会裁掉远端
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 4000);
    const CENTER = new THREE.Vector3(0, 14, 0);
    const ELEV = compact ? 1.08 : 1.12;           // 约 52°
    const dir = new THREE.Vector3(0, Math.sin(ELEV), Math.cos(ELEV)).normalize();
    camera.position.copy(CENTER).add(dir.clone().multiplyScalar(420));
    camera.lookAt(CENTER);

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.setClearColor(0x000000, 0);
    el.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.autoRotate = !compact;
    controls.autoRotateSpeed = 0.18;
    controls.target.copy(CENTER);
    controls.enablePan = true;
    controls.minZoom = 0.004;
    controls.maxZoom = 0.12;

    // 星尘背景
    const starGeo = new THREE.BufferGeometry();
    const N = 1100;
    const pos = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 900;
      pos[i * 3 + 1] = (Math.random() - 0.5) * 600;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 900;
    }
    starGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const stars = new THREE.Points(starGeo, new THREE.PointsMaterial({
      color: 0x7fa6c9, size: 1.5, transparent: true, opacity: 0.4, sizeAttenuation: false, depthWrite: false,
    }));
    scene.add(stars);

    const group = new THREE.Group();
    scene.add(group);

    state.current = {
      scene, camera, renderer, controls, group, CENTER,
      nodes: [], byId: new Map(), posById: new Map(),
      raycaster: new THREE.Raycaster(), pointer: new THREE.Vector2(),
      targetLook: null, docPts: null, hover: null, dir: dir.clone(),
    };

    /**
     * 正交取景：对包围盒的极值点做投影测试，二分出能全部装下的最大 zoom。
     * 不依赖任何三角近似，结构无论多高多宽都能刚好填满视口。
     */
    const fitView = (radius: number, height2: number, pts?: THREE.Vector3[]) => {
      const w = el.clientWidth, h = el.clientHeight;
      const aspect = w / Math.max(1, h);
      camera.left = -aspect; camera.right = aspect; camera.top = 1; camera.bottom = -1;

      // 相机已对准 controls.target，探针用世界坐标即可
      const probe: THREE.Vector3[] = pts && pts.length ? pts : (() => {
        const arr: THREE.Vector3[] = [];
        for (let i = 0; i < 24; i++) {
          const a = (i / 24) * Math.PI * 2;
          arr.push(new THREE.Vector3(Math.cos(a) * radius, 0, Math.sin(a) * radius));
          arr.push(new THREE.Vector3(0, height2, 0));
        }
        return arr;
      })();

      let lo = 0.0002, hi = 2;
      for (let k = 0; k < 26; k++) {
        const mid = (lo + hi) / 2;
        camera.zoom = mid;
        camera.updateProjectionMatrix();
        camera.updateMatrixWorld();
        let ok = true;
        for (const p of probe) {
          const v = p.clone().project(camera);
          if (Math.abs(v.x) > 0.9 || Math.abs(v.y) > 0.9) { ok = false; break; }
        }
        if (ok) lo = mid; else hi = mid;
      }
      camera.zoom = lo;
      camera.updateProjectionMatrix();
      controls.update();
    };
    state.current.fitView = fitView;

    const onResize = () => {
      const w = el.clientWidth, h = el.clientHeight;
      renderer.setSize(w, h, false);
      const st = state.current;
      if (st.viewR) fitView(st.viewR, st.viewH, st.viewPts);
      camera.updateProjectionMatrix();
    };
    onResize();
    const ro = new ResizeObserver(onResize);
    ro.observe(el);

    let raf = 0;
    const clock = new THREE.Clock();
    const animate = () => {
      raf = requestAnimationFrame(animate);
      const t = clock.getElapsedTime();
      const st = state.current;
      stars.rotation.y = t * 0.004;

      if (st.targetLook) {
        controls.target.lerp(st.targetLook, 0.08);
        if (controls.target.distanceTo(st.targetLook) < 0.2) st.targetLook = null;
      }
      if (st.points) (st.points.material as THREE.ShaderMaterial).uniforms.uTime.value = t;
      if (st.dust) (st.dust.material as THREE.PointsMaterial).opacity = 0.46 + 0.12 * Math.sin(t * 0.9);
      if (st.docPts) {
        (st.docPts.material as THREE.ShaderMaterial).uniforms.uTime.value = t;
        const arr = st.docPts.geometry.attributes.position.array as Float32Array;
        const targets = st.docTargets as Float32Array;
        if (targets) for (let i = 0; i < arr.length; i++) arr[i] += (targets[i] - arr[i]) * 0.1;
        st.docPts.geometry.attributes.position.needsUpdate = true;
      }
      controls.update();

      if (st.labelEls) {
        const w = el.clientWidth, h = el.clientHeight;
        for (const L of st.labelEls) {
          const v = L.pos.clone().project(camera);
          const x = (v.x * 0.5 + 0.5) * w;
          const y = (-v.y * 0.5 + 0.5) * h + (L.dy || 0);
          const vis = v.z < 1 && v.x > -1.05 && v.x < 1.05;
          L.el.style.opacity = vis ? '0.94' : '0';
          L.el.style.transform = `translate(-50%,-50%) translate(${x}px,${y}px)`;
        }
      }
      renderer.render(scene, camera);
    };
    animate();

    const pick = (ev: PointerEvent) => {
      const st = state.current;
      const r = el.getBoundingClientRect();
      st.pointer.x = ((ev.clientX - r.left) / r.width) * 2 - 1;
      st.pointer.y = -((ev.clientY - r.top) / r.height) * 2 + 1;
      st.raycaster.setFromCamera(st.pointer, camera);
      // 正交投影下，阈值换算成“12 像素对应的世界长度”
      const worldPerPx = (1 / camera.zoom) / Math.max(1, el.clientHeight);
      st.raycaster.params.Points.threshold = worldPerPx * 10;
      const hits = st.raycaster.intersectObject(st.points, false);
      if (!hits.length) return null;
      return st.nodes[hits[0].index!] || null;
    };

    const onMove = (ev: PointerEvent) => {
      const n = pick(ev);
      const st = state.current;
      if ((n?.id ?? null) !== (st.hover?.id ?? null)) {
        st.hover = n;
        onHover?.(n?.id ?? null);
        el.style.cursor = n ? 'pointer' : 'grab';
      }
      setTip(n ? { x: ev.clientX, y: ev.clientY, node: n } : null);
    };
    const onClick = (ev: PointerEvent) => {
      const st = state.current;
      const n = pick(ev);
      if (!n) { onSelect(null); setTip(null); return; }
      onSelect(n.id);
      const p = st.posById.get(n.id);
      if (p) {
        st.targetLook = controls.target.clone().lerp(new THREE.Vector3(p.x, 12, p.z), 0.5);
        if (st.halo) { st.group.remove(st.halo); (st.halo.material as THREE.SpriteMaterial).dispose(); }
        const col = new THREE.Color(HUES[st.byId.get(n.id)?.color ?? 0]);
        const halo = new THREE.Sprite(new THREE.SpriteMaterial({
          map: spriteTexture(), color: col, transparent: true, opacity: 0.5,
          blending: THREE.AdditiveBlending, depthWrite: false,
        }));
        halo.position.set(p.x, p.y, p.z);
        halo.scale.set(11, 11, 1);
        st.group.add(halo);
        st.halo = halo;
      }
    };
    el.addEventListener('pointermove', onMove);
    el.addEventListener('click', onClick);
    el.addEventListener('pointerleave', () => { setTip(null); onHover?.(null); });

    // 重置视角
    (window as any).__galaxyReset = () => {
      const st = state.current;
      controls.target.copy(CENTER);
      const d = new THREE.Vector3(0, Math.sin(ELEV), Math.cos(ELEV)).normalize();
      camera.position.copy(CENTER).add(d.multiplyScalar(420));
      camera.lookAt(CENTER);
      st.targetLook = null;
      if (st.viewR) fitView(st.viewR, st.viewH, st.viewPts);
      controls.autoRotate = !compact;
    };

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('click', onClick);
      renderer.dispose();
      if (state.current.labelWrap?.parentNode === el) el.removeChild(state.current.labelWrap);
      if (renderer.domElement.parentNode === el) el.removeChild(renderer.domElement);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ───────────────── 构建几何 ───────────────── */
  useEffect(() => {
    const st = state.current;
    if (!st.scene || !nodes.length) return;
    const { group } = st;
    group.clear();
    st.byId.clear();
    st.nodes = [];
    st.posById = new Map();

    const childrenOf = new Map<string, GalaxyNode[]>();
    for (const n of nodes) {
      if (!n.parent) continue;
      if (!childrenOf.has(n.parent)) childrenOf.set(n.parent, []);
      childrenOf.get(n.parent)!.push(n);
    }
    const roots = nodes.filter(n => n.depth === 1);
    const maxCount = Math.max(1, ...nodes.map(n => n.count));

    const list: GalaxyNode[] = [];
    const px: number[] = [];
    const col: number[] = [];
    const posArr: number[] = [];
    const dustPos: number[] = [];   // 末级教材知识点：只作星尘，不参与交互
    const dustCol: number[] = [];

    const byIdMap = new Map(nodes.map(n => [n.id, n]));
    const place = (id: string, depth: number, angle: number, span: number, hue: number) => {
      const node = byIdMap.get(id);
      if (!node) return;
      const lv = Math.min(depth, 6);
      const r = LV_R[lv];
      const y = LV_Y[lv];
      const p = new THREE.Vector3(Math.cos(angle) * r, y, Math.sin(angle) * r);
      st.posById.set(node.id, p);

      if (depth >= 6) {
        // 末级：作为星尘，密集但不抢视觉
        dustPos.push(p.x, p.y, p.z);
        const dc = new THREE.Color(HUES[hue % HUES.length]).multiplyScalar(0.62);
        dustCol.push(dc.r, dc.g, dc.b);
      } else {
        st.byId.set(node.id, { node, color: hue, depth, index: list.length });
        list.push(node);
        posArr.push(p.x, p.y, p.z);
        col.push(hue);
        const boost = 1 + 1.6 * Math.sqrt(node.count / maxCount);
        px.push(LV_PX[lv] * (node.count === 0 ? 0.62 : boost));
      }

      const kids = (childrenOf.get(id) || []).slice().sort((a, b) => a.name.localeCompare(b.name, 'zh'));
      if (!kids.length || depth >= 6) return;
      const inner = span * 0.86;
      kids.forEach((k, i) => {
        const t = kids.length === 1 ? 0.5 : i / (kids.length - 1);
        const a = angle + (t - 0.5) * inner;
        place(k.id, depth + 1, a, (inner / Math.max(1, kids.length)) * 1.3, hue);
      });
    };

    // 扇区宽度按该分支的节点规模加权：密集分支占更大角度，图面信息密度更均衡
    const countDesc = (id: string): number => {
      let n = 1;
      for (const k of childrenOf.get(id) || []) n += countDesc(k.id);
      return n;
    };
    const weights = roots.map(r => Math.max(6, countDesc(r.id)));
    const wSum = weights.reduce((a, b) => a + b, 0);
    const sectors: { center: number; span: number }[] = [];
    let acc = -Math.PI / 2;
    roots.forEach((r, i) => {
      const span = (weights[i] / wSum) * Math.PI * 2;
      sectors.push({ center: acc + span / 2, span });
      place(r.id, 1, acc + span / 2, span * 0.92, i % HUES.length);
      acc += span;
    });

    // 实际最大半径/高度（决定标签环与取景）
    let maxR = LV_R[1], maxY = LV_Y[1];
    for (const n of list) {
      const d = Math.min(n.depth, 6);
      maxR = Math.max(maxR, LV_R[d]);
      maxY = Math.max(maxY, LV_Y[d]);
    }

    /* 层级同心环 + 扇区脊线：给整张图一个可读的骨架 */
    const skeleton = new THREE.Group();
    const maxDepth = Math.min(5, Math.max(...list.map(n => Math.min(n.depth, 5))));
    for (let d = 1; d <= maxDepth; d++) {
      const r = LV_R[d], y = LV_Y[d];
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 128; i++) {
        const a = (i / 128) * Math.PI * 2;
        pts.push(new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r));
      }
      const g = new THREE.BufferGeometry().setFromPoints(pts);
      skeleton.add(new THREE.Line(g, new THREE.LineBasicMaterial({
        color: 0x35688c, transparent: true, opacity: d === 1 ? 0.6 : 0.38, depthWrite: false,
      })));
    }
    const outer = maxR + 6;
    roots.forEach((_r, i) => {
      const a = sectors[i].center;
      const p0 = new THREE.Vector3(Math.cos(a) * (LV_R[1] - 1.5), LV_Y[1], Math.sin(a) * (LV_R[1] - 1.5));
      const p1 = new THREE.Vector3(Math.cos(a) * outer, maxY + 1, Math.sin(a) * outer);
      const g = new THREE.BufferGeometry().setFromPoints([p0, p1]);
      skeleton.add(new THREE.Line(g, new THREE.LineBasicMaterial({
        color: new THREE.Color(HUES[i % HUES.length]), transparent: true, opacity: 0.22,
        blending: THREE.AdditiveBlending, depthWrite: false,
      })));
    });
    group.add(skeleton);

    /* 中心核 */
    const core = new THREE.Sprite(new THREE.SpriteMaterial({
      map: spriteTexture(), color: 0x9fe8ff, transparent: true, opacity: 0.3,
      blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    core.scale.set(15, 15, 1);
    core.position.set(0, 2, 0);
    group.add(core);

    /* 父子连线 */
    const linePos: number[] = [];
    for (const n of list) {
      if (!n.parent) continue;
      const a = st.posById.get(n.parent), b = st.posById.get(n.id);
      if (!a || !b) continue;
      linePos.push(a.x, a.y, a.z, b.x, b.y, b.z);
    }
    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(linePos, 3));
    group.add(new THREE.LineSegments(lineGeo, new THREE.LineBasicMaterial({
      color: 0x6ba3cd, transparent: true, opacity: 0.2, blending: THREE.AdditiveBlending, depthWrite: false,
    })));

    /* 节点 */
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(posArr, 3));
    geo.setAttribute('aColor', new THREE.Float32BufferAttribute(
      col.flatMap(c => {
        const k = new THREE.Color(HUES[c % HUES.length]);
        return [k.r, k.g, k.b];
      }), 3));
    geo.setAttribute('aSize', new THREE.Float32BufferAttribute(px, 1));

    const mat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uTex: { value: spriteTexture() }, uDpr: { value: Math.min(devicePixelRatio, 2) } },
      vertexShader: `
        attribute vec3 aColor; attribute float aSize;
        varying vec3 vColor;
        uniform float uTime; uniform float uDpr;
        void main() {
          vColor = aColor;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          float pulse = 1.0 + 0.05 * sin(uTime * 1.4 + position.x * 0.25 + position.z * 0.18);
          gl_PointSize = aSize * uDpr * pulse;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        uniform sampler2D uTex; varying vec3 vColor;
        void main() {
          vec4 t = texture2D(uTex, gl_PointCoord);
          if (t.a < 0.03) discard;
          float core = smoothstep(0.45, 0.0, length(gl_PointCoord - 0.5));
          vec3 col = vColor * (0.6 + core * 1.3);
          gl_FragColor = vec4(col, t.a * t.a * (0.7 + core * 0.8));
        }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const points = new THREE.Points(geo, mat);
    group.add(points);
    st.points = points;
    st.nodes = list;

    /* 有文献的节点加一圈外晕，拉开“有料/空白”的层次 */
    const glowIdx = list.map((n, i) => n.count > 0 ? i : -1).filter(i => i >= 0);
    if (glowIdx.length) {
      const gpos: number[] = [], gcol: number[] = [], gsize: number[] = [];
      for (const i of glowIdx) {
        gpos.push(posArr[i * 3], posArr[i * 3 + 1], posArr[i * 3 + 2]);
        const c = new THREE.Color(HUES[col[i] % HUES.length]);
        gcol.push(c.r, c.g, c.b);
        gsize.push(px[i] * 3.2);
      }
      const gg = new THREE.BufferGeometry();
      gg.setAttribute('position', new THREE.Float32BufferAttribute(gpos, 3));
      gg.setAttribute('aColor', new THREE.Float32BufferAttribute(gcol, 3));
      gg.setAttribute('aSize', new THREE.Float32BufferAttribute(gsize, 1));
      const gm = new THREE.ShaderMaterial({
        uniforms: { uTex: { value: spriteTexture() }, uDpr: { value: Math.min(devicePixelRatio, 2) } },
        vertexShader: `
          attribute vec3 aColor; attribute float aSize; varying vec3 vColor;
          uniform float uDpr;
          void main(){ vColor=aColor; vec4 mv=modelViewMatrix*vec4(position,1.0);
            gl_PointSize = max(3.0, aSize * uDpr); gl_Position = projectionMatrix*mv; }`,
        fragmentShader: `
          uniform sampler2D uTex; varying vec3 vColor;
          void main(){ vec4 t=texture2D(uTex, gl_PointCoord); if(t.a<0.02) discard;
            gl_FragColor=vec4(vColor, t.a*t.a*0.22); }`,
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      });
      group.add(new THREE.Points(gg, gm));
    }

    /* 末级星尘 */
    if (dustPos.length) {
      const dg = new THREE.BufferGeometry();
      dg.setAttribute('position', new THREE.Float32BufferAttribute(dustPos, 3));
      dg.setAttribute('aColor', new THREE.Float32BufferAttribute(dustCol, 3));
      const dm = new THREE.PointsMaterial({
        size: 2.1, transparent: true, opacity: 0.55, vertexColors: true,
        sizeAttenuation: false, depthWrite: false, blending: THREE.AdditiveBlending,
      });
      const dust = new THREE.Points(dg, dm);
      group.add(dust);
      st.dust = dust;
    }

    /* L1 标签（HTML 覆盖层）——先清掉上一次的，避免重复叠字 */
    const oldWrap = mount.current!.querySelector('.galaxy-labels');
    if (oldWrap) oldWrap.remove();
    const labelWrap = document.createElement('div');
    labelWrap.className = 'galaxy-labels';
    labelWrap.style.cssText = 'position:absolute;inset:0;pointer-events:none;overflow:hidden';
    mount.current!.appendChild(labelWrap);
    st.labelWrap = labelWrap;
    const LABEL_R = maxR + 5;
    // 相邻扇区角度过近时，把后一个标签推到外圈，避免叠字
    const orderIdx = sectors.map((_s, i) => i).sort((a, b) => sectors[a].center - sectors[b].center);
    const extraR = new Array(sectors.length).fill(0);
    for (let k = 1; k < orderIdx.length; k++) {
      const prev = sectors[orderIdx[k - 1]].center;
      const cur = sectors[orderIdx[k]].center;
      if (cur - prev < 0.22) extraR[orderIdx[k]] = 13;
    }
    st.labelEls = compact ? [] : roots.map((r, i) => {
      const a = sectors[i].center;
      const div = document.createElement('div');
      div.textContent = shortName(r.name);
      div.title = r.name;
      div.style.cssText = `position:absolute;left:0;top:0;transform:translate(-50%,-50%);
        font-size:11px;font-weight:500;letter-spacing:.03em;white-space:nowrap;
        color:${HUES[i % HUES.length]};padding:2px 7px;border-radius:4px;
        background:rgba(5,9,16,.8);border:1px solid rgba(120,160,210,.18);
        will-change:transform;`;
      labelWrap.appendChild(div);
      const rr = LABEL_R + (i % 2 ? 6 : 0) + extraR[i];
      return {
        el: div,
        dy: [0, -11, 11][i % 3],
        pos: new THREE.Vector3(Math.cos(a) * rr, maxY + 4, Math.sin(a) * rr),
      };
    });

    const centerY = maxY * 0.46 + 3;
    const c = new THREE.Vector3(0, centerY, 0);
    st.controls.target.copy(c);
    st.camera.position.copy(c).add(st.dir.clone().multiplyScalar(420));
    st.camera.lookAt(c);

    st.viewR = LABEL_R;
    st.viewH = maxY + 12;
    const probePts: THREE.Vector3[] = [...st.posById.values()];
    for (let i = 0; i < dustPos.length; i += 3) probePts.push(new THREE.Vector3(dustPos[i], dustPos[i + 1], dustPos[i + 2]));
    for (const L of (st.labelEls || [])) probePts.push(L.pos);
    st.viewPts = probePts;
    if (st.fitView) st.fitView(st.viewR, st.viewH, probePts);
    applyHighlight();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nodes]);

  /* ───────────────── 高亮 ───────────────── */
  const applyHighlight = () => {
    const st = state.current;
    if (!st.points || !st.byId) return;
    const sel = new Set<string>(selected);
    const inSub = new Set<string>();
    const isAnc = (id: string, up: string) => {
      let cur = st.byId.get(id)?.node;
      while (cur?.parent) { if (cur.parent === up) return true; cur = st.byId.get(cur.parent)?.node; }
      return false;
    };
    for (const id of sel) for (const [k] of st.byId) if (k === id || isAnc(k, id)) inSub.add(k);

    const colors = st.points.geometry.attributes.aColor.array as Float32Array;
    st.nodes.forEach((n: GalaxyNode, i: number) => {
      const base = new THREE.Color(HUES[st.byId.get(n.id).color % HUES.length]);
      let c = base;
      if (sel.size) {
        if (inSub.has(n.id)) c = base.clone().lerp(new THREE.Color('#ffffff'), 0.35);
        else c = base.clone().multiplyScalar(0.25);
      }
      colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
    });
    st.points.geometry.attributes.aColor.needsUpdate = true;
  };
  useEffect(() => { applyHighlight(); }, [selected]);

  /* ───────────────── 文献粒子 ───────────────── */
  useEffect(() => {
    const st = state.current;
    if (!st.scene || !st.posById) return;
    if (st.docPts) { st.group.remove(st.docPts); st.docPts.geometry.dispose(); st.docPts = null; }
    const valid = docs.filter(d => d.primaryNode && st.posById.get(d.primaryNode));
    if (!valid.length) return;
    const n = valid.length;
    const pa = new Float32Array(n * 3);
    const ta = new Float32Array(n * 3);
    const ca = new Float32Array(n * 3);
    const sa = new Float32Array(n);
    valid.forEach((d, i) => {
      const base = st.posById.get(d.primaryNode!)!;
      const ang = Math.random() * Math.PI * 2;
      const rr = 1.2 + Math.random() * 2.6;
      ta[i * 3] = base.x + Math.cos(ang) * rr;
      ta[i * 3 + 1] = base.y + (Math.random() - 0.3) * 2.4;
      ta[i * 3 + 2] = base.z + Math.sin(ang) * rr;
      pa[i * 3] = 0; pa[i * 3 + 1] = 8; pa[i * 3 + 2] = 0;
      const c = new THREE.Color('#eafcff');
      ca[i * 3] = c.r; ca[i * 3 + 1] = c.g; ca[i * 3 + 2] = c.b;
      sa[i] = 2.2 + Math.min(2.4, d.score * 3);
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pa, 3));
    g.setAttribute('aColor', new THREE.BufferAttribute(ca, 3));
    g.setAttribute('aSize', new THREE.BufferAttribute(sa, 1));
    const m = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uTex: { value: spriteTexture() }, uDpr: { value: Math.min(devicePixelRatio, 2) } },
      vertexShader: `
        attribute vec3 aColor; attribute float aSize;
        varying vec3 vColor; uniform float uTime; uniform float uDpr;
        void main(){ vColor=aColor; vec4 mv=modelViewMatrix*vec4(position,1.0);
          float tw = 0.72 + 0.28*sin(uTime*3.0 + position.x*2.0 + position.z*1.4);
          gl_PointSize = aSize * uDpr * tw; gl_Position = projectionMatrix*mv; }`,
      fragmentShader: `
        uniform sampler2D uTex; varying vec3 vColor;
        void main(){ vec4 t=texture2D(uTex, gl_PointCoord); if(t.a<0.03) discard;
          gl_FragColor=vec4(vColor, t.a*t.a*0.95); }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const pts = new THREE.Points(g, m);
    st.group.add(pts);
    st.docPts = pts;
    st.docTargets = ta;
  }, [docs]);

  return (
    <div ref={mount} className="galaxy-canvas" style={{ position: 'absolute', inset: 0, overflow: 'hidden', ...(height ? { height } : {}) }}>
      {tip && (
        <div style={{
          position: 'fixed', left: tip.x + 14, top: tip.y + 10, zIndex: 50,
          padding: '7px 10px', borderRadius: 8, pointerEvents: 'none',
          background: 'rgba(6,10,18,.94)', border: '1px solid rgba(120,170,220,.28)',
          boxShadow: '0 8px 24px rgba(0,0,0,.5)', maxWidth: 280,
        }}>
          <div style={{ fontSize: 12, color: '#e7eefb' }}>{tip.node.name}</div>
          <div style={{ fontSize: 10, color: '#64748b', marginTop: 2 }}>
            {tip.node.path.slice(0, -1).join(' › ') || '总类目'}
          </div>
          <div style={{ fontSize: 10.5, color: '#43dbe8', marginTop: 4, fontFamily: 'ui-monospace' }}>
            {tip.node.count} 篇文献 · L{tip.node.depth}
          </div>
        </div>
      )}
    </div>
  );
}
