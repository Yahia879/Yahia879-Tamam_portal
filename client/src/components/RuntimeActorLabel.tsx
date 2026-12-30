import { User } from "lucide-react";

const arabicNumber = new Intl.NumberFormat("ar-SA", { useGrouping: false });

export function RuntimeActorLabel({ name, id }: { name?: string; id?: number }) {
  if (id === undefined) {
    return <span className="text-muted-foreground/60">—</span>;
  }

  return (
    <span className="inline-flex min-w-0 max-w-full flex-wrap items-center gap-1.5 break-words align-middle">
      <span
        className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary ring-1 ring-primary/20"
        aria-hidden="true"
      >
        <User className="size-3" />
      </span>
      {name && (
        <bdi className="truncate font-medium text-foreground">{name}</bdi>
      )}
      <bdi
        dir="ltr"
        className="inline-flex items-center rounded-md bg-muted/80 px-1.5 py-0.5 font-mono text-[11px] font-medium text-muted-foreground tabular-nums ring-1 ring-border/60"
      >
        #{arabicNumber.format(id)}
      </bdi>
    </span>
  );
}
