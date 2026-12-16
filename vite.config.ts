import { createHash } from "node:crypto";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const projectPath = fileURLToPath(new URL(".", import.meta.url));
const projectId = createHash("sha256").update(projectPath).digest("hex").slice(0, 16);

export default defineConfig({
  cacheDir: process.platform === "win32"
    ? join(process.env.LOCALAPPDATA || join(homedir(), "AppData", "Local"), "yule-lads-game", "vite", projectId)
    : undefined,
});
