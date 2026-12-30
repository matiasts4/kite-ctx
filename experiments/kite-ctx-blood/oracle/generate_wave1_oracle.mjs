import { execFileSync } from "node:child_process";
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";

const BIN = resolve("src-tauri/target/release/kite-ctx.exe");
const OUT = resolve("experiments/kite-ctx-blood/oracle/wave1_vectors.json");
const TMP_DB = resolve("experiments/kite-ctx-blood/oracle/.oracle-ctx.db");
const TMP_MEM_DB = resolve("experiments/kite-ctx-blood/oracle/.oracle-mem.db");

function runCompress(input, kind = "auto") {
  return execFileSync(BIN, ["compress", "--kind", kind], {
    input,
    encoding: "utf8",
    windowsHide: true,
    maxBuffer: 16 * 1024 * 1024,
    env: {
      ...process.env,
      KITE_CTX_DB_PATH: TMP_DB,
      KITE_CTX_MEMORY_DB_PATH: TMP_MEM_DB,
    },
  });
}

const cases = [
  {
    id: "ansi_and_repeats_log",
    kind: "log",
    input: [
      "\x1b[32mINFO\x1b[0m boot start",
      "\x1b[33mWARN\x1b[0m retrying connection",
      "\x1b[33mWARN\x1b[0m retrying connection",
      "\x1b[33mWARN\x1b[0m retrying connection",
      "\x1b[33mWARN\x1b[0m retrying connection",
      "\x1b[33mWARN\x1b[0m retrying connection",
      "\x1b[31mERROR\x1b[0m timeout after 30s",
    ].join("\n") + "\n",
  },
  {
    id: "grep_grouped",
    kind: "grep",
    input: [
      "src/core/a.rs:10:pub fn alpha() {}",
      "src/core/a.rs:25:pub fn beta() {}",
      "src/core/b.rs:5:pub fn gamma() {}",
      "src/core/b.rs:42:pub fn delta() {}",
    ].join("\n") + "\n",
  },
  {
    id: "paths_grouped",
    kind: "paths",
    input: [
      "src/components/ui/Button.tsx",
      "src/components/ui/Input.tsx",
      "src/components/ui/Dialog.tsx",
      "src/components/ui/Card.tsx",
      "src/lib/utils/format.ts",
      "src/lib/utils/parse.ts",
    ].join("\n") + "\n",
  },
  {
    id: "diff_compacted",
    kind: "diff",
    input: [
      "diff --git a/src/lib.rs b/src/lib.rs",
      "index 1234567..89abcdef 100644",
      "--- a/src/lib.rs",
      "+++ b/src/lib.rs",
      "@@ -1,4 +1,4 @@",
      " fn main() {",
      "-    println!(\"old\");",
      "+    println!(\"new\");",
      " }",
    ].join("\n") + "\n",
  },
  {
    id: "json_tabular_crush",
    kind: "json",
    input: JSON.stringify(
      Array.from({ length: 12 }, (_, i) => ({
        id: i + 1,
        status: i % 3 === 0 ? "error" : "ok",
        service: "kite-ctx",
        latency_ms: 10 + i * 2,
        region: "us-east",
      }))
    ),
  },
  {
    id: "dom_svg_style_elision",
    kind: "auto",
    input:
      '<!DOCTYPE html><html><head><style>' +
      "body { color: red; } ".repeat(20) +
      '</style></head><body><svg viewBox="0 0 100 100"><path d="' +
      "M10 10 L20 20 ".repeat(20) +
      '"/></svg><button>Click me</button></body></html>',
  },
];

const vectors = cases.map((c) => ({
  id: c.id,
  kind: c.kind,
  input: c.input,
  rust_output: runCompress(c.input, c.kind),
}));

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify({ generated_by: "src-tauri/target/release/kite-ctx.exe", vectors }, null, 2));
console.log(`Generated ${vectors.length} Rust differential vectors -> ${OUT}`);
