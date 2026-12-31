import { spawn, execSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';

const ROOT = process.cwd();
const PORT = 3127;
const BASE = `http://127.0.0.1:${PORT}`;

// Isolated data dir so port 3000 real data is never touched.
const tmpData = fs.mkdtempSync(path.join(os.tmpdir(), 'dxb-placard-smoke-'));
fs.cpSync(path.join(ROOT, 'src', 'data'), tmpData, { recursive: true });

let server;
function startServer() {
  return new Promise((resolve, reject) => {
    server = spawn('npm', ['run', 'dev'], {
      cwd: ROOT,
      env: { ...process.env, PORT: String(PORT), DXB_OPS_DATA_DIR: tmpData, NODE_ENV: 'development' },
      shell: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let ready = false;
    const onData = (buf) => {
      const s = buf.toString();
      if (!ready && (s.includes('Local:') || s.includes(`:${PORT}`) || s.includes('ready'))) {
        // give vite a moment
        setTimeout(() => { ready = true; resolve(); }, 4000);
      }
    };
    server.stdout.on('data', onData);
    server.stderr.on('data', onData);
    server.on('exit', (code) => { if (!ready) reject(new Error(`server exited ${code}`)); });
    setTimeout(() => { if (!ready) { ready = true; resolve(); } }, 25000);
  });
}

async function main() {
  await startServer();
  const browser = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
  const page = await browser.newPage();
  try {
    await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForTimeout(3000);
    await page.getByRole('button', { name: 'Toggle Floating Tools Workspace Hub' }).click();
    await page.waitForTimeout(1500);
    await page.getByRole('button', { name: 'Paging Placard' }).first().click();
    await page.waitForTimeout(1500);
    const maxBtn = page.locator('button[title="Maximize Window (Alt+Enter)"]').first();
    if (await maxBtn.count()) await maxBtn.click();
    await page.waitForTimeout(1500);
    const input = page.locator('input[maxlength="6"]').last();
    await input.click();
    await input.fill('');
    await input.type('583', { delay: 50 });
    await page.waitForTimeout(2000);
    const line1 = page.getByText('I/B EK583/DAC', { exact: false }).first();
    const line2 = page.getByText('ARR A1', { exact: false }).first();
    await line1.waitFor({ timeout: 15000 });
    await line2.waitFor({ timeout: 15000 });
    console.log('PASS: Paging Placard header shows I/B EK583/DAC / ARR A1');
  } finally {
    await browser.close();
    if (server && server.pid) {
      try { execSync(`taskkill /F /T /PID ${server.pid}`, { stdio: 'ignore' }); } catch {}
    }
    try { fs.rmSync(tmpData, { recursive: true, force: true }); } catch {}
  }
}

main().catch((e) => { console.error('FAIL:', e); if (server && server.pid) { try { execSync(`taskkill /F /T /PID ${server.pid}`, { stdio: 'ignore' }); } catch {} } try { fs.rmSync(tmpData, { recursive: true, force: true }); } catch {} process.exit(1); });
