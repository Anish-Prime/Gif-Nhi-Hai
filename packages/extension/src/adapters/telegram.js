import { getElementHint, isEditableBase, injectDefault } from './common.js';

export const telegramAdapter = {
  name: 'telegram',
  preferredFormat: 'gif',
  match: (host) => host.includes('telegram.org'),
  isChatInput: (el) => {
    if (!isEditableBase(el)) return false;
    const hint = getElementHint(el);
    return (
      el.id === 'editable-message-text' ||
      el.classList.contains('input-message-input') ||
      hint.includes('message')
    );
  },
  injectFile: (file, activeInput) => injectDefault(file, activeInput),
};