// Pin the local-directory entrypoint to the exact built bytes so the host's
// watcher reloads the plugin whenever the bundle changes.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

const sha256 = createHash("sha256").update(readFileSync("dist/index.js")).digest("hex");
const content =
  "// OpenCode's local-directory loader resolves the root entrypoint.\n" +
  `export { default } from "./dist/index.js?revision=${sha256}";\n`;
if (readFileSync("index.ts", "utf8") !== content) writeFileSync("index.ts", content);
