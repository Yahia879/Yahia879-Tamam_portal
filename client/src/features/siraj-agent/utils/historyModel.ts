export type Entry<T> = { text: string; role?: 'user' | 'assistant'; turn?: T };
export type Conversation<T> = { id: string; title: string; updatedAt: number; userNamed?: boolean; revision?: number; entries: Entry<T>[] };

const titleLimit = 64;
const dateFormat = new Intl.DateTimeFormat('ar-SA-u-ca-gregory', { day: 'numeric', month: 'long', year: 'numeric' });
export const timeFormat = new Intl.DateTimeFormat('ar-SA', { hour: 'numeric', minute: '2-digit' });

export function conversationDate(date: number, today = new Date()) {
  if (!date) return 'محادثات سابقة';
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  const day = new Date(date).toDateString();
  if (day === today.toDateString()) return 'اليوم';
  if (day === yesterday.toDateString()) return 'أمس';
  return dateFormat.format(date);
}

const searchable = (text: string) => text.toLowerCase().replace(/[أإآ]/g, 'ا').replace(/[ً-ٟـ]/g, '').trim();
const archiveBrand = (text: string) => text
  .replace(/((?:ال|لل)وكيل )(?:سِ?راج|عِ?مار)(?![ء-يً-ْٰ])/g, '$1عِمار')
  .replace(/(معك |أنا |التعرّف على |محادثة مع |صوت )(?:الوكيل الذكي|سِ?راج|عِ?مار|ريكس)(?=$|[\s.،!؟])/g, '$1الوكيل عِمار');

export function loadHistory<T>(raw: string | null): Conversation<T>[] {
  try {
    const items = JSON.parse(raw ?? '[]');
    if (!Array.isArray(items)) return [];
    return items.filter(item => typeof item?.id === 'string' && typeof item.title === 'string' && Array.isArray(item.entries))
      .map(item => {
        const timestamp = Number(item.updatedAt) || Number(item.id.split('-')[0]);
        return { ...item, title: item.userNamed ? item.title : archiveBrand(item.title), updatedAt: timestamp > 0 && timestamp <= 8.64e15 ? timestamp : 0,
          entries: item.entries.filter((entry: Entry<T>) => typeof entry?.text === 'string')
            .map((entry: Entry<T>) => entry.turn || entry.role === 'assistant' ? { ...entry, text: archiveBrand(entry.text) } : entry) };
      });
  } catch { return []; }
}

export function groupHistory<T>(items: Conversation<T>[], query: string) {
  const term = searchable(query);
  const groups = new Map<string, Conversation<T>[]>();
  for (const item of [...items].sort((left, right) => right.updatedAt - left.updatedAt)) {
    if (term && ![item.title, ...item.entries.map(entry => entry.text)].some(text => searchable(text).includes(term))) continue;
    const date = conversationDate(item.updatedAt);
    const group = groups.get(date);
    if (group) group.push(item);
    else groups.set(date, [item]);
  }
  return Array.from(groups, ([date, conversations]) => ({ date, conversations }));
}

export function saveConversation<T extends { topic?: string }>(items: Conversation<T>[], id: string, entries: Entry<T>[]) {
  const current = items.find(item => item.id === id);
  const topic = entries.find(entry => entry.turn?.topic && archiveBrand(entry.turn.topic) !== 'التعرّف على الوكيل عِمار')?.turn?.topic;
  const fallback = entries.find(entry => entry.turn?.topic)?.turn?.topic ?? entries.find(entry => !entry.turn)?.text;
  const title = current?.userNamed ? current.title : (topic || current?.title || fallback || 'محادثة مع الوكيل عِمار');
  return [{ id, title: title.replace(/\s+/g, ' ').slice(0, titleLimit), updatedAt: Date.now(), userNamed: current?.userNamed,
    entries: entries.slice(-100) }, ...items.filter(item => item.id !== id)].slice(0, 30);
}

export function renameConversation<T>(items: Conversation<T>[], id: string, title: string) {
  const clean = title.replace(/\s+/g, ' ').trim().slice(0, titleLimit);
  return clean ? items.map(item => item.id === id ? { ...item, title: clean, userNamed: true } : item) : items;
}

export function knownHistory<T>(items: Conversation<T>[]) {
  return items.flatMap(item => item.revision === undefined ? [] : [{ id: item.id, revision: item.revision }]).slice(0, 30);
}

export function legacyHistory<T extends { sessionId: string; messageId: string }>(items: Conversation<T>[]) {
  return items.filter(item => item.revision === undefined && item.entries.length > 0).slice(0, 30).map(item => {
    const latest = item.entries.at(-1)?.turn;
    return {
      id: item.id, title: item.title.slice(0, 64), userNamed: item.userNamed, updatedAt: item.updatedAt,
      sessionId: latest?.sessionId, messageId: latest?.messageId,
      entries: item.entries.slice(-100).map(entry => ({ text: entry.text.slice(0, 40_000),
        role: entry.role ?? (entry.turn ? 'assistant' as const : 'user' as const) })),
    };
  });
}

export function putHistory<T>(items: Conversation<T>[], item: Conversation<T>) {
  const current = items.find(row => row.id === item.id);
  if ((current?.revision ?? -1) > (item.revision ?? -1)) return items;
  return [item, ...items.filter(row => row.id !== item.id)]
    .sort((a, b) => b.updatedAt - a.updatedAt || (b.id > a.id ? 1 : b.id < a.id ? -1 : 0));
}

export function mergeHistory<T>(items: Conversation<T>[], before: Conversation<T>[], remote: {
  ids: string[]; changed: Conversation<T>[]; hasMore?: boolean;
}) {
  const previous = new Map(before.map(item => [item.id, item]));
  const ids = new Set(remote.ids);
  const byId = new Map<string, Conversation<T>>();
  for (const item of items) if (ids.has(item.id)) byId.set(item.id, item);
  for (const item of remote.changed) if (ids.has(item.id)) byId.set(item.id, item);
  const syncFloor = remote.hasMore && byId.size > 0
    ? Array.from(byId.values()).reduce((min, item) => Math.min(min, item.updatedAt), Infinity)
    : -Infinity;
  let result = items.filter(item =>
    ids.has(item.id)
    || (remote.hasMore && item.updatedAt < syncFloor)
    || previous.get(item.id)?.revision !== item.revision
    || !previous.has(item.id));
  for (const item of remote.changed) result = putHistory(result, item);
  return result;
}

export function replyProgress(input: object, drafting: boolean) {
  if ('confirmation' in input || ('text' in input && typeof input.text === 'string' && /^(?:أكّد|أكد|نفّذ|نفذ)/.test(input.text))) return 'الوكيل عِمار يعيد التحقق قبل التنفيذ…';
  if ('attachment' in input) return 'الوكيل عِمار يتحقق من المرفق…';
  if ('answers' in input || (drafting && !('cancel' in input) && !('back' in input) && !('text' in input && typeof input.text === 'string' && /^(?:كيف|وين|أين|من أنت)/.test(input.text)))) return 'الوكيل عِمار يتحقق من البيانات…';
  return 'الوكيل عِمار يفكر…';
}
