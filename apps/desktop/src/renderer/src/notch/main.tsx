import { createRoot } from "react-dom/client";
import "../styles/base.css";
import "../styles/notch.css";
import { Notch } from "./Notch";

createRoot(document.getElementById("root")!).render(<Notch />);
