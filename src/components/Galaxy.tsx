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

function spriteTexture() {
  const s = 128;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.22, 'rgba(255,255,255,0.85)');
  grd.addColorStop(0.5, 'rgba(255,255,255,0.22)');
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

  /* ---------- 初始化场景（只做一次） ---------- */
  useEffect(() => {
    const el = mount.current!;
    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x05070d, 0.0036);

    const camera = new THREE.PerspectiveCamera(compact ? 48 : 46, 1, 0.1, 1200);
    camera.position.set(0, compact ? 44 : 50, compact ? 104 : 118);

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.setClearColor(0x000000, 0);
    el.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    (controls as any).target.set(0, 0, 0);
    controls.enableDamping = true;
    controls.dampingFactor = 0.055;
    controls.autoRotate = true;
    controls.autoRotateSpeed = 0.22;
    controls.minDistance = 12;
    controls.maxDistance = 220;
    controls.maxPolarAngle = Math.PI * 0.92;
    controls.target.set(0, 13, 0);

    // 星尘
    const starGeo = new THREE.BufferGeometry();
    const N = 1400;
    const pos = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      const r = 60 + Math.random() * 180;
      const th = Math.random() * Math.PI * 2;
      const ph = Math.acos(2 * Math.random() - 1);
      pos[i * 3] = r * Math.sin(ph) * Math.cos(th);
      pos[i * 3 + 1] = r * Math.cos(ph) * 0.6;
      pos[i * 3 + 2] = r * Math.sin(ph) * Math.sin(th);
    }
    starGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const stars = new THREE.Points(starGeo, new THREE.PointsMaterial({
      color: 0x8fb6d9, size: 0.55, transparent: true, opacity: 0.5, sizeAttenuation: true, depthWrite: false,
    }));
    scene.add(stars);

    const group = new THREE.Group();
    scene.add(group);

    state.current = { scene, camera, renderer, controls, group, nodes: [], byId: new Map(), hover: null, raycaster: new THREE.Raycaster(), pointer: new THREE.Vector2(), targetCam: null, targetLook: null, docPoints: null };

    /** 按内容半径自动取景：保证整棵树在视口内留有边距，且不受透视近大远小影响 */
    const fitView = (radius: number, margin = 0.84) => {
      const target = controls.target.clone();
      const dir = camera.position.clone().sub(target).normalize();
      let d = camera.position.distanceTo(target);
      const probe = [
        new THREE.Vector3(radius, 0, 0), new THREE.Vector3(-radius, 0, 0),
        new THREE.Vector3(0, 0, radius), new THREE.Vector3(0, 0, -radius),
        new THREE.Vector3(0, 28, 0), new THREE.Vector3(0, -1, 0),
      ];
      for (let it = 0; it < 8; it++) {
        camera.position.copy(target).add(dir.clone().multiplyScalar(d));
        camera.lookAt(target);
        camera.updateMatrixWorld();
        camera.updateProjectionMatrix();
        let mx = 0, my = 0;
        for (const p of probe) {
          const v = p.clone().project(camera);
          mx = Math.max(mx, Math.abs(v.x));
          my = Math.max(my, Math.abs(v.y));
        }
        const k = Math.max(mx / (margin * 1.25), my / margin);
        if (Math.abs(k - 1) < 0.04) break;
        d *= Math.min(2.2, Math.max(0.45, k));
      }
      camera.position.copy(target).add(dir.clone().multiplyScalar(d));
      camera.lookAt(target);
      controls.update();
      state.current.fitDistance = d;
    };
    state.current.fitView = fitView;

    const onResize = () => {
      const w = el.clientWidth, h = el.clientHeight;
      renderer.setSize(w, h, false);
      camera.aspect = w / Math.max(1, h);
      camera.updateProjectionMatrix();
      if (state.current.fitView && state.current.viewRadius) state.current.fitView(state.current.viewRadius, 0.86);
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
      stars.rotation.y = t * 0.006;

      // 相机缓动
      if (st.targetCam) {
        camera.position.lerp(st.targetCam, 0.075);
        if (camera.position.distanceTo(st.targetCam) < 0.4) st.targetCam = null;
      }
      if (st.targetLook) {
        controls.target.lerp(st.targetLook, 0.09);
        if (controls.target.distanceTo(st.targetLook) < 0.3) st.targetLook = null;
      }
      // 节点呼吸
      if (st.points) {
        const mat = st.points.material as THREE.ShaderMaterial;
        mat.uniforms.uTime.value = t;
      }
      if (st.docPts) {
        (st.docPts.material as THREE.ShaderMaterial).uniforms.uTime.value = t;
        const arr = st.docPts.geometry.attributes.position.array as Float32Array;
        const targets = st.docTargets as Float32Array;
        if (targets) for (let i = 0; i < arr.length; i++) arr[i] += (targets[i] - arr[i]) * 0.09;
        st.docPts.geometry.attributes.position.needsUpdate = true;
      }
      controls.update();
      if (st.labelEls) {
        const w = el.clientWidth, h = el.clientHeight;
        for (const L of st.labelEls) {
          const v = L.pos.clone().project(camera);
          let x = (v.x * 0.5 + 0.5) * w;
          let y = (-v.y * 0.5 + 0.5) * h;
          // 沿屏幕径向再外推一点，避免压住节点
          const dx = x - w / 2, dy = y - h / 2;
          const len = Math.hypot(dx, dy) || 1;
          x += (dx / len) * 16;
          y += (dy / len) * 16;
          const vis = v.z < 1;
          L.el.style.opacity = vis ? '0.92' : '0';
          L.el.style.transform = `translate(-50%,-50%) translate(${x}px,${y}px)`;
        }
      }
      renderer.render(scene, camera);
    };
    animate();

    // 交互
    const pick = (ev: PointerEvent) => {
      const st = state.current;
      const r = el.getBoundingClientRect();
      st.pointer.x = ((ev.clientX - r.left) / r.width) * 2 - 1;
      st.pointer.y = -((ev.clientY - r.top) / r.height) * 2 + 1;
      st.raycaster.setFromCamera(st.pointer, camera);
      st.raycaster.params.Points.threshold = st.pickThreshold || 0.9;
      const hits = st.raycaster.intersectObject(st.points, false);
      const idx = hits.length ? hits[0].index : null;
      return idx != null ? st.nodes[idx] : null;
    };
    const onMove = (ev: PointerEvent) => {
      const n = pick(ev);
      const st = state.current;
      if ((n?.id ?? null) !== (st.hover?.id ?? null)) {
        st.hover = n;
        onHover?.(n?.id ?? null);
        el.style.cursor = n ? 'pointer' : 'grab';
        setTip(n ? { x: ev.clientX, y: ev.clientY, node: n, } as any : null);
      } else if (n) {
        setTip({ x: ev.clientX, y: ev.clientY, node: n });
      }
    };
    const onClick = (ev: PointerEvent) => {
      const n = pick(ev);
      const st = state.current;
      if (!n) { onSelect(null); setTip(null); return; }
      onSelect(n.id);
      const p = st.posById.get(n.id);
      if (p) {
        // 只平移观察点，不改变距离：始终保留整棵树作为上下文
        st.targetLook = controls.target.clone().lerp(p, 0.42);
        // 选中光晕
        if (st.halo) { st.group.remove(st.halo); st.halo.material.dispose(); }
        const col = new THREE.Color(HUES[st.byId.get(n.id)?.color ?? 0]);
        const halo = new THREE.Sprite(new THREE.SpriteMaterial({
          map: spriteTexture(), color: col, transparent: true, opacity: 0.55,
          blending: THREE.AdditiveBlending, depthWrite: false,
        }));
        halo.position.copy(p);
        halo.scale.set(10, 10, 1);
        st.group.add(halo);
        st.halo = halo;
      }
    };
    el.addEventListener('pointermove', onMove);
    el.addEventListener('click', onClick);
    el.addEventListener('pointerleave', () => { setTip(null); onHover?.(null); });

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('click', onClick);
      renderer.dispose();
      if (state.current.labelWrap?.parentNode === el) el.removeChild(state.current.labelWrap);
      el.removeChild(renderer.domElement);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ---------- 构建/更新节点几何 ---------- */
  useEffect(() => {
    const st = state.current;
    if (!st.scene || !nodes.length) return;
    const { group } = st;
    // 清理
    group.clear();
    st.byId.clear();
    st.nodes = [];
    const posById = new Map<string, THREE.Vector3>();
    const colorOf = new Map<string, THREE.Color>();

    const roots = nodes.filter(n => n.depth === 1);
    const childrenOf = new Map<string, GalaxyNode[]>();
    for (const n of nodes) {
      if (!n.parent) continue;
      if (!childrenOf.has(n.parent)) childrenOf.set(n.parent, []);
      childrenOf.get(n.parent)!.push(n);
    }

    const maxCount = Math.max(1, ...nodes.map(n => n.count));
    const R = [0, 16, 24, 32, 40];
    const list: GalaxyNode[] = [];
    const sizes: number[] = [];
    const cols: number[] = [];

    const LY = [0, 0, 8.5, 17, 25.5];
    roots.forEach((r, i) => {
      const a = (i / roots.length) * Math.PI * 2;
      const p = new THREE.Vector3(Math.cos(a) * R[1], LY[1], Math.sin(a) * R[1]);
      posById.set(r.id, p);
      colorOf.set(r.id, new THREE.Color(HUES[i % HUES.length]));
      list.push(r); sizes.push(3.4 + 4.2 * Math.sqrt(r.count / maxCount)); cols.push(i % HUES.length);
      st.byId.set(r.id, { node: r, color: i % HUES.length, pos: p, index: list.length - 1 });

      const walk = (parent: GalaxyNode, depth: number, baseA: number, span: number) => {
        const kids = childrenOf.get(parent.id) || [];
        if (!kids.length || depth > 4) return;
        kids.forEach((c, j) => {
          const t = kids.length === 1 ? 0 : (j / (kids.length - 1) - 0.5) * 2;
          const a2 = baseA + t * span;
          const r2 = R[depth] + (Math.sin(j * 1.7 + depth) * 1.6);
          const y = LY[depth] + Math.sin(j * 0.9 + depth * 1.3) * (0.8 + depth * 0.35);
          const p2 = new THREE.Vector3(Math.cos(a2) * r2, y, Math.sin(a2) * r2);
          posById.set(c.id, p2);
          colorOf.set(c.id, new THREE.Color(HUES[i % HUES.length]).offsetHSL(0, 0, -Math.min(0.28, (depth - 1) * 0.07)));
          list.push(c);
          sizes.push((depth === 2 ? 1.8 : depth === 3 ? 1.3 : 1.0) + 3.0 * Math.sqrt(c.count / maxCount));
          cols.push(i % HUES.length);
          st.byId.set(c.id, { node: c, color: i % HUES.length, pos: p2, index: list.length - 1 });
          walk(c, depth + 1, a2, span * 0.55);
        });
      };
      walk(r, 2, a, 0.34);
    });
    st.posById = posById;

    // 连线
    const linePos: number[] = [];
    for (const n of list) {
      if (!n.parent) continue;
      const a = posById.get(n.parent), b = posById.get(n.id);
      if (!a || !b) continue;
      const mid = a.clone().add(b).multiplyScalar(0.5);
      mid.y += 1.1 + a.distanceTo(b) * 0.06;
      const curve = new THREE.QuadraticBezierCurve3(a, mid, b);
      const pts = curve.getPoints(9);
      for (let k = 0; k < pts.length - 1; k++) linePos.push(pts[k].x, pts[k].y, pts[k].z, pts[k + 1].x, pts[k + 1].y, pts[k + 1].z);
    }
    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(linePos, 3));
    const lines = new THREE.LineSegments(lineGeo, new THREE.LineBasicMaterial({
      color: 0x4a7fae, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    group.add(lines);
    st.lines = lines;

    // 节点
    const geo = new THREE.BufferGeometry();
    const pArr = new Float32Array(list.length * 3);
    const cArr = new Float32Array(list.length * 3);
    const sArr = new Float32Array(list.length);
    list.forEach((n, i) => {
      const p = posById.get(n.id)!;
      pArr[i * 3] = p.x; pArr[i * 3 + 1] = p.y; pArr[i * 3 + 2] = p.z;
      const base = new THREE.Color(HUES[cols[i] % HUES.length]);
      const empty = n.count === 0;
      const c = empty ? base.clone().multiplyScalar(0.52) : base;
      cArr[i * 3] = c.r; cArr[i * 3 + 1] = c.g; cArr[i * 3 + 2] = c.b;
      sArr[i] = empty ? Math.max(0.9, sizes[i] * 0.78) : sizes[i];
    });
    geo.setAttribute('position', new THREE.BufferAttribute(pArr, 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(cArr, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sArr, 1));

    const mat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uTex: { value: spriteTexture() }, uDim: { value: 0 } },
      vertexShader: `
        attribute vec3 aColor; attribute float aSize;
        varying vec3 vColor; varying float vSize;
        uniform float uTime;
        void main() {
          vColor = aColor;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vSize = aSize * (1.0 + 0.06 * sin(uTime * 1.6 + position.x * 0.3));
          gl_PointSize = max(3.0, vSize * (330.0 / -mv.z));
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        uniform sampler2D uTex; varying vec3 vColor; varying float vSize;
        void main() {
          vec4 t = texture2D(uTex, gl_PointCoord);
          if (t.a < 0.02) discard;
          float core = smoothstep(0.42, 0.0, length(gl_PointCoord - 0.5));
          vec3 col = vColor * (0.55 + core * 1.5);
          gl_FragColor = vec4(col, t.a * t.a * (0.72 + core * 0.75));
        }`,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const points = new THREE.Points(geo, mat);
    group.add(points);
    st.points = points;
    st.nodes = list;
    st.pickThreshold = 0.55 + 24 / 64;

    // 中心核心
    const coreTex = spriteTexture();
    const core = new THREE.Sprite(new THREE.SpriteMaterial({ map: coreTex, color: 0x9fe8ff, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }));
    core.scale.set(7, 7, 1);
    group.add(core);

    // L1 标签：HTML 覆盖层，保证任何缩放下都清晰可读
    const labelWrap = document.createElement('div');
    labelWrap.style.cssText = 'position:absolute;inset:0;pointer-events:none;overflow:hidden';
    mount.current!.appendChild(labelWrap);
    st.labelWrap = labelWrap;
    st.labelEls = compact ? [] : roots.map((r, i) => {
      const a = (i / roots.length) * Math.PI * 2;
      const div = document.createElement('div');
      div.textContent = r.name;
      div.style.cssText = `position:absolute;left:0;top:0;transform:translate(-50%,-50%);
        font-size:10.5px;font-weight:500;letter-spacing:.02em;white-space:nowrap;
        color:${HUES[i % HUES.length]};padding:2px 6px;border-radius:4px;
        background:rgba(5,9,16,.72);border:1px solid rgba(120,160,210,.16);
        will-change:transform;`;
      labelWrap.appendChild(div);
      return { el: div, pos: new THREE.Vector3(Math.cos(a) * 44, 2, Math.sin(a) * 44) };
    });

    applyHighlight();
    st.viewRadius = 42;
    if (st.fitView) st.fitView(42, 0.9);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nodes]);

  /* ---------- 对外暴露：重置视角 ---------- */
  useEffect(() => {
    const st = state.current;
    (window as any).__galaxyReset = () => {
      if (!st.fitView) return;
      const t = st.controls.target;
      st.targetLook = new THREE.Vector3(0, 13, 0);
      t.set(0, 13, 0);
      st.fitView(42, 0.9);
      st.controls.autoRotate = true;
    };
  }, []);

  /* ---------- 高亮 ---------- */
  const applyHighlight = () => {
    const st = state.current;
    if (!st.points || !st.byId) return;
    const sel = new Set<string>(selected);
    // 选中节点的子树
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
        else c = base.clone().multiplyScalar(0.28);
      }
      colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
    });
    st.points.geometry.attributes.aColor.needsUpdate = true;
    if (st.lines) {
      (st.lines.material as THREE.LineBasicMaterial).opacity = sel.size ? 0.10 : 0.22;
    }
  };
  useEffect(() => { applyHighlight(); }, [selected]);

  /* ---------- 文献粒子 ---------- */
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
      const r = 1.6 + Math.random() * 2.4;
      const th = Math.random() * Math.PI * 2;
      ta[i * 3] = base.x + Math.cos(th) * r;
      ta[i * 3 + 1] = base.y + (Math.random() - 0.4) * 2.2;
      ta[i * 3 + 2] = base.z + Math.sin(th) * r;
      // 初始从原点涌出
      pa[i * 3] = 0; pa[i * 3 + 1] = 0; pa[i * 3 + 2] = 0;
      const c = new THREE.Color('#e8fbff');
      ca[i * 3] = c.r; ca[i * 3 + 1] = c.g; ca[i * 3 + 2] = c.b;
      sa[i] = 1.4 + Math.min(1.6, d.score * 2);
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pa, 3));
    g.setAttribute('aColor', new THREE.BufferAttribute(ca, 3));
    g.setAttribute('aSize', new THREE.BufferAttribute(sa, 1));
    const m = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uTex: { value: spriteTexture() } },
      vertexShader: `
        attribute vec3 aColor; attribute float aSize;
        varying vec3 vColor; uniform float uTime;
        void main(){ vColor=aColor; vec4 mv=modelViewMatrix*vec4(position,1.0);
          float tw = 0.72 + 0.28*sin(uTime*3.0 + position.x*2.0 + position.z*1.4);
          gl_PointSize = max(2.5, aSize * tw * (300.0 / -mv.z)); gl_Position = projectionMatrix*mv; }`,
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
    <div ref={mount} className="galaxy-canvas" style={{ position: "absolute", inset: 0, overflow: "hidden", ...(height ? { height } : {}) }}>
      {tip && (
        <div
          style={{
            position: 'fixed', left: tip.x + 14, top: tip.y + 10, zIndex: 50,
            padding: '7px 10px', borderRadius: 8, pointerEvents: 'none',
            background: 'rgba(6,10,18,.94)', border: '1px solid rgba(120,170,220,.28)',
            boxShadow: '0 8px 24px rgba(0,0,0,.5)', maxWidth: 280,
          }}
        >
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
