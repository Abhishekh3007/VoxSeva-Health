import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { createRepository, storageNotice } from "./repository";

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root element");

createRoot(root).render(
  <StrictMode>
    <App repository={createRepository()} notice={storageNotice} />
  </StrictMode>,
);

if (import.meta.env.PROD && "serviceWorker" in navigator) {
  navigator.serviceWorker.register("/sw.js").catch(console.error);
}
