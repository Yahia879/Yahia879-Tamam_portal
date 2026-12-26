import { useState } from 'react';
import { ChevronLeft, History, MessageCircle, MoreHorizontal, Plus, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { groupHistory, timeFormat, type Conversation } from './historyModel';

export function RexHistory<T>({ history, active, onOpen, onNew, onRename, onDelete }: {
  history: Conversation<T>[];
  active?: string;
  onOpen: (item: Conversation<T>) => void;
  onNew: () => void;
  onRename: (id: string, name: string) => void;
  onDelete: (id: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [actions, setActions] = useState<string>();
  const [edit, setEdit] = useState<{ id: string; title: string }>();
  const [remove, setRemove] = useState<string>();
  const groups = groupHistory(history, query);
  return (
    <section dir="rtl" aria-label="سجل محادثات الوكيل سِراج" className="flex min-h-0 flex-1 flex-col gap-3 motion-safe:animate-in motion-safe:fade-in-0">
      <div className="flex items-center gap-3 rounded-2xl bg-emerald-950 px-4 py-3.5 text-white">
        <div className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-white/10 text-amber-200"><History size={21} /></div>
        <h3 className="text-base font-bold">سجل محادثات الوكيل سِراج</h3>
      </div>
      {history.length > 0 && <label className="flex min-h-11 items-center gap-2 rounded-xl border bg-background px-3 focus-within:ring-2 focus-within:ring-emerald-600">
        <Search size={17} className="shrink-0 text-muted-foreground" />
        <input type="search" value={query} onChange={event => setQuery(event.target.value)} aria-label="ابحث في المحادثات"
          placeholder="ابحث في المحادثات" className="min-w-0 flex-1 bg-transparent text-base outline-none" />
      </label>}
      <div className="min-h-[min(46dvh,21rem)] flex-1 overflow-y-auto overscroll-contain ps-0.5 pe-1">
        {!groups.length && <div className="mx-auto flex min-h-56 max-w-xs flex-col items-center justify-center gap-2 px-3 text-center">
          <div className="mb-2 flex size-14 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200">
            {history.length ? <Search size={24} /> : <MessageCircle size={24} />}
          </div>
          <h4 className="font-bold">{history.length ? 'ما لقينا محادثات مطابقة' : 'ما عندك محادثات بعد'}</h4>
          {history.length ? <Button variant="ghost" onClick={() => setQuery('')}>مسح البحث</Button>
            : <Button size="sm" variant="outline" onClick={onNew}><Plus /> ابدأ محادثة</Button>}
        </div>}
        {groups.map(({ date, conversations }) => <div key={date} className="mb-4 space-y-2">
          <h4 className="px-1 text-xs font-semibold text-muted-foreground">{date}</h4>
          {conversations.map(item => <article key={item.id} className={`overflow-hidden rounded-xl border bg-card ${active === item.id ? 'border-emerald-500/70' : ''}`}>
            <div className="flex items-center gap-1 p-1.5">
              <button type="button" className="flex min-h-16 min-w-0 flex-1 items-center gap-2.5 rounded-lg p-2 text-start hover:bg-muted focus-visible:outline-emerald-600" onClick={() => onOpen(item)}>
                <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200"><MessageCircle size={17} /></span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold">{item.title}</span>
                  <span className="mt-0.5 block truncate text-xs text-muted-foreground">{item.entries.at(-1)?.text || 'محادثة مع الوكيل سِراج'}</span>
                </span>
                {item.updatedAt > 0 && <time className="shrink-0 text-xs text-muted-foreground" dateTime={new Date(item.updatedAt).toISOString()}>{timeFormat.format(item.updatedAt)}</time>}
                <ChevronLeft size={14} className="hidden shrink-0 text-muted-foreground sm:block" />
              </button>
              <Button size="icon-sm" variant="ghost" aria-label={`خيارات محادثة ${item.title}`} aria-expanded={actions === item.id}
                onClick={() => { setActions(value => value === item.id ? undefined : item.id); setEdit(undefined); setRemove(undefined); }}><MoreHorizontal size={18} /></Button>
            </div>
            {actions === item.id && <div className="flex flex-wrap items-center gap-2 border-t bg-muted/40 p-2">
              {edit?.id === item.id ? <form className="flex w-full flex-wrap items-center gap-2" onSubmit={event => {
                event.preventDefault(); if (!edit.title.trim()) return;
                onRename(item.id, edit.title); setEdit(undefined); setActions(undefined);
              }}>
                <input autoFocus aria-label="اسم المحادثة" maxLength={64} value={edit.title} onChange={event => setEdit({ ...edit, title: event.target.value })}
                  className="min-h-9 min-w-28 flex-1 rounded-md border bg-background px-2 text-base" />
                <Button type="submit" size="sm" disabled={!edit.title.trim()}>حفظ</Button>
                <Button type="button" variant="ghost" size="sm" onClick={() => setEdit(undefined)}>إلغاء</Button>
              </form> : remove === item.id ? <>
                <span className="flex-1 text-sm">حذف هذه المحادثة من السجل؟</span>
                <Button size="sm" variant="destructive" onClick={() => { onDelete(item.id); setRemove(undefined); setActions(undefined); }}>حذف المحادثة</Button>
                <Button size="sm" variant="ghost" onClick={() => setRemove(undefined)}>إلغاء</Button>
              </> : <>
                <Button size="sm" variant="ghost" onClick={() => setEdit({ id: item.id, title: item.title })}>إعادة تسمية</Button>
                <Button size="sm" variant="ghost" className="text-destructive" onClick={() => setRemove(item.id)}>حذف</Button>
              </>}
            </div>}
          </article>)}
        </div>)}
      </div>
    </section>
  );
}
