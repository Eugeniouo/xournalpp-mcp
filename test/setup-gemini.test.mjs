import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

test('Gemini project setup keeps paths, confirmations and existing settings', async t => {
  const cwd = await mkdtemp(join(tmpdir(), 'Gemini école '));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const script = fileURLToPath(new URL('../scripts/setup-gemini.mjs', import.meta.url));
  const editor = join(cwd, 'editor app.exe');
  const server = join(cwd, 'dist', 'cli.js');
  const root = join(cwd, 'examples');
  const run = () => spawnSync(process.execPath, [script, editor], { cwd, encoding: 'utf8' });
  assert.match(run().stderr, /Missing file: .*cli.js/);
  await mkdir(join(cwd, 'dist'));
  await writeFile(server, '');
  assert.match(run().stderr, /Missing directory: .*examples/);
  await mkdir(root);
  assert.match(run().stderr, /Missing file: .*editor app.exe/);
  await writeFile(editor, '');
  assert.equal(run().status, 0);
  const path = join(cwd, 'gemini-project', '.gemini', 'settings.json');
  const content = await readFile(path, 'utf8');
  assert.deepEqual(JSON.parse(content), { mcpServers: { xournalpp: {
    command: process.execPath, args: [server, '--root', root, '--xournal', editor], trust: false,
  } } });
  assert.equal(run().status, 0);
  assert.equal(await readFile(path, 'utf8'), content);
  await writeFile(path, '{"other": true}');
  const conflict = run();
  assert.equal(conflict.status, 1);
  assert.match(conflict.stderr, /Existing settings differ/);
  assert.equal(await readFile(path, 'utf8'), '{"other": true}');
});
