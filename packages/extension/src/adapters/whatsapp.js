import { isEditableBase, injectDefault } from './common.js';

export const whatsappAdapter = {
  name: 'whatsapp',
  preferredFormat: 'gif',
  match: (host) => host.includes('whatsapp.com'),
  isChatInput: (el) => isEditableBase(el) && Boolean(el.closest('footer')),
  injectFile: (file, activeInput) => injectDefault(file, activeInput),
};