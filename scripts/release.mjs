// A Mosaic for other people: npm run release
// Builds apart from the installed app, leaves out private data, checks that nothing personal is
// inside, and puts the result in release/. It never installs, uploads or publishes anything.
import { spawnSync, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { homedir, userInfo } from 'node:os';
import fs from 'node:fs';
import path from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const target = path.join(root, 'src-tauri/target-public');
const identities = execFileSync('security', ['find-identity', '-v', '-p', 'codesigning'], { encoding: 'utf8' });
const developer = identities.match(/"(Developer ID Application: [^"]+)"/)?.[1];
const env = {
  ...process.env, MOSAIC_PUBLIC: '1', CARGO_TARGET_DIR: target,
  APPLE_SIGNING_IDENTITY: process.env.APPLE_SIGNING_IDENTITY || developer || '-',
  CFLAGS: `${process.env.CFLAGS ?? ''} -ffile-prefix-map=${homedir()}=/build`.trim(),
  CXXFLAGS: `${process.env.CXXFLAGS ?? ''} -ffile-prefix-map=${homedir()}=/build`.trim(),
  RUSTFLAGS: `${process.env.RUSTFLAGS ?? ''} --remap-path-prefix=${homedir()}=/build`.trim(),
};
const { version } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const out = path.join(root, 'release'); fs.mkdirSync(out, { recursive: true });
const zip = path.join(out, `Mosaic-${version}-${process.arch}.zip`);
fs.rmSync(zip, { force: true });
const built = spawnSync(path.join(root, 'node_modules/.bin/tauri'), ['build', '--bundles', 'app'], { cwd: root, env, stdio: 'inherit' });
if (built.status !== 0) process.exit(built.status ?? 1);

const app = path.join(target, 'release/bundle/macos/mosaic.app');
// Words that would mean something private came along: this Mac's user, and every Field notes client.
const words = new Set([`/Users/${userInfo().username}`]);
const notes = path.join(root, 'public/fieldnotes');
for (const f of ['my-clients.js', 'workstreams-data.js']) {
  const p = path.join(notes, f);
  if (fs.existsSync(p)) for (const m of fs.readFileSync(p, 'utf8').matchAll(/["']?\bname["']?\s*:\s*["'`]([^"'`]{6,60})["'`]/g)) words.add(m[1]);
}
const files = [path.join(root, 'dist'), app].flatMap(function list(p) { return fs.statSync(p).isDirectory() ? fs.readdirSync(p).flatMap((n) => list(path.join(p, n))) : [p]; });
const found = files.flatMap((f) => { const b = fs.readFileSync(f); return [...words].filter((w) => b.includes(w)).map((w) => `${path.relative(root, f)}: ${w}`); });
if (found.length) { console.error(`\nStopped: private words are inside this build.\n${found.slice(0, 40).join('\n')}`); process.exit(1); }

execFileSync('ditto', ['-c', '-k', '--keepParent', app, zip]);
console.log(`\nChecked ${files.length} files for ${words.size} private words: none found.\n${zip}`);
if (!developer) console.log('Not ready to share yet: there is no Developer ID certificate on this Mac, so other Macs will block it.');
