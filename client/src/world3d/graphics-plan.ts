// 10.9 Final Polish — graphics settings actually applied in the renderer.
// Pure mapping (no THREE/DOM): Settings stores the player's choices,
// World3D turns this plan into renderer/scene state. Before this module
// only the resolved preset (low/med/high) reached the world, so custom
// shadows, lighting, reflections, detail, draw distance, render scale
// and texture size were decorative.

export interface GraphicsInput {
  pixelRatio: number; renderScale: number; textureSize: number;
  shadows: string; shadowMapSize: number;
  lighting: string; dynamicLights: number;
  reflections: string; antialias: boolean;
  detail: string; characterDetail: string;
  drawDistance: number;
}

export interface RenderPlan {
  /** Cap for renderer pixel ratio before user scale + FPS governor. */
  pixelRatioCap: number;
  /** Player's render-scale slider (0.5–1.5), multiplies the cap. */
  userScale: number;
  shadowsEnabled: boolean;
  shadowMapSize: number;
  shadowType: 'basic' | 'pcf' | 'soft';
  shadowRadius: number;
  /** Total point-light budget; the nearest room lights stay on. */
  lightBudget: number;
  /** 0 = matte, 1 = as authored, >1 = glossier than authored. */
  reflectionFactor: number;
  anisotropy: number;
  /** Procedural canvas textures are generated at this scale on entry. */
  textureScale: number;
  antialias: boolean;
  /** Fraction of dust/snow/spark particles drawn (0 hides them). */
  particleFraction: number;
  /** Pose-update stride multiplier for other characters. */
  poseStrideFactor: number;
  fogNear: number;
  fogFar: number;
}

const clamp = (v: number, lo: number, hi: number, fallback: number): number =>
  Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback;

const SHADOWS: Record<string, { size: number; type: RenderPlan['shadowType']; radius: number }> = {
  low: { size: 512, type: 'basic', radius: 1 },
  medium: { size: 1024, type: 'pcf', radius: 2 },
  high: { size: 2048, type: 'soft', radius: 4 },
  max: { size: 4096, type: 'soft', radius: 6 },
};

const REFLECTIONS: Record<string, number> = {
  off: 0, simple: 0.45, on: 1, enhanced: 1.4,
};

const PARTICLES: Record<string, number> = {
  low: 0, medium: 0.5, high: 1, max: 1,
};

export function renderPlan(g: GraphicsInput): RenderPlan {
  const shadow = SHADOWS[g.shadows];
  const shadowsEnabled = !!shadow;
  // A custom shadow-map size wins over the level's default, clamped to
  // what phone GPUs survive; garbage falls back to the level default.
  const shadowMapSize = shadowsEnabled
    ? Math.round(clamp(g.shadowMapSize, 256, 4096, shadow.size))
    : 0;
  const textureSize = clamp(g.textureSize, 256, 4096, 1024);
  const draw = clamp(g.drawDistance, 40, 240, 100);
  return {
    pixelRatioCap: clamp(g.pixelRatio, 0.5, 3, 1.5),
    userScale: clamp(g.renderScale, 0.5, 1.5, 1),
    shadowsEnabled,
    shadowMapSize,
    shadowType: shadow?.type ?? 'soft',
    shadowRadius: shadow?.radius ?? 4,
    lightBudget: Math.round(clamp(g.dynamicLights, 2, 16, 8)),
    reflectionFactor: REFLECTIONS[g.reflections] ?? 1,
    anisotropy: textureSize <= 512 ? 2 : textureSize <= 1024 ? 4 : textureSize <= 2048 ? 8 : 16,
    // Base procedural textures are authored around the 1024 tier; cap the
    // generated canvas at 2x so ultra does not allocate 4096px marble.
    textureScale: clamp(textureSize / 1024, 0.5, 2, 1),
    antialias: !!g.antialias,
    particleFraction: PARTICLES[g.detail] ?? 1,
    // High character detail poses everyone every frame; low throttles
    // other characters to a third of the standard cadence.
    poseStrideFactor: g.characterDetail === 'low' ? 3 : g.characterDetail === 'high' ? 0 : 1,
    fogNear: Math.round(draw * 0.7),
    fogFar: Math.round(draw * 1.6),
  };
}

/**
 * Whether a character gets a pose update this frame under the character
 * detail setting. `standard` is the distance-based decision from perf.ts.
 */
export function poseAllowed(
  standard: boolean, frame: number, index: number, poseStrideFactor: number,
): boolean {
  if (poseStrideFactor <= 0) return true;        // high: every frame
  if (poseStrideFactor === 1) return standard;   // medium: distance LOD
  return standard && (frame + index) % poseStrideFactor === 0; // low
}

/**
 * Which of `count` room lights (already sorted nearest-first) stay on
 * under the budget. Two slots are reserved for the show light and the
 * room-mood accent that follow the player.
 */
export function roomLightsOn(count: number, lightBudget: number): number {
  return Math.max(0, Math.min(count, lightBudget - 2));
}
