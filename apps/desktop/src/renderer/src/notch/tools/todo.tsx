import { useEffect, useRef, useState } from "react";
import "../../styles/tiles-productivity.css";
import { Check, Circle, ListChecks, X } from "lucide-react";
import { EmptyState, Ring, ToolActions, useLocal, type ToolDef } from "../kit";
import { uid } from "../../lib/hooks";

interface Todo {
  id: string;
  t: string;
  d: boolean;
}

const useTodos = () => useLocal<Todo[]>("todos", []);

function TodoFace() {
  const [todos] = useTodos();
  const open = todos.filter((t) => !t.d);
  const f = todos.length ? (todos.length - open.length) / todos.length : 0;
  return (
    <div className="ring-row">
      <Ring fraction={f} label={open.length} />
      <div className="ring-t">
        <b>To-do</b>
        <span>{open[0] ? open[0].t : todos.length ? "All done" : "Nothing yet"}</span>
      </div>
    </div>
  );
}

function TodoView() {
  const [todos, setTodos] = useTodos();
  const [text, setText] = useState("");
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const t = setTimeout(() => input.current?.focus(), 80);
    return () => clearTimeout(t);
  }, []);
  const left = todos.filter((t) => !t.d).length;
  const doneCount = todos.length - left;
  const add = () => {
    const t = text.trim();
    if (!t) return;
    setTodos((p) => [{ id: uid(), t: t.slice(0, 300), d: false }, ...p]);
    setText("");
  };
  return (
    <div className="todo-v">
      <ToolActions>
        <span className="v-meta">{left} left</span>
        {doneCount > 0 && (
          <button type="button" className="btn sm ghost" onClick={() => setTodos((p) => p.filter((t) => !t.d))}>
            Clear done
          </button>
        )}
      </ToolActions>
      <input ref={input} className="input" placeholder="Add a task and press Enter" value={text} maxLength={300} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} />
      <div className="list">
        {todos.length === 0 && <EmptyState icon={<ListChecks size={22} />}>Nothing on your list.<br />Add your first task above.</EmptyState>}
        {todos.map((t) => (
          <div className="li" key={t.id}>
            <button type="button" className="iconbtn sm" aria-label={t.d ? "Mark as not done" : "Mark as done"} style={t.d ? { color: "var(--accent)" } : undefined} onClick={() => setTodos((p) => p.map((x) => (x.id === t.id ? { ...x, d: !x.d } : x)))}>
              {t.d ? <Check size={16} strokeWidth={2.4} /> : <Circle size={16} strokeWidth={1.6} />}
            </button>
            <div className="li-main">
              <div className={`t${t.d ? " done" : ""}`}>{t.t}</div>
            </div>
            <button type="button" className="iconbtn sm" aria-label="Delete task" onClick={() => setTodos((p) => p.filter((x) => x.id !== t.id))}>
              <X size={13} />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

export const tool: ToolDef = {
  key: "todo",
  name: "To-do",
  icon: ListChecks,
  span: "w",
  size: [800, 330],
  Face: TodoFace,
  View: TodoView,
  keywords: "tasks checklist",
};
