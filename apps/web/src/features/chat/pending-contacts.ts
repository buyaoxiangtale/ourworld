import { useSyncExternalStore } from 'react';
import type { Localized } from '@yotrip/contracts';
import { newClientRequestId } from '../../hooks';

export const MAX_GUEST_CONTACTS = 5;
export const MAX_FIRST_MESSAGE_LENGTH = 15000;

export interface PendingContact {
 id: string;
 name: string;
 avatar: string;
 cityId: string;
 cityName: Localized;
 requestId: string;
 firstMessage?: string;
}

const key = 'yotrip.pending-contacts.v1';
const accountKey = (userId: string) => `account:${userId}`;
const listeners = new Set<() => void>();
type ContactLists = Record<string, PendingContact[]>;
const empty: PendingContact[] = [];
const serverSnapshot: ContactLists = {};

function validContact(value: unknown): value is PendingContact {
 if (!value || typeof value !== 'object') return false;
 const contact = value as Partial<PendingContact>;
 return typeof contact.id === 'string' && !!contact.id && typeof contact.name === 'string' &&
  typeof contact.avatar === 'string' && typeof contact.cityId === 'string' &&
  typeof contact.cityName?.zh === 'string' && typeof contact.cityName.en === 'string' &&
  typeof contact.requestId === 'string' && !!contact.requestId && contact.requestId.length <= 150 &&
  (contact.firstMessage === undefined || typeof contact.firstMessage === 'string' &&
   !!contact.firstMessage.trim() && contact.firstMessage.length <= MAX_FIRST_MESSAGE_LENGTH);
}

function read(raw: string | null): ContactLists {
 try {
  const parsed: unknown = JSON.parse(raw || '{}');
  if (!parsed || typeof parsed !== 'object') return {};
  return Object.fromEntries(Object.entries(parsed).flatMap(([owner, entries]) => {
   if (!(owner === 'guest' || owner.startsWith('account:')) || !Array.isArray(entries)) return [];
   const distinct = [...new Map(entries.filter(validContact).map(contact => [contact.id, contact])).values()];
   return [[owner, owner === 'guest' ? distinct.slice(0, MAX_GUEST_CONTACTS) : distinct]];
  }));
 } catch { return {}; }
}

let lists: ContactLists = {};
let rawSnapshot: string | null | undefined;
let memoryOnly = false;
function latest() {
 if (!memoryOnly) {
  try {
   const raw = localStorage.getItem(key);
   if (raw !== rawSnapshot) { rawSnapshot = raw; lists = read(raw); }
  } catch { memoryOnly = true; }
 }
 return lists;
}

function publish(next: ContactLists) {
 lists = next;
 if (!memoryOnly) {
  try { const raw = JSON.stringify(next); localStorage.setItem(key, raw); rawSnapshot = raw; }
  catch { memoryOnly = true; }
 }
 listeners.forEach(listener => listener());
}

if (typeof window !== 'undefined') window.addEventListener('storage', event => {
 if (event.key === key || event.key === null) {
  latest();
  listeners.forEach(listener => listener());
 }
});
function subscribe(listener: () => void) {
 listeners.add(listener);
 return () => { listeners.delete(listener); };
}

export function usePendingContacts(userId?: string) {
 const snapshot = useSyncExternalStore(subscribe, latest, () => serverSnapshot);
 return snapshot[userId ? accountKey(userId) : 'guest'] ?? empty;
}

export function addGuestContact(contact: Omit<PendingContact, 'requestId' | 'firstMessage'>) {
 const current = latest();
 const contacts = current.guest ?? empty;
 if (contacts.some(item => item.id === contact.id)) return 'duplicate';
 if (contacts.length >= MAX_GUEST_CONTACTS) return 'full';
 publish({ ...current, guest: [...contacts, { ...contact, requestId: newClientRequestId() }] });
 return 'added';
}

export function claimGuestContacts(userId: string) {
 const { guest, ...accounts } = latest();
 if (!guest?.length) return;
 const owner = accountKey(userId);
 const contacts = new Map((accounts[owner] ?? empty).map(contact => [contact.id, contact]));
 for (const contact of guest) {
  if (contact.id !== userId && !contacts.has(contact.id)) contacts.set(contact.id, contact);
 }
 publish({ ...accounts, [owner]: [...contacts.values()] });
}

export function removePendingContact(userId: string | undefined, contact: PendingContact) {
 const owner = userId ? accountKey(userId) : 'guest';
 const current = latest();
 const contacts = current[owner] ?? empty;
 const next = contacts.filter(item => item.requestId !== contact.requestId);
 if (next.length !== contacts.length) publish({ ...current, [owner]: next });
}

export function rememberFirstMessage(userId: string, contact: PendingContact, body: string) {
 const owner = accountKey(userId);
 const current = latest();
 const contacts = current[owner] ?? empty;
 const saved = contacts.find(item => item.requestId === contact.requestId);
 if (!saved || saved.firstMessage) return saved;
 const attempt = { ...saved, firstMessage: body };
 publish({ ...current, [owner]: contacts.map(item => item === saved ? attempt : item) });
 return attempt;
}
