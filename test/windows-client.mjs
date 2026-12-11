import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const [work, screenshot] = process.argv.slice(2);
const { _electron } = createRequire(join(work, 'driver', 'package.json'))('playwright-core');
const vault = join(work, 'Vault école');
const settings = JSON.parse(await readFile(join(work, 'package/gemini-project/.gemini/settings.json'), 'utf8'));
const { command, args, trust } = settings.mcpServers.xournalpp;
assert.equal(trust, false);
assert.equal(args[2], vault);
const markdown = await readFile(join(vault, 'Index.md'));
const app = await _electron.launch({
  executablePath: join(work, 'obsidian/Obsidian.exe'),
  args: ['--user-data-dir=' + join(work, 'profile')],
});
const client = new Client({name: 'synthetic-vault', version: '1'});
try {
  const window = await app.firstWindow({timeout: 45000});
  window.setDefaultTimeout(45000);
  await window.waitForFunction(() => globalThis.app?.plugins?.plugins?.xournalpp && app.workspace.layoutReady);
  await client.connect(new StdioClientTransport({command, args}));
  const { tools } = await client.listTools();
  assert.ok(tools.some(tool => tool.name === 'create_notebook'));
  async function call(name, params) {
    const result = await client.callTool({name, arguments: params});
    assert.ok(!result.isError, JSON.stringify(result.content[0]).slice(0, 240));
    return result;
  }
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
  await window.waitForFunction(() => app.vault.getAbstractFileByPath('Lecture A.pdf'));
  await window.evaluate(async () => {
    await app.workspace.getLeaf().openFile(app.vault.getAbstractFileByPath('Index.md'), {state: {mode: 'preview'}});
  });
  const embed = window.locator('.markdown-preview-view .pdf-embed').first();
  await embed.locator('canvas').first().waitFor({state: 'visible'});
  await embed.locator('.textLayer').getByText('Slope A', {exact: true}).first().waitFor({state: 'attached'});
  assert.equal(await embed.locator('.page[data-page-number]').count(), 1);
  const redInk = await embed.locator('canvas').first().evaluate(canvas => {
    // Sample the middle half of the horizontal red stroke on the 300 x 240 page.
    const ctx = canvas.getContext('2d');
    const row = ctx.getImageData(Math.floor(canvas.width / 4), Math.floor(canvas.height / 2),
      Math.floor(canvas.width / 3), 1).data;
    let red = 0;
    for (let i = 0; i < row.length; i += 4) {
      if (row[i] > row[i+1] + 80 && row[i] > row[i+2] + 80) red++;
    }
    return red / (row.length / 4);
  });
  assert.ok(redInk > 0.8, 'Expected red ink across the middle of the displayed PDF');
  await embed.screenshot({path: screenshot});
  assert.deepEqual(await readFile(join(vault, 'Index.md')), markdown);
  console.log('Created and read native text/ink via STDIO; the Obsidian reading view rendered the exported PDF.');
} finally {
  await client.close();
  await app.close();
}
