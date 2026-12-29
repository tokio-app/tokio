// A module script, which previews only run when local-resource: allows CORS.
document.getElementById("status").textContent = `Ready ${window.__OVERLAY_ID__}`;

// Moves on every frame, as an overlay's canvas does
let frames = 0;
const move = () => {
  document.body.dataset.frames = String(++frames);
  requestAnimationFrame(move);
};
move();
