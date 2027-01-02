import { isEditableBase, injectDefault } from './common.js';

export const discordAdapter = {
  name: 'discord',
  preferredFormat: 'gif',
  match: (host) => host.includes('discord.com'),
  isChatInput: (el) => isEditableBase(el) && Boolean(el.closest('main, form')),
  injectFile: (file, activeInput) => injectDefault(file, activeInput),
};