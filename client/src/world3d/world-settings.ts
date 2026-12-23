// 10.9 Final Polish — device settings actually applied in the 3D world.
// Pure helpers (no THREE/DOM): World3D reads getInterfaceSettings() /
// getControlSettings() / getKeyBindings() from Settings and applies these
// numbers, so the settings screen stops being decorative.
import { labelOpacity, type LabelKind } from './perf';

export type NameVisibility = 'always' | 'near' | 'hover' | 'off';

/**
 * Multiplier for a nameplate from the interface setting.
 * - off: never shown
 * - always: full opacity at any distance (bypasses the distance fade)
 * - near: the standard 10.9 distance fade
 * - hover: only when practically next to the character/table
 *   (there is no mouse hover over 3D sprites on touch devices)
 */
export function nameFactor(mode: string, dist: number): number {
  switch (mode) {
    case 'off': return 0;
    case 'always': return 1;
    case 'hover': {
      if (dist <= 4) return 1;
      if (dist >= 7) return 0;
      return 1 - (dist - 4) / 3;
    }
    case 'near':
    default: return 1; // distance fade below does the work
  }
}

export function labelOpacityWithMode(kind: LabelKind, dist: number, mode: string): number {
  if (mode === 'off') return 0;
  if (mode === 'always') return 1;
  return labelOpacity(kind, dist) * nameFactor(mode, dist);
}

/** Which bound action a physical key code triggers, if any. */
export function actionForCode(code: string, bindings: Record<string, string>): string | null {
  for (const [action, bound] of Object.entries(bindings))
    if (bound === code) return action;
  return null;
}

export interface MoveAxes { x: number; y: number; run: boolean }

/**
 * Movement from the set of currently held physical key codes.
 * Bindings are layout-independent (KeyW works on a Russian layout too);
 * arrow keys always work as a fallback. keyboardMove=false disables
 * WASD movement entirely (joystick / click-to-move still work).
 */
export function moveAxes(
  codes: ReadonlySet<string>,
  bindings: Record<string, string>,
  keyboardMove: boolean,
): MoveAxes {
  if (!keyboardMove) return { x: 0, y: 0, run: false };
  const held = (action: string) => !!bindings[action] && codes.has(bindings[action]);
  let x = 0, y = 0;
  if (held('forward') || codes.has('ArrowUp')) y += 1;
  if (held('back') || codes.has('ArrowDown')) y -= 1;
  if (held('right') || codes.has('ArrowRight')) x += 1;
  if (held('left') || codes.has('ArrowLeft')) x -= 1;
  // Either Shift runs when run is bound to a Shift key (the default).
  const run = held('run') ||
    ((bindings.run === 'ShiftLeft' || bindings.run === 'ShiftRight') &&
      (codes.has('ShiftLeft') || codes.has('ShiftRight')));
  return { x, y, run };
}

/** Zoom factor for wheel/pinch/buttons scaled by the zoom-speed setting. */
export function zoomFactor(base: number, zoomSpeed: number): number {
  const s = Math.min(2.5, Math.max(0.3, zoomSpeed || 1));
  return Math.pow(base, s);
}

/** Drag-rotate sensitivity: touch and mouse have separate sliders. */
export function dragSensitivity(
  pointerType: string,
  ctrl: { mouseSensitivity: number; touchSensitivity: number },
): number {
  const v = pointerType === 'touch' ? ctrl.touchSensitivity : ctrl.mouseSensitivity;
  return Math.min(2.5, Math.max(0.3, v || 1));
}
