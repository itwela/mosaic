# Mosaic app icon

The Print Pulled (Dec 22 2026). Four blocks registered on one print, laid on the
same carved seigaiha sea that moves under every screen: Prussian blue, vermilion,
washi white and pale indigo, on sumi-indigo. Generated with GPT image (Codex
image_gen). The raw generation is `src-tauri/icons/mosaic-print-master.png`. It was
fitted to the macOS icon grid (824px body on a 1024px canvas, 185px corner radius,
soft shadow), which gives `mosaic-icon.png`. The platform assets are generated with:

```sh
npx tauri icon public/mosaic-icon.png --ios-color '#0b0e13'
```

## Generation prompt

Production macOS app icon for an app called Mosaic as a Japanese woodblock print. A rounded-square tile of dark indigo-black (#0b0e13) printed ink with faint carved seigaiha wave scales across it. On it, centred, four square printed blocks in a 2x2 grid with narrow gaps, like four colour blocks registered for one print: Prussian blue #23487f, vermilion #c23b27, washi off-white cool grey #eef1f4, and pale Hokusai blue. Real woodblock texture: baren rubbing grain, soft uneven ink edges, paper fibre, very slight registration offset, small kento registration notch at the lower-left corner of the tile. Flat, straight-on, symmetric, generous padding, bold and readable at 32 pixels, no text, no letters, no watermark.

The stained-glass icon this replaced is `src-tauri/icons/mosaic-glass-master.png`.
