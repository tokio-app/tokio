// What the pages a streaming app shows share (the alerts', the timer's, the
// polls', the games' and Overlay Studio's), inlined in each before its own
// script: ServerService's `page`.
window.TokioPage = (() => {
  /**
   * A streaming app can stream a page the browser counts as hidden (TikTok
   * LIVE Studio behind a full-screen game). Chromium then runs its timers
   * once a second, and once a minute after five minutes, so pop-ups would
   * stay on screen and videos would run past their cut. A worker's timers
   * aren't held back: each timer waits in both, and the first to end rings.
   */
  const keepTime = () => {
    const code = `onmessage = ({ data: [turn, ms] }) =>
      setTimeout(() => postMessage(turn), ms);`;
    let worker;
    try {
      worker = new Worker(URL.createObjectURL(new Blob([code])));
    } catch {
      // None here: the page's own timers do
      return;
    }
    const own = {
      set: window.setTimeout.bind(window),
      clear: window.clearTimeout.bind(window),
    };
    // The timers waiting, by turn: an interval takes a new one each time
    const waiting = new Map();
    let turns = 0;
    const wait = (timer) => {
      timer.turn = ++turns;
      waiting.set(timer.turn, timer);
      timer.own = own.set(ring, timer.ms, timer.turn);
      worker.postMessage([timer.turn, timer.ms]);
    };
    const ring = (turn) => {
      const timer = waiting.get(turn);
      if (!timer) return;
      clear(timer);
      if (timer.repeats) wait(timer);
      timer.run();
    };
    worker.onmessage = ({ data: turn }) => ring(turn);
    // The timer itself stands for the number a page gets
    const clear = (timer) => {
      if (!timer) return;
      waiting.delete(timer.turn);
      own.clear(timer.own);
    };
    const set =
      (repeats) =>
      (run, ms = 0, ...args) => {
        const timer = { ms, repeats, run: () => run(...args) };
        wait(timer);
        return timer;
      };
    window.setTimeout = set(false);
    window.setInterval = set(true);
    window.clearTimeout = clear;
    window.clearInterval = clear;
  };
  keepTime();

  // A page open since before an update loads the new one, at most once a
  // minute in case it gets the old one again
  const reload = () => {
    // Its own: a page and the ones embedded in it share the storage
    const key = `tokio:reloaded:${location.pathname}`;
    const last = Number(sessionStorage.getItem(key)) || 0;
    if (Date.now() - last < 60_000) return;
    sessionStorage.setItem(key, String(Date.now()));
    location.reload();
  };

  /**
   * Opens the page's socket as the overlay `id`, and again 2 s after it
   * closes, as when Tokio restarts. The `page` in its URL keeps the LIVE's
   * events away, so onMessage gets only what's sent to `id`.
   */
  let socket;
  const connect = (id, onMessage) => {
    const query = new URLSearchParams({ id, page: "__PAGE_VERSION__" });
    socket = new WebSocket(`ws://${location.host}/?${query}`);
    socket.onmessage = (event) => {
      const { type, data } = JSON.parse(event.data);
      if (type === "tokio:reload") reload();
      else onMessage(type, data);
    };
    socket.onclose = () => setTimeout(connect, 2000, id, onMessage);
  };

  // To main, while connected. Only Overlay Studio's page has something to say.
  const send = (type, data) => {
    if (socket?.readyState !== WebSocket.OPEN) return;
    socket.send(JSON.stringify({ type, data }));
  };

  return { connect, send };
})();
