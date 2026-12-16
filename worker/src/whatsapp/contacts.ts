import { jidNormalizedUser, type Contact } from '@whiskeysockets/baileys';

export type WhatsAppContactProfile = { name: string | undefined; username: string | undefined };

const profileText = (text?: string): string | undefined => text?.trim().slice(0, 120) || undefined;

export function whatsAppContact(contact: Contact): { aliases: string[]; phone: string | undefined; profile: WhatsAppContactProfile } {
  const aliases = [contact.id, contact.lid, contact.phoneNumber].filter((id): id is string => Boolean(id))
    .map(id => /^\d{7,15}$/.test(id) ? `${id}@s.whatsapp.net` : jidNormalizedUser(id))
    .filter(id => id.endsWith('@s.whatsapp.net') || id.endsWith('@lid'));
  const phone = aliases.find(id => id.endsWith('@s.whatsapp.net'))?.split('@')[0];
  return { aliases: [...new Set(aliases)], phone, profile: {
    name: profileText(contact.name) ?? profileText(contact.notify) ?? profileText(contact.verifiedName),
    username: profileText(contact.username),
  } };
}
