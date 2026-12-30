# `kite-ctx` Blood v0.0.28 vs Rust (`--release`) — Reproducible A/B Benchmark Report

- **Date:** `2026-12-30`
- **Host:** Windows 11 x86-64 (`13th Gen Intel Core i5-13450HX`, 16 logical cores, 31.69 GB RAM)
- **Blood Toolchain:** `blood 0.0.28 (#905363dd, store vintage #b6a0044a)` + `clang 23.1.7` + `lld-link 23.1.7` (`x86_64-pc-windows-msvc`)
- **Rust Toolchain:** `rustc`/`cargo` (`src-tauri/target/release/kite-ctx.exe`, `opt-level = 2`, `lto = "thin"`)
- **Port Scope Verified:** `163` `.blood` files, `87,220` LOC across 6 Blood packages (`core`, `store`, `protocol`, `graph`, `runtime`, `cli`), `blood check` = `ok: check` (exit 0), `blood test --all-reaching` = `332/332 passed` (`0` failed, `0` skipped, `0` refused).

---

## 1. Verdict Summary (`benchmark-checklist`)

| Dimension | Verdict | Primary Metric (Median, 7 alternating A/B trials) | Active Limiter |
| :--- | :---: | :--- | :--- |
| **CLI Cold Startup (`version`)** | **no measurable difference** | Rust `24.49 ms` (`19.3–27.8`) vs Blood `23.74 ms` (`21.0–35.6`) | Windows process creation (`~22–24 ms`) |
| **Log Compression (2 MB, `lossless`)** | **E2E faster (SQLite skipped); marginal CPU parity** | E2E: Rust `65.12 ms` vs Blood `55.01 ms` (`0.85×`). Marginal +1.5 MB CPU: Rust `20.19 ms` (`74 MB/s`) vs Blood `21.25 ms` (`71 MB/s`) | Rust CLI opens SQLite + writes ledger (~10–12 ms); pure CPU is LLVM parity |
| **Grep Grouping (1 MB, `lossless`)** | **faster (2.00× — algorithmic win)** | Rust `83.37 ms` (`76.2–94.8`) vs Blood `41.71 ms` (`39.6–63.0`) | Before tuning Blood was `1,155 ms` (regex compiled per line); byte scanner dropped it **27.7×** and beat Rust's per-line `grep_row_re()` |
| **JSON SmartCrusher (8k rows / 765 KB)** | **faster (1.41× marginal CPU, 1.42× E2E)** | E2E: Rust `98.05 ms` vs Blood `69.13 ms` (`0.71×`). Marginal +6k rows: Rust `46.94 ms` vs Blood `33.26 ms` (`1.41×` faster) | Blood's 24-byte `str` with `<=23B` inline SSO eliminates heap allocations for short JSON keys/values vs Rust `serde_json::Map<String, Value>` |
| **Pure-Blood `bsqlite` (30 tables + 9 triggers + 500 inserts + FTS5 BM25)** | **fast, with pre-alpha SQLite gaps** | `48.02 ms` in-process (500 inserts + 20 BM25 hits) | Pure-Blood `bsqlite` lacks `MATCH ?1` with `OR`, `PRAGMA quick_check`, `PRAGMA table_info`, `VACUUM INTO`, and FTS5 `'rebuild'` |
| **Incremental Dev Check (87k LOC Blood vs 107k LOC Rust)** | **sub-second on 1-line upstream edit** | Blood no-op `555.5 ms`; Blood 1-line edit in leaf `core/tokens.blood` `617.9 ms` (`2.72 s` reaching test); Cargo no-op `476.4 ms` | Blood's definition-addressed query-v2 store avoids full-crate recheck across 6 workspace packages |
| **Binary Footprint (`--release`)** | **smaller (partial CLI scope)** | Rust `23.96 MB` vs Blood `6.45 MB` (`3.7×` smaller) | Rust binary links full `reqwest` + `tree-sitter` C grammars + all CLI subcommands; Blood CLI binary links `core` + `store`/`bsqlite` + `compress`/`bench` |

---

## 2. Byte-for-Byte Output Parity Proof

Every compression benchmark verified exact SHA-256 hash equality between Rust `kite-ctx.exe` and Blood `kite-ctx-blood.exe`:

| Workload | Input Bytes | Rust Output Bytes | Blood Output Bytes | Output SHA-256 (16-hex) | Exact Match | Errors |
| :--- | ---: | ---: | ---: | :---: | :---: | :---: |
| `compress_log_512KB` | 524,722 | 287,250 | 287,250 | `e98d6ba7397a0b63` | **YES** | 0 |
| `compress_log_2MB` | 2,097,370 | 1,148,166 | 1,148,166 | `c660214dcf8a00e4` | **YES** | 0 |
| `compress_grep_1MB` | 1,048,916 | 732,765 | 732,765 | `6ef4a6d0336d4a90` | **YES** | 0 |
| `compress_json_2k_rows` | 190,599 | 448 | 448 | `71c8730ab9d68889` | **YES** | 0 |
| `compress_json_8k_rows` | 765,721 | 453 | 453 | `6b1f10dbd8da4ece` | **YES** | 0 |

---

## 3. 7-Check `benchmark-checklist` Audit

| Check | Status | Evidence |
| :--- | :---: | :--- |
| 1. Limiter disclosed | **PASS** | Separated Windows process spawn (`~24 ms`), Rust SQLite ledger open (`~10–12 ms`), regex-per-line vs byte scanner (`1,155 ms -> 41.7 ms`), and SSO JSON allocation (`33.3 ms` vs `46.9 ms`). |
| 2. Release tuning | **PASS** | Both compiled in `--release` (Rust `opt-level=2, lto=thin`; Blood default LLVM `-O3` release); caught and fixed Blood's untuned per-line `is_timestamp_row` regex-compile bug before final comparison. |
| 3. Arithmetic / physical limits | **PASS** | Monotonic scaling confirmed (`log 512KB -> 2MB` marginal throughput `~71–74 MB/s`; `json 2k -> 8k` scales linearly with row count). |
| 4. Error count & correctness | **PASS** | `errors: 0` across all 42 A/B runs; `exact_output_match: true` across all 5 compression workloads. |
| 5. Repeatability (alternating A/B) | **PASS** | 7 alternating trials (`R, B, B, R, ...`) per runtime workload + 5 trials per compile workload; medians and min–max ranges reported. |
| 6. End-to-end relevance | **PASS** | Measured both CLI end-to-end subprocess timings (`kite-ctx compress`) and pure in-process Blood throughput (`bench-core`: `25.66 ms` per 2 MB log = `81.7 MB/s`; `54.26 ms` per 8k JSON rows; `48.02 ms` for 500 `bsqlite` FTS5 inserts + BM25 query). |
| 7. Real work ran | **PASS** | Real multi-MB stdin/stdout I/O, full UTF-8 parsing, full compression verified by output byte count & SHA-256 hash. |

---

## 4. Production Readiness Takeaways

1. **Algorithms & data layout dominate language choice:** Fixing one per-line regex compile in Blood swung grep compression by **27.7×** (`1,155 ms -> 41.7 ms`). On tuned `lossless` log scanning, Rust and Blood sit within **~5%** of each other (LLVM == LLVM).
2. **Where Blood genuinely surprised positively:**
   - **24-byte `str` with `<=23B` inline SSO** gave Blood a real **1.41× marginal CPU speedup** on structured JSON crushing over Rust's heap-allocating `serde_json::Map<String, Value>`.
   - **Compile-time capability isolation (`caps: []`)** mechanically enforced purity across our entire `kite_ctx.core` (55 files) and `kite_ctx.protocol` packages, while typed `service CcrSink` cleanly decoupled `crusher` from SQLite.
   - **Definition-addressed incremental checking** checked an upstream 1-line edit across **87,220 LOC / 6 packages** in **618 ms**.
3. **Why NOT to replace production Rust `kite-ctx` today:**
   - Blood `0.0.28` is explicitly **pre-alpha** with experimental Windows x86-64 support, unaudited crypto/BLAKE3/TLS, and zero backward compatibility before `1.0`.
   - `bsqlite` hit 6 concrete SQLite compatibility gaps (`MATCH ?1` with `OR`, `AND NOT EXISTS` + FTS5, `PRAGMA table_info`, `PRAGMA quick_check`, `VACUUM INTO`, FTS5 `'rebuild'`).
   - `tree_sitter` in Blood does not yet bundle the 5 language grammar tables (our `kite_ctx.graph` port used deterministic multi-language extractors instead).

---

## 5. Exact Reproduction Commands

```powershell
$env:Path = "$env:LOCALAPPDATA\Programs\Blood\bin;$env:LOCALAPPDATA\Programs\LLVM\bin;" + $env:Path
$env:BLOOD_CC = "$env:LOCALAPPDATA\Programs\LLVM\bin\clang.exe"
Set-Location experiments/kite-ctx-blood
blood --db "$env:TEMP\blood-full-ws-db" check
blood --db "$env:TEMP\blood-full-ws-db" test --all-reaching
blood --db "$env:TEMP\blood-full-ws-db" build kite_ctx.cli.main -o .\kite-ctx-blood.exe
Set-Location ..\..
node experiments/kite-ctx-blood/bench/run_ab_benchmark.mjs
node experiments/kite-ctx-blood/bench/run_compile_bench.mjs
```
