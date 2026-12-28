import { describe, it, expect, beforeEach } from "vitest";
import { useUiStore } from "../store/uiStore";

beforeEach(() => {
  useUiStore.setState({
    displayMode: "split",
    rightPaneMode: "review",
    diffLayout: "split",
    diffOverflow: "scroll",
    expandUnchanged: false,
    tocOpen: false,
    markdownViewMode: "preview",
  });
});

describe("useUiStore", () => {
  it("初期状態が正しい", () => {
    const s = useUiStore.getState();
    expect(s.displayMode).toBe("split");
    expect(s.rightPaneMode).toBe("review");
    expect(s.diffLayout).toBe("split");
    expect(s.diffOverflow).toBe("scroll");
    expect(s.expandUnchanged).toBe(false);
    expect(s.tocOpen).toBe(false);
    expect(s.markdownViewMode).toBe("preview");
  });

  it("setDisplayMode で、表示モードを変える", () => {
    useUiStore.getState().setDisplayMode("diff");
    expect(useUiStore.getState().displayMode).toBe("diff");
  });

  it("setDisplayMode で、viewer モードに変える", () => {
    useUiStore.getState().setDisplayMode("viewer");
    expect(useUiStore.getState().displayMode).toBe("viewer");
  });

  it("setRightPaneMode で、右側に出すものを切り替える", () => {
    useUiStore.getState().setRightPaneMode("terminal");
    expect(useUiStore.getState().rightPaneMode).toBe("terminal");
    useUiStore.getState().setRightPaneMode("review");
    expect(useUiStore.getState().rightPaneMode).toBe("review");
    useUiStore.getState().setRightPaneMode("docs");
    expect(useUiStore.getState().rightPaneMode).toBe("docs");
  });

  it("setDiffLayout で、split と unified を切り替える", () => {
    useUiStore.getState().setDiffLayout("unified");
    expect(useUiStore.getState().diffLayout).toBe("unified");
    useUiStore.getState().setDiffLayout("split");
    expect(useUiStore.getState().diffLayout).toBe("split");
  });

  it("setDiffOverflow で、折り返し(wrap)に切り替える", () => {
    useUiStore.getState().setDiffOverflow("wrap");
    expect(useUiStore.getState().diffOverflow).toBe("wrap");
  });

  it("setExpandUnchanged で、変更のない行の表示を切り替える", () => {
    useUiStore.getState().setExpandUnchanged(true);
    expect(useUiStore.getState().expandUnchanged).toBe(true);
  });

  it("setTocOpen で、目次の表示を切り替える", () => {
    useUiStore.getState().setTocOpen(true);
    expect(useUiStore.getState().tocOpen).toBe(true);
  });

  it("setMarkdownViewMode で、raw に切り替える", () => {
    useUiStore.getState().setMarkdownViewMode("raw");
    expect(useUiStore.getState().markdownViewMode).toBe("raw");
  });
});
