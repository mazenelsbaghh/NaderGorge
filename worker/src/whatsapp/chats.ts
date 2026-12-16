import { jidNormalizedUser, type Chat } from '@whiskeysockets/baileys';

export type WhatsAppChatProfile = { id: string; name?: string; pinned?: number; timestamp?: number };

export function whatsAppChat(chat: Partial<Chat>): WhatsAppChatProfile | undefined {
  if (!chat.id) return undefined;
  const jid = /^\d{7,15}$/.test(chat.id) ? `${chat.id}@s.whatsapp.net` : jidNormalizedUser(chat.id);
  if (!jid.endsWith('@s.whatsapp.net') && !jid.endsWith('@lid') && !/^\d+(?:-\d+)?@g\.us$/.test(jid)) return undefined;
  const profile: WhatsAppChatProfile = { id: jid.endsWith('@s.whatsapp.net') ? jid.split('@')[0]! : jid };
  if (chat.name?.trim()) profile.name = chat.name.trim().slice(0, 120);
  if (chat.pinned !== undefined) profile.pinned = Number(chat.pinned ?? 0);
  if (chat.conversationTimestamp != null) profile.timestamp = Number(chat.conversationTimestamp);
  return profile;
}
