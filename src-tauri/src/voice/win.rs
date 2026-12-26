//! Mosaic Voice on Windows, in process (the Mac uses the Swift helper in src-tauri/voice).
//!
//! - Right Alt, like fn on the Mac: hold to talk and let go to paste; double-tap for hands-free,
//!   then tap again to paste or Esc to throw it away. Any other key while holding cancels, so
//!   Alt shortcuts keep working. The Right Alt press itself is not passed on.
//! - The mic is recorded in memory only, turned into text by Parakeet TDT 0.6B v3 on this PC,
//!   cleaned up by the shared writer model, then pasted through the clipboard and Ctrl+V.
//! - The bubble is a small always-on-top window that never takes focus (public/voice-bubble.html).

use super::{data_dir, request_cleanup, Voice};
use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use serde_json::Value;
use std::collections::HashMap;
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicBool, AtomicI64, Ordering};
use std::sync::mpsc::{channel, Receiver, Sender};
use std::sync::{Arc, Mutex, OnceLock};
use std::thread;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use transcribe_rs::onnx::parakeet::{ParakeetModel, ParakeetParams};
use transcribe_rs::onnx::Quantization;
use windows::core::HSTRING;
use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
use windows::Win32::System::DataExchange::GetClipboardSequenceNumber;
use windows::Win32::System::Registry::{RegGetValueW, HKEY, HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, RRF_RT_REG_SZ};
use windows::Win32::UI::Input::KeyboardAndMouse::{
    SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYBD_EVENT_FLAGS, KEYEVENTF_KEYUP, VIRTUAL_KEY, VK_CONTROL,
    VK_ESCAPE, VK_LCONTROL, VK_RMENU,
};
use windows::Win32::UI::WindowsAndMessaging::{
    CallNextHookEx, DispatchMessageW, GetMessageW, GetWindowLongPtrW, SetWindowLongPtrW, SetWindowsHookExW, ShowWindow,
    TranslateMessage, GWL_EXSTYLE, HC_ACTION, KBDLLHOOKSTRUCT, LLKHF_INJECTED, MSG, SW_SHOWNOACTIVATE, WH_KEYBOARD_LL,
    WM_KEYDOWN, WM_KEYUP, WM_SYSKEYDOWN, WM_SYSKEYUP, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW,
};

const MODEL_NAME: &str = "parakeet-tdt-0.6b-v3-int8";
const MODEL_URL: &str = "https://blob.handy.computer/parakeet-v3-int8.tar.gz";
const RATE: u32 = 16_000;
const HOLD: Duration = Duration::from_millis(250); // shorter than this counts as a tap
const DOUBLE_TAP: Duration = Duration::from_millis(350); // second tap must start within this
const NO_WINDOW: u32 = 0x0800_0000; // CREATE_NO_WINDOW: no console flashing up for curl/tar

fn log(msg: &str) {
    eprintln!("[voice] {msg}");
    let path = data_dir().join("voice.log");
    if std::fs::metadata(&path).is_ok_and(|m| m.len() > 400_000) {
        let _ = std::fs::remove_file(&path);
    }
    // One write per line so threads logging at the same moment don't interleave.
    let line = format!("{} {msg}\n", utc_now());
    if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(path) {
        use std::io::Write;
        let _ = f.write_all(line.as_bytes());
    }
}

/// ISO-8601 UTC, like the Mac helper's voice.log (civil-from-days, Howard Hinnant).
fn utc_now() -> String {
    let s = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs() as i64).unwrap_or(0);
    let (days, rem) = (s.div_euclid(86_400), s.rem_euclid(86_400));
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + if m <= 2 { 1 } else { 0 };
    format!("{y:04}-{m:02}-{d:02}T{:02}:{:02}:{:02}Z", rem / 3600, rem % 3600 / 60, rem % 60)
}

// ───────────────────────────── engine ─────────────────────────────

#[derive(Clone, Copy, PartialEq)]
enum ModelState { Loading, Ready, Failed }

struct Engine {
    app: AppHandle,
    voice: Arc<Voice>,
    model: Mutex<Option<ParakeetModel>>,
    model_state: Mutex<ModelState>,
    recording: Mutex<Option<Recording>>,
    busy: AtomicBool,
    pending: Mutex<HashMap<i64, String>>,
    next_id: AtomicI64,
    last_level: Mutex<Instant>,
    bubble_size: Mutex<(f64, f64)>,
}

static ENGINE: OnceLock<Arc<Engine>> = OnceLock::new();

pub fn start(app: &AppHandle, voice: Arc<Voice>) {
    let (cmd_tx, cmd_rx) = channel::<Value>();
    *voice.local.lock().unwrap() = Some(cmd_tx);
    let engine = Arc::new(Engine {
        app: app.clone(),
        voice,
        model: Mutex::new(None),
        model_state: Mutex::new(ModelState::Loading),
        recording: Mutex::new(None),
        busy: AtomicBool::new(false),
        pending: Mutex::new(HashMap::new()),
        next_id: AtomicI64::new(1),
        last_level: Mutex::new(Instant::now()),
        bubble_size: Mutex::new((90.0, 18.0)),
    });
    if ENGINE.set(engine.clone()).is_err() { return; }

    create_bubble(app);
    // The bubble is a second window: without this, closing Mosaic would leave the app running.
    if let Some(main) = app.get_webview_window("main") {
        let app2 = app.clone();
        main.on_window_event(move |e| if let tauri::WindowEvent::Destroyed = e { app2.exit(0) });
    }

    thread::spawn(move || commands(cmd_rx));
    let e2 = engine.clone();
    thread::spawn(move || load_model(&e2));
    let (act_tx, act_rx) = channel::<Act>();
    let _ = HOOK_TX.set(Mutex::new(act_tx));
    thread::spawn(move || for a in act_rx { engine.act(a) });
    thread::spawn(run_hook);
}

/// Replies from Mosaic's core, sent with Voice::send (the Mac helper reads them on stdin).
fn commands(rx: Receiver<Value>) {
    for v in rx {
        if v["cmd"].as_str() == Some("paste") {
            if let Some(e) = ENGINE.get() {
                e.deliver(v["id"].as_i64().unwrap_or(-1), v["text"].as_str().unwrap_or_default().to_string());
            }
        }
    }
}

impl Engine {
    fn act(self: &Arc<Self>, a: Act) {
        log(&format!("key: {a:?}"));
        match a {
            Act::StartHold => self.start_dictation(),
            Act::HandsFree => self.set_mode("handsFree"),
            Act::Finish => self.finish(),
            Act::Cancel => self.cancel(),
        }
    }

    fn start_dictation(self: &Arc<Self>) {
        if self.busy.load(Ordering::SeqCst) || self.recording.lock().unwrap().is_some() { return; }
        place_bubble(&self.app);
        self.set_mode("listening");
        let me = self.clone();
        match Recording::start(Arc::new(move |l| me.level(l))) {
            Ok(r) => *self.recording.lock().unwrap() = Some(r),
            Err(e) => { log(&format!("mic failed: {e}")); self.nothing(); }
        }
    }

    fn cancel(&self) {
        if let Some(r) = self.recording.lock().unwrap().take() { r.stop(); }
        if !self.busy.load(Ordering::SeqCst) { self.set_mode("ready"); }
    }

    fn finish(self: &Arc<Self>) {
        let Some(rec) = self.recording.lock().unwrap().take() else { return };
        self.busy.store(true, Ordering::SeqCst);
        self.set_mode("writing");
        let me = self.clone();
        thread::spawn(move || {
            let (samples, rate) = rec.stop();
            let audio = to_16k(&samples, rate);
            let loudest = audio.iter().fold(0f32, |m, s| m.max(s.abs()));
            log(&format!("dictation end · {:.1}s loudest={loudest:.2}", audio.len() as f32 / RATE as f32));
            if audio.len() < (RATE / 4) as usize || loudest < 0.01 { return me.nothing(); }
            let raw = me.transcribe(&audio);
            log(&format!("words={}", raw.split_whitespace().count()));
            if raw.is_empty() { return me.nothing(); }
            let id = me.next_id.fetch_add(1, Ordering::SeqCst);
            me.pending.lock().unwrap().insert(id, raw.clone());
            if !request_cleanup(&me.voice, id, raw.clone()) { return me.deliver(id, raw); }
            // Same as the Mac: if cleanup takes longer than 10 s, paste the raw words.
            let me2 = me.clone();
            thread::spawn(move || { thread::sleep(Duration::from_secs(10)); me2.deliver(id, raw); });
        });
    }

    /// Waits for the speech model (first run downloads it), then transcribes.
    fn transcribe(&self, audio: &[f32]) -> String {
        let mut shown = false;
        loop {
            match *self.model_state.lock().unwrap() {
                ModelState::Ready => break,
                ModelState::Failed => return String::new(),
                ModelState::Loading => {}
            }
            if !shown { self.set_mode("loading"); shown = true; }
            thread::sleep(Duration::from_millis(250));
        }
        if shown { self.set_mode("writing"); }
        let mut m = self.model.lock().unwrap();
        let Some(model) = m.as_mut() else { return String::new() };
        match model.transcribe_with(audio, &ParakeetParams::default()) {
            Ok(r) => r.text.trim().to_string(),
            Err(e) => { log(&format!("transcribe failed: {e}")); String::new() }
        }
    }

    /// Pastes the cleaned (or, after the timeout, raw) words once per dictation.
    fn deliver(&self, id: i64, text: String) {
        if self.pending.lock().unwrap().remove(&id).is_none() { return; }
        paste(&self.app, &text);
        self.busy.store(false, Ordering::SeqCst);
        self.set_mode("ready");
    }

    fn nothing(&self) {
        self.busy.store(false, Ordering::SeqCst);
        self.set_mode("nothing");
        let app = self.app.clone();
        thread::spawn(move || {
            thread::sleep(Duration::from_secs(2));
            if let Some(e) = ENGINE.get() {
                if !e.busy.load(Ordering::SeqCst) && e.recording.lock().unwrap().is_none() { eval(&app, "mosaicVoice.mode('ready')"); }
            }
        });
    }

    fn level(&self, l: f32) {
        let mut last = self.last_level.lock().unwrap();
        if last.elapsed() < Duration::from_millis(45) { return; }
        *last = Instant::now();
        eval(&self.app, &format!("mosaicVoice.level({l:.3})"));
    }

    fn set_mode(&self, m: &str) { eval(&self.app, &format!("mosaicVoice.mode('{m}')")); }
}

fn load_model(e: &Engine) {
    let set = |s| *e.model_state.lock().unwrap() = s;
    let dir = data_dir().join(MODEL_NAME);
    if find_model(&dir).is_none() {
        log("downloading the speech model (~650 MB, first run only)");
        let _ = std::fs::create_dir_all(&dir);
        let archive = data_dir().join("parakeet.tar.gz.part");
        let ok = Command::new("curl").creation_flags(NO_WINDOW).args(["-sfL", "--retry", "3", "-o"]).arg(&archive).arg(MODEL_URL)
            .status().is_ok_and(|s| s.success())
            && Command::new("tar").creation_flags(NO_WINDOW).arg("-xzf").arg(&archive).arg("-C").arg(&dir)
                .status().is_ok_and(|s| s.success());
        let _ = std::fs::remove_file(&archive);
        if !ok { log("speech model download failed"); return set(ModelState::Failed); }
    }
    let Some(path) = find_model(&dir) else { log("speech model files missing after download"); return set(ModelState::Failed) };
    let t = Instant::now();
    match ParakeetModel::load(&path, &Quantization::Int8) {
        Ok(m) => { *e.model.lock().unwrap() = Some(m); log(&format!("speech model ready in {:.1?}", t.elapsed())); set(ModelState::Ready) }
        Err(err) => { log(&format!("speech model load failed: {err}")); set(ModelState::Failed) }
    }
}

/// The archive may unpack into a subfolder; find the one holding the encoder.
fn find_model(dir: &Path) -> Option<PathBuf> {
    let has = |d: &Path| d.join("encoder-model.int8.onnx").exists();
    if has(dir) { return Some(dir.to_path_buf()); }
    std::fs::read_dir(dir).ok()?.flatten().map(|e| e.path()).find(|p| p.is_dir() && has(p))
}

// ───────────────────────────── microphone ─────────────────────────────

/// The cpal stream lives on its own thread; audio stays in memory and is never written to disk.
struct Recording {
    stop: Sender<()>,
    samples: Arc<Mutex<Vec<f32>>>,
    rate: u32,
    thread: thread::JoinHandle<()>,
}

type LevelFn = Arc<dyn Fn(f32) + Send + Sync>;

impl Recording {
    fn start(level: LevelFn) -> Result<Self, String> {
        let (stop, stop_rx) = channel::<()>();
        let (ready_tx, ready_rx) = channel::<Result<u32, String>>();
        let samples = Arc::new(Mutex::new(Vec::with_capacity(48_000 * 30)));
        let buf = samples.clone();
        let thread = thread::spawn(move || {
            let run = || -> Result<(cpal::Stream, u32), String> {
                let dev = cpal::default_host().default_input_device().ok_or("No microphone found")?;
                let cfg = dev.default_input_config().map_err(|e| e.to_string())?;
                let (ch, rate, fmt) = (cfg.channels() as usize, cfg.sample_rate().0, cfg.sample_format());
                let cfg: cpal::StreamConfig = cfg.into();
                let stream = match fmt {
                    cpal::SampleFormat::F32 => build::<f32>(&dev, &cfg, ch, buf, level),
                    cpal::SampleFormat::I16 => build::<i16>(&dev, &cfg, ch, buf, level),
                    cpal::SampleFormat::U16 => build::<u16>(&dev, &cfg, ch, buf, level),
                    cpal::SampleFormat::I32 => build::<i32>(&dev, &cfg, ch, buf, level),
                    f => return Err(format!("unsupported mic format {f:?}")),
                }?;
                stream.play().map_err(|e| e.to_string())?;
                Ok((stream, rate))
            };
            match run() {
                Ok((stream, rate)) => { let _ = ready_tx.send(Ok(rate)); let _ = stop_rx.recv(); drop(stream); }
                Err(e) => { let _ = ready_tx.send(Err(e)); }
            }
        });
        let rate = ready_rx.recv_timeout(Duration::from_secs(5)).map_err(|_| "mic did not start".to_string())??;
        Ok(Recording { stop, samples, rate, thread })
    }

    fn stop(self) -> (Vec<f32>, u32) {
        let _ = self.stop.send(());
        let _ = self.thread.join();
        let s = std::mem::take(&mut *self.samples.lock().unwrap());
        (s, self.rate)
    }
}

fn build<T>(dev: &cpal::Device, cfg: &cpal::StreamConfig, ch: usize, buf: Arc<Mutex<Vec<f32>>>, level: LevelFn) -> Result<cpal::Stream, String>
where
    T: cpal::SizedSample,
    f32: cpal::FromSample<T>,
{
    dev.build_input_stream(
        cfg,
        move |data: &[T], _| {
            let mono: Vec<f32> = data.chunks(ch).map(|f| f.iter().map(|s| s.to_sample::<f32>()).sum::<f32>() / ch as f32).collect();
            let rms = (mono.iter().map(|s| s * s).sum::<f32>() / mono.len().max(1) as f32).sqrt();
            level((rms * 10.0).min(1.0));
            buf.lock().unwrap().extend_from_slice(&mono);
        },
        |e| log(&format!("mic stream error: {e}")),
        None,
    )
    .map_err(|e| e.to_string())
}

/// Down to the 16 kHz Parakeet expects, averaging each window so high tones don't fold back in.
fn to_16k(input: &[f32], rate: u32) -> Vec<f32> {
    if rate == RATE || input.is_empty() { return input.to_vec(); }
    let step = rate as f64 / RATE as f64;
    let n = (input.len() as f64 / step) as usize;
    (0..n)
        .map(|i| {
            let a = (i as f64 * step) as usize;
            let b = (((i + 1) as f64 * step) as usize).clamp(a + 1, input.len());
            input[a..b].iter().sum::<f32>() / (b - a) as f32
        })
        .collect()
}

// ───────────────────────────── Right Alt ─────────────────────────────

#[derive(Debug, Clone, Copy)]
enum Act { StartHold, HandsFree, Finish, Cancel }

#[derive(Clone, Copy)]
enum KeyState { Idle, Holding(Instant), Tapped(Instant), HandsFree }

struct Keys { state: KeyState, down: bool, generation: u64 }

static KEYS: Mutex<Keys> = Mutex::new(Keys { state: KeyState::Idle, down: false, generation: 0 });
static HOOK_TX: OnceLock<Mutex<Sender<Act>>> = OnceLock::new();

fn fire(a: Act) {
    if let Some(tx) = HOOK_TX.get() { let _ = tx.lock().unwrap().send(a); }
}

fn run_hook() {
    unsafe {
        if let Err(e) = SetWindowsHookExW(WH_KEYBOARD_LL, Some(hook), None, 0) {
            return log(&format!("could not listen for Right Alt: {e}"));
        }
        log("listening for Right Alt");
        let mut msg = MSG::default();
        while GetMessageW(&mut msg, None, 0, 0).as_bool() {
            let _ = TranslateMessage(&msg);
            DispatchMessageW(&msg);
        }
    }
}

/// Runs for every key press system-wide, so it only updates state and hands work off.
unsafe extern "system" fn hook(code: i32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    if code == HC_ACTION as i32 {
        let kb = &*(lparam.0 as *const KBDLLHOOKSTRUCT);
        let msg = wparam.0 as u32;
        // Skip our own Ctrl+V and anything else typed by software.
        if kb.flags.0 & LLKHF_INJECTED.0 == 0 {
            let down = msg == WM_KEYDOWN || msg == WM_SYSKEYDOWN;
            let up = msg == WM_KEYUP || msg == WM_SYSKEYUP;
            if key(kb.vkCode, kb.scanCode, down, up) { return LRESULT(1); }
        }
    }
    CallNextHookEx(None, code, wparam, lparam)
}

/// Returns true to swallow the key.
fn key(vk: u32, scan: u32, down: bool, up: bool) -> bool {
    // AltGr keyboards send a fake Left Ctrl (scan 0x21D) with Right Alt: it is part of the same key.
    if vk == VK_LCONTROL.0 as u32 && scan & 0x200 != 0 { return true; }
    let mut k = KEYS.lock().unwrap();
    if vk == VK_RMENU.0 as u32 {
        if down && !k.down { k.down = true; pressed(&mut k); }
        if up && k.down { k.down = false; released(&mut k); }
        return true;
    }
    if !down { return false; }
    match k.state {
        KeyState::Holding(_) | KeyState::Tapped(_) => {
            // Right Alt was being used as a modifier: give the shortcut back.
            k.state = KeyState::Idle;
            k.generation += 1;
            fire(Act::Cancel);
            false
        }
        KeyState::HandsFree if vk == VK_ESCAPE.0 as u32 => { k.state = KeyState::Idle; fire(Act::Cancel); true }
        _ => false,
    }
}

fn pressed(k: &mut Keys) {
    let now = Instant::now();
    match k.state {
        KeyState::Idle => { k.state = KeyState::Holding(now); fire(Act::StartHold); }
        KeyState::Tapped(at) if now - at <= DOUBLE_TAP => { k.generation += 1; k.state = KeyState::HandsFree; fire(Act::HandsFree); }
        KeyState::Tapped(_) => { k.generation += 1; k.state = KeyState::Holding(now); fire(Act::Cancel); fire(Act::StartHold); }
        KeyState::HandsFree => { k.state = KeyState::Idle; fire(Act::Finish); }
        KeyState::Holding(_) => {}
    }
}

fn released(k: &mut Keys) {
    let KeyState::Holding(since) = k.state else { return };
    let now = Instant::now();
    if now - since >= HOLD {
        k.state = KeyState::Idle;
        fire(Act::Finish);
        return;
    }
    // A quick tap: wait to see if a second tap makes it hands-free.
    k.state = KeyState::Tapped(now);
    k.generation += 1;
    let generation = k.generation;
    thread::spawn(move || {
        thread::sleep(DOUBLE_TAP);
        let mut k = KEYS.lock().unwrap();
        if k.generation == generation && matches!(k.state, KeyState::Tapped(_)) {
            k.state = KeyState::Idle;
            fire(Act::Cancel);
        }
    });
}

fn reset_keys() {
    let mut k = KEYS.lock().unwrap();
    k.state = KeyState::Idle;
    k.generation += 1;
}

// ───────────────────────────── paste ─────────────────────────────

/// Clipboard + Ctrl+V, then puts back the text that was on the clipboard (unless something
/// else copied meanwhile). Only text can be put back; an image on the clipboard is replaced.
fn paste(app: &AppHandle, text: &str) {
    use tauri_plugin_clipboard_manager::ClipboardExt;
    let cb = app.clipboard();
    let saved = cb.read_text().ok();
    if let Err(e) = cb.write_text(text.to_string()) { return log(&format!("clipboard write failed: {e}")); }
    let ours = unsafe { GetClipboardSequenceNumber() };
    let k = |vk: VIRTUAL_KEY, up: bool| INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 { ki: KEYBDINPUT { wVk: vk, wScan: 0, dwFlags: if up { KEYEVENTF_KEYUP } else { KEYBD_EVENT_FLAGS(0) }, time: 0, dwExtraInfo: 0 } },
    };
    let v = VIRTUAL_KEY(b'V' as u16);
    let inputs = [k(VK_CONTROL, false), k(v, false), k(v, true), k(VK_CONTROL, true)];
    unsafe { SendInput(&inputs, std::mem::size_of::<INPUT>() as i32) };
    let app = app.clone();
    thread::spawn(move || {
        thread::sleep(Duration::from_millis(800));
        if unsafe { GetClipboardSequenceNumber() } != ours { return; }
        if let Some(s) = saved { let _ = app.clipboard().write_text(s); }
    });
}

// ───────────────────────────── bubble ─────────────────────────────

fn create_bubble(app: &AppHandle) {
    let built = WebviewWindowBuilder::new(app, "voice-bubble", WebviewUrl::App("voice-bubble.html".into()))
        .title("Mosaic Voice")
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(false)
        .focused(false)
        .visible(false)
        .inner_size(90.0, 18.0)
        .build();
    let w = match built { Ok(w) => w, Err(e) => return log(&format!("bubble window failed: {e}")) };
    if let Ok(h) = w.hwnd() {
        let hwnd = HWND(h.0 as _);
        unsafe {
            // Never take focus from the app you're typing in, and stay out of Alt+Tab.
            let ex = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
            SetWindowLongPtrW(hwnd, GWL_EXSTYLE, ex | (WS_EX_NOACTIVATE.0 | WS_EX_TOOLWINDOW.0) as isize);
        }
    }
    place_bubble(app);
    if let Ok(h) = w.hwnd() { unsafe { let _ = ShowWindow(HWND(h.0 as _), SW_SHOWNOACTIVATE); } }
}

/// Bottom centre of the screen the mouse is on, just above the taskbar.
fn place_bubble(app: &AppHandle) {
    let (Some(w), Some(e)) = (app.get_webview_window("voice-bubble"), ENGINE.get()) else { return };
    let (cw, ch) = *e.bubble_size.lock().unwrap();
    let monitor = app.cursor_position().ok().and_then(|p| app.monitor_from_point(p.x, p.y).ok().flatten())
        .or_else(|| w.primary_monitor().ok().flatten());
    let Some(m) = monitor else { return };
    let s = m.scale_factor();
    let (pw, ph) = ((cw * s).ceil() as u32, (ch * s).ceil() as u32);
    let wa = m.work_area();
    let x = wa.position.x + (wa.size.width as i32 - pw as i32) / 2;
    let y = wa.position.y + wa.size.height as i32 - ph as i32 - (10.0 * s) as i32;
    let _ = w.set_size(PhysicalSize::new(pw, ph));
    let _ = w.set_position(PhysicalPosition::new(x, y));
}

fn eval(app: &AppHandle, js: &str) {
    if let Some(w) = app.get_webview_window("voice-bubble") {
        let _ = WebviewWindow::eval(&w, format!("window.mosaicVoice && {js}"));
    }
}

/// From the bubble page: its size after each render, and the hands-free ✕ / stop buttons.
pub fn bubble_action(_app: &AppHandle, action: &str, width: Option<f64>, height: Option<f64>) {
    let Some(e) = ENGINE.get() else { return };
    match action {
        "size" => {
            if let (Some(w), Some(h)) = (width, height) {
                *e.bubble_size.lock().unwrap() = (w.max(1.0), h.max(1.0));
                place_bubble(&e.app);
            }
        }
        "cancel" => { reset_keys(); e.cancel(); }
        "stop" => { reset_keys(); e.finish(); }
        _ => {}
    }
}

// ───────────────────────────── permissions ─────────────────────────────

/// Windows' microphone privacy switches (Settings → Privacy → Microphone). A missing value
/// means the default, which is on.
pub fn mic_allowed() -> bool {
    const BASE: &str = r"Software\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore\microphone";
    let denied = |root: HKEY, path: &str| read_sz(root, path, "Value").as_deref() == Some("Deny");
    !(denied(HKEY_LOCAL_MACHINE, BASE) || denied(HKEY_CURRENT_USER, BASE) || denied(HKEY_CURRENT_USER, &format!(r"{BASE}\NonPackaged")))
}

fn read_sz(root: HKEY, path: &str, name: &str) -> Option<String> {
    let mut buf = [0u16; 64];
    let mut len = (buf.len() * 2) as u32;
    let r = unsafe {
        RegGetValueW(root, &HSTRING::from(path), &HSTRING::from(name), RRF_RT_REG_SZ, None, Some(buf.as_mut_ptr().cast()), Some(&mut len))
    };
    if r.is_err() { return None; }
    let n = (len as usize / 2).saturating_sub(1);
    Some(String::from_utf16_lossy(&buf[..n]))
}

pub fn open_mic_settings() {
    let _ = Command::new("explorer.exe").arg("ms-settings:privacy-microphone").spawn();
}
