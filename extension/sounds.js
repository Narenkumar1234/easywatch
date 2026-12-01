/**
 * Shared WebAudio synthesizer for EasyWatch alert sounds.
 * Used by offscreen.js (on alert) and popup.js / options.js (for Test button).
 */

/**
 * Play a short synthesized notification sound.
 * @param {'chime'|'ping'|'alarm'} type
 * @param {number} volume 0..1
 * @returns {Promise<void>}
 */
export async function playSound(type = 'chime', volume = 0.7) {
  const vol = Math.max(0, Math.min(1, Number.isFinite(volume) ? volume : 0.7));
  if (vol <= 0) return;

  const AudioCtx = globalThis.AudioContext || globalThis.webkitAudioContext;
  if (!AudioCtx) return;

  const ctx = new AudioCtx();
  if (ctx.state === 'suspended') {
    await ctx.resume().catch(() => {});
  }

  const now = ctx.currentTime;
  const master = ctx.createGain();
  master.gain.setValueAtTime(vol * 0.4, now);
  master.connect(ctx.destination);

  let durationMs = 450;

  if (type === 'ping') {
    // One crisp high sine note
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1174.66, now); // D6
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(1, now + 0.01);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    osc.connect(g);
    g.connect(master);
    osc.start(now);
    osc.stop(now + 0.25);
    durationMs = 280;
  } else if (type === 'alarm') {
    // Three short square beeps
    const beeps = [0, 0.16, 0.32];
    for (const offset of beeps) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(880, now + offset);
      g.gain.setValueAtTime(0.001, now + offset);
      g.gain.linearRampToValueAtTime(0.55, now + offset + 0.008);
      g.gain.setValueAtTime(0.55, now + offset + 0.08);
      g.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.11);
      osc.connect(g);
      g.connect(master);
      osc.start(now + offset);
      osc.stop(now + offset + 0.12);
    }
    durationMs = 480;
  } else {
    // Default 'chime': two pleasant ascending sine notes (C6 -> E6)
    const notes = [
      { freq: 1046.5, start: 0, dur: 0.22 },
      { freq: 1318.51, start: 0.12, dur: 0.32 }
    ];
    for (const n of notes) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(n.freq, now + n.start);
      g.gain.setValueAtTime(0.001, now + n.start);
      g.gain.linearRampToValueAtTime(0.9, now + n.start + 0.012);
      g.gain.exponentialRampToValueAtTime(0.001, now + n.start + n.dur);
      osc.connect(g);
      g.connect(master);
      osc.start(now + n.start);
      osc.stop(now + n.start + n.dur + 0.02);
    }
    durationMs = 480;
  }

  await new Promise((resolve) => setTimeout(resolve, durationMs));
  await ctx.close().catch(() => {});
}
