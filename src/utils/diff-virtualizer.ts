import { DEFAULT_VIRTUAL_FILE_METRICS, VirtualizedFileDiff, Virtualizer } from "@pierre/diffs";
import type { LineTarget, Place } from "./change-navigation";

/** 行の高さと余白。まだ描いていない行の高さを求めるので、pierre.css と合わせる */
export const DIFF_METRICS = { ...DEFAULT_VIRTUAL_FILE_METRICS, lineHeight: 21, spacing: 4 };

type Subscriber = Parameters<Virtualizer["connect"]>[1];

/**
 * 差分の行のうち、画面の近くにある分だけを描く。
 *
 * Pierre の Virtualizer に、指定した行までスクロールする機能を足したもの。
 * 画面から離れた行は DOM にないので、行の位置は Pierre に計算してもらう。
 */
export class DiffVirtualizer extends Virtualizer {
  private readonly diffs = new Map<HTMLElement, VirtualizedFileDiff<unknown, unknown>>();
  /** scrollToLine で移動している途中の行 */
  private scrollTarget: LineTarget | undefined;

  override connect(container: HTMLElement, instance: Subscriber) {
    if (instance instanceof VirtualizedFileDiff) this.diffs.set(container, instance);
    return super.connect(container, instance);
  }

  override disconnect(container: HTMLElement) {
    this.diffs.delete(container);
    super.disconnect(container);
  }

  /** 指定した行を、画面の中ほどに出す。ファイルをまだ描いていなければ、何もしない */
  scrollToLine(target: LineTarget) {
    this.scrollTarget = target;
    this.scrollSpanIntoView({
      align: "center",
      resolveSpan: () => this.getSpan(target),
      onDone: () => {
        if (this.scrollTarget === target) this.scrollTarget = undefined;
      },
    });
  }

  /** 指定した行が、画面のどこにあるか。scrollToLine で移動している途中の行は、もう見えているとみなす */
  getPlace(target: LineTarget): Place {
    if (target === this.scrollTarget) return "visible";
    const span = this.getSpan(target);
    if (!span) return undefined;
    const viewTop = this.getScrollTop();
    if (span.top < viewTop) return "above";
    const root = this.getRoot();
    const viewHeight = root instanceof HTMLElement ? root.clientHeight : window.innerHeight;
    return span.top + span.height > viewTop + viewHeight ? "below" : "visible";
  }

  /** 指定した行の、スクロールする範囲の中での位置 */
  private getSpan({ filePath, side, line }: LineTarget) {
    for (const [container, diff] of this.diffs) {
      const owner = container.closest("[data-file-path]");
      if (owner?.getAttribute("data-file-path") !== filePath) continue;
      const position = diff.getLinePosition(line, side);
      if (!position) return undefined;
      return { top: this.getOffsetInScrollContainer(container) + position.top, height: position.height };
    }
    return undefined;
  }
}
