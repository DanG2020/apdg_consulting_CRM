import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const next = fileURLToPath(new URL("../node_modules/next/dist/bin/next", import.meta.url));
const samples = process.argv.includes("--samples");
const qa = process.argv.includes("--qa");
const port = qa ? "3110" : samples ? "3102" : "3100";
const child = spawn(process.execPath, [next, "dev", "--hostname", "127.0.0.1", "--port", port], {
  env: { ...process.env, STUDIO_LOCAL_DEMO: "1", STUDIO_SAMPLE_DATA: samples ? "1" : "0", STUDIO_QA: qa ? "1" : "0", STUDIO_DIST_DIR: qa ? ".next-qa" : samples ? ".next-samples" : ".next" },
  stdio: "inherit",
});
child.on("exit", code => { process.exitCode = code ?? 1; });
