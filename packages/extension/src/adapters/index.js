import { whatsappAdapter } from './whatsapp.js';
import { arattaiAdapter } from './arattai.js';
import { discordAdapter } from './discord.js';
import { telegramAdapter } from './telegram.js';
import { instagramAdapter } from './instagram.js';

const ADAPTERS = [
  whatsappAdapter,
  arattaiAdapter,
  discordAdapter,
  telegramAdapter,
  instagramAdapter,
];

export function getActiveAdapter() {
  const host = window.location.hostname;
  return ADAPTERS.find((a) => a.match(host)) || null;
}