// 10.3 3D prototype: procedural canvas textures + shared PBR materials.
import * as THREE from 'three';

// 10.9: texture-size setting. World3D sets this before building the
// scene; procedural canvases are generated at the scaled resolution
// (draw callbacks receive the scaled size, so art stays proportional).
let textureScale = 1;
export function setTextureScale(v: number) {
  textureScale = Number.isFinite(v) ? Math.min(2, Math.max(0.5, v)) : 1;
}
export const getTextureScale = () => textureScale;

function canvasTex(w0: number, h0: number, draw: (g: CanvasRenderingContext2D, w: number, h: number) => void, repeat = 1) {
  const w = Math.max(32, Math.round(w0 * textureScale));
  const h = Math.max(32, Math.round(h0 * textureScale));
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d')!;
  // Draw in authored coordinates, scaled: fixed font sizes/offsets in
  // the callbacks must not drift when the canvas resolution changes.
  g.scale(w / w0, h / h0); draw(g, w0, h0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat, repeat);
  t.anisotropy = textureScale <= 0.5 ? 2 : textureScale < 2 ? 4 : 8; t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
// deterministic pseudo-random for texture veins
const rnd = (seed: number) => { let s = seed; return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; };

export function marbleTex(base: string, vein: string, seed = 7, tiles = 2) {
  return canvasTex(512, 512, (g, w, h) => {
    const r = rnd(seed);
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 900; i++) { // soft mineral clouds
      g.fillStyle = `rgba(${r() > .5 ? '255,255,255' : '0,0,0'},${0.02 + r() * 0.05})`;
      g.beginPath(); g.ellipse(r() * w, r() * h, 20 + r() * 90, 8 + r() * 30, r() * 3, 0, 7); g.fill();
    }
    for (let i = 0; i < 26; i++) { // veins
      g.strokeStyle = vein; g.globalAlpha = 0.12 + r() * 0.3; g.lineWidth = 0.6 + r() * 1.8;
      g.beginPath(); let x = r() * w, y = r() * h; g.moveTo(x, y);
      for (let k = 0; k < 6; k++) { x += (r() - .5) * 160; y += (r() - .5) * 160; g.quadraticCurveTo(x + (r() - .5) * 60, y + (r() - .5) * 60, x, y); }
      g.stroke();
    }
    g.globalAlpha = 1; g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = 3;
    for (let i = 0; i <= tiles; i++) {
      g.beginPath(); g.moveTo(i * w / tiles, 0); g.lineTo(i * w / tiles, h); g.stroke();
      g.beginPath(); g.moveTo(0, i * h / tiles); g.lineTo(w, i * h / tiles); g.stroke();
    }
  });
}
export function carpetTex(base = '#5e1220', accent = '#c9a44a') {
  return canvasTex(512, 512, (g, w, h) => {
    const r = rnd(31); g.fillStyle = base; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 14000; i++) { g.fillStyle = `rgba(${r() > .5 ? '255,210,190' : '0,0,0'},${r() * .09})`; g.fillRect(r() * w, r() * h, 2, 2); }
    g.strokeStyle = accent; g.globalAlpha = .55; g.lineWidth = 2;
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
      const cx = (x + .5) * w / 4, cy = (y + .5) * h / 4;
      g.beginPath(); g.moveTo(cx, cy - 34); g.lineTo(cx + 34, cy); g.lineTo(cx, cy + 34); g.lineTo(cx - 34, cy); g.closePath(); g.stroke();
      g.beginPath(); g.arc(cx, cy, 7, 0, 7); g.stroke();
    }
    g.globalAlpha = 1;
  });
}
export function woodTex(base = '#4a2c17', dark = '#2e1a0c') {
  return canvasTex(512, 512, (g, w, h) => {
    const r = rnd(53); g.fillStyle = base; g.fillRect(0, 0, w, h);
    for (let p = 0; p < 6; p++) {
      g.fillStyle = `rgba(0,0,0,${.05 + r() * .12})`; g.fillRect(0, p * h / 6, w, h / 6);
      for (let i = 0; i < 42; i++) {
        g.strokeStyle = dark; g.globalAlpha = .12 + r() * .25; g.lineWidth = .7 + r() * 1.6;
        const y = p * h / 6 + r() * h / 6; g.beginPath(); g.moveTo(0, y);
        g.bezierCurveTo(w * .3, y + (r() - .5) * 9, w * .7, y + (r() - .5) * 9, w, y); g.stroke();
      }
      g.globalAlpha = 1; g.fillStyle = 'rgba(0,0,0,.5)'; g.fillRect(0, p * h / 6, w, 2);
    }
  });
}
export function feltTex(color = '#14532d') {
  return canvasTex(256, 256, (g, w, h) => {
    const r = rnd(71); g.fillStyle = color; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 9000; i++) { g.fillStyle = `rgba(${r() > .5 ? '255,255,240' : '0,0,0'},${r() * .08})`; g.fillRect(r() * w, r() * h, 1.6, 1.6); }
  });
}
export function cardTex(rank: string, suit: string, red: boolean) {
  const t = canvasTex(128, 180, (g, w, h) => {
    g.fillStyle = '#f7f3e8'; g.beginPath(); g.roundRect(2, 2, w - 4, h - 4, 12); g.fill();
    g.strokeStyle = '#b8ab8c'; g.stroke();
    g.fillStyle = red ? '#b91c1c' : '#1c2430'; g.font = 'bold 34px Georgia'; g.textAlign = 'center';
    g.fillText(rank, 26, 40); g.font = '30px Georgia'; g.fillText(suit, 26, 72);
    g.font = '76px Georgia'; g.fillText(suit, w / 2, h / 2 + 34);
    g.save(); g.translate(w - 26, h - 14); g.rotate(Math.PI); g.font = 'bold 34px Georgia'; g.fillText(rank, 0, 0); g.restore();
  });
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t;
}
export function faceTex(skin: string, opts: { female?: boolean; beard?: boolean; lip?: string } = {}) {
  const t = canvasTex(256, 256, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    const cx = w / 2;
    // soft cheek shading
    const grad = g.createRadialGradient(cx, 120, 20, cx, 130, 120);
    grad.addColorStop(0, 'rgba(255,255,255,.20)'); grad.addColorStop(1, 'rgba(0,0,0,.10)');
    g.fillStyle = grad; g.beginPath(); g.ellipse(cx, 128, 92, 116, 0, 0, 7); g.fill();
    if (opts.female) { g.fillStyle = 'rgba(224,120,130,.35)'; for (const dx of [-52, 52]) { g.beginPath(); g.ellipse(cx + dx, 148, 20, 12, 0, 0, 7); g.fill(); } }
    for (const dx of [-36, 36]) { // eyes
      g.fillStyle = '#fff'; g.beginPath(); g.ellipse(cx + dx, 112, 17, 10, 0, 0, 7); g.fill();
      g.fillStyle = '#3b2a1c'; g.beginPath(); g.arc(cx + dx, 112, 7.5, 0, 7); g.fill();
      g.fillStyle = '#0c0c0c'; g.beginPath(); g.arc(cx + dx, 112, 3.6, 0, 7); g.fill();
      g.fillStyle = '#fff'; g.beginPath(); g.arc(cx + dx + 2.5, 109, 2, 0, 7); g.fill();
      g.strokeStyle = 'rgba(30,20,14,.85)'; g.lineWidth = opts.female ? 4 : 3;
      g.beginPath(); g.ellipse(cx + dx, 110, 17, 10, 0, Math.PI * 1.05, Math.PI * 1.95); g.stroke();
      // brows
      g.strokeStyle = 'rgba(40,26,16,.9)'; g.lineWidth = opts.female ? 5 : 7; g.lineCap = 'round';
      g.beginPath(); g.moveTo(cx + dx - 19, 88); g.quadraticCurveTo(cx + dx, 79, cx + dx + 19, 87); g.stroke();
    }
    // nose
    g.strokeStyle = 'rgba(120,70,45,.55)'; g.lineWidth = 4; g.lineCap = 'round';
    g.beginPath(); g.moveTo(cx + 2, 118); g.quadraticCurveTo(cx + 7, 140, cx, 148); g.stroke();
    g.fillStyle = 'rgba(110,60,40,.5)';
    for (const dx of [-8, 8]) { g.beginPath(); g.ellipse(cx + dx, 152, 4, 2.6, 0, 0, 7); g.fill(); }
    // lips
    g.fillStyle = opts.lip ?? (opts.female ? '#b83a4e' : '#9c5a4e');
    g.beginPath(); g.ellipse(cx, 178, opts.female ? 24 : 19, opts.female ? 9 : 7, 0, 0, 7); g.fill();
    g.strokeStyle = 'rgba(90,30,35,.7)'; g.lineWidth = 2.4;
    g.beginPath(); g.moveTo(cx - 20, 178); g.quadraticCurveTo(cx, 182, cx + 20, 178); g.stroke();
    if (opts.beard) {
      g.fillStyle = 'rgba(38,26,18,.92)';
      g.beginPath(); g.ellipse(cx, 196, 58, 46, 0, 0, Math.PI); g.fill();
      g.beginPath(); g.ellipse(cx, 168, 30, 10, 0, 0, Math.PI); g.fill();
    }
    void skin;
  });
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t;
}
export function suitTex(jacket: string, shirt = '#f2ead8', tie = '#7f1d2d') {
  const t = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = jacket; g.fillRect(0, 0, w, h);
    const r = rnd(97);
    for (let i = 0; i < 2600; i++) { g.fillStyle = `rgba(${r() > .5 ? '255,255,255' : '0,0,0'},${r() * .06})`; g.fillRect(r() * w, r() * h, 2, 2); }
    // shirt V + lapels + tie (front center)
    g.fillStyle = shirt; g.beginPath(); g.moveTo(96, 0); g.lineTo(160, 0); g.lineTo(128, 150); g.closePath(); g.fill();
    g.fillStyle = 'rgba(0,0,0,.28)';
    g.beginPath(); g.moveTo(96, 0); g.lineTo(128, 150); g.lineTo(88, 96); g.lineTo(70, 0); g.closePath(); g.fill();
    g.beginPath(); g.moveTo(160, 0); g.lineTo(128, 150); g.lineTo(168, 96); g.lineTo(186, 0); g.closePath(); g.fill();
    g.fillStyle = tie; g.beginPath(); g.moveTo(120, 6); g.lineTo(136, 6); g.lineTo(133, 26); g.lineTo(139, 118); g.lineTo(128, 140); g.lineTo(117, 118); g.lineTo(123, 26); g.closePath(); g.fill();
    g.fillStyle = '#d9b45b'; for (const y of [168, 200]) { g.beginPath(); g.arc(128, y, 5, 0, 7); g.fill(); }
    g.fillStyle = 'rgba(255,255,255,.85)'; g.fillRect(176, 92, 20, 9); // pocket square
  });
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t;
}
export function signTex(text: string, sub = '', fg = '#f3d98b', bg = '#14101e') {
  const t = canvasTex(1024, 256, (g, w, h) => {
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    const grad = g.createRadialGradient(w / 2, h / 2, 40, w / 2, h / 2, w / 2);
    grad.addColorStop(0, 'rgba(212,175,55,.22)'); grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#c9a44a'; g.lineWidth = 5; g.strokeRect(14, 14, w - 28, h - 28);
    g.fillStyle = fg; g.textAlign = 'center'; g.shadowColor = 'rgba(243,217,139,.8)'; g.shadowBlur = 22;
    g.font = '700 92px Georgia, serif'; g.fillText(text, w / 2, sub ? 122 : 152);
    if (sub) { g.font = '500 44px Georgia, serif'; g.fillText(sub, w / 2, 196); }
  });
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t;
}
export function artTex(seed: number, hue: string) {
  const t = canvasTex(256, 320, (g, w, h) => {
    const r = rnd(seed);
    const grad = g.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, hue); grad.addColorStop(1, '#0d0a14');
    g.fillStyle = grad; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(243,217,139,.9)'; g.beginPath(); g.arc(w * (0.3 + r() * .4), h * .3, 26 + r() * 20, 0, 7); g.fill();
    g.fillStyle = 'rgba(0,0,0,.55)';
    g.beginPath(); g.moveTo(0, h); for (let x = 0; x <= w; x += 32) g.lineTo(x, h * (.55 + r() * .3)); g.lineTo(w, h); g.fill();
    for (let i = 0; i < 60; i++) { g.fillStyle = `rgba(255,240,200,${.3 + r() * .7})`; g.fillRect(r() * w, r() * h * .7, 2, 2); }
  });
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t;
}
export function screenTex(title: string, lines: string[]) {
  const t = canvasTex(512, 320, (g, w, h) => {
    g.fillStyle = '#0b1220'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#f3d98b'; g.font = '700 40px system-ui'; g.textAlign = 'left'; g.fillText(title, 28, 56);
    g.font = '500 30px system-ui';
    lines.forEach((l, i) => { g.fillStyle = i % 2 ? '#9fb4d8' : '#e8eefc'; g.fillText(l, 28, 116 + i * 46); });
  });
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t;
}

export const std = (color: string, rough = .7, metal = 0, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, ...extra });
export const MAT = {
  gold: () => std('#c9a44a', .28, .95),
  brass: () => std('#a87f35', .38, .9),
  chrome: () => std('#cfd6de', .16, 1),
  darkMetal: () => std('#23262e', .42, .8),
  marbleWhite: () => std('#e8e2d4', .22, .05),
  marbleDark: () => std('#2a2c33', .3, .05),
  leatherRed: () => std('#5e1a24', .55, 0),
  leatherGreen: () => std('#173d2a', .55, 0),
  leatherBlack: () => std('#1b1b20', .5, 0),
  velvet: () => std('#6d1220', .95, 0),
  glass: () => new THREE.MeshPhysicalMaterial({ color: '#bcd8e8', roughness: .06, metalness: 0, transparent: true, opacity: .28, side: THREE.DoubleSide }),
  water: () => new THREE.MeshPhysicalMaterial({ color: '#2e7fb8', roughness: .08, metalness: 0, transparent: true, opacity: .72, emissive: '#0a3d5c', emissiveIntensity: .55 }),
};
