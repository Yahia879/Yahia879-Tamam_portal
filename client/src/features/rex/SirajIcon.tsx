// Ionicons code points from the same build bundled in the mobile app.
const glyphs = {
  chat: 0xf213,
  sparkle: 0xf58d,
  clipboard: 0xf248,
  addCircle: 0xf105,
  time: 0xf5de,
  calendar: 0xf1d6,
  back: 0xf133,
  add: 0xf103,
  close: 0xf24a,
  stop: 0xf59f,
  mic: 0xf45e,
  send: 0xf565,
  search: 0xf563,
  more: 0xf2ce,
  history: 0xf218,
  expand: 0xf2e1,
  contract: 0xf28a,
  edit: 0xf293,
  trash: 0xf5f6,
  open: 0xf488,
  attach: 0xf152,
};

export function SirajIcon({ name }: { name: keyof typeof glyphs }) {
  return <span className="siraj-icon" aria-hidden="true">{String.fromCodePoint(glyphs[name])}</span>;
}
