// Where Medha's server lives. Empty means the same address as the page (the web app, docker compose).
// The Android app has no server of its own, so its build writes the hosted address here (see .github/workflows/apk.yml).
// Without a server everything on the phone still works: memory, phone controls, reminders; only cloud voice and the AI pause.
window.MEDHA_API = window.MEDHA_API || '';

(function pointApiCallsAtServer() {
  const base = String(window.MEDHA_API || '').replace(/\/$/, '');
  if (!base) return;
  const original = window.fetch.bind(window);
  window.fetch = (input, init) => original(typeof input === 'string' && input.startsWith('/api/') ? base + input : input, init);
})();
