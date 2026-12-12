// Copies the extension into a raycast/extensions checkout's extensions/eidos-md folder as the Store takes it: the
// committed files at HEAD, never the working tree, without the tests, this script, the Eidos project files, or the test script, which the Store review asks to keep out.
// Usage: node scripts/store-sync.mjs <raycast-extensions>/extensions/eidos-md
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

const target = process.argv[2];
if (!target) {
  console.error("usage: node scripts/store-sync.mjs <extensions/eidos-md folder>");
  process.exit(1);
}

const devOnly = ["test/", "scripts/", "AGENTS.md", ".eidosmodules"];
const listed = execFileSync("git", ["ls-tree", "-r", "--name-only", "HEAD"], { encoding: "utf8" });
const files = listed.split("\n").filter((file) => file !== "" && !devOnly.some((folder) => file.startsWith(folder)));

const kept = new Set(files);
function removeStale(folder) {
  for (const entry of readdirSync(path.join(target, folder), { withFileTypes: true })) {
    const relative = path.posix.join(folder, entry.name);
    if (entry.isDirectory()) {
      removeStale(relative);
      if (readdirSync(path.join(target, relative)).length === 0)
        rmSync(path.join(target, relative), { recursive: true });
    } else if (!kept.has(relative)) {
      rmSync(path.join(target, relative));
    }
  }
}
mkdirSync(target, { recursive: true });
removeStale("");

for (const file of files) {
  mkdirSync(path.dirname(path.join(target, file)), { recursive: true });
  const committed = execFileSync("git", ["show", `HEAD:${file}`], { maxBuffer: 64 * 1024 * 1024 });
  writeFileSync(path.join(target, file), committed);
}

const manifestText = execFileSync("git", ["show", "HEAD:package.json"], { encoding: "utf8" });
const manifest = JSON.parse(manifestText);
delete manifest.scripts.test;
writeFileSync(path.join(target, "package.json"), JSON.stringify(manifest, null, 2) + "\n");
console.log(`synced ${files.length} files to ${target}`);
