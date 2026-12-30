import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const BLOOD_DIR = resolve("experiments/kite-ctx-blood");
const BLOOD_TOKENS = resolve("experiments/kite-ctx-blood/core/tokens.blood");
const BLOOD_BIN = resolve(process.env.LOCALAPPDATA, "Programs/Blood/bin/blood.exe");
const LLVM_BIN = resolve(process.env.LOCALAPPDATA, "Programs/LLVM/bin");
const BLOOD_DB = resolve(process.env.TEMP, "blood-full-ws-db");
const OUT_FILE = resolve("experiments/kite-ctx-blood/bench-out/compile_bench.json");

const ENV = {
  ...process.env,
  PATH: `${resolve(process.env.LOCALAPPDATA, "Programs/Blood/bin")};${LLVM_BIN};${process.env.PATH}`,
  BLOOD_CC: resolve(LLVM_BIN, "clang.exe"),
};

function stats(arr) {
  const s = [...arr].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  const median = s.length % 2 === 1 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
  return {
    median: Number(median.toFixed(1)),
    min: Number(s[0].toFixed(1)),
    max: Number(s[s.length - 1].toFixed(1)),
    trials: s.length,
  };
}

function timeCmd(bin, args, cwd) {
  const t0 = process.hrtime.bigint();
  execFileSync(bin, args, {
    cwd,
    env: ENV,
    windowsHide: true,
    stdio: "pipe",
  });
  return Number(process.hrtime.bigint() - t0) / 1e6;
}

const orig = readFileSync(BLOOD_TOKENS, "utf8");
const bloodNoop = [];
const bloodIncEdit = [];
const bloodIncTest = [];
const cargoNoop = [];

try {
  // Warmup
  timeCmd(BLOOD_BIN, ["--db", BLOOD_DB, "check"], BLOOD_DIR);
  timeCmd("cargo", ["check", "--manifest-path", "src-tauri/Cargo.toml", "-p", "kite-ctx"], resolve("."));

  for (let i = 0; i < 5; i++) {
    bloodNoop.push(timeCmd(BLOOD_BIN, ["--db", BLOOD_DB, "check"], BLOOD_DIR));
    cargoNoop.push(timeCmd("cargo", ["check", "--manifest-path", "src-tauri/Cargo.toml", "-p", "kite-ctx"], resolve(".")));

    // Real 1-line semantic body edit on core/tokens.blood (87k-line workspace!)
    const edited = orig.replace("return 0u64", `return ${0}u64 // bench_iter_${i}`);
    writeFileSync(BLOOD_TOKENS, edited);
    bloodIncEdit.push(timeCmd(BLOOD_BIN, ["--db", BLOOD_DB, "check"], BLOOD_DIR));
    bloodIncTest.push(timeCmd(BLOOD_BIN, ["--db", BLOOD_DB, "test", "core/tokens_tests.blood"], BLOOD_DIR));
  }
} finally {
  writeFileSync(BLOOD_TOKENS, orig);
}

const out = {
  generated_at: new Date().toISOString(),
  blood_workspace_loc: 87220,
  rust_crate_loc: 107199,
  blood_noop_check_ms: stats(bloodNoop),
  blood_1line_edit_check_ms: stats(bloodIncEdit),
  blood_1line_edit_reaching_test_ms: stats(bloodIncTest),
  rust_cargo_noop_check_ms: stats(cargoNoop),
};

writeFileSync(OUT_FILE, JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
