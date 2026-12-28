/** Tauri とブラウザで同じように使えるイベントの窓口 */
export interface EventBus {
  listen<T>(event: string, handler: (payload: T) => void): Promise<() => void>;
  emit<T>(event: string, payload: T): void;
}

const isTauri = typeof window !== "undefined" && "__TAURI__" in window;

/** Tauri 用。@tauri-apps/api/event を使う */
function createTauriEventBus(): EventBus {
  return {
    async listen<T>(event: string, handler: (payload: T) => void): Promise<() => void> {
      const { listen } = await import("@tauri-apps/api/event");
      return listen<T>(event, (e) => handler(e.payload));
    },
    emit(): void {
      // Tauri では Rust 側がイベントを送るので、フロントエンドからは何も送らない
    },
  };
}

/** ブラウザ用。EventTarget で作る(テストからイベントを送れる) */
function createBrowserEventBus(): EventBus {
  const target = new EventTarget();

  return {
    async listen<T>(event: string, handler: (payload: T) => void): Promise<() => void> {
      const listener = (e: Event) => handler((e as CustomEvent<T>).detail);
      target.addEventListener(event, listener);
      return () => target.removeEventListener(event, listener);
    },
    emit<T>(event: string, payload: T): void {
      target.dispatchEvent(new CustomEvent<T>(event, { detail: payload }));
    },
  };
}

/** アプリ全体で1つだけ使う、イベントの窓口 */
export const eventBus: EventBus = isTauri ? createTauriEventBus() : createBrowserEventBus();
