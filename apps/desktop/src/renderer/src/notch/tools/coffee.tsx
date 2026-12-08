import { useEffect, useSyncExternalStore } from "react";
import { Coffee } from "lucide-react";
import { Toggle, type ToolDef } from "../kit";

// Keep-awake state lives in the main process (powerSaveBlocker); this is just a mirror of it.
let on = false;
const subs = new Set<() => void>();
const set = (v: boolean) => {
  if (v === on) return;
  on = v;
  subs.forEach((f) => f());
};
const refresh = () =>
  window.notch.tool
    .invoke("productivity:coffee")
    .then((v) => set(v === true))
    .catch(() => undefined);
const useCoffee = () =>
  useSyncExternalStore(
    (cb) => {
      subs.add(cb);
      return () => void subs.delete(cb);
    },
    () => on,
  );

async function toggle(): Promise<boolean | null> {
  try {
    const v = await window.notch.tool.invoke("productivity:coffee", !on);
    if (typeof v !== "boolean") return null;
    set(v);
    return v;
  } catch {
    return null;
  }
}

function CoffeeFace() {
  const awake = useCoffee();
  useEffect(() => void refresh(), []);
  return (
    <>
      <div className="fh">
        <Coffee size={15} />
        <Toggle small on={awake} title={awake ? "Let the screen sleep" : "Keep the screen awake"} onClick={() => void toggle()} />
      </div>
      <div className="f-bot">
        <b>Coffee</b>
        <span>{awake ? "Screen awake" : "Off"}</span>
      </div>
    </>
  );
}

export const tool: ToolDef = {
  key: "coffee",
  name: "Coffee · keep awake",
  icon: Coffee,
  Face: CoffeeFace,
  keywords: "caffeinate sleep awake",
  action: (n) => {
    void toggle().then((v) => {
      if (v === null) n.flash("Could not change keep-awake", "error");
      else n.flash(v ? "Screen will stay awake" : "Screen can sleep again");
    });
  },
};
