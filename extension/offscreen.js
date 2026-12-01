import { playSound } from './sounds.js';

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || msg.type !== 'ew-play-sound') return false;
  playSound(msg.sound || 'chime', msg.volume ?? 0.7)
    .then(() => sendResponse({ ok: true }))
    .catch((err) => sendResponse({ ok: false, error: String(err) }));
  return true;
});
