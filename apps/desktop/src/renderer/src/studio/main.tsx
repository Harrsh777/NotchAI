import { createRoot } from "react-dom/client";
import "../styles/base.css";
import "../styles/studio.css";
import { Studio } from "./Studio";

createRoot(document.getElementById("root")!).render(<Studio />);
