import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Cloud, FolderClosed, FolderPlus, Plus, Search, X } from "lucide-react";
import { clamp, fmtB, type ToolDef } from "../kit";
import { useNotch } from "../context";
import { useAllTools } from "../registry";
import { matchPos, SPACE_BOOST, TOOL_BOOST } from "../../../../shared/fuzzy";
import { addMessage, cap, onCap, type AddResult } from "./capture-api";
import { useSpace } from "./space";
import "../../styles/tiles-capture.css";

interface RootInfo {
  id: string;
  name: string;
  path: string;
  count: number;
  state: "ready" | "indexing" | "missing";
}
interface FileHit {
  name: string;
  dir: string;
  full: string;
  kind: "file" | "dir";
  positions: number[];
  score: number;
}
interface Res {
  k: "tool" | "space" | "file" | "dir" | "cta" | "quick";
  n: string;
  where?: string;
  pos?: number[];
  score?: number;
  key?: string;
  full?: string;
  id?: string;
  size?: number;
  icon?: ReactNode;
  root?: RootInfo;
}
type Row = { head: string } | Res;

const SCOPES = [
  ["all", "All"],
  ["files", "This PC"],
  ["space", "Notch Space"],
  ["tools", "Tools"],
] as const;
type Scope = (typeof SCOPES)[number][0];

const sepOf = (p: string) => (p.includes("\\") ? "\\" : "/");
const parentOf = (p: string) => {
  const s = sepOf(p);
  const parts = p.replace(/[\\/]+$/, "").split(/[\\/]/);
  parts.pop();
  return parts.join(s) || null;
};
const extLabel = (n: string) => (n.includes(".") ? n.split(".").pop()!.slice(0, 4).toUpperCase() : "FILE");

function Hl({ name, pos }: { name: string; pos?: number[] }) {
  if (!pos?.length) return <>{name}</>;
  const set = new Set(pos);
  const out: ReactNode[] = [];
  let run = "";
  let on = false;
  const flush = (k: number) => {
    if (run) out.push(on ? <b key={k}>{run}</b> : <Fragment key={k}>{run}</Fragment>);
    run = "";
  };
  for (let i = 0; i < name.length; i++) {
    const hit = set.has(i);
    if (hit !== on) {
      flush(i);
      on = hit;
    }
    run += name[i];
  }
  flush(name.length);
  return <>{out}</>;
}

function SearchView() {
  const { openTool, flash } = useNotch();
  const tools = useAllTools();
  const { items: spaceItems } = useSpace();
  const [q, setQ] = useState("");
  const [scope, setScope] = useState<Scope>("all");
  const [prefix, setPrefix] = useState<string | null>(null);
  const [sel, setSel] = useState(0);
  const [roots, setRoots] = useState<RootInfo[]>([]);
  const [files, setFiles] = useState<{ items: FileHit[]; indexed: number; ms: number }>({ items: [], indexed: 0, ms: 0 });
  const [took, setTook] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const seq = useRef(0);

  useEffect(() => {
    const t = setTimeout(() => input.current?.focus(), 60);
    void cap<RootInfo[]>("search-roots").then((r) => r && setRoots(r));
    const off = onCap<RootInfo[]>("search-roots", setRoots);
    return () => {
      clearTimeout(t);
      off();
    };
  }, []);

  const query = q.trim().toLowerCase();
  const wantFiles = scope === "all" || scope === "files";

  // The file index lives in main; ask it whenever the query, folder or index changes (stale answers are dropped).
  const rootsKey = roots.map((r) => `${r.id}:${r.count}:${r.state}`).join("|");
  useEffect(() => {
    if (!wantFiles || (!query && !prefix)) {
      setFiles((f) => (f.items.length ? { ...f, items: [] } : f));
      return;
    }
    const mine = ++seq.current;
    void cap<{ items: FileHit[]; indexed: number; ms: number }>("search", query, scope, prefix).then((r) => {
      if (r && mine === seq.current) setFiles(r);
    });
  }, [query, scope, prefix, wantFiles, rootsKey]);

  const indexedTotal = roots.reduce((a, r) => a + r.count, 0);

  const rows: Row[] = useMemo(() => {
    const t0 = performance.now();
    const toolPool: Res[] = tools
      .filter((t) => t.View || t.action || t.opens)
      .map((t) => ({ k: "tool", n: t.name, key: t.key, where: "Tool", icon: <t.icon size={14} /> }));
    const spacePool: Res[] = spaceItems.map((f) => ({ k: "space", n: f.name, id: f.id, where: "Notch Space", size: f.size }));
    const out: Row[] = [];
    if (!query && !prefix) {
      if (scope !== "files" && scope !== "space") out.push({ head: "Tools" }, ...toolPool.slice(0, scope === "tools" ? 99 : 5));
      if (scope !== "tools" && scope !== "files" && spacePool.length) out.push({ head: "Notch Space" }, ...spacePool.slice(0, 6));
      if (scope !== "tools" && scope !== "space") {
        out.push({ head: "This PC" });
        if (!roots.length) out.push({ k: "cta", n: "Add a folder to search it instantly", where: "Pick a folder or drive. It is indexed once, then search is instant." }, { k: "quick", n: "" });
        else out.push(...roots.map((r): Res => ({ k: "dir", n: r.name, full: r.path, root: r, where: r.state === "missing" ? "Not reachable right now" : r.state === "indexing" && !r.count ? "Indexing…" : `${r.count.toLocaleString()} items` })));
      }
      setTook(performance.now() - t0);
      return out;
    }
    const pool: Res[] = [];
    if (wantFiles) for (const f of files.items) pool.push({ k: f.kind, n: f.name, full: f.full, where: f.dir, pos: f.positions, score: f.score });
    if (!prefix && (scope === "all" || scope === "space")) pool.push(...spacePool);
    if (!prefix && (scope === "all" || scope === "tools")) pool.push(...toolPool);
    if (!query) {
      out.push(...pool.slice(0, 120));
    } else {
      const scored: Res[] = [];
      for (const r of pool) {
        if (r.k === "file" || r.k === "dir") scored.push(r);
        else {
          const m = matchPos(query, r.n.toLowerCase());
          if (m) scored.push({ ...r, pos: m.pos, score: m.score + (r.k === "tool" ? TOOL_BOOST : SPACE_BOOST) });
        }
      }
      scored.sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
      out.push(...scored.slice(0, 120));
    }
    setTook(performance.now() - t0);
    return out;
  }, [query, scope, prefix, tools, spaceItems, roots, files.items, wantFiles]);

  const results = useMemo(() => rows.filter((r): r is Res => !("head" in r) && r.k !== "quick"), [rows]);
  const sIdx = clamp(sel, 0, Math.max(0, results.length - 1));

  useEffect(() => {
    listRef.current?.querySelector(`[data-n="${sIdx}"]`)?.scrollIntoView({ block: "nearest" });
  }, [sIdx]);

  const say = (r: AddResult | null | undefined) => {
    const m = addMessage(r);
    flash(m.text, m.tone);
  };
  const addFolder = useCallback(async () => {
    const r = await cap<RootInfo | null>("search-pick");
    if (r) flash(`Indexing ${r.name}…`, "ok");
  }, [flash]);
  const quickAdd = async (which: "documents" | "desktop" | "downloads") => {
    const r = await cap<RootInfo | null>("search-add-known", which);
    if (r) flash(`Indexing ${r.name}…`, "ok");
  };
  const enter = (r: Res | undefined, shift: boolean, ctrl: boolean) => {
    if (!r) return;
    if (r.k === "cta") return void addFolder();
    if (r.k === "tool") return openTool(r.key!);
    if (r.k === "dir" && !ctrl) {
      if (r.root?.state === "missing") return flash("That folder isn't reachable right now. Plug the drive back in.", "warn");
      setPrefix(r.full!);
      setQ("");
      setSel(0);
      return;
    }
    if (r.k === "space") return void (shift ? cap("space-save-as", r.id) : cap("space-open", r.id));
    if (r.k === "file" || r.k === "dir") {
      if (shift && r.k === "file") return void cap<AddResult>("search-to-space", r.full).then(say);
      void cap<boolean>("search-open", r.full, ctrl).then((ok) => ok || flash("Couldn't open that. It may have moved.", "warn"));
    }
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setSel(clamp(sIdx + (e.key === "ArrowDown" ? 1 : -1), 0, Math.max(0, results.length - 1)));
    } else if (e.key === "Enter") {
      e.preventDefault();
      enter(results[sIdx], e.shiftKey, e.ctrlKey || e.metaKey);
    } else if (e.key === "Backspace" && !q && prefix) {
      const up = parentOf(prefix);
      const inRoot = up && roots.some((r) => r.path.replace(/[\\/]+$/, "").toLowerCase() === up.toLowerCase() || up.toLowerCase().startsWith(r.path.replace(/[\\/]+$/, "").toLowerCase() + sepOf(up)));
      setPrefix(inRoot ? up : null);
      setSel(0);
    }
  };

  let n = -1;
  const prefixLabel = prefix ? `${prefix.split(/[\\/]/).filter(Boolean).slice(-2).join(" / ")} /` : "";
  const shown = results.length;
  return (
    <div className="search" style={{ height: "100%" }}>
      <div className="s-input">
        <Search size={18} />
        <span className="s-pre">{prefixLabel}</span>
        <input
          ref={input}
          value={q}
          placeholder="Search files, folders and tools"
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => {
            setQ(e.target.value);
            setSel(0);
          }}
          onKeyDown={onKey}
        />
        <kbd>Esc</kbd>
      </div>
      <div className="s-scope">
        {SCOPES.map(([v, label]) => (
          <button
            key={v}
            type="button"
            className={`chip${scope === v ? " on" : ""}`}
            onClick={() => {
              setScope(v);
              setSel(0);
              input.current?.focus();
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="s-res" ref={listRef}>
        {rows.length ? (
          rows.map((r, i) => {
            if ("head" in r) return <div key={`h${i}`} className="s-head">{r.head}</div>;
            if (r.k === "quick")
              return (
                <div key={`q${i}`} className="s-quick">
                  {(["documents", "desktop", "downloads"] as const).map((w) => (
                    <button key={w} type="button" className="btn sm" onClick={() => void quickAdd(w)}>
                      <FolderPlus size={13} />
                      {w[0].toUpperCase() + w.slice(1)}
                    </button>
                  ))}
                </div>
              );
            const my = ++n;
            const icon = r.icon ?? (r.k === "dir" ? <FolderClosed size={14} /> : r.k === "cta" ? <Plus size={14} /> : r.k === "space" ? <Cloud size={14} /> : extLabel(r.n));
            return (
              <div key={`${r.k}${r.full ?? r.id ?? r.key ?? r.n}${i}`} className={`res${my === sIdx ? " sel" : ""}`} data-n={my} onMouseMove={() => my !== sIdx && setSel(my)} onClick={(e) => enter(r, e.shiftKey, e.ctrlKey || e.metaKey)}>
                <div className="ri">{icon}</div>
                <div className="rx">
                  <div className="rn">
                    <Hl name={r.n} pos={r.pos} />
                  </div>
                  <div className="rp">{r.where ? <bdo dir="ltr">{r.where}</bdo> : null}</div>
                </div>
                <span className="rk">{r.k === "dir" ? "Folder" : r.k === "tool" ? "Open" : r.k === "space" ? fmtB(r.size ?? 0) : ""}</span>
              </div>
            );
          })
        ) : (
          <div className="empty-s">
            <div>
              <Search size={22} />
              No matches{prefix ? " in this folder" : ""}
            </div>
          </div>
        )}
      </div>
      <div className="s-foot">
        <span id="sInfo">
          {(files.indexed || indexedTotal).toLocaleString()} items indexed
          {query ? ` · ${shown >= 120 ? "120+" : shown} results in ${(files.ms + took) < 1 ? (files.ms + took).toFixed(2) : (files.ms + took).toFixed(1)} ms` : ""}
        </span>
        <div className="roots">
          {roots.map((r) => (
            <div
              key={r.id}
              className={`root${r.state === "missing" ? " need" : ""}`}
              title={r.state === "missing" ? "Not reachable right now" : r.state === "indexing" ? "Indexing…" : `${r.path} · ${r.count.toLocaleString()} items`}
              onClick={() => {
                if (r.state === "missing") return;
                setPrefix(r.path);
                setQ("");
                setSel(0);
                input.current?.focus();
              }}
            >
              <FolderClosed size={12} />
              {r.name}
              {r.state === "indexing" ? " …" : ""}
              <button
                type="button"
                title="Stop searching this folder"
                onClick={(e) => {
                  e.stopPropagation();
                  if (prefix && prefix.toLowerCase().startsWith(r.path.toLowerCase())) setPrefix(null);
                  void cap("search-remove", r.id);
                }}
              >
                <X size={10} />
              </button>
            </div>
          ))}
        </div>
        <button type="button" className="btn sm" onClick={() => void addFolder()}>
          <FolderPlus size={13} />
          Add folder
        </button>
      </div>
    </div>
  );
}

export const tool: ToolDef = {
  key: "search",
  name: "Search files",
  icon: Search,
  size: [680, 430],
  View: SearchView,
  bare: true,
  keywords: "find files folders spotlight",
};
