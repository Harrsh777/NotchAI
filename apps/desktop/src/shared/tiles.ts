/** Home-screen tiles the user can reorder, remove and bring back. Keys match the tool keys in the notch registry. */
export interface TileLayout {
  /** Tile keys in the order they are shown. Tiles not listed follow in their default order. */
  order: string[];
  /** Tiles the user removed from the home screen. */
  hidden: string[];
}

export const TILE_CATALOG: { key: string; name: string }[] = [
  { key: "teleprompter", name: "Teleprompter" },
  { key: "weather", name: "Weather" },
  { key: "pet", name: "Your pet" },
  { key: "textgrab", name: "Grab text" },
  { key: "reminders", name: "Reminders" },
  { key: "timer", name: "Timer" },
  { key: "color", name: "Color picker" },
  { key: "media", name: "Now playing" },
  { key: "clipboard", name: "Clipboard" },
  { key: "coffee", name: "Coffee · keep awake" },
  { key: "notes", name: "Notes" },
  { key: "shot", name: "Screenshot" },
  { key: "phone", name: "Phone link" },
  { key: "calc", name: "Calculator" },
  { key: "voice", name: "Voice memos" },
  { key: "qr", name: "QR code" },
  { key: "search", name: "Search files" },
  { key: "clock", name: "Clock" },
  { key: "space", name: "Notch Space" },
  { key: "todo", name: "To-do" },
  { key: "wallpaper", name: "Wallpaper" },
  { key: "sysmon", name: "System" },
  { key: "record", name: "Record" },
  { key: "build", name: "Build a tile" },
  { key: "meeting", name: "Meeting · live answers" },
  { key: "attention", name: "Needs attention · emails and notifications" },
  { key: "vault", name: "Vault · private space" },
  { key: "keysound", name: "Keyboard Sound · typewriter" },
  { key: "links", name: "Links · saved websites" },
  { key: "convert", name: "Convert · currency and units" },
  { key: "screentime", name: "Screen time · apps and tabs" },
  { key: "mirror", name: "Mirror" },
  { key: "luma", name: "Ask Luma" },
  { key: "drop", name: "NotchDrop" },
];

export const sanitizeTiles = (t: Partial<TileLayout> | undefined): TileLayout => ({
  order: Array.isArray(t?.order) ? t!.order.filter((k) => typeof k === "string") : [],
  hidden: Array.isArray(t?.hidden) ? t!.hidden.filter((k) => typeof k === "string") : [],
});
