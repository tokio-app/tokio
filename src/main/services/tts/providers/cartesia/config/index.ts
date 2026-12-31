export default {
  API_URL: "https://api.cartesia.ai",
  // Required on every request, and the only version the API takes now
  VERSION: "2026-08-14",
  MODEL_ID: "sonic-3.6",
  OUTPUT_FORMAT: { container: "mp3", sample_rate: 44100, bit_rate: 128000 },
  // The API's maximum
  PAGE_SIZE: 100,
  MAX_PAGES: 10,
};
