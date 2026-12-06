import { spawn } from "node:child_process";
import { readFileSync, unwatchFile, watchFile } from "node:fs";
import { parseEnv } from "node:util";

const watchedFile = ".env";
const args = ["--yes", "netlify-cli@27.20.1", "dev", "--offline", ...process.argv.slice(2)];
const useProcessGroup = process.platform !== "win32";
let child;
let restarting = false;
let stopping = false;

function stopServer() {
  if (!child?.pid) return;
  if (useProcessGroup) {
    try { process.kill(-child.pid, "SIGTERM"); }
    catch (error) { if (error.code !== "ESRCH") throw error; }
  } else {
    child.kill("SIGTERM");
  }
}

function startServer() {
  const env = { ...process.env };
  try {
    const local = parseEnv(readFileSync(watchedFile, "utf8"));
    for (const name of ["NETLIFY_OWNER_PASSWORD", "ADMIN_INITIAL_KEY"]) {
      if (Object.hasOwn(local, name)) delete env[name];
    }
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  child = spawn(process.platform === "win32" ? "npx.cmd" : "npx", args, {
    stdio: "inherit",
    detached: useProcessGroup,
    env,
    shell: !useProcessGroup,
  });
  child.once("error", error => {
    console.error("Could not start Netlify Dev:", error.message);
  });
  child.once("close", code => {
    child = undefined;
    if (restarting && !stopping) {
      restarting = false;
      startServer();
    } else {
      unwatchFile(watchedFile);
      process.exitCode = stopping ? 0 : (code ?? 1);
    }
  });
}

startServer();
watchFile(watchedFile, { interval: 400 }, (current, previous) => {
  if (stopping || restarting || (current.mtimeMs === previous.mtimeMs && current.ino === previous.ino)) return;
  restarting = true;
  console.log("Local .env changed. Restarting Netlify Dev…");
  stopServer();
});
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.once(signal, () => {
    stopping = true;
    unwatchFile(watchedFile);
    stopServer();
  });
}
