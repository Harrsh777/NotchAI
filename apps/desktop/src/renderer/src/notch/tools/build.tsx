import { useEffect, useState } from "react";
import { Code, Plus, Trash2 } from "lucide-react";
import { Seg, setCustomTools, ToolActions, useLocal, type ToolDef } from "../kit";
import { useNotch } from "../context";
import "../../styles/tiles-insight.css";

interface Custom {
  id: string;
  name: string;
  size: "" | "w";
  code: string;
}

const SAMPLE = `<div id="n" style="height:100%;display:grid;place-items:center;font:600 34px system-ui;cursor:pointer">0</div>
<script>
  let n = 0;
  document.body.onclick = () => document.getElementById('n').textContent = ++n;
  // Plain HTML, CSS and JavaScript. Tiles run in a sandbox with no network access.
</script>`;

const MAX_CODE = 100_000;
const validCustom = (c: unknown): c is Custom => {
  const x = c as Custom;
  return !!x && typeof x.id === "string" && /^[\w-]{1,40}$/.test(x.id) && typeof x.name === "string" && typeof x.code === "string" && (x.size === "" || x.size === "w");
};

/** Registers the tile's HTML with the main process, which serves it from notchai-tile: with its own CSP. Returns the iframe URL. */
function useTileUrl(code: string): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let dead = false;
    let id: string | null = null;
    window.notch.tool
      .invoke("insight:tile-doc", code)
      .then((r: { id: string; url: string } | undefined) => {
        if (!r) return;
        if (dead) void window.notch.tool.invoke("insight:tile-drop", r.id);
        else {
          id = r.id;
          setUrl(r.url);
        }
      })
      .catch(() => {});
    return () => {
      dead = true;
      if (id) void window.notch.tool.invoke("insight:tile-drop", id);
    };
  }, [code]);
  return url;
}

function TileFrame({ code, inert }: { code: string; inert?: boolean }) {
  const url = useTileUrl(code);
  // opaque origin (no allow-same-origin): the tile cannot reach this app's storage or DOM
  return url ? <iframe sandbox="allow-scripts" src={url} title="Custom tile" style={inert ? { pointerEvents: "none" } : undefined} /> : null;
}

function customDef(c: Custom): ToolDef {
  return {
    key: `c_${c.id}`,
    name: c.name,
    icon: Code,
    span: c.size === "w" ? "w" : undefined,
    size: [600, 340],
    Face: () =>
      c.size === "w" ? (
        <div className="cust-face">
          <TileFrame code={c.code} inert />
        </div>
      ) : (
        <div className="icol" style={{ margin: "auto" }}>
          <div className="cust-l">{(c.name[0] || "?").toUpperCase()}</div>
          <span style={{ fontSize: 11, color: "var(--text-3)", maxWidth: 80, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.name}</span>
        </div>
      ),
    View: () => <CustomView id={c.id} code={c.code} />,
  };
}

function CustomView({ id, code }: { id: string; code: string }) {
  const { open, flash } = useNotch();
  const [, setCustoms] = useLocal<Custom[]>("customs", []);
  return (
    <>
      <ToolActions>
        <button
          className="btn sm ghost"
          onClick={() => {
            setCustoms((l) => l.filter((x) => x.id !== id));
            flash("Tile removed", "ok", 1200);
            open("home");
          }}
        >
          <Trash2 size={13} />
          Remove tile
        </button>
      </ToolActions>
      <div className="custom">
        <TileFrame code={code} />
      </div>
    </>
  );
}

/** Keeps the home grid's list of custom tiles in sync with what's saved. */
function Engine() {
  const [customs] = useLocal<Custom[]>("customs", []);
  useEffect(() => {
    setCustomTools(customs.filter(validCustom).map(customDef));
  }, [customs]);
  return null;
}

function View() {
  const { open, flash } = useNotch();
  const [, setCustoms] = useLocal<Custom[]>("customs", []);
  const [name, setName] = useState("Counter");
  const [size, setSize] = useState<"" | "w">("");
  const [code, setCode] = useState(SAMPLE);
  const [preview, setPreview] = useState(SAMPLE);
  useEffect(() => {
    const t = setTimeout(() => setPreview(code), 400);
    return () => clearTimeout(t);
  }, [code]);

  const add = () => {
    const nm = name.trim().slice(0, 40) || "My tile";
    const id = crypto.randomUUID().replace(/[^a-z0-9]/gi, "").slice(0, 12);
    setCustoms((l) => [...l, { id, name: nm, size, code }]);
    flash(`${nm} added to your tiles`, "ok");
    open("home");
  };

  return (
    <div className="build">
      <div className="b-form">
        <div className="b-row">
          <input className="input" value={name} maxLength={40} placeholder="Tile name" aria-label="Tile name" onChange={(e) => setName(e.target.value)} />
          <Seg value={size} options={[{ v: "", label: "Small" }, { v: "w", label: "Wide" }]} onChange={setSize} />
        </div>
        <textarea
          className="input mono"
          spellCheck={false}
          value={code}
          maxLength={MAX_CODE}
          aria-label="Tile code"
          onChange={(e) => setCode(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Tab") return;
            e.preventDefault();
            const t = e.currentTarget;
            t.setRangeText("  ", t.selectionStart, t.selectionEnd, "end");
            setCode(t.value);
          }}
        />
        <div className="b-row">
          <span className="b-hint">HTML, CSS and JavaScript run in a sandbox: they can draw and respond to clicks, but can't reach the internet or the rest of NotchAI.</span>
          <button className="btn primary" disabled={!code.trim()} onClick={add}>
            <Plus size={13} />
            Add tile
          </button>
        </div>
      </div>
      <div className="b-prev">
        <span className="note">Live preview</span>
        <div className={`tilep${size === "w" ? " w" : ""}`}>
          <TileFrame code={preview} />
        </div>
      </div>
    </div>
  );
}

export const tool: ToolDef = {
  key: "build",
  name: "Build a tile",
  icon: Code,
  size: [820, 400],
  keywords: "custom html widget create",
  View,
  Engine,
};
