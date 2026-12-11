export type ConversationListState = 'unread' | { removedAt: string };

const hiddenPrefix = 'hidden:';

export const conversationListKey = (userId: string, conversationId = '') =>
 `yotrip.chat.list.${encodeURIComponent(userId)}.${encodeURIComponent(conversationId)}`;

export function readConversationListState(userId: string, conversationId: string): ConversationListState | { hiddenAt: string } | undefined {
 try {
  const raw = localStorage.getItem(conversationListKey(userId, conversationId));
  if (raw === 'unread') return raw;
  if (!raw) return;
  // Honor preferences saved before the Hide action was removed.
  if (raw.startsWith(hiddenPrefix)) {
   const hiddenAt = raw.slice(hiddenPrefix.length);
   if (Number.isFinite(Date.parse(hiddenAt))) return {hiddenAt};
  } else if (Number.isFinite(Date.parse(raw))) return {removedAt: raw};
 } catch { /* Use the in-memory state when storage is unavailable. */ }
}

export function saveConversationListState(userId: string, conversationId: string, state?: ConversationListState) {
 try {
  const key = conversationListKey(userId, conversationId);
  if (state === undefined) localStorage.removeItem(key);
  else localStorage.setItem(key, state === 'unread' ? state : state.removedAt);
 } catch { /* Use the in-memory state when storage is unavailable. */ }
}
