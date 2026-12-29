import { getFiletypeFromFileName } from "@pierre/diffs";
import { codeToHtml } from "shiki";

/** Shiki でコードに色を付け、HTML の文字列で返す。 */
export async function highlightCode(code: string, filePath: string): Promise<string> {
  if (typeof window === "undefined") {
    // Node(Vitest)では、色を付けずに <pre> で包んで返す
    return `<pre><code>${escapeHtml(code)}</code></pre>`;
  }

  try {
    // 差分の表示と同じ言語の表を使う。Shiki は、使う言語だけをその場で読み込む
    return await codeToHtml(code, { lang: getFiletypeFromFileName(filePath), theme: "github-dark" });
  } catch {
    return `<pre><code>${escapeHtml(code)}</code></pre>`;
  }
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}
