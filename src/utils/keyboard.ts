/** 入力欄に文字を打っているか */
export function isTyping(e: KeyboardEvent): boolean {
  return ["INPUT", "TEXTAREA", "SELECT"].includes((e.target as HTMLElement).tagName);
}
