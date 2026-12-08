const arabicNumber = new Intl.NumberFormat("ar-SA", { useGrouping: false });

export function RuntimeActorLabel({ name, id }: { name?: string; id?: number }) {
  if (id === undefined) return <span className="text-muted-foreground">—</span>;
  return (
    <span className="inline-flex min-w-0 max-w-full flex-wrap items-baseline gap-x-1 break-words">
      {name && <bdi>{name}</bdi>}
      <bdi className={name ? "text-muted-foreground tabular-nums" : "tabular-nums"}>{name ? "(" : ""}#{arabicNumber.format(id)}{name ? ")" : ""}</bdi>
    </span>
  );
}
