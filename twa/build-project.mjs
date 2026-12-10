// Generates the Android project for the APK: a Trusted Web Activity (TWA), a thin shell that opens the site in Chrome,
// full screen. It holds no app code — content updates arrive with each Pages deploy; the APK only needs rebuilding for a
// new icon or name. Run by .github/workflows/apk.yml (ported from the CrewRoster repo's roster-lite-apk.yml):
//   BASE=/BTTS_Predictor/ node twa/build-project.mjs <output dir> <keystore path>
// The web manifest and icons come from THIS build (dist/, made with the same VITE_BASE as the site), served on localhost
// while the project is generated, so the APK matches what Pages publishes.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { TwaManifest, TwaGenerator, ConsoleLog } from '@bubblewrap/core';

const [outDir, keystore] = process.argv.slice(2);
if (!outDir || !keystore) throw new Error('uso: node twa/build-project.mjs <pasta de saída> <keystore>');

const HOST = 'f100pilot.github.io';
const PACKAGE_ID = 'io.github.f100pilot.bttspro';
const BASE = process.env.BASE ?? '/BTTS_Predictor/'; // the Pages path = "/<repository name>/"
if (!/^\/[\w.-]+\/$/.test(BASE)) throw new Error(`BASE inválido: ${BASE}`);

const DIST = new URL('../dist/', import.meta.url);
const TYPES = { '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.json': 'application/json' };
// <BASE><path> → dist/<path>, like the deployed site (the manifest's icon paths resolve against it).
const server = createServer((req, res) => {
  const path = decodeURIComponent((req.url ?? '').split('?')[0]);
  const name = path.startsWith(BASE) ? path.slice(BASE.length) : '';
  if (!/^[\w.-]+(\/[\w.-]+)?$/.test(name)) { res.writeHead(404).end(); return; }
  try {
    const body = readFileSync(new URL(name, DIST));
    res.writeHead(200, { 'content-type': TYPES[name.slice(name.lastIndexOf('.'))] ?? 'application/octet-stream' }).end(body);
  } catch { res.writeHead(404).end(); }
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const local = new URL(`http://127.0.0.1:${server.address().port}${BASE}manifest.webmanifest`);
const web = JSON.parse(readFileSync(new URL('manifest.webmanifest', DIST), 'utf8'));
const m = TwaManifest.fromWebManifestJson(local, web);
m.host = HOST;
m.startUrl = BASE;
m.fullScopeUrl = new URL(`https://${HOST}${BASE}`);
// Read by the generator to embed a copy of the manifest in the APK.
m.webManifestUrl = local;
m.packageId = PACKAGE_ID;
m.name = 'BTTS Analytics Pro';
m.launcherName = 'BTTS Pro';
m.shortcuts = []; // no launcher shortcuts
m.enableNotifications = false;
m.fallbackType = 'customtabs';
m.minSdkVersion = 24; // androidbrowserhelper 2.7 needs Android 7+
m.signingKey = { path: keystore, alias: 'btts' };
m.appVersionName = process.env.APP_VERSION ?? '1.0.0';
m.appVersionCode = Number(process.env.VERSION_CODE ?? 1);
const problem = m.validate();
if (problem) throw new Error(problem);
try {
  await new TwaGenerator().createTwaProject(outDir, m, new ConsoleLog('twa'));
} finally {
  server.closeAllConnections(); // the generator's keep-alive sockets would hold the process open
  server.close();
}
// The project records where the manifest lives (a resValue in app/build.gradle, twa-manifest.json): the real site, not
// the temporary local server.
for (const f of ['app/build.gradle', 'twa-manifest.json']) {
  const file = new URL(f, new URL(`${outDir.replace(/\/?$/, '/')}`, `file://${process.cwd()}/`));
  if (existsSync(file)) writeFileSync(file, readFileSync(file, 'utf8').replaceAll(local.origin, `https://${HOST}`));
}
console.log(`TWA project for https://${HOST}${m.startUrl} (${PACKAGE_ID}) → ${outDir}`);
