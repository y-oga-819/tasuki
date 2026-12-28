/** Split の画面で、左側の比率の最小 */
export const MIN_SPLIT_RATIO = 0.5;

/** Split の画面で、左側の比率の最大 */
export const MAX_SPLIT_RATIO = 0.8;

/** 右側の最大の幅(px)。Split と Viewer で使う */
export const MAX_RIGHT_WIDTH = 900;

/** 右側の幅が maxRightWidth を超えないように、左側の比率をそろえる。 */
export function clampSplitRatio(
  ratio: number,
  containerWidth: number,
  maxRightWidth = MAX_RIGHT_WIDTH,
): number {
  const effectiveMin = Math.max(
    MIN_SPLIT_RATIO,
    1 - maxRightWidth / containerWidth,
  );
  return Math.max(effectiveMin, Math.min(MAX_SPLIT_RATIO, ratio));
}
