#!/usr/bin/env node
/**
 * Thin wrapper → scripts/mock_supervise.mjs (SPECTRE supervise contract).
 * Kept for `npm run mock:summary` / older docs.
 */
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const supervise = path.join(here, "mock_supervise.mjs");

const forwarded = process.argv.slice(2);
// Map legacy --out to --output
const mapped = [];
for (let i = 0; i < forwarded.length; i++) {
  if (forwarded[i] === "--out" && forwarded[i + 1]) {
    mapped.push("--output", forwarded[++i]);
  } else if (forwarded[i] === "--workflow-run-id" && forwarded[i + 1]) {
    mapped.push("--run-id", forwarded[++i]);
  } else if (forwarded[i] === "--catalog" || forwarded[i] === "--hardware-validation-dir") {
    i++; // skip legacy args
  } else {
    mapped.push(forwarded[i]);
  }
}
if (!mapped.includes("--config")) {
  mapped.push("--config", ".github/hardware-validation/bench.yaml");
}
if (!mapped.includes("--suite")) {
  mapped.push("--suite", "remote");
}

const result = spawnSync(process.execPath, [supervise, ...mapped], { stdio: "inherit" });
process.exit(result.status ?? 1);
