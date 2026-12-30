import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync, rmSync, statSync } from "node:fs";
import { resolve } from "node:path";

const ROOT = resolve(".");
const RUST_BIN = resolve("src-tauri/target/release/kite-ctx.exe");
const BLOOD_BIN = resolve("experiments/kite-ctx-blood/kite-ctx-blood.exe");
const OUT_DIR = resolve("experiments/kite-ctx-blood/bench-out");
const TRIALS = 7;

mkdirSync(OUT_DIR, { recursive: true });

function sha256(str) {
  return createHash("sha256").update(str, "utf8").digest("hex").slice(0, 16);
}

function stats(arr) {
  const s = [...arr].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  const median = s.length % 2 === 1 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
  return {
    median: Number(median.toFixed(2)),
    min: Number(s[0].toFixed(2)),
    max: Number(s[s.length - 1].toFixed(2)),
    trials: s.length,
  };
}

// Deterministic corpora (real kite-ctx shapes)
function makeLogCorpus(targetBytes) {
  const block = [
    "\x1b[32mINFO\x1b[0m [2026-12-30T10:00:01Z] worker=4 status=ok compiling module core::pipeline",
    "\x1b[33mWARN\x1b[0m [2026-12-30T10:00:02Z] retrying lock acquisition on store.db",
    "\x1b[33mWARN\x1b[0m [2026-12-30T10:00:02Z] retrying lock acquisition on store.db",
    "\x1b[33mWARN\x1b[0m [2026-12-30T10:00:02Z] retrying lock acquisition on store.db",
    "\x1b[33mWARN\x1b[0m [2026-12-30T10:00:02Z] retrying lock acquisition on store.db",
    "\x1b[31mERROR\x1b[0m [2026-12-30T10:00:03Z] test_suite::auth_refresh failed with status 503",
    "  at src/runtime/auth.rs:142:18",
  ].join("\n") + "\n";
  const reps = Math.max(1, Math.ceil(targetBytes / Buffer.byteLength(block, "utf8")));
  return block.repeat(reps);
}

function makeGrepCorpus(targetBytes) {
  const lines = [];
  let bytes = 0;
  let fileIdx = 0;
  while (bytes < targetBytes) {
    const file = `src/modules/group_${Math.floor(fileIdx / 8)}/service_${fileIdx}.rs`;
    for (let ln = 10; ln <= 100; ln += 15) {
      const line = `${file}:${ln}:pub fn handle_request_${fileIdx}_${ln}(ctx: &Context) -> Result<Response>\n`;
      lines.push(line);
      bytes += line.length;
    }
    fileIdx += 1;
  }
  return lines.join("");
}

function makeJsonCorpus(numRows) {
  const rows = [];
  for (let i = 0; i < numRows; i++) {
    rows.push({
      id: i + 1,
      status: i % 17 === 0 ? "error" : "ok",
      service: i % 3 === 0 ? "kite-ctx" : i % 3 === 1 ? "kite-graph" : "kite-daemon",
      region: i % 2 === 0 ? "us-east" : "eu-west",
      latency_ms: 8 + (i % 95),
      retries: i % 17 === 0 ? 3 : 0,
    });
  }
  return JSON.stringify(rows);
}

const TMP_CTX_DB = resolve(OUT_DIR, "rust-bench-ctx.db");
const TMP_MEM_DB = resolve(OUT_DIR, "rust-bench-mem.db");
const COMMON_ENV = {
  ...process.env,
  KITE_CTX_DB_PATH: TMP_CTX_DB,
  KITE_CTX_MEMORY_DB_PATH: TMP_MEM_DB,
};

function runBin(bin, args, input = undefined) {
  const t0 = process.hrtime.bigint();
  const stdout = execFileSync(bin, args, {
    input,
    encoding: "utf8",
    windowsHide: true,
    maxBuffer: 64 * 1024 * 1024,
    env: COMMON_ENV,
  });
  const dtMs = Number(process.hrtime.bigint() - t0) / 1e6;
  return { ms: dtMs, out: stdout };
}

function runAlternating(name, rustArgs, bloodArgs, input) {
  // Warmup 1 run each (not recorded)
  let errors = 0;
  const wR = runBin(RUST_BIN, rustArgs, input);
  const wB = runBin(BLOOD_BIN, bloodArgs, input);

  const rustTimes = [];
  const bloodTimes = [];
  const rustHash = sha256(wR.out.trimEnd());
  const bloodHash = sha256(wB.out.trimEnd());
  const exactMatch = wR.out.trimEnd() === wB.out.trimEnd();

  for (let i = 0; i < TRIALS; i++) {
    try {
      if (i % 2 === 0) {
        rustTimes.push(runBin(RUST_BIN, rustArgs, input).ms);
        bloodTimes.push(runBin(BLOOD_BIN, bloodArgs, input).ms);
      } else {
        bloodTimes.push(runBin(BLOOD_BIN, bloodArgs, input).ms);
        rustTimes.push(runBin(RUST_BIN, rustArgs, input).ms);
      }
    } catch {
      errors += 1;
    }
  }

  const r = stats(rustTimes);
  const b = stats(bloodTimes);
  const ratio = Number((b.median / r.median).toFixed(3));
  return {
    name,
    input_bytes: input ? Buffer.byteLength(input, "utf8") : 0,
    rust_out_bytes: Buffer.byteLength(wR.out, "utf8"),
    blood_out_bytes: Buffer.byteLength(wB.out, "utf8"),
    exact_output_match: exactMatch,
    rust_hash: rustHash,
    blood_hash: bloodHash,
    errors,
    rust_ms: r,
    blood_ms: b,
    blood_over_rust_ratio: ratio,
  };
}

// Clean old temp DBs before starting
for (const p of [TMP_CTX_DB, `${TMP_CTX_DB}-wal`, `${TMP_CTX_DB}-shm`, TMP_MEM_DB, `${TMP_MEM_DB}-wal`, `${TMP_MEM_DB}-shm`]) {
  try { rmSync(p, { force: true }); } catch {}
}

const log512k = makeLogCorpus(512 * 1024);
const log2m = makeLogCorpus(2 * 1024 * 1024);
const grep1m = makeGrepCorpus(1024 * 1024);
const json2k = makeJsonCorpus(2000);
const json8k = makeJsonCorpus(8000);

writeFileSync(resolve(OUT_DIR, "log2m.txt"), log2m);
writeFileSync(resolve(OUT_DIR, "grep1m.txt"), grep1m);
writeFileSync(resolve(OUT_DIR, "json8k.json"), json8k);

const results = [];
results.push(runAlternating("cli_version_startup", ["version"], ["version"], undefined));
results.push(runAlternating("compress_log_512KB", ["compress", "--kind", "log"], ["compress", "--kind", "log"], log512k));
results.push(runAlternating("compress_log_2MB", ["compress", "--kind", "log"], ["compress", "--kind", "log"], log2m));
results.push(runAlternating("compress_grep_1MB", ["compress", "--kind", "grep"], ["compress", "--kind", "grep"], grep1m));
results.push(runAlternating("compress_json_2k_rows", ["compress", "--kind", "json"], ["compress", "--kind", "json"], json2k));
results.push(runAlternating("compress_json_8k_rows", ["compress", "--kind", "json"], ["compress", "--kind", "json"], json8k));

// Also run pure in-process Blood bench-core & bench-sqlite
const bloodInProcLog = JSON.parse(runBin(BLOOD_BIN, ["bench-core", "log", resolve(OUT_DIR, "log2m.txt"), "5"]).out.trim());
const bloodInProcJson = JSON.parse(runBin(BLOOD_BIN, ["bench-core", "json", resolve(OUT_DIR, "json8k.json"), "5"]).out.trim());
const bloodInProcSqlite = JSON.parse(runBin(BLOOD_BIN, ["bench-sqlite", "500"]).out.trim());

const summary = {
  generated_at: new Date().toISOString(),
  rust_binary_bytes: statSync(RUST_BIN).size,
  blood_binary_bytes: statSync(BLOOD_BIN).size,
  trials_per_arm: TRIALS,
  cli_ab_results: results,
  blood_in_process: {
    log_2mb_x5: bloodInProcLog,
    json_8k_x5: bloodInProcJson,
    bsqlite_500_rows_fts5: bloodInProcSqlite,
  },
};

writeFileSync(resolve(OUT_DIR, "ab_results.json"), JSON.stringify(summary, null, 2));
console.log(JSON.stringify(summary, null, 2));
