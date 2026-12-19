// 10.3 3D World Prototype — entrance, hall, poker room (Three.js, ortho iso).
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { MAT, std, marbleTex, carpetTex, woodTex, signTex, screenTex } from './materials';
import { mesh, column, sofa, armchair, sideTable, plant, painting, signPanel, sconce, ropeBarrier, receptionDesk, fountain, chandelier, pokerChair, pokerTable, pendantLamp, person, animatePerson } from './models';

interface Props { ctx: any; onExit: () => void; onOpenGame: (id: string) => void; me: any }
type Box = { minX: number; maxX: number; minZ: number; maxZ: number };
const box = (cx: number, cz: number, w: number, d: number): Box => ({ minX: cx - w / 2, maxX: cx + w / 2, minZ: cz - d / 2, maxZ: cz + d / 2 });

export default function World3D({ onExit, onOpenGame, me }: Props) {
  const mountRef = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState('Главный вход');
  const [fps, setFps] = useState(0);
  const [nearTable, setNearTable] = useState<number | null>(null);
  const [quality, setQuality] = useState<'low' | 'med' | 'high'>('med');
  const [zoomPct, setZoomPct] = useState(100);
  const apiRef = useRef<any>(null);

  useEffect(() => {
    const mount = mountRef.current!;
    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    mount.appendChild(renderer.domElement);
    renderer.domElement.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;touch-action:none;display:block';

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#0a0d18');
    scene.fog = new THREE.Fog('#0a0d18', 55, 110);
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, .1, 160);

    // ---------- lights ----------
    scene.add(new THREE.HemisphereLight('#ffe8c4', '#1a1426', .75));
    scene.add(new THREE.AmbientLight('#604a7a', .35));
    const sun = new THREE.DirectionalLight('#ffe2b0', 1.5);
    sun.position.set(14, 26, 10); sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.left = -30; sun.shadow.camera.right = 30;
    sun.shadow.camera.top = 34; sun.shadow.camera.bottom = -34;
    sun.shadow.camera.far = 80; sun.shadow.bias = -0.0004; sun.shadow.radius = 4;
    scene.add(sun); scene.add(sun.target);
    const point = (x: number, y: number, z: number, color: string, i: number, d = 15) => {
      const p = new THREE.PointLight(color, i, d, 1.6); p.position.set(x, y, z); scene.add(p); return p;
    };

    const colliders: Box[] = [];
    const fadeWalls: { mat: THREE.MeshStandardMaterial; cx: number; cz: number; nx: number; nz: number }[] = [];
    const add = (o: THREE.Object3D, x = 0, z = 0, ry = 0, collide?: [number, number]) => {
      o.position.x += x; o.position.z += z; if (ry) o.rotation.y = ry;
      scene.add(o);
      if (collide) colliders.push(box(x, z, collide[0], collide[1]));
      return o;
    };

    // ---------- floors ----------
    const floor = (w: number, d: number, x: number, z: number, tex: THREE.Texture, rough = .3) => {
      tex.repeat.set(w / 4, d / 4);
      const m = mesh(new THREE.PlaneGeometry(w, d), std('#ffffff', rough, .04, { map: tex }), x, 0, z, false);
      m.rotation.x = -Math.PI / 2; m.receiveShadow = true; scene.add(m); return m;
    };
    floor(18, 14, 0, 17, marbleTex('#ddd6c4', '#8a7a55', 11), .16);            // entrance light marble
    floor(22, 18, 0, 1, marbleTex('#33363f', '#c9a44a', 23), .2);              // hall dark marble gold veins
    floor(22, 18, 0, -17, woodTex('#3d2412', '#241305'), .42);                 // poker parquet
    // red carpet entrance -> hall
    const carpet = mesh(new THREE.PlaneGeometry(3.4, 15), std('#ffffff', .95, 0, { map: carpetTex() }), 0, .012, 16.5, false);
    carpet.rotation.x = -Math.PI / 2; carpet.receiveShadow = true; scene.add(carpet);
    const carpet2 = mesh(new THREE.CircleGeometry(4.6, 44), std('#ffffff', .95, 0, { map: carpetTex('#173d2a', '#c9a44a') }), 0, .012, 1, false);
    carpet2.rotation.x = -Math.PI / 2; carpet2.receiveShadow = true; scene.add(carpet2);

    // ---------- walls ----------
    const wallMatBase = std('#2b2438', .82);
    const panelMat = std('#3a2f4a', .78);
    function wall(cx: number, cz: number, len: number, ry: number, nx: number, nz: number, h = 4.4) {
      const mat = wallMatBase.clone(); mat.transparent = true;
      const g = new THREE.Group();
      const w = mesh(new THREE.BoxGeometry(len, h, .34), mat, 0, h / 2, 0);
      g.add(w);
      const cornice = mesh(new THREE.BoxGeometry(len, .18, .46), MAT.gold(), 0, h - .12, 0, false);
      cornice.material = (cornice.material as THREE.MeshStandardMaterial).clone();
      (cornice.material as THREE.MeshStandardMaterial).transparent = true;
      g.add(cornice);
      const skirt = mesh(new THREE.BoxGeometry(len, .3, .42), std('#171221', .7), 0, .15, 0, false);
      g.add(skirt);
      // decorative panels
      const n = Math.max(1, Math.floor(len / 2.6));
      for (let i = 0; i < n; i++) {
        const px = -len / 2 + (i + .5) * len / n;
        const p = mesh(new THREE.BoxGeometry(len / n - .5, 2.5, .05), panelMat, px, 1.95, .19, false);
        g.add(p);
        const trim = mesh(new THREE.BoxGeometry(len / n - .38, 2.62, .03), MAT.brass(), px, 1.95, .175, false);
        g.add(trim);
      }
      g.position.set(cx, 0, cz); g.rotation.y = ry; scene.add(g);
      const horiz = Math.abs(Math.sin(ry)) < .5;
      colliders.push(box(cx, cz, horiz ? len : .5, horiz ? .5 : len));
      fadeWalls.push({ mat, cx, cz, nx, nz });
      return g;
    }
    // outer walls (entrance z 10..24 x -9..9; hall/poker x -11..11)
    wall(0, 24.2, 18.6, 0, 0, 1);                       // south entrance (glass doors below overlay)
    wall(-9.2, 17, 14.6, Math.PI / 2, -1, 0); wall(9.2, 17, 14.6, Math.PI / 2, 1, 0);
    wall(-11.2, -8, 36.6, Math.PI / 2, -1, 0); wall(11.2, -8, 36.6, Math.PI / 2, 1, 0);
    wall(0, -26.2, 22.6, 0, 0, -1);
    // entrance<->hall divider z=10 with 4.4 opening; side wings x 9..11
    wall(-6.6, 10, 8.8, 0, 0, 1); wall(6.6, 10, 8.8, 0, 0, 1);
    wall(-10.1, 10, 2.4, Math.PI / 2, -1, 0); wall(10.1, 10, 2.4, Math.PI / 2, 1, 0);
    // hall<->poker divider z=-8 opening 4.4
    wall(-6.6, -8, 8.8, 0, 0, 1); wall(6.6, -8, 8.8, 0, 0, 1);
    // door frames at openings
    for (const dz of [10, -8]) {
      for (const s of [-1, 1]) add(column(4.4, .3), s * 2.45, dz, 0, [.75, .75]);
      const lintel = mesh(new THREE.BoxGeometry(5.6, .5, .5), MAT.gold(), 0, 4.15, dz);
      scene.add(lintel);
    }

    // ---------- ENTRANCE ----------
    // glass doors on south wall
    for (let i = -1; i <= 1; i++) {
      const dg = new THREE.Group();
      dg.add(mesh(new THREE.BoxGeometry(2.5, 3.5, .08), MAT.glass(), 0, 1.75, 0, false));
      dg.add(mesh(new THREE.BoxGeometry(2.62, .14, .14), MAT.gold(), 0, 3.55, 0, false));
      dg.add(mesh(new THREE.BoxGeometry(2.62, .14, .14), MAT.gold(), 0, .07, 0, false));
      for (const s of [-1, 1]) dg.add(mesh(new THREE.BoxGeometry(.12, 3.6, .14), MAT.gold(), s * 1.28, 1.8, 0, false));
      dg.add(mesh(new THREE.CylinderGeometry(.03, .03, .8, 10), MAT.gold(), i === 0 ? .18 : 0, 1.35, -.12, false));
      dg.position.set(i * 2.85, 0, 23.95); scene.add(dg);
    }
    const logo = add(signPanel('LUCKY CHIPS', 'GRAND CASINO', 6.4, 1.5), 0, 23.8, Math.PI); logo.position.y = 3.55;
    for (const s of [-1, 1]) {
      add(column(4.4, .38), s * 5.6, 20.5, 0, [.95, .95]);
      add(column(4.4, .38), s * 5.6, 13.5, 0, [.95, .95]);
      add(ropeBarrier(3.2), s * 3.1, 19, Math.PI / 2, [.5, 3.3]);
      add(ropeBarrier(3.2), s * 3.1, 15.2, Math.PI / 2, [.5, 3.3]);
      add(plant(1.15), s * 7.6, 22.6, 0, [.8, .8]);
      add(plant(1), s * 7.6, 11.6, 0, [.8, .8]);
      const sc = add(sconce(), s * 8.95, 17, s > 0 ? -Math.PI / 2 : Math.PI / 2); sc.position.y = 2.7;
      const pt = add(painting(s > 0 ? 5 : 9, s > 0 ? '#5e1a24' : '#173d5c'), s * 8.95, 20.8, s > 0 ? -Math.PI / 2 : Math.PI / 2);
      pt.position.y = 2.35;
    }
    add(receptionDesk(3.8), -5.4, 12.6, 0, [4.1, 1.2]);
    add(sofa('#5e1a24', 2.6), 5.9, 12.8, Math.PI, [2.7, 1.1]);
    add(sideTable(), 4.2, 12.8, 0, [.7, .7]);
    add(armchair('#173d2a'), 7.3, 15.4, -Math.PI / 2.4, [1.1, 1.1]);
    point(0, 3.8, 19, '#ffd9a0', 55, 17); point(-5.4, 3, 13.5, '#ffe8c4', 26, 11);

    // ---------- HALL ----------
    const fount = add(fountain(), 0, 1, 0, [5.3, 5.3]);
    point(0, 1.4, 1, '#5db8ff', 30, 11);
    const chand = add(chandelier(1.5), 0, 1); chand.position.y = 4.9;
    point(0, 4.4, 1, '#ffd9a0', 60, 19);
    for (const s of [-1, 1]) {
      add(column(4.4, .4), s * 8.2, 6.5, 0, [1, 1]);
      add(column(4.4, .4), s * 8.2, -4.5, 0, [1, 1]);
      add(sofa(s > 0 ? '#173d2a' : '#5e1a24', 2.8), s * 7.6, 2.6, s > 0 ? -Math.PI / 2 : Math.PI / 2, [1.2, 3]);
      add(sideTable(), s * 7.6, .2, 0, [.7, .7]);
      add(plant(1.25), s * 9.6, 8.4, 0, [.85, .85]);
      add(plant(1.1), s * 9.6, -6.4, 0, [.85, .85]);
      const sc = add(sconce(), s * 10.95, 1, s > 0 ? -Math.PI / 2 : Math.PI / 2); sc.position.y = 2.8;
      const pt = add(painting(s > 0 ? 13 : 17, s > 0 ? '#173d2a' : '#4a2a5e', 1.8, 2.3), s * 10.95, 5.2, s > 0 ? -Math.PI / 2 : Math.PI / 2);
      pt.position.y = 2.4;
    }
    add(signPanel('GRAND CASINO', 'центральный холл', 5.2, 1.25), 0, 9.75).position.y = 3.5;
    // info screen + trophy stand
    const info = new THREE.Group();
    info.add(mesh(new THREE.BoxGeometry(2.2, 1.35, .09), MAT.darkMetal(), 0, 1.9, 0));
    const iscr = mesh(new THREE.PlaneGeometry(2.05, 1.2),
      new THREE.MeshStandardMaterial({ map: screenTex('ТУРНИРЫ', ['Покер · 20:00', 'Дурак · 21:00', 'Бильярд · 22:00']), emissive: '#ffffff', emissiveMap: screenTex('ТУРНИРЫ', ['Покер · 20:00', 'Дурак · 21:00', 'Бильярд · 22:00']), emissiveIntensity: .75 }), 0, 1.9, .055, false);
    info.add(iscr);
    info.add(mesh(new THREE.CylinderGeometry(.05, .07, 1.25, 12), MAT.brass(), 0, .62, 0));
    add(info, -6.8, 8.6, .5, [.8, .8]);

    // ---------- POKER ROOM ----------
    const tablePos: { x: number; z: number; num: number }[] = [];
    const feltColors = ['#14532d', '#5e1220', '#14532d', '#1e3a5f'];
    [[-5.6, -13.5], [5.6, -13.5], [-5.6, -21.5], [5.6, -21.5]].forEach(([x, z], i) => {
      add(pokerTable(i + 1, feltColors[i]), x, z, 0, [3.5, 2.3]);
      tablePos.push({ x, z, num: i + 1 });
      for (let c = 0; c < 6; c++) {
        const a = c / 6 * Math.PI * 2 + .26;
        const cx = x + Math.cos(a) * 2.05, cz = z + Math.sin(a) * 1.42;
        add(pokerChair(i % 2 ? '#173d2a' : '#4a1420'), cx, cz, Math.atan2(x - cx, z - cz), [.62, .62]);
      }
      const lamp = add(pendantLamp(), x, z); lamp.position.y = 3.1;
      if (i < 2) point(x, 2.7, z, '#ffdf9e', 34, 10);
    });
    point(0, 3.6, -17.5, '#ffd9a0', 42, 17);
    add(receptionDesk(3.2), 0, -10.6, Math.PI, [3.5, 1.2]);
    add(signPanel('ПОКЕРНЫЙ КЛУБ', 'Texas Hold’em', 5.4, 1.25), 0, -25.85).position.y = 3.45;
    for (const s of [-1, 1]) {
      add(column(4.4, .38), s * 9.4, -17.5, 0, [.95, .95]);
      add(sofa('#2a2438', 2.6), s * 9.2, -11.5, s > 0 ? -Math.PI / 2 : Math.PI / 2, [1.2, 2.8]);
      add(plant(1.1), s * 9.8, -24.6, 0, [.85, .85]);
      const pt = add(painting(s > 0 ? 21 : 27, '#3d2a10'), s * 10.95, -20, s > 0 ? -Math.PI / 2 : Math.PI / 2);
      pt.position.y = 2.35;
    }

    // ---------- people ----------
    const user = me?.user ?? me ?? {};
    const appearance = user.appearance ?? {};
    const SKINS = ['#f2c9a4', '#e8b48c', '#d9a37e', '#c68642', '#8d5524', '#5c3a21'];
    const playerOpts = {
      skin: typeof appearance.skin === 'number' ? SKINS[Math.min(5, appearance.skin)] : '#d9a37e',
      hair: typeof appearance.hairColor === 'string' ? appearance.hairColor : '#2e2018',
      female: appearance.gender === 'f', dress: appearance.gender === 'f',
      hairStyle: (appearance.gender === 'f' ? 'long' : 'short') as any,
      outfit: appearance.gender === 'f' ? '#6d1220' : '#232a3d',
    };
    const player = person(playerOpts);
    player.position.set(0, 0, 21.5); player.rotation.y = Math.PI; // face into casino (-z is forward? model faces +z)
    scene.add(player);
    const npcs: { g: THREE.Group; phase: number; baseY: number }[] = [];
    const npc = (o: any, x: number, z: number, ry: number) => {
      const p = person(o); p.position.set(x, 0, z); p.rotation.y = ry; scene.add(p);
      colliders.push(box(x, z, .55, .55)); npcs.push({ g: p, phase: Math.random() * 6, baseY: 0 });
      return p;
    };
    npc({ outfit: '#1c2430', hairStyle: 'cap', badge: true, skin: '#c68642' }, -2.2, 22.6, Math.PI);       // guard
    npc({ outfit: '#1c2430', hairStyle: 'cap', badge: true, skin: '#8d5524', beard: true }, 2.2, 22.6, Math.PI);
    npc({ female: true, dress: true, outfit: '#173d5c', hair: '#4a2a16', hairStyle: 'bun', skin: '#f2c9a4' }, -5.4, 11.7, 0); // administrator behind desk
    npc({ female: true, dress: true, outfit: '#6d1220', hair: '#17120e', hairStyle: 'long', skin: '#e8b48c' }, 3.4, 5.8, -2.4); // guest dress
    npc({ outfit: '#3d2a4a', tie: '#c9a44a', hair: '#5a4632', skin: '#f2c9a4' }, -3.8, -2.6, 1.2);      // suit guest
    npc({ outfit: '#e8e2d4', apron: true, hairStyle: 'bun', female: true, hair: '#7a4a22', skin: '#d9a37e' }, 6.4, -5.6, -1); // waitress-ish
    npc({ outfit: '#171221', tie: '#b91c1c', beard: true, hair: '#241a12', skin: '#c68642' }, -5.6, -15.6, 0); // dealer table1
    npc({ outfit: '#171221', tie: '#b91c1c', female: true, hairStyle: 'bun', hair: '#3a2415', skin: '#f2c9a4' }, 5.6, -15.6, 0);
    npc({ outfit: '#2e4a3a', hair: '#8a8a8a', skin: '#e8b48c' }, 0, -11.8, 0);                            // tournament host
    npc({ outfit: '#5c4a2a', hair: '#17120e', skin: '#8d5524' }, -7.8, -19.5, 1.8);                       // casual visitor

    // ---------- state / controls ----------
    const pos = new THREE.Vector3(0, 0, 21.5);
    let yaw = Math.PI / 4, pitch = .92, viewH = 19; // ortho frustum height
    const DEFAULT = { yaw: Math.PI / 4, pitch: .92, viewH: 19 };
    const keys = new Set<string>();
    let target: THREE.Vector3 | null = null;
    let path: THREE.Vector3[] = [];
    let phase = 0, moving = false;
    const joy = { x: 0, y: 0, active: false };

    const collide = (p: THREE.Vector3) => {
      const r = .34;
      for (const b of colliders) {
        if (p.x > b.minX - r && p.x < b.maxX + r && p.z > b.minZ - r && p.z < b.maxZ + r) return true;
      }
      return p.x < -10.7 || p.x > 10.7 || p.z < -25.7 || p.z > 23.7;
    };
    const moveStep = (dx: number, dz: number) => {
      const nx = pos.clone(); nx.x += dx;
      if (!collide(nx)) pos.x = nx.x;
      const nz = pos.clone(); nz.z += dz;
      if (!collide(nz)) pos.z = nz.z;
    };
    // A* on 0.5 grid
    const findPath = (goal: THREE.Vector3): THREE.Vector3[] => {
      const step = .5, minX = -11, minZ = -26, W = 45, H = 101;
      const idx = (x: number, z: number) => z * W + x;
      const cell = (v: THREE.Vector3) => [Math.round((v.x - minX) / step), Math.round((v.z - minZ) / step)];
      const [sx, sz] = cell(pos); let [gx, gz] = cell(goal);
      const blocked = (x: number, z: number) => x < 0 || z < 0 || x >= W || z >= H ||
        collide(new THREE.Vector3(minX + x * step, 0, minZ + z * step));
      if (blocked(gx, gz)) { // nearest free
        outer: for (let r = 1; r < 8; r++) for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++)
          if (!blocked(gx + dx, gz + dz)) { gx += dx; gz += dz; break outer; }
      }
      const open = new Map<number, number>(), came = new Map<number, number>(), gs = new Map<number, number>();
      const start = idx(sx, sz); gs.set(start, 0); open.set(start, 0);
      const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
      let found = -1, guard = 0;
      while (open.size && guard++ < 9000) {
        let cur = -1, best = 1e9;
        for (const [k, v] of open) if (v < best) { best = v; cur = k; }
        open.delete(cur);
        const cx = cur % W, cz = Math.floor(cur / W);
        if (cx === gx && cz === gz) { found = cur; break; }
        for (const [dx, dz] of dirs) {
          const nx = cx + dx, nz = cz + dz;
          if (blocked(nx, nz)) continue;
          if (dx && dz && (blocked(cx + dx, cz) || blocked(cx, cz + dz))) continue;
          const nk = idx(nx, nz), ng = (gs.get(cur) ?? 0) + Math.hypot(dx, dz);
          if (ng < (gs.get(nk) ?? 1e9)) {
            gs.set(nk, ng); came.set(nk, cur);
            open.set(nk, ng + Math.hypot(gx - nx, gz - nz));
          }
        }
      }
      if (found < 0) return [];
      const cells: THREE.Vector3[] = []; let cur = found;
      while (cur !== start) { cells.push(new THREE.Vector3(minX + (cur % W) * step, 0, minZ + Math.floor(cur / W) * step)); cur = came.get(cur)!; }
      cells.reverse();
      // smooth: skip points with clear line
      const clear = (a: THREE.Vector3, b: THREE.Vector3) => {
        const n = Math.ceil(a.distanceTo(b) / .22);
        for (let i = 1; i < n; i++) if (collide(a.clone().lerp(b, i / n))) return false;
        return true;
      };
      const out: THREE.Vector3[] = []; let from = pos.clone();
      for (let i = 0; i < cells.length; i++) {
        if (i === cells.length - 1 || !clear(from, cells[i + 1])) { out.push(cells[i]); from = cells[i]; }
      }
      return out;
    };

    const el = renderer.domElement;
    const pointers = new Map<number, { x: number; y: number; btn: number }>();
    let downAt = 0, downPos = { x: 0, y: 0 }, pinchD = 0, pinchA = 0;
    const onKey = (down: boolean) => (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (down) keys.add(k); else keys.delete(k);
      if (down && (k === 'e' || k === 'у')) {
        const t = tablePos.find(t => Math.hypot(pos.x - t.x, pos.z - t.z) < 3.1);
        if (t) onOpenGame('poker');
      }
      if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
    };
    const kd = onKey(true), ku = onKey(false);
    window.addEventListener('keydown', kd); window.addEventListener('keyup', ku);
    el.addEventListener('contextmenu', e => e.preventDefault());
    el.addEventListener('pointerdown', e => {
      el.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, btn: e.button });
      downAt = performance.now(); downPos = { x: e.clientX, y: e.clientY };
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        pinchD = Math.hypot(a.x - b.x, a.y - b.y); pinchA = Math.atan2(b.y - a.y, b.x - a.x);
      }
    });
    el.addEventListener('pointermove', e => {
      const p = pointers.get(e.pointerId); if (!p) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      if (pointers.size === 2) {
        p.x = e.clientX; p.y = e.clientY;
        const [a, b] = [...pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y), ang = Math.atan2(b.y - a.y, b.x - a.x);
        if (pinchD) viewH = THREE.MathUtils.clamp(viewH * pinchD / d, 7, 30);
        yaw -= (ang - pinchA) * 1.4;
        pinchD = d; pinchA = ang;
        return;
      }
      if (p.btn === 2) { yaw -= dx * .008; pitch = THREE.MathUtils.clamp(pitch + dy * .005, .42, 1.25); }
      p.x = e.clientX; p.y = e.clientY;
    });
    el.addEventListener('pointerup', e => {
      const p = pointers.get(e.pointerId); pointers.delete(e.pointerId);
      if (!p || p.btn !== 0) return;
      if (performance.now() - downAt > 260 || Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y) > 7) return;
      // click to floor
      const rect = el.getBoundingClientRect();
      const ndc = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
      const ray = new THREE.Raycaster(); ray.setFromCamera(ndc, camera);
      const hit = new THREE.Vector3();
      if (ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hit)) {
        hit.x = THREE.MathUtils.clamp(hit.x, -10.5, 10.5);
        hit.z = THREE.MathUtils.clamp(hit.z, -25.5, 23.5);
        target = hit; path = findPath(hit);
      }
    });
    el.addEventListener('wheel', e => {
      e.preventDefault();
      viewH = THREE.MathUtils.clamp(viewH * (e.deltaY > 0 ? 1.1 : .91), 7, 30);
    }, { passive: false });

    const resize = () => {
      const w = mount.clientWidth || 1, h = mount.clientHeight || 1;
      renderer.setSize(w, h);
      const aspect = w / h;
      camera.left = -viewH * aspect / 2; camera.right = viewH * aspect / 2;
      camera.top = viewH / 2; camera.bottom = -viewH / 2;
      camera.updateProjectionMatrix();
    };
    resize();
    const ro = new ResizeObserver(resize); ro.observe(mount);

    const applyQuality = (q: 'low' | 'med' | 'high') => {
      renderer.setPixelRatio(q === 'low' ? 1 : q === 'med' ? Math.min(devicePixelRatio, 1.5) : Math.min(devicePixelRatio, 2));
      const shadows = q !== 'low';
      if (renderer.shadowMap.enabled !== shadows) {
        renderer.shadowMap.enabled = shadows;
        scene.traverse(o => { const m = (o as THREE.Mesh).material as THREE.Material | undefined; if (m) m.needsUpdate = true; });
      }
      sun.shadow.mapSize.set(q === 'high' ? 2048 : 1024, q === 'high' ? 2048 : 1024);
      if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
      resize();
    };
    applyQuality('med');
    apiRef.current = {
      setQuality: applyQuality,
      zoom: (f: number) => { viewH = THREE.MathUtils.clamp(viewH * f, 7, 30); },
      rotate: (d: number) => { yaw += d; },
      reset: () => { yaw = DEFAULT.yaw; pitch = DEFAULT.pitch; viewH = DEFAULT.viewH; },
      joy,
      interact: () => { const t = tablePos.find(t => Math.hypot(pos.x - t.x, pos.z - t.z) < 3.1); if (t) onOpenGame('poker'); },
    };

    let raf = 0, last = performance.now(), fpsAcc = 0, fpsN = 0, fpsT = 0, roomName = '', nearNum: number | null = null, zoomShown = 0;
    const clockT = { t: 0 };
    const loop = (now: number) => {
      camera.position.set(pos.x + Math.sin(yaw) * Math.cos(pitch) * 42, Math.sin(pitch) * 42, pos.z + Math.cos(yaw) * Math.cos(pitch) * 42);
    camera.lookAt(pos.x, .8, pos.z);
    raf = requestAnimationFrame(loop);
      const rawDt = (now - last) / 1000; const dt = Math.min(.05, rawDt); last = now;
      if (document.hidden) return;
      clockT.t += dt; const t = clockT.t;
      // movement input (camera-relative)
      let mx = 0, mz = 0;
      const fwd = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
      const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
      const iv = new THREE.Vector3();
      if (keys.has('w') || keys.has('ц') || keys.has('arrowup')) iv.add(fwd);
      if (keys.has('s') || keys.has('ы') || keys.has('arrowdown')) iv.sub(fwd);
      if (keys.has('d') || keys.has('в') || keys.has('arrowright')) iv.add(right);
      if (keys.has('a') || keys.has('ф') || keys.has('arrowleft')) iv.sub(right);
      if (joy.active && (Math.abs(joy.x) > .12 || Math.abs(joy.y) > .12)) {
        iv.add(right.clone().multiplyScalar(joy.x)).add(fwd.clone().multiplyScalar(-joy.y));
      }
      const speed = 3.4;
      if (iv.lengthSq() > 0) {
        iv.normalize(); path = []; target = null;
        mx = iv.x * speed * dt; mz = iv.z * speed * dt;
        player.rotation.y = Math.atan2(iv.x, iv.z);
        moving = true;
      } else if (path.length) {
        const goal = path[0];
        const d = goal.clone().sub(pos); d.y = 0;
        if (d.length() < .14) path.shift();
        else {
          d.normalize(); mx = d.x * speed * dt; mz = d.z * speed * dt;
          const want = Math.atan2(d.x, d.z);
          let diff = want - player.rotation.y;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          player.rotation.y += diff * Math.min(1, dt * 10);
          moving = true;
        }
      } else moving = false;
      if (moving) { moveStep(mx, mz); phase += dt * 9.5; }
      player.position.set(pos.x, 0, pos.z);
      animatePerson(player, phase, moving, t);
      player.position.y += 0; // animatePerson sets bob on group y (already at pos)
      for (const n of npcs) animatePerson(n.g, n.phase, false, t);
      // fountain water shimmer + jets pulse
      fount.traverse(o => {
        if (o.name === 'water') (o as THREE.Mesh).position.y += Math.sin(t * 2.4 + o.id) * .00035;
        if (o.name === 'jet') { const m = (o as THREE.Mesh).material as THREE.MeshPhysicalMaterial; m.opacity = .42 + Math.sin(t * 3.2 + o.id) * .1; }
      });
      chand.rotation.y = Math.sin(t * .12) * .05;
      // camera follow
      const dist = 42;
      const camPos = new THREE.Vector3(
        pos.x + Math.sin(yaw) * Math.cos(pitch) * dist,
        Math.sin(pitch) * dist,
        pos.z + Math.cos(yaw) * Math.cos(pitch) * dist);
      camera.position.lerp(camPos, Math.min(1, dt * 7));
      camera.lookAt(pos.x, .8, pos.z);
      sun.position.set(pos.x + 14, 26, pos.z + 10);
      sun.target.position.copy(pos);
      // fade walls between camera and player
      const toCam = new THREE.Vector2(Math.sin(yaw), Math.cos(yaw));
      for (const w of fadeWalls) {
        const off = new THREE.Vector2(w.cx - pos.x, w.cz - pos.z);
        const between = off.dot(toCam) > 2.2 && (w.nx * toCam.x + w.nz * toCam.y) > .35;
        const goal = between ? .13 : 1;
        w.mat.opacity += (goal - w.mat.opacity) * Math.min(1, dt * 8);
        w.mat.depthWrite = w.mat.opacity > .6;
      }
      resize();
      renderer.render(scene, camera);
      // HUD state (throttled)
      fpsAcc += rawDt; fpsN++; fpsT += rawDt;
      if (fpsT > .5) { setFps(Math.round(fpsN / fpsAcc)); fpsAcc = 0; fpsN = 0; fpsT = 0; }
      const rn = pos.z > 10 ? 'Главный вход' : pos.z > -8 ? 'Центральный холл' : 'Покерный зал';
      if (rn !== roomName) { roomName = rn; setRoom(rn); }
      const nt = tablePos.find(tt => Math.hypot(pos.x - tt.x, pos.z - tt.z) < 3.1)?.num ?? null;
      if (nt !== nearNum) { nearNum = nt; setNearTable(nt); }
      const zp = Math.round(DEFAULT.viewH / viewH * 100);
      if (Math.abs(zp - zoomShown) > 2) { zoomShown = zp; setZoomPct(zp); }
    };
    camera.position.set(pos.x + Math.sin(yaw) * Math.cos(pitch) * 42, Math.sin(pitch) * 42, pos.z + Math.cos(yaw) * Math.cos(pitch) * 42);
    camera.lookAt(pos.x, .8, pos.z);
    raf = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(raf); ro.disconnect();
      window.removeEventListener('keydown', kd); window.removeEventListener('keyup', ku);
      scene.traverse(o => {
        const m = o as THREE.Mesh;
        if (m.geometry) m.geometry.dispose();
        const mat = m.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(mat)) mat.forEach(x => { (x as any).map?.dispose?.(); x.dispose(); });
        else if (mat) { (mat as any).map?.dispose?.(); mat.dispose(); }
      });
      renderer.dispose();
      mount.removeChild(renderer.domElement);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { apiRef.current?.setQuality(quality); }, [quality]);

  const joyRef = useRef<HTMLDivElement>(null);
  const joyKnob = useRef<HTMLDivElement>(null);
  const isTouch = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;
  const joyMove = (e: React.PointerEvent) => {
    const base = joyRef.current; if (!base || !apiRef.current) return;
    const r = base.getBoundingClientRect();
    let dx = (e.clientX - (r.left + r.width / 2)) / (r.width / 2);
    let dy = (e.clientY - (r.top + r.height / 2)) / (r.height / 2);
    const len = Math.hypot(dx, dy); if (len > 1) { dx /= len; dy /= len; }
    apiRef.current.joy.x = dx; apiRef.current.joy.y = dy; apiRef.current.joy.active = true;
    if (joyKnob.current) joyKnob.current.style.transform = `translate(${dx * 34}px,${dy * 34}px)`;
  };
  const joyEnd = () => {
    if (apiRef.current) { apiRef.current.joy.active = false; apiRef.current.joy.x = 0; apiRef.current.joy.y = 0; }
    if (joyKnob.current) joyKnob.current.style.transform = 'translate(0,0)';
  };

  const btn: React.CSSProperties = {
    background: 'rgba(16,12,28,.78)', color: '#f5e7c1', border: '1px solid rgba(212,175,55,.45)',
    borderRadius: 12, padding: '8px 12px', fontWeight: 800, fontSize: 14, cursor: 'pointer', backdropFilter: 'blur(6px)',
  };
  return (
    <div style={{ position: 'absolute', inset: 0, overflow: 'hidden', background: '#0a0d18', fontFamily: 'system-ui, sans-serif' }}>
      <div ref={mountRef} style={{ position: 'absolute', inset: 0 }} />
      <div style={{ position: 'absolute', top: 12, left: 12, display: 'flex', gap: 8, alignItems: 'center', pointerEvents: 'none' }}>
        <div style={{ ...btn, pointerEvents: 'none' }}>🧊 3D Beta · {room}</div>
        <div style={{ ...btn, pointerEvents: 'none', color: '#9fe8b0' }}>{fps} FPS</div>
      </div>
      <div style={{ position: 'absolute', top: 12, right: 12, display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
        <button style={btn} onClick={() => apiRef.current?.zoom(.82)}>＋</button>
        <button style={btn} onClick={() => apiRef.current?.zoom(1.22)}>－</button>
        <button style={btn} onClick={() => apiRef.current?.rotate(Math.PI / 4)}>⟳</button>
        <button style={btn} onClick={() => apiRef.current?.reset()}>⌂ {zoomPct}%</button>
        <select value={quality} onChange={e => setQuality(e.target.value as any)} style={{ ...btn, appearance: 'none' }}>
          <option value="low">Низкая</option><option value="med">Средняя</option><option value="high">Высокая</option>
        </select>
        <button style={{ ...btn, borderColor: 'rgba(255,120,120,.6)' }} onClick={onExit}>✕ Выйти</button>
      </div>
      <div style={{ position: 'absolute', bottom: 12, left: '50%', transform: 'translateX(-50%)', ...btn, pointerEvents: 'none', fontSize: 12.5, whiteSpace: 'nowrap' }}>
        WASD · клик по полу — идти · правая кнопка — вращать камеру · колесо — зум
      </div>
      {nearTable !== null && (
        <button onClick={() => apiRef.current?.interact()} style={{
          position: 'absolute', bottom: 64, left: '50%', transform: 'translateX(-50%)',
          background: 'linear-gradient(180deg,#e8c766,#b98a2e)', color: '#241a05', border: 'none',
          borderRadius: 14, padding: '13px 22px', fontWeight: 900, fontSize: 16, cursor: 'pointer',
          boxShadow: '0 10px 28px rgba(0,0,0,.55)',
        }}>E · Сесть за покерный стол №{nearTable}</button>
      )}
      {isTouch && (
        <div ref={joyRef}
          onPointerDown={e => { (e.target as HTMLElement).setPointerCapture(e.pointerId); joyMove(e); }}
          onPointerMove={e => { if (e.buttons) joyMove(e); }}
          onPointerUp={joyEnd} onPointerCancel={joyEnd}
          style={{
            position: 'absolute', left: 22, bottom: 64, width: 118, height: 118, borderRadius: '50%',
            background: 'rgba(20,16,36,.45)', border: '1.5px solid rgba(212,175,55,.5)', touchAction: 'none',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}>
          <div ref={joyKnob} style={{ width: 52, height: 52, borderRadius: '50%', background: 'rgba(212,175,55,.75)', pointerEvents: 'none' }} />
        </div>
      )}
    </div>
  );
}
