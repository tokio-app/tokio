// A module script, which previews only run when local-resource: allows CORS.
document.getElementById("status").textContent = `Ready ${window.__OVERLAY_ID__}`;

// Its own sound, a file of its folder, outside the page
const sound = new Audio("./sound.wav");
sound.loop = true;
sound.play();

// Moves on every frame, as an overlay's canvas does
let frames = 0;
const move = () => {
  document.body.dataset.frames = String(++frames);
  requestAnimationFrame(move);
};
move();
