// 10.6 — full 3D casino complex (Three.js). One world: 10 rooms, 14 games,
// iso + third-person cameras, modular characters, minimap, night city outside.
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { MAT, std, marbleTex, carpetTex, woodTex, screenTex, setTextureScale } from './materials';
import {
  mesh, column, sofa, armchair, sideTable, plant, painting, signPanel, sconce,
  ropeBarrier, receptionDesk, fountain, chandelier, pokerChair, pokerTable, pendantLamp,
} from './models';
import {
  rouletteTable, blackjackTable, diceTable, hiloStand, durakTable, slotMachine,
  billiardTable, fortuneWheel, barCounter, boutiqueRack, mannequin, mirrorStand,
  shelfUnit, cityBackdrop, nameSprite,
} from './models2';
import { buildCharacter, animateCharacter, poseSeatedCharacter, poseStandingPlayer } from './character3d';
import { SEATED_GUESTS, type SeatedGuest } from './seated';
import { STANDING_PLAYERS, type StandingPlayer } from './players';
import { ROOMS, WORLD3D_OBJECTS, roomAt, type WorldObject } from './layout';
import {
  getGraphicsSettings, getAmbientVolume, getInterfaceSettings,
  getControlSettings, getKeyBindings,
} from '../Settings';
import {
  labelOpacityWithMode, actionForCode, moveAxes, zoomFactor, dragSensitivity,
} from './world-settings';
import { renderPlan, poseAllowed, roomLightsOn, type RenderPlan } from './graphics-plan';
import { audio } from '../audio';
import { createLivingState, stepLiving, type LivingState, type LivingWaypoint } from './living';
import { eventAt, formatCountdown } from './events';
import { eventExcitement, isFinale, reactionAt, clapPose, headYawTo } from './event-reaction';
import { moodForRoom, stepMood, dustField, dustDrift, type RoomMood } from './atmosphere';
import {
  createGovernor, stepGovernor, shouldRenderFrame, effectivePixelRatio, fpsBadgeColor,
  shouldPose, type LabelKind,
} from './perf';
import {
  isFestiveSeason, withFestiveLines, TREE_POS, GARLAND_SPANS, garlandBulbs, snowFlake,
} from './festive';

export { WORLD3D_OBJECTS, ROOMS };
export type { WorldObject };

export interface World3DProps {
  ctx?: any; me: any; onExit: () => void; onOpenGame: (id: string) => void;
  onOpenMenu?: (section: string) => void; onOpenShop?: () => void;
  players?: { id: any; nickname: string; x: number; z: number; appearance?: any; equipped?: any }[];
  items?: any[];
  // 10.6 integration: App drives quick-access teleport/route and presence.
  onApi?: (api: any) => void;
  onPosition?: (x: number, z: number, roomId: string, moving: boolean) => void;
}
type Box = { minX: number; maxX: number; minZ: number; maxZ: number };
const box = (cx: number, cz: number, w: number, d: number): Box =>
  ({ minX: cx - w / 2, maxX: cx + w / 2, minZ: cz - d / 2, maxZ: cz + d / 2 });

// 10.8 event reaction: override arms/head after the normal pose so an
// NPC near the live show watches it and applauds in bursts. Hands-busy
// NPCs (seated guests, billiard players) only turn their heads.
const applyEventClap = (g: THREE.Group, seed: number, amount: number, t: number) => {
  if (amount <= 0.02) return;
  const limbs = g.userData.limbs as Record<string, THREE.Group> | undefined;
  const parts = (g.userData.parts ?? {}) as Record<string, THREE.Group>;
  if (!limbs) return;
  const pose = clapPose(seed, t, amount);
  limbs.armL.rotation.set(pose.armLx, 0, pose.armLz);
  limbs.armR.rotation.set(pose.armRx, 0, pose.armRz);
  if (parts.elbowL) parts.elbowL.rotation.x = pose.elbowL;
  if (parts.elbowR) parts.elbowR.rotation.x = pose.elbowR;
};
const applyEventWatch = (
  g: THREE.Group, x: number, z: number, ry: number,
  toX: number, toZ: number, watch: number,
) => {
  const head = g.userData.head as THREE.Group | undefined;
  if (head && watch > 0.02) head.rotation.y = headYawTo(x, z, ry, toX, toZ) * watch;
};

// 10.9 distance LOD: fade a nameplate/bubble sprite by distance to the
// player. Fully faded sprites are hidden so the renderer skips them.
const applyLabelLod = (sprite: THREE.Sprite | null, kind: LabelKind, dist: number, mode = 'near') => {
  if (!sprite) return;
  const o = labelOpacityWithMode(kind, dist, mode);
  sprite.visible = o > 0.01;
  if (sprite.visible) (sprite.material as THREE.SpriteMaterial).opacity = o;
};

// 10.8 Living Casino: staff keep their posts and watch the player,
// guests and some staff walk waypoint loops in their rooms, pause at
// points of interest, remark on the casino and greet a nearby player.
interface NpcDef3D {
  name: string; x: number; z: number; ry: number; app: any;
  route?: LivingWaypoint[]; greet: string[]; ambient: string[]; speed?: number;
}
const NPCS: NpcDef3D[] = [
  { name: 'Охранник · BOT', x: -3, z: 29.5, ry: Math.PI, app: { gender: 'm', skin: 5, hairStyle: 0, beard: 2, body: 6, muscle: 3 },
    greet: ['Добрый вечер. Проходите, пожалуйста.', 'Всё спокойно. Хорошей игры.'], ambient: [] },
  { name: 'Охранник · BOT', x: 3, z: 29.5, ry: Math.PI, app: { gender: 'm', skin: 7, hairStyle: 0, body: 6, muscle: 3 },
    greet: ['Добро пожаловать в Grand Casino.', 'Гардероб — слева от входа.'], ambient: [] },
  { name: 'София · администратор', x: -6.5, z: 20.2, ry: 0, app: { gender: 'f', skin: 2, hairStyle: 20, hairColor: '#4a2a16', makeup: 2 },
    greet: ['Добрый вечер! Подсказать, где что находится?', 'Рада видеть вас снова!'], ambient: ['Сегодня полный зал…'] },
  { name: 'Виктор Морелли', x: 5, z: 15, ry: -2.2, app: { gender: 'm', skin: 3, hairStyle: 1, hairColor: '#8a8a8a', beard: 2, body: 5 },
    route: [{ x: 5, z: 15, lookX: 0, lookZ: 10 }, { x: -5, z: 15, lookX: 0, lookZ: 10 }, { x: 0, z: 13.9, lookX: 0, lookZ: 10 }],
    greet: ['Добрый вечер. Всё ли вам нравится?', 'Grand Casino к вашим услугам.'],
    ambient: ['Фонтан сегодня особенно хорош.', 'Проверю VIP-зал чуть позже.'], speed: 1.05 },
  { name: 'Крупье рулетки', x: -29, z: 15.4, ry: Math.PI, app: { gender: 'm', skin: 4, hairStyle: 2, beard: 1 },
    greet: ['Ставки сделаны? Колесо ждёт.', 'Добрый вечер, рулетка открыта.'], ambient: ['Красное или чёрное…'] },
  { name: 'Крупье блэкджека', x: -29, z: 4.9, ry: 0, app: { gender: 'f', skin: 2, hairStyle: 18, makeup: 2 },
    greet: ['Двадцать одно — лучшая игра вечера.', 'Присаживайтесь, карты уже в шузе.'], ambient: [] },
  { name: 'Крупье покера', x: -6, z: -5.3, ry: 0, app: { gender: 'm', skin: 5, hairStyle: 1, beard: 2 },
    greet: ['Блайнды растут, игра становится интереснее.', 'Добрый вечер за столом.'], ambient: [] },
  { name: 'Организатор турниров', x: 0, z: -6.8, ry: Math.PI, app: { gender: 'm', skin: 3, hairStyle: 3, body: 5 },
    route: [{ x: 0, z: -6.8, lookX: -6, lookZ: -3.5 }, { x: 9.5, z: -6.8, lookX: 6, lookZ: -10.5 }, { x: -9.5, z: -6.8, lookX: -6, lookZ: -10.5 }],
    greet: ['Турнир по покеру — в восемь вечера!', 'Записывайтесь, мест всё меньше.'],
    ambient: ['Сетка почти заполнена.', 'Финал будет жарким.'], speed: 1.35 },
  { name: 'Марко · карточный клуб', x: -24, z: -6.8, ry: .6, app: { gender: 'm', skin: 4, hairStyle: 4, beard: 3 },
    route: [{ x: -24, z: -6.8, lookX: -30, lookZ: -3.5 }, { x: -18, z: -6.8, lookX: -18, lookZ: -3.5 }, { x: -30, z: -6.8, lookX: -30, lookZ: -3.5 }],
    greet: ['Партия в Дурака? Столы свободны.', 'Добрый вечер в карточном клубе.'],
    ambient: ['Козырь сегодня — пики.', 'Тихая игра, громкие эмоции.'], speed: 1.1 },
  { name: 'Техник автоматов', x: 20, z: 14.5, ry: 1.2, app: { gender: 'f', skin: 6, hairStyle: 22, hairColor: '#7c3aed' },
    route: [{ x: 20, z: 14.5, lookX: 22, lookZ: 16.6 }, { x: 29, z: 14.5, lookX: 27.5, lookZ: 16.4 }, { x: 29, z: 6.5, lookX: 33.8, lookZ: 7 }, { x: 20, z: 6.5, lookX: 18, lookZ: 3.6 }],
    greet: ['Все автоматы проверены, удачи!', 'Gold Seven сегодня щедрый.'],
    ambient: ['Этот автомат звучит как надо.', 'Проверю Плинко ещё раз.'], speed: 1.3 },
  { name: 'Судья бильярда', x: 24, z: -6.8, ry: Math.PI, app: { gender: 'm', skin: 2, hairStyle: 0, beard: 2, body: 4 },
    greet: ['Кий натирается мелом — и вперёд.', 'Добрый вечер в бильярдной.'], ambient: ['Сукно сегодня быстрое.'] },
  { name: 'Изабелла · VIP', x: 12, z: -20, ry: 2.6, app: { gender: 'f', skin: 1, hairStyle: 14, hairColor: '#17120e', makeup: 3, bust: 2 },
    route: [{ x: 12, z: -20, lookX: 0, lookZ: -23 }, { x: -8, z: -20, lookX: 0, lookZ: -23 }, { x: -8, z: -26, lookX: 0, lookZ: -23 }, { x: 8, z: -26, lookX: 0, lookZ: -23 }],
    greet: ['Black Room рад своим гостям.', 'Шампанское уже охлаждено.'],
    ambient: ['Тишина и бархат — как я люблю.', 'VIP-рулетка ждёт своих.'], speed: 1.0 },
  { name: 'Продавец бутика', x: -30, z: 22.5, ry: Math.PI, app: { gender: 'f', skin: 3, hairStyle: 19, makeup: 2 },
    route: [{ x: -30, z: 22.5, lookX: -28.2, lookZ: 20.3 }, { x: -18, z: 22.5, lookX: -19.8, lookZ: 20.3 }, { x: -18, z: 26, lookX: -24, lookZ: 29.8 }, { x: -30, z: 26, lookX: -24, lookZ: 29.8 }],
    greet: ['Новая коллекция уже в бутике!', 'Примерочная свободна, заходите.'],
    ambient: ['Этот смокинг сядет идеально.', 'Поправлю манекен…'], speed: 1.15 },
  { name: 'Бармен Леон', x: 24, z: 31.2, ry: Math.PI, app: { gender: 'm', skin: 4, hairStyle: 5, beard: 2, muscle: 2 },
    greet: ['Что налить? Лимонад — мой фирменный.', 'Добрый вечер у бара!'], ambient: ['Лёд, мята, лайм — готово.'] },
  { name: 'Гостья · NPC', x: -6, z: 14.5, ry: 1, app: { gender: 'f', skin: 2, hairStyle: 15, hairColor: '#b85c2a', makeup: 1 },
    route: [{ x: -6, z: 14.5, lookX: 0, lookZ: 10 }, { x: 6, z: 14.5, lookX: 0, lookZ: 10 }, { x: 6, z: 6, lookX: 0, lookZ: 10 }, { x: -6, z: 6, lookX: 0, lookZ: 10 }],
    greet: ['Какое красивое казино, правда?', 'Вы уже видели колесо фортуны?'],
    ambient: ['Фонтан можно слушать вечно.', 'Сегодня мой вечер, чувствую.'], speed: 1.2 },
  { name: 'Гость · NPC', x: 4.6, z: 5.2, ry: -1, app: { gender: 'm', skin: 6, hairStyle: 2, body: 5 },
    route: [{ x: 4.6, z: 5.2, lookX: 8.6, lookZ: 5.2 }, { x: -4.6, z: 5.2, lookX: -8.6, lookZ: 5.2 }, { x: -4.6, z: 14.8, lookX: 0, lookZ: 10 }, { x: 4.6, z: 14.8, lookX: 0, lookZ: 10 }],
    greet: ['Удачи за столами!', 'Я только что забрал ежедневную награду.'],
    ambient: ['Ещё круг — и за рулетку.', 'Холл как из кино.'], speed: 1.4 },
  { name: 'Гостья · NPC', x: -5.5, z: 28, ry: 1, app: { gender: 'f', skin: 4, hairStyle: 17, hairColor: '#17120e', makeup: 2, hat: 'beret' },
    route: [{ x: -5.5, z: 28, lookX: 0, lookZ: 31.8 }, { x: 5.5, z: 28, lookX: 0, lookZ: 31.8 }, { x: 5.5, z: 20.8, lookX: 0, lookZ: 18 }, { x: -5.5, z: 20.8, lookX: -6.5, lookZ: 19.6 }],
    greet: ['Только вошла — а уже праздник.', 'Подскажите, где рулетка?'],
    ambient: ['Красная дорожка — как на премьере.', 'Сначала кофе, потом игры.'], speed: 1.25 },
  { name: 'Гость · NPC', x: 19, z: 26.5, ry: -1, app: { gender: 'm', skin: 3, hairStyle: 3, beard: 1, body: 4 },
    route: [{ x: 19, z: 26.5, lookX: 24, lookZ: 30.2 }, { x: 29, z: 26.5, lookX: 24, lookZ: 30.2 }, { x: 29, z: 23.5, lookX: 24, lookZ: 20.5 }, { x: 19, z: 23.5, lookX: 24, lookZ: 20.5 }],
    greet: ['Бар здесь отличный, рекомендую.', 'Перед покером — лимонад.'],
    ambient: ['Музыка в лаунже — топ.', 'Ещё пять минут отдыха.'], speed: 1.1 },
  { name: 'Гостья · NPC', x: -30, z: 10, ry: 1, app: { gender: 'f', skin: 1, hairStyle: 21, hairColor: '#e8c766', makeup: 3, accessory: 'necklace_pearl' },
    route: [{ x: -30, z: 10, lookX: -29, lookZ: 13.5 }, { x: -18, z: 10, lookX: -19, lookZ: 6.5 }, { x: -18, z: 16, lookX: -19, lookZ: 13.5 }, { x: -30, z: 16, lookX: -29, lookZ: 13.5 }],
    greet: ['Рулетка №1 сегодня горячая!', 'Вы на красное или чёрное?'],
    ambient: ['Шарик уже трижды лёг на зеро…', 'Слежу за серией.'], speed: 1.3 },
  { name: 'Гость · NPC', x: 17, z: -6.8, ry: -1, app: { gender: 'm', skin: 5, hairStyle: 4, beard: 2, body: 5 },
    route: [{ x: 17, z: -6.8, lookX: 18.5, lookZ: -3.5 }, { x: 31, z: -6.8, lookX: 29.5, lookZ: -3.5 }, { x: 31, z: -12.8, lookX: 24, lookZ: -10.5 }, { x: 17, z: -12.8, lookX: 24, lookZ: -10.5 }],
    greet: ['Партию в девятку?', 'Бильярдная сегодня в ударе.'],
    ambient: ['Красивый удар был у третьего стола.', 'Мел, кий — и тишина.'], speed: 1.2 },
];

export default function World3D({ onOpenGame, onOpenMenu, onOpenShop, me, players, items, onApi, onPosition }: World3DProps) {
  const mountRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<HTMLCanvasElement>(null);
  const [room, setRoom] = useState('Главный вход');
  const [fps, setFps] = useState(0);
  const [near, setNear] = useState<WorldObject | null>(null);
  // 10.9: FPS limit / power saving / FPS badge settings are honoured live.
  const [perfUi, setPerfUi] = useState(() => {
    const g = getGraphicsSettings();
    return { fpsLimit: g.fpsLimit as number, showFps: g.showFps };
  });
  const [camMode, setCamMode] = useState<'iso' | 'third'>(() => {
    const saved = localStorage.getItem('lc-3d-camera');
    if (saved === 'iso' || saved === 'third') return saved;
    return getControlSettings().cameraMode === 'third' ? 'third' : 'iso';
  });
  // 10.9: interface/control settings are honoured live in the world.
  const [worldUi, setWorldUi] = useState(() => ({
    iface: getInterfaceSettings(), ctrl: getControlSettings(),
  }));
  const [mapOpen, setMapOpen] = useState(true);
  const [mapRotate, setMapRotate] = useState(false);
  // Festive decor is decided once per world entry (15 Dec – 10 Jan), so the
  // banner, the tree and the event rotation always agree with each other.
  const [festiveUi] = useState(() => isFestiveSeason(Date.now()));
  const [liveEvent, setLiveEvent] = useState(() => eventAt(Date.now(), festiveUi));
  useEffect(() => {
    const id = setInterval(() => setLiveEvent(eventAt(Date.now(), festiveUi)), 1000);
    return () => clearInterval(id);
  }, [festiveUi]);
  const apiRef = useRef<any>(null);
  const playersRef = useRef(players); playersRef.current = players;
  const onPositionRef = useRef(onPosition); onPositionRef.current = onPosition;
  const onApiRef = useRef(onApi); onApiRef.current = onApi;

  useEffect(() => {
    const mount = mountRef.current!;
    // 10.9: full graphics plan, not just the resolved preset. Antialias
    // and texture resolution are fixed at creation, so they apply on
    // entry; everything else re-applies live via applyGraphics below.
    const entryPlan = renderPlan(getGraphicsSettings());
    setTextureScale(entryPlan.textureScale);
    const renderer = new THREE.WebGLRenderer({
      antialias: entryPlan.antialias, powerPreference: 'high-performance',
    });
    renderer.shadowMap.enabled = entryPlan.shadowsEnabled;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    mount.appendChild(renderer.domElement);
    renderer.domElement.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;touch-action:none;display:block';

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#070b18');
    scene.fog = new THREE.Fog('#070b18', 90, 210);
    const isoCam = new THREE.OrthographicCamera(-1, 1, 1, -1, .1, 260);
    const perspCam = new THREE.PerspectiveCamera(58, 1, .1, 320);
    let mode: 'iso' | 'third' = (() => {
      const saved = localStorage.getItem('lc-3d-camera');
      if (saved === 'iso' || saved === 'third') return saved;
      return getControlSettings().cameraMode === 'third' ? 'third' : 'iso';
    })();
    // Live device settings (interface/control/keys), refreshed on change.
    const live = {
      iface: getInterfaceSettings(), ctrl: getControlSettings(), keys: getKeyBindings(),
    };
    const refreshLive = () => {
      live.iface = getInterfaceSettings();
      live.ctrl = getControlSettings();
      live.keys = getKeyBindings();
    };
    window.addEventListener('lc-settings-changed', refreshLive);

    const hemi = new THREE.HemisphereLight('#ffe8c4', '#141126', .8);
    scene.add(hemi);
    const amb = new THREE.AmbientLight('#5a4a7a', .32);
    scene.add(amb);
    const sun = new THREE.DirectionalLight('#ffe2b0', 1.45);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -34, right: 34, top: 34, bottom: -34, far: 110 });
    sun.shadow.bias = -0.0004; sun.shadow.radius = 4;
    scene.add(sun); scene.add(sun.target);
    let lightCount = 0;
    const roomLights: THREE.PointLight[] = [];
    const point = (x: number, y: number, z: number, color: string, i: number, d = 17) => {
      if (lightCount >= 14) return null; lightCount++;
      const p = new THREE.PointLight(color, i, d, 1.6); p.position.set(x, y, z);
      scene.add(p); roomLights.push(p); return p;
    };

    const colliders: Box[] = [];
    const fadeWalls: { mat: THREE.MeshStandardMaterial; cx: number; cz: number; nx: number; nz: number }[] = [];
    const add = (o: THREE.Object3D, x = 0, z = 0, ry = 0, collide?: [number, number]) => {
      o.position.x += x; o.position.z += z; if (ry) o.rotation.y = ry;
      scene.add(o);
      if (collide) {
        const swap = Math.abs(Math.sin(ry)) > .7;
        colliders.push(box(x, z, swap ? collide[1] : collide[0], swap ? collide[0] : collide[1]));
      }
      return o;
    };

    // ---------- city + foundation (no black void) ----------
    scene.add(cityBackdrop());
    const found = mesh(new THREE.BoxGeometry(76, 1.1, 68), std('#23202c', .85), 0, -.56, 0, false);
    found.receiveShadow = true; scene.add(found);
    const plaza = mesh(new THREE.BoxGeometry(30, .12, 14), std('#2c2c34', .7), 0, -.02, 40, false);
    plaza.receiveShadow = true; scene.add(plaza);

    // ---------- floors per room ----------
    const floorTex = (kind: string) => kind === 'light' ? marbleTex('#ddd6c4', '#8a7a55', 11)
      : kind === 'dark' ? marbleTex('#33363f', '#c9a44a', 23)
      : kind === 'black' ? marbleTex('#17171c', '#c9a44a', 41)
      : kind === 'carpet' ? carpetTex('#173d2a', '#c9a44a')
      : woodTex('#3d2412', '#241305');
    for (const r of ROOMS) {
      const w = r.x2 - r.x1, d = r.z2 - r.z1, tex = floorTex(r.floor);
      tex.repeat.set(w / 4, d / 4);
      const f = mesh(new THREE.PlaneGeometry(w, d), std('#ffffff', r.floor === 'carpet' ? .95 : .28, .04, { map: tex }),
        (r.x1 + r.x2) / 2, 0, (r.z1 + r.z2) / 2, false);
      f.rotation.x = -Math.PI / 2; f.receiveShadow = true; scene.add(f);
    }
    const carpet = mesh(new THREE.PlaneGeometry(3.6, 30), std('#ffffff', .95, 0, { map: carpetTex() }), 0, .012, 17, false);
    carpet.rotation.x = -Math.PI / 2; carpet.receiveShadow = true; scene.add(carpet);

    // ---------- walls with door openings ----------
    const H = 4.6;
    function wall(cx: number, cz: number, len: number, ry: number, nx: number, nz: number, mat0?: THREE.Material) {
      const mat = (mat0 ?? std('#2b2438', .82)).clone() as THREE.MeshStandardMaterial;
      mat.transparent = true;
      const g = new THREE.Group();
      g.add(mesh(new THREE.BoxGeometry(len, H, .36), mat, 0, H / 2, 0));
      const corniceMat = MAT.gold(); corniceMat.transparent = true;
      g.add(mesh(new THREE.BoxGeometry(len, .18, .48), corniceMat, 0, H - .12, 0, false));
      const baseMat = std('#171221', .7); baseMat.transparent = true;
      g.add(mesh(new THREE.BoxGeometry(len, .3, .44), baseMat, 0, .15, 0, false));
      const panelMat = std('#3a2f4a', .78); panelMat.transparent = true;
      const brassMat = MAT.brass(); brassMat.transparent = true;
      const n = Math.max(1, Math.floor(len / 3));
      for (let i = 0; i < n; i++) {
        const px = -len / 2 + (i + .5) * len / n;
        g.add(mesh(new THREE.BoxGeometry(len / n - .6, 2.6, .05), panelMat, px, 2, .2, false));
        g.add(mesh(new THREE.BoxGeometry(len / n - .48, 2.72, .03), brassMat, px, 2, .185, false));
      }
      for (const m of [corniceMat, baseMat, panelMat, brassMat])
        fadeWalls.push({ mat: m, cx, cz, nx, nz });
      g.position.set(cx, 0, cz); g.rotation.y = ry; scene.add(g);
      const horiz = Math.abs(Math.sin(ry)) < .5;
      colliders.push(box(cx, cz, horiz ? len : .55, horiz ? .55 : len));
      fadeWalls.push({ mat, cx, cz, nx, nz });
      return g;
    }
    // divider with openings at given centers (along axis), opening width 5
    function dividerH(z: number, x1: number, x2: number, openings: number[]) {
      const cuts = [...openings].sort((a, b) => a - b);
      let cur = x1;
      for (const o of cuts) {
        const end = o - 2.5;
        if (end > cur + .4) wall((cur + end) / 2, z, end - cur, 0, 0, 1);
        for (const s of [-1, 1]) add(column(H, .3), o + s * 2.7, z, 0, [.75, .75]);
        const lintel = mesh(new THREE.BoxGeometry(6.2, .55, .55), MAT.gold(), o, H - .35, z);
        scene.add(lintel);
        cur = o + 2.5;
      }
      if (x2 > cur + .4) wall((cur + x2) / 2, z, x2 - cur, 0, 0, 1);
    }
    function dividerV(x: number, z1: number, z2: number, openings: number[]) {
      const cuts = [...openings].sort((a, b) => a - b);
      let cur = z1;
      for (const o of cuts) {
        const end = o - 2.5;
        if (end > cur + .4) wall(x, (cur + end) / 2, end - cur, Math.PI / 2, 1, 0);
        for (const s of [-1, 1]) add(column(H, .3), x, o + s * 2.7, 0, [.75, .75]);
        const lintel = mesh(new THREE.BoxGeometry(.55, .55, 6.2), MAT.gold(), x, H - .35, o);
        scene.add(lintel);
        cur = o + 2.5;
      }
      if (z2 > cur + .4) wall(x, (cur + z2) / 2, z2 - cur, Math.PI / 2, 1, 0);
    }
    // outer walls (exterior facade color outside via second shell)
    wall(0, 32.2, 72.8, 0, 0, 1); wall(0, -32.2, 72.8, 0, 0, -1);
    wall(-36.2, 0, 64.8, Math.PI / 2, -1, 0); wall(36.2, 0, 64.8, Math.PI / 2, 1, 0);
    // facade: stone shell + lit windows + roof rim (visible from outside/above)
    const facade = new THREE.Group();
    // 10.6 fix: facade shells + windows fade on the camera side and the roof
    // is an open rim frame — a solid slab hid the whole interior from iso cam.
    for (const [x, z, w, d, nx, nz] of [[0, 32.75, 73.6, .5, 0, 1], [0, -32.75, 73.6, .5, 0, -1],
      [-36.75, 0, .5, 65.6, -1, 0], [36.75, 0, .5, 65.6, 1, 0]] as const) {
      const stone = std('#3a3448', .8); stone.transparent = true;
      facade.add(mesh(new THREE.BoxGeometry(w, H + 1.6, d), stone, x, (H + 1.6) / 2 - .4, z, false));
      fadeWalls.push({ mat: stone, cx: x, cz: z, nx, nz });
      const rimMat = std('#241f30', .7); rimMat.transparent = true;
      facade.add(mesh(new THREE.BoxGeometry(w === .5 ? 1.1 : w + .8, .5, d === .5 ? 1.1 : d + .8),
        rimMat, x, H + 1.35, z, false));
      fadeWalls.push({ mat: rimMat, cx: x, cz: z, nx, nz });
    }
    const winMat = std('#ffd9a0', .4, 0, { emissive: '#ffb85c', emissiveIntensity: 1.5 });
    winMat.transparent = true;
    fadeWalls.push({ mat: winMat, cx: 0, cz: 33, nx: 0, nz: 1 });
    const winGeo = new THREE.PlaneGeometry(1.5, 2.2);
    const wins = new THREE.InstancedMesh(winGeo, winMat, 96);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), one = new THREE.Vector3(1, 1, 1);
    let wi = 0;
    for (let i = 0; i < 24 && wi < 96; i++) {
      const x = -34.5 + i * 3;
      for (const [z, ry] of [[33.02, 0], [-33.02, Math.PI]] as const) {
        e.set(0, ry, 0); q.setFromEuler(e);
        m4.compose(new THREE.Vector3(x, 2.6, z), q, one); wins.setMatrixAt(wi++, m4);
      }
    }
    for (let i = 0; i < 21 && wi < 96; i++) {
      const z = -30 + i * 3;
      for (const [x, ry] of [[-37.02, -Math.PI / 2], [37.02, Math.PI / 2]] as const) {
        e.set(0, ry, 0); q.setFromEuler(e);
        m4.compose(new THREE.Vector3(x, 2.6, z), q, one); wins.setMatrixAt(wi++, m4);
      }
    }
    wins.count = wi; facade.add(wins);
    scene.add(facade);
    // internal dividers
    dividerH(18, -36, 36, [-24, 0, 24]);
    dividerH(2, -36, 36, [-24, 0, 24]);
    dividerH(-14, -36, 36, [-24, 0, 24]);
    dividerV(-12, -14, 32, [25, 10, -6]);
    dividerV(12, -14, 32, [25, 10, -6]);
    dividerV(-12, -32, -14, []); dividerV(12, -32, -14, []); // VIP subdivisions closed decor walls (openings via -14 row)

    // ---------- interactable objects ----------
    const modelFor = (o: WorldObject): THREE.Group => {
      switch (o.model) {
        case 'roulette': return rouletteTable();
        case 'blackjack': return blackjackTable();
        case 'dice': return diceTable();
        case 'hilo': return hiloStand();
        case 'durak': return durakTable();
        case 'billiard': return billiardTable();
        case 'wheel': return fortuneWheel();
        case 'poker': return pokerTable(parseInt(o.id.replace(/\D/g, '')) || 1);
        case 'desk': return receptionDesk(3.8);
        case 'bar': return barCounter();
        default: return slotMachine(o.model.replace('slot:', '') as any);
      }
    };
    const highlights = new Map<string, THREE.Mesh>();
    const objectLabels: { sprite: THREE.Sprite; x: number; z: number }[] = [];
    for (const o of WORLD3D_OBJECTS) {
      add(modelFor(o), o.x, o.z, o.ry, o.collide);
      const ring = mesh(new THREE.RingGeometry(1.15, 1.32, 40),
        new THREE.MeshBasicMaterial({ color: '#ffd76a', transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false }),
        o.x, .03, o.z, false);
      ring.rotation.x = -Math.PI / 2; scene.add(ring);
      highlights.set(o.id, ring);
      const label = nameSprite(o.name);
      label.position.set(o.x, 3.1, o.z); label.scale.set(3.4, .85, 1);
      scene.add(label);
      objectLabels.push({ sprite: label, x: o.x, z: o.z });
      // chairs around tables
      if (['poker', 'durak', 'blackjack', 'roulette', 'billiard'].includes(o.model)) {
        const n = o.model === 'poker' ? 6 : o.model === 'durak' ? 4 : 0;
        for (let c = 0; c < n; c++) {
          const a = c / n * Math.PI * 2 + .26;
          const rx = o.model === 'poker' ? 2.1 : 1.65, rz = o.model === 'poker' ? 1.5 : 1.65;
          const cx = o.x + Math.cos(a) * rx, cz = o.z + Math.sin(a) * rz;
          add(pokerChair(), cx, cz, Math.atan2(o.x - cx, o.z - cz), [.6, .6]);
        }
        const lamp = add(pendantLamp(), o.x, o.z); lamp.position.y = 3.15;
      }
    }

    // ---------- room dressing ----------
    const sign = (text: string, sub: string, x: number, z: number, ry = 0, w = 6) => {
      const s = add(signPanel(text, sub, w, 1.25), x, z, ry); s.position.y = 3.6; return s;
    };
    const lounge = (x: number, z: number, ry: number, color = '#5e1a24') => {
      add(sofa(color, 2.7), x, z, ry, [2.8, 1.1]);
      add(sideTable(), x + Math.sin(ry) * 1.3, z + Math.cos(ry) * 1.3, 0, [.7, .7]);
    };
    // entrance
    for (let i = -2; i <= 2; i++) {
      const dg = new THREE.Group();
      dg.add(mesh(new THREE.BoxGeometry(2.6, 3.6, .08), MAT.glass(), 0, 1.8, 0, false));
      dg.add(mesh(new THREE.BoxGeometry(2.72, .14, .14), MAT.gold(), 0, 3.65, 0, false));
      for (const s of [-1, 1]) dg.add(mesh(new THREE.BoxGeometry(.12, 3.7, .14), MAT.gold(), s * 1.32, 1.85, 0, false));
      dg.position.set(i * 2.95, 0, 31.95); scene.add(dg);
    }
    sign('LUCKY CHIPS', 'GRAND CASINO', 0, 31.8, Math.PI, 8);
    for (const s of [-1, 1]) {
      add(column(H, .4), s * 6.5, 27, 0, [1, 1]); add(column(H, .4), s * 6.5, 21.5, 0, [1, 1]);
      add(ropeBarrier(3.4), s * 3.2, 26.5, Math.PI / 2, [.5, 3.5]);
      add(ropeBarrier(3.4), s * 3.2, 22.8, Math.PI / 2, [.5, 3.5]);
      add(plant(1.2), s * 10.4, 30.4, 0, [.85, .85]); add(plant(1.05), s * 10.4, 19.6, 0, [.85, .85]);
      lounge(s * 8.6, 24.5, s > 0 ? -Math.PI / 2 : Math.PI / 2);
    }
    add(receptionDesk(4.2), -6.5, 19.6, 0, [4.5, 1.2]);
    point(0, 4, 26, '#ffd9a0', 60, 20);
    // hall
    const fount = add(fountain(), 0, 10, 0, [5.4, 5.4]);
    // Cache animated fountain parts once instead of traversing every frame.
    const fountWater: THREE.Mesh[] = [], fountJets: THREE.Mesh[] = [];
    fount.traverse(o => {
      if (o.name === 'water') fountWater.push(o as THREE.Mesh);
      if (o.name === 'jet') fountJets.push(o as THREE.Mesh);
    });
    const chand = add(chandelier(1.6), 0, 10); chand.position.y = 5.1;
    point(0, 4.5, 10, '#ffd9a0', 65, 21); point(0, 1.4, 10, '#5db8ff', 30, 12);
    sign('GRAND CASINO', 'центральный холл', 0, 17.7, Math.PI, 6.4);
    for (const s of [-1, 1]) {
      add(column(H, .42), s * 9.5, 15.5, 0, [1, 1]); add(column(H, .42), s * 9.5, 4.5, 0, [1, 1]);
      lounge(s * 9.8, 10, s > 0 ? -Math.PI / 2 : Math.PI / 2, '#173d2a');
      add(plant(1.25), s * 10.6, 16.6, 0, [.85, .85]);
      const pt = add(painting(s > 0 ? 13 : 17, s > 0 ? '#173d2a' : '#4a2a5e', 1.8, 2.3), s * 11.8, 10, s > 0 ? -Math.PI / 2 : Math.PI / 2);
      pt.position.y = 2.4;
    }
    const info = new THREE.Group();
    info.add(mesh(new THREE.BoxGeometry(2.4, 1.5, .09), MAT.darkMetal(), 0, 2, 0));
    const iscr = mesh(new THREE.PlaneGeometry(2.25, 1.35),
      new THREE.MeshStandardMaterial({ emissive: '#ffffff', emissiveIntensity: .8, emissiveMap: screenTex('ТУРНИРЫ', ['Покер · 20:00', 'Дурак · 21:00', 'Бильярд · 22:00']) }), 0, 2, .06, false);
    info.add(iscr); info.add(mesh(new THREE.CylinderGeometry(.05, .07, 1.3, 12), MAT.brass(), 0, .65, 0));
    add(info, -5.5, 16.8, .4, [.8, .8]);

    // ---------- 10.8 festive season: tree by the fountain, garlands, snow ----------
    // Date-driven (15 Dec – 10 Jan, see festive.ts): outside the window none
    // of this is built and the world is exactly as before.
    const festive = isFestiveSeason(Date.now());
    let treeStar: THREE.Mesh | null = null;
    let treeLight: THREE.PointLight | null = null;
    const garlandMats: THREE.MeshStandardMaterial[] = [];
    let snowPts: THREE.Points | null = null;
    const SNOW = 550;
    if (festive) {
      const tree = new THREE.Group();
      tree.position.set(TREE_POS.x, 0, TREE_POS.z);
      const skirt = mesh(new THREE.CylinderGeometry(1.7, 1.8, .06, 36), std('#7a1626', .8), 0, .03, 0, false);
      skirt.receiveShadow = true; tree.add(skirt);
      tree.add(mesh(new THREE.CylinderGeometry(.42, .55, .5, 20), MAT.gold(), 0, .28, 0)); // planter
      tree.add(mesh(new THREE.CylinderGeometry(.09, .13, .8, 12), std('#4a2c17', .85), 0, .8, 0)); // trunk
      const tiers: [number, number, number][] = [ // radius, centre y, height
        [1.35, 1.35, 1.6], [1.1, 2.1, 1.5], [.84, 2.8, 1.35], [.56, 3.45, 1.2],
      ];
      tiers.forEach(([r, y, h], i) => {
        tree.add(mesh(new THREE.ConeGeometry(r, h, 28), std(i % 2 ? '#0f4426' : '#14532d', .88), 0, y, 0));
      });
      // ornaments + spiral light string, instanced per colour
      const ornCols = ['#c62f35', '#ffd76a', '#5db8ff', '#e8e2d4', '#ff8ac2'];
      const ornByColor = new Map<string, THREE.Matrix4[]>();
      const m4 = new THREE.Matrix4();
      for (let i = 0; i < 85; i++) {
        const t = i / 85, y = .72 + t * 3.15, r = 1.38 * (1 - t * .74) + .03, a = i * 2.39996;
        const c = ornCols[i % ornCols.length];
        if (!ornByColor.has(c)) ornByColor.set(c, []);
        ornByColor.get(c)!.push(new THREE.Matrix4().setPosition(Math.cos(a) * r, y, Math.sin(a) * r));
      }
      for (const [c, mats] of ornByColor) {
        const inst = new THREE.InstancedMesh(new THREE.SphereGeometry(.055, 12, 10),
          std(c, .25, .55, { emissive: c, emissiveIntensity: .35 }), mats.length);
        mats.forEach((mm, i) => inst.setMatrixAt(i, mm));
        tree.add(inst);
      }
      const spiral = new THREE.InstancedMesh(new THREE.SphereGeometry(.032, 10, 8),
        std('#ffd76a', .4, 0, { emissive: '#ffd76a', emissiveIntensity: 2.2 }), 110);
      for (let i = 0; i < 110; i++) {
        const t = i / 110, y = .68 + t * 3.25, r = 1.42 * (1 - t * .74), a = t * Math.PI * 11;
        spiral.setMatrixAt(i, m4.setPosition(Math.cos(a) * r, y, Math.sin(a) * r));
      }
      tree.add(spiral);
      treeStar = mesh(new THREE.OctahedronGeometry(.19),
        std('#ffd76a', .3, .4, { emissive: '#ffd76a', emissiveIntensity: 2.6 }), 0, 4.18, 0, false);
      treeStar.scale.y = 1.55; tree.add(treeStar);
      const giftCols = ['#7a1626', '#173d5c', '#14532d', '#5c3a8c', '#b8860b'];
      giftCols.forEach((c, i) => {
        const a = i / giftCols.length * Math.PI * 2 + .5, gx = Math.cos(a) * 1.25, gz = Math.sin(a) * 1.25;
        const sz = .34 + (i % 3) * .09;
        const gift = mesh(new THREE.BoxGeometry(sz, sz * .72, sz), std(c, .55), gx, sz * .36 + .05, gz);
        gift.rotation.y = a; tree.add(gift);
        const ribbon = mesh(new THREE.BoxGeometry(sz * 1.02, sz * .74, .07), MAT.gold(), gx, sz * .36 + .05, gz, false);
        ribbon.rotation.y = a; tree.add(ribbon);
      });
      scene.add(tree);
      colliders.push(box(TREE_POS.x, TREE_POS.z, 2.5, 2.5));
      treeLight = new THREE.PointLight('#ffb85c', 24, 12, 1.6);
      treeLight.position.set(TREE_POS.x, 2.6, TREE_POS.z); scene.add(treeLight);

      // garland strings between the entrance/hall columns
      const bulbByColor = new Map<string, THREE.Matrix4[]>();
      for (const span of GARLAND_SPANS) {
        const pts: THREE.Vector3[] = [];
        for (let i = 0; i <= 24; i++) {
          const t = i / 24;
          pts.push(new THREE.Vector3(
            span.ax + (span.bx - span.ax) * t,
            span.ay + (span.by - span.ay) * t - span.sag * 4 * t * (1 - t),
            span.az + (span.bz - span.az) * t));
        }
        scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts),
          new THREE.LineBasicMaterial({ color: '#1d4d2e', transparent: true, opacity: .9 })));
        for (const b of garlandBulbs(span)) {
          if (!bulbByColor.has(b.color)) bulbByColor.set(b.color, []);
          bulbByColor.get(b.color)!.push(new THREE.Matrix4().setPosition(b.x, b.y - .07, b.z));
        }
      }
      for (const [c, mats] of bulbByColor) {
        const mat = std(c, .4, 0, { emissive: c, emissiveIntensity: 1.7 });
        garlandMats.push(mat);
        const inst = new THREE.InstancedMesh(new THREE.SphereGeometry(.05, 10, 8), mat, mats.length);
        mats.forEach((mm, i) => inst.setMatrixAt(i, mm));
        scene.add(inst);
      }

      // gentle snow over the entrance and hall
      const snowPos = new Float32Array(SNOW * 3);
      const snowGeo = new THREE.BufferGeometry();
      snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPos, 3));
      snowPts = new THREE.Points(snowGeo, new THREE.PointsMaterial({
        color: '#ffffff', size: .07, transparent: true, opacity: .85,
        depthWrite: false, sizeAttenuation: true,
      }));
      snowPts.frustumCulled = false;
      scene.add(snowPts);
    }
    // main hall
    sign('ИГРОВОЙ ЗАЛ', 'рулетка · блэкджек · кости', -24, 17.7, Math.PI, 7);
    point(-24, 4, 10, '#ffd9a0', 55, 20);
    lounge(-24, 3.6, 0, '#173d2a');
    for (const s of [-1, 1]) add(plant(1.1), -24 + s * 10.6, 16.6, 0, [.85, .85]);
    // slots
    sign('ЗАЛ АВТОМАТОВ', 'Gold Seven · Плинко · Кено', 24, 17.7, Math.PI, 7);
    point(24, 4, 10, '#c9a0ff', 50, 20);
    lounge(16, 10, Math.PI / 2, '#2a1a4a'); lounge(24, 10.5, 0, '#2a1a4a');
    // poker
    sign('ПОКЕРНЫЙ КЛУБ', 'Texas Hold’em', 0, 1.7, Math.PI, 6.4);
    point(0, 4, -6, '#ffd9a0', 55, 20);
    add(receptionDesk(3.4), 0, -.9, Math.PI, [3.7, 1.2]);
    // card
    sign('КАРТОЧНЫЙ КЛУБ', 'Дурак', -24, 1.7, Math.PI, 6.4);
    point(-24, 4, -6, '#ffe8c4', 50, 20);
    lounge(-33.5, -10.5, Math.PI / 2); lounge(-14.5, -10.5, -Math.PI / 2);
    // billiard
    sign('БИЛЬЯРДНАЯ', '8 Ball · 9 Ball', 24, 1.7, Math.PI, 6.4);
    point(24, 4, -6, '#cfe8d8', 50, 20);
    for (const x of [15, 20, 28, 33]) { // cue racks
      const rack = new THREE.Group();
      rack.add(mesh(new THREE.BoxGeometry(1.4, 2.2, .18), std('#3a2110', .5), 0, 1.1, 0));
      for (let i = 0; i < 5; i++) {
        const cue = mesh(new THREE.CylinderGeometry(.018, .03, 1.45, 8), std('#c9a06a', .5), -.5 + i * .25, 1.05, .16, false);
        cue.rotation.x = .12; rack.add(cue);
      }
      add(rack, x, -13.7, 0, [1.5, .5]);
    }
    lounge(24, -1.8, Math.PI, '#173d2a');
    // VIP
    sign('BLACK ROOM', 'VIP · только для своих', 0, -31.8, 0, 8);
    point(0, 4, -23, '#e8c766', 55, 22); point(-24, 4, -23, '#b98aff', 40, 18); point(24, 4, -23, '#b98aff', 40, 18);
    for (const x of [-30, -18, -6, 6, 18, 30]) add(column(H, .42), x, -17.5, 0, [1, 1]);
    lounge(-24, -29.5, 0, '#1b1b20'); lounge(0, -29.5, 0, '#1b1b20'); lounge(24, -29.5, 0, '#1b1b20');
    for (const x of [-24, 0, 24]) { // panoramic windows on north wall
      const win = mesh(new THREE.PlaneGeometry(9, 3.2), MAT.glass(), x, 2.4, -31.95, false);
      scene.add(win);
      const frame = mesh(new THREE.BoxGeometry(9.2, .14, .1), MAT.gold(), x, 4.05, -31.9, false); scene.add(frame);
    }
    // boutique
    sign('БУТИК', 'одежда и аксессуары', -24, 31.8, Math.PI, 6);
    point(-24, 4, 25, '#ffe8f0', 50, 20);
    add(boutiqueRack(), -32.5, 25, Math.PI / 2, [1, 5]);
    add(boutiqueRack(), -15.5, 25, -Math.PI / 2, [1, 5]);
    add(shelfUnit(), -30, 31.2, Math.PI, [4, .8]);
    add(shelfUnit(), -18, 31.2, Math.PI, [4, .8]);
    const manCols = ['#6d1220', '#232a3d', '#c9a44a', '#173d5c', '#e8e2d4', '#3d0a4a'];
    manCols.forEach((c, i) => {
      const x = -31 + i * 2.8;
      add(mannequin(c, i % 2 === 0), x, 20.3, 0, [.7, .7]);
    });
    add(mirrorStand(), -14.2, 30.5, -.6, [.9, .5]);
    add(mirrorStand(), -33.8, 30.5, .6, [.9, .5]);
    // bar
    sign('БАР', 'лаунж-зона', 24, 31.8, Math.PI, 5);
    point(24, 3.6, 27, '#ffb85c', 50, 20);
    lounge(16.5, 22.5, Math.PI / 2, '#3d2412'); lounge(31.5, 22.5, -Math.PI / 2, '#3d2412');
    lounge(24, 20.5, Math.PI, '#3d2412');
    for (const s of [-1, 1]) add(plant(1.15), 24 + s * 10.6, 19.6, 0, [.85, .85]);
    // sconces on dividers (instanced feel via clones, no extra lights)
    for (const z of [18, 2, -14]) for (const x of [-30, -6, 6, 30]) {
      const sc = add(sconce(), x, z - .25, Math.PI); sc.position.y = 2.9;
    }

    // ---------- people ----------
    const user = me?.user ?? me ?? {};
    const appearance = user.appearance ?? {};
    const equipped = me?.equipped ?? user.equipped ?? {};
    const player = buildCharacter(appearance, equipped, items ?? me?.items ?? []);
    scene.add(player);
    const playerLabel = nameSprite(user.nickname ?? 'Вы');
    playerLabel.scale.set(2.6, .65, 1); scene.add(playerLabel);
    const npcs: {
      g: THREE.Group; label: THREE.Sprite; bubble: THREE.Sprite | null;
      bubbleText: string | null; col: Box; brain: LivingState;
    }[] = [];
    // During the festive season a few NPCs wear the Santa hat / sweater.
    const FESTIVE_DRESS: Record<number, any> = {
      2: { hat: 'santa_hat' },                    // София at reception
      13: { hat: 'santa_hat' },                   // бармен Леон
      14: { outfit: 'sweater_festive' },          // гостья в холле
      15: { hat: 'santa_hat', outfit: 'sweater_festive' },
      17: { outfit: 'sweater_festive' },          // гость у бара
    };
    NPCS.forEach((n, i) => {
      const app = festive && FESTIVE_DRESS[i] ? { ...n.app, ...FESTIVE_DRESS[i] } : n.app;
      const p = buildCharacter(app, {}, []);
      p.position.set(n.x, 0, n.z); p.rotation.y = n.ry; scene.add(p);
      const col = box(n.x, n.z, .55, .55); colliders.push(col);
      const lb = nameSprite(n.name); lb.position.set(n.x, 2.25, n.z); lb.scale.set(2.8, .7, 1); scene.add(lb);
      npcs.push({
        g: p, label: lb, bubble: null, bubbleText: null, col,
        brain: createLivingState(withFestiveLines(n, festive), i + 1),
      });
    });
    // 10.8 seated guests: NPCs occupying tables, slots and bar stools.
    // Clearly labelled NPC — no chips, no bets, no fake multiplayer.
    const seated: {
      def: SeatedGuest; g: THREE.Group; label: THREE.Sprite;
      bubble: THREE.Sprite | null; bubbleText: string | null; bubbleTimer: number;
      greetCooldown: number; ambientTimer: number; greetIdx: number; ambientIdx: number;
    }[] = [];
    for (const rawDef of SEATED_GUESTS) {
      const def = withFestiveLines(rawDef, festive);
      if (def.chair === 'add') add(pokerChair(), def.x, def.z, def.ry, [.6, .6]);
      const p = buildCharacter(def.app, {}, []);
      p.position.set(def.x, -def.seatDrop, def.z); p.rotation.y = def.ry; scene.add(p);
      colliders.push(box(def.x, def.z, .55, .55));
      const lb = nameSprite(def.name);
      lb.position.set(def.x, 1.82, def.z); lb.scale.set(2.4, .6, 1); scene.add(lb);
      seated.push({
        def, g: p, label: lb, bubble: null, bubbleText: null, bubbleTimer: 0,
        greetCooldown: 0, ambientTimer: 14 + (def.seed % 9) * 4, greetIdx: 0, ambientIdx: 0,
      });
    }
    // 10.8 standing players: billiard pairs with cues, fans at the wheel.
    const standing: {
      def: StandingPlayer; g: THREE.Group; label: THREE.Sprite;
      bubble: THREE.Sprite | null; bubbleText: string | null; bubbleTimer: number;
      greetCooldown: number; ambientTimer: number; greetIdx: number; ambientIdx: number;
    }[] = [];
    for (const rawDef of STANDING_PLAYERS) {
      const def = withFestiveLines(rawDef, festive);
      const p = buildCharacter(def.app, {}, []);
      p.position.set(def.x, 0, def.z); p.rotation.y = def.ry; scene.add(p);
      colliders.push(box(def.x, def.z, .55, .55));
      const lb = nameSprite(def.name);
      lb.position.set(def.x, 2.25, def.z); lb.scale.set(2.4, .6, 1); scene.add(lb);
      standing.push({
        def, g: p, label: lb, bubble: null, bubbleText: null, bubbleTimer: 0,
        greetCooldown: 0, ambientTimer: 12 + (def.seed % 9) * 4, greetIdx: 0, ambientIdx: 0,
      });
    }
    const remote = new Map<any, { g: THREE.Group; label: THREE.Sprite; tx: number; tz: number }>();
    const syncRemote = () => {
      const list = playersRef.current ?? [];
      const seen = new Set<any>();
      for (const rp of list) {
        seen.add(rp.id);
        let r = remote.get(rp.id);
        if (!r) {
          const g = buildCharacter(rp.appearance ?? {}, rp.equipped ?? {}, items ?? []);
          scene.add(g);
          const label = nameSprite(rp.nickname); label.scale.set(2.6, .65, 1); scene.add(label);
          r = { g, label, tx: rp.x, tz: rp.z }; remote.set(rp.id, r);
          g.position.set(rp.x, 0, rp.z);
        }
        r.tx = rp.x; r.tz = rp.z;
      }
      for (const [id, r] of remote) if (!seen.has(id)) {
        scene.remove(r.g); scene.remove(r.label); remote.delete(id);
      }
    };

    // ---------- 10.8 live event show: spotlights, ring, sparkles ----------
    const showGroup = new THREE.Group(); scene.add(showGroup);
    const showRing = mesh(new THREE.RingGeometry(2.7, 3.05, 56),
      new THREE.MeshBasicMaterial({ color: '#ffd76a', transparent: true, opacity: .8, side: THREE.DoubleSide, depthWrite: false }),
      0, .045, 0, false);
    showRing.rotation.x = -Math.PI / 2; showGroup.add(showRing);
    const coneMat = new THREE.MeshBasicMaterial({
      color: '#ffd76a', transparent: true, opacity: .12, side: THREE.DoubleSide,
      depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const cones = new THREE.Group(); showGroup.add(cones);
    for (let i = 0; i < 3; i++) {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(2.1, 5.2, 24, 1, true), coneMat);
      const a = i / 3 * Math.PI * 2;
      cone.position.set(Math.cos(a) * 1.5, 2.6, Math.sin(a) * 1.5);
      cone.rotation.z = Math.cos(a) * .38; cone.rotation.x = -Math.sin(a) * .38;
      cones.add(cone);
    }
    const showLight = new THREE.PointLight('#ffd76a', 45, 19, 1.6);
    showLight.position.set(0, 3.6, 0); showGroup.add(showLight);
    const SPARKS = 130;
    const sparkBase = new Float32Array(SPARKS * 3);
    const sparkPos = new Float32Array(SPARKS * 3);
    for (let i = 0; i < SPARKS; i++) {
      const a = i * 2.39996, r = .4 + ((i * 37) % 100) / 100 * 2.4;
      sparkBase[i * 3] = Math.cos(a) * r;
      sparkBase[i * 3 + 1] = ((i * 53) % 100) / 100 * 4.2;
      sparkBase[i * 3 + 2] = Math.sin(a) * r;
    }
    sparkPos.set(sparkBase);
    const sparkGeo = new THREE.BufferGeometry();
    sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPos, 3));
    const sparkMat = new THREE.PointsMaterial({
      color: '#ffd76a', size: .13, transparent: true, opacity: .9,
      depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const sparkPts = new THREE.Points(sparkGeo, sparkMat);
    showGroup.add(sparkPts);
    let showLabel: THREE.Sprite | null = null;
    let showSlot = -1;
    let showEvent = eventAt(Date.now(), festive).event;
    const applyShow = () => {
      const info = eventAt(Date.now(), festive);
      if (info.slot === showSlot) return;
      const first = showSlot < 0;
      showSlot = info.slot; showEvent = info.event;
      showGroup.position.set(showEvent.x, 0, showEvent.z);
      showGroup.scale.setScalar(showEvent.id === 'tree-lighting' ? .72 : 1);
      (showRing.material as THREE.MeshBasicMaterial).color.set(showEvent.color);
      coneMat.color.set(showEvent.color);
      sparkMat.color.set(showEvent.color);
      showLight.color.set(showEvent.color);
      if (showLabel) {
        showGroup.remove(showLabel);
        (showLabel.material as THREE.SpriteMaterial).map?.dispose();
        showLabel.material.dispose();
      }
      showLabel = nameSprite(`✦ ${showEvent.title}`);
      showLabel.scale.set(4.2, 1.05, 1); showLabel.position.set(0, 4.5, 0);
      showGroup.add(showLabel);
      // Nearby NPCs announce the event (not on first mount — no spam on entry).
      if (!first) {
        [...npcs]
          .sort((a, b) => Math.hypot(a.brain.x - showEvent.x, a.brain.z - showEvent.z)
            - Math.hypot(b.brain.x - showEvent.x, b.brain.z - showEvent.z))
          .slice(0, 3)
          .forEach((n, i) => {
            if (Math.hypot(n.brain.x - showEvent.x, n.brain.z - showEvent.z) > 16) return;
            n.brain.bubble = showEvent.npcLines[i % showEvent.npcLines.length];
            n.brain.bubbleTimer = 4.2;
          });
      }
    };
    applyShow();

    // ---------- state / controls ----------
    const saved = (() => { try { return JSON.parse(localStorage.getItem('lc-3d-pos') ?? 'null'); } catch { return null; } })();
    const pos = new THREE.Vector3(saved?.x ?? 0, 0, saved?.z ?? 28.5);
    let yaw = Math.PI / 4, pitch = .92, viewH = 21, thirdDist = 7.5, heading = Math.PI;
    const keys = new Set<string>();
    let path: THREE.Vector3[] = [];
    let phase = 0, moving = false, running = false;
    const joy = { x: 0, y: 0, active: false, run: false };
    let nearObj: WorldObject | null = null;

    const collide = (p: THREE.Vector3) => {
      const r = .34;
      if (p.x < -35.4 || p.x > 35.4 || p.z < -31.4 || p.z > 31.4) return true;
      for (const b of colliders)
        if (p.x > b.minX - r && p.x < b.maxX + r && p.z > b.minZ - r && p.z < b.maxZ + r) return true;
      return false;
    };
    if (collide(pos)) pos.set(0, 0, 28.5);

    // ---------- 10.8 hall atmosphere: per-room light mood + golden dust ----------
    let mood: RoomMood = moodForRoom(roomAt(pos.x, pos.z).id);
    // 10.8 hall soundscapes follow the player between rooms (audio.ts).
    audio.setAmbientVolume(getAmbientVolume());
    audio.setAmbientRoom(roomAt(pos.x, pos.z).id);
    const moodLight = new THREE.PointLight('#ffd76a', mood.accentI, 17, 1.6);
    moodLight.position.set(pos.x, 3.4, pos.z); scene.add(moodLight);
    const DUST = 700;
    const dustBase = dustField(DUST);
    const dustPos = new Float32Array(dustBase);
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
    const dustMat = new THREE.PointsMaterial({
      color: '#ffd76a', size: .07, transparent: true, opacity: .4,
      depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true,
    });
    const dust = new THREE.Points(dustGeo, dustMat);
    dust.frustumCulled = false;
    scene.add(dust);
    const applyMood = () => {
      hemi.color.setRGB(...mood.sky); hemi.groundColor.setRGB(...mood.ground);
      hemi.intensity = mood.hemiI;
      amb.color.setRGB(...mood.ambient); amb.intensity = mood.ambI;
      moodLight.color.setRGB(...mood.accent); moodLight.intensity = mood.accentI;
      moodLight.position.set(pos.x, 3.4, pos.z);
      renderer.toneMappingExposure = mood.exposure;
      dustMat.color.setRGB(...mood.dust);
      dustMat.opacity = .12 + mood.dustRate * .38;
    };
    applyMood();
    const moveStep = (dx: number, dz: number) => {
      const nx = pos.clone(); nx.x += dx; if (!collide(nx)) pos.x = nx.x;
      const nz = pos.clone(); nz.z += dz; if (!collide(nz)) pos.z = nz.z;
    };
    const findPath = (goal: THREE.Vector3): THREE.Vector3[] => {
      const step = .6, minX = -36, minZ = -32, W = 121, Hh = 108;
      const idx = (x: number, z: number) => z * W + x;
      const cell = (v: THREE.Vector3) => [Math.round((v.x - minX) / step), Math.round((v.z - minZ) / step)];
      const [sx, sz] = cell(pos); let [gx, gz] = cell(goal);
      const blocked = (x: number, z: number) => x < 0 || z < 0 || x >= W || z >= Hh ||
        collide(new THREE.Vector3(minX + x * step, 0, minZ + z * step));
      if (blocked(gx, gz)) {
        outer: for (let r = 1; r < 10; r++) for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++)
          if (!blocked(gx + dx, gz + dz)) { gx += dx; gz += dz; break outer; }
      }
      const open = new Map<number, number>(), came = new Map<number, number>(), gs = new Map<number, number>();
      const start = idx(sx, sz); gs.set(start, 0); open.set(start, 0);
      const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
      let found = -1, guard = 0;
      while (open.size && guard++ < 26000) {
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
      while (cur !== start) {
        cells.push(new THREE.Vector3(minX + (cur % W) * step, 0, minZ + Math.floor(cur / W) * step));
        cur = came.get(cur)!;
      }
      cells.reverse();
      const clear = (a: THREE.Vector3, b: THREE.Vector3) => {
        const n = Math.ceil(a.distanceTo(b) / .25);
        for (let i = 1; i < n; i++) if (collide(a.clone().lerp(b, i / n))) return false;
        return true;
      };
      const out: THREE.Vector3[] = []; let from = pos.clone();
      for (let i = 0; i < cells.length; i++)
        if (i === cells.length - 1 || !clear(from, cells[i + 1])) { out.push(cells[i]); from = cells[i]; }
      return out;
    };
    // route line
    const routeGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
    const routeLine = new THREE.Line(routeGeo,
      new THREE.LineBasicMaterial({ color: '#ffd76a', transparent: true, opacity: .85 }));
    routeLine.position.y = .06; scene.add(routeLine);

    const interact = () => {
      if (!nearObj) return;
      localStorage.setItem('lc-3d-pos', JSON.stringify({ x: pos.x, z: pos.z }));
      if (nearObj.kind === 'game' && nearObj.gameId) onOpenGame(nearObj.gameId);
      else if (nearObj.kind === 'shop') (onOpenShop ?? (() => onOpenMenu?.('inventory')))();
      else if (nearObj.kind === 'rewards') onOpenMenu?.('rewards');
      else if (nearObj.kind === 'bar') onOpenMenu?.('menu');
    };
    const teleportTo = (o: WorldObject) => {
      const spots = [[0, 3.4], [0, -3.4], [3.4, 0], [-3.4, 0], [2.6, 2.6], [-2.6, 2.6]];
      for (const [dx, dz] of spots) {
        const p = new THREE.Vector3(o.x + dx, 0, o.z + dz);
        if (!collide(p)) { pos.copy(p); path = []; heading = Math.atan2(o.x - p.x, o.z - p.z); return; }
      }
    };

    const el = renderer.domElement;
    const pointers = new Map<number, { x: number; y: number; btn: number }>();
    let downAt = 0, downPos = { x: 0, y: 0 }, pinchD = 0, pinchA = 0;
    const kd = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      keys.add(e.code); // physical code: bindings work on any layout
      const action = actionForCode(e.code, live.keys);
      if (action === 'interact') interact();
      if (action === 'camera') apiRef.current?.toggleCamera();
      if (action === 'map') apiRef.current?.toggleMap();
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
    };
    const ku = (e: KeyboardEvent) => keys.delete(e.code);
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
        if (pinchD) {
          const f = zoomFactor(pinchD / d, live.ctrl.zoomSpeed);
          viewH = THREE.MathUtils.clamp(viewH * f, 7, 34);
          thirdDist = THREE.MathUtils.clamp(thirdDist * f, 3.5, 14);
        }
        yaw -= (ang - pinchA) * 1.4; pinchD = d; pinchA = ang; return;
      }
      if (p.btn === 2 || (mode === 'third' && p.btn === 0 && performance.now() - downAt > 220)) {
        const sens = dragSensitivity(e.pointerType, live.ctrl);
        yaw -= dx * .008 * sens;
        pitch = THREE.MathUtils.clamp(
          pitch + dy * .005 * sens * (live.ctrl.invertY ? -1 : 1),
          mode === 'third' ? .08 : .42, 1.25);
      }
      p.x = e.clientX; p.y = e.clientY;
    });
    el.addEventListener('pointerup', e => {
      const p = pointers.get(e.pointerId); pointers.delete(e.pointerId);
      if (!p || p.btn !== 0 || !live.ctrl.clickMove) return;
      if (performance.now() - downAt > 260 || Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y) > 7) return;
      const rect = el.getBoundingClientRect();
      const ndc = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1);
      const ray = new THREE.Raycaster();
      ray.setFromCamera(ndc, mode === 'iso' ? isoCam : perspCam);
      const hit = new THREE.Vector3();
      if (ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hit)) {
        hit.x = THREE.MathUtils.clamp(hit.x, -35, 35);
        hit.z = THREE.MathUtils.clamp(hit.z, -31, 31);
        path = findPath(hit);
      }
    });
    el.addEventListener('wheel', e => {
      e.preventDefault();
      const f = zoomFactor(e.deltaY > 0 ? 1.1 : .91, live.ctrl.zoomSpeed);
      viewH = THREE.MathUtils.clamp(viewH * f, 7, 34);
      thirdDist = THREE.MathUtils.clamp(thirdDist * f, 3.5, 14);
    }, { passive: false });

    let lastW = 0, lastH = 0;
    const resize = (force = false) => {
      const w = mount.clientWidth || 1, h = mount.clientHeight || 1;
      if (!force && w === lastW && h === lastH) return; // 10.9: no setSize per frame
      lastW = w; lastH = h;
      renderer.setSize(w, h);
      const aspect = w / h;
      isoCam.left = -viewH * aspect / 2; isoCam.right = viewH * aspect / 2;
      isoCam.top = viewH / 2; isoCam.bottom = -viewH / 2;
      isoCam.updateProjectionMatrix();
      perspCam.aspect = aspect; perspCam.updateProjectionMatrix();
    };
    resize();
    const ro = new ResizeObserver(() => resize()); ro.observe(mount);
    // 10.9 adaptive resolution: governor scale multiplies the settings
    // pixel-ratio cap and the player's render-scale slider.
    let baseRatio = 1, userScale = 1, governorScale = 1;
    let fpsLimit = getGraphicsSettings().fpsLimit as number;
    let plan: RenderPlan = entryPlan;
    const governor = createGovernor();
    const applyPixelRatio = () => {
      renderer.setPixelRatio(effectivePixelRatio(baseRatio * userScale, governorScale));
      resize(true);
    };
    // Authored roughness/metalness per material, so the reflections
    // setting scales from the original look instead of compounding.
    const authored = new WeakMap<THREE.Material, { rough: number; metal: number }>();
    const applyGraphics = () => {
      plan = renderPlan(getGraphicsSettings());
      baseRatio = plan.pixelRatioCap; userScale = plan.userScale;
      // Shadows: level, map size and filter type all come from settings.
      const shadowType = plan.shadowType === 'basic' ? THREE.BasicShadowMap
        : plan.shadowType === 'pcf' ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
      if (renderer.shadowMap.enabled !== plan.shadowsEnabled
        || renderer.shadowMap.type !== shadowType) {
        renderer.shadowMap.enabled = plan.shadowsEnabled;
        renderer.shadowMap.type = shadowType;
        scene.traverse(o => {
          const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
          if (Array.isArray(m)) m.forEach(x => { x.needsUpdate = true; });
          else if (m) m.needsUpdate = true;
        });
      }
      sun.castShadow = plan.shadowsEnabled;
      if (plan.shadowsEnabled) {
        sun.shadow.mapSize.set(plan.shadowMapSize, plan.shadowMapSize);
        sun.shadow.radius = plan.shadowRadius;
        if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
      }
      // Draw distance drives the fog the city and far rooms fade into.
      const fog = scene.fog as THREE.Fog;
      fog.near = plan.fogNear; fog.far = plan.fogFar;
      // Reflections + texture anisotropy over everything built so far.
      const maxAniso = renderer.capabilities.getMaxAnisotropy();
      const aniso = Math.min(plan.anisotropy, maxAniso);
      const f = plan.reflectionFactor;
      scene.traverse(o => {
        const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
        const mats = Array.isArray(m) ? m : m ? [m] : [];
        for (const mat of mats) {
          const stdMat = mat as THREE.MeshStandardMaterial;
          if (stdMat.isMeshStandardMaterial) {
            let base = authored.get(mat);
            if (!base) {
              base = { rough: stdMat.roughness, metal: stdMat.metalness };
              authored.set(mat, base);
            }
            stdMat.metalness = Math.min(1, base.metal * f);
            stdMat.roughness = f === 0
              ? Math.max(base.rough, 0.85)
              : Math.min(1, Math.max(0.05, base.rough / Math.sqrt(f)));
            stdMat.envMapIntensity = f;
          }
          for (const tex of [(mat as any).map, (mat as any).emissiveMap]) {
            if (tex && tex.anisotropy !== aniso) { tex.anisotropy = aniso; tex.needsUpdate = true; }
          }
        }
      });
      // Object detail: particle systems shrink or disappear on low.
      const frac = plan.particleFraction;
      dust.visible = frac > 0;
      dustGeo.setDrawRange(0, Math.floor(DUST * frac));
      if (snowPts) {
        snowPts.visible = frac > 0;
        snowPts.geometry.setDrawRange(0, Math.floor(SNOW * frac));
      }
      sparkPts.visible = frac > 0;
      sparkGeo.setDrawRange(0, Math.floor(SPARKS * frac));
      applyPixelRatio();
    };
    applyGraphics();
    apiRef.current = {
      applyGraphics, joy, interact, teleportTo,
      setFpsLimit: (v: number) => { fpsLimit = v; },
      objects: WORLD3D_OBJECTS,
      zoom: (f: number) => {
        viewH = THREE.MathUtils.clamp(viewH * f, 7, 34);
        thirdDist = THREE.MathUtils.clamp(thirdDist * f, 3.5, 14);
      },
      rotate: (d: number) => { yaw += d; },
      center: () => { yaw = heading + Math.PI; pitch = mode === 'third' ? .32 : .92; },
      toggleCamera: () => {
        mode = mode === 'iso' ? 'third' : 'iso';
        if (mode === 'third' && live.ctrl.autoCenter) { yaw = heading + Math.PI; pitch = .32; }
        localStorage.setItem('lc-3d-camera', mode);
        setCamMode(mode);
      },
      toggleMap: () => setMapOpen(v => !v),
      routeTo: (o: WorldObject) => { if (live.ctrl.autoRoute) path = findPath(new THREE.Vector3(o.x, 0, o.z)); },
      routeToPoint: (x: number, z: number) => { if (live.ctrl.autoRoute) path = findPath(new THREE.Vector3(x, 0, z)); },
    };

    // ---------- minimap ----------
    const drawMap = () => {
      const cv = mapRef.current; if (!cv) return;
      const g = cv.getContext('2d'); if (!g) return;
      const W = cv.width, Hh = cv.height;
      g.clearRect(0, 0, W, Hh);
      g.fillStyle = 'rgba(10,10,20,.88)'; g.fillRect(0, 0, W, Hh);
      const sx = W / 76, sz = Hh / 68;
      const px = (x: number) => (x + 38) * sx, pz = (z: number) => (z + 34) * sz;
      g.save();
      if (mapRotateRef.current) {
        g.translate(px(pos.x), pz(pos.z)); g.rotate(-(heading + Math.PI)); g.translate(-px(pos.x), -pz(pos.z));
      }
      for (const r of ROOMS) {
        g.fillStyle = r.id === 'vip' ? 'rgba(90,60,140,.5)' : r.id === 'hall' ? 'rgba(201,164,74,.35)' : 'rgba(70,80,110,.45)';
        g.fillRect(px(r.x1), pz(r.z1), (r.x2 - r.x1) * sx, (r.z2 - r.z1) * sz);
        g.strokeStyle = 'rgba(212,175,55,.5)'; g.lineWidth = 1;
        g.strokeRect(px(r.x1), pz(r.z1), (r.x2 - r.x1) * sx, (r.z2 - r.z1) * sz);
      }
      g.fillStyle = '#ffd76a';
      for (const o of WORLD3D_OBJECTS) { g.beginPath(); g.arc(px(o.x), pz(o.z), 2.4, 0, 7); g.fill(); }
      g.fillStyle = '#9fb4d8';
      for (const n of npcs) { g.beginPath(); g.arc(px(n.brain.x), pz(n.brain.z), 1.8, 0, 7); g.fill(); }
      for (const s of seated) { g.beginPath(); g.arc(px(s.def.x), pz(s.def.z), 1.5, 0, 7); g.fill(); }
      for (const s of standing) { g.beginPath(); g.arc(px(s.def.x), pz(s.def.z), 1.5, 0, 7); g.fill(); }
      if (festive) { // Christmas tree by the fountain
        g.fillStyle = '#2e9e5b';
        g.beginPath(); g.arc(px(TREE_POS.x), pz(TREE_POS.z), 3, 0, 7); g.fill();
        g.fillStyle = '#ffd76a';
        g.beginPath(); g.arc(px(TREE_POS.x), pz(TREE_POS.z), 1.3, 0, 7); g.fill();
      }
      // live event marker (pulsing)
      const pulse = 3.4 + Math.sin(performance.now() / 280) * 1.3;
      g.strokeStyle = showEvent.color; g.lineWidth = 1.8;
      g.beginPath(); g.arc(px(showEvent.x), pz(showEvent.z), pulse + 2.4, 0, 7); g.stroke();
      g.fillStyle = showEvent.color;
      g.beginPath(); g.arc(px(showEvent.x), pz(showEvent.z), 3, 0, 7); g.fill();
      if (path.length && live.iface.route) {
        g.strokeStyle = '#ffd76a'; g.lineWidth = 1.6; g.beginPath();
        g.moveTo(px(pos.x), pz(pos.z));
        for (const p of path) g.lineTo(px(p.x), pz(p.z));
        g.stroke();
      }
      // player arrow
      g.save(); g.translate(px(pos.x), pz(pos.z)); g.rotate(Math.atan2(Math.sin(heading), -Math.cos(heading)) + Math.PI);
      g.fillStyle = '#4ade80'; g.beginPath();
      g.moveTo(0, -6); g.lineTo(4, 5); g.lineTo(-4, 5); g.closePath(); g.fill(); g.restore();
      g.restore();
    };
    const mapRotateRef = { current: false };
    (apiRef.current as any).setMapRotate = (v: boolean) => { mapRotateRef.current = v; };
    (apiRef.current as any).getPos = () => ({ x: pos.x, z: pos.z, room: roomAt(pos.x, pos.z).id });
    onApiRef.current?.(apiRef.current);

    let raf = 0, last = performance.now(), fpsAcc = 0, fpsN = 0, fpsT = 0, mapT = 0;
    let roomName = '', nearId: string | null = null, t = 0, saveT = 0, remoteT = 0, posT = 0, lastSent = { x: 1e9, z: 1e9 };
    let audioEventSec = -1, coneAngle = 0, sparkPhase = 0, frameNo = 0;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      if (document.hidden) { last = now; return; }
      if (!shouldRenderFrame(now, last, fpsLimit)) return; // 10.9 FPS limit / power saving
      const rawDt = (now - last) / 1000; const dt = Math.min(.05, rawDt); last = now;
      const scale = stepGovernor(governor, rawDt * 1000, dt, fpsLimit);
      if (scale !== governorScale) { governorScale = scale; applyPixelRatio(); }
      t += dt; frameNo++;
      const fwd = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
      const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
      const iv = new THREE.Vector3();
      const axes = moveAxes(keys, live.keys, live.ctrl.keyboardMove);
      if (axes.y) iv.add(fwd.clone().multiplyScalar(axes.y));
      if (axes.x) iv.add(right.clone().multiplyScalar(axes.x));
      if (joy.active && (Math.abs(joy.x) > .12 || Math.abs(joy.y) > .12))
        iv.add(right.clone().multiplyScalar(joy.x)).add(fwd.clone().multiplyScalar(-joy.y));
      running = axes.run || joy.run;
      const speed = running ? 6.2 : 3.6;
      let mx = 0, mz = 0;
      if (iv.lengthSq() > 0) {
        iv.normalize(); path = [];
        mx = iv.x * speed * dt; mz = iv.z * speed * dt;
        heading = Math.atan2(iv.x, iv.z); moving = true;
      } else if (path.length) {
        const goal = path[0], d = goal.clone().sub(pos); d.y = 0;
        if (d.length() < .16) path.shift();
        else {
          d.normalize(); mx = d.x * speed * dt; mz = d.z * speed * dt;
          heading = Math.atan2(d.x, d.z); moving = true;
        }
      } else moving = false;
      if (moving) { moveStep(mx, mz); phase += dt * (running ? 13 : 9.5); }
      let diff = heading - player.rotation.y;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      player.rotation.y += diff * Math.min(1, dt * 12);
      player.position.set(pos.x, 0, pos.z);
      animateCharacter(player, phase, moving, t, running);
      playerLabel.position.set(pos.x, 2.3, pos.z);
      applyLabelLod(playerLabel, 'person', 0, live.iface.playerNames);
      // 10.8 event reaction: the show's excitement arc drives NPC
      // applause, the show visuals and the room soundscape.
      const showInfo = eventAt(Date.now(), festive);
      const excitement = eventExcitement(showInfo.progress);
      if (Math.floor(t) !== audioEventSec) {
        audioEventSec = Math.floor(t);
        audio.setAmbientEvent(showInfo.event.id, showInfo.event.roomId, excitement);
      }
      for (const [npcIdx, n] of npcs.entries()) {
        const b = stepLiving(n.brain, dt, pos);
        n.g.position.set(b.x, 0, b.z);
        let nd = b.heading - n.g.rotation.y;
        while (nd > Math.PI) nd -= Math.PI * 2;
        while (nd < -Math.PI) nd += Math.PI * 2;
        n.g.rotation.y += nd * Math.min(1, dt * 6);
        const npcDist = Math.hypot(pos.x - b.x, pos.z - b.z);
        if (poseAllowed(shouldPose(frameNo, npcIdx, npcDist), frameNo, npcIdx, plan.poseStrideFactor)) animateCharacter(n.g, b.phase, b.moving, t, false);
        const react = reactionAt(npcIdx + 1, Math.hypot(b.x - showEvent.x, b.z - showEvent.z), t, showInfo.progress);
        applyEventWatch(n.g, b.x, b.z, n.g.rotation.y, showEvent.x, showEvent.z, react.watch);
        if (!b.moving) applyEventClap(n.g, npcIdx + 1, react.clap, t);
        n.label.position.set(b.x, 2.25, b.z);
        n.col.minX = b.x - .275; n.col.maxX = b.x + .275;
        n.col.minZ = b.z - .275; n.col.maxZ = b.z + .275;
        if (b.bubble !== n.bubbleText) {
          n.bubbleText = b.bubble;
          if (n.bubble) {
            scene.remove(n.bubble);
            (n.bubble.material as THREE.SpriteMaterial).map?.dispose();
            n.bubble.material.dispose(); n.bubble = null;
          }
          if (b.bubble && live.iface.bubbles) {
            n.bubble = nameSprite(b.bubble);
            const sc = n.bubble.scale.x / n.bubble.scale.y;
            n.bubble.scale.set(.42 * sc, .42, 1);
            scene.add(n.bubble);
          }
        }
        if (n.bubble) n.bubble.position.set(b.x, 2.72, b.z);
        applyLabelLod(n.label, 'person', npcDist, live.iface.npcNames);
        applyLabelLod(n.bubble, 'bubble', live.iface.bubbles ? npcDist : 999);
      }
      // Seated guests and standing players: pose + occasional lines.
      // They stay at their game, greet a nearby player (long cooldown)
      // and remark on it now and then.
      const stepGuestBubble = (s: {
        def: { x: number; z: number; seed: number; greet: string[]; ambient: string[] };
        bubble: THREE.Sprite | null; bubbleText: string | null; bubbleTimer: number;
        greetCooldown: number; ambientTimer: number; greetIdx: number; ambientIdx: number;
      }, bubbleY: number) => {
        if (s.greetCooldown > 0) s.greetCooldown -= dt;
        if (s.bubbleTimer > 0) {
          s.bubbleTimer -= dt;
          if (s.bubbleTimer <= 0) s.bubbleText = null;
        }
        const dist = Math.hypot(pos.x - s.def.x, pos.z - s.def.z);
        if (!s.bubbleText && dist < 2.7 && s.greetCooldown <= 0) {
          s.bubbleText = s.def.greet[s.greetIdx++ % s.def.greet.length];
          s.bubbleTimer = 3.4; s.greetCooldown = 60;
        } else if (!s.bubbleText && dist < 13) {
          s.ambientTimer -= dt;
          if (s.ambientTimer <= 0) {
            s.bubbleText = s.def.ambient[s.ambientIdx++ % s.def.ambient.length];
            s.bubbleTimer = 3.4;
            s.ambientTimer = 26 + (s.def.seed % 7) * 5;
          }
        }
        if (s.bubbleText && !s.bubble && live.iface.bubbles) {
          s.bubble = nameSprite(s.bubbleText);
          const sc = s.bubble.scale.x / s.bubble.scale.y;
          s.bubble.scale.set(.42 * sc, .42, 1);
          s.bubble.position.set(s.def.x, bubbleY, s.def.z);
          scene.add(s.bubble);
        } else if (!s.bubbleText && s.bubble) {
          scene.remove(s.bubble);
          (s.bubble.material as THREE.SpriteMaterial).map?.dispose();
          s.bubble.material.dispose(); s.bubble = null;
        }
      };
      for (const [si, s] of seated.entries()) {
        const sd = Math.hypot(pos.x - s.def.x, pos.z - s.def.z);
        if (poseAllowed(shouldPose(frameNo, si, sd), frameNo, si, plan.poseStrideFactor)) poseSeatedCharacter(s.g, s.def.kind, s.def.seed, t);
        applyLabelLod(s.label, 'person', sd, live.iface.npcNames);
        applyLabelLod(s.bubble, 'bubble', live.iface.bubbles ? sd : 999);
        const react = reactionAt(s.def.seed, Math.hypot(s.def.x - showEvent.x, s.def.z - showEvent.z), t, showInfo.progress);
        applyEventWatch(s.g, s.def.x, s.def.z, s.def.ry, showEvent.x, showEvent.z, react.watch);
        stepGuestBubble(s, 2.28);
      }
      for (const [si, s] of standing.entries()) {
        const sd = Math.hypot(pos.x - s.def.x, pos.z - s.def.z);
        if (poseAllowed(shouldPose(frameNo, si + 40, sd), frameNo, si + 40, plan.poseStrideFactor)) poseStandingPlayer(s.g, s.def.kind, s.def.seed, t);
        applyLabelLod(s.label, 'person', sd, live.iface.npcNames);
        applyLabelLod(s.bubble, 'bubble', live.iface.bubbles ? sd : 999);
        const react = reactionAt(s.def.seed, Math.hypot(s.def.x - showEvent.x, s.def.z - showEvent.z), t, showInfo.progress);
        applyEventWatch(s.g, s.def.x, s.def.z, s.def.ry, showEvent.x, showEvent.z, react.watch);
        stepGuestBubble(s, 2.72);
      }
      remoteT += dt;
      if (remoteT > .8) { remoteT = 0; syncRemote(); }
      let remoteIdx = 0;
      for (const r of remote.values()) {
        const d = new THREE.Vector3(r.tx - r.g.position.x, 0, r.tz - r.g.position.z);
        const dist = d.length();
        if (dist > .05) {
          d.normalize();
          r.g.position.add(d.multiplyScalar(Math.min(dist, dt * 3.6)));
          r.g.rotation.y = Math.atan2(d.x, d.z);
          if (poseAllowed(shouldPose(frameNo, remoteIdx, Math.hypot(pos.x - r.g.position.x, pos.z - r.g.position.z)), frameNo, remoteIdx, plan.poseStrideFactor))
            animateCharacter(r.g, t * 9, true, t, false);
        } else if (poseAllowed(shouldPose(frameNo, remoteIdx, Math.hypot(pos.x - r.g.position.x, pos.z - r.g.position.z)), frameNo, remoteIdx, plan.poseStrideFactor))
          animateCharacter(r.g, 0, false, t, false);
        r.label.position.set(r.g.position.x, 2.3, r.g.position.z);
        applyLabelLod(r.label, 'person', Math.hypot(pos.x - r.g.position.x, pos.z - r.g.position.z), live.iface.playerNames);
        remoteIdx++;
      }
      // Object nameplates fade with distance (checked 15x/s is plenty).
      if (frameNo % 4 === 0) for (const ol of objectLabels)
        applyLabelLod(ol.sprite, 'object', Math.hypot(pos.x - ol.x, pos.z - ol.z), live.iface.tableNames);
      for (const w of fountWater) w.position.y += Math.sin(t * 2.4 + w.id) * .00035;
      for (const j of fountJets)
        (j.material as THREE.MeshPhysicalMaterial).opacity = .42 + Math.sin(t * 3.2 + j.id) * .1;
      chand.rotation.y = Math.sin(t * .12) * .05;
      applyShow();
      coneAngle += dt * (.35 + .55 * excitement);
      sparkPhase += dt * (.4 + .5 * excitement);
      cones.rotation.y = coneAngle;
      coneMat.opacity = .08 + .1 * excitement;
      sparkMat.size = .1 + .08 * excitement;
      const ringPulse = 1 + Math.sin(t * (2.2 + 1.6 * excitement)) * (.04 + .04 * excitement);
      showRing.scale.set(ringPulse, ringPulse, 1);
      showLight.intensity = 32 + 30 * excitement + Math.sin(t * 3.1) * 9;
      for (let i = 0; i < SPARKS; i++) {
        sparkPos[i * 3] = sparkBase[i * 3];
        sparkPos[i * 3 + 1] = (sparkBase[i * 3 + 1] + sparkPhase) % 4.2;
        sparkPos[i * 3 + 2] = sparkBase[i * 3 + 2];
      }
      sparkGeo.attributes.position.needsUpdate = true;
      if (festive) {
        garlandMats.forEach((mm, i) => {
          mm.emissiveIntensity = 1.45 + Math.sin(t * 2.6 + i * 1.35) * .55;
        });
        if (treeStar) {
          treeStar.rotation.y = t * .8;
          const lit = showEvent.id === 'tree-lighting';
          (treeStar.material as THREE.MeshStandardMaterial).emissiveIntensity =
            (lit ? 3.6 : 2.4) + Math.sin(t * 3.4) * .5;
          if (treeLight) treeLight.intensity = (lit ? 42 : 24) + Math.sin(t * 2.9) * 5;
        }
        if (snowPts?.visible) {
          const attr = snowPts.geometry.attributes.position as THREE.BufferAttribute;
          for (let i = 0; i < SNOW; i++) {
            const [sx2, sy2, sz2] = snowFlake(i, t);
            attr.setXYZ(i, sx2, sy2, sz2);
          }
          attr.needsUpdate = true;
        }
      }
      // hall atmosphere follows the player between rooms
      mood = stepMood(mood, moodForRoom(roomAt(pos.x, pos.z).id), dt);
      applyMood();
      if (dust.visible) {
        for (let i = 0; i < DUST; i++) {
          const [dx, dy, dz] = dustDrift(i, t);
          dustPos[i * 3] = dustBase[i * 3] + dx;
          dustPos[i * 3 + 1] = dustBase[i * 3 + 1] + dy;
          dustPos[i * 3 + 2] = dustBase[i * 3 + 2] + dz;
        }
        dustGeo.attributes.position.needsUpdate = true;
      }
      // route line
      if (path.length && live.iface.route) {
        routeLine.visible = true;
        routeGeo.setFromPoints([pos.clone(), ...path]);
      } else routeLine.visible = false;
      // nearest interactable + highlight pulse
      let best: WorldObject | null = null, bd = 1e9;
      for (const o of WORLD3D_OBJECTS) {
        const d = Math.hypot(pos.x - o.x, pos.z - o.z);
        if (d < o.radius && d < bd) { bd = d; best = o; }
      }
      nearObj = best;
      for (const [id, ring] of highlights) {
        const target = best && id === best.id ? .75 + Math.sin(t * 5) * .25 : 0;
        (ring.material as THREE.MeshBasicMaterial).opacity +=
          (target - (ring.material as THREE.MeshBasicMaterial).opacity) * Math.min(1, dt * 10);
        if (best && id === best.id) { const s = 1 + Math.sin(t * 5) * .08; ring.scale.set(s, s, 1); }
      }
      // 10.9 lighting budget: only the nearest room lights stay on
      // (show + mood lights hold the reserved slots). Same visible
      // count frame to frame, so no shader recompiles while walking.
      if (frameNo % 15 === 0) {
        const on = roomLightsOn(roomLights.length, plan.lightBudget);
        [...roomLights]
          .sort((a, b) => a.position.distanceToSquared(pos) - b.position.distanceToSquared(pos))
          .forEach((l, i) => { l.visible = i < on; });
      }
      // cameras (clamped to building + margin so no void framing)
      if (mode === 'iso') {
        const dist = 55;
        const camPos = new THREE.Vector3(
          pos.x + Math.sin(yaw) * Math.cos(pitch) * dist,
          Math.sin(pitch) * dist,
          pos.z + Math.cos(yaw) * Math.cos(pitch) * dist);
        isoCam.position.lerp(camPos, Math.min(1, dt * 7));
        isoCam.lookAt(pos.x, .8, pos.z);
      } else {
        const back = new THREE.Vector3(
          pos.x + Math.sin(yaw) * Math.cos(pitch) * thirdDist,
          1.7 + Math.sin(pitch) * thirdDist,
          pos.z + Math.cos(yaw) * Math.cos(pitch) * thirdDist);
        back.x = THREE.MathUtils.clamp(back.x, -37.5, 37.5);
        back.z = THREE.MathUtils.clamp(back.z, -33.5, 33.5);
        back.y = Math.max(1.1, back.y);
        perspCam.position.lerp(back, Math.min(1, dt * 9));
        perspCam.lookAt(pos.x, 1.55, pos.z);
      }
      sun.position.set(pos.x + 16, 30, pos.z + 12);
      sun.target.position.copy(pos);
      const toCam = new THREE.Vector2(Math.sin(yaw), Math.cos(yaw));
      for (const w of fadeWalls) {
        const off = new THREE.Vector2(w.cx - pos.x, w.cz - pos.z);
        const between = off.dot(toCam) > 2.4 && (w.nx * toCam.x + w.nz * toCam.y) > .3;
        const goal = between ? .1 : 1;
        w.mat.opacity += (goal - w.mat.opacity) * Math.min(1, dt * 8);
        w.mat.depthWrite = w.mat.opacity > .6;
      }
      resize();
      renderer.render(scene, mode === 'iso' ? isoCam : perspCam);
      mapT += dt;
      if (mapT >= .05) { mapT = 0; drawMap(); } // 10.9: minimap at 20 fps is plenty
      fpsAcc += rawDt; fpsN++; fpsT += rawDt;
      if (fpsT > .5) { setFps(Math.round(fpsN / fpsAcc)); fpsAcc = 0; fpsN = 0; fpsT = 0; }
      const roomNow = roomAt(pos.x, pos.z);
      if (roomNow.name !== roomName) {
        roomName = roomNow.name; setRoom(roomNow.name);
        audio.setAmbientRoom(roomNow.id);
      }
      const nid = best?.id ?? null;
      if (nid !== nearId) { nearId = nid; setNear(best); }
      saveT += dt;
      if (saveT > 4) { saveT = 0; localStorage.setItem('lc-3d-pos', JSON.stringify({ x: pos.x, z: pos.z })); }
      posT += dt;
      if (posT > .7 && Math.hypot(pos.x - lastSent.x, pos.z - lastSent.z) > .15) {
        posT = 0; lastSent = { x: pos.x, z: pos.z };
        onPositionRef.current?.(pos.x, pos.z, roomAt(pos.x, pos.z).id, moving);
      }
    };
    isoCam.position.set(pos.x + 30, 45, pos.z + 30);
    isoCam.lookAt(pos.x, .8, pos.z);
    perspCam.position.set(pos.x, 4, pos.z + 8);
    raf = requestAnimationFrame(loop);

    return () => {
      audio.setAmbientRoom(null);
      audio.setAmbientEvent(null, null);
      cancelAnimationFrame(raf); ro.disconnect();
      window.removeEventListener('keydown', kd); window.removeEventListener('keyup', ku);
      window.removeEventListener('lc-settings-changed', refreshLive);
      localStorage.setItem('lc-3d-pos', JSON.stringify({ x: pos.x, z: pos.z }));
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

  useEffect(() => { apiRef.current?.setFpsLimit?.(perfUi.fpsLimit); }, [perfUi.fpsLimit]);
  useEffect(() => {
    const onSettings = () => {
      apiRef.current?.applyGraphics?.();
      const g = getGraphicsSettings();
      setPerfUi({ fpsLimit: g.fpsLimit as number, showFps: g.showFps });
      setWorldUi({ iface: getInterfaceSettings(), ctrl: getControlSettings() });
    };
    window.addEventListener('lc-settings-changed', onSettings);
    return () => window.removeEventListener('lc-settings-changed', onSettings);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { apiRef.current?.setMapRotate?.(mapRotate); }, [mapRotate]);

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
    apiRef.current.joy.run = len > .92;
    if (joyKnob.current) { const travel = Math.max(10, r.width / 2 - r.width * .22); joyKnob.current.style.transform = `translate(${dx * travel}px,${dy * travel}px)`; }
  };
  const joyEnd = () => {
    if (apiRef.current) { apiRef.current.joy.active = false; apiRef.current.joy.run = false; }
    if (joyKnob.current) joyKnob.current.style.transform = 'translate(0,0)';
  };

  const iface = worldUi.iface, ctrl = worldUi.ctrl;
  const btn: React.CSSProperties = {
    background: 'rgba(16,12,28,.78)', color: '#f5e7c1', border: '1px solid rgba(212,175,55,.45)',
    borderRadius: 12, padding: iface.compact ? '5px 9px' : '8px 12px', fontWeight: 800,
    fontSize: Math.round(14 * iface.uiScale * iface.textSize), cursor: 'pointer', backdropFilter: 'blur(6px)',
  };
  return (
    <div style={{ position: 'absolute', inset: 0, overflow: 'hidden', background: '#070b18', fontFamily: 'system-ui, sans-serif' }}>
      <div ref={mountRef} style={{ position: 'absolute', inset: 0 }} />
      <div style={{ position: 'absolute', top: 12, left: 12, display: 'flex', gap: 8, pointerEvents: 'none' }}>
        <div style={{ ...btn, pointerEvents: 'none' }}>🏛 {room}</div>
        {perfUi.showFps && (
          <div style={{ ...btn, pointerEvents: 'none', color: fpsBadgeColor(fps, perfUi.fpsLimit) }}>{fps} FPS</div>
        )}
      </div>
      <div style={{ position: 'absolute', top: 12, right: 12, display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end', maxWidth: '62vw' }}>
        <button style={btn} onClick={() => apiRef.current?.toggleCamera()} title="Камера (V)">
          {camMode === 'iso' ? '🎥 Изометрия' : '🎥 От третьего лица'}
        </button>
        <button style={btn} onClick={() => apiRef.current?.center()} title="Центрировать">⌖</button>
        <button style={btn} onClick={() => apiRef.current?.zoom(.82)}>＋</button>
        <button style={btn} onClick={() => apiRef.current?.zoom(1.22)}>－</button>
        <button style={btn} onClick={() => apiRef.current?.rotate(Math.PI / 4)}>⟳</button>
        {onOpenMenu && <button style={btn} onClick={() => onOpenMenu('menu')}>☰ Меню</button>}
      </div>
      {/* 10.8 live event banner */}
      <button
        onClick={() => apiRef.current?.routeToPoint(liveEvent.event.goX, liveEvent.event.goZ)}
        title="Построить маршрут к событию"
        style={{
          position: 'absolute', top: 58, left: '50%', transform: 'translateX(-50%)',
          ...btn, textAlign: 'center', maxWidth: '92vw', lineHeight: 1.25,
          borderColor: liveEvent.event.color,
        }}>
        <span style={{ color: liveEvent.event.color }}>✦ {liveEvent.event.title}</span>
        {' · '}{liveEvent.event.roomName} · ещё {formatCountdown(liveEvent.remainingMs)}
        {isFinale(liveEvent.progress) ? ' · финал!' : ''}
        {room === liveEvent.event.roomName ? ' · вы здесь' : ''}
        {!iface.compact && (
          <span style={{ display: 'block', fontSize: 11.5, fontWeight: 600, color: '#cbbd93' }}>
            {liveEvent.event.subtitle} · нажмите, чтобы идти · далее: {liveEvent.next.title}
          </span>
        )}
      </button>
      {/* minimap (interface setting can hide it entirely) */}
      {iface.minimap && (
      <div style={{ position: 'absolute', right: 12, bottom: 56, textAlign: 'right' }}>
        {mapOpen && (
          <canvas ref={mapRef} width={iface.minimapSize} height={Math.round(iface.minimapSize * 170 / 190)}
            style={{ borderRadius: 14, border: '1px solid rgba(212,175,55,.5)', display: 'block' }} />
        )}
        <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end', marginTop: 6 }}>
          <button style={{ ...btn, padding: '5px 9px', fontSize: 12 }} onClick={() => setMapRotate(v => !v)}>
            {mapRotate ? '🧭 Вращается' : '🧭 Фикс.'}
          </button>
          <button style={{ ...btn, padding: '5px 9px', fontSize: 12 }} onClick={() => setMapOpen(v => !v)}>
            {mapOpen ? 'Свернуть карту' : '🗺 Карта'}
          </button>
        </div>
      </div>
      )}
      {iface.hints && !iface.compact && (
        <div style={{
          position: 'absolute', bottom: 12, left: '50%', transform: 'translateX(-50%)', ...btn,
          pointerEvents: 'none', fontSize: 12.5 * iface.textSize, whiteSpace: 'nowrap', maxWidth: '96vw', overflow: 'hidden', textOverflow: 'ellipsis',
        }}>
          WASD · Shift бег · E действие · V камера · M карта · клик — идти · правая кнопка — обзор
        </div>
      )}
      {near && (
        <button onClick={() => apiRef.current?.interact()} style={{
          position: 'absolute', bottom: 64, left: '50%', transform: 'translateX(-50%)',
          background: 'linear-gradient(180deg,#e8c766,#b98a2e)', color: '#241a05', border: 'none',
          borderRadius: 14, padding: '13px 22px', fontWeight: 900, fontSize: 16, cursor: 'pointer',
          boxShadow: '0 10px 28px rgba(0,0,0,.55)', whiteSpace: 'nowrap',
        }}>E · {near.name}</button>
      )}
      {isTouch && (
        <div ref={joyRef}
          onPointerDown={e => { (e.target as HTMLElement).setPointerCapture(e.pointerId); joyMove(e); }}
          onPointerMove={e => { if (e.buttons) joyMove(e); }}
          onPointerUp={joyEnd} onPointerCancel={joyEnd}
          style={{
            position: 'absolute', bottom: 64, width: ctrl.joystickSize, height: ctrl.joystickSize,
            ...(ctrl.joystickSide === 'right' ? { right: 22 } : { left: 22 }),
            borderRadius: '50%', opacity: ctrl.joystickOpacity,
            background: 'rgba(20,16,36,.45)', border: '1.5px solid rgba(212,175,55,.5)', touchAction: 'none',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}>
          <div ref={joyKnob} style={{ width: ctrl.joystickSize * .44, height: ctrl.joystickSize * .44, borderRadius: '50%', background: 'rgba(212,175,55,.75)', pointerEvents: 'none' }} />
        </div>
      )}
    </div>
  );
}
