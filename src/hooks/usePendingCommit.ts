import { useEffect } from "react";
import { useDiffStore } from "../store/diffStore";
import * as api from "../utils/tauri-api";
import { eventBus } from "../utils/tauri-events";

const refresh = async () => {
  // 調べられないときは、次のコミットに入る中身がないものとして続ける
  const pending = await api.getPendingCommit().catch(() => null);
  useDiffStore.getState().setPendingCommit(pending);
};

/** 次のコミットに入る中身を追う。入らないファイルの数は、差分を取り直すたびに数え直す */
export function usePendingCommit() {
  const diffResult = useDiffStore((s) => s.diffResult);
  useEffect(() => {
    refresh();
  }, [diffResult]);

  useEffect(() => {
    const listening = eventBus.listen("pending-commit-changed", refresh);
    return () => {
      listening.then((unlisten) => unlisten());
    };
  }, []);
}
