/** 倍率の最小 */
export const MIN_SCALE = 0.25;

/** 倍率の最大 */
export const MAX_SCALE = 5;

/** マウスホイールの 1 回で変わる倍率 */
export const ZOOM_STEP = 0.15;

/** 倍率を、最小と最大の間にそろえる */
export function clampScale(scale: number): number {
  return Math.max(MIN_SCALE, Math.min(MAX_SCALE, scale));
}
