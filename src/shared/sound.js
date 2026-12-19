const MUTE_KEY = 'exhibition_sound_muted';
let audioCtx = null;

export function isMuted() {
  return localStorage.getItem(MUTE_KEY) === '1';
}

export function toggleMute() {
  const next = !isMuted();
  localStorage.setItem(MUTE_KEY, next ? '1' : '0');
  return next;
}

function scheduleTone(freq, duration, type, gainVal, delay) {
  const t = audioCtx.currentTime + delay;
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  gain.gain.setValueAtTime(0.001, t);
  gain.gain.exponentialRampToValueAtTime(gainVal, t + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
  osc.connect(gain);
  gain.connect(audioCtx.destination);
  osc.start(t);
  osc.stop(t + duration + 0.02);
}

function playTone(freq, duration = 0.08, type = 'sine', gainVal = 0.06, delay = 0) {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    if (!audioCtx) audioCtx = new Ctx();
    if (audioCtx.state === 'suspended') {
      audioCtx.resume().then(() => scheduleTone(freq, duration, type, gainVal, delay)).catch(() => {});
    } else {
      scheduleTone(freq, duration, type, gainVal, delay);
    }
  } catch { /* ignore */ }
}

export function playTap(enabled = true) {
  if (!enabled || isMuted()) return;
  playTone(540, 0.065, 'triangle', 0.055, 0);
  playTone(720, 0.055, 'sine', 0.035, 0.025);
}

export function playStart(enabled = true) {
  if (!enabled || isMuted()) return;
  playTone(440, 0.09, 'sine', 0.05, 0);
  playTone(587.33, 0.11, 'sine', 0.05, 0.06);
  playTone(880, 0.14, 'triangle', 0.045, 0.12);
}

export function playSuccess(enabled = true) {
  if (!enabled || isMuted()) return;
  playTone(523.25, 0.12, 'sine', 0.06, 0);
  playTone(659.25, 0.12, 'sine', 0.06, 0.08);
  playTone(783.99, 0.16, 'sine', 0.06, 0.16);
  playTone(1046.5, 0.25, 'triangle', 0.055, 0.24);
}

export function playError(enabled = true) {
  if (!enabled || isMuted()) return;
  playTone(220, 0.12, 'sawtooth', 0.03, 0);
  playTone(180, 0.14, 'sawtooth', 0.03, 0.09);
}