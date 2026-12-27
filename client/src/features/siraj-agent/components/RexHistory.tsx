import { useState } from "react";
import { Button } from "@/components/ui/button";
import { groupHistory, timeFormat, type Conversation } from "../utils/historyModel";
import { SirajIcon } from "./SirajIcon";

export function RexHistory<T>({ history, active, hasMore, loadingMore, onOpen, onNew, onRename, onDelete, onLoadMore }: {
  history: Conversation<T>[];
  active?: string;
  hasMore?: boolean;
  loadingMore?: boolean;
  onOpen: (item: Conversation<T>) => void;
  onNew: () => void;
  onRename: (id: string, name: string) => void;
  onDelete: (id: string) => void;
  onLoadMore?: () => void;
}) {
  const [query, setQuery] = useState("");
  const [actions, setActions] = useState<string>();
  const [edit, setEdit] = useState<{ id: string; title: string }>();
  const [remove, setRemove] = useState<string>();
  const groups = groupHistory(history, query);

  function toggleActions(id: string) {
    setActions(value => value === id ? undefined : id);
    setEdit(undefined);
    setRemove(undefined);
  }

  return (
    <section aria-labelledby="siraj-history-heading" className="siraj-history">
      <div className="siraj-history-header">
        <div className="siraj-history-heading">
          <span className="siraj-mark"><SirajIcon name="history" /></span>
          <h3 id="siraj-history-heading">سجل المحادثات</h3>
        </div>
        {history.length > 0 && (
          <div className="siraj-search">
            <SirajIcon name="search" />
            <input type="search" value={query} onChange={event => setQuery(event.target.value)}
              aria-label="ابحث في المحادثات" placeholder="ابحث في محادثاتك" />
          </div>
        )}
      </div>

      <div className="siraj-history-list siraj-scroll">
        {!groups.length && (
          <div className="siraj-history-empty">
            <span className="siraj-shortcut-icon"><SirajIcon name={history.length ? "search" : "chat"} /></span>
            <h4>{history.length ? "ما لقينا محادثات مطابقة" : "ما عندك محادثات بعد"}</h4>
            {history.length
              ? <Button type="button" variant="outline" className="siraj-outline" onClick={() => setQuery("")}>مسح البحث</Button>
              : <Button type="button" className="siraj-primary" onClick={onNew}><SirajIcon name="add" /> ابدأ محادثة</Button>}
          </div>
        )}
        {groups.map(({ date, conversations }) => (
          <section key={date} className="siraj-history-group" aria-label={date}>
            <h4>{date}</h4>
            {conversations.map(item => (
              <article key={item.id} className="siraj-history-card" data-current={active === item.id}>
                <div className="siraj-history-row">
                  <button className="siraj-history-link" type="button" onClick={() => onOpen(item)}
                    aria-current={active === item.id ? "true" : undefined} title={item.title}>
                    <span className="siraj-shortcut-icon"><SirajIcon name="chat" /></span>
                    <span className="siraj-history-copy">
                      <strong>{item.title}</strong>
                      <span>{item.entries.at(-1)?.text || "محادثة مع الوكيل سِراج"}</span>
                    </span>
                    {item.updatedAt > 0 && <time dateTime={new Date(item.updatedAt).toISOString()}>{timeFormat.format(item.updatedAt)}</time>}
                  </button>
                  <button type="button" className="siraj-icon-button" aria-label={`خيارات محادثة ${item.title}`}
                    aria-expanded={actions === item.id} onClick={() => toggleActions(item.id)}><SirajIcon name="more" /></button>
                </div>
                {actions === item.id && (
                  <div className="siraj-history-actions">
                    {edit?.id === item.id ? (
                      <form onSubmit={event => {
                        event.preventDefault();
                        if (!edit.title.trim()) return;
                        onRename(item.id, edit.title);
                        toggleActions(item.id);
                      }}>
                        <input autoFocus aria-label="اسم المحادثة" maxLength={64} value={edit.title}
                          onChange={event => setEdit({ ...edit, title: event.target.value })} />
                        <Button type="submit" size="sm" className="siraj-primary" disabled={!edit.title.trim()}>حفظ</Button>
                        <Button type="button" variant="ghost" size="sm" onClick={() => setEdit(undefined)}>إلغاء</Button>
                      </form>
                    ) : remove === item.id ? (
                      <>
                        <p>حذف هذه المحادثة من السجل؟</p>
                        <Button size="sm" variant="destructive" onClick={() => { onDelete(item.id); toggleActions(item.id); }}>حذف المحادثة</Button>
                        <Button size="sm" variant="ghost" onClick={() => setRemove(undefined)}>إلغاء</Button>
                      </>
                    ) : (
                      <>
                        <Button size="sm" variant="ghost" onClick={() => setEdit({ id: item.id, title: item.title })}><SirajIcon name="edit" /> إعادة تسمية</Button>
                        <Button size="sm" variant="ghost" className="siraj-danger" onClick={() => setRemove(item.id)}><SirajIcon name="trash" /> حذف</Button>
                      </>
                    )}
                  </div>
                )}
              </article>
            ))}
          </section>
        ))}
        {hasMore && onLoadMore && (
          <div className="siraj-load-more">
            <Button type="button" variant="outline" className="siraj-outline" disabled={loadingMore} onClick={onLoadMore}>
              {loadingMore ? "جاري التحميل…" : "عرض المزيد"}
            </Button>
          </div>
        )}
      </div>
    </section>
  );
}
