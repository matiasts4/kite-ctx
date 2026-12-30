# Blood v0.0.28 Authoritative Primer for `kite-ctx-blood` Workers

> **MANDATORY READING** for every agent/subagent before writing a single `.blood` line.
> Every rule and signature below was verified directly against `blood 0.0.28 (#905363dd)` on Windows x86-64 and extracted from `docs/blood-ref/api-sigs/{std.sig,pkg.sig}`.
> **NEVER GUESS AN API.** If unsure, search `docs/blood-ref/api-sigs/std.sig` / `pkg.sig` or run `blood map --sig 'std.*'` / `blood show --docs <sym>`.

---

## 1. Workspace Layout (`experiments/kite-ctx-blood/`)

Idiomatic multi-package Blood workspace enforcing capability boundaries at compile time:

| Folder | Package Name | Namespace | Capabilities (`caps`) | Purpose |
| :--- | :--- | :--- | :--- | :--- |
| `core/` | `kite_ctx.core` | `kite_ctx.core` | `[]` (**COMPILE-TIME PURE**) | Wave 1 pure text/JSON/regex/hash/budget/filter/digest/guard modules |
| `store/` | `kite_ctx.store` | `kite_ctx.store` | `[.Clock, .Fs, .Random, .Stdio]` | Wave 2 `bsqlite` (SQLite + FTS5 + WAL) persistence stores |
| `protocol/` | `kite_ctx.protocol` | `kite_ctx.protocol` | `[]` (**PURE**) | MCP, JSON-RPC, harness adapters/rules, loop_guard, trace parsers, wire transforms |
| `graph/` | `kite_ctx.graph` | `kite_ctx.graph` | `[.Random]` | `tree_sitter` + BLAKE3 semantic code graph & capsule |
| `runtime/` | `kite_ctx.runtime` | `kite_ctx.runtime` | Full host caps | Wave 3/4 OS, Fs, Process, Daemon, hooks, tools, HTTP `web_fetch`, PNG `image_rescale`, `git`, `walk` |
| `cli/` | `kite-ctx` | `kite_ctx.cli` | Full host caps | Executable CLI & benchmark driver (`entry: "kite_ctx.cli.main"`) |

**File & test conventions:**
- Every `.blood` file starts with `namespace <pkg_ns>` (e.g. `namespace kite_ctx.core`). Subfolders inside `core/` (e.g. `core/cmd_filters/git.blood`) keep `namespace kite_ctx.core` (or nested `namespace kite_ctx.core.cmd_filters`) without a nested `package.blood`.
- Put tests in a sibling `<name>_tests.blood` file in the same folder & namespace.
- Sibling files in the same package + namespace can call each other's `priv` free functions directly; cross-package items MUST be `pub` (including `pub` on every struct field read cross-package).

---

## 2. Top 16 Rust -> Blood Syntax Traps (DO NOT MAKE THESE MISTAKES)

| Rust Habit (FORBIDDEN in Blood) | Blood v0.0.28 (WRITE THIS) |
| :--- | :--- |
| `use std::collections::HashMap;` | **NO `use`/`import`!** Use full dot paths (`std.text.join`, `kite_ctx.core.estimate_tokens`). Only `@prelude` (`Vec`, `Box`, `Option`, `Result`, `Map`, `Set`, `Ordering`, `NotFound`, `Malformed`) are bare. |
| `Option::Some(x)`, `u64::MAX` | Dot paths ONLY, leading dot for variants: `.Some(x)`, `.None`, `.Ok(x)`, `.Err(e)`, `std.u64.MAX` (or `Option.Some(x)` when type is unconstrained). |
| `let mut i = 0usize;` | `let` is ALREADY mutable; indices/lengths are `u64`: `let i: u64 = 0u64` (NO `mut` on `let`, NO `usize`). |
| `foo();` / `/* block */` | **NO trailing `;`** (one statement per line) and **NO `/* */` comments** (ONLY `//` and `///`). |
| `fn f<'a>(s: &'a str) -> &'a str` | **NO lifetimes or `&`!** Params borrow by default: `fn f(s: str) -> view str` or return owned `str`. |
| `x as u64` / `x as f64` | **NO `as` casts!** Write `x.to_u64()`, `x.to_i64()`, `x.to_f64()`, `x.to_u8()`, `x.to_u32()`. |
| `String::new()` / `a + &b` | Use `str` (`s.push(t)`, `"$a-$b"`, `"${expr}"`) or `std.bytes.Bytes` (`b.push_str(t)`, `b.to_str()?`). |
| `v.len` / `s.len` | Always method calls: `v.len()`, `s.len()`, `m.len()`, `b.len()`. |
| `foo(&mut buf, x)` | Repeat `mut` / `move` at call sites: `foo(mut buf, move x)` (dot-call receiver `mut` is automatic: `v.push(move x)`). |
| `fn f() -> Result<T, E>` with `needs` | Return type ALWAYS precedes `needs` and `fails`: `fn f(x: T) -> U needs { S } fails { E }`. |
| `\|x\| x.ok` / `\|a, b\| a.cmp(b)` | Closures use braces + `=>`: `xs.filter { x => x.ok }`, `rows.sort_by { a, b => a.cmp(b) }`, 0-arg `{ => expr }`. Parenthesize calls with brace closures inside `if`/`while`/`for`/`match` headers! |
| `#[derive(Clone, Debug, PartialEq)]` | `.clone()` is built-in (NEVER derive `Clone`!). Use `@derive(Copy, Eq, Ord, Show, std.Json)`. |
| `let region = ...; let test = ...;` | `region`, `recur`, `test`, and `self` are **reserved keywords**: write `r#region`, `r#recur`, `r#test`, and NEVER name a method receiver `self` (write `fn Foo.bar(mut f: Foo)` instead!). |
| `if let Some(v) = x { ... }` | Write `if x is .Some(v) { ... }` or `let .Some(v) = x else { return }`. (NEVER `if let`, NEVER `expr or { ... }` — use `catch { NotFound => ... }` or `??`). |
| `assert!(cond, "msg")` | `assert cond` takes ONLY ONE boolean expr (NEVER `assert false, msg`!). Use `std.test.fail_msg(msg)` or `std.test.assert_eq(label, got, want)`. |
| `v.get(i)` / `m.get(&k)` | `Vec.get(i)` and `Map.get(k)` **CLONE** and fail `NotFound`! Prefer zero-clone `v.get_view(i)` / `v[i]` and `m.get_view(k)` / `m.get_view_str(k)`. |
| `let s = text[a..b];` | Annotate `let s: view str = text[a..b]` for zero-alloc borrowed slice (and note `s[a..b]` traps `utf8_boundary` if splitting a multi-byte char!). |

---

## 3. Verified Core APIs (`std` + First-Party `pkg`)

### `str` & `std.text`
- Methods: `.len() -> u64`, `.byte(u64) -> u8`, `.is_empty() -> bool`, `.starts_with(str) -> bool`, `.ends_with(str) -> bool`, `.contains(str) -> bool`, `.find(str) -> u64 fails { NotFound }`, `.find_from(str, u64) -> u64 fails { NotFound }`, `mut .push(str)`, `.trim() -> str`, `.trim_view() -> view str`, `.split(str) -> Vec<str>`, `.lines() -> Vec<str>`, `.replace(str, str) -> str`, `.is_char_boundary(u64) -> bool`, `.floor_char_boundary(u64) -> u64`, `.chars() -> std.text.Chars`.
- Helpers: `std.text.join(Vec<str>, str) -> str`, `std.text.ascii_lower_str(str) -> str`, `std.text.eq_ignore_ascii_case(str, str) -> bool`, `std.text.decode_char(str, u64) -> std.text.Decoded` (fields `.c` and `.len`, so advance via `at += dec.len`), `std.text.from_utf8_slice([u8]) -> str fails { Malformed }`, `std.text.from_utf8_lossy([u8]) -> str`, `std.text.push_u64(mut s: str, u64)`, `std.text.push_i64(mut s: str, i64)`.
- **Always propagate failing calls with `?` even in tail/return position:** `fn open() -> Db fails { Err } { bsqlite.Database.open_memory_rw()? }` (omitting `?` causes `unhandled_failure`).
- **Static `move` destructors:** Call `std.r#test.TempDir.close(move td)` (NOT `td.close(move td)` which passes receiver twice!).
- **Zero-alloc line scanning:**
  ```blood
  let at: u64 = 0u64
  while at < src.len() {
      let start = at
      let end = std.bytes.next_line(src, mut at)
      let line: view str = src[start..end]
      // ...
  }
  ```

### `std.bytes.Bytes` (Fast Mutable Text/Byte Builder)
- `Bytes.new()`, `Bytes.with_capacity(u64)`, `.len() -> u64`, `.is_empty() -> bool`, `.view_of() -> [u8]`, `.clear()`
- `mut`: `.push_byte(u8)`, `.push_str(str)`, `.push_bytes([u8])`, `.push_u64(u64)`, `.push_i64(i64)`
- `.to_str() -> str fails { Malformed }` (returns owned `str`, do NOT `.clone()`), `std.bytes.Bytes.into_str(move b) -> str fails { Malformed }` (zero-copy transfer!).
- Scan helpers: `std.bytes.find_byte(d, from, to, b) -> u64` (returns `to` if missing), `std.bytes.find(d, from, to, needle) -> u64` (returns `to` if missing).

### `Vec<T>`, `Map<K, V>`, `Set<T>`, `std.OrderedMap<K, V>`
- `let v: Vec<str> = []`, `Vec.new<T>()`, `Vec.with_capacity<T>(cap)`, `Vec.filled<T>(n, move val)`
- `v.push(move x)`, `v.pop() -> T fails { NotFound }`, `v.clear()`, `v.truncate(n)`, `v.retain { x => ... }`, `v.sort()`, `v.sort_by { a, b => ... }`, `v.get_view(i) -> Option<view T>`, `v.get_cloned(i) -> Option<T>`, `v[i]` (borrows, traps OOB).
- `Map.new<K, V>()`, `m.insert(move k, move v)`, `m.remove(k) -> Option<V>`, `m.contains(k) -> bool`, `m.get_view(k) -> Option<view V>`, `m.get_view_str(k) -> Option<view V>`, `m.keys_view() -> [K]`, `m.for_each { k, v => ... }`.
- `Set.new<T>()`, `s.insert(move x) -> bool`, `s.remove(x) -> bool`, `s.contains(x) -> bool`, `s.items_view() -> [T]`.
- For untrusted input keys (HashDoS-safe): `std.SecureMap<K, V>`.

### Hashing & Encoding (`std.crypto`, `std.hash`, `std.enc`)
- SHA-256: `std.enc.hex_32(std.crypto.sha256(text))` -> 64-char lowercase hex `str`
- BLAKE3: `std.enc.hex_32(std.hash.blake3(text))` -> 64-char lowercase hex `str`
- Hex: `std.enc.hex_str(bytes) -> str`, `std.enc.hex_32([u8; 32]) -> str`, `std.enc.hex_decode_vec(s) -> Vec<u8> fails { Malformed }`
- Base64: `std.enc.base64_str(bytes, std.enc.Base64.Standard) -> str`, `std.enc.base64_decode_vec(s, std.enc.Base64.Standard) -> Vec<u8> fails { Malformed }`

### JSON (`std.json`)
- Structs/enums: `@derive(std.Json)` -> `std.json.encode(x) -> str`, `std.json.decode<T>(s) -> T fails { std.json.Bad }`.
- Dynamic DOM (`std.json.Value`):
  - `std.json.Value.parse(text) -> std.json.Value fails { std.json.Bad }`
  - `v.encode() -> str`
  - Variants: `.Null`, `.Bool { value }`, `.Number { value }`, `.Str { value }`, `.List { items }`, `.Object { keys, values }`
  - Zero-clone access: `v.get_view(key) -> Option<view Value>`, `v.at_view(i) -> Option<view Value>`, `v.as_str_view() -> Option<view str>`, `v.as_i64()`, `v.as_u64()`, `v.as_f64()`, `v.as_bool()`, `v.is_array()`, `v.is_object()`, `v.len()`.
- Streaming writer: `std.json.Writer.with_capacity(cap)`.

### Regex & Aho-Corasick (`regex`)
- Compile: `let m = regex.Matcher.compile(pattern, .{})?` (fails `{ regex.Refused }`).
- Match/find: `regex.is_match(m, s) -> bool`, `regex.find(m, s) -> Option<regex.Span>`, `regex.find_at(m, s, from) -> Option<regex.Span>`, `regex.find_all(m, s) -> buf<regex.Span>`.
- Captures: `m.captures(s) -> Option<regex.Captures>`, `m.captures_all(s) -> Vec<regex.Captures>`, `caps.group(idx) -> Option<(u64, u64)>`, `caps.named("name") -> Option<(u64, u64)>`, `caps.text(s, idx) -> Option<str>`.
- Aho-Corasick: `regex.aho_build(needles) -> Option<regex.AhoCorasick>`, `regex.aho_build_fold(needles, true)`.

### ANSI Stripping (`ansi`)
```blood
let out = std.bytes.Bytes.with_capacity(input.len())
let pending = ansi.Pending.None
ansi.strip_into(input, mut pending, ansi.Strip.All, mut out)
let clean = std.bytes.Bytes.into_str(move out)?
```

### SQLite + FTS5 + WAL (`bsqlite`)
- **`bsqlite.Database` is a LINEAR type!** Always immediately pair `open_*` with `defer bsqlite.Database.close(move db)`.
- Open: `bsqlite.Database.open_memory_rw()`, `bsqlite.Database.open_rw(path)`, `bsqlite.Database.open_writer(db_path, scratch_dir)`.
- DDL/DML/PRAGMA: `db.exec(sql)? -> Outcome`, `db.exec_params(sql, params)? -> i64`.
- SELECT: `db.query(sql)? -> RowSet`, `db.query_params(sql, params)? -> RowSet` (`db.query` is SELECT-only; never pass CREATE/INSERT to `db.query`). Read cells via `rows.rows[r].vals[c]` (`OwnedVal`) or `rows.cell(r, c)` (`Option<view OwnedVal>`), `rows.len()`, `rows.is_empty()`.
- Transactions: `db.transaction { mut db => ... }`, `db.transaction_immediate { mut db => ... }`, `db.set_busy_timeout(dur)`.
- Values: `bsqlite.OwnedVal.Null`, `.Int(i64)`, `.Real(f64)`, `.text(s)`, `.blob(bytes)`, `.bool(b)`; extractors `.as_i64()`, `.as_f64()`, `.as_str()`, `.as_blob()`, `.as_bool()`.
- In tests with `TempDir`: package needs `test_caps: [.Env]`, then `let td = std.r#test.TempDir.with_prefix("prefix-")?`, `let p = td.join("file")?`, `defer std.r#test.TempDir.close(move td)?`.

---

## 4. Verification Discipline for Every Worker

1. **Disjoint file ownership ONLY:** Edit ONLY the files assigned in your brief. Never modify `workspace.blood`, `package.blood`, or another worker's files.
2. **No silent placeholders:** Every ported function must implement real logic matching Rust `kite-ctx` semantics, with unit tests in `<module>_tests.blood` covering happy paths, edge cases, and Rust oracle parity cases.
3. **Run `blood check` and `blood test` on your files before finishing** using your worker's isolated `--db` directory (verified zero lock contention across parallel workers on Windows):
   ```powershell
   $env:Path = "$env:LOCALAPPDATA\Programs\Blood\bin;$env:LOCALAPPDATA\Programs\LLVM\bin;" + $env:Path
   Set-Location 'experiments/kite-ctx-blood'
   blood --db "$env:TEMP\blood-w-<worker_id>" check core/<your_file>.blood core/<your_file>_tests.blood
   blood --db "$env:TEMP\blood-w-<worker_id>" test core/<your_file>_tests.blood
   ```
   *(On Windows, run `blood` commands with `BypassSandbox: true` because Blood invokes `clang.exe`/`lld-link.exe` under `%LOCALAPPDATA%\Programs\LLVM\bin` and reads `%LOCALAPPDATA%\Programs\Blood\share\blood\std-store`.)*
4. **Never guess syntax or stdlib:** If `blood check` fails, read the exact diagnostic and inspect `docs/blood-ref/api-sigs/{std.sig,pkg.sig}` or `docs/blood-ref/references/{language,errors,traps}.md`.
