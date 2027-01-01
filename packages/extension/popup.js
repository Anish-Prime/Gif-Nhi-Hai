// Switch to 'https://api-gif.anishprime.in' when you deploy in Milestone 4
const API_BASE = '__API_URL__';

const searchInput = document.getElementById('search');
const grid = document.getElementById('grid');
const toast = document.getElementById('toast');

let debounceTimer = null;
let toastTimer = null;

function showToast(msg) {
  toast.textContent = msg;
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 1400);
}

async function copyItem(item) {
  // Fire-and-forget trending/copy tracking
  fetch(`${API_BASE}/api/media/${item.id}/track`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ event: 'copy' }),
  }).catch(() => {});

  if (item.type === 'image' && typeof ClipboardItem !== 'undefined') {
    try {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      await new Promise((resolve, reject) => {
        img.onload = resolve;
        img.onerror = reject;
        img.src = item.originalUrl;
      });
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      canvas.getContext('2d').drawImage(img, 0, 0);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (blob) {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        showToast(`Image copied (#${item.shortId})`);
        return;
      }
    } catch {
      // Fallback to URL copy
    }
  }

  await navigator.clipboard.writeText(item.originalUrl);
  showToast(`Link copied (#${item.shortId})`);
}

function render(items) {
  if (!items.length) {
    grid.innerHTML = '<div class="empty">No reactions found.</div>';
    return;
  }

  grid.innerHTML = '';
  for (const item of items) {
    const card = document.createElement('div');
    card.className = 'card';
    card.title = `${item.title} (@${item.creatorHandle})`;

    const img = document.createElement('img');
    img.src = item.previewUrl;
    img.alt = item.title;
    img.loading = 'lazy';

    const badge = document.createElement('div');
    badge.className = 'badge';
    badge.textContent = `#${item.shortId} · @${item.creatorHandle}`;

    card.appendChild(img);
    card.appendChild(badge);
    card.addEventListener('click', () => copyItem(item));
    grid.appendChild(card);
  }
}

async function fetchMedia(query) {
  try {
    const url = query
      ? `${API_BASE}/api/media/search?q=${encodeURIComponent(query)}&limit=20`
      : `${API_BASE}/api/media/trending`;
    const res = await fetch(url);
    const data = await res.json();
    render(data.items || []);
  } catch {
    grid.innerHTML = '<div class="empty">API offline. Start local server.</div>';
  }
}

searchInput.addEventListener('input', (e) => {
  clearTimeout(debounceTimer);
  const val = e.target.value.trim();
  if (val.length === 1) return; // Wait for at least 2 chars
  debounceTimer = setTimeout(() => fetchMedia(val), 250);
});

fetchMedia('');