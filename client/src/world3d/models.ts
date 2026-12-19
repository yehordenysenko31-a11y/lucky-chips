// 10.3 3D prototype: procedural detailed models (lathe/extrude/capsule/tube).
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { MAT, std, woodTex, feltTex, cardTex, faceTex, suitTex, artTex, signTex, screenTex } from './materials';

export function mesh(geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0, shadow = true) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z); m.castShadow = shadow; m.receiveShadow = true;
  return m;
}
const rbox = (w: number, h: number, d: number, r = .04) => new RoundedBoxGeometry(w, h, d, 3, Math.min(r, Math.min(w, h, d) / 2.01));
const cyl = (rt: number, rb: number, h: number, seg = 24) => new THREE.CylinderGeometry(rt, rb, h, seg);
const sph = (r: number, w = 24, h = 18) => new THREE.SphereGeometry(r, w, h);

export function column(height = 4.2, radius = .34) {
  const g = new THREE.Group();
  const marble = MAT.marbleWhite(), gold = MAT.gold();
  g.add(mesh(rbox(radius * 2.7, .22, radius * 2.7, .03), marble, 0, .11, 0));
  g.add(mesh(cyl(radius * 1.28, radius * 1.42, .2, 28), marble, 0, .32, 0));
  const torus = mesh(new THREE.TorusGeometry(radius * 1.06, .045, 12, 36), gold, 0, .46, 0);
  torus.rotation.x = Math.PI / 2; g.add(torus);
  // fluted shaft via lathe with slight entasis
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i <= 12; i++) { const t = i / 12; pts.push(new THREE.Vector2(radius * (1 - .13 * t) * (1 + .035 * Math.sin(t * Math.PI)), .42 + t * (height - 1.05))); }
  const shaft = mesh(new THREE.LatheGeometry(pts, 36), marble);
  g.add(shaft);
  for (let i = 0; i < 12; i++) { // flutes
    const a = i / 12 * Math.PI * 2;
    const f = mesh(cyl(.016, .016, height - 1.15, 6), std('#cfc6b2', .4), Math.cos(a) * radius * .97, height / 2 - .05, Math.sin(a) * radius * .97, false);
    g.add(f);
  }
  const ring2 = mesh(new THREE.TorusGeometry(radius * .95, .04, 12, 36), gold, 0, height - .58, 0);
  ring2.rotation.x = Math.PI / 2; g.add(ring2);
  g.add(mesh(cyl(radius * 1.34, radius * .9, .3, 28), marble, 0, height - .4, 0)); // echinus
  g.add(mesh(rbox(radius * 2.8, .2, radius * 2.8, .03), marble, 0, height - .14, 0)); // abacus
  return g;
}

export function sofa(color = '#5e1a24', w = 2.2) {
  const g = new THREE.Group();
  const leather = std(color, .52), dark = std('#241a12', .6);
  g.add(mesh(rbox(w, .42, .92, .1), leather, 0, .42, 0));                 // seat base
  for (const dx of [-w / 4, w / 4]) g.add(mesh(rbox(w / 2 - .08, .2, .8, .09), leather, dx, .68, .03)); // cushions
  const back = mesh(rbox(w, .85, .26, .11), leather, 0, .95, -.4); back.rotation.x = -.1; g.add(back);
  for (const dx of [-w / 4, w / 4]) { const c = mesh(rbox(w / 2 - .12, .62, .18, .09), leather, dx, 1.0, -.3); c.rotation.x = -.12; g.add(c); }
  for (const s of [-1, 1]) { // rolled arms
    const arm = mesh(new THREE.CapsuleGeometry(.17, .62, 6, 14), leather, s * (w / 2 - .05), .82, 0);
    arm.rotation.x = Math.PI / 2; g.add(arm);
    g.add(mesh(rbox(.26, .55, .9, .08), leather, s * (w / 2 - .05), .48, 0));
  }
  for (const dx of [-w / 2 + .18, w / 2 - .18]) for (const dz of [-.34, .34])
    g.add(mesh(cyl(.035, .05, .22, 10), dark, dx, .11, dz));
  // tuft buttons
  const btn = std('#2c0d13', .6);
  for (let i = 0; i < 6; i++) g.add(mesh(sph(.028, 10, 8), btn, -w / 2 + .3 + i * (w - .6) / 5, 1.02, -.19, false));
  return g;
}
export function armchair(color = '#173d2a') {
  const g = sofa(color, 1.05);
  return g;
}
export function sideTable() {
  const g = new THREE.Group();
  const wood = std('#ffffff', .45, 0, { map: woodTex('#4a2c17') });
  g.add(mesh(cyl(.42, .42, .05, 28), wood, 0, .62, 0));
  g.add(mesh(new THREE.TorusGeometry(.42, .022, 10, 36), MAT.gold(), 0, .645, 0)).children;
  g.children[g.children.length - 1].rotation.x = Math.PI / 2;
  g.add(mesh(cyl(.05, .07, .58, 14), MAT.brass(), 0, .31, 0));
  g.add(mesh(cyl(.26, .3, .05, 24), MAT.darkMetal(), 0, .03, 0));
  // glass + bottle on top
  const glass = mesh(cyl(.035, .028, .11, 14), MAT.glass(), .16, .7, .1, false);
  g.add(glass);
  g.add(mesh(cyl(.045, .045, .24, 14), std('#14532d', .15, 0, { transparent: true, opacity: .85 }), -.14, .77, -.06, false));
  g.add(mesh(cyl(.014, .03, .12, 10), std('#14532d', .15), -.14, .94, -.06, false));
  return g;
}
export function plant(scale = 1) {
  const g = new THREE.Group();
  g.add(mesh(cyl(.3, .22, .5, 20), std('#8a6a35', .35, .7), 0, .25, 0));
  g.add(mesh(new THREE.TorusGeometry(.3, .03, 10, 28), MAT.gold(), 0, .5, 0)).children;
  g.children[g.children.length - 1].rotation.x = Math.PI / 2;
  g.add(mesh(cyl(.035, .05, .8, 10), std('#3d2a16', .8), 0, .85, 0));
  const leafGeo = new THREE.ConeGeometry(.09, 1.05, 6);
  leafGeo.translate(0, .5, 0); leafGeo.scale(1, 1, .32);
  const leaves = new THREE.InstancedMesh(leafGeo, std('#1d6b3a', .75), 26);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sc = new THREE.Vector3();
  for (let i = 0; i < 26; i++) {
    const a = i / 26 * Math.PI * 2 + (i % 3) * .3, tilt = .5 + (i % 5) * .14;
    e.set(Math.sin(a) * tilt, a, Math.cos(a) * tilt); q.setFromEuler(e);
    v.set(0, 1.18 + (i % 4) * .07, 0); const s = .8 + (i % 4) * .16; sc.set(s, s, s);
    m4.compose(v, q, sc); leaves.setMatrixAt(i, m4);
  }
  leaves.castShadow = true; g.add(leaves);
  g.scale.setScalar(scale);
  return g;
}
export function painting(seed: number, hue: string, w = 1.5, h = 1.9) {
  const g = new THREE.Group();
  g.add(mesh(rbox(w + .16, h + .16, .07, .02), MAT.gold()));
  const art = mesh(new THREE.PlaneGeometry(w, h), std('#ffffff', .85, 0, { map: artTex(seed, hue) }), 0, 0, .045, false);
  g.add(art);
  return g;
}
export function signPanel(text: string, sub: string, w = 4.4, h = 1.1) {
  const g = new THREE.Group();
  g.add(mesh(rbox(w, h, .1, .03), std('#14101e', .4, .3)));
  const face = mesh(new THREE.PlaneGeometry(w - .08, h - .08),
    new THREE.MeshStandardMaterial({ map: signTex(text, sub), emissive: '#ffffff', emissiveMap: signTex(text, sub), emissiveIntensity: .55, roughness: .5 }), 0, 0, .06, false);
  g.add(face);
  return g;
}
export function sconce() {
  const g = new THREE.Group();
  g.add(mesh(rbox(.1, .34, .06, .02), MAT.gold(), 0, 0, 0));
  const arm = mesh(new THREE.TorusGeometry(.16, .022, 8, 20, Math.PI / 2), MAT.gold(), 0, .1, .1);
  g.add(arm);
  const shade = mesh(cyl(.09, .15, .2, 18), std('#f3e2b8', .6, 0, { emissive: '#ffb85c', emissiveIntensity: .9, side: THREE.DoubleSide }), 0, .24, .24, false);
  g.add(shade);
  g.add(mesh(sph(.045, 12, 10), std('#fff2cc', .3, 0, { emissive: '#ffcf87', emissiveIntensity: 2.4 }), 0, .18, .24, false));
  return g;
}
export function ropeBarrier(len = 2.6) {
  const g = new THREE.Group();
  for (const s of [-1, 1]) {
    g.add(mesh(cyl(.2, .24, .06, 20), MAT.gold(), s * len / 2, .03, 0));
    g.add(mesh(cyl(.032, .032, .92, 14), MAT.gold(), s * len / 2, .5, 0));
    g.add(mesh(sph(.07, 16, 12), MAT.gold(), s * len / 2, 1.0, 0));
  }
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-len / 2, .94, 0), new THREE.Vector3(-len / 4, .68, 0),
    new THREE.Vector3(0, .62, 0), new THREE.Vector3(len / 4, .68, 0), new THREE.Vector3(len / 2, .94, 0),
  ]);
  g.add(mesh(new THREE.TubeGeometry(curve, 32, .045, 10), MAT.velvet()));
  return g;
}
export function receptionDesk(w = 3.4) {
  const g = new THREE.Group();
  const wood = std('#ffffff', .42, 0, { map: woodTex('#3a2110') });
  g.add(mesh(rbox(w, 1.08, .85, .04), wood, 0, .54, 0));
  g.add(mesh(rbox(w + .24, .09, 1.02, .03), MAT.marbleWhite(), 0, 1.13, 0));
  g.add(mesh(rbox(w - .5, .62, .04, .02), std('#1c1410', .5), 0, .56, .44, false));
  const trim = mesh(new THREE.TorusGeometry(.3, .028, 10, 40), MAT.gold(), 0, .56, .47, false);
  g.add(trim);
  for (const dx of [-w / 4, w / 4]) { // monitors + keyboards
    g.add(mesh(rbox(.62, .4, .035, .015), MAT.darkMetal(), dx, 1.48, -.18));
    const scr = mesh(new THREE.PlaneGeometry(.56, .34),
      new THREE.MeshStandardMaterial({ map: screenTex('LUCKY CHIPS', ['Гости · 128', 'Турнир 20:00', 'VIP открыт']), emissive: '#ffffff', emissiveMap: screenTex('LUCKY CHIPS', ['Гости · 128', 'Турнир 20:00', 'VIP открыт']), emissiveIntensity: .7 }),
      dx, 1.48, -.16, false);
    g.add(scr);
    g.add(mesh(cyl(.03, .03, .22, 10), MAT.darkMetal(), dx, 1.24, -.18));
    g.add(mesh(rbox(.5, .03, .18, .01), MAT.darkMetal(), dx, 1.19, .08));
  }
  g.add(mesh(rbox(.3, .05, .22, .01), std('#f5efe0', .9), .2, 1.2, .22, false)); // papers
  const bell = mesh(sph(.07, 18, 12), MAT.chrome(), -0.3, 1.21, .26, false); bell.scale.y = .62; g.add(bell);
  return g;
}
export function fountain() {
  const g = new THREE.Group();
  const marble = MAT.marbleWhite(), gold = MAT.gold(), water = MAT.water();
  // octagonal basin via lathe with 8 segments
  const basinPts = [new THREE.Vector2(.2, 0), new THREE.Vector2(2.35, 0), new THREE.Vector2(2.5, .18), new THREE.Vector2(2.5, .62),
    new THREE.Vector2(2.32, .74), new THREE.Vector2(2.18, .6), new THREE.Vector2(2.18, .3), new THREE.Vector2(.2, .3)];
  g.add(mesh(new THREE.LatheGeometry(basinPts, 8), marble));
  const rim = mesh(new THREE.TorusGeometry(2.42, .07, 12, 8), gold, 0, .7, 0);
  rim.rotation.x = Math.PI / 2; rim.rotation.z = Math.PI / 8; g.add(rim);
  const pool = mesh(cyl(2.16, 2.16, .06, 40), water, 0, .56, 0, false);
  pool.name = 'water'; g.add(pool);
  // central tiers
  const tier = (r: number, y: number) => {
    const pts = [new THREE.Vector2(.12, 0), new THREE.Vector2(r * .82, 0), new THREE.Vector2(r, .1), new THREE.Vector2(r * .96, .2), new THREE.Vector2(r * .8, .14), new THREE.Vector2(.12, .12)];
    const t = mesh(new THREE.LatheGeometry(pts, 36), marble, 0, y, 0); g.add(t);
    const wtr = mesh(cyl(r * .86, r * .86, .035, 32), water, 0, y + .15, 0, false); wtr.name = 'water'; g.add(wtr);
    const ring = mesh(new THREE.TorusGeometry(r * .99, .028, 10, 44), gold, 0, y + .18, 0);
    ring.rotation.x = Math.PI / 2; g.add(ring);
  };
  g.add(mesh(cyl(.2, .34, .95, 20), marble, 0, 1.0, 0));
  tier(1.25, 1.42);
  g.add(mesh(cyl(.13, .2, .8, 18), marble, 0, 1.95, 0));
  tier(.78, 2.32);
  // statue: stylized figure with raised arm + sphere
  const statue = new THREE.Group(); const sm = std('#d8c9a3', .32, .65);
  const robe = mesh(new THREE.LatheGeometry([new THREE.Vector2(.3, 0), new THREE.Vector2(.2, .45), new THREE.Vector2(.14, .8), new THREE.Vector2(.17, 1.0)], 24), sm, 0, 0, 0);
  statue.add(robe);
  statue.add(mesh(sph(.13, 20, 16), sm, 0, 1.18, 0));
  const armUp = mesh(new THREE.CapsuleGeometry(.045, .5, 6, 12), sm, .24, 1.22, 0); armUp.rotation.z = -.7; statue.add(armUp);
  const armDn = mesh(new THREE.CapsuleGeometry(.045, .44, 6, 12), sm, -.24, .92, 0); armDn.rotation.z = .45; statue.add(armDn);
  statue.add(mesh(sph(.15, 20, 16), gold, .46, 1.58, 0));
  statue.position.y = 2.5; g.add(statue);
  // water jets: translucent tubes arcing out
  const jetMat = new THREE.MeshPhysicalMaterial({ color: '#bfe4ff', transparent: true, opacity: .5, roughness: .1, emissive: '#2a6ea8', emissiveIntensity: .35 });
  for (let i = 0; i < 10; i++) {
    const a = i / 10 * Math.PI * 2;
    const from = new THREE.Vector3(Math.cos(a) * .55, 2.62, Math.sin(a) * .55);
    const mid = new THREE.Vector3(Math.cos(a) * 1.35, 2.5, Math.sin(a) * 1.35);
    const to = new THREE.Vector3(Math.cos(a) * 1.95, .62, Math.sin(a) * 1.95);
    const curve = new THREE.QuadraticBezierCurve3(from, mid, to);
    const jet = mesh(new THREE.TubeGeometry(curve, 20, .022, 8), jetMat, 0, 0, 0, false);
    jet.name = 'jet'; g.add(jet);
  }
  for (let i = 0; i < 8; i++) { // inner jets to lower tier
    const a = i / 8 * Math.PI * 2 + .4;
    const curve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(Math.cos(a) * .3, 3.9, Math.sin(a) * .3),
      new THREE.Vector3(Math.cos(a) * .75, 3.75, Math.sin(a) * .75),
      new THREE.Vector3(Math.cos(a) * 1.05, 1.62, Math.sin(a) * 1.05));
    const jet = mesh(new THREE.TubeGeometry(curve, 18, .016, 8), jetMat, 0, 0, 0, false);
    jet.name = 'jet'; g.add(jet);
  }
  return g;
}
export function chandelier(r = 1.15) {
  const g = new THREE.Group();
  const gold = MAT.gold();
  g.add(mesh(cyl(.03, .03, 1.1, 10), gold, 0, .95, 0, false));
  g.add(mesh(sph(.13, 18, 14), gold, 0, .38, 0, false));
  for (const [rr, y, n] of [[r, 0, 14], [r * .66, .34, 10], [r * .36, .62, 7]] as const) {
    const ring = mesh(new THREE.TorusGeometry(rr, .032, 10, 48), gold, 0, y, 0, false);
    ring.rotation.x = Math.PI / 2; g.add(ring);
    for (let i = 0; i < n; i++) {
      const a = i / n * Math.PI * 2;
      g.add(mesh(cyl(.022, .028, .17, 8), std('#f7ead0', .5, 0, { emissive: '#ffc978', emissiveIntensity: 1.6 }),
        Math.cos(a) * rr, y + .1, Math.sin(a) * rr, false));
    }
  }
  const crystalGeo = new THREE.OctahedronGeometry(.05);
  const crystals = new THREE.InstancedMesh(crystalGeo,
    new THREE.MeshPhysicalMaterial({ color: '#eaf4ff', roughness: .05, metalness: .1, transparent: true, opacity: .88, emissive: '#9db8d8', emissiveIntensity: .35 }), 90);
  const m4 = new THREE.Matrix4();
  for (let i = 0; i < 90; i++) {
    const ring = i % 3, rr = [r, r * .66, r * .36][ring], y = [0, .34, .62][ring];
    const a = (i / 30) * Math.PI * 2 + ring;
    m4.makeTranslation(Math.cos(a) * rr, y - .14 - (i % 4) * .05, Math.sin(a) * rr);
    crystals.setMatrixAt(i, m4);
  }
  g.add(crystals);
  return g;
}
export function pokerChair(color = '#4a1420') {
  const g = new THREE.Group();
  const leather = std(color, .52), wood = std('#2e1a0c', .5);
  g.add(mesh(rbox(.56, .13, .54, .06), leather, 0, .5, 0));
  const back = mesh(rbox(.54, .66, .13, .06), leather, 0, .92, -.27); back.rotation.x = -.09; g.add(back);
  const crest = mesh(new THREE.CapsuleGeometry(.07, .4, 6, 12), leather, 0, 1.27, -.3);
  crest.rotation.z = Math.PI / 2; g.add(crest);
  for (const s of [-1, 1]) {
    const arm = mesh(new THREE.CapsuleGeometry(.05, .36, 6, 12), wood, s * .31, .72, 0);
    arm.rotation.x = Math.PI / 2; g.add(arm);
    g.add(mesh(cyl(.028, .028, .22, 10), wood, s * .31, .58, .18));
  }
  for (const dx of [-.23, .23]) for (const dz of [-.21, .21])
    g.add(mesh(cyl(.03, .04, .46, 10), wood, dx, .23, dz));
  g.add(mesh(cyl(.24, .24, .035, 20), MAT.brass(), 0, .14, 0, false));
  return g;
}
const CHIP_COLORS = ['#b91c1c', '#1d4ed8', '#15803d', '#171717', '#7c3aed', '#e8e3d5'];
export function chipStack(x: number, z: number, n: number, colorIdx: number, parent: THREE.Group) {
  const geo = cyl(.052, .052, .016, 20);
  const mat = std(CHIP_COLORS[colorIdx % CHIP_COLORS.length], .42);
  const inst = new THREE.InstancedMesh(geo, mat, n);
  const m4 = new THREE.Matrix4();
  for (let i = 0; i < n; i++) { m4.makeTranslation(x, .008 + i * .017, z); inst.setMatrixAt(i, m4); }
  inst.castShadow = true; parent.add(inst);
  // white edge dashes on top chip
  for (let i = 0; i < 6; i++) {
    const a = i / 6 * Math.PI * 2;
    parent.add(mesh(rbox(.02, .017, .012, .004), std('#f5f0e0', .5), x + Math.cos(a) * .046, .008 + (n - 1) * .017, z + Math.sin(a) * .046, false));
  }
}
export function pokerTable(num: number, felt = '#14532d') {
  const g = new THREE.Group();
  const wood = std('#ffffff', .38, 0, { map: woodTex('#4a2410') });
  // oval top via extruded ellipse shape
  const shape = new THREE.Shape(); shape.absellipse(0, 0, 1.55, .92, 0, Math.PI * 2);
  const topGeo = new THREE.ExtrudeGeometry(shape, { depth: .09, bevelEnabled: true, bevelThickness: .035, bevelSize: .05, bevelSegments: 3, curveSegments: 48 });
  topGeo.rotateX(-Math.PI / 2);
  g.add(mesh(topGeo, wood, 0, .82, 0));
  const feltShape = new THREE.Shape(); feltShape.absellipse(0, 0, 1.34, .72, 0, Math.PI * 2);
  const feltGeo = new THREE.ExtrudeGeometry(feltShape, { depth: .025, bevelEnabled: false, curveSegments: 48 });
  feltGeo.rotateX(-Math.PI / 2);
  const feltMesh = mesh(feltGeo, std('#ffffff', .96, 0, { map: feltTex(felt) }), 0, .905, 0);
  g.add(feltMesh);
  // leather rail: torus scaled to ellipse
  const rail = mesh(new THREE.TorusGeometry(1, .085, 14, 64), MAT.leatherBlack(), 0, .9, 0);
  rail.rotation.x = Math.PI / 2; rail.scale.set(1.5, .88, 1); g.add(rail);
  // pedestal legs
  for (const dx of [-.95, .95]) {
    g.add(mesh(rbox(.34, .72, .9, .05), wood, dx, .4, 0));
    g.add(mesh(rbox(.6, .09, 1.15, .03), wood, dx, .05, 0));
    g.add(mesh(new THREE.TorusGeometry(.3, .03, 10, 28), MAT.gold(), dx, .62, .47, false));
  }
  g.add(mesh(rbox(1.7, .14, .3, .04), wood, 0, .3, 0));
  // cup holders + chip trays
  for (let i = 0; i < 6; i++) {
    const a = i / 6 * Math.PI * 2 + .26;
    const x = Math.cos(a) * 1.42, z = Math.sin(a) * .8;
    g.add(mesh(cyl(.062, .052, .05, 18), MAT.darkMetal(), x, .93, z, false));
    g.add(mesh(cyl(.05, .05, .012, 18), std('#0d0d10', .6), x, .958, z, false));
  }
  // chips + cards on felt
  const top = new THREE.Group(); top.position.y = .935; g.add(top);
  chipStack(-.7, .3, 9, 0, top); chipStack(-.55, .38, 6, 1, top); chipStack(.75, -.28, 11, 3, top);
  chipStack(.6, -.4, 5, 2, top); chipStack(0, .05, 7, 4, top); chipStack(.18, -.08, 4, 5, top);
  const cards: [string, string, boolean, number, number, number][] = [
    ['A', '♠', false, -.25, .12, .4], ['K', '♥', true, -.08, .16, -.2], ['Q', '♦', true, .1, .1, .15],
    ['10', '♣', false, .42, .3, .9], ['7', '♥', true, -.5, -.3, 2.4],
  ];
  for (const [rank, suit, red, x, z, rot] of cards) {
    const card = mesh(new THREE.PlaneGeometry(.13, .185), std('#ffffff', .6, 0, { map: cardTex(rank, suit, red) }), x, .012, z, false);
    card.rotation.x = -Math.PI / 2; card.rotation.z = rot; top.add(card);
  }
  // dealer button + number plaque
  g.add(mesh(cyl(.05, .05, .02, 20), std('#f5f0e0', .4), .3, .95, -.18, false));
  const plaque = mesh(rbox(.44, .2, .03, .01), MAT.darkMetal(), 0, 1.06, -.86);
  plaque.rotation.x = -.35; g.add(plaque);
  const pface = mesh(new THREE.PlaneGeometry(.4, .16),
    new THREE.MeshStandardMaterial({ map: signTex(`ПОКЕР №${num}`, '', '#f3d98b', '#171221'), emissive: '#ffffff', emissiveMap: signTex(`ПОКЕР №${num}`, '', '#f3d98b', '#171221'), emissiveIntensity: .5 }),
    0, 1.065, -.845, false);
  pface.rotation.x = -.35; g.add(pface);
  g.add(mesh(cyl(.02, .02, .16, 8), MAT.brass(), 0, .95, -.86, false));
  return g;
}
export function pendantLamp() {
  const g = new THREE.Group();
  g.add(mesh(cyl(.018, .018, 1.5, 8), MAT.darkMetal(), 0, 1.15, 0, false));
  const shade = mesh(new THREE.CylinderGeometry(.14, .52, .42, 28, 1, true),
    std('#173d2a', .35, .55, { side: THREE.DoubleSide, emissive: '#1d5c3a', emissiveIntensity: .25 }), 0, .22, 0, false);
  g.add(shade);
  const rim = mesh(new THREE.TorusGeometry(.52, .025, 10, 40), MAT.gold(), 0, .01, 0, false);
  rim.rotation.x = Math.PI / 2; g.add(rim);
  g.add(mesh(sph(.09, 16, 12), std('#fff2cc', .3, 0, { emissive: '#ffd9a0', emissiveIntensity: 3 }), 0, .08, 0, false));
  const cone = mesh(new THREE.ConeGeometry(.95, 1.5, 28, 1, true),
    new THREE.MeshBasicMaterial({ color: '#ffdf9e', transparent: true, opacity: .07, side: THREE.DoubleSide, depthWrite: false }), 0, -.72, 0, false);
  g.add(cone);
  return g;
}

export interface PersonOpts {
  skin?: string; hair?: string; hairStyle?: 'short' | 'long' | 'bun' | 'bald' | 'cap';
  outfit?: string; dress?: boolean; beard?: boolean; female?: boolean;
  tie?: string; badge?: boolean; apron?: boolean;
}
export function person(o: PersonOpts = {}) {
  const g = new THREE.Group();
  const skin = std(o.skin ?? '#d9a37e', .62);
  const hairMat = std(o.hair ?? '#2e2018', .78);
  const outfit = o.outfit ?? '#232a3d';
  const torsoMat = o.dress ? std(outfit, .58) : std('#ffffff', .72, 0, { map: suitTex(outfit, '#f2ead8', o.tie ?? '#7f1d2d') });
  const legMat = std(o.dress ? (o.skin ?? '#d9a37e') : '#1e222c', .7);
  const shoeMat = std('#17130f', .32, .1);
  const limbs: Record<string, THREE.Group> = {};
  // legs with hip pivots
  for (const s of [-1, 1]) {
    const hip = new THREE.Group(); hip.position.set(s * .11, .88, 0);
    const leg = mesh(new THREE.CapsuleGeometry(o.dress ? .062 : .078, .62, 6, 14), legMat, 0, -.38, 0);
    hip.add(leg);
    const shoe = mesh(rbox(.11, .075, .27, .03), shoeMat, 0, -.845, .055);
    hip.add(shoe);
    if (o.dress) hip.add(mesh(cyl(.02, .028, .09, 8), shoeMat, 0, -.9, -.07)); // heel
    g.add(hip); limbs[s < 0 ? 'legL' : 'legR'] = hip;
  }
  if (o.dress) { // skirt lathe + bodice
    const skirt = mesh(new THREE.LatheGeometry([
      new THREE.Vector2(.34, 0), new THREE.Vector2(.3, .22), new THREE.Vector2(.2, .52), new THREE.Vector2(.155, .72),
    ], 28), std(outfit, .5, 0, { side: THREE.DoubleSide }), 0, .52, 0);
    g.add(skirt);
    const sash = mesh(new THREE.TorusGeometry(.165, .035, 10, 28), MAT.gold(), 0, 1.24, 0);
    sash.rotation.x = Math.PI / 2; g.add(sash);
  }
  // torso: tapered, slightly flattened
  const torso = mesh(cyl(o.female ? .185 : .215, o.dress ? .15 : .175, .66, 24), torsoMat, 0, 1.2, 0);
  torso.scale.z = .78; g.add(torso);
  const hips = mesh(sph(.19, 20, 14), o.dress ? std(outfit, .58) : std('#1e222c', .7), 0, .9, 0);
  hips.scale.set(1, .72, .8); g.add(hips);
  if (o.apron) g.add(mesh(rbox(.34, .5, .03, .01), std('#e8e2d4', .85), 0, 1.08, .155));
  if (o.badge) g.add(mesh(cyl(.035, .035, .015, 16), MAT.gold(), .13, 1.36, .15, false)).children;
  // shoulders + arms with pivots
  for (const s of [-1, 1]) {
    g.add(mesh(sph(.095, 16, 12), torsoMat, s * .24, 1.46, 0));
    const sh = new THREE.Group(); sh.position.set(s * .27, 1.44, 0);
    const upper = mesh(new THREE.CapsuleGeometry(.062, .3, 6, 14), o.dress ? skin : torsoMat, 0, -.2, 0);
    sh.add(upper);
    const fore = mesh(new THREE.CapsuleGeometry(.052, .26, 6, 14), o.dress ? skin : torsoMat, 0, -.52, .015);
    sh.add(fore);
    const cuff = mesh(cyl(.058, .058, .06, 14), std('#f2ead8', .8), 0, -.66, .02, false);
    if (!o.dress) sh.add(cuff);
    const hand = mesh(sph(.062, 14, 12), skin, 0, -.76, .03);
    hand.scale.set(.82, 1.25, .9); sh.add(hand);
    sh.rotation.z = s * .09;
    g.add(sh); limbs[s < 0 ? 'armL' : 'armR'] = sh;
  }
  // neck + head
  g.add(mesh(cyl(.055, .065, .14, 14), skin, 0, 1.58, 0));
  const head = new THREE.Group(); head.position.y = 1.74;
  const skull = mesh(sph(.155, 28, 22), skin, 0, 0, 0);
  skull.scale.set(.92, 1.12, .98); head.add(skull);
  const jaw = mesh(sph(.115, 20, 14), skin, 0, -.085, .028);
  jaw.scale.set(.9, .82, .92); head.add(jaw);
  for (const s of [-1, 1]) head.add(mesh(sph(.032, 10, 8), skin, s * .142, -.01, 0, false)); // ears
  const face = mesh(new THREE.PlaneGeometry(.235, .235),
    new THREE.MeshStandardMaterial({ map: faceTex(o.skin ?? '#d9a37e', { female: o.female, beard: o.beard }), transparent: true, roughness: .65 }),
    0, -.005, .143, false);
  head.add(face);
  // hair
  const style = o.hairStyle ?? (o.female ? 'long' : 'short');
  if (style !== 'bald') {
    const cap = mesh(sph(.163, 28, 20, ), hairMat, 0, .035, -.022);
    cap.scale.set(.96, 1.08, 1.02);
    // cut face opening by overlaying skin? use partial sphere instead:
    cap.geometry = new THREE.SphereGeometry(.163, 28, 20, Math.PI * .72, Math.PI * 1.56, 0, Math.PI * .62);
    head.add(cap);
    const top = mesh(sph(.16, 24, 16), hairMat, 0, .075, -.03);
    top.scale.set(.95, .72, 1); head.add(top);
    if (style === 'long') {
      const back = mesh(rbox(.27, .62, .1, .05), hairMat, 0, -.3, -.13);
      head.add(back);
      for (const s of [-1, 1]) head.add(mesh(new THREE.CapsuleGeometry(.045, .34, 6, 12), hairMat, s * .145, -.22, .02));
    }
    if (style === 'bun') head.add(mesh(sph(.085, 16, 12), hairMat, 0, .17, -.11));
    if (style === 'cap') {
      const brim = mesh(cyl(.17, .19, .035, 24), std('#1c2430', .6), 0, .1, .1);
      brim.scale.z = 1.25; head.add(brim);
      head.add(mesh(cyl(.028, .028, .02, 12), MAT.gold(), 0, .13, .16, false));
    }
  }
  g.add(head);
  g.userData.limbs = limbs; g.userData.head = head;
  return g;
}
export function animatePerson(g: THREE.Group, phase: number, moving: boolean, t: number) {
  const l = g.userData.limbs as Record<string, THREE.Group>;
  if (!l) return;
  const swing = moving ? Math.sin(phase) * .62 : 0;
  const idle = Math.sin(t * 1.6 + phase) * .03;
  l.legL.rotation.x = swing; l.legR.rotation.x = -swing;
  l.armL.rotation.x = -swing * .8 + idle; l.armR.rotation.x = swing * .8 - idle;
  g.position.y = moving ? Math.abs(Math.cos(phase)) * .045 : Math.sin(t * 1.6 + phase) * .008;
}
