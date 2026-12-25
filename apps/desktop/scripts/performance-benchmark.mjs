import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { cpus, tmpdir, totalmem } from 'node:os';
import {fileURLToPath} from 'node:url';
import { mkdir, mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { _electron as electron } from 'playwright';

const require = createRequire(import.meta.url);
const electronPath = require('electron');
const options = Object.fromEntries(process.argv.slice(2).flatMap((argument) => {
  if (!argument.startsWith('--')) return [];
  const separator = argument.indexOf('=');
  return separator > 2 ? [[argument.slice(2, separator), argument.slice(separator + 1)]] : [];
}));
const mixed=options.mixed==='1';
const executable = options.executable ? path.resolve(options.executable) : null;

function numberList(name, fallback, minimum, maximum) {
  const values = (options[name] ?? fallback.join(',')).split(',').map(Number);
  if (!values.length || values.some((value) => !Number.isInteger(value) || value < minimum || value > maximum)) {
    throw new Error(`--${name} 需要是 ${minimum} 到 ${maximum} 之间的整数列表。`);
  }
  return [...new Set(values)];
}

const counts = numberList('counts', [100, 1000, 5000], 1, 50000);
const sizesKiB = numberList('sizes-kib', [2], 1, 64);
const runs = Number(options.runs ?? 3);
if (!Number.isInteger(runs) || runs < 1 || runs > 5) throw new Error('--runs 需要是 1 到 5 之间的整数。');
if (process.argv.includes('--help')) {
  console.log('用法：npm run benchmark:performance -- --counts=100,1000,5000 --sizes-kib=2,8 --runs=3 [--executable=DotMorn One.exe]');
  process.exit(0);
}

const mebibyte = 1024 * 1024;
const tempBase = path.resolve(tmpdir());
const temporary = await mkdtemp(path.join(tempBase, 'MyNode-performance-'));
const records = [];

function rounded(value, digits = 2) {
  return Number(value.toFixed(digits));
}

function summarize(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const percentile = (ratio) => sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * ratio) - 1)];
  return {
    median: rounded(sorted.length % 2 ? percentile(0.5) : (percentile(0.5) + sorted[sorted.length / 2]) / 2),
    p95: rounded(percentile(0.95)),
    min: rounded(sorted[0]),
    max: rounded(sorted.at(-1)),
  };
}

function noteName(index) {
  return `performance-note-${String(index).padStart(6, '0')}`;
}

async function createVault(root, count, sizeKiB) {
  await mkdir(root, { recursive: true });
  const targetBytes = sizeKiB * 1024;
  const statuses = ['待整理', '进行中', '已整理'];
  for (let first = 0; first < count; first += 100) {
    const writes = [];
    for (let index = first; index < Math.min(count, first + 100); index++) {
      const title = noteName(index);
      const status = statuses[index % statuses.length];
      const frontmatter = `---\nstatus: ${status}\nscore: ${index % 100}\n---\n`;
      const header = `${frontmatter}# ${title}\n\nCommonMarker unique${String(index).padStart(6, '0')}\n\n`;
      const headerBytes = Buffer.byteLength(header);
      assert.ok(headerBytes + 1 <= targetBytes, `样例标题大于目标文件大小 ${targetBytes} 字节。`);
      const bytes=mixed&&index%20===0?128*1024:targetBytes;
      if(mixed&&index%10===0)writes.push(writeFile(path.join(root,title+'.pdf'),Buffer.alloc(65536)));
      if(mixed&&index%25===0)writes.push(writeFile(path.join(root,title+'.canvas'),'{"nodes":[],"edges":[],"extension":42}'));
      const text = header + 'x'.repeat(bytes - headerBytes - 1) + '\n';
      writes.push(writeFile(path.join(root, title + '.md'), text, 'utf8'));
    }
    await Promise.all(writes);
  }
  await writeFile(path.join(root, 'benchmark.base'), [
    'filters: \'file.ext == "md"\'',
    'views:',
    '  - name: 分组基准',
    '    type: table',
    '    order: [file.basename, note.status, note.score]',
    '    groupBy: {property: note.status, direction: ASC}',
    '    sort: [{property: note.score, direction: DESC}]',
    '    summaries: {note.score: sum}',
    '    limit: 100',
    '',
  ].join('\n'), 'utf8');
}

async function memorySnapshot(app) {
  return app.evaluate(({ app: electronApp }) => {
    const memory = process.memoryUsage();
    const processes = electronApp.getAppMetrics().map(({ type, name, memory: metric }) => ({
      type,
      name: name ?? '',
      privateMiB: typeof metric.privateBytes === 'number' ? metric.privateBytes / 1024 : null,
      workingSetMiB: metric.workingSetSize / 1024,
    }));
    const privateValues = processes.flatMap((item) => item.privateMiB === null ? [] : [item.privateMiB]);
    return {
      mainHeapMiB: memory.heapUsed / (1024 * 1024),
      mainRssMiB: memory.rss / (1024 * 1024),
      appPrivateMiB: privateValues.length ? privateValues.reduce((sum, value) => sum + value, 0) : null,
      appWorkingSetMiB: processes.reduce((sum, item) => sum + item.workingSetMiB, 0),
      processCount: processes.length,
      processes,
    };
  });
}

async function searchSamples(page, query, sampleCount) {
  return page.evaluate(async ({ query, sampleCount }) => {
    const samples = [];
    let resultCount = 0;
    for (let index = 0; index < sampleCount; index++) {
      const start = performance.now();
      const results = await window.desktop.search(query, '');
      samples.push(performance.now() - start);
      resultCount = results.length;
    }
    return { ...summarizeInPage(samples), resultCount };

    function summarizeInPage(values) {
      const sorted = [...values].sort((a, b) => a - b);
      const median = sorted.length % 2 ? sorted[Math.floor(sorted.length / 2)]
        : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2;
      return { medianMs: median, p95Ms: sorted[Math.ceil(sorted.length * 0.95) - 1] };
    }
  }, { query, sampleCount });
}

async function waitForIndex(page) {
  const deadline = Date.now() + 5 * 60 * 1000;
  let state;
  while (Date.now() < deadline) {
    state = await page.evaluate(() => window.desktop.indexState());
    if (!state.indexing) return state;
    await page.waitForTimeout(100);
  }
  throw new Error('等待索引就绪超时：' + JSON.stringify(state));
}

async function runTrial(vault, profile, count) {
  let app;
  try {
    const launchStarted = performance.now();
    app = await electron.launch({
      executablePath: executable ?? electronPath,
      args: [...(executable ? [] : ['.']), '--user-data-dir=' + profile],
      timeout: 30000,
    });
    const page = await app.firstWindow();
    page.setDefaultTimeout(5 * 60 * 1000);
    await page.getByRole('button', { name: '选择文件夹', exact: true }).waitFor();
    await page.waitForTimeout(500);
    const pageErrors = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
    const launchToWindowMs = performance.now() - launchStarted;
    const memoryBefore = await memorySnapshot(app);
    // file: 下的 Resource Timing 可能为空。仅在单独的首屏采样轮探测已执行的脚本和样式，避免影响性能对照。
    const firstScreen=[];
    if(options.assets==='1'){
      const urls=new Set(await page.evaluate(()=>[location.href,...Array.from(document.styleSheets,s=>s.href).filter(Boolean)]));
      const client=await page.context().newCDPSession(page);
      client.on('Debugger.scriptParsed',({url})=>{if(url.startsWith('file:')&&url.includes('/dist/assets/'))urls.add(url)});
      await client.send('Debugger.enable');await client.send('Debugger.disable');await client.detach();
      for(const url of urls){
        if(!url.startsWith('file:')||!url.includes('/dist/'))continue;
        firstScreen.push({url:url.split('/').pop(),bytes:(await stat(fileURLToPath(url))).size});
      }
      assert.ok(firstScreen.some(r=>r.url.endsWith('.js')) && firstScreen.some(r=>r.url.endsWith('.css')));
    }
    const firstNote = noteName(0);
    await app.evaluate(({ dialog }, directory) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [directory] });
    }, vault);

    const openStarted = performance.now();
    await page.getByRole('button', { name: '选择文件夹', exact: true }).click();
    await page.locator(`.file-row[title="${firstNote}.md"]`).waitFor();
    const fileTreeReadyMs = performance.now() - openStarted;
    await waitForIndex(page);
    const indexReadyMs = performance.now() - openStarted;
    const corpusCheck = await page.evaluate(async () => {
      const state = await window.desktop.indexState();
      const first = await window.desktop.read('performance-note-000000.md');
      return {
        indexing: state.indexing,
        skipped: state.skipped,
        indexed:window.desktop.query?(await window.desktop.query('CommonMarker','','全部','',1)).total:null,
        firstNoteStartsWithMarker: first?.text.includes('CommonMarker unique000000') ?? false,
        broadMatches: (await window.desktop.search('CommonMarker', '')).length,
        selectiveMatches: (await window.desktop.search('unique000000', '')).length,
      };
    });
    if ((corpusCheck.indexed!==null&&corpusCheck.indexed!==count)||corpusCheck.indexing || corpusCheck.skipped || !corpusCheck.firstNoteStartsWithMarker ||
        corpusCheck.broadMatches !== Math.min(count, 80) || corpusCheck.selectiveMatches !== 1) {
      throw new Error('基准样例库校验失败：' + JSON.stringify(corpusCheck));
    }

    const broadSearch = await searchSamples(page, 'CommonMarker', 30);
    const selectiveSearch = await searchSamples(page, 'unique000000', 30);
    const baseQuery = await page.evaluate(async () => {
      const vaultRoot = (await window.desktop.indexState()).root;
      const samples = [];
      let rows = 0;
      let groups = 0;
      for (let i = 0; i < 10; i++) {
        const start = performance.now();
        const res = await window.desktop.readBaseView(vaultRoot, 'benchmark.base', 0);
        samples.push(performance.now() - start);
        if (res.error) throw new Error(res.error);
        rows = res.rows.length;
        groups = res.groups?.length ?? 0;
      }
      const sorted = [...samples].sort((a, b) => a - b);
      const medianMs = sorted.length % 2 ? sorted[Math.floor(sorted.length / 2)]
        : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2;
      return { medianMs, p95Ms: sorted[Math.ceil(sorted.length * 0.95) - 1], rows, groups };
    });
    await page.waitForTimeout(500);
    const memoryAfter = await memorySnapshot(app);
    if (pageErrors.length) throw new Error('界面发生错误：' + pageErrors.join('；'));
    return {
      firstScreen, mixed,corpusCheck,launchToWindowMs: rounded(launchToWindowMs),
      fileTreeReadyMs: rounded(fileTreeReadyMs),
      indexReadyMs: rounded(indexReadyMs),
      broadSearch: { medianMs: rounded(broadSearch.medianMs), p95Ms: rounded(broadSearch.p95Ms), returned: broadSearch.resultCount },
      selectiveSearch: { medianMs: rounded(selectiveSearch.medianMs), p95Ms: rounded(selectiveSearch.p95Ms), returned: selectiveSearch.resultCount },
      baseQuery: { medianMs: rounded(baseQuery.medianMs), p95Ms: rounded(baseQuery.p95Ms), rows: baseQuery.rows, groups: baseQuery.groups },
      memoryBefore,
      memoryAfter,
      memoryDelta: Object.fromEntries(Object.keys(memoryBefore).map((key) => {
        const before = memoryBefore[key];
        const after = memoryAfter[key];
        return typeof before === 'number' && typeof after === 'number' ? [key, rounded(after - before)] : null;
      }).filter(Boolean)),
    };
  } finally {
    if (app) {
      await app.evaluate(({ app: electronApp }) => electronApp.exit(0)).catch(() => {});
      await app.close().catch(() => {});
    }
  }
}

try {
  for (const sizeKiB of sizesKiB) {
    for (const count of counts) {
      const vault = path.join(temporary, `vault-${count}-${sizeKiB}kib`);
      await createVault(vault, count, sizeKiB);
      const trialRecords = [];
      for (let run = 1; run <= runs; run++) {
        const profile = path.join(temporary, `profile-${count}-${sizeKiB}kib-${run}`);
        trialRecords.push({ run, ...(await runTrial(vault, profile, count)) });
      }
      records.push({
        notes: count,
        noteSizeKiB: sizeKiB,
        runs: trialRecords,
        summary: {
          launchToWindowMs: summarize(trialRecords.map((record) => record.launchToWindowMs)),
          fileTreeReadyMs: summarize(trialRecords.map((record) => record.fileTreeReadyMs)),
          indexReadyMs: summarize(trialRecords.map((record) => record.indexReadyMs)),
          broadSearchMedianMs: summarize(trialRecords.map((record) => record.broadSearch.medianMs)),
          broadSearchP95Ms: summarize(trialRecords.map((record) => record.broadSearch.p95Ms)),
          selectiveSearchMedianMs: summarize(trialRecords.map((record) => record.selectiveSearch.medianMs)),
          selectiveSearchP95Ms: summarize(trialRecords.map((record) => record.selectiveSearch.p95Ms)),
          baseQueryMedianMs: summarize(trialRecords.map((record) => record.baseQuery.medianMs)),
          baseQueryP95Ms: summarize(trialRecords.map((record) => record.baseQuery.p95Ms)),
          mainHeapDeltaMiB: summarize(trialRecords.map((record) => record.memoryDelta.mainHeapMiB)),
          mainRssDeltaMiB: summarize(trialRecords.map((record) => record.memoryDelta.mainRssMiB)),
          appPrivateDeltaMiB: summarize(trialRecords.map((record) => record.memoryDelta.appPrivateMiB)),
          appWorkingSetDeltaMiB: summarize(trialRecords.map((record) => record.memoryDelta.appWorkingSetMiB)),
        },
      });
      console.log(`已完成 ${count} 篇 × ${sizeKiB} KiB，${runs} 次独立 Electron 运行。`);
    }
  }
  console.log(JSON.stringify({
    environment: {
      platform: process.platform,
      arch: process.arch,
      node: process.version,
      electron: require('electron/package.json').version,
      cpu: cpus()[0]?.model ?? 'unknown',
      logicalCores: cpus().length,
      systemMemoryMiB: rounded(totalmem() / mebibyte, 0),
    },
    options: { counts, sizesKiB, runs, searchSamplesPerQuery: 30 },
    results: records,
  }, null, 2));
} finally {
  const resolved = path.resolve(temporary);
  if (path.dirname(resolved) !== tempBase || !path.basename(resolved).startsWith('MyNode-performance-')) {
    throw new Error('拒绝清理非性能测试临时目录。');
  }
  await rm(resolved, { recursive: true, force: true });
}
