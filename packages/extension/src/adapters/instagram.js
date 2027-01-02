import { getElementHint, isEditableBase, injectDefault } from './common.js';

export const instagramAdapter = {
  name: 'instagram',
  preferredFormat: 'gif',
  match: (host) => host.includes('instagram.com'),
  isChatInput: (el) => isEditableBase(el) && /(message|comment)/i.test(getElementHint(el)),
  injectFile: (file, activeInput) => injectDefault(file, activeInput),
};