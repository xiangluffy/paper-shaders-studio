import type { EngineId } from '../data/presets';

export interface PresetModificationState {
  engine: EngineId;
  defaultSpeed: number;
  speed: number;
  hasColorOverride: boolean;
  lumenModified: boolean;
}

/** Shared button-state rule for Paper, LUMEN and Gradient presets. */
export function isPresetModified(state: PresetModificationState): boolean {
  return state.hasColorOverride || Math.abs(state.speed - state.defaultSpeed) > 0.001 ||
    (state.engine === 'lumen' && state.lumenModified);
}
