// Posts short reports to the events chat through tg-pigeon (github.com/gdainti/tg-pigeon).
// Same behaviour as slicefall's notifier: never throws, and only production posts.

const WARN_EVERY_MS = 10 * 60_000;
export const silent = async () => {};

export function createNotifier({ url, token }) {
  url = url.replace(/\/+$/, '');
  if (!url || !token) return silent;
  let lastWarnAt = 0;
  return async (text) => {
    try {
      const res = await fetch(`${url}/api/v1/messages`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, parseMode: 'none' }),
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) console.warn(`[notify] tg-pigeon rejected a message: ${res.status} ${await res.text()}`);
    } catch (e) {
      if (Date.now() - lastWarnAt >= WARN_EVERY_MS) {
        lastWarnAt = Date.now();
        console.warn(`[notify] tg-pigeon is unreachable (${e?.cause?.code ?? e?.name}); further failures are not logged for 10 min`);
      }
    }
  };
}

export function notifierFromEnv(env) {
  const url = env.TG_PIGEON_URL ?? '';
  const token = env.TG_PIGEON_TOKEN ?? '';
  if (!url || !token) return { notify: silent, why: 'off (TG_PIGEON_URL or TG_PIGEON_TOKEN is empty)' };
  if (env.NODE_ENV !== 'production') return { notify: silent, why: 'off outside production (NODE_ENV is not production)' };
  let host;
  try { host = new URL(url).host; } catch { return { notify: silent, why: 'off (TG_PIGEON_URL is not a URL)' }; }
  return { notify: createNotifier({ url, token }), why: `on (${host})` };
}
