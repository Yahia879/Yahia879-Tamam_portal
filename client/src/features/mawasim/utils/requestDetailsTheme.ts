export const mawasimRequestTabTheme = {
  info: {
    base: "bg-teal-500/10 text-teal-800 hover:bg-teal-500/15 dark:text-teal-200",
    active: "bg-teal-500/20 ring-1 ring-teal-500/35 shadow-xs",
    panel:
      "[--card:color-mix(in_oklab,var(--background)_93%,var(--color-teal-500))]",
  },
  services: {
    base: "bg-sky-500/10 text-sky-800 hover:bg-sky-500/15 dark:text-sky-200",
    active: "bg-sky-500/20 ring-1 ring-sky-500/35 shadow-xs",
    panel:
      "[--card:color-mix(in_oklab,var(--background)_93%,var(--color-sky-500))]",
  },
  execution: {
    base: "bg-indigo-500/10 text-indigo-800 hover:bg-indigo-500/15 dark:text-indigo-200",
    active: "bg-indigo-500/20 ring-1 ring-indigo-500/35 shadow-xs",
    panel:
      "[--card:color-mix(in_oklab,var(--background)_93%,var(--color-indigo-500))] [&_.rounded-xl.border.bg-background]:bg-card",
  },
  settings: {
    base: "bg-violet-500/10 text-violet-800 hover:bg-violet-500/15 dark:text-violet-200",
    active: "bg-violet-500/20 ring-1 ring-violet-500/35 shadow-xs",
    panel:
      "[--card:color-mix(in_oklab,var(--background)_93%,var(--color-violet-500))]",
  },
};
