const inactiveTabText = "aria-[selected=false]:[&>span]:text-muted-foreground";

export const mawasimRequestTabTheme = {
  info: {
    base: `bg-teal-500/5 text-teal-800 hover:bg-teal-500/9 dark:text-teal-200 ${inactiveTabText}`,
    active: "bg-teal-500/12 ring-1 ring-teal-500/24 shadow-xs",
    panel:
      "[--card:color-mix(in_oklab,var(--background)_97%,var(--color-teal-500))]",
  },
  services: {
    base: `bg-sky-500/5 text-sky-800 hover:bg-sky-500/9 dark:text-sky-200 ${inactiveTabText}`,
    active: "bg-sky-500/12 ring-1 ring-sky-500/24 shadow-xs",
    panel:
      "[--card:color-mix(in_oklab,var(--background)_97%,var(--color-sky-500))]",
  },
  execution: {
    base: `bg-indigo-500/5 text-indigo-800 hover:bg-indigo-500/9 dark:text-indigo-200 ${inactiveTabText}`,
    active: "bg-indigo-500/12 ring-1 ring-indigo-500/24 shadow-xs",
    panel:
      "[--card:color-mix(in_oklab,var(--background)_97%,var(--color-indigo-500))] [&_.rounded-xl.border.bg-background]:bg-card",
  },
  settings: {
    base: `bg-violet-500/5 text-violet-800 hover:bg-violet-500/9 dark:text-violet-200 ${inactiveTabText}`,
    active: "bg-violet-500/12 ring-1 ring-violet-500/24 shadow-xs",
    panel:
      "[--card:color-mix(in_oklab,var(--background)_97%,var(--color-violet-500))]",
  },
};
