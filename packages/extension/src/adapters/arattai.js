import { getElementHint, isEditableBase, injectDefault } from './common.js';

export const arattaiAdapter = {
  name: 'arattai',
  preferredFormat: 'gif',
  match: (host) => host.includes('arattai.in'),
  isChatInput: (el) => {
    if (!isEditableBase(el)) return false;
    // Exclude Arattai's caption overlay box
    const containerText = (el.parentElement?.innerText || '').toLowerCase();
    if (containerText.includes('enter caption')) return false;
    const hint = getElementHint(el);
    return (
      hint.includes('message') ||
      Boolean(el.closest('footer, [class*="composer"], [class*="chat-input"]'))
    );
  },
  injectFile: (file, activeInput) => injectDefault(file, activeInput),
};