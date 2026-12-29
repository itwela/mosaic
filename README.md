# Mosaic

Every AI you use, in one place.

People argue about which AI is best. Mosaic is built on the idea that you don't have to pick:
Claude, GPT, Gemini, Grok and DeepSeek are each a small piece, and together they make the full
picture. You sign in with the accounts and plans you already have.

- **Ask one, or ask several.** Each AI answers on its own, then one writes a final answer from the best of it.
- **Projects.** Chats, files, links and live terminals kept together, still running when you switch away.
- **Talk instead of typing.** Hold a key and speak in any app. It is written up on your Mac.
- **Meetings.** Record a call and keep the notes.
- **Studio.** Make pictures and video.
- **Activity.** The words you've said and the tokens each AI has used, over time. Only counts are kept, and only on your computer.

Made by Caveman Creative. Free and open source.

Built with [Tauri](https://tauri.app) (Rust) + React + TypeScript.

---

## What it runs on

- A Mac with Apple silicon, on macOS 13 or newer. Talking and meeting notes need macOS 26.
- At least one AI account. Mosaic installs each AI's own app and opens its sign-in for you.
- Choose the exact model for each AI, or leave it on Automatic.

## Requirements

You need three things installed before you can run Mosaic from source:

1. **Node.js** (v18 or newer) — https://nodejs.org
2. **Rust** — https://rustup.rs
3. **Tauri's system dependencies** for your OS — follow the short list on the
   official page: https://tauri.app/start/prerequisites/
   (On macOS this is just the Xcode Command Line Tools: `xcode-select --install`.)

## Run it (development)

```bash
# 1. Get the code
git clone https://github.com/itwela/mosaic.git
cd mosaic

# 2. Install the frontend dependencies
npm install

# 3. Launch the app
npm run tauri dev
```

The first launch compiles the Rust side, so it takes a few minutes. After that
it's fast.

## Build a real app (optional)

To produce an installable app bundle for your machine:

```bash
# macOS only, once per Mac: creates a local code-signing identity in your login keychain
npm run signing:setup
npm run tauri build
```

macOS installed builds use the same signing certificate on every update so saved
privacy grants can match the updated app. The build wrapper refuses ad-hoc signing.
The setup command creates `Mosaic Local Development` with user-level code-signing
trust only; it does not add TLS trust or grant file access. Its private key remains
in your login keychain and codesign is the only allowed application. Keep that
identity for future builds. `APPLE_SIGNING_IDENTITY` can select an existing Apple
signing certificate instead. A local certificate is for this Mac's own builds;
distribution to other people should use Developer ID signing and notarization.

After switching from an ad-hoc build, macOS may ask you to approve the signed app
once. Setup verifies real directory enumeration for Desktop, Documents and
Downloads, which are separate permissions. Full Disk Access may require quitting
and reopening Mosaic before the new grant takes effect.

The finished app lands in `src-tauri/target/release/bundle/`.

### A build for other people

```bash
npm run release
```

This leaves out your Field notes clients, checks that nothing private is inside, and puts a zip in
`release/`. It doesn't touch your installed Mosaic or publish anything. For other Macs to open it,
it has to be signed with an Apple Developer ID and checked by Apple. The same command does both once
this Mac has:

1. A "Developer ID Application" certificate (Xcode, Settings, Accounts, Manage Certificates).
2. Your Apple sign-in saved in the keychain: `xcrun notarytool store-credentials mosaic`

It ends by telling you whether the file is ready to share.

To build your own copy without replacing the one that is open, use `npm run tauri -- build --no-install`.

## Getting updates later

### Field notes data

Mosaic automatically reads the local Field notes data files from the checkout
it was built from. Changes to `public/fieldnotes/my-clients.js` and
`workstreams-data.js` appear within two seconds, including in the installed
app. There is no consumer sync command, app rebuild, or reinstall for data edits.
The source checkout must remain at its build location for this local workflow.

Open note/screenshot dialogs delay refresh until dismissed. Saved statuses,
notes, and attachments remain in `checklists.json`; keep task IDs stable to
retain them. Incomplete or invalid source edits keep the last displayed data
and are retried automatically.

If the source checkout is absent, Mosaic reads `clients.json` from its shared
Field notes data directory, falling back to its bundled clients when no file
exists. `scripts/sync-fieldnotes.mjs` is an optional developer export tool for
creating that portable JSON snapshot, not part of the consumer workflow.

Because Mosaic lives on GitHub, you don't reinstall to get new versions. From
your `mosaic` folder:

```bash
git pull
npm install
npm run tauri dev
```

`git pull` grabs whatever has changed since you last cloned it — that's the
whole point of pulling from a repo instead of a one-time copy.

## License

MIT — see [LICENSE](LICENSE). Use it, change it, share it.
