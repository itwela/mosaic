import { useEffect, useRef, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { LogicalSize, PhysicalPosition, PhysicalSize } from "@tauri-apps/api/dpi";
import { currentMonitor, getCurrentWindow, primaryMonitor } from "@tauri-apps/api/window";
import { listen } from "@tauri-apps/api/event";
import JSZip from "jszip";
import Nav from "./one/Nav";
import Home from "./one/Home";
import ChatView, { setLightbox } from "./one/ChatView";
import StudioView from "./one/StudioView";
import TeamView from "./one/TeamView";
import LibraryView, { Lightbox, openLightbox } from "./one/LibraryView";
import ActivityView from "./one/ActivityView";
import { ProjectFace } from "./one/ProjectIcon";
import ProjectView, { ProjectSide } from "./one/ProjectView";
import SettingsView from "./one/SettingsView";
import HelpView from "./one/HelpView";
import Finder from "./one/Finder";
import { Notes } from "./one/bits";
import { applyTextSize, findAis, followName, giveIcon, goTo, isReady, projects, ready, setProject, spot } from "./one/store";
import { homeDir } from "@tauri-apps/api/path";
import { setHome } from "./ai/home.ts";
import { loadModels, startChats } from "./ai/chats.ts";
import { follow, Watch } from "./ai/light.ts";
import { resumeJobs } from "./ai/studio.ts";
import WorkspaceGrid from "./components/WorkspaceGrid";
import AboutView from "./components/AboutView";
import CommandsPage from "./one/CommandsPage";
import AllRunningView from "./components/AllRunningView";
import FieldnotesView from "./components/FieldnotesView";
import MeetingsView from "./components/MeetingsView";
import { listen as listenVoice } from "@tauri-apps/api/event";
import UndoToast from "./components/UndoToast";
import PrintGround from "./one/PrintGround";
import { useWallView } from "./one/wallview";
import TuckedPill from "./one/TuckedPill";
import { usePrint, useTheme } from "./lib/theme";
import { Workspace } from "./types";
import { sessionToMeta, SessionStatus, TabMeta, AgentScreenState, TabSignals } from "./lib/agents";
import { createWorkspaceBundle, EmbeddedFile, loadWorkspaces, parseWorkspaceBundle, saveWorkspaces, setWorkspaceMutator } from "./store/workspaces";
import { insertAt, pushUndo } from "./store/undo";
import { recordCommand } from "./store/commands";
import { getLastTerminal } from "./store/tasks";
import "./App.css";
import "./themes/panes.css";
import "./one/one.css";
import "./one/objects.css";
import "./one/print.css";

const STATUS_POLL_MS = 2000;

export default function App() {
  const [workspaces, setWorkspaces] = useState<Workspace[]>(() => {
    const first = !localStorage.getItem("mosaic-workspaces"), ws = loadWorkspaces();
    if (first) giveIcon(ws[0], []);
    return ws;
  });
  const here = spot.use(), prefs = projects.use();
  const [finding, setFinding] = useState(false);
  // The project on screen, or the last one that was.
  const [lastId, setLastId] = useState<string>(workspaces[0]?.id ?? "");
  const activeId = here.at === "project" && here.project && workspaces.some((w) => w.id === here.project) ? here.project : lastId;
  const activeWs = workspaces.find((w) => w.id === activeId);
  const side = prefs[activeId]?.side ?? "panes";
  const view = here.at === "project" ? (side === "panes" ? "workspace" : "overview") : here.at;
  useEffect(() => { if (here.at === "project" && here.project) setLastId(here.project); }, [here]);
  const openProject = (id: string, panes = false) => { if (panes) setProject(id, { side: "panes" }); goTo({ at: "project", project: id }); };
  const [studioOpened, setStudioOpened] = useState(false);
  useEffect(() => { if (view === "studio") setStudioOpened(true); }, [view]);
  useEffect(() => {
    applyTextSize(); void homeDir().then(setHome, () => {}).then(() => { void startChats(); resumeJobs(); return findAis(); }).then(async () => { for (const a of ready.get() ?? []) if (isReady(ready.get(), a.id)) await loadModels(a.id); }); setLightbox((p) => openLightbox(p));
    const keys = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return;
      // Inside a terminal, Control belongs to the shell.
      if (e.ctrlKey && !e.metaKey && (e.target as Element)?.closest?.(".terminal-root")) return;
      const k = e.key.toLowerCase();
      if (k === "k") { e.preventDefault(); e.stopPropagation(); setFinding((f) => !f); }
      else if (k === "n") { e.preventDefault(); goTo({ at: "home" }); setTimeout(() => document.querySelector<HTMLTextAreaElement>(".hero textarea")?.focus(), 60); }
      else if (k === ",") { e.preventDefault(); goTo({ at: "settings" }); }
    };
    window.addEventListener("keydown", keys, true);
    return () => window.removeEventListener("keydown", keys, true);
  }, []);
  const [mountedWorkspaces, setMountedWorkspaces] = useState<Set<string>>(new Set());
  // Terminals only start once you open them, and then never restart.
  useEffect(() => {
    if (view !== "workspace" && view !== "all") return;
    setMountedWorkspaces((prev) => {
      if (view === "all" || prev.has(activeId)) return prev;
      const next = new Set(prev);
      next.add(activeId);
      return next;
    });
  }, [activeId, view]);
  const theme = useTheme(), print = usePrint(), wall = useWallView(workspaces);
  // The light's own colours run through the whole window: fills, links, the lit tile in the logo.
  useEffect(() => { const r = document.documentElement.style, l = wall.look; r.setProperty("--who", l.sky); r.setProperty("--who-deep", l.deep); r.setProperty("--who-night", l.night); r.setProperty("--frost", `url("${l.frost}")`); }, [wall.look]);
  // Field notes stays mounted after its first open so switching back is instant.
  const [fieldnotesOpened, setFieldnotesOpened] = useState(false);
  useEffect(() => { if (view === "fieldnotes") setFieldnotesOpened(true); }, [view]);
  const [openMeeting, setOpenMeeting] = useState<string | null>(null);
  useEffect(() => {
    const u = listenVoice<{ id: string }>("voice-open-meeting", (e) => { setOpenMeeting(e.payload.id); goTo({ at: "meetings" }); });
    return () => { u.then((f) => f()); };
  }, []);
  const [tabMeta, setTabMeta] = useState<Record<string, TabMeta>>({});
  const screenshotToggleRef = useRef<() => void>(() => {});
  // True while the window is tucked into its corner pill.
  const [tucked, setTucked] = useState(false);

  useEffect(() => {
    setWorkspaceMutator((fn) => setWorkspaces(fn));
    return () => setWorkspaceMutator(null);
  }, []);

  // Screenshot ("tuck") mode, the only thing that may resize the window: never do
  // it on focus, since macOS calls any screen-filling window "maximized". The shortcut
  // (Cmd/Ctrl+Shift+S, registered in Rust) and the same in-app key both toggle
  // a tiny bottom-right pill so the rest of the screen is free for screenshots.
  useEffect(() => {
    if (!isTauri()) return;

    const appWindow = getCurrentWindow();
    let screenshotMode = false;
    let screenshotNormal: { size: PhysicalSize; position: PhysicalPosition } | null = null;
    let lastToggleAt = 0;
    let toggling = false;
    let disposed = false;
    const unlisten: Array<() => void> = [];

    const toggleScreenshotMode = async () => {
      const now = Date.now();
      if (toggling || now - lastToggleAt < 350) return; // debounce the key + global shortcut double-fire
      lastToggleAt = now;
      toggling = true;
      try {
        if (screenshotMode) {
          screenshotMode = false;
          setTucked(false);
          if (navigator.userAgent.includes("Mac")) {
            await invoke("set_window_tucked", { tucked: false });
          } else {
            await appWindow.setAlwaysOnTop(false);
            await appWindow.setMinSize(new LogicalSize(390, 500));
            if (screenshotNormal) {
              await appWindow.setSize(screenshotNormal.size);
              await appWindow.setPosition(screenshotNormal.position);
            }
          }
          screenshotNormal = null;
        } else {
          screenshotMode = true;
          setTucked(true);
          if (await appWindow.isFullscreen()) await appWindow.setFullscreen(false);
          if (navigator.userAgent.includes("Mac")) {
            // No unmaximize here: Rust saves the exact frame and puts it back.
            await invoke("set_window_tucked", { tucked: true });
          } else {
            if (await appWindow.isMaximized()) await appWindow.unmaximize();
            const size = await appWindow.innerSize();
            const position = await appWindow.outerPosition();
            screenshotNormal = { size, position };
            const monitor = await currentMonitor() ?? await primaryMonitor();
            const w = 304;
            const h = 64;
            const mx = monitor?.position.x ?? 0;
            const my = monitor?.position.y ?? 0;
            const mw = monitor?.size.width ?? 0;
            const mh = monitor?.size.height ?? 0;
            const scale = monitor?.scaleFactor ?? 1;
            const x = mx + mw - (w + 16) * scale;
            const y = my + mh - (h + 48) * scale;
            await appWindow.setMinSize(new LogicalSize(w, h));
            await appWindow.setSize(new LogicalSize(w, h));
            await appWindow.setPosition(new PhysicalPosition(x, y));
            await appWindow.setAlwaysOnTop(true);
          }
        }
      } catch (error) {
        console.error("[mosaic] tuck failed", error);
        window.alert(`Could not toggle tuck: ${String(error)}`);
      } finally { toggling = false; }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === "s") {
        e.preventDefault();
        e.stopPropagation();
        void toggleScreenshotMode();
      }
    };
    // Capture phase so it fires even when xterm's textarea has keyboard focus.
    window.addEventListener("keydown", onKeyDown, true);
    screenshotToggleRef.current = () => { void toggleScreenshotMode(); };

    void (async () => {
      unlisten.push(await listen("toggle-screenshot-mode", () => { void toggleScreenshotMode(); }));
      if (disposed) unlisten.splice(0).forEach((off) => off());
    })();

    return () => {
      disposed = true;
      window.removeEventListener("keydown", onKeyDown, true);
      unlisten.splice(0).forEach((off) => off());
    };
  }, []);

  // The terminals in front of you. Looking at one puts out its red or green light.
  const facing = useRef(new Set<string>()), relight = useRef(() => {});
  facing.current = new Set(view === "workspace" && !tucked ? activeWs?.panels.map((p) => p.activeTabId) : []);
  const looking = [...facing.current].join();
  useEffect(() => { relight.current(); }, [looking]);

  // Poll the Rust side for what each live terminal is running, so tabs and
  // workspaces can show a live agent status dot.
  useEffect(() => {
    if (!isTauri()) return;
    let disposed = false;
    let sessions: SessionStatus[] = [];
    const screens: Record<string, AgentScreenState> = {};
    const signals: Record<string, TabSignals> = {};
    let watched = new Map<string, Watch>();
    const update = () => {
      const map: Record<string, TabMeta> = {}, next = new Map<string, Watch>(), now = Date.now(), here = !document.hidden && document.hasFocus();
      for (const s of sessions) {
        const m = sessionToMeta(s, screens[s.id], signals[s.id]);
        // Typing into it counts as looking, wherever it is shown.
        const seen = here && (facing.current.has(s.id) || now - (signals[s.id]?.inputAt ?? 0) < 1000);
        const w = follow(watched.get(s.id), m, seen, now);
        next.set(s.id, w); map[s.id] = { ...m, light: w.light };
      }
      watched = next;
      if (!disposed) setTabMeta(map);
    };
    relight.current = update;
    window.addEventListener("focus", update);
    const onNotify = (event: Event) => {
      const { id, state, at } = (event as CustomEvent<{ id: string; state: "attention" | "ready"; at: number }>).detail;
      signals[id] = { ...signals[id], notify: { state, at } };
      update();
    };
    const onInput = (event: Event) => {
      const { id, at } = (event as CustomEvent<{ id: string; at: number }>).detail;
      const prev = signals[id]?.inputAt ?? 0;
      signals[id] = { ...signals[id], inputAt: at };
      // Answering a prompt should clear the red right away, not on the next poll.
      if (at - prev > 500) update();
    };
    window.addEventListener("mosaic-agent-notify", onNotify);
    window.addEventListener("mosaic-agent-input", onInput);
    const onScreen = (event: Event) => {
      const { id, state } = (event as CustomEvent<{ id: string; state: AgentScreenState }>).detail;
      screens[id] = state;
      update();
    };
    window.addEventListener("mosaic-agent-screen", onScreen);
    const tick = async () => {
      try {
        const list = await invoke<SessionStatus[]>("pty_statuses");
        sessions = list;
        update();
      } catch { /* command not registered yet during first paint */ }
    };
    void tick();
    const interval = setInterval(tick, STATUS_POLL_MS);
    return () => {
      disposed = true;
      clearInterval(interval);
      window.removeEventListener("focus", update);
      window.removeEventListener("mosaic-agent-screen", onScreen);
      window.removeEventListener("mosaic-agent-notify", onNotify);
      window.removeEventListener("mosaic-agent-input", onInput);
    };
  }, []);

  useEffect(() => {
    saveWorkspaces(workspaces);
  }, [workspaces]);

  // Backfill the global command database from commands already saved to tabs.
  useEffect(() => {
    const seen = new Set<string>();
    for (const ws of workspaces) {
      for (const panel of ws.panels) {
        for (const tab of panel.tabs) {
          for (const cmd of tab.savedCommands ?? []) {
            if (!seen.has(cmd.text)) {
              seen.add(cmd.text);
              recordCommand(cmd.text, cmd.label);
            }
          }
        }
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Commands → Tasks "Run": jump to the terminal last typed in and send the script.
  useEffect(() => {
    const run = (event: Event) => {
      const { data, done } = (event as CustomEvent<{ data: string; done: (ok: boolean) => void }>).detail;
      const termId = getLastTerminal();
      const ws = termId ? workspaces.find((w) => w.panels.some((p) => p.tabs.some((t) => t.id === termId))) : undefined;
      if (!termId || !ws) { done(false); return; }
      openProject(ws.id, true);
      invoke("pty_write", { id: termId, data: `${data}\r` }).then(() => done(true), () => done(false));
    };
    window.addEventListener("mosaic-run-task", run);
    return () => window.removeEventListener("mosaic-run-task", run);
  }, [workspaces]);

  function updateWorkspace(updated: Workspace) {
    setWorkspaces((ws) => ws.map((w) => (w.id === updated.id ? updated : w)));
  }

  function addWorkspace(ws: Workspace) {
    giveIcon(ws, workspaces);
    setWorkspaces((prev) => [...prev, ws]);
    openProject(ws.id);
  }

  function renameWorkspace(id: string, name: string) {
    followName(id, name);
    setWorkspaces((ws) => ws.map((w) => (w.id === id ? { ...w, name } : w)));
  }

  function deleteWorkspace(id: string) {
    const index = workspaces.findIndex((w) => w.id === id);
    const ws = workspaces[index];
    if (!ws) return;
    const remaining = workspaces.filter((w) => w.id !== id);
    setWorkspaces(remaining);
    if (lastId === id) setLastId(remaining[0]?.id ?? "");
    if (here.project === id) goTo({ at: "home" });
    // Its shells keep running until the undo window closes.
    pushUndo(
      `Deleted "${ws.name}"`,
      () => {
        setWorkspaces((cur) => (cur.some((w) => w.id === ws.id) ? cur : insertAt(cur, index, ws)));
        openProject(ws.id);
      },
      () => {
        for (const panel of ws.panels) {
          for (const tab of panel.tabs) invoke("pty_kill", { id: tab.id }).catch(console.error);
        }
      },
    );
  }

  function reorderWorkspaces(next: Workspace[]) {
    setWorkspaces(next);
  }

  async function exportWorkspace(ws: Workspace) {
    const paths = [...new Set(ws.panels.flatMap((panel) =>
      (panel.launchItems ?? []).filter((item) => item.kind !== "url").map((item) => item.path)
    ))];
    const embeddedFiles: EmbeddedFile[] = [];
    for (const path of paths) {
      try {
        const result = await invoke<{ name: string; data: string } | null>("read_file_for_export", { path });
        if (result) embeddedFiles.push({ originalPath: path, ...result });
      } catch { /* inaccessible apps/directories stay path-based */ }
    }
    const zip = new JSZip();
    zip.file("workspace.json", JSON.stringify(createWorkspaceBundle(ws, embeddedFiles), null, 2));
    const blob = await zip.generateAsync({ type: "blob", mimeType: "application/zip" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${ws.name.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "") || "mosaic-workspace"}.mosaic.zip`;
    link.click();
    URL.revokeObjectURL(url);
  }

  function importWorkspace(file: File) {
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        let raw: any;
        if (file.name.toLowerCase().endsWith(".zip")) {
          const zip = await JSZip.loadAsync(reader.result as ArrayBuffer);
          const workspaceFile = zip.file("workspace.json");
          if (!workspaceFile) throw new Error("This archive does not contain a Mosaic workspace.");
          raw = JSON.parse(await workspaceFile.async("string"));
        } else {
          raw = JSON.parse(String(reader.result));
        }
        const imported = parseWorkspaceBundle(raw);
        const embeddedFiles = Array.isArray(raw.embeddedFiles) ? raw.embeddedFiles : [];
        if (embeddedFiles.length) {
          const restored = await Promise.all(embeddedFiles.map(async (file: EmbeddedFile) => {
            const path = await invoke<string>("restore_exported_file", { workspaceName: imported.name, name: file.name, data: file.data });
            return [file.originalPath, path] as const;
          }));
          const pathMap = new Map<string, string>(restored);
          imported.panels = imported.panels.map((panel) => ({
            ...panel,
            launchItems: panel.launchItems?.map((item) => ({ ...item, path: pathMap.get(item.path) ?? item.path })),
          }));
        }
        const duplicateCount = workspaces.filter((ws) => ws.name === imported.name).length;
        const workspace = duplicateCount ? { ...imported, name: `${imported.name} (${duplicateCount + 1})` } : imported;
        // A copy of a project that is still here is its own project; one that was deleted gets its chats and icon back.
        if (workspaces.some((ws) => ws.id === workspace.id)) workspace.id = crypto.randomUUID();
        if (!projects.get()[workspace.id]?.icon) giveIcon(workspace, workspaces);
        setWorkspaces((prev) => [...prev, workspace]);
        openProject(workspace.id);
      } catch (error) {
        window.alert(error instanceof Error ? error.message : "Could not import that workspace.");
      }
    };
    reader.onerror = () => window.alert("Could not read that workspace file.");
    if (file.name.toLowerCase().endsWith(".zip")) reader.readAsArrayBuffer(file);
    else reader.readAsText(file);
  }

  return (
    <div className="app" data-view={view} data-tucked={tucked || undefined}>
      <PrintGround working={wall.working} quiet={wall.quiet} tucked={tucked} night={theme === "night"} print={print} />
      {tucked && <TuckedPill tabMeta={tabMeta} onBack={() => screenshotToggleRef.current()} />}
      <Nav
        workspaces={workspaces}
        tabMeta={tabMeta}
        onOpen={(id) => openProject(id)}
        onAdd={addWorkspace}
        onRename={renameWorkspace}
        onDelete={deleteWorkspace}
        onReorder={reorderWorkspaces}
        onExport={exportWorkspace}
        onImport={importWorkspace}
        onFind={() => setFinding(true)}
        onTuck={() => screenshotToggleRef.current()}
      />
      <main className="stage one">
      {view === "home" && <Home workspaces={workspaces} tabMeta={tabMeta} onOpenProject={openProject} />}
      {view === "chat" && here.chat && <ChatView key={here.chat} id={here.chat} workspaces={workspaces} onOpenProject={openProject} />}
      {studioOpened && <StudioView visible={view === "studio"} />}
      {view === "team" && <TeamView />}
      {view === "library" && <LibraryView />}
      {view === "overview" && activeWs && <ProjectView key={activeId} w={activeWs} i={workspaces.indexOf(activeWs)} tabMeta={tabMeta} onPanes={() => openProject(activeId, true)} side={<ProjectSide id={activeId} side="overview" />} />}
      {view === "all" && (
        <AllRunningView
          workspaces={workspaces}
          tabMeta={tabMeta}
          onOpenWorkspace={(id) => openProject(id, true)}
          onToggleScreenshot={() => screenshotToggleRef.current()}
        />
      )}
      {view === "activity" && <ActivityView />}
      {view === "about" && <AboutView />}
      {view === "help" && <HelpView />}
      {view === "settings" && <SettingsView />}
      {view === "commands" && <CommandsPage />}
      <MeetingsView visible={view === "meetings"} openId={openMeeting} />
      {fieldnotesOpened && <FieldnotesView visible={view === "fieldnotes"} onToggleScreenshot={() => screenshotToggleRef.current()} />}

      {/* Mount workspaces lazily on first visit, then keep visited grids mounted so terminals never restart */}
      {workspaces.filter((ws) => mountedWorkspaces.has(ws.id)).map((ws) => (
        <div
          key={ws.id}
          style={{ display: view === "workspace" && ws.id === activeId ? "contents" : "none" }}
        >
          <WorkspaceGrid
            active={view === "workspace" && ws.id === activeId}
            workspace={ws}
            tabMeta={tabMeta}
            onUpdate={updateWorkspace}
            onToggleScreenshot={() => screenshotToggleRef.current()}
            side={<ProjectSide id={ws.id} side="panes" />}
            face={<ProjectFace id={ws.id} i={workspaces.indexOf(ws)} />}
          />
        </div>
      ))}
      </main>
      <Lightbox />
      <Notes />
      {finding && <Finder workspaces={workspaces} onOpenProject={(id) => openProject(id)} onClose={() => setFinding(false)} />}
      <UndoToast />
    </div>
  );
}
