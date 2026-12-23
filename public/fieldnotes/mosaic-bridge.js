// Fieldnotes runs inside Mosaic as an iframe, either as the Field notes page or
// as a pane in a workspace (?pane=<panel id>). It expects window.__TAURI__ the
// way the standalone app had it, so hand it a small stand-in that routes its
// commands to Mosaic's fieldnotes_* handlers. Webview zoom is left out on
// purpose: zooming the webview would zoom all of Mosaic, so Fieldnotes falls
// back to CSS zoom. Drag-drop arrives from the parent via __fieldnotesDrop.
(() => {
  const internals = window.parent?.__TAURI_INTERNALS__;
  if (!internals) return;

  const pane = new URLSearchParams(location.search).get('pane') || 'main';
  if (pane !== 'main') document.documentElement.classList.add('in-pane');

  // Follow Mosaic's theme (Settings > Theme), live.
  const root = window.parent.document.documentElement;
  // The colour of the print on show comes along too (lib/theme.ts sets it on the window), so the buttons match.
  const mirrorTheme = () => {
    const mine = document.documentElement;
    mine.dataset.theme = root.dataset.theme || 'day';
    for (const name of ['--main', '--main-hover', '--link', '--paper']) {
      const v = root.style.getPropertyValue(name);
      if (v) mine.style.setProperty(`--print${name.slice(1)}`, v);
    }
  };
  mirrorTheme();
  new MutationObserver(mirrorTheme).observe(root, { attributes: true, attributeFilter: ['data-theme', 'data-print', 'style'] });

  // Mosaic grows with its window (one rem). Field notes is drawn in px for a 15px rem, so it takes the same step
  // up, and 100% here is the size of everything else in Mosaic.
  window.__mosaicScale = () => (parseFloat(window.parent.getComputedStyle(root).fontSize) || 15) / 15;
  window.parent.addEventListener('resize', () => window.dispatchEvent(new Event('mosaic-scale')));

  // Every open copy shares one data file, but each keeps its own view
  // (client, list, zoom, sort) so panes can sit on different clients.
  const viewKey = `fieldnotes-view-${pane}`;
  const VIEW_FIELDS = ['activeClient', 'activeTab', 'zoom', 'sortFirst'];
  const readView = () => {
    try { return JSON.parse(localStorage.getItem(viewKey) || '{}'); } catch { return {}; }
  };
  // Sizes changed on Dec 23 2026 to match the rest of Mosaic. A zoom saved before then was set against the old,
  // larger sizes, so it goes back to 100% once.
  if (!localStorage.getItem(`fieldnotes-size-2-${pane}`)) {
    localStorage.setItem(viewKey, JSON.stringify({ ...readView(), zoom: 1 }));
    localStorage.setItem(`fieldnotes-size-2-${pane}`, '1');
  }
  // A new pane starts at 100% rather than inheriting the main page's zoom.
  const paneDefaults = pane === 'main' ? {} : { zoom: 1 };
  const withOwnView = (data) => ({ ...data, _settings: { ...(data?._settings || {}), ...paneDefaults, ...readView() } });

  const channel = new BroadcastChannel('fieldnotes-sync');
  const call = (cmd, args) => internals.invoke(`fieldnotes_${cmd}`, args);

  async function invoke(cmd, args) {
    if (cmd === 'load_state') return withOwnView(await call(cmd, args));
    const result = await call(cmd, args);
    if (cmd === 'save_state') {
      const settings = args?.state?._settings || {};
      const view = {};
      for (const field of VIEW_FIELDS) if (field in settings) view[field] = settings[field];
      localStorage.setItem(viewKey, JSON.stringify(view));
      channel.postMessage({ from: pane });
    }
    return result;
  }

  // Another copy saved: pick up its changes so this one never saves over them.
  // `state`, `clients` and `render` are app.js globals.
  channel.onmessage = async ({ data }) => {
    if (data?.from === pane) return;
    const fresh = withOwnView(await call('load_state'));
    for (const c of fresh._custom_clients || []) {
      if (!clients.some((x) => x.id === c.id)) clients.push(c);
    }
    state = fresh;
    render();
  };

  let dropHandler = null;
  window.__fieldnotesDrop = (event) => dropHandler?.(event);
  window.__TAURI__ = {
    core: { invoke },
    webview: {
      getCurrentWebview: () => ({
        onDragDropEvent: async (handler) => { dropHandler = handler; return () => { dropHandler = null; }; },
      }),
    },
  };
})();
