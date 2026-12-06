import { existsSync } from "node:fs";
import { resolve } from "node:path";

const workspaceRoot = resolve(process.cwd(), "../..");
const localEnv = resolve(workspaceRoot, ".env");
const exampleEnv = resolve(workspaceRoot, ".env.example");

process.loadEnvFile(existsSync(localEnv) ? localEnv : exampleEnv);
