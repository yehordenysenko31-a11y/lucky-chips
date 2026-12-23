// 10.6: additional procedural detailed models. Every model faces +z and
// stands with its origin on the floor at its centre (nameSprite excepted:
// it returns a Sprite anchored by its bottom-centre, ready to sit on a head).
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mesh, chipStack, signPanel } from './models';
import { MAT, std, woodTex, feltTex, cardTex, signTex, screenTex, marbleTex, getTextureScale } from './materials';

// ---------------------------------------------------------------- helpers
const rbox = (w: number, h: number, d: number, r = .04) =>
  new RoundedBoxGeometry(w, h, d, 3, Math.min(r, Math.min(w, h, d) / 2.01));
const cyl = (rt: number, rb: number, h: number, seg = 24) => new THREE.CylinderGeometry(rt, rb, h, seg);
const sph = (r: number, w = 20, h = 14) => new THREE.SphereGeometry(r, w, h);
const wood = (base = '#4a2410') => std('#ffffff', .4, 0, { map: woodTex(base) });
const felt = (color = '#14532d') => std('#ffffff', .96, 0, { map: feltTex(color) });
const glow = (color: string, i = 1.4) => std(color, .4, 0, { emissive: color, emissiveIntensity: i });
// deterministic pseudo-random (stable layouts between reloads)
const rng = (seed: number) => { let s = seed % 2147483647; if (s <= 0) s += 2147483646; return () => (s = s * 16807 % 2147483647) / 2147483647; };

function canvasTex(w0: number, h0: number, draw: (g: CanvasRenderingContext2D, w: number, h: number) => void) {
  // 10.9: honour the texture-size setting like materials.ts does.
  const scale = getTextureScale();
  const w = Math.max(32, Math.round(w0 * scale));
  const h = Math.max(32, Math.round(h0 * scale));
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d')!;
  g.scale(w / w0, h / h0); draw(g, w0, h0);
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = scale <= 0.5 ? 2 : scale < 2 ? 4 : 8; t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}
/** Flat printed surface (betting layout / screen art) lying on a tabletop. */
function layoutPlane(w: number, d: number, tex: THREE.Texture, rough = .92) {
  const m = mesh(new THREE.PlaneGeometry(w, d), std('#ffffff', rough, 0, { map: tex }), 0, 0, 0, false);
  m.rotation.x = -Math.PI / 2;
  return m;
}
/** Upright emissive printed panel facing +z. */
function facePlane(w: number, h: number, tex: THREE.Texture, emissive = 0) {
  const mat = emissive > 0
    ? new THREE.MeshStandardMaterial({ map: tex, emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: emissive, roughness: .5 })
    : std('#ffffff', .55, 0, { map: tex });
  return mesh(new THREE.PlaneGeometry(w, h), mat, 0, 0, 0, false);
}
function torusFlat(r: number, tube: number, mat: THREE.Material, x = 0, y = 0, z = 0, seg = 48) {
  const t = mesh(new THREE.TorusGeometry(r, tube, 12, seg), mat, x, y, z);
  t.rotation.x = Math.PI / 2;
  return t;
}
/** Extruded ellipse slab; top face ends up at y + depth (+ bevel). */
function ellipseSlab(rx: number, rz: number, depth: number, mat: THREE.Material, bevel = .03) {
  const shape = new THREE.Shape(); shape.absellipse(0, 0, rx, rz, 0, Math.PI * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 56,
  });
  geo.rotateX(-Math.PI / 2); // shape +y -> world -z, extrusion -> +y
  return mesh(geo, mat);
}
/** Padded rail following an ellipse (full, or the front arc when arcOnly). */
function ellipseRail(rx: number, rz: number, tube: number, mat: THREE.Material, arcOnly = false) {
  const pts: THREE.Vector3[] = [];
  const n = arcOnly ? 40 : 64;
  for (let i = 0; i <= n; i++) {
    const a = arcOnly ? (i / n) * Math.PI : (i / n) * Math.PI * 2; // 0..PI sweeps the +z half
    pts.push(new THREE.Vector3(Math.cos(a) * rx, 0, Math.sin(a) * rz));
  }
  const curve = new THREE.CatmullRomCurve3(pts, !arcOnly);
  return mesh(new THREE.TubeGeometry(curve, arcOnly ? 64 : 96, tube, 14, !arcOnly), mat);
}
/** Playing card lying flat (rot = spin on the felt). */
function flatCard(rank: string, suit: string, red: boolean, x: number, z: number, rot: number, s = 1) {
  const g = new THREE.Group();
  g.add(mesh(rbox(.13 * s, .004, .185 * s, .012 * s), std('#f3eddc', .7), 0, .002, 0, false));
  const face = layoutPlane(.125 * s, .18 * s, cardTex(rank, suit, red), .6);
  face.position.y = .005; g.add(face);
  g.position.set(x, 0, z); g.rotation.y = rot;
  return g;
}
/** Card back (burgundy lattice) lying flat. */
function cardBack(x: number, z: number, rot: number, s = 1) {
  const tex = canvasTex(128, 180, (g, w, h) => {
    g.fillStyle = '#6d1220'; g.beginPath(); g.roundRect(2, 2, w - 4, h - 4, 12); g.fill();
    g.strokeStyle = '#c9a44a'; g.lineWidth = 3; g.strokeRect(10, 10, w - 20, h - 20);
    g.strokeStyle = 'rgba(243,217,139,.5)'; g.lineWidth = 1.5;
    for (let i = -h; i < w; i += 14) {
      g.beginPath(); g.moveTo(i, 0); g.lineTo(i + h, h); g.stroke();
      g.beginPath(); g.moveTo(i + h, 0); g.lineTo(i, h); g.stroke();
    }
    g.fillStyle = '#f3d98b'; g.font = '44px Georgia'; g.textAlign = 'center'; g.fillText('♠', w / 2, h / 2 + 16);
  });
  const g = new THREE.Group();
  g.add(mesh(rbox(.13 * s, .004, .185 * s, .012 * s), std('#f3eddc', .7), 0, .002, 0, false));
  const face = layoutPlane(.125 * s, .18 * s, tex, .6);
  face.position.y = .005; g.add(face);
  g.position.set(x, 0, z); g.rotation.y = rot;
  return g;
}
/** Two turned pedestal legs + stretcher, as used by the big tables. */
function pedestals(g: THREE.Group, dx: number, depth: number, mat: THREE.Material) {
  for (const s of [-1, 1]) {
    g.add(mesh(rbox(.34, .7, depth, .05), mat, s * dx, .42, 0));
    g.add(mesh(rbox(.62, .1, depth + .28, .03), mat, s * dx, .05, 0));
    g.add(mesh(rbox(.44, .09, depth + .1, .03), mat, s * dx, .79, 0));
    const medallion = mesh(new THREE.TorusGeometry(.17, .026, 10, 32), MAT.gold(), s * dx, .45, depth / 2 + .01, false);
    g.add(medallion);
  }
  g.add(mesh(rbox(dx * 2, .15, .3, .04), mat, 0, .3, 0));
}

// ---------------------------------------------------------------- roulette
const ROULETTE_ORDER = [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26];
const RED_NUMS = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);

function rouletteLayoutTex() {
  return canvasTex(1024, 512, (g, w, h) => {
    g.fillStyle = '#0e4d2a'; g.fillRect(0, 0, w, h);
    const r = rng(41);
    for (let i = 0; i < 9000; i++) { g.fillStyle = `rgba(${r() > .5 ? '255,255,240' : '0,0,0'},${r() * .07})`; g.fillRect(r() * w, r() * h, 2, 2); }
    g.strokeStyle = '#e8e2d0'; g.lineWidth = 3; g.textAlign = 'center'; g.textBaseline = 'middle';
    // number grid: 12 columns x 3 rows, zero on the left
    const gx = 92, gy = 58, cw = 66, ch = 86;
    g.fillStyle = '#15803d'; g.fillRect(22, gy, 64, ch * 3); g.strokeRect(22, gy, 64, ch * 3);
    g.fillStyle = '#fff'; g.font = '700 44px Georgia'; g.fillText('0', 54, gy + ch * 1.5);
    for (let col = 0; col < 12; col++) for (let row = 0; row < 3; row++) {
      const n = col * 3 + (3 - row);
      const x = gx + col * cw, y = gy + row * ch;
      g.fillStyle = RED_NUMS.has(n) ? '#b91c1c' : '#17181c';
      g.beginPath(); g.ellipse(x + cw / 2, y + ch / 2, cw / 2 - 5, ch / 2 - 6, 0, 0, 7); g.fill();
      g.strokeRect(x, y, cw, ch);
      g.fillStyle = '#fff'; g.font = '700 36px Georgia'; g.fillText(String(n), x + cw / 2, y + ch / 2);
    }
    for (let row = 0; row < 3; row++) { // 2 to 1 column bets
      const x = gx + 12 * cw, y = gy + row * ch;
      g.strokeRect(x, y, 62, ch);
      g.save(); g.translate(x + 31, y + ch / 2); g.rotate(-Math.PI / 2);
      g.fillStyle = '#f3d98b'; g.font = '600 24px Georgia'; g.fillText('2 to 1', 0, 0); g.restore();
    }
    // dozens + even-money row
    const labels = ['1st 12', '2nd 12', '3rd 12'];
    labels.forEach((t, i) => {
      const x = gx + i * cw * 4, y = gy + ch * 3 + 8;
      g.strokeRect(x, y, cw * 4, 52);
      g.fillStyle = '#f3d98b'; g.font = '600 30px Georgia'; g.fillText(t, x + cw * 2, y + 27);
    });
    const outside: [string, string][] = [['1–18', ''], ['EVEN', ''], ['◆', '#b91c1c'], ['◆', '#17181c'], ['ODD', ''], ['19–36', '']];
    outside.forEach(([t, col], i) => {
      const x = gx + i * cw * 2, y = gy + ch * 3 + 68;
      g.strokeRect(x, y, cw * 2, 52);
      g.fillStyle = col || '#f3d98b'; g.font = '600 30px Georgia'; g.fillText(t, x + cw, y + 27);
    });
    g.fillStyle = 'rgba(243,217,139,.85)'; g.font = 'italic 600 26px Georgia';
    g.fillText('· LUCKY CHIPS · ROULETTE ·', w / 2, 30);
  });
}

export function rouletteTable() {
  const g = new THREE.Group();
  const woodMat = wood('#3d1e0e');
  const top = ellipseSlab(1.95, 1.02, .1, woodMat, .04); top.position.y = .76; g.add(top);
  const cloth = ellipseSlab(1.8, .9, .02, felt('#0e4d2a'), 0); cloth.position.y = .885; g.add(cloth);
  const rail = ellipseRail(1.9, .97, .075, MAT.leatherRed()); rail.position.y = .9; g.add(rail);
  pedestals(g, 1.15, .95, woodMat);

  // betting layout on the right two thirds
  const layout = layoutPlane(1.95, .92, rouletteLayoutTex());
  layout.position.set(.55, .908, 0); g.add(layout);

  // ---- wheel (left end)
  const wheel = new THREE.Group(); wheel.position.set(-1.18, .9, 0); g.add(wheel);
  const bowlPts = [new THREE.Vector2(.18, 0), new THREE.Vector2(.52, 0), new THREE.Vector2(.62, .06),
    new THREE.Vector2(.66, .16), new THREE.Vector2(.63, .2), new THREE.Vector2(.56, .13), new THREE.Vector2(.3, .07), new THREE.Vector2(.18, .06)];
  wheel.add(mesh(new THREE.LatheGeometry(bowlPts, 48), woodMat));
  wheel.add(torusFlat(.64, .032, MAT.gold(), 0, .19, 0, 56));
  wheel.add(mesh(cyl(.55, .55, .025, 48), std('#241a12', .45), 0, .085, 0)); // rotor disc
  wheel.add(torusFlat(.55, .016, MAT.brass(), 0, .1, 0, 56));
  // 37 pockets in European order, green zero
  const pocketMats = { red: std('#b91c1c', .5), black: std('#17181c', .5), green: std('#15803d', .5) };
  const pocketGeo = rbox(.062, .035, .13, .008);
  const sepGeo = rbox(.008, .05, .13, .003);
  ROULETTE_ORDER.forEach((n, i) => {
    const a = i / 37 * Math.PI * 2;
    const mat = n === 0 ? pocketMats.green : RED_NUMS.has(n) ? pocketMats.red : pocketMats.black;
    const p = mesh(pocketGeo, mat, Math.cos(a) * .465, .115, Math.sin(a) * .465, false);
    p.rotation.y = -a + Math.PI / 2; wheel.add(p);
    const sep = mesh(sepGeo, MAT.chrome(), Math.cos(a + Math.PI / 37) * .465, .12, Math.sin(a + Math.PI / 37) * .465, false);
    sep.rotation.y = -(a + Math.PI / 37) + Math.PI / 2; wheel.add(sep);
  });
  // centre cone + cross handles
  const conePts = [new THREE.Vector2(.3, 0), new THREE.Vector2(.24, .05), new THREE.Vector2(.1, .16), new THREE.Vector2(.055, .24), new THREE.Vector2(.02, .27)];
  wheel.add(mesh(new THREE.LatheGeometry(conePts, 40), MAT.brass(), 0, .09, 0));
  for (let i = 0; i < 4; i++) {
    const a = i / 4 * Math.PI * 2 + .4;
    const arm = mesh(new THREE.CapsuleGeometry(.02, .3, 6, 12), MAT.gold(), Math.cos(a) * .2, .33, Math.sin(a) * .2);
    arm.rotation.z = Math.PI / 2; arm.rotation.y = -a; wheel.add(arm);
    wheel.add(mesh(sph(.038, 14, 10), MAT.gold(), Math.cos(a) * .37, .33, Math.sin(a) * .37));
  }
  wheel.add(mesh(sph(.055, 16, 12), MAT.gold(), 0, .38, 0));
  // ball resting on the track + diamond deflectors
  wheel.add(mesh(sph(.032, 16, 12), std('#f7f3e8', .25), .58, .17, .18));
  for (let i = 0; i < 8; i++) {
    const a = i / 8 * Math.PI * 2 + .2;
    const d = mesh(new THREE.OctahedronGeometry(.028), MAT.chrome(), Math.cos(a) * .6, .15, Math.sin(a) * .6, false);
    d.scale.y = .55; wheel.add(d);
  }

  // chips on the layout + glass dolly marking the winning number
  const topG = new THREE.Group(); topG.position.y = .91; g.add(topG);
  chipStack(.25, -.28, 8, 0, topG); chipStack(.42, .18, 5, 1, topG);
  chipStack(1.05, -.05, 11, 3, topG); chipStack(1.35, .3, 6, 4, topG);
  chipStack(-.05, .34, 4, 2, topG); chipStack(1.6, -.34, 7, 5, topG);
  const dolly = mesh(cyl(.035, .05, .09, 18), MAT.glass(), .78, .955, -.3, false);
  g.add(dolly);
  g.add(mesh(sph(.028, 12, 10), MAT.glass(), .78, 1.01, -.3, false));
  return g;
}

// ---------------------------------------------------------------- blackjack
function blackjackLayoutTex() {
  return canvasTex(1024, 640, (g, w, h) => {
    g.fillStyle = '#14532d'; g.fillRect(0, 0, w, h);
    const r = rng(83);
    for (let i = 0; i < 12000; i++) { g.fillStyle = `rgba(${r() > .5 ? '255,255,240' : '0,0,0'},${r() * .07})`; g.fillRect(r() * w, r() * h, 2, 2); }
    g.strokeStyle = '#e8e2d0'; g.lineWidth = 4; g.textAlign = 'center';
    // insurance arc + payout arc (dealer is at the top of the canvas)
    g.beginPath(); g.arc(w / 2, -60, 430, Math.PI * .22, Math.PI * .78); g.stroke();
    g.beginPath(); g.arc(w / 2, -60, 560, Math.PI * .2, Math.PI * .8); g.stroke();
    g.fillStyle = '#f3d98b'; g.font = '700 40px Georgia';
    g.fillText('INSURANCE PAYS 2 TO 1', w / 2, 300);
    g.font = '700 46px Georgia'; g.fillStyle = '#fff';
    g.fillText('BLACKJACK PAYS 3 TO 2', w / 2, 392);
    g.font = 'italic 600 30px Georgia'; g.fillStyle = 'rgba(243,217,139,.9)';
    g.fillText('Dealer must stand on all 17s', w / 2, 442);
    // seven betting circles along the curved edge
    for (let i = 0; i < 7; i++) {
      const a = Math.PI * (0.14 + i * 0.12);
      const x = w / 2 + Math.cos(a) * 415, y = 120 + Math.sin(a) * 415;
      g.strokeStyle = '#e8e2d0'; g.lineWidth = 4;
      g.beginPath(); g.arc(x, y, 52, 0, 7); g.stroke();
      g.strokeStyle = 'rgba(201,164,74,.8)'; g.lineWidth = 2;
      g.beginPath(); g.arc(x, y, 42, 0, 7); g.stroke();
    }
  });
}

export function blackjackTable() {
  const g = new THREE.Group();
  const woodMat = wood('#3d1e0e');
  const RX = 1.85, RZ = 1.12;
  // D-shaped top: straight dealer edge at -z, curved player edge at +z
  const dShape = (rx: number, rz: number) => {
    const s = new THREE.Shape();
    s.moveTo(-rx, 0); s.lineTo(rx, 0);
    s.absellipse(0, 0, rx, rz, 0, -Math.PI, true); // shape -y -> world +z
    s.closePath();
    return s;
  };
  const topGeo = new THREE.ExtrudeGeometry(dShape(RX, RZ), {
    depth: .1, bevelEnabled: true, bevelThickness: .035, bevelSize: .04, bevelSegments: 3, curveSegments: 56,
  });
  topGeo.rotateX(-Math.PI / 2);
  g.add(mesh(topGeo, woodMat, 0, .76, -.28));
  // printed felt, UVs remapped from shape space
  const feltTexBj = blackjackLayoutTex();
  feltTexBj.repeat.set(1 / (RX * 2), 1 / RZ); feltTexBj.offset.set(.5, 0);
  const feltGeo = new THREE.ShapeGeometry(dShape(RX - .14, RZ - .13), 48);
  feltGeo.rotateX(-Math.PI / 2);
  g.add(mesh(feltGeo, std('#ffffff', .96, 0, { map: feltTexBj }), 0, .9, -.28, false));
  const rail = ellipseRail(RX - .03, RZ - .03, .08, MAT.leatherBlack(), true);
  rail.position.set(0, .9, -.28); g.add(rail);
  g.add(mesh(rbox(RX * 2 - .1, .13, .16, .05), MAT.leatherBlack(), 0, .9, -.3)); // dealer-side rail
  pedestals(g, 1.1, .8, woodMat);

  const topG = new THREE.Group(); topG.position.y = .905; g.add(topG);
  // dealer chip tray with rows of chips
  const tray = mesh(rbox(1.15, .05, .3, .02), std('#1c1410', .45), -.15, .025, -.42);
  topG.add(tray);
  for (let row = 0; row < 2; row++) for (let i = 0; i < 6; i++)
    chipStack(-.62 + i * .19, -.48 + row * .13, 5 + ((i + row) % 4), i + row * 2, topG);
  // card shoe (right of dealer) with a fan of cards
  const shoe = new THREE.Group(); shoe.position.set(1.28, 0, -.38); shoe.rotation.y = -.5; topG.add(shoe);
  shoe.add(mesh(rbox(.3, .035, .46, .015), MAT.darkMetal(), 0, .02, 0));
  for (const s of [-1, 1]) {
    const wall = mesh(rbox(.02, .2, .44, .008), MAT.glass(), s * .14, .12, 0, false);
    shoe.add(wall);
  }
  const shoeBack = mesh(rbox(.3, .24, .03, .01), MAT.darkMetal(), 0, .12, -.22);
  shoeBack.rotation.x = .28; shoe.add(shoeBack);
  for (let i = 0; i < 5; i++) {
    const c = cardBack(0, .1 - i * .055, 0, 1.5);
    c.position.y = .045 + i * .012; c.rotation.x = -.16;
    shoe.add(c);
  }
  // discard tray (left) with spent cards
  const discard = mesh(rbox(.34, .1, .26, .02), MAT.glass(), -1.3, .05, -.4, false);
  topG.add(discard);
  const spent = flatCard('9', '♣', false, -1.3, -.4, .3, 1.15); spent.position.y = .1; topG.add(spent);
  // hands in play: dealer pair + three player spots
  topG.add(flatCard('A', '♠', false, .18, -.18, .06, 1.15));
  const hole = cardBack(.34, -.16, -.12, 1.15); topG.add(hole);
  const hands: [string, string, boolean, number, number][] = [
    ['K', '♥', true, -1.05, .42], ['8', '♦', true, -1.05, .42],
    ['10', '♠', false, 0, .62], ['7', '♣', false, 0, .62],
    ['Q', '♠', false, 1.05, .42], ['5', '♥', true, 1.05, .42],
  ];
  hands.forEach(([rank, suit, red, x, z], i) => {
    const c = flatCard(rank, suit, red, x + (i % 2) * .13 - .06, z - (i % 2) * .03, (i % 2 ? -.18 : .12), 1.15);
    c.position.y = (i % 2) * .006; topG.add(c);
  });
  chipStack(-1.05, .16, 7, 0, topG); chipStack(0, .34, 10, 3, topG); chipStack(1.05, .16, 5, 1, topG);
  // cup holders on the rail
  for (let i = 0; i < 5; i++) {
    const a = Math.PI * (.16 + i * .17);
    const x = Math.cos(a) * (RX - .06), z = -.28 + Math.sin(a) * (RZ - .06);
    g.add(mesh(cyl(.06, .05, .05, 16), MAT.darkMetal(), x, .94, z, false));
  }
  return g;
}

// ---------------------------------------------------------------- dice / craps
function crapsLayoutTex() {
  return canvasTex(1024, 512, (g, w, h) => {
    g.fillStyle = '#0f5132'; g.fillRect(0, 0, w, h);
    const r = rng(97);
    for (let i = 0; i < 10000; i++) { g.fillStyle = `rgba(${r() > .5 ? '255,255,240' : '0,0,0'},${r() * .07})`; g.fillRect(r() * w, r() * h, 2, 2); }
    g.strokeStyle = '#e8e2d0'; g.lineWidth = 3; g.textAlign = 'center'; g.textBaseline = 'middle';
    // centre proposition box
    g.strokeRect(w / 2 - 170, 90, 340, h - 180);
    g.fillStyle = '#f3d98b'; g.font = '700 44px Georgia'; g.fillText('ANY SEVEN', w / 2, 150);
    g.font = '600 30px Georgia'; g.fillStyle = '#fff';
    g.fillText('4 · 3 TO 1', w / 2, 225); g.fillText('HARDWAYS', w / 2, 290);
    g.fillText('6 · 8', w / 2, 345); g.fillText('ANY CRAPS', w / 2, 415);
    // point numbers along both long sides
    const points = ['4', '5', 'SIX', '8', 'NINE', '10'];
    for (const side of [0, 1]) {
      points.forEach((p, i) => {
        const x = 90 + i * 142, y = side ? h - 52 : 52;
        g.strokeRect(x - 62, y - 34, 124, 68);
        g.fillStyle = '#fff'; g.font = '700 38px Georgia'; g.fillText(p, x, y);
      });
      g.fillStyle = '#f3d98b'; g.font = '700 34px Georgia';
      g.fillText('PASS LINE', 200, side ? h - 128 : 128);
      g.fillText("DON'T PASS", w - 200, side ? h - 128 : 128);
      g.strokeRect(46, side ? h - 168 : 100, 300, 56);
      g.strokeRect(w - 346, side ? h - 168 : 100, 300, 56);
      g.strokeStyle = '#e8e2d0';
      g.beginPath(); g.arc(side ? 120 : w - 120, side ? 150 : h - 150, 44, 0, 7); g.stroke();
      g.fillStyle = '#fff'; g.font = '700 30px Georgia';
      g.fillText('FIELD', side ? 120 : w - 120, side ? 150 : h - 150);
    }
  });
}
/** One big die; pips on top/front/right show the given faces. */
function bigDie(size: number, top: number, front: number, right: number) {
  const g = new THREE.Group();
  const body = mesh(rbox(size, size, size, size * .14),
    std('#c81e2b', .28, 0, { transparent: true, opacity: .94 }));
  g.add(body);
  const pipMat = std('#ffffff', .45);
  const pipGeo = cyl(size * .085, size * .085, .006, 14);
  const spots: Record<number, [number, number][]> = {
    1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]],
    4: [[-1, -1], [1, -1], [-1, 1], [1, 1]],
    5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]],
    6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]],
  };
  const o = size * .27, half = size / 2 + .002;
  for (const [dx, dy] of spots[top]) g.add(mesh(pipGeo, pipMat, dx * o, half, dy * o, false));
  for (const [dx, dy] of spots[front]) {
    const p = mesh(pipGeo, pipMat, dx * o, dy * o, half, false); p.rotation.x = Math.PI / 2; g.add(p);
  }
  for (const [dz, dy] of spots[right]) {
    const p = mesh(pipGeo, pipMat, half, dy * o, dz * o, false); p.rotation.z = Math.PI / 2; g.add(p);
  }
  return g;
}

export function diceTable() {
  const g = new THREE.Group();
  const woodMat = wood('#3d1e0e');
  const W = 3.3, D = 1.65;
  g.add(mesh(rbox(W, .16, D, .05), woodMat, 0, .78, 0));                    // apron slab
  const layout = layoutPlane(W - .34, D - .34, crapsLayoutTex());
  layout.position.y = .865; g.add(layout);
  // high padded rails with a wooden cap
  for (const s of [-1, 1]) {
    g.add(mesh(rbox(W, .3, .14, .05), MAT.leatherGreen(), 0, .98, s * (D / 2 - .07)));
    g.add(mesh(rbox(.14, .3, D - .2, .05), MAT.leatherGreen(), s * (W / 2 - .07), .98, 0));
    g.add(mesh(rbox(W + .06, .05, .2, .02), woodMat, 0, 1.15, s * (D / 2 - .07)));
    g.add(mesh(rbox(.2, .05, D - .14, .02), woodMat, s * (W / 2 - .07), 1.15, 0));
  }
  // pyramid rubber on the inside of both ends
  const pyrGeo = new THREE.ConeGeometry(.045, .07, 4);
  const pyrs = new THREE.InstancedMesh(pyrGeo, std('#123d27', .85), 2 * 6 * 3);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  let pi = 0;
  for (const s of [-1, 1]) for (let row = 0; row < 3; row++) for (let i = 0; i < 6; i++) {
    e.set(0, Math.PI / 4, s * Math.PI / 2); q.setFromEuler(e);
    m4.compose(new THREE.Vector3(s * (W / 2 - .17), .93 + row * .11, -.55 + i * .22),
      q, new THREE.Vector3(1, 1, 1));
    pyrs.setMatrixAt(pi++, m4);
  }
  pyrs.castShadow = true; g.add(pyrs);
  pedestals(g, 1.25, 1.05, woodMat);
  // chip racks along the rails
  const topG = new THREE.Group(); topG.position.y = .87; g.add(topG);
  for (let i = 0; i < 5; i++) {
    chipStack(-1.15 + i * .24, .52, 4 + (i % 4), i, topG);
    chipStack(.45 + i * .24, -.52, 5 + ((i + 2) % 4), i + 2, topG);
  }
  chipStack(-.2, .1, 6, 0, topG); chipStack(.35, -.18, 4, 4, topG);
  // the two big dice, mid-roll near the far end
  const d1 = bigDie(.3, 5, 3, 2); d1.position.set(1.05, 1.02, .22); d1.rotation.y = .5; g.add(d1);
  const d2 = bigDie(.3, 2, 6, 4); d2.position.set(1.42, 1.02, -.18); d2.rotation.y = -.35; g.add(d2);
  // ON puck + dealer's stick resting across the rail
  const puck = mesh(cyl(.075, .075, .035, 24), std('#f5f0e0', .4), -.85, .89, -.3, false);
  g.add(puck);
  const puckFace = layoutPlane(.13, .13, canvasTex(128, 128, (cg) => {
    cg.fillStyle = '#f5f0e0'; cg.beginPath(); cg.arc(64, 64, 62, 0, 7); cg.fill();
    cg.fillStyle = '#17181c'; cg.font = '700 52px Georgia'; cg.textAlign = 'center'; cg.fillText('ON', 64, 82);
  }));
  puckFace.position.set(-.85, .91, -.3); g.add(puckFace);
  const stick = mesh(cyl(.012, .017, 1.5, 10), wood('#8a5a2e'), -.55, 1.12, .62);
  stick.rotation.z = Math.PI / 2.25; stick.rotation.y = .35; g.add(stick);
  return g;
}

// ---------------------------------------------------------------- hi-lo stand
function bigUprightCard(rank: string, suit: string, red: boolean, arrowUp: boolean) {
  const g = new THREE.Group();
  g.add(mesh(rbox(.52, .74, .03, .035), std('#f3eddc', .6)));
  const face = facePlane(.5, .72, cardTex(rank, suit, red));
  face.position.z = .017; g.add(face);
  // glowing arrow badge in the corner
  const badgeTex = canvasTex(128, 128, (cg) => {
    cg.fillStyle = arrowUp ? '#15803d' : '#b91c1c';
    cg.beginPath(); cg.arc(64, 64, 58, 0, 7); cg.fill();
    cg.strokeStyle = '#f3d98b'; cg.lineWidth = 6; cg.stroke();
    cg.fillStyle = '#fff'; cg.font = '700 64px system-ui'; cg.textAlign = 'center';
    cg.fillText(arrowUp ? '↑' : '↓', 64, 88);
  });
  const badge = facePlane(.2, .2, badgeTex, .7);
  badge.position.set(.2, .3, .03); g.add(badge);
  return g;
}

export function hiloStand() {
  const g = new THREE.Group();
  const bodyMat = std('#1d1626', .38, .35);
  // plinth + tapered pedestal (lathe) + slanted console
  g.add(mesh(cyl(.52, .6, .1, 36), MAT.darkMetal(), 0, .05, 0));
  g.add(torusFlat(.55, .025, MAT.gold(), 0, .1, 0, 44));
  const pedPts = [new THREE.Vector2(.34, 0), new THREE.Vector2(.26, .3), new THREE.Vector2(.22, .72), new THREE.Vector2(.3, .92)];
  g.add(mesh(new THREE.LatheGeometry(pedPts, 36), bodyMat, 0, .1, 0));
  const console_ = mesh(rbox(1.25, .62, .3, .06), bodyMat, 0, 1.22, .02);
  console_.rotation.x = -.32; g.add(console_);
  const screen = facePlane(1.08, .46, screenTex('HI-LO', ['Выше или ниже?', 'Множитель ×2.4', 'Банк 12 500']), .75);
  screen.position.set(0, 1.3, .16); screen.rotation.x = -.32; g.add(screen);
  // gold trim + glowing buttons + coin slot
  const trim = mesh(rbox(1.29, .05, .32, .02), MAT.gold(), 0, .96, .1);
  trim.rotation.x = -.32; g.add(trim);
  const btnUp = mesh(cyl(.075, .085, .05, 24), glow('#22c55e', 1.1), -.32, .99, .24);
  btnUp.rotation.x = -.32; g.add(btnUp);
  const btnDn = mesh(cyl(.075, .085, .05, 24), glow('#ef4444', 1.1), .32, .99, .24);
  btnDn.rotation.x = -.32; g.add(btnDn);
  g.add(mesh(rbox(.16, .24, .03, .01), MAT.chrome(), 0, .78, .27));
  g.add(mesh(rbox(.02, .11, .012, .004), std('#0d0d10', .5), 0, .82, .29, false));
  // two big cards on stands behind/above the console
  for (const [s, rank, suit, red, up] of [[-1, '9', '♥', true, true], [1, 'K', '♠', false, false]] as const) {
    const post = mesh(cyl(.028, .028, .95, 12), MAT.brass(), s * .52, 1.45, -.22);
    post.rotation.z = s * -.12; g.add(post);
    const card = bigUprightCard(rank, suit, red, up);
    card.position.set(s * .58, 2.12, -.24);
    card.rotation.y = s * -.14; card.rotation.z = s * .05;
    g.add(card);
    g.add(mesh(sph(.045, 14, 10), MAT.gold(), s * .46, 1.0, -.22));
  }
  // VS medallion between the cards + header sign
  const vs = mesh(cyl(.17, .17, .045, 32), MAT.gold(), 0, 2.12, -.2);
  vs.rotation.x = Math.PI / 2; g.add(vs);
  const vsFace = facePlane(.3, .3, canvasTex(256, 256, (cg) => {
    cg.fillStyle = '#14101e'; cg.beginPath(); cg.arc(128, 128, 122, 0, 7); cg.fill();
    cg.strokeStyle = '#c9a44a'; cg.lineWidth = 8; cg.stroke();
    cg.fillStyle = '#f3d98b'; cg.font = '700 92px Georgia'; cg.textAlign = 'center'; cg.fillText('VS', 128, 162);
  }), .5);
  vsFace.position.set(0, 2.12, -.17); g.add(vsFace);
  const sign = signPanel('HI-LO', 'выше · ниже', 1.5, .42);
  sign.position.set(0, 2.78, -.24); g.add(sign);
  for (const s of [-1, 1]) g.add(mesh(cyl(.02, .02, .34, 8), MAT.brass(), s * .6, 2.52, -.24, false));
  return g;
}

// ---------------------------------------------------------------- durak
export function durakTable() {
  const g = new THREE.Group();
  const woodMat = wood('#4a2410');
  // round top with a brass inlay ring, turned central pedestal
  const top = mesh(cyl(1.05, 1.0, .09, 48), woodMat, 0, .82, 0);
  g.add(top);
  g.add(torusFlat(1.03, .045, MAT.leatherRed(), 0, .865, 0, 56));
  const cloth = mesh(cyl(.94, .94, .025, 48), felt('#5e1220'), 0, .872, 0);
  g.add(cloth);
  g.add(torusFlat(.8, .012, MAT.gold(), 0, .887, 0, 56));
  const pedPts = [new THREE.Vector2(.42, 0), new THREE.Vector2(.44, .07), new THREE.Vector2(.16, .16),
    new THREE.Vector2(.13, .45), new THREE.Vector2(.2, .62), new THREE.Vector2(.3, .76), new THREE.Vector2(.34, .78)];
  g.add(mesh(new THREE.LatheGeometry(pedPts, 36), woodMat));
  for (let i = 0; i < 4; i++) { // claw feet
    const a = i / 4 * Math.PI * 2 + .4;
    const foot = mesh(new THREE.CapsuleGeometry(.05, .3, 6, 12), woodMat, Math.cos(a) * .4, .07, Math.sin(a) * .4);
    foot.rotation.z = Math.PI / 2; foot.rotation.y = -a; g.add(foot);
    g.add(mesh(sph(.065, 14, 10), MAT.brass(), Math.cos(a) * .56, .06, Math.sin(a) * .56));
  }

  const topG = new THREE.Group(); topG.position.y = .888; g.add(topG);
  // attack / defence pairs in the middle
  const pairs: [string, string, boolean, string, string, boolean, number, number][] = [
    ['7', '♣', false, '10', '♣', false, -.34, -.1],
    ['9', '♥', true, 'Q', '♥', true, .02, -.16],
    ['6', '♠', false, 'J', '♠', false, .36, -.06],
  ];
  for (const [r1, s1, red1, r2, s2, red2, x, z] of pairs) {
    topG.add(flatCard(r1, s1, red1, x, z, .1, 1.2));
    const def = flatCard(r2, s2, red2, x + .05, z + .07, -.22, 1.2);
    def.position.y = .008; topG.add(def);
  }
  // deck with the trump card slid underneath, face up
  const trump = flatCard('A', '♦', true, -.62, .34, Math.PI / 2.2, 1.2);
  topG.add(trump);
  for (let i = 0; i < 7; i++) {
    const c = cardBack(-.62, .34, .04 * (i % 3), 1.2);
    c.position.y = .01 + i * .007; topG.add(c);
  }
  // a fanned hand along the near edge (the viewer's cards)
  const fan: [string, string, boolean][] = [['K', '♦', true], ['8', '♠', false], ['Q', '♣', false], ['10', '♥', true], ['A', '♠', false], ['7', '♦', true]];
  fan.forEach(([rank, suit, red], i) => {
    const a = (i - (fan.length - 1) / 2) * .21;
    const c = flatCard(rank, suit, red, Math.sin(a) * .78, .62 - Math.abs(i - 2.5) * .035, -a, 1.25);
    c.position.y = .01 + i * .004; c.rotation.x = -.1;
    topG.add(c);
  });
  // beaten cards pile + chips + two glasses of tea
  for (let i = 0; i < 4; i++) {
    const c = cardBack(.66, .4, i * .5, 1.15);
    c.position.y = i * .006; topG.add(c);
  }
  chipStack(-.72, -.42, 8, 0, topG); chipStack(.72, -.45, 6, 1, topG);
  for (const [x, z] of [[-.45, -.68], [.5, .68]] as const) {
    topG.add(mesh(cyl(.085, .07, .015, 20), MAT.gold(), x, .008, z, false));
    topG.add(mesh(cyl(.042, .034, .1, 16), MAT.glass(), x, .065, z, false));
    topG.add(mesh(cyl(.038, .031, .07, 16), std('#8a4a12', .3, 0, { transparent: true, opacity: .85 }), x, .05, z, false));
  }
  return g;
}

// ---------------------------------------------------------------- slot machines
export type SlotKind = 'slots' | 'plinko' | 'mines' | 'coin' | 'keno' | 'scratch';
const SLOT_SIGNS: Record<SlotKind, [string, string]> = {
  slots: ['GOLD SEVEN', '777 · джекпот'],
  plinko: ['PLINKO', 'шар · ×100'],
  mines: ['MINES', 'кристаллы'],
  coin: ['COIN FLIP', 'орёл · решка'],
  keno: ['KENO', '20 из 80'],
  scratch: ['SCRATCH', 'билеты удачи'],
};
const SLOT_BODY: Record<SlotKind, string> = {
  slots: '#3a1020', plinko: '#101d33', mines: '#0d2422',
  coin: '#2e2110', keno: '#161230', scratch: '#2c1230',
};

/** Shared cabinet: plinth, body, gold trim, coin tray, header sign. Front = +z. */
function cabinet(kind: SlotKind) {
  const g = new THREE.Group();
  const bodyMat = std(SLOT_BODY[kind], .34, .3);
  g.add(mesh(rbox(1.14, .14, .78, .04), MAT.darkMetal(), 0, .07, 0));
  g.add(mesh(rbox(1.04, 1.72, .62, .07), bodyMat, 0, 1.0, -.02));
  for (const s of [-1, 1]) { // gold side pillars with bulb strips
    g.add(mesh(rbox(.07, 1.6, .07, .025), MAT.gold(), s * .5, 1.02, .29));
    for (let i = 0; i < 7; i++)
      g.add(mesh(sph(.026, 10, 8), glow(i % 2 ? '#ffd98a' : '#ff9d5c', 1.8), s * .5, .42 + i * .2, .335, false));
  }
  g.add(mesh(rbox(1.1, .07, .68, .025), MAT.gold(), 0, 1.9, -.02));
  // coin tray + buttons row
  g.add(mesh(rbox(.62, .16, .1, .03), MAT.darkMetal(), 0, .34, .31));
  g.add(mesh(rbox(.5, .05, .04, .015), std('#0d0d10', .5), 0, .4, .35, false));
  for (let i = 0; i < 3; i++)
    g.add(mesh(cyl(.045, .05, .04, 18), glow(['#ef4444', '#f3d98b', '#22c55e'][i], .9), -.2 + i * .2, .56, .32, false))
      .children;
  g.children.slice(-3).forEach(b => { b.rotation.x = Math.PI / 2; });
  // header sign in signPanel style
  const [title, sub] = SLOT_SIGNS[kind];
  const sign = signPanel(title, sub, 1.3, .4);
  sign.position.set(0, 2.2, .02); g.add(sign);
  for (const s of [-1, 1]) g.add(mesh(cyl(.022, .022, .22, 8), MAT.brass(), s * .45, 2.0, .0, false));
  return g;
}

function reelTex(symbols: string[]) {
  return canvasTex(256, 1024, (g, w, h) => {
    g.fillStyle = '#f7f1de'; g.fillRect(0, 0, w, h);
    const cell = h / symbols.length;
    symbols.forEach((s, i) => {
      g.strokeStyle = '#c9b98a'; g.lineWidth = 3; g.strokeRect(4, i * cell + 4, w - 8, cell - 8);
      g.textAlign = 'center'; g.textBaseline = 'middle';
      if (s === '7') { g.fillStyle = '#b91c1c'; g.font = '700 150px Georgia'; }
      else if (s === 'BAR') { g.fillStyle = '#17181c'; g.font = '700 74px Georgia'; }
      else { g.fillStyle = '#c9a44a'; g.font = '110px Georgia'; }
      g.fillText(s, w / 2, i * cell + cell / 2 + 6);
    });
  });
}

export function slotMachine(kind: SlotKind) {
  const g = cabinet(kind);
  const front = .3; // z of the cabinet face

  if (kind === 'slots') {
    // window frame + three drums showing 7-7-7 on the payline
    g.add(mesh(rbox(.92, .62, .06, .03), MAT.darkMetal(), 0, 1.42, front));
    const drums: string[][] = [
      ['7', 'BAR', '◆', '♠', '7', '♥'],
      ['BAR', '7', '♥', '◆', '7', '♠'],
      ['◆', '♥', '7', '♠', 'BAR', '7'],
    ];
    drums.forEach((symbols, i) => {
      const tex = reelTex(symbols);
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      const drum = mesh(cyl(.21, .21, .24, 36),
        std('#ffffff', .5, 0, { map: tex }), -.29 + i * .29, 1.42, front - .1);
      drum.rotation.z = Math.PI / 2;      // axis across the machine
      drum.rotation.y = Math.PI / 6;      // park a '7' on the payline
      g.add(drum);
      g.add(mesh(rbox(.025, .56, .03, .008), MAT.gold(), -.145 + i * .29, 1.42, front + .03, false));
    });
    const glassPane = mesh(new THREE.PlaneGeometry(.86, .56), MAT.glass(), 0, 1.42, front + .045, false);
    g.add(glassPane);
    g.add(mesh(rbox(.9, .022, .012, .005), glow('#ef4444', 1.2), 0, 1.42, front + .05, false)); // payline
    // payout table under the window
    const pay = facePlane(.8, .34, screenTex('ВЫПЛАТЫ', ['7 7 7 — 10 000', 'BAR BAR BAR — 500', '◆ ◆ ◆ — 100']), .55);
    pay.position.set(0, .92, front + .015); g.add(pay);
    // lever on the right flank
    const lever = new THREE.Group(); lever.position.set(.56, 1.32, .12); g.add(lever);
    lever.add(mesh(sph(.07, 16, 12), MAT.chrome()));
    const rod = mesh(new THREE.CapsuleGeometry(.024, .52, 6, 12), MAT.chrome(), .1, .3, 0);
    rod.rotation.z = -.34; lever.add(rod);
    lever.add(mesh(sph(.085, 20, 14), std('#b91c1c', .22, .1), .2, .6, 0));
    // coin slot plate
    g.add(mesh(rbox(.14, .22, .03, .01), MAT.chrome(), .4, .68, front + .01));
    g.add(mesh(rbox(.018, .1, .012, .004), std('#0d0d10', .5), .4, .72, front + .03, false));
  }

  if (kind === 'plinko') {
    // triangular peg board behind glass, multiplier bins at the bottom
    g.add(mesh(rbox(.92, 1.18, .05, .03), std('#0a1424', .5, .2), 0, 1.3, front - .02));
    const rows = 9, pegGeo = sph(.02, 10, 8);
    const pegs = new THREE.InstancedMesh(pegGeo, MAT.chrome(), rows * (rows + 1) / 2);
    const m4 = new THREE.Matrix4(); let pi = 0;
    for (let row = 0; row < rows; row++) for (let i = 0; i <= row; i++) {
      m4.makeTranslation((i - row / 2) * .095, 1.78 - row * .095, front + .03);
      pegs.setMatrixAt(pi++, m4);
    }
    g.add(pegs);
    // falling balls caught mid-board
    for (const [x, y, c] of [[-.05, 1.62, '#f3d98b'], [.14, 1.3, '#ef4444'], [-.2, 1.05, '#38bdf8']] as const)
      g.add(mesh(sph(.037, 16, 12), glow(c, .55), x, y, front + .045, false));
    // funnel at the top
    const funnel = mesh(new THREE.ConeGeometry(.13, .16, 24, 1, true),
      std('#c9a44a', .3, .9, { side: THREE.DoubleSide }), 0, 1.92, front + .03, false);
    funnel.rotation.x = Math.PI; g.add(funnel);
    // bins with multipliers
    const mults = ['×100', '×10', '×3', '×1', '×0.5', '×1', '×3', '×10', '×100'];
    mults.forEach((t, i) => {
      const x = -.4 + i * .1;
      const hot = i === 0 || i === 8;
      g.add(mesh(rbox(.092, .16, .04, .012), glow(hot ? '#b91c1c' : i % 2 ? '#1d4ed8' : '#14532d', .5), x, .82, front + .01, false));
      const label = facePlane(.088, .07, canvasTex(128, 96, (cg) => {
        cg.clearRect(0, 0, 128, 96);
        cg.fillStyle = '#fff'; cg.font = '700 40px system-ui'; cg.textAlign = 'center';
        cg.fillText(t, 64, 60);
      }), .4);
      (label.material as THREE.MeshStandardMaterial).transparent = true;
      label.position.set(x, .82, front + .035); g.add(label);
      g.add(mesh(rbox(.012, .2, .05, .004), MAT.gold(), x - .05, .84, front + .01, false));
    });
    g.add(mesh(new THREE.PlaneGeometry(.9, 1.16), MAT.glass(), 0, 1.3, front + .09, false));
  }

  if (kind === 'mines') {
    // 5x5 field of teal crystals, two revealed bombs
    g.add(mesh(rbox(.94, 1.06, .05, .03), std('#071a18', .55, .2), 0, 1.32, front - .02));
    const r = rng(1234);
    const bombs = new Set([6, 17]);
    for (let row = 0; row < 5; row++) for (let col = 0; col < 5; col++) {
      const x = -.34 + col * .17, y = 1.68 - row * .18, idx = row * 5 + col;
      g.add(mesh(rbox(.15, .16, .025, .02), std('#0f2e2a', .5), x, y, front + .005, false));
      if (bombs.has(idx)) {
        g.add(mesh(sph(.055, 16, 12), std('#17181c', .35, .4), x, y, front + .05));
        g.add(mesh(cyl(.018, .018, .04, 8), MAT.brass(), x, y + .06, front + .05, false));
        const spark = mesh(new THREE.OctahedronGeometry(.028), glow('#ffb020', 2), x + .03, y + .1, front + .05, false);
        g.add(spark);
      } else {
        const crystal = mesh(new THREE.OctahedronGeometry(.055),
          std('#2dd4bf', .12, .1, { emissive: '#0d9488', emissiveIntensity: .75, transparent: true, opacity: .92 }),
          x, y, front + .055, false);
        crystal.scale.set(.72, 1.35, .72);
        crystal.rotation.y = r() * Math.PI;
        crystal.rotation.z = (r() - .5) * .35;
        g.add(crystal);
      }
    }
    const info = facePlane(.8, .3, screenTex('MINES', ['Кристаллов: 23 / 25', 'Следующий ×1.42']), .55);
    info.position.set(0, .82, front + .015); g.add(info);
  }

  if (kind === 'coin') {
    // giant gold coin in a ring, star face towards the player
    const coinFace = canvasTex(512, 512, (cg) => {
      const grad = cg.createRadialGradient(200, 190, 40, 256, 256, 256);
      grad.addColorStop(0, '#ffe9a8'); grad.addColorStop(.7, '#d9b45b'); grad.addColorStop(1, '#9a742a');
      cg.fillStyle = grad; cg.beginPath(); cg.arc(256, 256, 252, 0, 7); cg.fill();
      cg.strokeStyle = '#8a6524'; cg.lineWidth = 10;
      cg.beginPath(); cg.arc(256, 256, 222, 0, 7); cg.stroke();
      cg.beginPath(); cg.arc(256, 256, 168, 0, 7); cg.stroke();
      for (let i = 0; i < 48; i++) { // reeded edge ticks
        const a = i / 48 * Math.PI * 2;
        cg.beginPath();
        cg.moveTo(256 + Math.cos(a) * 232, 256 + Math.sin(a) * 232);
        cg.lineTo(256 + Math.cos(a) * 250, 256 + Math.sin(a) * 250);
        cg.stroke();
      }
      cg.fillStyle = '#8a6524'; cg.font = '240px Georgia'; cg.textAlign = 'center';
      cg.fillText('★', 256, 345);
      cg.font = '700 44px Georgia'; cg.fillText('LUCKY', 256, 118);
      cg.fillText('CHIPS', 256, 448);
    });
    const ring = mesh(new THREE.TorusGeometry(.44, .04, 14, 56), MAT.gold(), 0, 1.42, front + .02);
    g.add(ring);
    for (let i = 0; i < 16; i++) {
      const a = i / 16 * Math.PI * 2;
      g.add(mesh(sph(.028, 10, 8), glow(i % 2 ? '#ffd98a' : '#fff3c4', 1.9),
        Math.cos(a) * .44, 1.42 + Math.sin(a) * .44, front + .06, false));
    }
    const coinMats = [MAT.gold(), std('#ffffff', .3, .55, { map: coinFace }), std('#ffffff', .3, .55, { map: coinFace })];
    const coin = new THREE.Mesh(cyl(.4, .4, .055, 56), coinMats); // material array: edge + two faces
    coin.position.set(0, 1.42, front + .02); coin.castShadow = coin.receiveShadow = true;
    coin.rotation.x = Math.PI / 2; coin.rotation.z = .18;
    g.add(coin);
    // cradle arms + a stack of smaller coins + choice buttons
    for (const s of [-1, 1]) {
      const arm = mesh(new THREE.CapsuleGeometry(.03, .34, 6, 12), MAT.brass(), s * .34, 1.06, front);
      arm.rotation.z = s * .5; g.add(arm);
    }
    for (let i = 0; i < 6; i++)
      g.add(mesh(cyl(.085, .085, .018, 24), MAT.gold(), -.41, .66 + i * .02, front + .06, false));
    const labels: [string, string][] = [['ОРЁЛ', '#c9a44a'], ['РЕШКА', '#9fb4d8']];
    labels.forEach(([t, c], i) => {
      const plate = facePlane(.34, .15, canvasTex(256, 112, (cg) => {
        cg.fillStyle = '#14101e'; cg.beginPath(); cg.roundRect(2, 2, 252, 108, 18); cg.fill();
        cg.strokeStyle = c; cg.lineWidth = 5; cg.stroke();
        cg.fillStyle = c; cg.font = '700 52px Georgia'; cg.textAlign = 'center'; cg.fillText(t, 128, 74);
      }), .6);
      plate.position.set(-.2 + i * .44, .82, front + .02); g.add(plate);
    });
  }

  if (kind === 'keno') {
    // 80-number board, drawn numbers lit
    const boardTex = canvasTex(640, 512, (cg, w, h) => {
      cg.fillStyle = '#0b1026'; cg.fillRect(0, 0, w, h);
      cg.fillStyle = '#f3d98b'; cg.font = '700 40px Georgia'; cg.textAlign = 'center';
      cg.fillText('KENO · 20 из 80', w / 2, 48);
      const drawn = new Set([3, 7, 11, 18, 23, 29, 34, 41, 47, 52, 58, 63, 69, 74, 77, 80, 15, 26, 39, 66]);
      const picked = new Set([7, 23, 41, 58, 74, 80, 12, 30, 49, 71]);
      const cw = (w - 40) / 10, ch = (h - 90) / 8;
      for (let n = 1; n <= 80; n++) {
        const col = (n - 1) % 10, row = Math.floor((n - 1) / 10);
        const x = 20 + col * cw, y = 70 + row * ch;
        const hit = drawn.has(n) && picked.has(n);
        cg.fillStyle = hit ? '#b91c1c' : drawn.has(n) ? '#c9a44a' : picked.has(n) ? '#1d4ed8' : '#1a2140';
        cg.beginPath(); cg.roundRect(x + 3, y + 3, cw - 6, ch - 6, 8); cg.fill();
        cg.fillStyle = drawn.has(n) || picked.has(n) ? '#fff' : '#8fa3cc';
        cg.font = '700 30px system-ui'; cg.fillText(String(n), x + cw / 2, y + ch / 2 + 11);
      }
    });
    g.add(mesh(rbox(.96, .84, .05, .03), MAT.darkMetal(), 0, 1.42, front - .01));
    const board = facePlane(.9, .78, boardTex, .7);
    board.position.set(0, 1.42, front + .02); g.add(board);
    // number-picker button grid below
    for (let row = 0; row < 2; row++) for (let i = 0; i < 8; i++)
      g.add(mesh(cyl(.032, .036, .03, 14), glow(i % 3 ? '#334155' : '#f3d98b', i % 3 ? .25 : 1),
        -.35 + i * .1, .9 - row * .11, front + .02, false)).children;
    g.children.slice(-16).forEach(b => { b.rotation.x = Math.PI / 2; });
  }

  if (kind === 'scratch') {
    // slanted display case of scratch tickets under glass
    const caseG = new THREE.Group();
    caseG.position.set(0, 1.28, front - .04); caseG.rotation.x = -.24; g.add(caseG);
    caseG.add(mesh(rbox(.94, 1.12, .07, .03), MAT.darkMetal(), 0, 0, -.03));
    const ticketCols = ['#b91c1c', '#1d4ed8', '#15803d', '#7c3aed', '#c2410c', '#0e7490'];
    const r = rng(777);
    for (let row = 0; row < 3; row++) for (let col = 0; col < 3; col++) {
      const idx = row * 3 + col;
      const tex = canvasTex(192, 256, (cg, w, h) => {
        cg.fillStyle = ticketCols[idx % ticketCols.length]; cg.fillRect(0, 0, w, h);
        cg.strokeStyle = '#f3d98b'; cg.lineWidth = 5; cg.strokeRect(8, 8, w - 16, h - 16);
        cg.fillStyle = '#fff'; cg.textAlign = 'center';
        cg.font = '700 30px Georgia'; cg.fillText('УДАЧА', w / 2, 46);
        cg.font = '700 26px Georgia'; cg.fillText(['×10', '×50', '×100', '×5', '×25', '×500'][idx % 6], w / 2, 84);
        // foil scratch panel, partly rubbed off on some tickets
        cg.fillStyle = '#b8bcc4'; cg.beginPath(); cg.roundRect(24, 104, w - 48, 96, 10); cg.fill();
        cg.fillStyle = '#8a8f99';
        for (let i = 0; i < 260; i++) cg.fillRect(28 + r() * (w - 56), 108 + r() * 88, 3, 3);
        if (idx % 3 === 0) {
          cg.fillStyle = '#f7f1de'; cg.beginPath(); cg.arc(w / 2, 152, 40, 0, 7); cg.fill();
          cg.fillStyle = '#b91c1c'; cg.font = '56px Georgia'; cg.fillText('★', w / 2, 172);
        }
        cg.fillStyle = 'rgba(255,255,255,.85)'; cg.font = '600 20px system-ui';
        cg.fillText('сотри и выиграй', w / 2, h - 24);
      });
      const ticket = facePlane(.26, .34, tex, .18);
      ticket.position.set(-.3 + col * .3, .36 - row * .37, .012);
      ticket.rotation.z = (r() - .5) * .05;
      caseG.add(ticket);
    }
    caseG.add(mesh(new THREE.PlaneGeometry(.9, 1.08), MAT.glass(), 0, 0, .05, false));
    // coin for scratching on a little ledge + price plate
    g.add(mesh(rbox(.7, .04, .16, .015), MAT.brass(), 0, .72, front + .05));
    const scratchCoin = mesh(cyl(.055, .055, .012, 24), MAT.gold(), .18, .76, front + .07, false);
    scratchCoin.rotation.x = .5; g.add(scratchCoin);
    const price = facePlane(.44, .16, signTex('БИЛЕТ 100', '', '#f3d98b', '#2c1230'), .6);
    price.position.set(-.14, .82, front + .02); g.add(price);
  }
  return g;
}

// ---------------------------------------------------------------- billiard
export function billiardTable() {
  const g = new THREE.Group();
  const W = 2.8, D = 1.5; // playing size as specified
  const woodMat = wood('#33200f');
  // turned legs (lathe) with brass casters
  const legPts = [new THREE.Vector2(.13, 0), new THREE.Vector2(.15, .06), new THREE.Vector2(.09, .18),
    new THREE.Vector2(.12, .42), new THREE.Vector2(.09, .6), new THREE.Vector2(.14, .72)];
  for (const dx of [-W / 2 + .22, W / 2 - .22]) for (const dz of [-D / 2 + .2, D / 2 - .2]) {
    g.add(mesh(new THREE.LatheGeometry(legPts, 24), woodMat, dx, .04, dz));
    g.add(mesh(sph(.055, 14, 10), MAT.brass(), dx, .045, dz));
  }
  g.add(mesh(rbox(W - .2, .22, D - .2, .04), woodMat, 0, .68, 0));            // apron
  for (const s of [-1, 1]) { // gold inlay line on the apron
    g.add(mesh(rbox(W - .5, .03, .02, .008), MAT.gold(), 0, .68, s * (D / 2 - .09), false));
  }
  // slate + cloth
  g.add(mesh(rbox(W, .07, D, .02), std('#2a2c33', .4), 0, .825, 0));
  g.add(mesh(rbox(W - .24, .035, D - .24, .015), felt('#14663a'), 0, .875, 0));
  // cushions + wooden rails, split around the six pockets
  const railY = .92;
  for (const s of [-1, 1]) {
    for (const seg of [-1, 1]) { // long rails in two segments (side pocket gap)
      const cx = seg * (W / 4 + .02);
      g.add(mesh(rbox(W / 2 - .16, .09, .13, .03), woodMat, cx, railY, s * (D / 2 - .065)));
      const cushion = mesh(rbox(W / 2 - .18, .07, .07, .025), felt('#0f5132'), cx, railY - .01, s * (D / 2 - .155));
      g.add(cushion);
    }
    g.add(mesh(rbox(.13, .09, D - .3, .03), woodMat, s * (W / 2 - .065), railY, 0));
    g.add(mesh(rbox(.07, .07, D - .34, .025), felt('#0f5132'), s * (W / 2 - .155), railY - .01, 0));
    // diamond sights on the long rails
    for (let i = 0; i < 6; i++)
      g.add(mesh(new THREE.OctahedronGeometry(.02), std('#f3ead2', .3),
        -W / 2 + .35 + i * (W - .7) / 5, railY + .048, s * (D / 2 - .065), false));
  }
  // six pockets: black cups with brass rims and leather fringe
  const pocketAt = (x: number, z: number) => {
    g.add(mesh(cyl(.085, .06, .12, 24), std('#0c0c0e', .7), x, .86, z, false));
    g.add(torusFlat(.082, .018, MAT.brass(), x, .925, z, 28));
    const fringe = mesh(cyl(.075, .095, .14, 18, ), MAT.leatherBlack(), x, .74, z, false);
    g.add(fringe);
  };
  for (const dx of [-W / 2 + .07, 0, W / 2 - .07]) for (const dz of [-D / 2 + .07, D / 2 - .07])
    pocketAt(dx, dz === 0 ? dz : dz * (Math.abs(dx) < .1 ? 1.02 : 1));
  // racked balls (triangle) + cue ball
  const ballCols = ['#f7c948', '#1d4ed8', '#dc2626', '#7c3aed', '#ea580c', '#15803d', '#7f1d2d', '#17181c',
    '#f7c948', '#1d4ed8', '#dc2626', '#7c3aed', '#ea580c', '#15803d', '#7f1d2d'];
  const R = .052;
  let bi = 0;
  for (let row = 0; row < 5; row++) for (let i = 0; i <= row; i++) {
    const x = .72 + row * R * 1.78, z = (i - row / 2) * R * 2.04;
    const striped = bi >= 8;
    const ball = mesh(sph(R, 24, 18), std(striped ? '#f5f0e0' : ballCols[bi], .18, .05), x, .893 + R, z);
    g.add(ball);
    if (striped) { // colour band
      const band = mesh(new THREE.TorusGeometry(R * .92, R * .34, 10, 28), std(ballCols[bi], .2), x, .893 + R, z, false);
      band.rotation.x = Math.PI / 2; band.scale.z = .55; g.add(band);
    }
    const spot = mesh(sph(R * .34, 12, 8), std('#ffffff', .3), x, .893 + R * 1.82, z, false);
    spot.scale.y = .45; g.add(spot);
    bi++;
  }
  const cueBall = mesh(sph(R, 24, 18), std('#f8f4e8', .16), -.85, .893 + R, .12);
  g.add(cueBall);
  g.add(mesh(sph(.012, 8, 6), std('#dc2626', .4), -.85, .893 + R * 1.94, .12, false));
  // cue stick lying diagonally, butt towards the viewer
  const cue = new THREE.Group();
  const shaft = mesh(cyl(.011, .02, 1.45, 14), wood('#c8a06a'), 0, 0, 0);
  shaft.rotation.z = Math.PI / 2; cue.add(shaft);
  const butt = mesh(cyl(.021, .026, .42, 14), wood('#2e1a0c'), -.9, 0, 0);
  butt.rotation.z = Math.PI / 2; cue.add(butt);
  const wrap = mesh(cyl(.023, .024, .3, 14), std('#5e1220', .6), -.68, 0, 0, false);
  wrap.rotation.z = Math.PI / 2; cue.add(wrap);
  cue.add(mesh(cyl(.012, .012, .03, 10), std('#3b82c4', .6), .74, 0, 0, false)).children;
  cue.children[cue.children.length - 1].rotation.z = Math.PI / 2;
  cue.position.set(-.28, .915, .34); cue.rotation.y = -.32;
  g.add(cue);
  // chalk cube + triangle rack resting on the rail
  g.add(mesh(rbox(.045, .045, .045, .008), std('#2563eb', .8), -1.1, .985, D / 2 - .07, false));
  const rackPts = [new THREE.Vector3(-.17, 0, .15), new THREE.Vector3(.17, 0, .15), new THREE.Vector3(0, 0, -.19), new THREE.Vector3(-.17, 0, .15)];
  const rack = mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rackPts), 3, .018, 8), woodMat, 1.05, .97, -D / 2 + .07);
  g.add(rack);
  return g;
}

// ---------------------------------------------------------------- fortune wheel
export function fortuneWheel() {
  const g = new THREE.Group();
  const R = 1.12, CY = 1.72;
  // A-frame stand + base + feet
  g.add(mesh(rbox(1.5, .12, .8, .04), MAT.darkMetal(), 0, .06, 0));
  g.add(mesh(rbox(1.62, .05, .92, .02), MAT.gold(), 0, .135, 0, false));
  for (const s of [-1, 1]) {
    const legF = mesh(new THREE.CapsuleGeometry(.045, 1.5, 6, 14), MAT.brass(), s * .52, .92, .14);
    legF.rotation.z = s * .3; legF.rotation.x = .1; g.add(legF);
    const legB = mesh(new THREE.CapsuleGeometry(.045, 1.5, 6, 14), MAT.brass(), s * .52, .92, -.14);
    legB.rotation.z = s * .3; legB.rotation.x = -.1; g.add(legB);
    g.add(mesh(sph(.07, 14, 10), MAT.gold(), s * .72, .17, 0));
  }
  const crossbar = mesh(cyl(.03, .03, 1.15, 12), MAT.brass(), 0, .55, 0, false);
  crossbar.rotation.z = Math.PI / 2; g.add(crossbar);
  // printed wheel face: 16 segments with prizes
  const prizes = ['100', '×2', '500', 'БОНУС', '50', '×5', '1000', '×2', '200', 'ДЖЕКПОТ', '50', '×3', '300', '×2', '750', 'ПУСТО'];
  const segCols = ['#7f1d2d', '#14101e', '#14532d', '#1d3a6e'];
  const faceTex = canvasTex(1024, 1024, (cg, w, h) => {
    const cx = w / 2, cy = h / 2;
    for (let i = 0; i < 16; i++) {
      const a0 = i / 16 * Math.PI * 2, a1 = (i + 1) / 16 * Math.PI * 2;
      cg.fillStyle = prizes[i] === 'ДЖЕКПОТ' ? '#c9a44a' : segCols[i % 4];
      cg.beginPath(); cg.moveTo(cx, cy); cg.arc(cx, cy, 500, a0, a1); cg.closePath(); cg.fill();
      cg.strokeStyle = '#c9a44a'; cg.lineWidth = 5; cg.stroke();
      cg.save(); cg.translate(cx, cy); cg.rotate((a0 + a1) / 2);
      cg.fillStyle = prizes[i] === 'ДЖЕКПОТ' ? '#14101e' : '#f3d98b';
      cg.font = `700 ${prizes[i].length > 5 ? 44 : 62}px Georgia`;
      cg.textAlign = 'right'; cg.textBaseline = 'middle';
      cg.fillText(prizes[i], 462, 0);
      cg.restore();
    }
    cg.fillStyle = '#14101e'; cg.beginPath(); cg.arc(cx, cy, 128, 0, 7); cg.fill();
    cg.strokeStyle = '#c9a44a'; cg.lineWidth = 8; cg.stroke();
    cg.fillStyle = '#f3d98b'; cg.font = '110px Georgia'; cg.textAlign = 'center';
    cg.fillText('★', cx, cy + 40);
  });
  const wheel = new THREE.Group(); wheel.position.set(0, CY, 0); wheel.rotation.z = .12; g.add(wheel);
  const disc = mesh(cyl(R, R, .07, 64), std('#1d1626', .4, .3));
  disc.rotation.x = Math.PI / 2; wheel.add(disc);
  const face = facePlane(R * 2, R * 2, faceTex, .3);
  (face.material as THREE.MeshStandardMaterial).transparent = true;
  face.position.z = .04; wheel.add(face);
  const back = facePlane(R * 2, R * 2, faceTex, .18);
  (back.material as THREE.MeshStandardMaterial).transparent = true;
  back.position.z = -.04; back.rotation.y = Math.PI; wheel.add(back);
  wheel.add(mesh(new THREE.TorusGeometry(R + .015, .045, 14, 72), MAT.gold()));
  // pegs between segments + rim bulbs
  for (let i = 0; i < 16; i++) {
    const a = i / 16 * Math.PI * 2;
    const peg = mesh(cyl(.02, .02, .13, 10), MAT.chrome(), Math.cos(a) * (R - .02), Math.sin(a) * (R - .02), .05, false);
    peg.rotation.x = Math.PI / 2; wheel.add(peg);
    wheel.add(mesh(sph(.032, 10, 8), glow(i % 2 ? '#ffd98a' : '#ff9d5c', 1.9),
      Math.cos(a + Math.PI / 16) * (R + .015), Math.sin(a + Math.PI / 16) * (R + .015), .055, false));
  }
  // hub + spokes caps
  const hub = mesh(cyl(.17, .2, .16, 28), MAT.gold(), 0, 0, .03);
  hub.rotation.x = Math.PI / 2; wheel.add(hub);
  wheel.add(mesh(sph(.09, 18, 12), std('#b91c1c', .25, .2), 0, 0, .13));
  // pointer / flapper at the top, on its own bracket
  const bracket = mesh(rbox(.09, .34, .07, .02), MAT.darkMetal(), 0, CY + R + .14, .1);
  g.add(bracket);
  const pointerShape = new THREE.Shape();
  pointerShape.moveTo(-.11, .1); pointerShape.lineTo(.11, .1); pointerShape.lineTo(0, -.2); pointerShape.closePath();
  const pointerGeo = new THREE.ExtrudeGeometry(pointerShape, { depth: .035, bevelEnabled: true, bevelThickness: .012, bevelSize: .012, bevelSegments: 2 });
  const pointer = mesh(pointerGeo, glow('#ef4444', .55), 0, CY + R + .02, .1);
  pointer.rotation.z = .14; g.add(pointer);
  g.add(mesh(sph(.045, 14, 10), MAT.gold(), 0, CY + R + .13, .15));
  for (const s of [-1, 1]) g.add(mesh(cyl(.022, .022, .3, 8), MAT.brass(), s * .7, .27, .42, false));
  const sign = signPanel('КОЛЕСО ФОРТУНЫ', 'крути и выигрывай', 1.9, .5);
  sign.position.set(0, .42, .44); sign.rotation.x = -.12; g.add(sign);
  return g;
}

// ---------------------------------------------------------------- bar counter
/** Bottle profile (lathe), ~0.34 tall; shared by the instanced back-bar. */
function bottleGeo() {
  const pts = [new THREE.Vector2(.001, 0), new THREE.Vector2(.045, 0), new THREE.Vector2(.048, .16),
    new THREE.Vector2(.04, .22), new THREE.Vector2(.016, .27), new THREE.Vector2(.015, .33), new THREE.Vector2(.02, .34)];
  return new THREE.LatheGeometry(pts, 16);
}
const BOTTLE_COLS = ['#7a1f1f', '#14532d', '#1d3a6e', '#8a5a12', '#3b1d5e', '#0e5a5a', '#a83a12', '#2c4a12'];

export function barCounter() {
  const g = new THREE.Group();
  const woodMat = wood('#2e1a0c');
  const W = 5.4;
  // ---- back bar: mirror, shelves, instanced bottles
  const back = new THREE.Group(); back.position.z = -1.05; g.add(back);
  back.add(mesh(rbox(W, 2.9, .16, .04), woodMat, 0, 1.45, -.18));
  const mirror = mesh(new THREE.PlaneGeometry(W - .5, 2.2),
    std('#9db8c8', .08, 1, { emissive: '#22384a', emissiveIntensity: .5 }), 0, 1.72, -.09, false);
  back.add(mirror);
  back.add(mesh(rbox(W - .3, .14, .2, .03), MAT.gold(), 0, 2.94, -.14, false)); // cornice
  const sign = signPanel('BAR', 'коктейли · виски · вино', 2.2, .55);
  sign.position.set(0, 3.32, -.1); back.add(sign);
  for (const s of [-1, 1]) back.add(mesh(cyl(.025, .025, .34, 8), MAT.brass(), s * .85, 2.98, -.12, false));
  const shelfYs = [.78, 1.32, 1.86, 2.4];
  for (const y of shelfYs) {
    back.add(mesh(rbox(W - .5, .05, .34, .015), woodMat, 0, y, .02));
    back.add(mesh(rbox(W - .5, .025, .02, .008), glow('#ffd98a', 1.1), 0, y - .045, .17, false)); // under-shelf light
  }
  for (const s of [-1, 1]) back.add(mesh(rbox(.14, 2.9, .42, .03), woodMat, s * (W / 2 - .12), 1.45, -.02));
  // bottles: one InstancedMesh, per-instance colour + slight scale jitter
  const perShelf = 26, total = perShelf * shelfYs.length;
  const bottles = new THREE.InstancedMesh(bottleGeo(),
    std('#ffffff', .16, .05, { transparent: true, opacity: .92 }), total);
  const m4 = new THREE.Matrix4(), col = new THREE.Color();
  const r = rng(2024);
  let bi = 0;
  for (const y of shelfYs) for (let i = 0; i < perShelf; i++) {
    const x = -W / 2 + .55 + i * (W - 1.1) / (perShelf - 1) + (r() - .5) * .05;
    const s = .82 + r() * .42;
    m4.makeScale(s, s * (0.9 + r() * .35), s);
    m4.setPosition(x, y + .028, (r() - .5) * .1);
    bottles.setMatrixAt(bi, m4);
    bottles.setColorAt(bi, col.set(BOTTLE_COLS[Math.floor(r() * BOTTLE_COLS.length)]));
    bi++;
  }
  bottles.castShadow = true;
  if (bottles.instanceColor) bottles.instanceColor.needsUpdate = true;
  back.add(bottles);
  // hanging glass rack under the top shelf
  for (let i = 0; i < 9; i++) {
    const x = -1.8 + i * .45;
    back.add(mesh(cyl(.008, .008, .07, 6), MAT.chrome(), x, 2.32, .1, false));
    const cup = mesh(new THREE.CylinderGeometry(.055, .02, .11, 16, 1, true), MAT.glass(), x, 2.22, .1, false);
    back.add(cup);
  }
  // back work counter
  back.add(mesh(rbox(W - .4, .92, .55, .04), woodMat, 0, .46, .12));
  back.add(mesh(rbox(W - .3, .06, .66, .02), std('#ffffff', .2, .05, { map: marbleTex('#e8e2d4', '#8a7a5c', 11, 4) }), 0, .95, .12));

  // ---- front counter
  const counter = new THREE.Group(); counter.position.z = .55; g.add(counter);
  counter.add(mesh(rbox(W, 1.06, .72, .05), woodMat, 0, .53, 0));
  // panelled front with gold trim
  for (let i = 0; i < 6; i++) {
    const x = -W / 2 + .55 + i * (W - 1.1) / 5;
    counter.add(mesh(rbox(.72, .72, .04, .02), std('#1c1008', .5), x, .52, .37, false));
    const frame = mesh(new THREE.TorusGeometry(.24, .02, 8, 4), MAT.gold(), x, .52, .4, false);
    frame.rotation.z = Math.PI / 4; counter.add(frame);
  }
  counter.add(mesh(rbox(W + .3, .09, .95, .03),
    std('#ffffff', .18, .05, { map: marbleTex('#e8e2d4', '#8a7a5c', 5, 5) }), 0, 1.11, 0));
  counter.add(mesh(rbox(W + .3, .035, .04, .01), glow('#ffd98a', .9), 0, 1.05, .48, false)); // LED lip
  // brass foot rail
  const footRail = mesh(cyl(.032, .032, W - .4, 14), MAT.brass(), 0, .24, .55);
  footRail.rotation.z = Math.PI / 2; counter.add(footRail);
  for (let i = 0; i < 5; i++)
    counter.add(mesh(cyl(.02, .02, .22, 8), MAT.brass(), -W / 2 + .6 + i * (W - 1.2) / 4, .24, .44, false))
      .children;
  counter.children.slice(-5).forEach(b => { b.rotation.x = Math.PI / 2; });
  // beer taps, shaker, fruit bowl, glasses + a couple of feature bottles
  for (let i = 0; i < 3; i++) {
    const x = -1.5 + i * .5;
    counter.add(mesh(cyl(.045, .06, .34, 14), MAT.chrome(), x, 1.33, -.28));
    const spout = mesh(new THREE.TorusGeometry(.11, .026, 10, 20, Math.PI / 2), MAT.chrome(), x, 1.5, -.2, false);
    spout.rotation.y = Math.PI / 2; counter.add(spout);
    counter.add(mesh(cyl(.02, .026, .12, 10), MAT.chrome(), x, 1.42, -.09, false));
    const handle = mesh(new THREE.CapsuleGeometry(.028, .13, 6, 12),
      std(['#b91c1c', '#14532d', '#1d3a6e'][i], .4), x, 1.62, -.28, false);
    handle.rotation.x = .35; counter.add(handle);
  }
  const shaker = mesh(new THREE.LatheGeometry(
    [new THREE.Vector2(.055, 0), new THREE.Vector2(.065, .12), new THREE.Vector2(.04, .2), new THREE.Vector2(.045, .26)], 20),
    MAT.chrome(), .9, 1.16, .1);
  counter.add(shaker);
  const bowl = mesh(new THREE.LatheGeometry(
    [new THREE.Vector2(.05, 0), new THREE.Vector2(.2, .04), new THREE.Vector2(.24, .11)], 28),
    MAT.glass(), 1.7, 1.16, -.05, false);
  counter.add(bowl);
  const fruitCols = ['#f59e0b', '#84cc16', '#dc2626', '#f7c948', '#f59e0b', '#84cc16'];
  fruitCols.forEach((c, i) => {
    const a = i / 6 * Math.PI * 2;
    counter.add(mesh(sph(.052, 14, 10), std(c, .45), 1.7 + Math.cos(a) * .11, 1.3, -.05 + Math.sin(a) * .11, false));
  });
  counter.add(mesh(sph(.055, 14, 10), std('#f59e0b', .45), 1.7, 1.37, -.05, false));
  for (const [x, z] of [[-2.2, .18], [-.4, .24], [2.3, .15]] as const) {
    counter.add(mesh(cyl(.04, .032, .12, 16), MAT.glass(), x, 1.22, z, false));
    counter.add(mesh(cyl(.036, .03, .07, 16), std('#c47b1e', .25, 0, { transparent: true, opacity: .9 }), x, 1.2, z, false));
    counter.add(mesh(cyl(.05, .05, .008, 18), std('#f5f0e0', .8), x, 1.16, z, false));
  }
  for (const [x, c] of [[.35, '#14532d'], [.55, '#7a1f1f']] as const) {
    const b = mesh(bottleGeo(), std(c, .15, 0, { transparent: true, opacity: .92 }), x, 1.16, -.18);
    b.scale.setScalar(1.15); counter.add(b);
  }
  // menu stand
  const menu = facePlane(.34, .46, screenTex('МЕНЮ БАРА', ['Негрони 900', 'Мартини 800', 'Виски 1200', 'Вино 700']), .35);
  menu.position.set(-2.35, 1.42, -.15); menu.rotation.x = -.16; counter.add(menu);
  counter.add(mesh(rbox(.38, .5, .025, .01), MAT.darkMetal(), -2.35, 1.42, -.17));

  // ---- high stools in front
  for (let i = 0; i < 4; i++) {
    const stool = new THREE.Group();
    stool.position.set(-1.95 + i * 1.3, 0, 1.55);
    stool.rotation.y = (i % 2 ? -.16 : .12);
    stool.add(mesh(cyl(.3, .34, .05, 28), MAT.darkMetal(), 0, .03, 0));
    stool.add(mesh(cyl(.035, .035, .68, 14), MAT.chrome(), 0, .39, 0));
    stool.add(torusFlat(.21, .018, MAT.chrome(), 0, .28, 0, 32));
    const seat = mesh(cyl(.27, .24, .13, 32), MAT.leatherRed(), 0, .79, 0);
    stool.add(seat);
    stool.add(torusFlat(.26, .022, MAT.gold(), 0, .735, 0, 36));
    const backrest = mesh(rbox(.44, .3, .07, .035), MAT.leatherRed(), 0, 1.06, -.25);
    backrest.rotation.x = -.12; stool.add(backrest);
    for (const s of [-1, 1]) {
      const post = mesh(cyl(.018, .018, .3, 8), MAT.chrome(), s * .17, .92, -.24, false);
      post.rotation.x = -.12; stool.add(post);
    }
    g.add(stool);
  }
  return g;
}

// ---------------------------------------------------------------- boutique
/** Garment silhouette (dress or jacket) as a flat extruded shape, origin at the hanger hook. */
function garment(color: string, dress: boolean) {
  const s = new THREE.Shape();
  if (dress) {
    s.moveTo(-.07, 0); s.lineTo(.07, 0); s.lineTo(.1, -.34); s.lineTo(.24, -.92);
    s.quadraticCurveTo(0, -1.0, -.24, -.92); s.lineTo(-.1, -.34); s.closePath();
  } else {
    s.moveTo(-.2, -.04); s.lineTo(-.07, .02); s.lineTo(.07, .02); s.lineTo(.2, -.04);
    s.lineTo(.27, -.42); s.lineTo(.19, -.46); s.lineTo(.17, -.78); s.lineTo(-.17, -.78);
    s.lineTo(-.19, -.46); s.lineTo(-.27, -.42); s.closePath();
  }
  const geo = new THREE.ExtrudeGeometry(s, {
    depth: .055, bevelEnabled: true, bevelThickness: .02, bevelSize: .02, bevelSegments: 2, curveSegments: 16,
  });
  geo.translate(0, 0, -.028);
  const g = new THREE.Group();
  g.add(mesh(geo, std(color, dress ? .42 : .68, dress ? .08 : 0)));
  if (dress) {
    const sash = mesh(new THREE.TorusGeometry(.105, .022, 8, 24), MAT.gold(), 0, -.36, 0, false);
    sash.rotation.x = Math.PI / 2; sash.scale.y = .55; g.add(sash); // local y -> world z
  } else {
    g.add(mesh(rbox(.09, .4, .015, .006), std('#f2ead8', .8), 0, -.3, .045, false)); // shirt front
    g.add(mesh(rbox(.035, .34, .012, .005), std('#7f1d2d', .55), 0, -.32, .055, false)); // tie
  }
  // hanger: hook + triangle
  const hook = mesh(new THREE.TorusGeometry(.045, .008, 8, 18, Math.PI * 1.25), MAT.chrome(), 0, .1, 0, false);
  hook.rotation.z = Math.PI * .85; g.add(hook);
  for (const sd of [-1, 1]) {
    const bar = mesh(cyl(.009, .009, .24, 8), wood('#8a5a2e'), sd * .1, .005, 0, false);
    bar.rotation.z = sd * 1.32; g.add(bar);
  }
  return g;
}

export function boutiqueRack() {
  const g = new THREE.Group();
  const W = 2.3, H = 1.78;
  // chrome frame: two A-legs + hanging rail + lower shelf
  for (const s of [-1, 1]) {
    for (const dz of [-1, 1]) {
      const leg = mesh(cyl(.026, .026, H, 14), MAT.chrome(), s * W / 2, H / 2, dz * .16);
      leg.rotation.x = dz * .18; g.add(leg);
    }
    const foot = mesh(cyl(.024, .024, .72, 12), MAT.chrome(), s * W / 2, .035, 0);
    foot.rotation.x = Math.PI / 2; g.add(foot);
    for (const dz of [-1, 1]) g.add(mesh(sph(.04, 12, 10), MAT.darkMetal(), s * W / 2, .04, dz * .34));
    g.add(mesh(sph(.045, 14, 10), MAT.gold(), s * W / 2, H + .02, 0));
  }
  const rail = mesh(cyl(.024, .024, W + .1, 14), MAT.chrome(), 0, H - .06, 0);
  rail.rotation.z = Math.PI / 2; g.add(rail);
  g.add(mesh(rbox(W - .1, .04, .5, .015), wood('#3a2110'), 0, .22, 0));
  // garments along the rail
  const outfits: [string, boolean][] = [
    ['#7f1d2d', true], ['#232a3d', false], ['#14532d', true], ['#e8e2d4', false],
    ['#3b1d5e', true], ['#17181c', false], ['#c9a44a', true], ['#5e3a1a', false],
  ];
  outfits.forEach(([color, dress], i) => {
    const item = garment(color, dress);
    item.position.set(-W / 2 + .22 + i * (W - .44) / (outfits.length - 1), H - .16, 0);
    item.rotation.y = (i % 2 ? .07 : -.05);
    g.add(item);
  });
  // shoe boxes + a pair of heels on the lower shelf
  for (let i = 0; i < 3; i++) {
    g.add(mesh(rbox(.42, .16, .3, .02), std(['#1d1626', '#5e1220', '#173d2a'][i], .55), -.75 + i * .48, .32, 0));
    g.add(mesh(rbox(.44, .04, .32, .015), MAT.gold(), -.75 + i * .48, .42, 0, false));
  }
  for (const s of [-1, 1]) {
    const shoe = new THREE.Group(); shoe.position.set(.88 + s * .09, .24, .05); shoe.rotation.y = s * .2;
    const sole = mesh(rbox(.09, .025, .27, .01), std('#b91c1c', .3), 0, .055, 0);
    sole.rotation.x = .3; shoe.add(sole);
    shoe.add(mesh(cyl(.014, .02, .11, 8), std('#b91c1c', .3), 0, .05, -.11));
    const toe = mesh(sph(.05, 14, 10), std('#b91c1c', .28), 0, .035, .1);
    toe.scale.set(.85, .55, 1.5); shoe.add(toe);
    g.add(shoe);
  }
  // price tag hanging off the rail end
  const tag = facePlane(.17, .24, signTex('SALE', '-30%', '#f3d98b', '#5e1220'), .4);
  tag.position.set(W / 2 - .05, H - .32, .06); tag.rotation.z = .14; g.add(tag);
  return g;
}

export function mannequin(outfitColor = '#7f1d2d', dress = true) {
  const g = new THREE.Group();
  // stand: disc base, pole, finial
  g.add(mesh(cyl(.3, .34, .05, 32), MAT.darkMetal(), 0, .025, 0));
  g.add(torusFlat(.31, .018, MAT.gold(), 0, .055, 0, 40));
  g.add(mesh(cyl(.026, .026, .78, 14), MAT.brass(), 0, .44, 0));
  // torso form (lathe), flattened front-to-back
  const torsoPts = [new THREE.Vector2(.145, 0), new THREE.Vector2(.175, .14), new THREE.Vector2(.155, .3),
    new THREE.Vector2(.185, .46), new THREE.Vector2(.17, .58), new THREE.Vector2(.1, .68), new THREE.Vector2(.055, .72)];
  const torsoMat = dress ? std(outfitColor, .45, .05) : std(outfitColor, .62);
  const torso = mesh(new THREE.LatheGeometry(torsoPts, 36), torsoMat, 0, .82, 0);
  torso.scale.z = .76; g.add(torso);
  // shoulder caps + neck + gold finial (headless dress form)
  for (const s of [-1, 1]) {
    const cap = mesh(sph(.075, 16, 12), torsoMat, s * .185, 1.42, 0);
    cap.scale.set(1, .8, .8); g.add(cap);
    g.add(mesh(cyl(.045, .045, .025, 16), MAT.gold(), s * .24, 1.42, 0, false)).children;
    g.children[g.children.length - 1].rotation.z = Math.PI / 2;
  }
  g.add(mesh(cyl(.05, .06, .12, 18), std('#d8c9a3', .5), 0, 1.56, 0));
  g.add(mesh(sph(.042, 16, 12), MAT.gold(), 0, 1.66, 0));
  g.add(torusFlat(.058, .014, MAT.gold(), 0, 1.5, 0, 24));
  if (dress) {
    // flowing skirt over the stand + sash + necklace
    const skirtPts = [new THREE.Vector2(.37, 0), new THREE.Vector2(.33, .18), new THREE.Vector2(.24, .44),
      new THREE.Vector2(.175, .66), new THREE.Vector2(.16, .74)];
    const skirt = mesh(new THREE.LatheGeometry(skirtPts, 40),
      std(outfitColor, .42, .06, { side: THREE.DoubleSide }), 0, .42, 0);
    skirt.scale.z = .88; g.add(skirt);
    const sash = torusFlat(.168, .032, MAT.gold(), 0, 1.14, 0, 36);
    sash.scale.y = .8; g.add(sash); // match the flattened torso
    const necklace = mesh(new THREE.TorusGeometry(.085, .012, 8, 28), MAT.gold(), 0, 1.47, .045, false);
    necklace.rotation.x = 1.15; g.add(necklace);
    g.add(mesh(new THREE.OctahedronGeometry(.032),
      std('#7dd3fc', .1, .2, { emissive: '#0369a1', emissiveIntensity: .8 }), 0, 1.38, .14, false));
  } else {
    // suit: shirt V, tie, pocket square, trouser legs on the form
    const shirt = facePlane(.17, .42, canvasTex(160, 384, (cg, w, h) => {
      cg.clearRect(0, 0, w, h);
      cg.fillStyle = '#f2ead8';
      cg.beginPath(); cg.moveTo(18, 0); cg.lineTo(w - 18, 0); cg.lineTo(w / 2, h * .72); cg.closePath(); cg.fill();
      cg.fillStyle = '#7f1d2d';
      cg.beginPath(); cg.moveTo(w / 2 - 13, 8); cg.lineTo(w / 2 + 13, 8); cg.lineTo(w / 2 + 8, 44);
      cg.lineTo(w / 2 + 15, h * .6); cg.lineTo(w / 2, h * .7); cg.lineTo(w / 2 - 15, h * .6);
      cg.lineTo(w / 2 - 8, 44); cg.closePath(); cg.fill();
    }));
    (shirt.material as THREE.MeshStandardMaterial).transparent = true;
    shirt.position.set(0, 1.3, .135); shirt.rotation.x = -.08; g.add(shirt);
    g.add(mesh(rbox(.07, .035, .012, .004), std('#f5f0e0', .8), .11, 1.36, .125, false));
    for (const s of [-1, 1]) {
      const leg = mesh(new THREE.CapsuleGeometry(.075, .52, 6, 16), std('#1e222c', .68), s * .1, .55, 0);
      g.add(leg);
      g.add(mesh(rbox(.11, .07, .26, .03), std('#17130f', .3), s * .1, .16, .05));
    }
    const belt = torusFlat(.16, .026, std('#2e1a0c', .5), 0, .88, 0, 32);
    belt.scale.y = .8; g.add(belt);
    g.add(mesh(rbox(.07, .045, .015, .005), MAT.gold(), 0, .88, .13, false));
  }
  return g;
}

export function mirrorStand() {
  const g = new THREE.Group();
  // oval cheval mirror in a gold frame, tilting on side posts
  const frame = mesh(new THREE.TorusGeometry(.52, .045, 14, 64), MAT.gold(), 0, 1.28, 0);
  frame.scale.y = 1.42; g.add(frame);
  const inner = mesh(new THREE.TorusGeometry(.475, .018, 10, 56), MAT.brass(), 0, 1.28, .01, false);
  inner.scale.y = 1.42; g.add(inner);
  const glassShape = new THREE.Shape(); glassShape.absellipse(0, 0, .485, .485 * 1.42, 0, Math.PI * 2);
  const glass = mesh(new THREE.ShapeGeometry(glassShape, 48),
    std('#cfe0ea', .05, 1, { emissive: '#2a3d4d', emissiveIntensity: .55 }), 0, 1.28, .005, false);
  g.add(glass);
  // soft diagonal sheen
  const sheen = facePlane(.85, 1.3, canvasTex(256, 384, (cg, w, h) => {
    cg.clearRect(0, 0, w, h);
    const grad = cg.createLinearGradient(0, 0, w, h);
    grad.addColorStop(.32, 'rgba(255,255,255,0)');
    grad.addColorStop(.46, 'rgba(255,255,255,.34)');
    grad.addColorStop(.58, 'rgba(255,255,255,.05)');
    grad.addColorStop(.72, 'rgba(255,255,255,0)');
    cg.fillStyle = grad; cg.fillRect(0, 0, w, h);
  }));
  (sheen.material as THREE.MeshStandardMaterial).transparent = true;
  sheen.position.set(0, 1.28, .015); g.add(sheen);
  // crest ornament + bulbs around the frame
  g.add(mesh(new THREE.OctahedronGeometry(.07), MAT.gold(), 0, 2.08, 0));
  for (let i = 0; i < 14; i++) {
    const a = i / 14 * Math.PI * 2;
    g.add(mesh(sph(.03, 10, 8), glow('#ffe2b0', 1.7),
      Math.cos(a) * .52, 1.28 + Math.sin(a) * .52 * 1.42, .05, false));
  }
  // posts, pivot knobs, splayed feet
  for (const s of [-1, 1]) {
    g.add(mesh(cyl(.032, .04, 1.5, 14), wood('#3a2110'), s * .62, .78, 0));
    g.add(mesh(sph(.055, 14, 10), MAT.gold(), s * .62, 1.28, 0));
    g.add(mesh(sph(.05, 14, 10), MAT.gold(), s * .62, 1.56, 0));
    const foot = mesh(rbox(.1, .07, .78, .03), wood('#3a2110'), s * .62, .035, 0);
    g.add(foot);
    for (const dz of [-1, 1]) g.add(mesh(sph(.04, 12, 10), MAT.brass(), s * .62, .04, dz * .37));
    const brace = mesh(cyl(.018, .018, .62, 8), MAT.brass(), s * .62, .3, 0, false);
    brace.rotation.x = Math.PI / 2; g.add(brace);
  }
  const stretcher = mesh(cyl(.024, .024, 1.24, 12), wood('#3a2110'), 0, .18, 0, false);
  stretcher.rotation.z = Math.PI / 2; g.add(stretcher);
  return g;
}

export function shelfUnit() {
  const g = new THREE.Group();
  const W = 1.7, H = 2.15, D = .42;
  const frameMat = wood('#3a2110');
  g.add(mesh(rbox(W, H, .05, .02), std('#241610', .6), 0, H / 2, -D / 2 + .025));
  for (const s of [-1, 1]) g.add(mesh(rbox(.07, H, D, .02), frameMat, s * (W / 2 - .035), H / 2, 0));
  g.add(mesh(rbox(W + .08, .09, D + .06, .025), frameMat, 0, H + .02, 0));
  g.add(mesh(rbox(W + .08, .12, D + .06, .025), frameMat, 0, .06, 0));
  g.add(mesh(rbox(W - .1, .03, .02, .008), glow('#ffd98a', .9), 0, H - .06, D / 2 - .02, false));
  const shelfYs = [.52, 1.02, 1.52];
  for (const y of shelfYs) {
    g.add(mesh(rbox(W - .12, .045, D - .06, .012), frameMat, 0, y, 0));
    g.add(mesh(rbox(W - .2, .02, .015, .006), glow('#ffd98a', .8), 0, y - .04, D / 2 - .04, false));
  }
  const r = rng(555);
  const clothCols = ['#7f1d2d', '#232a3d', '#e8e2d4', '#14532d', '#c9a44a', '#3b1d5e', '#9fb4d8', '#5e3a1a'];
  // folded clothes stacks on two shelves
  for (const baseY of [.545, 1.545]) {
    for (let stack = 0; stack < 3; stack++) {
      const x = -.52 + stack * .52;
      const layers = 3 + Math.floor(r() * 2);
      for (let i = 0; i < layers; i++) {
        const item = mesh(rbox(.4, .085, .3, .03),
          std(clothCols[Math.floor(r() * clothCols.length)], .85),
          x + (r() - .5) * .02, baseY + .045 + i * .088, .01);
        item.rotation.y = (r() - .5) * .06;
        g.add(item);
      }
    }
  }
  // handbags + hats on the middle shelf
  const bagCols = ['#5e1220', '#17181c', '#8a5a2e'];
  bagCols.forEach((c, i) => {
    const x = -.55 + i * .55;
    const bag = new THREE.Group(); bag.position.set(x, 1.045, .02); g.add(bag);
    bag.add(mesh(rbox(.36, .3, .16, .05), std(c, .42), 0, .15, 0));
    bag.add(mesh(rbox(.37, .07, .17, .03), std(c, .35), 0, .31, 0, false));
    const handle = mesh(new THREE.TorusGeometry(.13, .018, 8, 24, Math.PI), MAT.gold(), 0, .33, 0, false);
    bag.add(handle);
    bag.add(mesh(rbox(.09, .05, .02, .008), MAT.gold(), 0, .27, .09, false));
  });
  // hats + shoe pairs on the bottom shelf
  for (const [x, c] of [[-.55, '#e8e2d4'], [-.12, '#232a3d']] as const) {
    const hat = new THREE.Group(); hat.position.set(x, .145, .02); g.add(hat);
    hat.add(mesh(cyl(.21, .23, .025, 32), std(c, .8), 0, .012, 0));
    const crown = mesh(new THREE.LatheGeometry(
      [new THREE.Vector2(.125, 0), new THREE.Vector2(.12, .1), new THREE.Vector2(.09, .15), new THREE.Vector2(.001, .16)], 28),
      std(c, .8), 0, .02, 0);
    hat.add(crown);
    hat.add(torusFlat(.128, .016, std('#7f1d2d', .6), 0, .045, 0, 32));
  }
  for (let pair = 0; pair < 2; pair++) for (const s of [-1, 1]) {
    const shoe = new THREE.Group();
    shoe.position.set(.38 + pair * .34 + s * .075, .125, .04);
    shoe.rotation.y = s * .08;
    shoe.add(mesh(rbox(.1, .035, .3, .015), std(pair ? '#17130f' : '#5e3a1a', .35), 0, .02, 0));
    const upper = mesh(sph(.07, 16, 12), std(pair ? '#17130f' : '#5e3a1a', .32), 0, .055, .05);
    upper.scale.set(.75, .55, 1.9); shoe.add(upper);
    g.add(shoe);
  }
  // perfume bottles on top
  for (let i = 0; i < 4; i++) {
    const x = -.45 + i * .3;
    g.add(mesh(rbox(.11, .17, .07, .02),
      std(['#f3d98b', '#9fd8e8', '#e8a0b4', '#b4e0c8'][i], .12, .1, { transparent: true, opacity: .88 }),
      x, H + .15, 0, false));
    g.add(mesh(cyl(.028, .028, .06, 12), MAT.gold(), x, H + .27, 0, false));
  }
  return g;
}

// ---------------------------------------------------------------- city backdrop
/** One facade variant: colour map + matching emissive map of lit windows only. */
function facadeMats(base: string, seed: number, warm: number) {
  const r = rng(seed);
  const lit: boolean[][] = [];
  const cols = 8, rows = 14;
  for (let y = 0; y < rows; y++) { lit.push([]); for (let x = 0; x < cols; x++) lit[y].push(r() < warm); }
  const draw = (emissiveOnly: boolean) => canvasTex(256, 448, (g, w, h) => {
    g.fillStyle = emissiveOnly ? '#000000' : base; g.fillRect(0, 0, w, h);
    if (!emissiveOnly) { // subtle concrete noise + floor bands
      for (let i = 0; i < 1600; i++) { g.fillStyle = `rgba(${r() > .5 ? '255,255,255' : '0,0,0'},${r() * .05})`; g.fillRect(r() * w, r() * h, 3, 3); }
    }
    const cw = w / cols, ch = h / rows;
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      const on = lit[y][x];
      if (emissiveOnly && !on) continue;
      const tone = r();
      g.fillStyle = on
        ? (tone > .75 ? '#ffe9b8' : tone > .35 ? '#ffd98a' : '#cfe4ff')
        : (emissiveOnly ? '#000' : '#10151f');
      g.fillRect(x * cw + 6, y * ch + 7, cw - 12, ch - 14);
      if (!emissiveOnly) { g.fillStyle = 'rgba(0,0,0,.45)'; g.fillRect(x * cw + cw / 2 - 1, y * ch + 7, 2, ch - 14); }
    }
  });
  const map = draw(false), emissiveMap = draw(true);
  map.wrapS = map.wrapT = emissiveMap.wrapS = emissiveMap.wrapT = THREE.RepeatWrapping;
  return new THREE.MeshStandardMaterial({
    map, emissive: '#ffffff', emissiveMap, emissiveIntensity: .95, roughness: .85,
  });
}

/**
 * Night city around the casino. ~220x220 overall; the central 76x68 plot is
 * left empty for the building itself, ringed by streets, lamps and blocks.
 */
export function cityBackdrop() {
  const g = new THREE.Group();
  const SIZE = 220, PLOT_X = 76, PLOT_Z = 68;
  const r = rng(987654);

  // ---- starry sky dome with a horizon glow + moon
  const skyTex = canvasTex(1024, 512, (cg, w, h) => {
    const grad = cg.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#04060f');
    grad.addColorStop(.45, '#0a1026');
    grad.addColorStop(.72, '#1b2342');
    grad.addColorStop(.88, '#3a2c4a');
    grad.addColorStop(1, '#57404a');
    cg.fillStyle = grad; cg.fillRect(0, 0, w, h);
    const sr = rng(31337);
    for (let i = 0; i < 900; i++) {
      const y = Math.pow(sr(), 1.6) * h * .8;
      cg.fillStyle = `rgba(255,250,235,${.25 + sr() * .75})`;
      const s = sr() > .96 ? 2.6 : 1.4;
      cg.fillRect(sr() * w, y, s, s);
    }
  });
  skyTex.wrapS = THREE.RepeatWrapping;
  const dome = new THREE.Mesh(new THREE.SphereGeometry(185, 40, 24),
    new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, depthWrite: false, fog: false }));
  dome.position.y = -6;
  dome.renderOrder = -10;
  g.add(dome);
  const moon = mesh(sph(4.2, 28, 20),
    std('#f4ecd8', .9, 0, { emissive: '#e8dcbc', emissiveIntensity: 1.15 }), -105, 92, -130, false);
  moon.receiveShadow = false;
  g.add(moon);
  const moonHalo = new THREE.Sprite(new THREE.SpriteMaterial({
    map: canvasTex(256, 256, (cg) => {
      const grad = cg.createRadialGradient(128, 128, 20, 128, 128, 128);
      grad.addColorStop(0, 'rgba(244,236,216,.55)');
      grad.addColorStop(.4, 'rgba(220,210,190,.18)');
      grad.addColorStop(1, 'rgba(220,210,190,0)');
      cg.fillStyle = grad; cg.fillRect(0, 0, 256, 256);
    }),
    transparent: true, depthWrite: false, fog: false,
  }));
  moonHalo.scale.setScalar(34);
  moonHalo.position.copy(moon.position);
  g.add(moonHalo);

  // ---- ground: four slabs around the empty plot, asphalt + pavement texture
  const groundTex = canvasTex(512, 512, (cg, w, h) => {
    cg.fillStyle = '#15171d'; cg.fillRect(0, 0, w, h);
    const gr = rng(4242);
    for (let i = 0; i < 9000; i++) { cg.fillStyle = `rgba(${gr() > .5 ? '200,210,230' : '0,0,0'},${gr() * .06})`; cg.fillRect(gr() * w, gr() * h, 2, 2); }
    cg.strokeStyle = 'rgba(0,0,0,.5)'; cg.lineWidth = 3;
    cg.strokeRect(1, 1, w - 2, h - 2);
    cg.beginPath(); cg.moveTo(w / 2, 0); cg.lineTo(w / 2, h); cg.stroke();
    cg.beginPath(); cg.moveTo(0, h / 2); cg.lineTo(w, h / 2); cg.stroke();
  });
  groundTex.wrapS = groundTex.wrapT = THREE.RepeatWrapping;
  const groundMat = std('#ffffff', .94, 0, { map: groundTex });
  const slab = (w: number, d: number, x: number, z: number) => {
    const tex = groundTex.clone();
    tex.needsUpdate = true;
    tex.repeat.set(w / 14, d / 14);
    const m = mesh(new THREE.PlaneGeometry(w, d), std('#ffffff', .94, 0, { map: tex }), x, -.02, z, false);
    m.rotation.x = -Math.PI / 2;
    m.receiveShadow = true;
    g.add(m);
  };
  void groundMat;
  const sideW = (SIZE - PLOT_X) / 2, sideD = (SIZE - PLOT_Z) / 2;
  slab(SIZE, sideD, 0, -(PLOT_Z / 2 + sideD / 2));
  slab(SIZE, sideD, 0, PLOT_Z / 2 + sideD / 2);
  slab(sideW, PLOT_Z, -(PLOT_X / 2 + sideW / 2), 0);
  slab(sideW, PLOT_Z, PLOT_X / 2 + sideW / 2, 0);

  // ---- ring road around the plot + outer avenues, with markings
  const roadMat = std('#0e1015', .92);
  const dashMat = std('#d8d2b8', .7, 0, { emissive: '#8a8468', emissiveIntensity: .35 });
  const road = (w: number, d: number, x: number, z: number) => {
    const m = mesh(new THREE.PlaneGeometry(w, d), roadMat, x, 0, z, false);
    m.rotation.x = -Math.PI / 2; m.receiveShadow = true; g.add(m);
  };
  const RX = PLOT_X / 2 + 9, RZ = PLOT_Z / 2 + 9; // ring-road centre lines
  road(RX * 2 + 12, 12, 0, -RZ); road(RX * 2 + 12, 12, 0, RZ);
  road(12, RZ * 2 - 12, -RX, 0); road(12, RZ * 2 - 12, RX, 0);
  road(SIZE, 11, 0, -82); road(SIZE, 11, 0, 82);
  road(11, SIZE, -84, 0); road(11, SIZE, 84, 0);
  // centre dashes (instanced)
  const dashPositions: [number, number, boolean][] = [];
  for (let x = -RX; x <= RX; x += 6) { dashPositions.push([x, -RZ, false], [x, RZ, false]); }
  for (let z = -RZ + 6; z <= RZ - 6; z += 6) { dashPositions.push([-RX, z, true], [RX, z, true]); }
  for (let x = -104; x <= 104; x += 7) { dashPositions.push([x, -82, false], [x, 82, false]); }
  for (let z = -104; z <= 104; z += 7) { dashPositions.push([-84, z, true], [84, z, true]); }
  const dashes = new THREE.InstancedMesh(new THREE.PlaneGeometry(2.6, .32), dashMat, dashPositions.length);
  {
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    dashPositions.forEach(([x, z, vertical], i) => {
      e.set(-Math.PI / 2, 0, vertical ? Math.PI / 2 : 0); q.setFromEuler(e);
      m4.compose(new THREE.Vector3(x, .012, z), q, new THREE.Vector3(1, 1, 1));
      dashes.setMatrixAt(i, m4);
    });
  }
  dashes.receiveShadow = true;
  g.add(dashes);
  // zebra crossings on the ring road in front of each facade
  for (const [cx, cz, vertical] of [[0, RZ, false], [0, -RZ, false], [RX, 0, true], [-RX, 0, true]] as const) {
    for (let i = 0; i < 6; i++) {
      const stripe = mesh(new THREE.PlaneGeometry(vertical ? 9 : .8, vertical ? .8 : 9),
        std('#c8c4b2', .8), cx + (vertical ? 0 : -3.4 + i * 1.36), .014, cz + (vertical ? -3.4 + i * 1.36 : 0), false);
      stripe.rotation.x = -Math.PI / 2;
      g.add(stripe);
    }
  }
  // pavement kerbs hugging the plot
  for (const s of [-1, 1]) {
    g.add(mesh(rbox(PLOT_X + 6, .14, 3, .03), std('#23262e', .9), 0, .05, s * (PLOT_Z / 2 + 1.5), false));
    g.add(mesh(rbox(3, .14, PLOT_Z + 6, .03), std('#23262e', .9), s * (PLOT_X / 2 + 1.5), .05, 0, false));
  }

  // ---- neighbouring buildings on a block grid, plot + roads kept clear
  const facadeVariants = [
    facadeMats('#232733', 101, .42), facadeMats('#2c2620', 202, .5),
    facadeMats('#1d2634', 303, .36), facadeMats('#33242c', 404, .55),
    facadeMats('#262b26', 505, .4), facadeMats('#1a1d2b', 606, .62),
  ];
  const roofMat = std('#14161c', .95);
  const neonCols = ['#ff5c8a', '#38bdf8', '#f3d98b', '#a78bfa', '#34d399'];
  let neonIdx = 0;
  for (let gx = -96; gx <= 96; gx += 24) for (let gz = -96; gz <= 96; gz += 24) {
    const x = gx + (r() - .5) * 4, z = gz + (r() - .5) * 4;
    if (Math.abs(x) < PLOT_X / 2 + 17 && Math.abs(z) < PLOT_Z / 2 + 17) continue; // casino plot + ring road
    if (Math.abs(Math.abs(z) - 82) < 11 || Math.abs(Math.abs(x) - 84) < 11) continue; // avenues
    if (r() < .14) continue; // occasional gap: yard / parking
    const dist = Math.hypot(x, z);
    const hgt = 11 + r() * 20 + Math.max(0, (dist - 70)) * .28 * r(); // taller further out
    const wdt = 13 + r() * 7, dep = 13 + r() * 7;
    const facade = facadeVariants[Math.floor(r() * facadeVariants.length)];
    const mats = [facade, facade, roofMat, roofMat, facade, facade];
    const bGeo = new THREE.BoxGeometry(wdt, hgt, dep);
    const uv = bGeo.attributes.uv;
    for (let vi = 0; vi < uv.count; vi++) uv.setXY(vi, uv.getX(vi) * wdt / 16, uv.getY(vi) * hgt / 24);
    const b = new THREE.Mesh(bGeo, mats); // material array: facades + roof
    b.position.set(x, hgt / 2, z); b.castShadow = b.receiveShadow = true;
    b.rotation.y = (Math.floor(r() * 4)) * Math.PI / 2 + (r() - .5) * .04;
    g.add(b);
    // parapet + rooftop clutter
    const parapet = mesh(rbox(wdt + .4, .7, dep + .4, .05), roofMat, x, hgt + .2, z, false);
    parapet.rotation.y = b.rotation.y; g.add(parapet);
    const hut = mesh(rbox(wdt * .32, 1.6, dep * .3, .08), std('#1e2129', .9),
      x + (r() - .5) * wdt * .4, hgt + 1.1, z + (r() - .5) * dep * .4, false);
    g.add(hut);
    if (r() < .4) { // antenna with a red beacon
      const ax = x + (r() - .5) * wdt * .5, az = z + (r() - .5) * dep * .5;
      g.add(mesh(cyl(.05, .09, 5.5, 6), MAT.darkMetal(), ax, hgt + 3.4, az, false));
      g.add(mesh(sph(.22, 10, 8), glow('#ef4444', 2.2), ax, hgt + 6.2, az, false));
    }
    if (r() < .3) { // neon sign facing the casino
      const c = neonCols[neonIdx++ % neonCols.length];
      const signMesh = mesh(new THREE.PlaneGeometry(wdt * .62, 1.5),
        std(c, .5, 0, { emissive: c, emissiveIntensity: 1.5 }), 0, 0, 0, false);
      const ang = Math.atan2(-z, -x);
      const hx = Math.abs(Math.cos(b.rotation.y)) * wdt / 2 + Math.abs(Math.sin(b.rotation.y)) * dep / 2;
      const hz = Math.abs(Math.sin(b.rotation.y)) * wdt / 2 + Math.abs(Math.cos(b.rotation.y)) * dep / 2;
      const distToWall = hx * Math.abs(Math.cos(ang)) + hz * Math.abs(Math.sin(ang)) + .18;
      signMesh.position.set(x + Math.cos(ang) * distToWall, hgt * (.55 + r() * .3), z + Math.sin(ang) * distToWall);
      signMesh.rotation.y = -ang + Math.PI / 2;
      g.add(signMesh);
    }
  }
  // ---- street lamps (instanced poles + heads) along roads and plot kerbs
  const lampPts: [number, number][] = [];
  for (let x = -RX; x <= RX; x += 16) { lampPts.push([x, -RZ - 6.6], [x, RZ + 6.6]); }
  for (let z = -RZ + 12; z <= RZ - 12; z += 16) { lampPts.push([-RX - 6.6, z], [RX + 6.6, z]); }
  for (let x = -98; x <= 98; x += 24) { lampPts.push([x, -88.6], [x, 88.6]); }
  for (let z = -98; z <= 98; z += 24) { lampPts.push([-90.6, z], [90.6, z]); }
  const poleGeo = cyl(.07, .1, 5.6, 8); poleGeo.translate(0, 2.8, 0);
  const poles = new THREE.InstancedMesh(poleGeo, MAT.darkMetal(), lampPts.length);
  const heads = new THREE.InstancedMesh(sph(.3, 14, 10), glow('#ffd9a0', 2.4), lampPts.length);
  const halos = new THREE.InstancedMesh(new THREE.PlaneGeometry(3.4, 3.4),
    new THREE.MeshBasicMaterial({
      map: canvasTex(128, 128, (cg) => {
        const grad = cg.createRadialGradient(64, 64, 4, 64, 64, 64);
        grad.addColorStop(0, 'rgba(255,217,160,.5)');
        grad.addColorStop(1, 'rgba(255,217,160,0)');
        cg.fillStyle = grad; cg.fillRect(0, 0, 128, 128);
      }),
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
    }), lampPts.length);
  {
    const m4 = new THREE.Matrix4();
    lampPts.forEach(([x, z], i) => {
      m4.makeTranslation(x, 0, z); poles.setMatrixAt(i, m4);
      m4.makeTranslation(x, 5.75, z); heads.setMatrixAt(i, m4);
      m4.makeRotationX(-Math.PI / 2); m4.setPosition(x, .03, z); halos.setMatrixAt(i, m4);
    });
  }
  poles.castShadow = true;
  g.add(poles, heads, halos);

  // ---- trees along the plot kerbs (instanced trunks + canopies)
  const treePts: [number, number][] = [];
  for (let x = -PLOT_X / 2 + 4; x <= PLOT_X / 2 - 4; x += 11) { treePts.push([x, PLOT_Z / 2 + 1.7], [x, -PLOT_Z / 2 - 1.7]); }
  for (let z = -PLOT_Z / 2 + 6; z <= PLOT_Z / 2 - 6; z += 11) { treePts.push([PLOT_X / 2 + 1.7, z], [-PLOT_X / 2 - 1.7, z]); }
  const trunkGeo = cyl(.09, .14, 1.9, 8); trunkGeo.translate(0, .95, 0);
  const trunks = new THREE.InstancedMesh(trunkGeo, std('#2e2018', .9), treePts.length);
  const canopyGeo = sph(1.15, 14, 10); canopyGeo.translate(0, 2.7, 0); canopyGeo.scale(1, 1.18, 1);
  const canopies = new THREE.InstancedMesh(canopyGeo, std('#14301e', .95), treePts.length);
  {
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    treePts.forEach(([x, z], i) => {
      const s = .85 + ((i * 37) % 10) / 28;
      e.set(0, i * 1.7, 0); q.setFromEuler(e);
      m4.compose(new THREE.Vector3(x, 0, z), q, new THREE.Vector3(s, s, s));
      trunks.setMatrixAt(i, m4); canopies.setMatrixAt(i, m4);
    });
  }
  trunks.castShadow = canopies.castShadow = true;
  g.add(trunks, canopies);

  // ---- a few parked / cruising cars with lit headlights
  const carCols = ['#7f1d2d', '#1d3a6e', '#2c2c30', '#c8c8cc', '#14532d', '#5e3a1a'];
  const carAt = (x: number, z: number, rotY: number, c: string) => {
    const car = new THREE.Group();
    car.position.set(x, 0, z); car.rotation.y = rotY;
    car.add(mesh(rbox(4.1, .62, 1.78, .14), std(c, .3, .5), 0, .55, 0));
    const cabin = mesh(rbox(2.1, .55, 1.6, .16), std('#10151f', .14, .6), -.15, 1.08, 0);
    car.add(cabin);
    for (const dx of [-1.35, 1.35]) for (const dz of [-.82, .82]) {
      const wheelM = mesh(cyl(.34, .34, .22, 18), std('#0c0c0e', .85), dx, .34, dz);
      wheelM.rotation.x = Math.PI / 2; car.add(wheelM);
      const hubcap = mesh(cyl(.15, .15, .24, 14), MAT.chrome(), dx, .34, dz, false);
      hubcap.rotation.x = Math.PI / 2; car.add(hubcap);
    }
    for (const dz of [-.58, .58]) {
      car.add(mesh(sph(.11, 12, 8), glow('#fff2cc', 2.4), 2.06, .62, dz, false));
      car.add(mesh(rbox(.06, .12, .3, .03), glow('#ef4444', 1.8), -2.06, .66, dz, false));
    }
    g.add(car);
  };
  carAt(-24, RZ - 2.6, 0, carCols[0]);
  carAt(18, RZ + 2.6, Math.PI, carCols[1]);
  carAt(RX + 2.6, -14, Math.PI / 2, carCols[2]);
  carAt(-RX - 2.6, 20, -Math.PI / 2, carCols[3]);
  carAt(-46, -79.4, 0, carCols[4]);
  carAt(52, 84.6, Math.PI, carCols[5]);
  carAt(86.6, 38, -Math.PI / 2, carCols[1]);
  carAt(-86.6, -42, Math.PI / 2, carCols[0]);
  return g;
}

// ---------------------------------------------------------------- name sprite
/**
 * Nameplate sprite for above a character's head: dark pill, gold rim, white
 * text. Anchored bottom-centre, so position it at head height and it floats
 * just above. depthTest is off so names stay readable through the crowd.
 */
export function nameSprite(text: string): THREE.Sprite {
  const fontPx = 56, padX = 34, padY = 20;
  const measure = document.createElement('canvas').getContext('2d')!;
  measure.font = `600 ${fontPx}px system-ui, sans-serif`;
  const textW = Math.ceil(measure.measureText(text).width);
  const w = textW + padX * 2, h = fontPx + padY * 2;
  const tex = canvasTex(w, h, (g) => {
    g.beginPath(); g.roundRect(3, 3, w - 6, h - 6, (h - 6) / 2);
    g.fillStyle = 'rgba(16,12,26,.78)'; g.fill();
    g.strokeStyle = 'rgba(201,164,74,.95)'; g.lineWidth = 4; g.stroke();
    g.fillStyle = '#ffffff';
    g.font = `600 ${fontPx}px system-ui, sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.shadowColor = 'rgba(0,0,0,.6)'; g.shadowBlur = 6;
    g.fillText(text, w / 2, h / 2 + 2);
  });
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: tex, transparent: true, depthTest: false, depthWrite: false,
  }));
  const height = .34;
  sprite.scale.set(height * w / h, height, 1);
  sprite.center.set(.5, 0);
  sprite.renderOrder = 999;
  return sprite;
}
