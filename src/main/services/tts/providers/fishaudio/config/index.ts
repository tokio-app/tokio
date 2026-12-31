export default {
  API_URL: "https://api.fish.audio",
  // $15 per million UTF-8 bytes. "s2.1-pro-free" costs nothing but has no
  // latency or availability guarantee, which chat TTS can't wait on
  MODEL: "s2.1-pro",
  PAGE_SIZE: 100,
  MAX_PAGES: 10,
  // The library's licensed voices, the most used first: every voice picker
  // shows each one
  LIBRARY_PAGES: 3,
};
