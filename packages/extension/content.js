(() => {
  // Remove any leftover host from an extension reload so duplicate buttons never appear
  document.getElementById('gnh-shadow-host')?.remove();

  const runtime = globalThis.browser?.runtime || globalThis.chrome?.runtime;
  let activeInput = null;
  let isOpen = false;
  let debounceTimer = null;

  const host = document.createElement('div');
  host.id = 'gnh-shadow-host';
  host.style.cssText = 'position:fixed;z-index:2147483647;top:0;left:0;pointer-events:none;';
  document.documentElement.appendChild(host);
  const shadow = host.attachShadow({ mode: 'open' });

  shadow.innerHTML = `
    <style>
      * { box-sizing: border-box; font-family: system-ui, -apple-system, sans-serif; }
      #trigger {
        position: fixed;
        display: none;
        pointer-events: auto;
        background: #059669;
        color: #fff;
        border: 1px solid #34d399;
        border-radius: 999px;
        padding: 4px 9px;
        font-size: 11px;
        font-weight: 700;
        cursor: pointer;
        box-shadow: 0 4px 12px rgba(0,0,0,0.45);
        user-select: none;
      }
      #trigger:hover { background: #10b981; }
      #picker {
        position: fixed;
        display: none;
        pointer-events: auto;
        width: 340px;
        height: 400px;
        background: #09090b;
        color: #f4f4f5;
        border: 1px solid #27272a;
        border-radius: 12px;
        box-shadow: 0 12px 32px rgba(0,0,0,0.65);
        flex-direction: column;
        overflow: hidden;
      }
      #picker.open { display: flex; }
      .header {
        padding: 10px;
        border-bottom: 1px solid #27272a;
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .top {
        display: flex;
        justify-content: space-between;
        align-items: center;
        font-size: 12px;
        font-weight: 700;
      }
      .top span { color: #34d399; }
      .close {
        background: none;
        border: none;
        color: #a1a1aa;
        cursor: pointer;
        font-size: 14px;
      }
      input {
        width: 100%;
        background: #18181b;
        border: 1px solid #27272a;
        border-radius: 8px;
        padding: 7px 10px;
        color: #f4f4f5;
        font-size: 12px;
        outline: none;
      }
      input:focus { border-color: #10b981; }
      .grid {
        flex: 1;
        overflow-y: auto;
        padding: 8px;
        display: grid;
        grid-template-columns: repeat(2, 1fr);
        gap: 6px;
        align-content: start;
      }
      .card {
        position: relative;
        aspect-ratio: 1 / 1;
        border-radius: 8px;
        overflow: hidden;
        background: #18181b;
        border: 1px solid #27272a;
        cursor: pointer;
      }
      .card:hover { border-color: #10b981; }
      .card img { width: 100%; height: 100%; object-fit: cover; display: block; }
      .badge {
        position: absolute;
        bottom: 4px; left: 4px; right: 4px;
        background: rgba(9,9,11,0.8);
        color: #e4e4e7;
        font-size: 10px;
        padding: 2px 5px;
        border-radius: 4px;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .status {
        grid-column: span 2;
        text-align: center;
        color: #71717a;
        font-size: 12px;
        padding: 36px 8px;
      }
    </style>
    <button id="trigger" type="button" title="Insert from GifNhiHai">GIF</button>
    <div id="picker">
      <div class="header">
        <div class="top">
          <div>Gif<span>Nhi</span>Hai</div>
          <button class="close" id="closeBtn" type="button">✕</button>
        </div>
        <input id="search" type="text" placeholder="Search tags, @creator, or #id..." />
      </div>
      <div id="grid" class="grid"><div class="status">Loading trending...</div></div>
    </div>
  `;

  const trigger = shadow.getElementById('trigger');
  const picker = shadow.getElementById('picker');
  const searchInput = shadow.getElementById('search');
  const grid = shadow.getElementById('grid');
  const closeBtn = shadow.getElementById('closeBtn');

  function isChatInput(el) {
    if (!el || !(el instanceof HTMLElement)) return false;

    const isEditable =
      el.tagName === 'TEXTAREA' ||
      el.isContentEditable ||
      el.getAttribute('role') === 'textbox';
    if (!isEditable) return false;

    // 1. Block modals and top/center inputs (real chat bars sit at the bottom of the viewport)
    if (el.closest('[role="dialog"], [aria-modal="true"], .modal, .popup')) return false;
    const rect = el.getBoundingClientRect();
    if (rect.bottom < window.innerHeight - 140) return false;

    // 2. Reject search/caption fields
    const hint = [
      el.getAttribute('aria-label'),
      el.getAttribute('placeholder'),
      el.getAttribute('data-placeholder'),
      el.getAttribute('title'),
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();

    if (/(search|caption|filter|find|subject|bio|name)/i.test(hint)) return false;

    // 3. Site-specific composer checks
    const hostname = window.location.hostname;
    if (hostname.includes('whatsapp.com')) return Boolean(el.closest('footer'));
    if (hostname.includes('discord.com')) return Boolean(el.closest('main, form'));
    if (hostname.includes('instagram.com')) return /(message|comment)/i.test(hint);
    if (hostname.includes('telegram.org')) {
      return el.id === 'editable-message-text' || el.classList.contains('input-message-input') || hint.includes('message');
    }
    if (hostname.includes('arattai.in')) {
      return hint.includes('message') || Boolean(el.closest('footer, [class*="composer"], [class*="chat-input"]'));
    }

    return false;
  }

  function positionElements() {
    if (!activeInput || !document.contains(activeInput)) {
      trigger.style.display = 'none';
      return;
    }
    const rect = activeInput.getBoundingClientRect();
    if (rect.width < 60 || rect.height < 16) {
      trigger.style.display = 'none';
      return;
    }

    trigger.style.display = 'block';
    trigger.style.top = `${Math.max(8, rect.top + (rect.height - 24) / 2)}px`;
    trigger.style.left = `${Math.min(window.innerWidth - 52, rect.right - 46)}px`;

    if (isOpen) {
      const pickerW = 340;
      const pickerH = 400;
      const left = Math.max(12, Math.min(window.innerWidth - pickerW - 12, rect.right - pickerW));
      const top = rect.top > pickerH + 16 ? rect.top - pickerH - 10 : Math.min(window.innerHeight - pickerH - 12, rect.bottom + 10);
      picker.style.left = `${left}px`;
      picker.style.top = `${Math.max(12, top)}px`;
    }
  }

  function base64ToBlob(base64, mimeType) {
    const bin = atob(base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: mimeType });
  }

  async function findFileInput() {
    const queryMediaInput = () => {
      const inputs = Array.from(document.querySelectorAll('input[type="file"]'));
      // Prefer Photos & Videos input (accepts both image and video)
      return (
        inputs.find((el) => {
          const accept = (el.getAttribute('accept') || '').toLowerCase();
          return accept.includes('image') && accept.includes('video');
        }) || null
      );
    };

    if (window.location.hostname.includes('whatsapp.com')) {
      let input = queryMediaInput();
      if (input) return input;

      // Lazily mount WhatsApp's attach menu inputs by clicking the footer paperclip/+ button
      const attachBtn =
        document.querySelector('footer button[aria-label*="Attach" i]') ||
        document.querySelector('footer button[title*="Attach" i]') ||
        document.querySelector('footer span[data-icon="plus"]')?.closest('button') ||
        document.querySelector('footer span[data-icon="clip"]')?.closest('button');

      if (attachBtn) {
        attachBtn.click();
        // Poll briefly for React to mount the Photos & Videos <input type="file">
        for (let i = 0; i < 10; i++) {
          await new Promise((r) => setTimeout(r, 30));
          input = queryMediaInput();
          if (input) return input;
        }
      }
    }

    const inputs = Array.from(document.querySelectorAll('input[type="file"]'));
    return (
      inputs.find((el) => {
        const accept = (el.getAttribute('accept') || '').toLowerCase();
        return !accept || accept.includes('image') || accept.includes('*');
      }) || null
    );
  }

  async function injectMediaIntoChat(item) {
    if (!activeInput) return;
    grid.innerHTML = '<div class="status">Inserting into chat...</div>';

    runtime.sendMessage(
      { type: 'GNH_FETCH_MEDIA', id: item.id, url: item.originalUrl },
      async (res) => {
        if (!res?.ok) {
          grid.innerHTML = '<div class="status">Failed to fetch media.</div>';
          return;
        }

        const ext = item.type === 'gif' ? 'gif' : res.mimeType.split('/')[1] || 'png';
        const blob = base64ToBlob(res.base64, res.mimeType);
        const file = new File([blob], `gifnhihai-${item.shortId}.${ext}`, {
          type: res.mimeType,
        });

        const dt = new DataTransfer();
        dt.items.add(file);

        const fileInput = await findFileInput();
        if (fileInput) {
          fileInput.files = dt.files;
          fileInput.dispatchEvent(new Event('change', { bubbles: true }));
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
          closePicker();
          return;
        }

        // Fallback for apps without a mounted file input
        activeInput.focus();
        activeInput.dispatchEvent(
          new ClipboardEvent('paste', {
            bubbles: true,
            cancelable: true,
            clipboardData: dt,
          })
        );
        closePicker();
      }
    );
  }

  function render(items) {
    if (!items.length) {
      grid.innerHTML = '<div class="status">No reactions found.</div>';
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
      card.addEventListener('click', () => injectMediaIntoChat(item));
      grid.appendChild(card);
    }
  }

  function loadMedia(query = '') {
    runtime.sendMessage({ type: 'GNH_SEARCH', query }, (res) => {
      if (!res?.ok) {
        grid.innerHTML = '<div class="status">API offline. Start local server.</div>';
        return;
      }
      render(res.items);
    });
  }

  function openPicker() {
    isOpen = true;
    picker.classList.add('open');
    positionElements();
    searchInput.value = '';
    searchInput.focus();
    loadMedia('');
  }

  function closePicker() {
    isOpen = false;
    picker.classList.remove('open');
  }

  // Track focused chat inputs across SPA route changes
  document.addEventListener('focusin', (e) => {
    const target = e.target;
    if (isChatInput(target)) {
      activeInput = target;
      positionElements();
    }
  });

  document.addEventListener('focusout', () => {
    setTimeout(() => {
      if (isOpen) return;
      const focused = document.activeElement;
      if (focused !== activeInput && focused !== host) {
        trigger.style.display = 'none';
      }
    }, 120);
  });

  window.addEventListener('resize', positionElements);
  window.addEventListener('scroll', positionElements, true);

  trigger.addEventListener('mousedown', (e) => {
    e.preventDefault(); // Keep chat input focused
    isOpen ? closePicker() : openPicker();
  });

  closeBtn.addEventListener('click', closePicker);

  document.addEventListener('mousedown', (e) => {
    if (isOpen && e.target !== host) closePicker();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && isOpen) closePicker();
  });

  searchInput.addEventListener('input', (e) => {
    clearTimeout(debounceTimer);
    const val = e.target.value.trim();
    if (val.length === 1) return;
    debounceTimer = setTimeout(() => loadMedia(val), 250);
  });
})();