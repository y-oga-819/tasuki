export interface Settled {
  /** 呼ばれるたびに、待ち時間を数え直す */
  schedule(): void;
  /** 待っている分をやめる */
  cancel(): void;
}

/** 続けて呼ばれている間は待ち、止まって `ms` ミリ秒たったら、`run` を 1 回だけ呼ぶ */
export function whenSettled(run: () => void, ms: number): Settled {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return {
    schedule() {
      clearTimeout(timer);
      timer = setTimeout(run, ms);
    },
    cancel() {
      clearTimeout(timer);
    },
  };
}
