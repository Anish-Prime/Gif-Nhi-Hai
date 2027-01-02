export function getElementHint(el) {
  return [
    el.getAttribute('aria-label'),
    el.getAttribute('placeholder'),
    el.getAttribute('data-placeholder'),
    el.getAttribute('title'),
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
}

export function isEditableBase(el) {
  if (!el || !(el instanceof HTMLElement)) return false;

  const isEditable =
    el.tagName === 'TEXTAREA' ||
    el.isContentEditable ||
    el.getAttribute('role') === 'textbox';
  if (!isEditable) return false;

  // Reject modals/popups and non-composer fields
  if (el.closest('[role="dialog"], [aria-modal="true"], .modal, .popup')) return false;

  const rect = el.getBoundingClientRect();
  if (rect.bottom < window.innerHeight - 140) return false;

  const hint = getElementHint(el);
  if (/(search|caption|filter|find|subject|bio|name)/i.test(hint)) return false;

  return true;
}

export function injectViaFileInput(file, fileInput) {
  const dt = new DataTransfer();
  dt.items.add(file);
  fileInput.files = dt.files;
  fileInput.dispatchEvent(new Event('change', { bubbles: true }));
}

export function injectDefault(file, activeInput) {
  const inputs = Array.from(document.querySelectorAll('input[type="file"]'));
  const fileInput = inputs.find((el) => {
    const accept = (el.getAttribute('accept') || '').toLowerCase();
    return !accept || accept.includes('image') || accept.includes('*');
  });

  if (fileInput) {
    injectViaFileInput(file, fileInput);
    return;
  }

  const dt = new DataTransfer();
  dt.items.add(file);
  activeInput.focus();
  activeInput.dispatchEvent(
    new ClipboardEvent('paste', {
      bubbles: true,
      cancelable: true,
      clipboardData: dt,
    })
  );
}