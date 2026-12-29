const isMac = typeof navigator !== "undefined" && navigator.platform.includes("Mac");

/** 検索を開くキー(Mac は Cmd+F、ほかは Ctrl+F) */
export function isFindKey(e: KeyboardEvent): boolean {
  return (isMac ? e.metaKey : e.ctrlKey) && e.key === "f";
}

/** 入力欄に文字を打っているか */
export function isTyping(e: KeyboardEvent): boolean {
  return ["INPUT", "TEXTAREA", "SELECT"].includes((e.target as HTMLElement).tagName);
}
