import "./load-env.js";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

const prismaCli = resolve(process.cwd(), "../../node_modules/prisma/build/index.js");
const result = spawnSync(process.execPath, [prismaCli, ...process.argv.slice(2)], {
  stdio: "inherit",
  env: process.env
});

if (result.error) {
  console.error("Could not start the Prisma CLI.", result.error);
  process.exitCode = 1;
} else {
  process.exitCode = result.status ?? 1;
}
