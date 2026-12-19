// src/shared/effects.js
let sceneCtrl = null;

export function pulseScene(strength = 0.85) {
  sceneCtrl?.pulse(strength);
}

export function setSceneProgress(p) {
  sceneCtrl?.setProgress(p);
}

export function celebrateScene() {
  sceneCtrl?.celebrate();
}

export function syncSceneTheme() {
  sceneCtrl?.syncTheme();
}

export function triggerHaptic(ms = 10) {
  try { navigator.vibrate?.(ms); } catch { /* ignore */ }
}

// ...keep your existing launchConfetti() and animateCount()...

export function initCoolEffects() {
  if (window.__exhibitionEffectsInit) return;
  window.__exhibitionEffectsInit = true;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

  // Lazy-load Three.js so Vite splits it into a separate chunk
  import('./threeScene.js')
    .then(({ createThreeExhibitionScene }) => {
      sceneCtrl = createThreeExhibitionScene();
      if (!sceneCtrl) initAmbientParticles();
    })
    .catch(() => initAmbientParticles());

  initClickShockwave();

  if (window.matchMedia?.('(hover: hover) and (pointer: fine)').matches) {
    initNeonCursor();
    initCardSpotlightAndTilt();
  }
}