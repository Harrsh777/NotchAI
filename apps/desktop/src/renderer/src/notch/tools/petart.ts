/** Pet artwork (ported from the V4 prototype). Static SVG built from constants only: safe to inject. */
export interface PetInfo {
  name: string;
  c?: [string, string];
  pro?: boolean;
}
export const PETS: Record<string, PetInfo> = {
  bot: { name: "Bolt" },
  luma: { name: "Luma", c: ["#a3ccff", "#3d6ff2"] },
  mochi: { name: "Mochi", c: ["#ffd3e0", "#f27aa0"] },
  pip: { name: "Pip", c: ["#c9f8de", "#33b07a"] },
  nova: { name: "Nova", pro: true },
  byte: { name: "Byte", pro: true },
  ember: { name: "Ember", pro: true },
};
/** [key, label, level it unlocks at] */
export const ACCS: [string, string, number][] = [
  ["none", "None", 1],
  ["bow", "Bow", 2],
  ["glasses", "Glasses", 3],
  ["headphones", "Headphones", 4],
  ["crown", "Crown", 5],
];
export const need = (level: number) => 50 + (level - 1) * 25;

let counter = 0;
export function petSVG(kind: string, acc = "none"): string {
  const id = "pg" + ++counter;
  const P = PETS[kind] || PETS.luma;
  const BODY = "M14 72C14 38 30 16 50 16S86 38 86 72c0 12-8 18-20 18H34C22 90 14 84 14 72Z";
  const eyes = (dark: boolean) =>
    `<g class="eyes-o">${dark ? "" : '<ellipse cx="38" cy="55" rx="7.5" ry="9" fill="#fff"/><ellipse cx="62" cy="55" rx="7.5" ry="9" fill="#fff"/>'}<g class="pupils"><ellipse cx="38" cy="56" rx="${dark ? 4.8 : 4.4}" ry="${dark ? 6 : 4.8}" fill="#1b1f2e"/><ellipse cx="62" cy="56" rx="${dark ? 4.8 : 4.4}" ry="${dark ? 6 : 4.8}" fill="#1b1f2e"/><circle cx="39.8" cy="53.4" r="1.8" fill="#fff"/><circle cx="63.8" cy="53.4" r="1.8" fill="#fff"/></g></g><g class="eyes-h"><path d="M31 57q7-8 14 0M55 57q7-8 14 0" stroke="#1b1f2e" stroke-width="3.2" fill="none" stroke-linecap="round"/></g>`;
  const face = (ck = "#ff7aa8") =>
    `<ellipse cx="27" cy="67" rx="5" ry="3" fill="${ck}" opacity=".55"/><ellipse cx="73" cy="67" rx="5" ry="3" fill="${ck}" opacity=".55"/><path d="M45.5 66.5q4.5 4.5 9 0" stroke="#1b1f2e" stroke-width="2.6" fill="none" stroke-linecap="round"/>`;
  let defs = "";
  let body = "";
  if (kind === "bot") {
    // Clean, flat little robot: soft white body, dark visor with two pill eyes, tiny feet and arms.
    defs = `<linearGradient id="${id}a" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#e4e2da"/></linearGradient>`;
    body = `<ellipse cx="50" cy="94" rx="24" ry="3.2" fill="#000" opacity=".18"/>
     <rect x="31" y="84" width="14" height="9" rx="4.5" fill="#c5c8d0"/><rect x="55" y="84" width="14" height="9" rx="4.5" fill="#c5c8d0"/>
     <rect x="8" y="50" width="12" height="24" rx="6" fill="#efede6"/><rect x="80" y="50" width="12" height="24" rx="6" fill="#efede6"/>
     <rect x="16" y="14" width="68" height="74" rx="26" fill="url(#${id}a)"/>
     <path d="M26 30q4-10 16-12" stroke="#fff" stroke-width="3.4" fill="none" stroke-linecap="round" opacity=".9"/>
     <rect x="24" y="30" width="52" height="40" rx="17" fill="#0c0d11"/>
     <g class="eyes-o"><g class="pupils"><rect x="35" y="41" width="9" height="15" rx="4.5" fill="#fff"/><rect x="56" y="41" width="9" height="15" rx="4.5" fill="#fff"/></g></g>
     <g class="eyes-h"><path d="M34 54q5.5-9 11 0M55 54q5.5-9 11 0" stroke="#fff" stroke-width="3.4" fill="none" stroke-linecap="round"/></g>
     <circle cx="31" cy="62" r="2.6" fill="#ff9ab0" opacity=".55"/><circle cx="69" cy="62" r="2.6" fill="#ff9ab0" opacity=".55"/>
     <rect x="42" y="77" width="16" height="3.4" rx="1.7" fill="#c9ccd4"/>`;
  } else if (kind === "byte") {
    defs = `<linearGradient id="${id}a" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f3f5f9"/><stop offset="1" stop-color="#97a1b3"/></linearGradient><filter id="${id}f" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="1.8"/></filter><clipPath id="${id}v"><rect x="22" y="40" width="56" height="28" rx="12"/></clipPath>`;
    body = `<line x1="50" y1="21" x2="50" y2="9" stroke="#97a1b3" stroke-width="2.5"/><circle class="led" cx="50" cy="7.5" r="3.6" fill="#ff4d6d"/><rect x="7" y="46" width="9" height="18" rx="3.5" fill="#7d8698"/><rect x="84" y="46" width="9" height="18" rx="3.5" fill="#7d8698"/><rect x="14" y="20" width="72" height="68" rx="20" fill="url(#${id}a)"/><rect x="22" y="40" width="56" height="28" rx="12" fill="#0b0f19"/>
     <g clip-path="url(#${id}v)"><rect class="scan" x="22" y="40" width="56" height="3" fill="#5ff5ff" opacity=".22"/></g>
     <g class="eyes-o"><g class="pupils"><rect x="30" y="46" width="12" height="15" rx="5" fill="#5ff5ff" filter="url(#${id}f)" opacity=".9"/><rect x="58" y="46" width="12" height="15" rx="5" fill="#5ff5ff" filter="url(#${id}f)" opacity=".9"/><rect x="32" y="48" width="8" height="11" rx="3.5" fill="#c8fcff"/><rect x="60" y="48" width="8" height="11" rx="3.5" fill="#c8fcff"/></g></g>
     <g class="eyes-h"><path d="M31 57q5-7 10 0M59 57q5-7 10 0" stroke="#5ff5ff" stroke-width="3" fill="none" stroke-linecap="round"/></g><rect x="42" y="75" width="16" height="3" rx="1.5" fill="#5b6475"/><circle cx="25" cy="78" r="2.4" fill="#ff9ab8" opacity=".7"/><circle cx="75" cy="78" r="2.4" fill="#ff9ab8" opacity=".7"/>`;
  } else if (kind === "ember") {
    const F = "M50 8C56 24 80 34 80 62C80 80 67 90 50 90S20 80 20 62C20 46 32 40 36 26C42 36 46 30 50 8Z";
    defs = `<linearGradient id="${id}a" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffe27a"/><stop offset=".45" stop-color="#ff8a3d"/><stop offset="1" stop-color="#e8366f"/></linearGradient><filter id="${id}f" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="5"/></filter>`;
    body =
      `<path class="flick" d="${F}" fill="#ff7a3d" filter="url(#${id}f)" opacity=".75"/><g class="flick"><path d="${F}" fill="url(#${id}a)"/><path d="M50 40C54 50 66 56 66 70C66 80 59 86 50 86S34 80 34 70C34 60 44 56 50 40Z" fill="#ffe9a8" opacity=".5"/></g>
     ${[0, 1, 2, 3].map((i) => `<circle class="spark s${i}" cx="${28 + i * 14}" cy="${30 + (i % 2) * 6}" r="${1.4 + (i % 2)}" fill="#ffd27a"/>`).join("")}` +
      eyes(true) +
      face("#ff3d6e");
  } else if (kind === "nova") {
    defs = `<radialGradient id="${id}a" cx=".35" cy=".3" r=".9"><stop offset="0" stop-color="#8d7bff"/><stop offset=".55" stop-color="#3a2a9a"/><stop offset="1" stop-color="#12103d"/></radialGradient><clipPath id="${id}c"><path d="${BODY}"/></clipPath><filter id="${id}f" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="2.2"/></filter>`;
    const stars = [[28, 34], [66, 28], [76, 44], [22, 50], [58, 82], [36, 82], [46, 26], [80, 70], [20, 74]]
      .map(([x, y], i) => `<circle class="star" style="animation-delay:${-i * 0.37}s" cx="${x}" cy="${y}" r="${i % 3 ? 0.9 : 1.5}" fill="#fff"/>`)
      .join("");
    body =
      `<ellipse class="halo" cx="50" cy="9" rx="18" ry="4.5" fill="none" stroke="#7ff0ff" stroke-width="2.4" filter="url(#${id}f)"/><ellipse class="halo" cx="50" cy="9" rx="18" ry="4.5" fill="none" stroke="#d2fcff" stroke-width="1.2"/>
     <path d="${BODY}" fill="url(#${id}a)"/><g clip-path="url(#${id}c)">${stars}<ellipse cx="50" cy="97" rx="40" ry="12" fill="#7ff0ff" opacity=".2"/></g><path d="${BODY}" fill="none" stroke="#7ff0ff" stroke-opacity=".55" stroke-width="1.5"/>` +
      eyes(false) +
      face("#ff8fd8");
  } else {
    const c = P.c ?? PETS.luma.c!;
    defs = `<linearGradient id="${id}a" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c[0]}"/><stop offset="1" stop-color="${c[1]}"/></linearGradient>`;
    let top = "";
    if (kind === "luma") top = `<line x1="50" y1="18" x2="50" y2="8" stroke="${c[1]}" stroke-width="2.6" stroke-linecap="round"/><circle cx="50" cy="7" r="4.2" fill="${c[0]}"/>`;
    if (kind === "mochi") top = `<path d="M24 36L22 13 41 24Z" fill="${c[1]}"/><path d="M76 36L78 13 59 24Z" fill="${c[1]}"/><path d="M26 30L25.5 19 34 25Z" fill="#fff" opacity=".6"/><path d="M74 30L74.5 19 66 25Z" fill="#fff" opacity=".6"/>`;
    if (kind === "pip") top = `<path d="M50 17C50 12 51 9 53 6" stroke="#2f8f5f" stroke-width="2.6" fill="none" stroke-linecap="round"/><path d="M53 7C58 1 67 2 68 6C63 10 57 10 53 7Z" fill="#5fd99a"/><path d="M52 9C47 4 40 5 39 9C43 12 49 12 52 9Z" fill="#86eab8"/>`;
    body = top + `<path d="${BODY}" fill="url(#${id}a)"/><ellipse cx="35" cy="30" rx="9" ry="5" fill="#fff" opacity=".35" transform="rotate(-28 35 30)"/>` + eyes(false) + face();
  }
  const A: Record<string, string> = {
    bow: `<g transform="translate(71 25) rotate(15)"><path d="M0 0L-11-7v14zM0 0l11-7v14z" fill="#ff6b9a"/><circle r="3.4" fill="#ff9bbb"/></g>`,
    glasses: `<g fill="rgba(255,255,255,.14)" stroke="#15161c" stroke-width="2.6"><circle cx="38" cy="55" r="11"/><circle cx="62" cy="55" r="11"/></g><path d="M49 54h2" stroke="#15161c" stroke-width="2.6"/>`,
    headphones: `<path d="M16 56C16 18 84 18 84 56" fill="none" stroke="#2b2f3a" stroke-width="6" stroke-linecap="round"/><rect x="8" y="47" width="12" height="20" rx="5" style="fill:var(--accent)"/><rect x="80" y="47" width="12" height="20" rx="5" style="fill:var(--accent)"/>`,
    crown: `<path d="M34 21L36 5l8 8 6-10 6 10 8-8 2 16z" fill="#ffcf4a" stroke="#e0a91c" stroke-width="1" stroke-linejoin="round"/><circle cx="50" cy="14" r="2.2" fill="#ff4d6d"/>`,
  };
  return `<svg class="pet pet-${kind}" viewBox="0 0 100 100" aria-hidden="true"><defs>${defs}</defs><g class="bob">${body}${A[acc] ?? ""}</g></svg>`;
}
