// Records the landing-page demo from scripts/demo/stage.html.
//
//   1. npm run dev                      (stage served at :5173)
//   2. npm i --no-save playwright-core  (uses your installed Google Chrome)
//   3. node scripts/demo/record.mjs     -> public/media/demo.{webm,mp4} + demo-poster.jpg
//
// The page runs in slow motion (CSS animations and timers SLOW× slower) while 2x screenshots
// are taken as fast as possible; frames are then retimed back to real speed and resampled
// to a constant 30 fps, so the result is smooth no matter how slow screenshots are.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const { chromium } = await import(process.env.PLAYWRIGHT_CORE ?? 'playwright-core');

const URL = process.env.STAGE_URL ?? 'http://localhost:5173/scripts/demo/stage.html';
const OUT = resolve(import.meta.dirname, '../../public/media');
const W = 960;
const H = 540;
const SLOW = 8;

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 2 });
await page.goto(URL, { waitUntil: 'networkidle' });
await page.evaluate(() => document.fonts.ready);
await page.waitForFunction(() => !!window.stage);

// Stretch the app's own timers (toast lifetime, focus delays) to match the slowed animations
await page.evaluate((slow) => {
  const orig = window.setTimeout;
  window.setTimeout = (fn, ms = 0, ...a) => orig(fn, ms * slow, ...a);
}, SLOW);
const cdp = await page.context().newCDPSession(page);
await cdp.send('Animation.enable');
await cdp.send('Animation.setPlaybackRate', { playbackRate: 1 / SLOW });

const wait = (ms) => page.waitForTimeout(ms * SLOW);
const stage = (fn, arg) => page.evaluate(([f, a]) => window.stage[f](a), [fn, arg]);

const frames = [];
let recording = true;
const t0 = Date.now();
const capture = (async () => {
  while (recording) {
    const t = (Date.now() - t0) / 1000 / SLOW;
    frames.push({ data: await page.screenshot({ type: 'jpeg', quality: 95 }), t });
  }
})();

// --- the take -------------------------------------------------------------
await wait(700); // empty desktop
await stage('keys', '⌘ ⇧ V');
await wait(250);
await stage('open');
await wait(900);
await stage('keys', null);
await wait(500);

// Browse down to the link, peek at it with Quick Look, go back
for (let i = 0; i < 2; i++) {
  await stage('keys', '↓');
  await page.keyboard.press('ArrowDown');
  await wait(600);
}
await stage('keys', 'space');
await page.keyboard.press('Space');
await wait(1500);
await stage('keys', 'esc');
await page.keyboard.press('Escape');
await wait(650);

// Back to search and narrow it down
await stage('keys', '⌘ F');
await page.keyboard.press('Meta+F');
await wait(500);
let typed = '';
for (const ch of 'git p') {
  typed += ch;
  await page.keyboard.press(ch === ' ' ? 'Space' : ch);
  await stage('keys', typed);
  await wait(ch === 't' ? 650 : 190); // pause on "git" so the two matches register
}
await wait(800);

await stage('keys', '↩');
await page.keyboard.press('Enter');
await wait(1700);
await stage('keys', null);
await stage('close');
await wait(900); // back to the empty desktop so the loop seams
// ---------------------------------------------------------------------------

recording = false;
await capture;
await browser.close();

// Write frames + an ffmpeg concat list using each frame's real duration
const dir = mkdtempSync(join(tmpdir(), 'clipplic-demo-'));
const list = [];
frames.forEach((f, i) => {
  const name = `f${String(i).padStart(5, '0')}.jpg`;
  writeFileSync(join(dir, name), f.data);
  const next = frames[i + 1]?.t ?? f.t + 1 / 30;
  list.push(`file '${name}'`, `duration ${Math.max(next - f.t, 0.001).toFixed(4)}`);
});
list.push(`file 'f${String(frames.length - 1).padStart(5, '0')}.jpg'`);
writeFileSync(join(dir, 'list.txt'), list.join('\n'));
console.log(`captured ${frames.length} frames over ${(frames.at(-1).t - frames[0].t).toFixed(2)}s`);

const master = join(dir, 'master.mp4');
const ff = (...args) => execFileSync('ffmpeg', ['-y', '-v', 'error', ...args], { stdio: 'inherit' });
ff('-f', 'concat', '-safe', '0', '-i', join(dir, 'list.txt'), '-vf', 'fps=30,format=yuv420p', '-c:v', 'libx264', '-crf', '10', '-preset', 'slow', master);
ff('-i', master, '-c:v', 'libvpx-vp9', '-crf', '40', '-b:v', '0', '-row-mt', '1', '-an', join(OUT, 'demo.webm'));
ff('-i', master, '-c:v', 'libx264', '-crf', '28', '-preset', 'slow', '-movflags', '+faststart', '-an', join(OUT, 'demo.mp4'));
// Poster: panel open with the list visible
ff('-ss', '2.4', '-i', master, '-frames:v', '1', '-q:v', '5', join(OUT, 'demo-poster.jpg'));
rmSync(dir, { recursive: true, force: true });
console.log('wrote public/media/demo.webm, demo.mp4, demo-poster.jpg');
