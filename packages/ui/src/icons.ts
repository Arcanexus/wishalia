/**
 * The icons both frontends draw (docs/branding.md, « Icons »): plain strokes on a 24 × 24 grid,
 * in the colour of the text, so that they follow every theme and mode. Each one says a single,
 * common thing; a button that shows one alone also carries its words as its name and in a tip.
 */
export const ICONS = {
  reload: ["M20 12a8 8 0 1 1-2.34-5.66", "M20 4v5h-5"],
  eye: ["M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z", "M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z"],
  share: [
    "M18 2a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
    "M6 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
    "M18 16a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
    "M8.6 13.5l6.8 4M15.4 6.5l-6.8 4",
  ],
  check: ["M5 12.5l4.5 4.5L19 7.5"],
  archive: ["M3 4h18v4H3z", "M5 8v11a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8", "M10 12h4"],
  restore: ["M9 14L4 9l5-5", "M4 9h10.5a5.5 5.5 0 0 1 0 11H11"],
  trash: ["M4 7h16", "M10 11v6M14 11v6", "M6 7l1 13h10l1-13", "M9 7V4h6v3"],
  pencil: ["M4 20h4L19 9a2.83 2.83 0 0 0-4-4L4 16v4z", "M13.5 6.5l4 4"],
  image: [
    "M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z",
    "M9 8a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z",
    "M20 15l-5-5L5 20",
  ],
  /** « Mes cadeaux »: what the person gives, in the guests' view. */
  heart: ["M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.2a4.3 4.3 0 0 1 7.5 2.6C19.5 15.4 12 20 12 20z"],
  gift: [
    "M4 11h16v9H4z",
    "M3 7h18v4H3z",
    "M12 7v13",
    "M12 7S10.5 3.5 8 3.5a1.75 1.75 0 0 0 0 3.5",
    "M12 7s1.5-3.5 4-3.5a1.75 1.75 0 0 1 0 3.5",
  ],
  /** Received: the gift above, opening (a gift that reached its owner), as on the items' badges. */
  giftOpen: [
    "M4.5 13v8h15v-8",
    "M12 14v7",
    "M2.5 11.5l18-5.2",
    "M11.5 8.9C10.5 5.5 8 4 6.3 5.2c-1.5 1.3 0 4.1 5.2 3.7",
    "M11.5 8.9C10.5 5.5 11.8 2.5 14 2.8c2 .5 1.8 4-2.5 6.1",
  ],
  list: ["M9 6h11M9 12h11M9 18h11", "M4.5 6h.01M4.5 12h.01M4.5 18h.01"],
  chevronRight: ["M9 5l7 7-7 7"],
  sun: [
    "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z",
    "M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4",
  ],
  moon: ["M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"],
  /** As the device: half light, half dark. */
  device: ["M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z", "M12 3v18", "M12 7h4M12 11h6M12 15h5"],
  palette: [
    "M12 3a9 9 0 0 0 0 18c1.1 0 2-.9 2-2 0-.5-.2-1-.5-1.3-.3-.4-.5-.8-.5-1.3 0-1.1.9-2 2-2h2.3A4.7 4.7 0 0 0 21 9.7C21 5.9 17 3 12 3z",
    "M7.5 12h.01M9.5 7.5h.01M14.5 7.5h.01",
  ],
  globe: [
    "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z",
    "M3 12h18",
    "M12 3c2.4 2.5 3.6 5.5 3.6 9s-1.2 6.5-3.6 9c-2.4-2.5-3.6-5.5-3.6-9S9.6 5.5 12 3z",
  ],
  user: ["M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8z", "M4.5 20.5a7.5 7.5 0 0 1 15 0"],
  signIn: ["M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4", "M10 16l4-4-4-4", "M14 12H4"],
  signOut: ["M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4", "M15 8l4 4-4 4", "M19 12H9"],
  settings: [
    "M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
    "M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z",
  ],
  copy: ["M9 9h11v11H9z", "M5 15H4V4h11v1"],
  /** A wish going from a list to another one (docs/move-copy.md). */
  moveTo: ["M3 4h8v16H3z", "M6 8h2M6 12h2M6 16h2", "M14 12h7", "M18 8.5l3.5 3.5-3.5 3.5"],
  /** Paste: a clipboard, what was copied comes out of it. */
  paste: [
    "M9 3h6v3H9z",
    "M15 4.5h3a1 1 0 0 1 1 1V20a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V5.5a1 1 0 0 1 1-1h3",
    "M9 12h6M9 16h4",
  ],
  /** A web address, or a link's easy-to-type address (docs/addresses.md): two links of a chain. */
  link: [
    "M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1",
    "M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1",
  ],
  plus: ["M12 5v14M5 12h14"],
  chevronLeft: ["M15 5l-7 7 7 7"],
  external: ["M14 4h6v6", "M20 4l-9 9", "M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"],
  close: ["M6 6l12 12M18 6L6 18"],
  warning: ["M12 3L2 20h20L12 3z", "M12 10v4", "M12 17h.01"],
  /** A series (docs/series.md): volumes side by side on a shelf, the last one leaning. */
  series: ["M4 4h4v16H4z", "M10 4h4v16h-4z", "M15.5 5.2l3.8-1 3.2 15.4-3.8 1z", "M2 20h20"],
  /** Out of the series: an arrow leaving its box. */
  takeOut: ["M14 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h9", "M12 12h9", "M17.5 8.5L21 12l-3.5 3.5"],
  /** Undo a series: the volumes apart again. */
  ungroup: ["M4 4h6v6H4z", "M14 4h6v6h-6z", "M4 14h6v6H4z", "M14 14h6v6h-6z"],
  /** Put wishes of the list into a series. */
  gather: ["M4 6h9M4 12h9M4 18h9", "M17 9l3 3-3 3", "M13 12h7"],
  /** Changes on their way to the server (docs/management-app.md, « Saved in the background »). */
  cloudUp: ["M7 18a4.5 4.5 0 0 1-.6-8.96A6 6 0 0 1 18 9.5a4 4 0 0 1-1 8.5", "M12 20v-8", "M9 15l3-3 3 3"],
  /** Changes waiting: no network, or the server does not answer. */
  cloudOff: ["M7 18a4.5 4.5 0 0 1-.6-8.96A6 6 0 0 1 18 9.5a4 4 0 0 1-1 8.5H7z", "M3 3l18 18"],
  /** Help: a question mark in a circle (the user guide, at the foot of the pages). */
  help: [
    "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z",
    "M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6",
    "M12 17h.01",
  ],
  /** More actions: three dots, the « ⋯ » of a card. */
  more: [
    "M5 11a1 1 0 1 0 0 2 1 1 0 1 0 0-2z",
    "M12 11a1 1 0 1 0 0 2 1 1 0 1 0 0-2z",
    "M19 11a1 1 0 1 0 0 2 1 1 0 1 0 0-2z",
  ],
  /** Put the wishes in order: arrows to the four sides. */
  move: ["M12 3v18M3 12h18", "M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3"],
  search: ["M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14z", "M20 20l-4-4"],
  /** Scan a barcode with the camera. */
  barcode: ["M4 7v10M7 7v10M10 7v10M14 7v10M17 7v10M20 7v10", "M2 4h3M19 4h3M2 20h3M19 20h3"],
  qr: ["M4 4h6v6H4z", "M14 4h6v6h-6z", "M4 14h6v6H4z", "M14 14h2v2h-2zM18 14h2v2M14 18v2h2M18 18h2v2h-2z"],
  /** Send with the phone's share menu (SMS, messages, e-mail). */
  send: ["M12 3v12", "M7 8l5-5 5 5", "M5 13v6a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-6"],
  calendar: ["M4 6h16v14H4z", "M4 10h16", "M8 3v4M16 3v4"],
  /** Sort by price: the cheapest first. */
  sort: ["M7 4v16", "M4 17l3 3 3-3", "M14 7h6M14 12h4M14 17h2"],
  print: ["M7 9V3h10v6", "M6 18H4v-8h16v8h-2", "M7 14h10v7H7z"],
  download: ["M12 4v11", "M7 10l5 5 5-5", "M5 20h14"],
  /** Several copies of the same gift. */
  copies: ["M8 8h12v12H8z", "M4 16V4h12"],
  minus: ["M5 12h14"],
  up: ["M6 15l6-6 6 6"],
  down: ["M6 9l6 6 6-6"],
  /** The people of a shared event: two heads side by side. */
  people: [
    "M9 5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z",
    "M2.5 20a6.5 6.5 0 0 1 13 0",
    "M16 5.3a3.5 3.5 0 0 1 0 6.4",
    "M18 14.2a6.5 6.5 0 0 1 3.5 5.8",
  ],
  /** Invite someone in: a person and a plus. */
  invite: ["M10 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8z", "M3 20.5a7 7 0 0 1 12.5-4.3", "M19 14v6M16 17h6"],
  /** When something happens by itself: a clock. */
  clock: ["M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z", "M12 7v5l3 2"],
  /** A list whose event is over: a snowflake, it no longer changes (docs/frozen-lists.md). */
  frozen: [
    "M12 2.5v19M3.8 7.2l16.4 9.6M20.2 7.2L3.8 16.8",
    "M9.5 4.5L12 7l2.5-2.5M9.5 19.5L12 17l2.5 2.5",
    "M4 11l3.4-.9-.9-3.4M20 13l-3.4.9.9 3.4M20 11l-3.4-.9.9-3.4M4 13l3.4.9-.9 3.4",
  ],
  /** Private: a padlock. */
  lock: [
    "M6 11h12a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1z",
    "M8 11V7a4 4 0 0 1 8 0v4",
  ],
  /** Leave an event: an arrow going out through a door. */
  leave: ["M10 4H6a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h4", "M15 8l4 4-4 4", "M19 12H9"],
  /** Take a list out of its event: the link, crossed out. */
  unlink: [
    "M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1",
    "M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1",
    "M4 4l16 16",
  ],
} as const;

export type IconName = keyof typeof ICONS;
