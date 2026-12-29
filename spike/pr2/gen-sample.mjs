// Claude Code の画面に近い見本を、エスケープ文字つきで出す
import { writeFileSync } from "node:fs";
const E = "\x1b[", R = E + "0m";
const rgb = (r, g, b, s) => `${E}38;2;${r};${g};${b}m${s}${R}`;
const bg = (r, g, b, s) => `${E}48;2;${r};${g};${b}m${s}${R}`;
const dim = (s) => `${E}2m${s}${R}`, bold = (s) => `${E}1m${s}${R}`;
const L = [
  `${rgb(215, 119, 87, "╭──────────────────────────────────────────────────────────╮")}`,
  `${rgb(215, 119, 87, "│")} ${rgb(215, 119, 87, "✻")} ${bold("Claude Code")}  ${dim("~/work/library-reservation")}                ${rgb(215, 119, 87, "│")}`,
  `${rgb(215, 119, 87, "╰──────────────────────────────────────────────────────────╯")}`,
  ``,
  `${rgb(78, 186, 101, "⏺")} 延滞している人は、新しく予約できないようにしました。`,
  ``,
  `${rgb(78, 186, 101, "⏺")} ${bold("Update")}(src/domain/reservation.ts)`,
  `  ${dim("⎿")}  Updated ${bold("src/domain/reservation.ts")} with ${bold("2")} additions and ${bold("1")} removal`,
  `     ${dim("41")}   export function reserve(book: Book, user: User) {`,
  `     ${bg(74, 34, 40, "42 -   if (book.stock === 0) return err(\"noStock\");")}`,
  `     ${bg(34, 60, 43, "42 +   if (user.overdue.length > 0) return err(\"overdue\");")}`,
  `     ${bg(34, 60, 43, "43 +   if (book.stock <= 0) return err(\"noStock\");")}`,
  `     ${dim("44")}     return ok({ book, user, at: now() });`,
  ``,
  `${rgb(78, 186, 101, "⏺")} ${bold("Bash")}(npm test)`,
  `  ${dim("⎿")}  ${E}32m✓${R} 42 passed ${dim("(1.8s)")}  0O 1lI {}[]() => != ===`,
  ``,
  `${dim("────────────────────────────────────────────────────────────")}`,
  `> 承認しました。コミットしてください。`,
  `${dim("────────────────────────────────────────────────────────────")}`,
  ``,
  `if (a === b && c !== d) return x => x <= 10;  #[derive(Debug)] ::`,
  `${E}3m斜体 italic text${R} -> Option<u8>  ===== ---  <!-- x -->`,
];
writeFileSync("sample.ans", L.join("\r\n"));
writeFileSync("sample.js", `window.SAMPLE=${JSON.stringify(L.join("\r\n"))};`);
