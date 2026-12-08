import { createRoot } from "react-dom/client";
import "../styles/base.css";
import "../styles/studio.css";
import "../styles/studio-premium.css";
import "../styles/notch-share.css";
import "../styles/studio-share.css";
import { Studio } from "./Studio";

createRoot(document.getElementById("root")!).render(<Studio />);
