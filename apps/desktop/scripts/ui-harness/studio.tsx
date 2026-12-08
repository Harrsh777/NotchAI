import { createRoot } from "react-dom/client";
import "../../src/renderer/src/styles/base.css";
import "../../src/renderer/src/styles/studio.css";
import "../../src/renderer/src/styles/studio-premium.css";
import "../../src/renderer/src/styles/notch-share.css";
import "../../src/renderer/src/styles/studio-share.css";
import { installMock } from "./mock";
import { SharePage } from "../../src/renderer/src/studio/Share";
import { MailPage } from "../../src/renderer/src/studio/Mail";
import { Toaster } from "../../src/renderer/src/studio/ui";

installMock();
const which = new URLSearchParams(location.search).get("page");
createRoot(document.getElementById("root")!).render(
  <div className="studio" style={{ display: "block", height: "100vh" }}>
    <main className="main" style={{ height: "100%" }}>{which === "mail" ? <MailPage /> : <SharePage />}</main>
    <Toaster />
  </div>,
);
