import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";
import { isSecretKey } from "./src/shared/secretKey.ts";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  if (mode !== "demo" && isSecretKey(env.VITE_SUPABASE_PUBLISHABLE_KEY ?? "")) {
    throw new Error("VITE_SUPABASE_PUBLISHABLE_KEY holds a secret key. Use the publishable key.");
  }
  return {
    plugins: [react()],
    // An explicit no-credentials workflow, even when the developer has a .env file.
    ...(mode === "demo" ? { define: {
      "import.meta.env.VITE_SUPABASE_URL": JSON.stringify(""),
      "import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY": JSON.stringify(""),
    } } : {}),
  };
});
