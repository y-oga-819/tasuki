import React from "react";
import ReactDOM from "react-dom/client";
import { InteractionManager } from "@pierre/diffs";
import App from "./App";
import "./store"; // 開発中だけ、E2E テスト用に __zustandStore を公開する
import "./styles/fonts.css";
import "./styles/tokens.css";
import "./styles/reset.css";
import "./styles/global.css";
import "./styles/pierre.css";
import "./styles/responsive.css";

// InteractionManager.setSelection がエラーを投げないようにする。
// コメントを付けて差分が作り直されると、選択した行が DOM に見つからないことがある。
// そのとき元の renderSelection() はエラーを投げ、useLayoutEffect を通って
// React の画面全体が落ちる。
// renderSelection はインスタンスごとの関数で差し替えられないため、
// それを呼ぶ setSelection(プロトタイプのメソッド)を差し替える。
const origSetSelection = InteractionManager.prototype.setSelection;
InteractionManager.prototype.setSelection = function (...args) {
  try {
    return origSetSelection.apply(this, args);
  } catch (e) {
    console.warn("[Tasuki] setSelection failed, ignoring:", e);
  }
};

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

// 撮影用: 起動して少したったら、「Full file」のキーを押す
setTimeout(() => document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "o", bubbles: true })), 12000);
