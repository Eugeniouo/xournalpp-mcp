import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const [work, screenshot, obsidian] = process.argv.slice(2);
const { chromium } = createRequire(join(work, 'driver', 'package.json'))('playwright-core');
const vault = join(work, 'Vault école');
const settings = JSON.parse(await readFile(join(work, 'package/gemini-project/.gemini/settings.json'), 'utf8'));
const { command, args, trust } = settings.mcpServers.xournalpp;
assert.equal(trust, false);
assert.equal(args[2], vault);
const markdown = await readFile(join(vault, 'Index.md'));
const client = new Client({name: 'synthetic-vault', version: '1'});
let processHandle, browser, window;
try {
  await client.connect(new StdioClientTransport({command, args}));
  const { tools } = await client.listTools();
  assert.ok(tools.some(tool => tool.name === 'create_notebook'));
  async function call(name, params) {
    const result = await client.callTool({name, arguments: params});
    assert.ok(!result.isError, JSON.stringify(result.content[0]).slice(0, 240));
    return result;
  }
  const profile = join(work, 'appdata', 'obsidian');
  processHandle = spawn(obsidian, [
    '--user-data-dir=' + profile, '--remote-debugging-port=0', '--remote-debugging-address=127.0.0.1',
  ], {env: {...process.env, APPDATA: join(work, 'appdata')}, stdio: 'inherit'});
  let port;
  for (let i = 0; i < 90; i++) {
    if (processHandle.exitCode !== null) throw new Error('Obsidian exited: ' + processHandle.exitCode);
    const active = await readFile(join(profile, 'DevToolsActivePort'), 'utf8').catch(() => '');
    port = Number(active.split('\n')[0]);
    if (port) break;
    await sleep(500);
  }
  assert.ok(port, 'Obsidian did not start its local renderer');
  browser = await chromium.connectOverCDP('http://127.0.0.1:' + port);
  const context = browser.contexts()[0];
  // The vault window may appear after an initial launcher or trust prompt.
  const deadline = Date.now() + 60000;
  while (!window && Date.now() < deadline) {
    for (const page of context.pages()) {
      const currentVault = await page.evaluate(() => globalThis.app?.vault?.adapter?.getBasePath()).catch(() => null);
      if (currentVault !== vault) continue;
      const trustVault = page.getByRole('button', {name: 'Trust author and enable plugins', exact: true});
      if (await trustVault.isVisible()) await trustVault.click();
      if (await page.evaluate(() => !!app.plugins.plugins.xournalpp && app.workspace.layoutReady)) {
        window = page;
        break;
      }
    }
    if (!window) await sleep(500);
  }
  if (!window) {
    for (const page of context.pages()) console.error('Startup:', await page.title(), (await page.locator('body').innerText()).slice(0, 500));
    throw new Error('The synthetic vault did not load its Xournalpp plugin');
  }
  window.setDefaultTimeout(45000);
  if (await window.locator('.modal-container').first().isVisible()) await window.keyboard.press('Escape');
  const created = await call('create_notebook', {
    filename: 'Lecture A.xopp', title: 'Synthetic lecture',
    pages: [{width: 300, height: 240, layers: [{name: 'Lecture', items: [
      {type: 'text', at: [40, 40], text: 'Slope A'},
      {type: 'line', from: [40, 120], to: [240, 120], color: '#D02020', width: 6},
    ]}]}],
  });
  const read = await call('read_page', {notebook: created.structuredContent.notebook, page: 1});
  assert.match(read.structuredContent.text, /Slope A/);
  assert.ok(read.content.some(item => item.type === 'image' && item.mimeType === 'image/png'));
  console.log('SDK created a native notebook and read its text and Xournal++ PNG.');
  await window.waitForFunction(() => app.vault.getAbstractFileByPath('Lecture A.pdf'));
  await window.evaluate(async () => {
    await app.workspace.getLeaf().openFile(app.vault.getAbstractFileByPath('Index.md'), {state: {mode: 'preview'}});
  });
  const embed = window.locator('.markdown-preview-view .pdf-embed').first();
  await embed.locator('canvas').first().waitFor({state: 'visible'});
  await embed.locator('.textLayer').getByText('Slope A', {exact: true}).first().waitFor({state: 'attached'});
  assert.equal(await embed.locator('.page[data-page-number]').count(), 1);
  async function waitForInk(y) {
    // The viewer replaces its canvas on refresh. Sample inside the red stroke in page coordinates.
    await window.waitForFunction(y => {
      const canvas = document.querySelector('.markdown-preview-view .pdf-embed .page[data-page-number="1"] canvas');
      if (!canvas?.width || !canvas.height) return false;
      const row = canvas.getContext('2d').getImageData(Math.floor(canvas.width / 4),
        Math.floor(canvas.height * y / 240), Math.max(1, Math.floor(canvas.width / 3)), 1).data;
      let red = 0;
      for (let i = 0; i < row.length; i += 4) {
        if (row[i] > row[i + 1] + 80 && row[i] > row[i + 2] + 80) red++;
      }
      return red > row.length / 4 * 0.8;
    }, y);
  }
  await waitForInk(120);
  await embed.screenshot({path: screenshot});
  await call('open_notebook', {notebook: created.structuredContent.notebook, page: 1});
  function edit(action) {
    execFileSync('python', [fileURLToPath(new URL('./windows-client.py', import.meta.url)), action,
      vault, dirname(screenshot)], {stdio: 'inherit', timeout: 90000});
  }
  edit('move');
  edit('baseline');
  await waitForInk(129);
  await embed.screenshot({path: join(dirname(screenshot), 'obsidian-before-insertion.png')});
  edit('share');
  const {captureId} = (await call('read_shared_page', {})).structuredContent;
  const draft = await call('prepare_insert_page', {captureId, description: 'Tangent B', source: {
    type: 'authored', page: {width: 300, height: 240, layers: [{name: 'Tangent', items: [
      {type: 'text', at: [40, 40], text: 'Tangent B'},
      {type: 'arrow', from: [40, 90], to: [240, 120]},
    ]}]},
  }});
  assert.equal(draft.structuredContent.destinationPage, 2);
  assert.ok(draft.content.some(item => item.type === 'image'));
  edit('cancel');
  assert.equal((await call('get_drawing_status', {captureId})).structuredContent.status, 'pending');
  edit('insert');
  assert.equal((await call('get_drawing_status', {captureId})).structuredContent.status, 'applied');
  edit('inserted');
  await embed.locator('.page[data-page-number="2"]').waitFor({state: 'attached'});
  const second = embed.locator('.page[data-page-number="2"]');
  await second.scrollIntoViewIfNeeded();
  await second.locator('.textLayer').getByText('Tangent B', {exact: true}).waitFor({state: 'attached'});
  await embed.screenshot({path: join(dirname(screenshot), 'obsidian-inserted.png')});
  edit('select-arrow');
  edit('undo');
  edit('restored');
  await second.waitFor({state: 'detached'});
  await embed.locator('.textLayer').getByText('Slope A', {exact: true}).waitFor({state: 'attached'});
  await waitForInk(129);
  await embed.screenshot({path: join(dirname(screenshot), 'obsidian-undo.png')});
  edit('close');
  await call('open_notebook', {notebook: created.structuredContent.notebook, page: 1});
  edit('reopened');
  assert.deepEqual(await readFile(join(vault, 'Index.md')), markdown);
  console.log('Created and read native text/ink via STDIO; the Obsidian reading view rendered the exported PDF.');
} catch (error) {
  if (window) console.error('Synthetic window:', await window.title(), (await window.locator('body').innerText()).slice(0, 700));
  throw error;
} finally {
  await client.close();
  await browser?.close();
  processHandle?.kill();
}
