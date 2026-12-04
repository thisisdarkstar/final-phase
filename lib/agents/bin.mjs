import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const WIN = process.platform === "win32";

const onPath = (name) => {
  try {
    return execFileSync(WIN ? "where" : "which", [name], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], windowsHide: true });
  } catch {
    return "";
  }
};

/**
 * Where an agent's executable is. On Windows, npm installs both an extensionless shell shim and a real `.cmd`;
 * `where` lists the shim first, but Node's spawn/execFile can't run it. Prefer a runnable file so both the model list
 * and the actual editing work. `lookup` is injectable for the tests.
 */
export function findBin(name, guesses = [], lookup = onPath) {
  const lines = lookup(name).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const runnable = WIN ? lines.find((l) => /\.(cmd|bat|exe)$/i.test(l)) : lines[0];
  return runnable ?? guesses.find((p) => existsSync(p)) ?? null;
}

/** Whether a path needs `shell: true` to be launched (npm's Windows wrappers). */
export const needsShell = (bin) => WIN && /\.(cmd|bat)$/i.test(String(bin ?? ""));
