const API_BASE = '__API_URL__';
const runtime = globalThis.browser?.runtime || globalThis.chrome?.runtime;

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.type === 'GNH_SEARCH') {
    const q = (msg.query || '').trim();
    const url = q
      ? `${API_BASE}/api/media/search?q=${encodeURIComponent(q)}&limit=20`
      : `${API_BASE}/api/media/trending`;

    fetch(url)
      .then((r) => r.json())
      .then((data) => sendResponse({ ok: true, items: data.items || [] }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true; // Keep message channel open for async response
  }

  if (msg.type === 'GNH_FETCH_MEDIA') {
    // Fire-and-forget engagement tracking
    if (msg.id) {
      fetch(`${API_BASE}/api/media/${msg.id}/track`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ event: 'copy' }),
      }).catch(() => {});
    }

    fetch(msg.url)
      .then(async (r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const mimeType = r.headers.get('content-type') || 'image/gif';
        const buf = await r.arrayBuffer();
        sendResponse({ ok: true, base64: arrayBufferToBase64(buf), mimeType });
      })
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }
});