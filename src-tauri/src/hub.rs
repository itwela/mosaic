// Everything around the conversations: saved chats, sessions started outside
// Mosaic, the Paperclip team, pictures and videos, and Zen Studio.

use crate::engine::{expand, find_tool, user_path};
use base64::Engine as _;
use serde::Serialize;
use serde_json::{json, Value};
use std::collections::HashSet;
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::time::UNIX_EPOCH;
use tauri::{AppHandle, Manager};

async fn blocking<T: Send + 'static>(f: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
    tokio::task::spawn_blocking(f).await.map_err(|e| e.to_string())?
}

fn home() -> Result<PathBuf, String> {
    dirs::home_dir().ok_or_else(|| "Could not find your home folder.".into())
}

fn millis(path: &Path) -> u64 {
    std::fs::metadata(path)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

// ── Saved chats ──────────────────────────────────────────────────────────────
// One JSON file each, written whole and swapped in, so a crash mid-save can
// never leave half a conversation.

fn data_dir(app: &AppHandle, name: &str) -> Result<PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?.join(name);
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

fn safe_id(id: &str) -> Result<&str, String> {
    if !id.is_empty() && id.len() <= 64 && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
        Ok(id)
    } else {
        Err("That chat id isn't valid.".into())
    }
}

fn write_whole(path: &Path, text: &str) -> Result<(), String> {
    let tmp = path.with_extension(format!("{}.tmp", uuid::Uuid::new_v4()));
    let mut f = std::fs::File::create(&tmp).map_err(|e| e.to_string())?;
    f.write_all(text.as_bytes()).and_then(|_| f.sync_all()).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, path).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn chats_list(app: AppHandle) -> Result<Vec<Value>, String> {
    let dir = data_dir(&app, "chats")?;
    blocking(move || {
        let mut out = Vec::new();
        for entry in std::fs::read_dir(dir).map_err(|e| e.to_string())?.flatten() {
            let p = entry.path();
            if p.extension().and_then(|e| e.to_str()) != Some("json") { continue; }
            let Ok(text) = std::fs::read_to_string(&p) else { continue };
            let Ok(mut v) = serde_json::from_str::<Value>(&text) else { continue };
            if v["meta"].is_object() { out.push(v["meta"].take()); }
        }
        Ok(out)
    })
    .await
}

#[tauri::command]
pub async fn chat_load(id: String, app: AppHandle) -> Result<Value, String> {
    let path = data_dir(&app, "chats")?.join(format!("{}.json", safe_id(&id)?));
    blocking(move || serde_json::from_str(&std::fs::read_to_string(path).map_err(|e| e.to_string())?).map_err(|e| e.to_string())).await
}

#[tauri::command]
pub async fn chat_save(id: String, chat: String, app: AppHandle) -> Result<(), String> {
    let path = data_dir(&app, "chats")?.join(format!("{}.json", safe_id(&id)?));
    blocking(move || {
        let v: Value = serde_json::from_str(&chat).map_err(|e| e.to_string())?;
        if !v["meta"].is_object() { return Err("That chat has no details to save.".into()); }
        write_whole(&path, &chat)
    })
    .await
}

// Deleted chats are kept aside, so undo is always possible.
#[tauri::command]
pub async fn chat_delete(id: String, restore: Option<bool>, app: AppHandle) -> Result<(), String> {
    let name = format!("{}.json", safe_id(&id)?);
    let (live, gone) = (data_dir(&app, "chats")?.join(&name), data_dir(&app, "chats/deleted")?.join(&name));
    let (from, to) = if restore.unwrap_or(false) { (gone, live) } else { (live, gone) };
    blocking(move || if from.exists() { std::fs::rename(from, to).map_err(|e| e.to_string()) } else { Ok(()) }).await
}

// ── Conversations that started in a terminal ─────────────────────────────────

#[derive(Serialize)]
pub struct Past {
    provider: &'static str,
    id: String,
    title: String,
    cwd: String,
    at: u64,
    path: String,
}

fn text_of(content: &Value) -> String {
    match content {
        Value::String(s) => s.clone(),
        Value::Array(a) => a.iter().filter_map(|b| b["text"].as_str()).collect::<Vec<_>>().join("\n"),
        _ => String::new(),
    }
}

// Tool plumbing that is stored as if the person had typed it.
fn is_plumbing(t: &str) -> bool {
    let t = t.trim_start();
    t.is_empty() || t.starts_with('<') || t.starts_with("Caveat:") || t.starts_with("# AGENTS.md") || t.starts_with("[Request interrupted")
}

fn shorten(s: &str, n: usize) -> String {
    let one = s.split_whitespace().collect::<Vec<_>>().join(" ");
    if one.chars().count() <= n { one } else { one.chars().take(n - 1).collect::<String>().trim_end().to_string() + "…" }
}

fn newest(root: PathBuf, depth: usize, limit: usize) -> Vec<(u64, PathBuf)> {
    fn walk(dir: &Path, depth: usize, out: &mut Vec<(u64, PathBuf)>) {
        let Ok(entries) = std::fs::read_dir(dir) else { return };
        for e in entries.flatten() {
            let p = e.path();
            match e.file_type() {
                Ok(t) if t.is_dir() && depth > 0 => walk(&p, depth - 1, out),
                Ok(t) if t.is_file() && p.extension().is_some_and(|x| x == "jsonl") => out.push((millis(&p), p)),
                _ => {}
            }
        }
    }
    let mut out = Vec::new();
    walk(&root, depth, &mut out);
    out.sort_by(|a, b| b.0.cmp(&a.0));
    out.truncate(limit);
    out
}

fn claude_past(at: u64, path: PathBuf) -> Option<Past> {
    let id = path.file_stem()?.to_str()?.to_string();
    let (mut first, mut title, mut cwd) = (String::new(), String::new(), String::new());
    for (i, line) in BufReader::new(std::fs::File::open(&path).ok()?).lines().map_while(Result::ok).enumerate() {
        if i > 4000 || (!title.is_empty() && !first.is_empty() && i > 400) { break; }
        // Cheap test first: these files can be tens of megabytes.
        let wanted = line.contains("\"ai-title\"") || (first.is_empty() && line.contains("\"type\":\"user\""));
        if !wanted { continue; }
        let Ok(v) = serde_json::from_str::<Value>(&line) else { continue };
        if v["type"] == "ai-title" {
            if let Some(t) = v["aiTitle"].as_str() { title = t.to_string(); }
        } else if v["type"] == "user" && v["isMeta"] != true && v["isSidechain"] != true {
            // `claude -p` runs are other programs talking, not a person.
            if v["entrypoint"].as_str().is_some_and(|e| e.starts_with("sdk")) { return None; }
            let t = text_of(&v["message"]["content"]);
            if cwd.is_empty() { cwd = v["cwd"].as_str().unwrap_or("").to_string(); }
            if !is_plumbing(&t) { first = shorten(&t, 90); }
        }
    }
    if first.is_empty() { return None; }
    Some(Past { provider: "claude", id, title: if title.is_empty() { first } else { title }, cwd, at, path: path.to_string_lossy().into_owned() })
}

fn codex_past(at: u64, path: PathBuf) -> Option<Past> {
    let (mut id, mut cwd) = (String::new(), String::new());
    for (i, line) in BufReader::new(std::fs::File::open(&path).ok()?).lines().map_while(Result::ok).enumerate() {
        if i > 200 { break; }
        let Ok(v) = serde_json::from_str::<Value>(&line) else { continue };
        let p = &v["payload"];
        if v["type"] == "session_meta" {
            if p["source"] == "exec" || p["originator"].as_str().is_some_and(|o| o.contains("exec") || o == "mosaic") || p["source"].is_object() { return None; }
            id = p["id"].as_str()?.to_string();
            cwd = p["cwd"].as_str().unwrap_or("").to_string();
        } else if v["type"] == "response_item" && p["type"] == "message" && p["role"] == "user" {
            let t = text_of(&p["content"]);
            if !is_plumbing(&t) && !id.is_empty() {
                return Some(Past { provider: "gpt", id, title: shorten(&t, 90), cwd, at, path: path.to_string_lossy().into_owned() });
            }
        }
    }
    None
}

#[tauri::command]
pub async fn past_sessions() -> Result<Vec<Past>, String> {
    blocking(|| {
        let h = home()?;
        let claude = std::thread::spawn({
            let h = h.clone();
            move || newest(h.join(".claude/projects"), 1, 60).into_iter().filter_map(|(t, p)| claude_past(t, p)).collect::<Vec<_>>()
        });
        let mut all: Vec<Past> = newest(h.join(".codex/sessions"), 3, 120).into_iter().filter_map(|(t, p)| codex_past(t, p)).collect();
        all.extend(claude.join().unwrap_or_default());
        all.sort_by(|a, b| b.at.cmp(&a.at));
        all.truncate(60);
        Ok(all)
    })
    .await
}

#[derive(Serialize)]
pub struct Said {
    role: &'static str,
    text: String,
}

// What was said so far, without the tool chatter, newest 80 messages.
#[tauri::command]
pub async fn past_read(provider: String, path: String) -> Result<Vec<Said>, String> {
    blocking(move || {
        let h = home()?;
        let root = h.join(if provider == "claude" { ".claude/projects" } else { ".codex/sessions" });
        let real = std::fs::canonicalize(&path).map_err(|e| e.to_string())?;
        if !real.starts_with(std::fs::canonicalize(root).map_err(|e| e.to_string())?) { return Err("That isn't a saved conversation.".into()); }
        let mut out: Vec<Said> = Vec::new();
        for line in BufReader::new(std::fs::File::open(real).map_err(|e| e.to_string())?).lines().map_while(Result::ok) {
            if provider == "claude" && !(line.contains("\"type\":\"user\"") || line.contains("\"type\":\"assistant\"")) { continue; }
            let Ok(v) = serde_json::from_str::<Value>(&line) else { continue };
            let (role, content) = if provider == "claude" {
                if v["isMeta"] == true || v["isSidechain"] == true { continue; }
                (v["type"].as_str().unwrap_or("").to_string(), &v["message"]["content"])
            } else {
                if v["type"] != "response_item" || v["payload"]["type"] != "message" { continue; }
                (v["payload"]["role"].as_str().unwrap_or("").to_string(), &v["payload"]["content"])
            };
            let role = match role.as_str() { "user" => "you", "assistant" => "ai", _ => continue };
            let text = text_of(content);
            if text.trim().is_empty() || (role == "you" && is_plumbing(&text)) { continue; }
            match out.last_mut() {
                Some(last) if last.role == role => { last.text.push_str("\n\n"); last.text.push_str(&text); }
                _ => out.push(Said { role, text }),
            }
        }
        let skip = out.len().saturating_sub(80);
        Ok(out.split_off(skip))
    })
    .await
}

// ── The team: Paperclip on this computer ─────────────────────────────────────

fn curl(args: &[&str], headers: &[String], seconds: u32) -> Result<(u16, Vec<u8>), String> {
    let time = seconds.to_string();
    // Headers go through stdin so keys never show up in `ps`.
    let mut child = Command::new("/usr/bin/curl")
        .args(["-sS", "--max-time", &time, "-H", "@-", "-w", "\n%{http_code}"])
        .args(args)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| e.to_string())?;
    child.stdin.take().unwrap().write_all(headers.join("\n").as_bytes()).map_err(|e| e.to_string())?;
    let out = child.wait_with_output().map_err(|e| e.to_string())?;
    if !out.status.success() {
        return Err(if out.status.code() == Some(7) { "offline".into() } else { String::from_utf8_lossy(&out.stderr).trim().to_string() });
    }
    let cut = out.stdout.iter().rposition(|b| *b == b'\n').ok_or("no answer")?;
    let code = String::from_utf8_lossy(&out.stdout[cut + 1..]).trim().parse().unwrap_or(0);
    Ok((code, out.stdout[..cut].to_vec()))
}

fn answer(code: u16, body: Vec<u8>) -> Result<Value, String> {
    let v: Value = if body.is_empty() { Value::Null } else { serde_json::from_slice(&body).map_err(|_| "That answer didn't make sense.".to_string())? };
    if (200..300).contains(&code) { return Ok(v); }
    let detail = &v["detail"];
    let why = v["error"].as_str().or(v["message"].as_str()).or(detail.as_str()).or(detail[0]["msg"].as_str()).unwrap_or("").to_string();
    Err(if why.is_empty() { format!("It answered with error {code}.") } else { why })
}

fn team_path_ok(path: &str) -> bool {
    path.starts_with('/') && !path.contains("..") && !path.contains("//") && path.chars().all(|c| c.is_ascii_alphanumeric() || "/-_?=&,.%".contains(c))
}

#[tauri::command]
pub async fn team(path: String, method: Option<String>, body: Option<Value>) -> Result<Value, String> {
    if !team_path_ok(&path) { return Err("That request isn't allowed.".into()); }
    let method = method.unwrap_or_else(|| "GET".into());
    if !matches!(method.as_str(), "GET" | "POST" | "PATCH") { return Err("That request isn't allowed.".into()); }
    blocking(move || {
        let url = format!("http://127.0.0.1:3100/api{path}");
        let text = body.map(|b| b.to_string());
        let mut args = vec!["-X", method.as_str()];
        if let Some(t) = &text { args.extend(["--data-raw", t.as_str()]); }
        args.push(&url);
        let (code, out) = curl(&args, &["Content-Type: application/json".into()], 12)?;
        answer(code, out)
    })
    .await
}

// ── Project photos ───────────────────────────────────────────────────────────
// A picture you choose for a project is copied here, so it stays if the
// original moves, and handed back as a JPEG at the size a tile or the wall needs.

fn photo_dir() -> Result<PathBuf, String> {
    let dir = home()?.join("Library/Application Support/Mosaic/Project photos");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

fn sips_jpeg(from: &Path, to: &Path, size: u32) -> Result<(), String> {
    let out = Command::new("sips").args(["-s", "format", "jpeg", "-s", "formatOptions", "84", "-Z", &size.to_string()]).arg(from).arg("--out").arg(to).output().map_err(|e| e.to_string())?;
    if out.status.success() { Ok(()) } else { Err("That file isn't a picture Mosaic can use.".into()) }
}

#[tauri::command]
pub async fn project_photo(path: String) -> Result<String, String> {
    blocking(move || {
        use std::hash::{Hash, Hasher};
        let from = PathBuf::from(&path);
        let meta = std::fs::metadata(&from).map_err(|_| "Mosaic couldn't open that picture.".to_string())?;
        if !meta.is_file() || !matches!(ext(&from).as_str(), "png" | "jpg" | "jpeg" | "webp" | "heic" | "gif" | "tif" | "tiff") { return Err("Choose a picture: PNG, JPEG, HEIC or WebP.".into()); }
        let mut h = std::collections::hash_map::DefaultHasher::new();
        path.hash(&mut h); meta.len().hash(&mut h); meta.modified().ok().hash(&mut h);
        let to = photo_dir()?.join(format!("{:x}.jpg", h.finish()));
        if !to.exists() { sips_jpeg(&from, &to, 2560)?; }
        Ok(to.to_string_lossy().into_owned())
    })
    .await
}

#[tauri::command]
pub async fn photo_data(path: String, size: u32) -> Result<String, String> {
    blocking(move || {
        let dir = photo_dir()?;
        let file = PathBuf::from(&path);
        if file.parent() != Some(dir.as_path()) || ext(&file) != "jpg" { return Err("That picture isn't one of your project photos.".into()); }
        let size = size.clamp(64, 2560);
        let small = std::env::temp_dir().join("mosaic-project-photos");
        std::fs::create_dir_all(&small).map_err(|e| e.to_string())?;
        let out = small.join(format!("{}-{size}.jpg", file.file_stem().and_then(|x| x.to_str()).unwrap_or("photo")));
        if !out.exists() { sips_jpeg(&file, &out, size)?; }
        let bytes = std::fs::read(out).map_err(|e| e.to_string())?;
        Ok(format!("data:image/jpeg;base64,{}", base64::engine::general_purpose::STANDARD.encode(bytes)))
    })
    .await
}

// ── Pictures and videos ──────────────────────────────────────────────────────

const SHOW: [&str; 14] = ["png", "jpg", "jpeg", "webp", "gif", "heic", "svg", "mp4", "mov", "webm", "m4v", "mp3", "wav", "pdf"];

fn ext(path: &Path) -> String {
    path.extension().and_then(|e| e.to_str()).unwrap_or("").to_lowercase()
}

fn made_dir() -> Result<PathBuf, String> {
    let dir = home()?.join("Pictures/Mosaic");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

#[derive(Serialize)]
pub struct FileInfo {
    path: String,
    exists: bool,
    folder: bool,
    size: u64,
    at: u64,
}

// Says what a path is, and lets the window show it if it is a picture, video,
// sound or PDF. Nothing else on disk ever becomes readable to the window.
#[tauri::command]
pub async fn file_info(paths: Vec<String>, base: Option<String>, app: AppHandle) -> Result<Vec<FileInfo>, String> {
    blocking(move || {
        Ok(paths
            .into_iter()
            .take(60)
            .map(|given| {
                let mut p = expand(&given);
                if p.is_relative() {
                    if let Some(b) = &base { p = expand(b).join(p); }
                }
                let meta = std::fs::metadata(&p).ok();
                if meta.as_ref().is_some_and(|m| m.is_file()) && SHOW.contains(&ext(&p).as_str()) {
                    let _ = app.asset_protocol_scope().allow_file(&p);
                }
                FileInfo {
                    exists: meta.is_some(),
                    folder: meta.as_ref().is_some_and(|m| m.is_dir()),
                    size: meta.as_ref().map(|m| m.len()).unwrap_or(0),
                    at: millis(&p),
                    path: p.to_string_lossy().into_owned(),
                }
            })
            .collect())
    })
    .await
}

#[tauri::command]
pub async fn reveal_path(path: String) -> Result<(), String> {
    let p = expand(&path);
    if !p.exists() { return Err("That file isn't there any more.".into()); }
    blocking(move || Command::new("/usr/bin/open").arg("-R").arg(p).status().map(|_| ()).map_err(|e| e.to_string())).await
}

fn clean_name(name: &str) -> String {
    let s: String = name.chars().map(|c| if c.is_alphanumeric() || " -_.".contains(c) { c } else { ' ' }).collect();
    let s = s.split_whitespace().collect::<Vec<_>>().join(" ");
    let s: String = s.trim_start_matches(['.', ' ']).chars().take(60).collect();
    if s.trim().is_empty() { "Untitled".into() } else { s.trim().to_string() }
}

fn free_path(dir: &Path, name: &str, ext: &str) -> PathBuf {
    let stem = clean_name(name);
    let mut p = dir.join(format!("{stem}.{ext}"));
    let mut n = 2;
    while p.exists() {
        p = dir.join(format!("{stem} {n}.{ext}"));
        n += 1;
    }
    p
}

// A pasted or dropped picture becomes a real file, so every AI can open it.
#[tauri::command]
pub async fn attach_data(name: String, data: String, app: AppHandle) -> Result<String, String> {
    let dir = data_dir(&app, "attachments")?;
    blocking(move || {
        let bytes = base64::engine::general_purpose::STANDARD.decode(data).map_err(|e| e.to_string())?;
        if bytes.len() > 60 * 1024 * 1024 { return Err("That file is too big to attach here. Drag it from Finder instead.".into()); }
        let given = Path::new(&name);
        let e = ext(given);
        let e = if e.is_empty() || !e.chars().all(|c| c.is_ascii_alphanumeric()) { "png".into() } else { e };
        let stamp = std::time::SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
        let path = free_path(&dir, &format!("{} {stamp}", given.file_stem().and_then(|s| s.to_str()).unwrap_or("pasted")), &e);
        std::fs::write(&path, bytes).map_err(|e| e.to_string())?;
        Ok(path.to_string_lossy().into_owned())
    })
    .await
}

// Copy something an AI made into Pictures/Mosaic, where a person would look for it.
#[tauri::command]
pub async fn keep_file(path: String, name: String) -> Result<String, String> {
    blocking(move || {
        let from = expand(&path);
        let e = ext(&from);
        if !SHOW.contains(&e.as_str()) { return Err("Only pictures, videos, sounds and PDFs can be kept.".into()); }
        let to = free_path(&made_dir()?, &name, &e);
        std::fs::copy(from, &to).map_err(|e| e.to_string())?;
        Ok(to.to_string_lossy().into_owned())
    })
    .await
}

#[derive(Serialize)]
pub struct Made {
    path: String,
    name: String,
    at: u64,
    size: u64,
    from: &'static str,
    /// Width over height, so the Library can hold each picture's place before it loads.
    ratio: Option<f64>,
}

/// A PNG's shape from its first 24 bytes, without decoding it.
fn png_ratio(p: &Path) -> Option<f64> {
    use std::io::Read;
    let mut b = [0u8; 24];
    std::fs::File::open(p).ok()?.read_exact(&mut b).ok()?;
    if &b[..8] != b"\x89PNG\r\n\x1a\n" || &b[12..16] != b"IHDR" { return None; }
    let n = |i: usize| u32::from_be_bytes([b[i], b[i + 1], b[i + 2], b[i + 3]]) as f64;
    (n(16) > 0.0 && n(20) > 0.0).then(|| n(16) / n(20))
}

#[tauri::command]
pub async fn library_list(app: AppHandle) -> Result<Vec<Made>, String> {
    blocking(move || {
        fn walk(dir: &Path, depth: usize, from: &'static str, out: &mut Vec<Made>) {
            let Ok(entries) = std::fs::read_dir(dir) else { return };
            for e in entries.flatten() {
                let p = e.path();
                let Ok(m) = std::fs::metadata(&p) else { continue };
                if m.is_dir() {
                    if depth > 0 { walk(&p, depth - 1, from, out); }
                } else if SHOW.contains(&ext(&p).as_str()) {
                    out.push(Made { at: millis(&p), size: m.len(), name: p.file_stem().unwrap_or_default().to_string_lossy().into_owned(), path: p.to_string_lossy().into_owned(), from, ratio: None });
                }
            }
        }
        let mut out = Vec::new();
        walk(&made_dir()?, 2, "mosaic", &mut out);
        walk(&home()?.join(".codex/generated_images"), 2, "gpt", &mut out);
        out.sort_by(|a, b| b.at.cmp(&a.at));
        // A picture made here is copied out of Codex's folder: list it once.
        let kept: HashSet<u64> = out.iter().filter(|m| m.from == "mosaic").map(|m| m.size).collect();
        out.retain(|m| m.from == "mosaic" || !kept.contains(&m.size));
        out.truncate(1500);
        for m in &mut out { m.ratio = png_ratio(Path::new(&m.path)); }
        let scope = app.asset_protocol_scope();
        let _ = scope.allow_directory(made_dir()?, true);
        let _ = scope.allow_directory(home()?.join(".codex/generated_images"), true);
        Ok(out)
    })
    .await
}

#[tauri::command]
pub async fn library_trash(path: String) -> Result<(), String> {
    blocking(move || {
        let p = std::fs::canonicalize(expand(&path)).map_err(|e| e.to_string())?;
        if !p.starts_with(std::fs::canonicalize(made_dir()?).map_err(|e| e.to_string())?) { return Err("Mosaic only tidies its own folder. Use Show in Finder for this one.".into()); }
        let to = free_path(&home()?.join(".Trash"), &p.file_stem().unwrap_or_default().to_string_lossy(), &ext(&p));
        std::fs::rename(p, to).map_err(|e| e.to_string())
    })
    .await
}

// The fal key: one saved in Mosaic's settings wins, otherwise the one Zen Studio
// already uses. It is read when needed and never handed to the window.
fn fal_key() -> Option<(String, &'static str)> {
    if let Some(k) = crate::agents::saved_key("fal") { return Some((k, "mosaic")); }
    let env = std::fs::read_to_string(zen_dir()?.join(".env.local")).ok()?;
    env.lines()
        .find_map(|l| l.trim().strip_prefix("FAL_KEY=").map(|v| v.trim().trim_matches(['"', '\'']).to_string()))
        .filter(|k| !k.is_empty())
        .map(|k| (k, "zen"))
}

#[tauri::command]
pub async fn fal_ready() -> Option<String> {
    tokio::task::spawn_blocking(|| fal_key().map(|(_, from)| from.to_string())).await.ok().flatten()
}

fn fal_headers() -> Result<Vec<String>, String> {
    let (key, _) = fal_key().ok_or("no-key")?;
    Ok(vec![format!("Authorization: Key {key}"), "Content-Type: application/json".into()])
}

// Only what Studio offers, so nothing else can ever be billed from here.
const FAL_MODELS: [&str; 6] = [
    "alibaba/happy-wan/text-to-video",
    "alibaba/happy-wan/image-to-video",
    "alibaba/happy-wan/reference-to-video",
    "fal-ai/flux-2-pro",
    "fal-ai/nano-banana-pro",
    "fal-ai/nano-banana-pro/edit",
];

fn data_uri(path: &str) -> Result<String, String> {
    let p = expand(path);
    let mime = match ext(&p).as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        _ => return Err("Use a PNG, JPG or WebP picture.".into()),
    };
    let bytes = std::fs::read(&p).map_err(|e| e.to_string())?;
    if bytes.len() > 20 * 1024 * 1024 { return Err("That picture is over 20 MB. Use a smaller one.".into()); }
    Ok(format!("data:{mime};base64,{}", base64::engine::general_purpose::STANDARD.encode(bytes)))
}

#[tauri::command]
pub async fn fal_start(model: String, mut input: Value, pictures: Vec<String>, picture_field: Option<String>) -> Result<Value, String> {
    if !FAL_MODELS.contains(&model.as_str()) { return Err("Studio doesn't offer that model.".into()); }
    blocking(move || {
        let headers = fal_headers()?;
        if let Some(field) = picture_field.filter(|_| !pictures.is_empty()) {
            let uris = pictures.iter().map(|p| data_uri(p)).collect::<Result<Vec<_>, _>>()?;
            input[&field] = if field.ends_with('s') { json!(uris) } else { json!(uris[0]) };
        }
        // Pictures make this far too long for a command line.
        let tmp = std::env::temp_dir().join(format!("mosaic-fal-{}.json", uuid::Uuid::new_v4()));
        std::fs::write(&tmp, input.to_string()).map_err(|e| e.to_string())?;
        let arg = format!("@{}", tmp.display());
        let url = format!("https://queue.fal.run/{model}");
        let sent = curl(&["-X", "POST", "--data-binary", &arg, &url], &headers, 120);
        let _ = std::fs::remove_file(&tmp);
        let (code, out) = sent?;
        let v = answer(code, out)?;
        Ok(json!({ "status_url": v["status_url"], "response_url": v["response_url"], "request_id": v["request_id"] }))
    })
    .await
}

fn fal_url_ok(url: &str) -> bool {
    url.starts_with("https://queue.fal.run/") && url.chars().all(|c| c.is_ascii_alphanumeric() || ":/-_.?=&".contains(c))
}

#[tauri::command]
pub async fn fal_check(url: String) -> Result<Value, String> {
    if !fal_url_ok(&url) { return Err("That isn't a fal request.".into()); }
    blocking(move || {
        let (code, out) = curl(&[&url], &fal_headers()?, 30)?;
        let hopeless = (400..500).contains(&code) && !matches!(code, 401 | 403 | 408 | 429);
        // Only a clear no from fal ends a job that may already be paid for.
        answer(code, out).map_err(|e| if hopeless { format!("final: {e}") } else { e })
    })
    .await
}

fn media_host_ok(url: &str) -> bool {
    let Some(rest) = url.strip_prefix("https://") else { return false };
    let host = rest.split(['/', '?', '#']).next().unwrap_or("");
    !host.contains(['@', ':']) && (host.ends_with(".fal.media") || host == "fal.media" || host.ends_with(".fal.ai") || host.ends_with(".fal.run"))
}

// Finished work is downloaded straight away: fal's links do not last for ever.
#[tauri::command]
pub async fn fal_download(url: String, name: String) -> Result<String, String> {
    if !media_host_ok(&url) { return Err("That file isn't coming from fal.".into()); }
    blocking(move || {
        let e = ext(Path::new(url.split(['?', '#']).next().unwrap_or("")));
        let e = if SHOW.contains(&e.as_str()) { e } else { "mp4".into() };
        let path = free_path(&made_dir()?, &name, &e);
        let part = path.with_extension(format!("{e}.part"));
        let part_s = part.to_string_lossy().into_owned();
        let (code, _) = curl(&["--proto", "=https", "-o", &part_s, &url], &[], 600)?;
        if code != 200 {
            let _ = std::fs::remove_file(&part);
            return Err(format!("The download failed with error {code}."));
        }
        std::fs::rename(&part, &path).map_err(|e| e.to_string())?;
        Ok(path.to_string_lossy().into_owned())
    })
    .await
}

// ── Zen Studio ───────────────────────────────────────────────────────────────

static ZEN: Mutex<Option<Child>> = Mutex::new(None);

fn zen_dir() -> Option<PathBuf> {
    let h = dirs::home_dir()?;
    ["Desktop/Code/zen-studio", "Code/zen-studio", "zen-studio"].iter().map(|d| h.join(d)).find(|d| d.join("package.json").is_file())
}

#[tauri::command]
pub async fn zen_status() -> Value {
    tokio::task::spawn_blocking(|| {
        let up = std::net::TcpStream::connect_timeout(&([127, 0, 0, 1], 3003).into(), std::time::Duration::from_millis(400)).is_ok()
            || std::net::TcpStream::connect_timeout(&(std::net::Ipv6Addr::LOCALHOST, 3003).into(), std::time::Duration::from_millis(400)).is_ok();
        json!({ "up": up, "installed": zen_dir().is_some() })
    })
    .await
    .unwrap_or(Value::Null)
}

#[tauri::command]
pub async fn zen_start() -> Result<(), String> {
    blocking(|| {
        let mut slot = ZEN.lock().unwrap();
        if let Some(c) = slot.as_mut() {
            if matches!(c.try_wait(), Ok(None)) { return Ok(()); }
        }
        let dir = zen_dir().ok_or("Zen Studio isn't on this computer.")?;
        let npm = find_tool("npm").ok_or("Zen Studio needs Node.js, and it isn't installed.")?;
        let mut cmd = Command::new(npm);
        cmd.args(["run", "dev", "--", "-p", "3003"]).current_dir(dir).env("PATH", user_path()).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
        #[cfg(unix)]
        {
            use std::os::unix::process::CommandExt;
            cmd.process_group(0);
        }
        *slot = Some(cmd.spawn().map_err(|e| e.to_string())?);
        Ok(())
    })
    .await
}

// Only the copy Mosaic started.
pub fn zen_stop() {
    if let Some(mut c) = ZEN.lock().unwrap().take() {
        if matches!(c.try_wait(), Ok(None)) {
            #[cfg(unix)]
            let _ = Command::new("/bin/kill").args(["-TERM", "--", &format!("-{}", c.id())]).stderr(Stdio::null()).status();
            let _ = c.kill();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_png_gives_its_shape_and_anything_else_gives_none() {
        let p = std::env::temp_dir().join(format!("mosaic-ratio-{}.png", std::process::id()));
        let mut b = b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR".to_vec();
        b.extend(1536u32.to_be_bytes()); b.extend(1024u32.to_be_bytes());
        std::fs::write(&p, &b).unwrap();
        assert_eq!(png_ratio(&p), Some(1.5));
        std::fs::write(&p, b"not a picture, just some words").unwrap();
        assert_eq!(png_ratio(&p), None);
        std::fs::remove_file(&p).unwrap();
        assert_eq!(png_ratio(&p), None);
    }

    #[test]
    fn team_requests_stay_inside_the_api() {
        assert!(team_path_ok("/companies/ab-1/issues?status=done,in_review"));
        for bad in ["companies", "/../secrets", "/a//b", "/a b", "/a@evil.com", "/a#x", "/\n"] { assert!(!team_path_ok(bad), "{bad}"); }
    }

    #[test]
    fn only_fal_is_contacted_with_the_key_or_downloaded_from() {
        assert!(fal_url_ok("https://queue.fal.run/alibaba/happy-wan/requests/ab-1/status"));
        assert!(!fal_url_ok("https://queue.fal.run.evil.com/x"));
        assert!(!fal_url_ok("http://queue.fal.run/x"));
        assert!(media_host_ok("https://v3.fal.media/files/a/b.mp4"));
        for bad in ["https://evil.com/.fal.media", "https://x.fal.media@evil.com/a.mp4", "http://v3.fal.media/a", "https://evilfal.media/a", "file:///etc/passwd"] { assert!(!media_host_ok(bad), "{bad}"); }
    }

    #[test]
    fn names_are_safe_and_never_overwrite() {
        assert_eq!(clean_name("../../a lantern, at night!"), "a lantern at night");
        assert_eq!(clean_name("///"), "Untitled");
        let dir = std::env::temp_dir().join(format!("mosaic-names-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(free_path(&dir, "boat", "png"), b"1").unwrap();
        assert_eq!(free_path(&dir, "boat", "png").file_name().unwrap(), "boat 2.png");
        std::fs::remove_dir_all(dir).unwrap();
        assert!(safe_id("../x").is_err() && safe_id("").is_err() && safe_id("a1-b2").is_ok());
    }

    #[test]
    fn past_claude_sessions_use_their_title_and_skip_programs() {
        let dir = std::env::temp_dir().join(format!("mosaic-past-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let person = dir.join("aa.jsonl");
        std::fs::write(&person, [
            r#"{"type":"user","isMeta":true,"cwd":"/w","message":{"content":"hidden"}}"#,
            r#"{"type":"user","entrypoint":"cli","cwd":"/w","message":{"content":"<command-name>/clear</command-name>"}}"#,
            r#"{"type":"user","entrypoint":"cli","cwd":"/w","message":{"content":[{"type":"text","text":"Fix the   menu"}]}}"#,
            r#"{"type":"ai-title","aiTitle":"Menu repair"}"#,
        ].join("\n")).unwrap();
        let p = claude_past(5, person).unwrap();
        assert_eq!((p.title.as_str(), p.cwd.as_str(), p.id.as_str()), ("Menu repair", "/w", "aa"));
        let program = dir.join("bb.jsonl");
        std::fs::write(&program, r#"{"type":"user","entrypoint":"sdk-cli","cwd":"/w","message":{"content":"hi"}}"#).unwrap();
        assert!(claude_past(5, program).is_none());
        std::fs::remove_dir_all(dir).unwrap();
    }
}
