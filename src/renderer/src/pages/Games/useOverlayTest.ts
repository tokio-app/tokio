import { APP_EVENTS, GameOverlayRow } from "@/common/types";
import { useState } from "react";

/** Lights a game's overlay's rows, in Tokio's window and on stream. */
export function useOverlayTest(rows: GameOverlayRow[]) {
  // How many times the next one was lit, and the row lit last
  const [tests, setTests] = useState(0);
  const [run, setRun] = useState<{ id: string } | null>(null);
  const test = (id: string) => {
    setRun({ id });
    window.api.emit(APP_EVENTS.TEST_GAMES_OVERLAY, { id });
  };
  const testNext = () => {
    test(rows[tests % rows.length].id);
    setTests(tests + 1);
  };
  return { run, test, testNext };
}
