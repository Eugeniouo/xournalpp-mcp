// Run from the extracted Windows ZIP or a built checkout.
import { link, mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { isAbsolute, join, resolve } from 'node:path';

async function setup() {
  const { values, positionals } = parseArgs({
    options: { root: { type: 'string', multiple: true } }, allowPositionals: true,
  });
  if (positionals.length > 1 || values.root?.length > 1) {
    throw new Error('Usage: node setup-gemini.mjs [--root ABSOLUTE_FOLDER] [path-to-xournalpp-wrapper.exe]');
  }
  const server = resolve('dist', 'cli.js');
  const root = values.root?.[0] ?? resolve('examples');
  if (!isAbsolute(root)) throw new Error('--root requires an absolute directory path.');
  const editor = resolve(positionals[0] ?? join(process.env.ProgramFiles ?? 'C:\\Program Files', 'Xournal++', 'bin', 'xournalpp-wrapper.exe'));
  for (const [path, directory] of [[server, false], [root, true], [editor, false]]) {
    const info = await stat(path).catch(() => undefined);
    if (!(directory ? info?.isDirectory() : info?.isFile())) {
      throw new Error('Missing ' + (directory ? 'directory: ' : 'file: ') + path);
    }
  }

  const settings = { mcpServers: { xournalpp: {
    command: process.execPath, args: [server, '--root', root, '--xournal', editor], trust: false,
  } } };
  const content = JSON.stringify(settings, null, 2) + '\n';
  const dir = resolve('gemini-project', '.gemini');
  await mkdir(dir, { recursive: true });
  const target = join(dir, 'settings.json');
  const temp = await mkdtemp(join(dir, '.setup-'));
  try {
    const staged = join(temp, 'settings.json');
    await writeFile(staged, content);
    try {
      await link(staged, target);
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      if (await readFile(target, 'utf8') !== content) throw new Error('Existing settings differ. Review ' + target + ' before continuing.');
    }
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
  console.log('Ready. From gemini-project run: gemini mcp list');
}

setup().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
