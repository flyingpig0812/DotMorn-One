// Encode the reviewed screenshots from the real Windows client, without a screen recorder.
import { spawnSync } from 'node:child_process';
import { copyFile, mkdir, access } from 'node:fs/promises';
import path from 'node:path';
import { locales, screenshots as allScreenshots, demos as allDemos } from '../../../../tools/docs/media.mjs';

const mcpOnly = process.argv.includes('--mcp');
const screenshots = mcpOnly ? allScreenshots.filter((name) => name.startsWith('mcp-')) : allScreenshots;
const demos = mcpOnly ? { mcp: allDemos.mcp } : allDemos;
const root = path.resolve(import.meta.dirname, '../../../..');
const folder = (type, locale) => path.join(root, 'docs/assets', type, locale);

function run(binary, args) {
  const r = spawnSync(binary, args, { encoding: 'utf8', windowsHide: true });
  if (r.error) throw r.error;
  if (r.status) throw Error(binary + ' failed: ' + r.stderr);
  return r.stdout.trim();
}

for (const locale of locales) {
  const src = path.join(root, '.verify/docs-media', locale);
  const staged = path.join(src, 'encoded');
  await mkdir(staged, { recursive: true });
  for (const name of screenshots) await access(path.join(src, name + '.png'));
  for (const [name, count] of Object.entries(demos)) {
    const gif = path.join(staged, name + '.gif');
    const filter =
      "[0:v]scale='min(1152,iw)':-1:flags=lanczos,split[a][b];" +
      '[a]palettegen=stats_mode=full:max_colors=224[p];' +
      '[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle';
    run('ffmpeg', [
      '-v',
      'error',
      '-y',
      '-framerate',
      '2/3',
      '-start_number',
      '0',
      '-i',
      path.join(src, name + '-%d.png'),
      '-filter_complex',
      filter,
      '-frames:v',
      String(count),
      '-loop',
      '0',
      '-final_delay',
      '225',
      gif,
    ]);
    const frames = run('ffprobe', [
      '-v',
      'error',
      '-select_streams',
      'v:0',
      '-count_frames',
      '-show_entries',
      'stream=nb_read_frames',
      '-of',
      'csv=p=0',
      gif,
    ]);
    if (Number(frames) !== count) throw Error(name + ' frame count: ' + frames + ' / ' + count);
    console.log(locale, name, frames, 'decoded frames');
  }
}

// Do not publish partial sets when a capture is missing or an encoder fails.
for (const locale of locales) {
  const src = path.join(root, '.verify/docs-media', locale);
  for (const type of ['screenshots', 'demos']) await mkdir(folder(type, locale), { recursive: true });
  for (const name of screenshots) {
    const file = name + '.png';
    await copyFile(path.join(src, file), path.join(folder('screenshots', locale), file));
  }
  for (const name of Object.keys(demos)) {
    const file = name + '.gif';
    await copyFile(path.join(src, 'encoded', file), path.join(folder('demos', locale), file));
  }
}
