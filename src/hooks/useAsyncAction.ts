import { useCallback, useState } from "react";

/** 時間内に終わらなければ、失敗させる */
export function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`Timeout after ${ms}ms`)),
      ms,
    );
    promise.then(
      (v) => { clearTimeout(timer); resolve(v); },
      (e) => { clearTimeout(timer); reject(e); },
    );
  });
}

/**
 * 非同期の処理に、読み込み中とエラーの状態、時間切れを付ける hook。
 *
 * @param action  実行する非同期の関数
 * @param options 設定(timeout の既定は 10,000ms)
 */
export function useAsyncAction<T>(
  action: () => Promise<T>,
  options?: { timeout?: number },
): {
  execute: () => Promise<T | undefined>;
  isLoading: boolean;
  error: string | null;
  reset: () => void;
} {
  const [isLoading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const timeout = options?.timeout ?? 10_000;

  const execute = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await withTimeout(action(), timeout);
      return result;
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return undefined;
    } finally {
      setLoading(false);
    }
  }, [action, timeout]);

  return { execute, isLoading, error, reset: () => setError(null) };
}
