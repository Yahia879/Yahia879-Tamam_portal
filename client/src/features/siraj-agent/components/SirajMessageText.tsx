import { useId, useState } from "react";

const MAX_COLLAPSED_CHARS = 320;
const MAX_COLLAPSED_LINES = 8;

export function SirajMessageText({ text }: { text: string }) {
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const isLong = text.length > MAX_COLLAPSED_CHARS || text.split("\n").length > MAX_COLLAPSED_LINES;

  return (
    <>
      <p id={id} className="siraj-message-text" data-collapsed={isLong && !expanded}>{text}</p>
      {isLong && (
        <button
          type="button"
          className="siraj-expand-toggle"
          aria-expanded={expanded}
          aria-controls={id}
          onClick={() => setExpanded(value => !value)}
        >
          {expanded ? "عرض أقل" : "عرض أكثر"}
        </button>
      )}
    </>
  );
}
