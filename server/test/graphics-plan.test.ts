import { describe, it, expect } from 'vitest';
import {
  renderPlan, poseAllowed, roomLightsOn, type GraphicsInput,
} from '../../client/src/world3d/graphics-plan';

// Mirrors the presets in client/src/Settings.tsx.
const LOW: GraphicsInput = {
  pixelRatio: 1, renderScale: 0.75, textureSize: 512, shadows: 'low',
  shadowMapSize: 512, lighting: 'basic', dynamicLights: 4,
  reflections: 'off', antialias: false, detail: 'low',
  characterDetail: 'low', drawDistance: 60,
};
const MEDIUM: GraphicsInput = {
  pixelRatio: 1.5, renderScale: 1, textureSize: 1024, shadows: 'medium',
  shadowMapSize: 1024, lighting: 'medium', dynamicLights: 8,
  reflections: 'simple', antialias: true, detail: 'medium',
  characterDetail: 'medium', drawDistance: 100,
};
const ULTRA: GraphicsInput = {
  pixelRatio: 2, renderScale: 1.25, textureSize: 4096, shadows: 'max',
  shadowMapSize: 4096, lighting: 'advanced', dynamicLights: 16,
  reflections: 'enhanced', antialias: true, detail: 'max',
  characterDetail: 'high', drawDistance: 240,
};

describe('10.9 graphics settings reach the renderer', () => {
  it('low preset is genuinely cheaper than medium and ultra', () => {
    const lo = renderPlan(LOW), med = renderPlan(MEDIUM), ul = renderPlan(ULTRA);
    expect(lo.pixelRatioCap * lo.userScale).toBeLessThan(med.pixelRatioCap * med.userScale);
    expect(med.pixelRatioCap * med.userScale).toBeLessThan(ul.pixelRatioCap * ul.userScale);
    expect(lo.shadowMapSize).toBe(512);
    expect(lo.shadowType).toBe('basic');
    expect(ul.shadowMapSize).toBe(4096);
    expect(ul.shadowType).toBe('soft');
    expect(lo.lightBudget).toBe(4);
    expect(ul.lightBudget).toBe(16);
    expect(lo.reflectionFactor).toBe(0);
    expect(med.reflectionFactor).toBeGreaterThan(0);
    expect(med.reflectionFactor).toBeLessThan(1);
    expect(ul.reflectionFactor).toBeGreaterThan(1);
    expect(lo.antialias).toBe(false);
    expect(ul.antialias).toBe(true);
    expect(lo.particleFraction).toBe(0);
    expect(med.particleFraction).toBe(0.5);
    expect(ul.particleFraction).toBe(1);
    expect(lo.fogFar).toBeLessThan(med.fogFar);
    expect(med.fogFar).toBeLessThan(ul.fogFar);
  });

  it('shadows off disables the shadow map entirely', () => {
    const p = renderPlan({ ...MEDIUM, shadows: 'off', shadowMapSize: 0 });
    expect(p.shadowsEnabled).toBe(false);
    expect(p.shadowMapSize).toBe(0);
  });

  it('custom values win over the preset tier and are clamped', () => {
    const p = renderPlan({
      ...MEDIUM, shadows: 'high', shadowMapSize: 99999, renderScale: 9,
      dynamicLights: 1, drawDistance: 10000, textureSize: 2048,
    });
    expect(p.shadowMapSize).toBe(4096);
    expect(p.userScale).toBe(1.5);
    expect(p.lightBudget).toBe(2);
    expect(p.fogNear).toBe(168);
    expect(p.anisotropy).toBe(8);
    expect(p.textureScale).toBe(2);
  });

  it('garbage input falls back instead of breaking the world', () => {
    const p = renderPlan({
      pixelRatio: NaN, renderScale: NaN, textureSize: NaN, shadows: 'bogus',
      shadowMapSize: NaN, lighting: 'bogus', dynamicLights: NaN,
      reflections: 'bogus', antialias: true, detail: 'bogus',
      characterDetail: 'bogus', drawDistance: NaN,
    });
    expect(p.pixelRatioCap).toBe(1.5);
    expect(p.userScale).toBe(1);
    expect(p.shadowsEnabled).toBe(false);
    expect(p.lightBudget).toBe(8);
    expect(p.reflectionFactor).toBe(1);
    expect(p.particleFraction).toBe(1);
    expect(p.poseStrideFactor).toBe(1);
    expect(p.fogFar).toBe(160);
  });

  it('texture tiers map to anisotropy and generated-canvas scale', () => {
    expect(renderPlan({ ...MEDIUM, textureSize: 512 }).anisotropy).toBe(2);
    expect(renderPlan({ ...MEDIUM, textureSize: 512 }).textureScale).toBe(0.5);
    expect(renderPlan({ ...MEDIUM, textureSize: 1024 }).textureScale).toBe(1);
    // Ultra texture size does not allocate 4096px procedural canvases.
    expect(renderPlan(ULTRA).textureScale).toBe(2);
    expect(renderPlan(ULTRA).anisotropy).toBe(16);
  });

  it('character detail changes pose cadence', () => {
    expect(renderPlan(LOW).poseStrideFactor).toBe(3);
    expect(renderPlan(MEDIUM).poseStrideFactor).toBe(1);
    expect(renderPlan(ULTRA).poseStrideFactor).toBe(0);
    // High: pose even when distance LOD would skip.
    expect(poseAllowed(false, 5, 2, 0)).toBe(true);
    // Medium: exactly the distance decision.
    expect(poseAllowed(false, 5, 2, 1)).toBe(false);
    expect(poseAllowed(true, 5, 2, 1)).toBe(true);
    // Low: a third of the standard cadence, spread by index.
    expect(poseAllowed(true, 6, 0, 3)).toBe(true);
    expect(poseAllowed(true, 7, 0, 3)).toBe(false);
    expect(poseAllowed(false, 6, 0, 3)).toBe(false);
  });

  it('room lights respect the budget with show/mood slots reserved', () => {
    expect(roomLightsOn(14, 4)).toBe(2);
    expect(roomLightsOn(14, 8)).toBe(6);
    expect(roomLightsOn(14, 16)).toBe(14);
    expect(roomLightsOn(3, 16)).toBe(3);
    expect(roomLightsOn(14, 2)).toBe(0);
  });
});
