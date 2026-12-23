import { describe, it, expect } from 'vitest';
import {
  nameFactor, labelOpacityWithMode, actionForCode, moveAxes, zoomFactor, dragSensitivity,
} from '../../client/src/world3d/world-settings';

const KEYS = {
  forward: 'KeyW', back: 'KeyS', left: 'KeyA', right: 'KeyD', run: 'ShiftLeft',
  interact: 'KeyE', map: 'KeyM', camera: 'KeyV',
};

describe('10.9 interface settings applied in the world', () => {
  it('name visibility: off hides, always bypasses distance fade', () => {
    expect(labelOpacityWithMode('person', 2, 'off')).toBe(0);
    expect(labelOpacityWithMode('person', 60, 'always')).toBe(1);
    expect(labelOpacityWithMode('object', 60, 'always')).toBe(1);
  });

  it('near keeps the standard distance fade', () => {
    expect(labelOpacityWithMode('person', 5, 'near')).toBe(1);
    expect(labelOpacityWithMode('person', 60, 'near')).toBe(0);
    const mid = labelOpacityWithMode('person', 19, 'near');
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(1);
  });

  it('hover means only practically next to the character', () => {
    expect(nameFactor('hover', 3)).toBe(1);
    expect(nameFactor('hover', 5.5)).toBeCloseTo(0.5);
    expect(nameFactor('hover', 9)).toBe(0);
    expect(labelOpacityWithMode('person', 9, 'hover')).toBe(0);
  });
});

describe('10.9 control settings applied in the world', () => {
  it('rebound keys drive movement, arrows stay as fallback', () => {
    const custom = { ...KEYS, forward: 'KeyI', left: 'KeyJ' };
    expect(moveAxes(new Set(['KeyI']), custom, true)).toEqual({ x: 0, y: 1, run: false });
    expect(moveAxes(new Set(['KeyW']), custom, true).y).toBe(0); // old binding gone
    expect(moveAxes(new Set(['ArrowLeft']), custom, true).x).toBe(-1);
    expect(moveAxes(new Set(['KeyD', 'KeyA']), KEYS, true).x).toBe(0); // opposites cancel
  });

  it('keyboardMove=false disables WASD but not via run key alone', () => {
    expect(moveAxes(new Set(['KeyW', 'ShiftLeft']), KEYS, false))
      .toEqual({ x: 0, y: 0, run: false });
  });

  it('either Shift runs with the default binding, rebound run is exact', () => {
    expect(moveAxes(new Set(['KeyW', 'ShiftRight']), KEYS, true).run).toBe(true);
    const custom = { ...KEYS, run: 'KeyR' };
    expect(moveAxes(new Set(['KeyW', 'ShiftLeft']), custom, true).run).toBe(false);
    expect(moveAxes(new Set(['KeyW', 'KeyR']), custom, true).run).toBe(true);
  });

  it('action lookup finds interact/camera/map bindings', () => {
    expect(actionForCode('KeyE', KEYS)).toBe('interact');
    expect(actionForCode('KeyV', KEYS)).toBe('camera');
    expect(actionForCode('KeyQ', KEYS)).toBeNull();
  });

  it('zoom and drag sensitivities scale and clamp', () => {
    expect(zoomFactor(1.1, 1)).toBeCloseTo(1.1);
    expect(zoomFactor(1.1, 2)).toBeCloseTo(1.21);
    expect(zoomFactor(1.1, 99)).toBeCloseTo(Math.pow(1.1, 2.5));
    const ctrl = { mouseSensitivity: 2, touchSensitivity: 0.5 };
    expect(dragSensitivity('mouse', ctrl)).toBe(2);
    expect(dragSensitivity('touch', ctrl)).toBe(0.5);
    expect(dragSensitivity('pen', ctrl)).toBe(2);
  });
});
