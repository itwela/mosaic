// The engine: one warm, two-way session per (conversation, AI).
//
// Mosaic talks to the AI tools people already have signed in (Claude Code, Codex,
// Antigravity, Grok, OpenCode) through each tool's own structured protocol, so
// nobody needs an API key and every one of them can stop and ask permission.
// This file only finds the tools, starts them and moves lines; the meaning of
// those lines lives in src/ai/protocol.ts where it can be tested.

use serde::Serialize;
use std::collections::HashMap;
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, State};

struct Session {
    child: Arc<Mutex<Child>>,
    stdin: Option<ChildStdin>,
    // Tells a replaced session's reader thread that its exit is old news.
    serial: u64,
}

#[derive(Default)]
pub struct Engine {
    sessions: Arc<Mutex<HashMap<String, Session>>>,
    serial: Mutex<u64>,
}

#[derive(Clone, Serialize)]
struct LineEvent<'a> {
    id: &'a str,
    line: &'a str,
}

#[derive(Clone, Serialize)]
struct ExitEvent<'a> {
    id: &'a str,
    code: Option<i32>,
    error: String,
}

// ── Finding the tools ────────────────────────────────────────────────────────

// An app opened from the Dock gets almost no PATH, so ask the user's own login
// shell once. Interactive too: nvm and friends are usually set up in .zshrc.
#[cfg(windows)]
const SEP: char = ';';
#[cfg(not(windows))]
const SEP: char = ':';

// Windows apps get the full user PATH from Explorer, so there is no shell to ask.
#[cfg(windows)]
pub fn user_path() -> &'static str {
    static PATH: OnceLock<String> = OnceLock::new();
    PATH.get_or_init(|| {
        let mut dirs: Vec<String> = std::env::var("PATH").unwrap_or_default().split(SEP).map(str::to_string).collect();
        if let Some(home) = dirs::home_dir() {
            for d in [".local\\bin", ".bun\\bin", ".opencode\\bin", ".grok\\bin", "AppData\\Roaming\\npm", "AppData\\Local\\agy\\bin"] {
                dirs.push(home.join(d).to_string_lossy().into_owned());
            }
        }
        let mut seen = std::collections::HashSet::new();
        dirs.retain(|d| !d.is_empty() && seen.insert(d.to_lowercase()));
        dirs.join(";")
    })
}

#[cfg(not(windows))]
pub fn user_path() -> &'static str {
    static PATH: OnceLock<String> = OnceLock::new();
    PATH.get_or_init(|| {
        let mut dirs: Vec<String> = shell_path().unwrap_or_default().split(':').map(str::to_string).collect();
        dirs.extend(std::env::var("PATH").unwrap_or_default().split(':').map(str::to_string));
        if let Some(home) = dirs::home_dir() {
            for d in [".local/bin", ".bun/bin", ".opencode/bin", ".grok/bin", ".npm-global/bin", "bin"] {
                dirs.push(home.join(d).to_string_lossy().into_owned());
            }
        }
        for d in ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin", "/usr/sbin", "/sbin"] {
            dirs.push(d.to_string());
        }
        let mut seen = std::collections::HashSet::new();
        dirs.retain(|d| !d.is_empty() && seen.insert(d.clone()));
        dirs.join(":")
    })
}

#[cfg(not(windows))]
fn shell_path() -> Option<String> {
    let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".into());
    let mut child = Command::new(shell)
        .args(["-lic", "printf '\\n__MOSAIC_PATH__%s\\n' \"$PATH\""])
        .env("SHELL_SESSIONS_DISABLE", "1")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .ok()?;
    let out = child.stdout.take()?;
    let (tell, hear) = std::sync::mpsc::channel();
    // Stop at our own line: something a profile left running can hold the pipe open for ever.
    std::thread::spawn(move || {
        for line in BufReader::new(out).split(b'\n').map_while(Result::ok) {
            if let Some(p) = String::from_utf8_lossy(&line).strip_prefix("__MOSAIC_PATH__") {
                let _ = tell.send(p.to_string());
                return;
            }
        }
    });
    // A shell profile that waits for something must not hold the app up.
    let path = hear.recv_timeout(Duration::from_secs(8)).ok();
    let until = Instant::now() + Duration::from_millis(300);
    while matches!(child.try_wait(), Ok(None)) && Instant::now() < until { std::thread::sleep(Duration::from_millis(20)); }
    if matches!(child.try_wait(), Ok(None)) { let _ = child.kill(); }
    let _ = child.wait();
    path
}

#[cfg(not(windows))]
pub fn find_tool(name: &str) -> Option<PathBuf> {
    user_path().split(':').map(|d| Path::new(d).join(name)).find(|p| p.is_file())
}

// npm leaves both `codex` (a sh script) and `codex.cmd` side by side: only the
// .exe/.cmd ones run on Windows.
#[cfg(windows)]
pub fn find_tool(name: &str) -> Option<PathBuf> {
    user_path().split(SEP)
        .flat_map(|d| ["exe", "cmd", "bat"].map(|e| Path::new(d).join(format!("{name}.{e}"))))
        .find(|p| p.is_file())
}

/// A Command that runs the tool at `path`. On Windows an npm .cmd shim is run as
/// `node script.js` instead: cmd.exe would mangle JSON and multi-line arguments.
pub fn tool_command(path: &Path) -> Command {
    #[cfg(windows)]
    {
        let mut c = match npm_shim(path) {
            Some(target) if target.extension().is_some_and(|e| e.eq_ignore_ascii_case("exe")) => Command::new(target),
            Some(script) => match find_node(path) { Some(node) => { let mut c = Command::new(node); c.arg(script); c } None => Command::new(path) },
            None => Command::new(path),
        };
        crate::platform::no_window(&mut c);
        c
    }
    #[cfg(not(windows))]
    Command::new(path)
}

#[cfg(windows)]
fn npm_shim(path: &Path) -> Option<PathBuf> {
    if !path.extension()?.eq_ignore_ascii_case("cmd") { return None; }
    let text = std::fs::read_to_string(path).ok()?;
    // The last quoted "%dp0%\..." is what the shim runs; earlier ones name node.exe.
    let start = text.rfind("\"%dp0%\\")? + 7;
    let end = start + text[start..].find('"')?;
    let target = path.parent()?.join(&text[start..end]);
    let ext = target.extension()?.to_string_lossy().to_lowercase();
    (target.is_file() && ["js", "cjs", "mjs", "exe"].contains(&ext.as_str())).then_some(target)
}

#[cfg(windows)]
fn find_node(shim: &Path) -> Option<PathBuf> {
    let node = shim.parent()?.join("node.exe");
    if node.is_file() { Some(node) } else { find_tool("node") }
}

fn binary_for(provider: &str) -> Option<&'static str> {
    Some(match provider {
        "claude" => "claude",
        "gpt" => "codex",
        "gemini" => "agy",
        "grok" => "grok",
        "open" => "opencode",
        _ => return None,
    })
}

#[derive(Serialize)]
pub struct Found {
    id: &'static str,
    installed: bool,
    signed_in: bool,
    path: Option<String>,
}

fn signed_in(provider: &str, path: &Path) -> bool {
    let Some(home) = dirs::home_dir() else { return false };
    match provider {
        // Claude keeps its login in the keychain, so ask it.
        "claude" => tool_command(path)
            .args(["auth", "status"])
            .env("PATH", user_path())
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .map(|s| s.success())
            .unwrap_or(false),
        "gpt" => home.join(".codex/auth.json").is_file(),
        "gemini" => home.join(".gemini/oauth_creds.json").is_file() || home.join(".gemini/antigravity-cli").is_dir(),
        "grok" => home.join(".grok/auth.json").is_file(),
        // OpenCode has free models that need no account.
        "open" => true,
        _ => false,
    }
}

#[tauri::command]
pub async fn engine_detect() -> Vec<Found> {
    tokio::task::spawn_blocking(|| {
        let handles: Vec<_> = ["claude", "gpt", "gemini", "grok", "open"]
            .into_iter()
            .map(|id| {
                std::thread::spawn(move || {
                    let path = binary_for(id).and_then(find_tool);
                    Found {
                        id,
                        installed: path.is_some(),
                        signed_in: path.as_deref().is_some_and(|p| signed_in(id, p)),
                        path: path.map(|p| p.to_string_lossy().into_owned()),
                    }
                })
            })
            .collect();
        handles.into_iter().filter_map(|h| h.join().ok()).collect()
    })
    .await
    .unwrap_or_default()
}

// ── Starting one ─────────────────────────────────────────────────────────────

#[derive(serde::Deserialize)]
pub struct StartOptions {
    provider: String,
    cwd: String,
    // "ask" (default), "go" or "look"
    access: String,
    model: Option<String>,
    effort: Option<String>,
    resume: Option<String>,
}

// Flags only. A value that looks like a flag would change what the tool does.
fn plain(v: &Option<String>) -> Result<Option<&str>, String> {
    match v.as_deref() {
        Some(s) if s.starts_with('-') || s.contains(['\n', '\0']) => Err("That model name isn't valid.".into()),
        Some("") | None => Ok(None),
        Some(s) => Ok(Some(s)),
    }
}

fn build_args(o: &StartOptions) -> Result<(Vec<String>, Vec<(&'static str, String)>), String> {
    let model = plain(&o.model)?;
    let effort = plain(&o.effort)?;
    let resume = plain(&o.resume)?;
    let mut args: Vec<String> = Vec::new();
    let mut env: Vec<(&'static str, String)> = Vec::new();
    let mut push = |items: &[&str]| args.extend(items.iter().map(|s| s.to_string()));
    match o.provider.as_str() {
        "claude" => {
            push(&["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--include-partial-messages", "--verbose"]);
            push(&["--permission-prompt-tool", "stdio", "--permission-mode"]);
            // "Just do it" means no permission questions at all. Questions Claude asks
            // on purpose (AskUserQuestion) still come through the same stdio channel.
            push(&[match o.access.as_str() { "go" => "bypassPermissions", "look" => "plan", _ => "manual" }]);
            // Rules saved in a project or for the terminal would skip the questions
            // Mosaic promises to ask. "Ask" beats "allow", whoever wrote it.
            if o.access != "go" { push(&["--settings", r#"{"permissions":{"ask":["Bash","Edit","Write","NotebookEdit"]}}"#]); }
            if let Some(m) = model { push(&["--model", m]); }
            if let Some(e) = effort { push(&["--effort", e]); }
            if let Some(r) = resume { push(&["--resume", r]); }
        }
        // Model, sandbox and approvals travel inside the protocol.
        "gpt" => push(&["app-server"]),
        "gemini" => {
            if let Some(m) = model { push(&["--model", m]); }
            // Its own profile, still signed in: rules saved for the terminal ("always
            // allow mv") would otherwise skip the questions Mosaic promises to ask.
            push(&["acp", "--app-data-dir", "mosaic-cli"]);
            if o.access == "go" { push(&["--dangerously-skip-permissions"]); }
        }
        "grok" => {
            // The flag has to sit before `agent`: it is the only spelling that
            // overrides an "always approve" line in the user's own config.
            push(&["--permission-mode", if o.access == "go" { "bypassPermissions" } else { "default" }, "agent"]);
            if let Some(m) = model { push(&["--model", m]); }
            push(&["stdio"]);
        }
        "open" => {
            push(&["acp"]);
            // "Just do it": every tool, inside the folder or out, without a question.
            let mut cfg = if o.access == "go" {
                serde_json::json!({ "permission": { "*": "allow" } })
            } else {
                serde_json::json!({ "permission": {
                    "*": "ask", "read": "allow", "grep": "allow", "glob": "allow", "list": "allow",
                    "todowrite": "allow", "todoread": "allow", "question": "allow", "webfetch": "allow", "websearch": "allow"
                } })
            };
            if let Some(m) = model { cfg["model"] = serde_json::json!(m); }
            env.push(("OPENCODE_CONFIG_CONTENT", cfg.to_string()));
        }
        _ => return Err("Mosaic doesn't know that AI.".into()),
    }
    Ok((args, env))
}

// Codex runs any command its saved rules allow outside its own sandbox, even when
// asked only to look, and its app server can't be told to skip them. So Mosaic
// gives it a home that links to everything in the real one except those rules.
// Links, not copies: sign-in, history and settings stay one and the same.
fn codex_home() -> Result<(PathBuf, PathBuf), String> {
    let real = std::env::var_os("CODEX_HOME").map(PathBuf::from).or_else(|| Some(dirs::home_dir()?.join(".codex"))).ok_or("no home folder")?;
    #[cfg(windows)]
    return Ok((real.clone(), real));
    #[allow(unreachable_code)]
    let ours = dirs::data_dir().ok_or("no home folder")?.join("Mosaic/codex-home");
    link_home(&real, &ours).map_err(|e| format!("GPT's safety settings could not be prepared: {e}"))?;
    Ok((real, ours))
}
#[cfg(unix)]
fn link_home(real: &Path, ours: &Path) -> std::io::Result<()> {
    std::fs::create_dir_all(real)?;
    std::fs::create_dir_all(ours)?;
    for e in std::fs::read_dir(real)?.flatten() {
        let (name, to) = (e.file_name(), e.path());
        // Names like .tmp123 come and go while Codex is writing.
        if name == "rules" || name.to_string_lossy().starts_with(".tmp") { continue; }
        let link = ours.join(&name);
        if std::fs::read_link(&link).is_ok_and(|t| t == to) || (link.exists() && !link.is_symlink()) { continue; }
        let _ = std::fs::remove_file(&link);
        match std::os::unix::fs::symlink(&to, &link) {
            Err(x) if x.kind() != std::io::ErrorKind::AlreadyExists => return Err(x),
            _ => {}
        }
    }
    // The whole point: never start with rules in here.
    let rules = ours.join("rules");
    if rules.is_symlink() { std::fs::remove_file(&rules)?; } else if rules.exists() { std::fs::remove_dir_all(&rules)?; }
    Ok(())
}
// Windows can't symlink without admin rights, so GPT uses its own home there.
#[cfg(not(unix))]
fn link_home(_: &Path, _: &Path) -> std::io::Result<()> { Ok(()) }

pub fn expand(path: &str) -> PathBuf {
    match (path.strip_prefix("~"), dirs::home_dir()) {
        (Some(rest), Some(home)) if rest.is_empty() || rest.starts_with('/') => home.join(rest.trim_start_matches('/')),
        _ => PathBuf::from(path),
    }
}

#[cfg(unix)]
fn own_group(cmd: &mut Command) {
    use std::os::unix::process::CommandExt;
    cmd.process_group(0);
}
#[cfg(not(unix))]
fn own_group(_: &mut Command) {}

// Stop the tool and everything it started (dev servers, helpers), but only those:
// every session leads its own process group.
// What a finished tool left behind. Its group keeps its number while anyone is in it.
#[cfg(unix)]
fn sweep(group: u32) {
    let _ = Command::new("/bin/kill").args(["-TERM", "--", &format!("-{group}")]).stderr(Stdio::null()).status();
}
#[cfg(not(unix))]
fn sweep(_: u32) {}

fn stop(child: &Arc<Mutex<Child>>) {
    let mut c = child.lock().unwrap();
    if matches!(c.try_wait(), Ok(Some(_))) { return; }
    #[cfg(unix)]
    {
        let _ = Command::new("/bin/kill").args(["-TERM", "--", &format!("-{}", c.id())]).stderr(Stdio::null()).status();
        let until = Instant::now() + Duration::from_millis(1200);
        while Instant::now() < until {
            if matches!(c.try_wait(), Ok(Some(_))) { return; }
            std::thread::sleep(Duration::from_millis(30));
        }
        let _ = Command::new("/bin/kill").args(["-KILL", "--", &format!("-{}", c.id())]).stderr(Stdio::null()).status();
    }
    #[cfg(windows)]
    crate::platform::kill_tree(c.id());
    let _ = c.kill();
    let _ = c.wait();
}

#[tauri::command]
pub async fn engine_start(id: String, options: StartOptions, app: AppHandle, engine: State<'_, Engine>) -> Result<(), String> {
    let bin = binary_for(&options.provider).ok_or("Mosaic doesn't know that AI.")?;
    let path = tokio::task::spawn_blocking(move || find_tool(bin)).await.map_err(|e| e.to_string())?.ok_or("not-installed")?;
    let cwd = expand(&options.cwd);
    // The folder new people start in. Any other missing folder is a real problem.
    if dirs::home_dir().is_some_and(|h| cwd == h.join("Mosaic")) {
        let _ = std::fs::create_dir_all(&cwd);
    }
    if !cwd.is_dir() {
        return Err(format!("The folder {} isn't there any more. Pick another one for this chat.", cwd.display()));
    }
    let (args, env) = build_args(&options)?;

    let mut cmd = tool_command(&path);
    cmd.args(&args)
        .current_dir(&cwd)
        .env("PATH", user_path())
        .env("TERM", "dumb")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    // If Mosaic itself was started from inside an agent, don't let that leak in.
    for (k, _) in std::env::vars() {
        if k == "CLAUDECODE" || k.starts_with("CLAUDE_CODE_") || k == "MOSAIC_TAB_ID" {
            cmd.env_remove(k);
        }
    }
    cmd.envs(env);
    let homes = if options.provider == "gpt" { Some(tokio::task::spawn_blocking(codex_home).await.map_err(|e| e.to_string())??) } else { None };
    if let Some((_, ours)) = &homes { cmd.env("CODEX_HOME", ours); }
    own_group(&mut cmd);
    let mut child = cmd.spawn().map_err(|e| format!("{bin} would not start: {e}"))?;
    let stdin = child.stdin.take();
    let stdout = child.stdout.take().ok_or("no output")?;
    let stderr = child.stderr.take().ok_or("no output")?;
    let group = child.id();
    let child = Arc::new(Mutex::new(child));
    let serial = {
        let mut n = engine.serial.lock().unwrap();
        *n += 1;
        *n
    };
    let old = engine.sessions.lock().unwrap().insert(id.clone(), Session { child: child.clone(), stdin, serial });
    if let Some(old) = old {
        std::thread::spawn(move || stop(&old.child));
    }

    let tail = Arc::new(Mutex::new(String::new()));
    let tail_in = tail.clone();
    let errors = std::thread::spawn(move || {
        for line in BufReader::new(stderr).lines().map_while(Result::ok) {
            let mut t = tail_in.lock().unwrap();
            t.push_str(&line);
            t.push('\n');
            if t.len() > 6000 {
                let mut cut = t.len() - 4000;
                while !t.is_char_boundary(cut) { cut += 1; }
                *t = t[cut..].to_string();
            }
        }
    });

    // If the tool quits but a helper keeps its pipes open, nobody would ever hear
    // that it ended. Give late output a moment, then clear up the helpers.
    let watched = child.clone();
    std::thread::spawn(move || {
        while matches!(watched.lock().unwrap().try_wait(), Ok(None)) { std::thread::sleep(Duration::from_millis(200)); }
        std::thread::sleep(Duration::from_millis(400));
        sweep(group);
    });

    let sessions = engine.sessions.clone();
    std::thread::spawn(move || {
        // Paths Codex reports in its linked home are really in the person's own.
        let homes = homes.map(|(real, ours)| (real.to_string_lossy().into_owned(), ours.to_string_lossy().into_owned()));
        let mut reader = BufReader::new(stdout);
        let mut buf = Vec::new();
        loop {
            buf.clear();
            match reader.read_until(b'\n', &mut buf) {
                Ok(0) | Err(_) => break,
                Ok(_) => {
                    let line = String::from_utf8_lossy(&buf);
                    let line = match &homes {
                        Some((real, ours)) if line.contains(ours.as_str()) => std::borrow::Cow::Owned(line.replace(ours.as_str(), real)),
                        _ => line,
                    };
                    let line = line.trim();
                    if !line.is_empty() {
                        let _ = app.emit_to("main", "engine-line", LineEvent { id: &id, line });
                    }
                }
            }
        }
        // Output closed. Give the process a moment to finish by itself.
        let until = Instant::now() + Duration::from_secs(3);
        let code = loop {
            match child.lock().unwrap().try_wait() {
                Ok(Some(s)) => break s.code(),
                Ok(None) if Instant::now() < until => {}
                _ => break None,
            }
            std::thread::sleep(Duration::from_millis(30));
        };
        if code.is_none() { stop(&child); }
        let current = {
            let mut s = sessions.lock().unwrap();
            let current = s.get(&id).is_some_and(|x| x.serial == serial);
            if current { s.remove(&id); }
            current
        };
        if current {
            let until = Instant::now() + Duration::from_millis(1500);
            while !errors.is_finished() && Instant::now() < until { std::thread::sleep(Duration::from_millis(20)); }
            let error = tail.lock().unwrap().trim().to_string();
            let _ = app.emit_to("main", "engine-exit", ExitEvent { id: &id, code, error });
        }
    });
    Ok(())
}

#[tauri::command]
pub async fn engine_send(id: String, line: String, engine: State<'_, Engine>) -> Result<(), String> {
    let sessions = engine.sessions.clone();
    tokio::task::spawn_blocking(move || {
        // Take the pipe out while writing so a slow reader can't block every other chat.
        let (mut pipe, serial) = {
            let mut s = sessions.lock().unwrap();
            let x = s.get_mut(&id).ok_or("closed")?;
            (x.stdin.take().ok_or("busy")?, x.serial)
        };
        let result = pipe.write_all(line.as_bytes()).and_then(|_| pipe.write_all(b"\n")).and_then(|_| pipe.flush());
        if let Some(x) = sessions.lock().unwrap().get_mut(&id).filter(|x| x.serial == serial) { x.stdin = Some(pipe); }
        result.map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn engine_stop(id: String, engine: State<'_, Engine>) -> Result<(), String> {
    let s = engine.sessions.lock().unwrap().remove(&id);
    if let Some(s) = s {
        drop(s.stdin);
        let _ = tokio::task::spawn_blocking(move || stop(&s.child)).await;
    }
    Ok(())
}

pub fn stop_all(app: &AppHandle) {
    let Some(engine) = app.try_state::<Engine>() else { return };
    let all: Vec<Session> = engine.sessions.lock().unwrap().drain().map(|(_, s)| s).collect();
    let handles: Vec<_> = all
        .into_iter()
        .map(|s| std::thread::spawn(move || { drop(s.stdin); stop(&s.child) }))
        .collect();
    for h in handles { let _ = h.join(); }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn opts(provider: &str, access: &str) -> StartOptions {
        StartOptions { provider: provider.into(), cwd: "/tmp".into(), access: access.into(), model: None, effort: None, resume: None }
    }

    #[test]
    fn ask_first_is_the_default_for_every_ai() {
        for access in ["ask", "", "nonsense"] {
            let (a, _) = build_args(&opts("claude", access)).unwrap();
            assert!(a.windows(2).any(|w| w == ["--permission-mode", "manual"]), "{access}");
        }
        let (a, _) = build_args(&opts("gemini", "ask")).unwrap();
        assert_eq!(a, ["acp", "--app-data-dir", "mosaic-cli"], "rules saved for the terminal must not apply");
        let (a, _) = build_args(&opts("gemini", "look")).unwrap();
        assert_eq!(a, ["acp", "--app-data-dir", "mosaic-cli"]);
        let (a, _) = build_args(&opts("grok", "ask")).unwrap();
        assert_eq!(a, ["--permission-mode", "default", "agent", "stdio"]);
        let (_, env) = build_args(&opts("open", "ask")).unwrap();
        assert!(env[0].1.contains(r#""*":"ask""#) && !env[0].1.contains(r#""bash""#) && !env[0].1.contains(r#""edit""#));
        let (_, env) = build_args(&opts("open", "look")).unwrap();
        assert!(env[0].1.contains(r#""*":"ask""#));
        let (a, _) = build_args(&opts("grok", "look")).unwrap();
        assert_eq!(a, ["--permission-mode", "default", "agent", "stdio"]);
        let (a, _) = build_args(&opts("claude", "look")).unwrap();
        assert!(a.windows(2).any(|w| w == ["--permission-mode", "plan"]) && a.iter().any(|x| x == "--settings"));
        let (a, _) = build_args(&opts("claude", "ask")).unwrap();
        assert!(a.iter().any(|x| x == "--settings"), "ask keeps its ask-rules");
    }

    #[test]
    fn just_do_it_never_asks_permission_in_any_ai() {
        let (a, _) = build_args(&opts("claude", "go")).unwrap();
        assert!(a.windows(2).any(|w| w == ["--permission-mode", "bypassPermissions"]));
        assert!(a.windows(2).any(|w| w == ["--permission-prompt-tool", "stdio"]), "its own questions still reach the person");
        assert!(!a.iter().any(|x| x == "--settings" || x == "--dangerously-skip-permissions"));
        let (a, _) = build_args(&opts("gemini", "go")).unwrap();
        assert_eq!(a, ["acp", "--app-data-dir", "mosaic-cli", "--dangerously-skip-permissions"]);
        let (a, _) = build_args(&opts("grok", "go")).unwrap();
        assert_eq!(a, ["--permission-mode", "bypassPermissions", "agent", "stdio"]);
        let (_, env) = build_args(&opts("open", "go")).unwrap();
        let cfg: serde_json::Value = serde_json::from_str(&env[0].1).unwrap();
        assert_eq!(cfg["permission"], serde_json::json!({ "*": "allow" }));
        let mut o = opts("open", "go");
        o.model = Some("deepseek/deepseek-chat".into());
        let (_, env) = build_args(&o).unwrap();
        assert!(env[0].1.contains(r#""model":"deepseek/deepseek-chat""#));
    }

    #[test]
    fn values_cannot_smuggle_flags() {
        let mut o = opts("claude", "ask");
        o.model = Some("--dangerously-skip-permissions".into());
        assert!(build_args(&o).is_err());
        let mut o = opts("claude", "ask");
        o.resume = Some("-c".into());
        assert!(build_args(&o).is_err());
        assert!(build_args(&opts("sh", "ask")).is_err());
    }

    #[test]
    fn home_is_expanded_only_at_the_start() {
        assert_eq!(expand("~/x"), dirs::home_dir().unwrap().join("x"));
        assert_eq!(expand("/a/~b"), PathBuf::from("/a/~b"));
        assert_eq!(expand("~bob/x"), PathBuf::from("~bob/x"));
    }

    #[cfg(unix)]
    #[test]
    fn codex_home_links_everything_but_the_rules() {
        let t = std::env::temp_dir().join(format!("mosaic-home-{}", std::process::id()));
        let (real, ours) = (t.join("real"), t.join("ours"));
        std::fs::create_dir_all(real.join("rules")).unwrap();
        std::fs::write(real.join("auth.json"), "a").unwrap();
        std::fs::create_dir_all(ours.join("rules")).unwrap();
        for _ in 0..2 { link_home(&real, &ours).unwrap(); }
        assert!(!ours.join("rules").exists());
        std::fs::write(ours.join("auth.json"), "b").unwrap();
        assert_eq!(std::fs::read_to_string(real.join("auth.json")).unwrap(), "b");
        std::fs::remove_dir_all(t).unwrap();
    }
}
