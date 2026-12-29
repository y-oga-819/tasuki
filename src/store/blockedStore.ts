import { create } from "zustand";

/** 画面の制限(vite.config.ts の contentSecurityPolicy)で止めたもの */
export interface Blocked {
  /** 止めた行の名前。例: script-src */
  rule: string;
  /** 止めたものの場所(URL)。画面の中に直接書かれたスクリプトなどは "inline" */
  source: string;
}

interface BlockedState {
  blocked: Blocked[];
  /** Docs の右上に印の場所があるか。ないときは、上のバーに出す */
  docsVisible: boolean;
  setDocsVisible: (visible: boolean) => void;
  record: (e: Pick<SecurityPolicyViolationEvent, "effectiveDirective" | "blockedURI">) => void;
}

export const useBlockedStore = create<BlockedState>((set, get) => ({
  blocked: [],
  docsVisible: false,
  setDocsVisible: (visible) => set({ docsVisible: visible }),

  record: ({ effectiveDirective, blockedURI: source }) => {
    // ブラウザは script-src-elem のように細かく知らせてくる。許すときに足す行の名前に直す
    const rule = effectiveDirective.replace(/-(elem|attr)$/, "");
    const { blocked } = get();
    if (blocked.some((b) => b.rule === rule && b.source === source)) return;
    set({ blocked: [...blocked, { rule, source }] });
  },
}));
