import { useMemo, useState } from "react";
import "../../styles/tiles-productivity.css";
import { Copy, Link2, Pin, X } from "lucide-react";
import { EmptyState, ToolActions, useLocal, type ToolDef } from "../kit";
import { uid } from "../../lib/hooks";

interface Link {
  id: string;
  url: string;
  title: string;
  pin: boolean;
  /** Times opened, so the daily-use ones float up. */
  n: number;
  at: number;
}

const useLinks = () => useLocal<Link[]>("links", []);

/** Accepts "example.com/a" or full URLs; returns a normalized https URL, or null when it isn't a web link. */
export function normalizeUrl(raw: string): string | null {
  const s = raw.trim();
  if (!s || /\s/.test(s)) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(s) || /^mailto:/i.test(s) ? s : `https://${s}`;
  try {
    const u = new URL(withScheme);
    if (u.protocol === "http:") u.protocol = "https:";
    if (u.protocol === "mailto:") return u.toString();
    if (u.protocol !== "https:" || !u.hostname.includes(".")) return null;
    return u.toString();
  } catch {
    return null;
  }
}

const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
};

const sorted = (list: Link[]) => [...list].sort((a, b) => Number(b.pin) - Number(a.pin) || b.n - a.n || b.at - a.at);

function LinksFace() {
  const [links] = useLinks();
  const top = sorted(links).slice(0, 2);
  return (
    <div className="ring-row">
      <div className="ring-t">
        <b>Links</b>
        <span>{top.length ? top.map((l) => l.title).join(" · ") : "Save your sites"}</span>
      </div>
    </div>
  );
}

function LinksView() {
  const [links, setLinks] = useLinks();
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [q, setQ] = useState("");
  const [err, setErr] = useState("");
  const [copied, setCopied] = useState("");

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const all = sorted(links);
    return needle ? all.filter((l) => l.title.toLowerCase().includes(needle) || l.url.toLowerCase().includes(needle)) : all;
  }, [links, q]);

  const add = () => {
    const u = normalizeUrl(url);
    if (!u) return setErr("Enter a valid web address, like example.com");
    if (links.some((l) => l.url === u)) return setErr("Already saved");
    setLinks((p) => [{ id: uid(), url: u, title: (title.trim() || hostOf(u)).slice(0, 80), pin: false, n: 0, at: Date.now() }, ...p].slice(0, 300));
    setUrl("");
    setTitle("");
    setErr("");
  };

  const open = (l: Link) => {
    void window.notch.system.openExternal(l.url);
    setLinks((p) => p.map((x) => (x.id === l.id ? { ...x, n: x.n + 1 } : x)));
  };

  const copy = (l: Link) => {
    void navigator.clipboard.writeText(l.url).then(() => {
      setCopied(l.id);
      setTimeout(() => setCopied(""), 1200);
    });
  };

  return (
    <div className="todo-v">
      <ToolActions>
        <span className="v-meta">{links.length} saved</span>
      </ToolActions>
      <div style={{ display: "flex", gap: 6 }}>
        <input className="input" style={{ flex: 2 }} placeholder="Paste a link" value={url} maxLength={2000} onChange={(e) => (setUrl(e.target.value), setErr(""))} onKeyDown={(e) => e.key === "Enter" && add()} />
        <input className="input" style={{ flex: 1 }} placeholder="Name (optional)" value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} />
        <button type="button" className="btn sm primary" onClick={add}>Save</button>
      </div>
      {err && <span className="v-meta" style={{ color: "#ff6b6b" }}>{err}</span>}
      {links.length > 4 && <input className="input" placeholder="Search links" value={q} onChange={(e) => setQ(e.target.value)} />}
      <div className="list">
        {links.length === 0 && <EmptyState icon={<Link2 size={22} />}>No links yet.<br />Paste your daily sites above.</EmptyState>}
        {links.length > 0 && shown.length === 0 && <EmptyState icon={<Link2 size={22} />}>No matches.</EmptyState>}
        {shown.map((l) => (
          <div className="li clickable" key={l.id} onClick={() => open(l)}>
            <div className="li-main">
              <div className="t">{l.title}</div>
              <div className="v-meta">{hostOf(l.url)}</div>
            </div>
            <button type="button" className="iconbtn sm" aria-label={l.pin ? "Unpin" : "Pin"} style={l.pin ? { color: "var(--accent)" } : undefined} onClick={(e) => (e.stopPropagation(), setLinks((p) => p.map((x) => (x.id === l.id ? { ...x, pin: !x.pin } : x))))}>
              <Pin size={13} />
            </button>
            <button type="button" className="iconbtn sm" aria-label="Copy link" style={copied === l.id ? { color: "var(--accent)" } : undefined} onClick={(e) => (e.stopPropagation(), copy(l))}>
              <Copy size={13} />
            </button>
            <button type="button" className="iconbtn sm" aria-label="Delete link" onClick={(e) => (e.stopPropagation(), setLinks((p) => p.filter((x) => x.id !== l.id)))}>
              <X size={13} />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

export const tool: ToolDef = {
  key: "links",
  name: "Links",
  icon: Link2,
  span: "w",
  size: [800, 380],
  Face: LinksFace,
  View: LinksView,
  keywords: "bookmarks websites urls favorites sites",
};
