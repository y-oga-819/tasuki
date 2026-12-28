/**
 * アプリ全体で使うログ。
 *
 * hook や裏で動く処理(ファイルの監視、レビューの保存など)で起きた、
 * 止めるほどではない警告とエラーを 1 か所に集める。
 * 記録はメモリに残り、購読すれば画面にも出せる。
 */

export interface LogEntry {
  level: "warn" | "error";
  context: string;
  message: string;
  error?: unknown;
  timestamp: number;
}

type Subscriber = (entry: LogEntry) => void;

const MAX_ENTRIES = 100;

class AppLogger {
  private entries: LogEntry[] = [];
  private subscribers = new Set<Subscriber>();

  warn(context: string, message: string, error?: unknown): void {
    this.add({ level: "warn", context, message, error, timestamp: Date.now() });
  }

  error(context: string, message: string, error?: unknown): void {
    this.add({ level: "error", context, message, error, timestamp: Date.now() });
  }

  getEntries(): ReadonlyArray<LogEntry> {
    return this.entries;
  }

  subscribe(fn: Subscriber): () => void {
    this.subscribers.add(fn);
    return () => this.subscribers.delete(fn);
  }

  clear(): void {
    this.entries = [];
  }

  private add(entry: LogEntry): void {
    this.entries.push(entry);
    if (this.entries.length > MAX_ENTRIES) {
      this.entries = this.entries.slice(-MAX_ENTRIES);
    }
    for (const fn of this.subscribers) {
      fn(entry);
    }
    // 開発中に見えるように、コンソールにも出す
    if (entry.level === "error") {
      console.error(`[${entry.context}] ${entry.message}`, entry.error ?? "");
    } else {
      console.warn(`[${entry.context}] ${entry.message}`, entry.error ?? "");
    }
  }
}

export const appLogger = new AppLogger();
