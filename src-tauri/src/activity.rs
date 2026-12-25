//! Activity: how many tokens each AI used, by day and model, and how many words were spoken.
//!
//! Everything is read from files the tools already keep on this computer (Claude Code, Codex and
//! OpenCode). Only counts are kept, never text. Claude Code deletes old transcripts after a while,
//! so the counts live in Mosaic's own ledger and outlast them.

use base64::{engine::general_purpose::STANDARD, Engine as _};
use memchr::memmem;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{BTreeMap, HashMap};
use std::hash::{Hash, Hasher};
use std::io::{BufRead, BufReader, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

#[derive(Default, Clone, Copy, Serialize, Deserialize, Debug, PartialEq)]
pub struct Tally {
    /// Read for the first time (new input, and input saved for reuse).
    pub input: u64,
    pub output: u64,
    /// Read again from the AI's own memory of the chat. Kept apart: it dwarfs everything else.
    pub reread: u64,
}

#[derive(Default, Serialize, Deserialize)]
struct FileState {
    at: u64,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    model: String,
}

#[derive(Default, Serialize, Deserialize)]
struct Ledger {
    files: HashMap<String, FileState>,
    /// day -> model -> counts
    days: BTreeMap<String, BTreeMap<String, Tally>>,
    #[serde(default)]
    opencode_at: i64,
    /// Every answer already counted, with the output counted for it (a streamed answer is
    /// written more than once, and resumed chats repeat old ones). 12 bytes each, base64.
    #[serde(default)]
    seen: String,
    #[serde(skip)]
    known: HashMap<u64, u32>,
}

static LOCK: Mutex<()> = Mutex::new(());

fn key(parts: impl Hash) -> u64 {
    let mut h = std::collections::hash_map::DefaultHasher::new();
    parts.hash(&mut h);
    h.finish()
}

fn day(iso: &str) -> Option<String> {
    let t = chrono::DateTime::parse_from_rfc3339(iso).ok()?;
    Some(t.with_timezone(&chrono::Local).format("%Y-%m-%d").to_string())
}

fn day_ms(ms: i64) -> Option<String> {
    Some(chrono::DateTime::from_timestamp_millis(ms)?.with_timezone(&chrono::Local).format("%Y-%m-%d").to_string())
}

impl Ledger {
    fn load(path: &Path) -> Result<Self, String> {
        let text = match std::fs::read_to_string(path) {
            Ok(t) => t,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Self::default()),
            Err(e) => return Err(e.to_string()),
        };
        let Ok(mut l) = serde_json::from_str::<Self>(&text) else {
            // Keep a damaged ledger beside the new one: it may hold days the transcripts no longer do.
            let _ = std::fs::rename(path, path.with_extension("damaged.json"));
            return Ok(Self::default());
        };
        for c in STANDARD.decode(&l.seen).unwrap_or_default().chunks_exact(12) {
            l.known.insert(u64::from_le_bytes(c[..8].try_into().unwrap()), u32::from_le_bytes(c[8..].try_into().unwrap()));
        }
        Ok(l)
    }

    fn save(&mut self, path: &Path) -> Result<(), String> {
        let mut raw = Vec::with_capacity(self.known.len() * 12);
        for (k, v) in &self.known {
            raw.extend(k.to_le_bytes());
            raw.extend(v.to_le_bytes());
        }
        self.seen = STANDARD.encode(raw);
        let part = path.with_extension("json.part");
        std::fs::write(&part, serde_json::to_vec(self).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
        std::fs::rename(&part, path).map_err(|e| e.to_string())
    }

    /// Count one answer once. Seeing it again only adds output it has gained since.
    fn count(&mut self, id: u64, day: String, model: &str, t: Tally) {
        let out = t.output.min(u32::MAX as u64) as u32;
        let add = match self.known.get(&id).copied() {
            Some(was) if out <= was => return,
            Some(was) => Tally { output: (out - was) as u64, ..Default::default() },
            None => t,
        };
        self.known.insert(id, out);
        let row = self.days.entry(day).or_default().entry(model.to_string()).or_default();
        row.input += add.input;
        row.output += add.output;
        row.reread += add.reread;
    }

    fn claude(&mut self, line: &[u8]) {
        if memmem::find(line, b"\"usage\"").is_none() || memmem::find(line, b"\"assistant\"").is_none() {
            return;
        }
        let Ok(v) = serde_json::from_slice::<Value>(line) else { return };
        let (m, u) = (&v["message"], &v["message"]["usage"]);
        if v["type"] != "assistant" || !u.is_object() {
            return;
        }
        let model = m["model"].as_str().unwrap_or_default();
        let (Some(id), Some(day)) = (m["id"].as_str(), v["timestamp"].as_str().and_then(day)) else { return };
        if model.is_empty() || model.starts_with('<') {
            return;
        }
        let n = |k: &str| u[k].as_u64().unwrap_or(0);
        let t = Tally { input: n("input_tokens") + n("cache_creation_input_tokens"), output: n("output_tokens"), reread: n("cache_read_input_tokens") };
        self.count(key(("claude", id)), day, model, t);
    }

    fn codex(&mut self, line: &[u8], model: &mut String) {
        let turn = memmem::find(line, b"\"turn_context\"").is_some();
        if !turn && memmem::find(line, b"\"token_count\"").is_none() {
            return;
        }
        let Ok(v) = serde_json::from_slice::<Value>(line) else { return };
        let p = &v["payload"];
        if v["type"] == "turn_context" {
            if let Some(m) = p["model"].as_str() {
                *model = m.to_string();
            }
            return;
        }
        let (all, last) = (&p["info"]["total_token_usage"], &p["info"]["last_token_usage"]);
        if p["type"] != "token_count" || !all.is_object() || !last.is_object() {
            return;
        }
        let Some(day) = v["timestamp"].as_str().and_then(day) else { return };
        let n = |k: &str| last[k].as_u64().unwrap_or(0);
        let t = Tally { input: n("input_tokens").saturating_sub(n("cached_input_tokens")), output: n("output_tokens"), reread: n("cached_input_tokens") };
        // The running total names the answer: it is repeated when limits refresh and when a chat is forked.
        let name = if model.is_empty() { "gpt" } else { model.as_str() };
        self.count(key(("codex", all.to_string())), day, name, t);
    }

    /// Read what a transcript has gained since last time.
    fn file(&mut self, path: &Path, codex: bool) {
        let Ok(len) = std::fs::metadata(path).map(|m| m.len()) else { return };
        let name = path.to_string_lossy().into_owned();
        let mut st = self.files.remove(&name).unwrap_or_default();
        if st.at > len {
            st = FileState::default(); // rewritten: start over, `known` stops anything counting twice
        }
        if st.at < len {
            if let Ok(mut f) = std::fs::File::open(path) {
                if f.seek(SeekFrom::Start(st.at)).is_ok() {
                    let mut r = BufReader::with_capacity(1 << 20, f);
                    let mut line = Vec::new();
                    loop {
                        line.clear();
                        match r.read_until(b'\n', &mut line) {
                            // a line still being written is left for next time
                            Ok(n) if n > 0 && line.ends_with(b"\n") => st.at += n as u64,
                            _ => break,
                        }
                        if codex { self.codex(&line, &mut st.model) } else { self.claude(&line) }
                    }
                }
            }
        }
        self.files.insert(name, st);
    }

    fn opencode(&mut self, db: &Path) {
        if !db.exists() {
            return;
        }
        let sql = format!(
            "select id, time_created, time_updated, coalesce(json_extract(data,'$.model.id'),''), coalesce(json_extract(data,'$.tokens.input'),0), coalesce(json_extract(data,'$.tokens.cache.write'),0), coalesce(json_extract(data,'$.tokens.output'),0), coalesce(json_extract(data,'$.tokens.reasoning'),0), coalesce(json_extract(data,'$.tokens.cache.read'),0) from session_message where type='assistant' and json_extract(data,'$.tokens') is not null and time_updated >= {} order by time_updated",
            self.opencode_at
        );
        let Ok(out) = std::process::Command::new("sqlite3").args(["-readonly", "-separator", "\t"]).arg(db).arg(sql).output() else { return };
        for l in String::from_utf8_lossy(&out.stdout).lines() {
            let c: Vec<&str> = l.split('\t').collect();
            if c.len() != 9 || c[3].is_empty() {
                continue;
            }
            let n = |i: usize| c[i].parse::<f64>().unwrap_or(0.0) as u64;
            let Some(day) = day_ms(n(1) as i64) else { continue };
            self.opencode_at = self.opencode_at.max(n(2) as i64);
            self.count(key(("opencode", c[0])), day, c[3], Tally { input: n(4) + n(5), output: n(6) + n(7), reread: n(8) });
        }
    }

    fn scan(&mut self, home: &Path) {
        for (dir, codex) in [(".claude/projects", false), (".config/claude/projects", false), (".codex/sessions", true), (".codex/archived_sessions", true)] {
            let mut files = Vec::new();
            walk(&home.join(dir), &mut files);
            files.sort(); // oldest Codex chats first, so a fork never counts before the chat it came from
            for f in &files {
                self.file(f, codex);
            }
        }
        self.files.retain(|p, _| Path::new(p).exists());
        self.opencode(&home.join(".local/share/opencode/opencode.db"));
    }
}

fn walk(dir: &Path, out: &mut Vec<PathBuf>) {
    for e in std::fs::read_dir(dir).into_iter().flatten().flatten() {
        let Ok(t) = e.file_type() else { continue };
        let p = e.path();
        if t.is_dir() {
            walk(&p, out);
        } else if t.is_file() && p.extension().is_some_and(|x| x == "jsonl") {
            out.push(p);
        }
    }
}

// ── Words spoken ─────────────────────────────────────────────────────────────

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Said {
    /// Milliseconds since 1970.
    pub at: i64,
    pub words: u64,
    #[serde(default)]
    pub seconds: f64,
}

/// Dictations from before Mosaic counted them: the voice log has each one's length, not its words.
fn from_log(log: &str) -> Vec<Said> {
    let (mut out, mut began) = (Vec::new(), None);
    for l in log.lines() {
        let Some((at, what)) = l.split_once(' ') else { continue };
        let Ok(t) = chrono::DateTime::parse_from_rfc3339(at) else { continue };
        let ms = t.timestamp_millis();
        if what.starts_with("dictation start") {
            began = Some(ms);
        } else if what.starts_with("dictation end") {
            let words = what.rsplit_once("words=").and_then(|(_, n)| n.trim().parse().ok()).unwrap_or(0);
            let seconds = began.take().map_or(0.0, |b| (ms - b) as f64 / 1000.0);
            if words > 0 {
                out.push(Said { at: ms, words, seconds });
            }
        }
    }
    out
}

fn words_file(dir: &Path) -> PathBuf {
    dir.join("words.jsonl")
}

fn append(path: &Path, rows: &[Said]) -> std::io::Result<()> {
    let text: String = rows.iter().filter_map(|r| serde_json::to_string(r).ok()).map(|l| l + "\n").collect();
    std::fs::OpenOptions::new().create(true).append(true).open(path)?.write_all(text.as_bytes())
}

/// Bring in what the log remembers, once, before the first new dictation is counted.
pub fn start(dir: &Path) {
    let path = words_file(dir);
    if !path.exists() {
        let _ = append(&path, &from_log(&std::fs::read_to_string(dir.join("voice.log")).unwrap_or_default()));
    }
    // Keep the ledger current even if nobody opens the page, before old transcripts are cleared.
    std::thread::spawn(|| loop {
        std::thread::sleep(std::time::Duration::from_secs(90));
        let _ = tokens();
        std::thread::sleep(std::time::Duration::from_secs(6 * 3600));
    });
}

pub fn said(dir: &Path, text: &str, seconds: f64) {
    let words = text.split_whitespace().count() as u64;
    if words > 0 {
        let row = Said { at: chrono::Utc::now().timestamp_millis(), words, seconds };
        if let Err(e) = append(&words_file(dir), &[row]) {
            eprintln!("[activity] could not count a dictation: {e}");
        }
    }
}

fn read_words(dir: &Path) -> Vec<Said> {
    std::fs::read_to_string(words_file(dir)).unwrap_or_default().lines().filter_map(|l| serde_json::from_str(l).ok()).collect()
}

/// Your side of each meeting: only the lines Mosaic marked as you.
fn meeting_words(dir: &Path) -> Vec<Said> {
    let mut out: Vec<Said> = std::fs::read_dir(dir.join("meetings")).into_iter().flatten().flatten()
        .filter_map(|e| serde_json::from_str::<Value>(&std::fs::read_to_string(e.path()).ok()?).ok())
        .filter_map(|m| {
            let at = m["startedAt"].as_str()?.replace(" +00:00", "Z").replacen(' ', "T", 1);
            let at = chrono::DateTime::parse_from_rfc3339(&at).ok()?.timestamp_millis();
            let words = m["lines"].as_array()?.iter().filter(|l| l["speaker"] == "You").map(|l| l["text"].as_str().unwrap_or("").split_whitespace().count() as u64).sum();
            Some(Said { at, words, seconds: 0.0 })
        })
        .filter(|s| s.words > 0)
        .collect();
    out.sort_by_key(|s| s.at);
    out
}

// ── What the page asks for ───────────────────────────────────────────────────

#[derive(Serialize)]
pub struct Used {
    day: String,
    model: String,
    #[serde(flatten)]
    tally: Tally,
}

#[derive(Serialize)]
pub struct Words {
    dictated: Vec<Said>,
    meetings: Vec<Said>,
}

fn tokens() -> Result<Vec<Used>, String> {
    let _one = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let home = dirs::home_dir().ok_or("no home folder")?;
    let path = crate::voice::data_dir().with_file_name("activity.json");
    let mut l = Ledger::load(&path)?;
    l.scan(&home);
    l.save(&path)?;
    Ok(l.days.into_iter().flat_map(|(day, ms)| ms.into_iter().map(move |(model, tally)| Used { day: day.clone(), model, tally })).collect())
}

#[tauri::command]
pub async fn activity_tokens() -> Result<Vec<Used>, String> {
    tauri::async_runtime::spawn_blocking(tokens).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn activity_words() -> Result<Words, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let dir = crate::voice::data_dir();
        Words { dictated: read_words(&dir), meetings: meeting_words(&dir) }
    }).await.map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn home(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("mosaic-activity-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(d.join(".claude/projects/a/sub")).unwrap();
        std::fs::create_dir_all(d.join(".codex/sessions/2026/12/01")).unwrap();
        d
    }
    fn add(p: PathBuf, s: &str) {
        std::fs::OpenOptions::new().create(true).append(true).open(p).unwrap().write_all(s.as_bytes()).unwrap();
    }
    fn total(l: &Ledger, model: &str) -> Tally {
        l.days.values().filter_map(|d| d.get(model)).fold(Tally::default(), |a, t| Tally { input: a.input + t.input, output: a.output + t.output, reread: a.reread + t.reread })
    }
    fn claude(id: &str, out: u64) -> String {
        format!("{{\"type\":\"assistant\",\"timestamp\":\"2026-12-01T17:00:00.000Z\",\"message\":{{\"id\":\"{id}\",\"model\":\"claude-opus-5-6\",\"usage\":{{\"input_tokens\":2,\"cache_creation_input_tokens\":10,\"cache_read_input_tokens\":100,\"output_tokens\":{out}}}}}}}\n")
    }

    #[test]
    fn claude_answers_count_once_and_survive_deleted_chats() {
        let h = home("claude");
        let a = h.join(".claude/projects/a/one.jsonl");
        add(a.clone(), &(claude("m1", 5) + &claude("m1", 9)));
        add(h.join(".claude/projects/a/sub/copy.jsonl"), &(claude("m1", 9) + &claude("m2", 1)));
        let mut l = Ledger::default();
        l.scan(&h);
        assert_eq!(total(&l, "claude-opus-5-6"), Tally { input: 24, output: 10, reread: 200 });
        // half a line waits; the rest of it counts later
        let next = claude("m3", 7);
        add(a.clone(), &next[..40]);
        l.scan(&h);
        assert_eq!(total(&l, "claude-opus-5-6").output, 10);
        add(a.clone(), &next[40..]);
        let file = h.join("ledger.json");
        l.save(&file).unwrap();
        let mut l = Ledger::load(&file).unwrap();
        l.scan(&h);
        assert_eq!(total(&l, "claude-opus-5-6").output, 17);
        std::fs::remove_file(a).unwrap();
        l.scan(&h);
        assert_eq!(total(&l, "claude-opus-5-6").output, 17);
        std::fs::remove_dir_all(h).unwrap();
    }

    #[test]
    fn codex_repeats_and_forks_count_once_under_the_right_model() {
        let h = home("codex");
        let turn = |m: &str| format!("{{\"type\":\"turn_context\",\"payload\":{{\"model\":\"{m}\"}}}}\n");
        let n = |all: u64| format!("{{\"timestamp\":\"2026-12-01T17:00:00Z\",\"type\":\"event_msg\",\"payload\":{{\"type\":\"token_count\",\"info\":{{\"total_token_usage\":{{\"total_tokens\":{all}}},\"last_token_usage\":{{\"input_tokens\":30,\"cached_input_tokens\":20,\"output_tokens\":4}}}}}}}}\n");
        let first = turn("gpt-a") + &n(34) + &n(34) + &turn("gpt-b") + &n(68);
        add(h.join(".codex/sessions/2026/12/01/a.jsonl"), &first);
        add(h.join(".codex/sessions/2026/12/01/b.jsonl"), &first);
        let mut l = Ledger::default();
        l.scan(&h);
        assert_eq!(total(&l, "gpt-a"), Tally { input: 10, output: 4, reread: 20 });
        assert_eq!(total(&l, "gpt-b"), Tally { input: 10, output: 4, reread: 20 });
        std::fs::remove_dir_all(h).unwrap();
    }

    #[test]
    fn the_voice_log_gives_words_and_time_but_not_empty_ones() {
        let log = "2026-12-25T13:00:00Z dictation start · mic\n2026-12-25T13:00:30Z dictation end · audio chunks=9 words=62\n2026-12-25T13:01:00Z dictation start · mic\n2026-12-25T13:01:02Z dictation end · audio words=0\n";
        assert_eq!(from_log(log), vec![Said { at: 1798203630000, words: 62, seconds: 30.0 }]);
    }

    /// Against this computer's real files, without saving: cargo test --release real_files -- --ignored --nocapture
    #[test]
    #[ignore]
    fn real_files() {
        let t = std::time::Instant::now();
        let mut l = Ledger::default();
        l.scan(&dirs::home_dir().unwrap());
        println!("first {:?}", t.elapsed());
        let t = std::time::Instant::now();
        l.scan(&dirs::home_dir().unwrap());
        println!("again {:?}, {} answers", t.elapsed(), l.known.len());
        let models: std::collections::BTreeSet<_> = l.days.values().flat_map(|d| d.keys().cloned()).collect();
        for m in models { println!("{m}: {:?}", total(&l, &m)); }
        println!("{:?} to {:?}", l.days.keys().next(), l.days.keys().last());
        let dir = crate::voice::data_dir();
        let w = from_log(&std::fs::read_to_string(dir.join("voice.log")).unwrap());
        println!("words {} in {} dictations, {:.0}s; meetings {:?}", w.iter().map(|s| s.words).sum::<u64>(), w.len(), w.iter().map(|s| s.seconds).sum::<f64>(), meeting_words(&dir).iter().map(|s| s.words).sum::<u64>());
    }
}
