// Réseau mobile : la connexion du téléphone peut tomber quelques secondes (bascule Wi-Fi / données).
// fetchRetry réessaie avec un délai croissant au lieu d'échouer tout de suite.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function fetchRetry(url, { signal, tries = 4, onRetry } = {}) {
  let delay = 700;
  for (let i = 1; ; i++) {
    try {
      const res = await fetch(url, { signal });
      if ((res.status >= 500 || res.status === 429) && i < tries) {
        onRetry?.(i);
        await sleep(delay);
        delay = Math.min(delay * 2, 4000);
        continue;
      }
      return res;
    } catch (e) {
      if (e.name === 'AbortError' || signal?.aborted) throw e;
      if (i >= tries) {
        const err = new Error(e.message || 'network');
        err.isNetwork = true; // pas de connexion, à distinguer d'une vraie réponse d'erreur du serveur
        throw err;
      }
      onRetry?.(i);
      await sleep(delay);
      delay = Math.min(delay * 2, 4000);
    }
  }
}
