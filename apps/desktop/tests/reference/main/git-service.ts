import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import {attachmentType} from '../../../src/shared/file-management.ts';
import { readFile, realpath, readdir } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import type { GitAction, GitChange, GitConflictKind, GitConflictSummary, GitConflictVersions, GitHistory, GitHistoryEntry, GitState } from '../../../src/shared/workbench.ts';
import { validateSegment } from './vault.ts';
import type {SyncConfig} from '../../../src/shared/sync.ts';
import type {Host} from './sync/engine.ts';
import {scope,SyncProblem,safeName,validateBody,withinLimit} from './sync/policy.ts';
import {isInboxPath,isInboxFile} from '../../../src/shared/contracts.ts';
import {lstat} from 'node:fs/promises';

export const conflictFile=(file:string)=>/\.(md|base|canvas)$/iu.test(file)||!!attachmentType(file);
function cleanRemote(value:string){
  const remote=value.trim();
  if(!remote||/[\r\n\0?#]/.test(remote)||remote.startsWith('-'))throw Error('请输入不含凭据的仓库地址。');
  if(path.isAbsolute(remote)||/^[\w.-]+@[\w.-]+:[\w./-]+$/.test(remote))return remote;
  try{
    const u=new URL(remote);
    if(['https:','http:','ssh:'].includes(u.protocol)&&!u.password&&(!u.username||u.protocol==='ssh:'))return remote;
  }catch{}
  throw Error('请使用不含凭据的 HTTPS 或 SSH 仓库地址，通过本机 Git 管理认证。');
}
const invoke = promisify(execFile);
const conflicts = new Set(['DD', 'AU', 'UD', 'UA', 'DU', 'AA', 'UU']);
const commitHash = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/u;
const historyLimit = 100;

type UnmergedEntry = { path: string; stage: number; mode: string; blob: string };
type RenameSide = { renamed: Map<string, string>; deleted: Set<string> };
type RenameInfo = { base: string; ours: RenameSide; theirs: RenameSide };

function parseRenameDiff(output: string): RenameSide {
  const result: RenameSide = { renamed: new Map(), deleted: new Set() };
  const fields = output.split('\0');
  for (let index = 0; index < fields.length;) {
    const status = fields[index++];
    if (!status) continue;
    if (/^R\d+$/u.test(status)) {
      const from = fields[index++];
      const to = fields[index++];
      if (from && to) result.renamed.set(from, to);
    } else if (/^C\d+$/u.test(status)) {
      index += 2;
    } else {
      const file = fields[index++];
      if (status === 'D' && file) result.deleted.add(file);
    }
  }
  return result;
}

function conflictKind(basePath: string | null, oursPath: string | null, theirsPath: string | null): GitConflictKind {
  if (!basePath) return 'add-add';
  const oursRenamed = oursPath !== null && oursPath !== basePath;
  const theirsRenamed = theirsPath !== null && theirsPath !== basePath;
  if (oursRenamed && theirsRenamed && oursPath !== theirsPath) return 'rename-rename';
  if ((oursRenamed || theirsRenamed) && (oursPath === null || theirsPath === null)) return 'rename-delete';
  if (oursRenamed || theirsRenamed) return 'rename-modify';
  if (oursPath === null || theirsPath === null) return 'modify-delete';
  return 'content';
}

import {networkSettings,route} from './network.ts';

export class GitService {
  private readonly root: string;

  constructor(root: string) {
    this.root = root;
  }

  private async run(args: string[], allowedCodes: number[] = []) {
    return (await this.runBytes(args, allowedCodes)).toString('utf8');
  }

  // 仅为本次 Git HTTP 子进程传入代理，SSH 和本地仓库沿用原行为。
  private async gitNetwork(args:string[],env:NodeJS.ProcessEnv){
    const [cmd]=args;
    if(!['clone','fetch','pull','push'].includes(cmd))return [];
    const prefs=networkSettings();
    if(prefs.mode==='auto'&&!prefs.bypassLocal)return [];
    const push=cmd==='push';
    let remote='origin',url='';
    if(cmd==='clone')url=args[args.length-2];
    else{
      const config=async(key:string)=>(await this.run(['config','--get',key],[1])).trim();
      if(push&&args.length>1)remote=args[args.length-2];
      else{
        const branch=(await this.run(['symbolic-ref','--quiet','--short','HEAD'],[1])).trim();
        remote=(push&&(await config('branch.'+branch+'.pushRemote')||await config('remote.pushDefault')))
          ||(branch&&await config('branch.'+branch+'.remote'))||'origin';
      }
      if(remote==='.'||remote.startsWith('-'))return [];
      url=(await this.run(['remote','get-url',...(push?['--push']:[]),remote],[2,128])).trim();
    }
    if(!/^https?:\/\//i.test(url))return [];
    const proxy=await route(url,prefs);
    if(proxy===undefined)return [];
    for(const key of Object.keys(env))if(/^no_proxy$/i.test(key))delete env[key];
    return ['-c','http.proxy='+proxy,'-c','remote.'+remote+'.proxy='+proxy];
  }

  private async runBytes(args: string[], allowedCodes: number[] = []) {
    const env: NodeJS.ProcessEnv = { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'Never', LC_ALL: 'C' };
    for (const key of ['GIT_DIR', 'GIT_COMMON_DIR', 'GIT_INDEX_FILE', 'GIT_WORK_TREE', 'GIT_PREFIX']) delete env[key];
    const options=await this.gitNetwork(args,env);
    try {
      const { stdout } = await invoke('git', [
        ...options,
        '--no-pager', '--literal-pathspecs', '-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=/dev/null',
        '-C', this.root, ...args,
      ], {
        encoding: 'buffer',
        windowsHide: true,
        maxBuffer: (args[0]==='cat-file'?12:4) * 1024 * 1024,
        timeout: 60000,
        env,
      });
      return stdout;
    } catch (error) {
      const result = error as NodeJS.ErrnoException & { stderr?: Buffer; stdout?: Buffer };
      if (allowedCodes.includes(Number(result.code))) return result.stdout ?? Buffer.alloc(0);
      if (result.code === 'ENOENT') throw result;
      if (result.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') throw new Error('Git 返回内容超出限制。');
      const output = (result.stderr?.toString('utf8') || result.stdout?.toString('utf8') || 'Git 命令未完成，请检查配置和连接。')
        .replace(/\b(?:https?|ssh|git):\/\/[^\s"'<>]+/gi, '[远端地址]')
        .trim().slice(0, 1000);
      if(['push','pull','clone','remote','fetch'].includes(args[0])){
        if(/authentication|permission denied|publickey|could not read username/i.test(output))throw Error('Git 认证失败，请检查本机凭据或 SSH 配置。');
        if(/CONFLICT|automatic merge failed/i.test(output))throw Error('拉取出现冲突，已停止推送。请在 Git 管理中处理。');
        throw Error('Git 远端操作未完成，请检查网络、仓库地址、权限和分支。');
      }
      throw new Error(output);
    }
  }

  private async repoRoot() {
    const root = (await this.run(['rev-parse', '--show-toplevel'], [128])).trimEnd();
    return root ? await realpath(root) : '';
  }

  async state(): Promise<GitState> {
    const empty: GitState = {
      installed: true, repository: false, branch: '', upstream: '', changes: [], conflicts: [], conflictGroups: [], ahead: 0, behind: 0, remote: false,
    };
    let root: string;
    try {
      root = await this.repoRoot();
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { ...empty, installed: false };
      throw error;
    }
    if (root !== this.root) return empty;

    const [status, remote] = await Promise.all([
      this.run(['status', '--porcelain=v2', '--branch', '-z', '--untracked-files=all']),
      this.run(['remote']),
    ]);
    const result: GitState = { ...empty, repository: true, remote: remote.trim().length > 0 };
    const entries = status.split('\0');
    for (let index = 0; index < entries.length; index++) {
      const row = entries[index];
      if (row.startsWith('# branch.head ')) result.branch = row.slice(14);
      else if (row.startsWith('# branch.upstream ')) result.upstream = row.slice(18);
      else if (row.startsWith('# branch.ab ')) {
        const counts = row.match(/\+(\d+) -(\d+)/);
        result.ahead = Number(counts?.[1] ?? 0);
        result.behind = Number(counts?.[2] ?? 0);
      } else if (row.startsWith('? ')) {
        result.changes.push({ path: row.slice(2), staged: '.', worktree: '?' });
      } else {
        const fields = { '1': 8, '2': 9, 'u': 10 }[row[0]];
        if (!fields) continue;
        const path = row.split(' ', fields).join(' ').length + 1;
        const change: GitChange = { path: row.slice(path), staged: row[2], worktree: row[3] };
        result.changes.push(change);
        if (conflicts.has(change.staged + change.worktree)) result.conflicts.push(change.path);
        if (row[0] === '2') change.previousPath = entries[++index];
      }
    }
    result.conflictGroups = await this.conflictGroups(result.conflicts);
    return result;
  }

  private async unmergedEntries(): Promise<UnmergedEntry[]> {
    const output = await this.run(['ls-files', '-u', '-z']);
    const entries: UnmergedEntry[] = [];
    for (const item of output.split('\0').filter(Boolean)) {
      const separator = item.indexOf('\t');
      const header = separator < 0 ? '' : item.slice(0, separator);
      const match = /^(\d{6}) ([a-f0-9]{40}|[a-f0-9]{64}) ([123])$/u.exec(header);
      const file = separator < 0 ? '' : item.slice(separator + 1);
      if (!match || !file) throw new Error('无法识别 Git 冲突索引，请使用本机 Git 检查。');
      entries.push({ path: file, mode: match[1], blob: match[2], stage: Number(match[3]) });
    }
    return entries;
  }

  private async renameInfo(): Promise<RenameInfo | null> {
    try {
      const mergePath = (await this.run(['rev-parse', '--git-path', 'MERGE_HEAD'])).trim();
      if (!mergePath) return null;
      const heads = (await readFile(path.resolve(this.root, mergePath), 'utf8')).trim().split(/\r?\n/u).filter(Boolean);
      if (heads.length !== 1 || !commitHash.test(heads[0])) return null;
      const bases = (await this.run(['merge-base', '--all', 'HEAD', heads[0]], [1])).trim().split(/\r?\n/u).filter(Boolean);
      if (bases.length !== 1 || !commitHash.test(bases[0])) return null;
      const readSide = async (commit: string) => parseRenameDiff(await this.run([
        'diff-tree', '--no-commit-id', '-r', '--find-renames', '--name-status', '-z', bases[0], commit,
      ]));
      const [ours, theirs] = await Promise.all([readSide('HEAD'), readSide(heads[0])]);
      return { base: bases[0], ours, theirs };
    } catch {
      // 没有普通双亲合并或无法唯一确定合并基点时，保留逐路径手动处理。
      return null;
    }
  }

  private async conflictGroups(conflictPaths: string[]): Promise<GitConflictSummary[]> {
    if (!conflictPaths.length) return [];
    const entries = await this.unmergedEntries();
    const renameInfo = await this.renameInfo();
    const candidates: Array<{ base: string; aliases: string[] }> = [];
    if (renameInfo) {
      const bases = new Set([...renameInfo.ours.renamed.keys(), ...renameInfo.theirs.renamed.keys()]);
      for (const base of bases) {
        const aliases = [...new Set([base, renameInfo.ours.renamed.get(base), renameInfo.theirs.renamed.get(base)]
          .filter((item): item is string => Boolean(item)))];
        if (aliases.some((item) => conflictPaths.includes(item))) candidates.push({ base, aliases });
      }
    }
    const overlaps = new Map<string, number>();
    for (const candidate of candidates) {
      for (const file of candidate.aliases.filter((item) => conflictPaths.includes(item))) {
        overlaps.set(file, (overlaps.get(file) ?? 0) + 1);
      }
    }
    const used = new Set<string>();
    const summaries: GitConflictSummary[] = [];
    const build = (pathName: string, aliases: string[], base: string | null): GitConflictSummary => {
      const groupEntries = entries.filter((entry) => aliases.includes(entry.path));
      const stagePaths = (stage: number) => [...new Set(groupEntries.filter((entry) => entry.stage === stage).map((entry) => entry.path))];
      const baseStages = stagePaths(1);
      const basePath = base ?? (baseStages.length === 1 ? baseStages[0] : baseStages.length ? null : null);
      const sidePath = (stage: number, side: 'ours' | 'theirs') => {
        if (basePath && renameInfo) {
          const change = renameInfo[side];
          if (change.deleted.has(basePath)) return null;
          return change.renamed.get(basePath) ?? basePath;
        }
        const sideStages = stagePaths(stage);
        if (sideStages.length === 1) return sideStages[0];
        if (sideStages.length > 1) return null;
        return null;
      };
      const oursPath = sidePath(2, 'ours');
      const theirsPath = sidePath(3, 'theirs');
      const paths = [...new Set([...aliases, ...groupEntries.map((entry) => entry.path)])];
      const kind = renameInfo ? conflictKind(basePath, oursPath, theirsPath) : 'ambiguous';
      const stagesAreUnique = [1, 2, 3].every((stage) => stagePaths(stage).length <= 1);
      const regularFiles = groupEntries.every((entry) => entry.mode === '100644' || entry.mode === '100755');
      const resolvable = Boolean(renameInfo) && groupEntries.length > 0 && stagesAreUnique && regularFiles && paths.length <= 4 &&
        paths.every(conflictFile) && paths.every(p=>path.extname(p).toLowerCase()===path.extname(pathName).toLowerCase());
      return { path: pathName, paths, basePath, oursPath, theirsPath, kind, resolvable };
    };
    for (const candidate of candidates) {
      const related = candidate.aliases.filter((item) => conflictPaths.includes(item));
      if (!related.length || related.some((item) => overlaps.get(item) !== 1)) continue;
      const summary = build(related[0], candidate.aliases, candidate.base);
      if (!summary.paths.some((item) => conflictPaths.includes(item))) continue;
      summaries.push(summary);
      for (const item of summary.paths) if (conflictPaths.includes(item)) used.add(item);
    }
    for (const file of conflictPaths) {
      if (used.has(file)) continue;
      const summary = build(file, [file], null);
      if ((overlaps.get(file) ?? 0) > 1) summaries.push({ ...summary, kind: 'ambiguous', resolvable: false });
      else summaries.push(summary);
    }
    return summaries.sort((a, b) => a.path.localeCompare(b.path, 'zh-CN', { numeric: true }));
  }

  private async selection(file: string) {
    const state = await this.state();
    if (!state.repository || typeof file !== 'string' || !state.changes.some((change) => change.path === file)) {
      throw new Error('该文件不在当前笔记库的变更列表中。');
    }
    return state.changes.find((change) => change.path === file)!;
  }

  async diff(file: string) {
    const change = await this.selection(file);
    if (change.worktree === '?') {
      return '此文件尚未跟踪。可打开原文件查看内容，暂存后可在这里查看差异。';
    }
    const paths = change.previousPath ? [file, change.previousPath] : [file];
    const [staged, status] = await Promise.all([
      this.run(['diff', '--no-ext-diff', '--no-textconv', '--cached', '--', ...paths]),
      this.run(['diff', '--no-ext-diff', '--no-textconv', '--', ...paths]),
    ]);
    return ['已暂存差异\n' + staged, '工作区差异\n' + status].filter((_, i) => Boolean(i ? status : staged)).join('\n') ||
      '当前文件没有可显示的文本差异。';
  }

  async conflict(file: string): Promise<GitConflictVersions> {
    if(typeof file!=='string'||!conflictFile(file))throw Error('请选择受支持的冲突文件。');
    file.split('/').forEach(validateSegment);
    const state = await this.state();
    if (!state.conflicts.includes(file)) throw new Error('该笔记已不再处于 Git 冲突状态，请刷新后重试。');
    const summary = state.conflictGroups.find((item) => item.paths.includes(file));
    if (!summary || !summary.resolvable) throw new Error('此冲突包含不支持的路径或文件类型，请使用本机 Git 手动处理。');
    for (const item of summary.paths) item.split('/').forEach(validateSegment);
    const stagesForGroup = (await this.unmergedEntries()).filter((item) => summary.paths.includes(item.path));
    const stages = new Map<number, { mode: string; blob: string }>();
    for (const item of stagesForGroup) {
      if (stages.has(item.stage)) throw new Error('Git 冲突包含重复版本，暂不能通过此面板解决。');
      stages.set(item.stage, { mode: item.mode, blob: item.blob });
    }
    const ours = stages.get(2);
    const theirs = stages.get(3);
    if (!ours && !theirs && !stages.has(1)) throw new Error('该 Git 冲突没有可读取的版本，请使用本机 Git 检查。');
    const fingerprint = createHash('sha256').update(JSON.stringify({
      summary,
      head:await this.run(['rev-parse','HEAD']),merge:await this.run(['rev-parse','--verify','MERGE_HEAD'],[128]),
      stages: stagesForGroup.map(({ path: itemPath, stage, mode, blob }) => [itemPath, stage, mode, blob])
        .sort((a, b) => String(a[0]).localeCompare(String(b[0])) || Number(a[1]) - Number(b[1])),
    })).digest('hex');
    const readStage = async (stage: number) => {
      const value = stages.get(stage);
      if (!value) return null;
      try {
        const bytes = await this.runBytes(['cat-file', 'blob', value.blob]);
        if(attachmentType(file))return bytes.toString('base64');
        const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
        if (text.includes('\0')) throw new Error('Binary blob');
        return text;
      } catch {
        throw new Error('版本超出大小限制或不能作为 UTF-8 文本读取，请保留原版并使用本机 Git 处理。');
      }
    };
    const [base, oursText, theirsText] = await Promise.all([readStage(1), readStage(2), readStage(3)]);
    return { ...summary,...(attachmentType(file)?{binary:true}:{}), fingerprint, base, ours: oursText, theirs: theirsText };
  }

  async resolveConflict(
    file: string,
    expectedFingerprint: string,
    targetPath: string | null,
    expectedRevisions: Record<string, string | null>,
    readRevision: (path: string) => Promise<string | null>,
  ) {
    if (typeof expectedFingerprint !== 'string' || !/^[a-f0-9]{64}$/u.test(expectedFingerprint)) {
      throw new Error('冲突版本已失效，请重新打开对比。');
    }
    const current = await this.conflict(file);
    if (current.fingerprint !== expectedFingerprint) throw new Error('Git 冲突版本已发生变化，请重新打开对比。');
    const expectedPaths = Object.keys(expectedRevisions).sort();
    if (expectedPaths.join('\0') !== [...current.paths].sort().join('\0') || current.paths.some((item) => {
      const revision = expectedRevisions[item];
      return revision !== null && (typeof revision !== 'string' || !/^[a-f0-9]{64}$/u.test(revision));
    })) throw new Error('冲突路径版本已失效，请重新打开对比。');
    for (const item of current.paths) {
      if (await readRevision(item) !== expectedRevisions[item]) throw new Error('笔记在合并期间被修改，请重新打开对比。');
    }
    const allowedTargets = new Set([current.oursPath, current.theirsPath].filter((item): item is string => Boolean(item)));
    if (!allowedTargets.size && current.basePath) allowedTargets.add(current.basePath);
    if (targetPath !== null && (!allowedTargets.has(targetPath) || !conflictFile(targetPath))) {
      throw new Error('请选择冲突组内的文件。');
    }
    if (targetPath) await this.run(['add', '--', targetPath]);
    for (const item of current.paths) {
      if (item === targetPath) continue;
      await this.run(['rm', '--force', '--ignore-unmatch', '--', item]);
    }
    if ((await this.state()).conflicts.some((item) => current.paths.includes(item))) {
      throw new Error('Git 尚未接受此冲突组的合并结果，请检查冲突内容。');
    }
  }

  async history(file: string): Promise<GitHistory> {
    if (typeof file !== 'string' || !/\.md$/iu.test(file)) throw new Error('请选择 Markdown 笔记。');
    file.split('/').forEach(validateSegment);
    try {
      if (await this.repoRoot() !== this.root) throw new Error('请在 Git 笔记库中查看版本历史。');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new Error('请先安装本机 Git，并将它加入 PATH。');
      throw error;
    }

    const head = (await this.run(['rev-parse', '--verify', 'HEAD'], [128])).trim();
    if (!head) return { entries: [], truncated: false };
    const output = await this.run([
      'log', '--follow', '--find-renames', '--name-status', '--no-ext-diff', '--no-textconv',
      '--no-show-signature', '--no-notes', '--no-decorate', '--no-color',
      '--max-count=' + (historyLimit + 1), '-z', '--format=format:%x00%H%x00%aI%x00%s%x00', head, '--', file,
    ]);

    // 文件路径以 NUL 分隔，避免空格、中文和 Git 的引号转义影响重命名记录。
    const fields = output.split('\0');
    const entries: GitHistoryEntry[] = [];
    let trackedPath = file;
    let visited = 0;
    for (let i = 0; i < fields.length;) {
      if (!fields[i]) { i++; continue; }
      const commit = fields[i++];
      const date = fields[i++];
      const subject = fields[i++];
      if (!commitHash.test(commit) || !date || subject === undefined) throw new Error('无法识别 Git 历史记录格式。');
      if (++visited > historyLimit) break;
      while (fields[i]) {
        const status = fields[i++].trim();
        const before = fields[i++];
        const renamed = /^[RC]\d+$/u.test(status);
        const atCommit = renamed ? fields[i++] : before;
        if (!/^(?:[ADMT]|[RC]\d+)$/u.test(status) || !before || !atCommit) {
          throw new Error('无法识别 Git 文件历史路径。');
        }
        if (atCommit !== trackedPath) continue;
        if (status !== 'D') entries.push({ commit, date, subject, path: atCommit });
        if (status.startsWith('R')) trackedPath = before;
      }
    }
    return { entries, truncated: visited > historyLimit };
  }

  async historyVersion(file: string, commit: string) {
    if (typeof commit !== 'string' || !commitHash.test(commit)) throw new Error('无效的历史版本。');
    const entry = (await this.history(file)).entries.find((item) => item.commit === commit);
    if (!entry) throw new Error('该版本不在当前文件的历史列表中，请重新打开版本历史。');
    // 先读取提交树中的普通文件，再按 blob 哈希读取内容。历史路径来自 Git 的记录。
    const tree = await this.run(['ls-tree', '-z', '--full-tree', entry.commit, '--', entry.path]);
    const blob = /^100(?:644|755) blob ([a-f0-9]+)\t/u.exec(tree)?.[1];
    if (!blob || !commitHash.test(blob) || tree.slice(tree.indexOf('\t') + 1) !== entry.path + '\0') {
      throw new Error('该提交中没有可读取的普通文件版本。');
    }
    const bytes = await this.runBytes(['cat-file', 'blob', blob]);
    try {
      const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
      if (text.includes('\0')) throw new Error('Binary blob');
      return { entry, text };
    } catch {
      throw new Error('此历史版本无法作为 UTF-8 笔记读取。');
    }
  }

  // 自动路径只处理已批准范围内的普通文件。删除、手动暂存及分叉留给高级管理。
  async syncScoped(config:SyncConfig,host:Host){
    const state=await this.state(),accept=scope(config);
    const stop=(reason:string):never=>{throw new SyncProblem(reason+'，请在 Git 高级管理中处理。')};
    if(!state.installed||!state.repository||!state.upstream||!state.branch||state.branch==='(detached)')stop('需要已关联上游分支的独立仓库');
    if(state.conflicts.length||state.changes.some(c=>c.staged!=='.'))stop('存在冲突或手动暂存内容');
    if(state.changes.length&&!config.autoCommit)stop('存在未提交修改，自动提交未启用');
    if(state.changes.length>200)stop('待提交文件较多');
    const files:string[]=[];
    for(const row of state.changes){
      const name=safeName(row.path);
      host.check(name);
      if(!accept(name)||!['M','?'].includes(row.worktree)||row.previousPath)stop('存在删除、改名或范围外的文件');
      const file=await host.vault.resolve(name);
      withinLimit(name,(await lstat(file)).size);
      const managed=/\.(md|canvas|base)$/i.test(name)&&validateBody(name,await readFile(file));
      if(!accept(name,managed))stop('存在未勾选的文件类型');
      files.push(name);
    }
    if(files.join(' ').length>12000)stop('文件路径总长度超出限制');
    host.check();
    await this.run(['fetch','--no-tags','--no-recurse-submodules']);
    host.check();
    const fresh=await this.state();
    if(fresh.branch!==state.branch||fresh.upstream!==state.upstream||JSON.stringify(fresh.changes)!==JSON.stringify(state.changes))stop('工作区已变化');
    if(fresh.behind&&(fresh.ahead||files.length))stop('本地和远端均有修改');
    const upstream=(await this.run(['rev-parse','--verify','@{upstream}'])).trim();
    if(fresh.ahead||fresh.behind){
      const from=fresh.behind?'HEAD':upstream,to=fresh.behind?upstream:'HEAD';
      const rows=(await this.run(['diff','--no-renames','--name-status','-z',from,to])).split('\0');
      for(let i=0;i<rows.length-1;i+=2){
        const file=safeName(rows[i+1]);
        host.check(file);
        if(!['A','M'].includes(rows[i])||!accept(file))stop('分支含删除或范围外变更');
        const mode=await this.run(['ls-tree',to,'--',file]);
        if(fresh.behind){
          withinLimit(file,Number(await this.run(['cat-file','-s',to+':'+file])));
          if(/\.(md|canvas|base)$/i.test(file)){
            const bytes=await this.runBytes(['show',to+':'+file]);
            if(!accept(file,validateBody(file,bytes)))stop('任务收件箱未纳入同步范围');
          }
        }else if(isInboxPath(file)&&!accept(file,isInboxFile(file,await this.run(['show',to+':'+file]))))stop('任务收件箱未纳入同步范围');
        if(!/^100(644|755) blob /.test(mode))stop('分支中存在非常规文件');
      }
    }
    if(files.length){
      await host.history.capture('Git 自动提交前',files);
      const now=new Date(),n=(v:number)=>String(v).padStart(2,'0');
      const message=config.message.replaceAll('{date}',[now.getFullYear(),n(now.getMonth()+1),n(now.getDate())].join('-'))
        .replaceAll('{time}',[n(now.getHours()),n(now.getMinutes()),n(now.getSeconds())].join(':'));
      files.forEach(f=>host.check(f));
      await this.run(['add','--',...files]);
      const staged=await this.state();
      if(staged.changes.some(c=>!files.includes(c.path)||c.worktree!=='.'))stop('暂存后文件已变化');
      host.check();
      await this.run(['-c','commit.gpgSign=false','commit','--only','-m',message,'--',...files]);
    }
    if(fresh.behind){
      await host.history.capture('Git 同步拉取前');
      host.check();
      const review=await this.state();
      if(review.changes.length||review.branch!==state.branch||review.upstream!==state.upstream)stop('拉取前工作区已变化');
      host.check();
      await this.run(['merge','--ff-only',upstream]);
      host.changed();
    }else if(fresh.ahead||files.length){
      const next=await this.state();
      if(next.changes.length||next.upstream!==state.upstream||next.branch!==state.branch)stop('推送前检测到本地变化');
      host.check();
      const remote=(await this.run(['config','--get','branch.'+state.branch+'.remote'])).trim();
      const destination=(await this.run(['config','--get','branch.'+state.branch+'.merge'])).trim();
      if(!remote||remote.startsWith('-')||!destination.startsWith('refs/heads/'))stop('上游分支配置无效');
      host.check();
      await this.run(['push','--no-follow-tags',remote,'HEAD:'+destination]);
    }
    return files.length;
  }

  async clone(remote:string){
    if((await readdir(this.root)).length||await this.repoRoot())throw Error('请选择独立的空文件夹。');
    await this.run(['clone','--no-local','--',cleanRemote(remote),'.']);
    return this.state();
  }
  async act(action: GitAction, value?: string) {
    const root = await this.repoRoot();
    if (action === 'initialize') {
      if (root) throw new Error(root === this.root ? '当前笔记库已有 Git 仓库。' : '当前笔记库位于其他仓库内，请选择独立笔记库。');
      await this.run(['init']);
      return this.state();
    }
    if (root !== this.root) throw new Error('请打开一个以 Git 仓库为根目录的笔记库。');

    let syncMessage='';
    switch (action) {
      case 'connect':
        if((await this.state()).remote)throw Error('已有远端，未覆盖现有配置。');
        await this.run(['remote','add','origin',cleanRemote(value??'')]);
        break;
      case 'stage':
      case 'unstage': {
        const file = value ?? '';
        const change = await this.selection(file);
        const paths = change.previousPath ? [file, change.previousPath] : [file];
        if (action === 'stage') await this.run(['add', '--', file]);
        else {
          const head = await this.run(['rev-parse', '--verify', 'HEAD'], [128]);
          await this.run(head.trim() ? ['restore', '--staged', '--', ...paths] : ['rm', '--cached', '-f', '--', ...paths]);
        }
        break;
      }
      case 'commit': {
        const message = typeof value === 'string' ? value.trim() : '';
        const state = await this.state();
        if (!message || message.length > 1000) throw new Error('请输入 1 到 1000 字的提交说明。');
        if (state.conflicts.length) throw new Error('请解决冲突并逐个暂存冲突文件。');
        if (!state.changes.some((change) => change.staged !== '.')) throw new Error('请先暂存要提交的文件。');
        await this.run(['-c', 'commit.gpgSign=false', 'commit', '-m', message]);
        break;
      }
      case 'pull':
      case 'sync': {
        const state = await this.state();
        if (state.changes.length) throw new Error('请先提交改动，或在源码管理中处理冲突，再拉取远端。');
        if (!state.upstream) throw new Error('当前分支尚未关联远端分支。可以先用 Git 源码管理推送。');
        if(!state.branch||state.branch==='(detached)')throw Error('请先检出要同步的本地分支。');
        const old=await this.run(['rev-parse','HEAD']);
        await this.run(['pull', '--no-rebase', '--no-edit']);
        const next=await this.state();
        if(next.changes.length||next.conflicts.length||next.branch!==state.branch||next.upstream!==state.upstream)throw Error('拉取后检测到变更或冲突，已停止推送。');
        const same=old===await this.run(['rev-parse','HEAD']);
        if(action==='sync'){
          if(next.ahead)try{await this.run(['push'])}catch(e){throw Error('拉取成功，推送失败。'+String(e))}
          syncMessage=same&&!next.ahead?'无需同步。':'同步完成。';
        }
        break;
      }
      case 'push': {
        const state = await this.state();
        if(state.conflicts.length)throw Error('请先解决冲突并提交。');
        if(state.changes.length)throw Error('请先处理工作区修改并提交。');
        if (!state.remote) throw new Error('请先为此仓库配置 Git 远端。');
        await this.run(state.upstream ? ['push'] : ['push', '--set-upstream', 'origin', 'HEAD']);
        break;
      }
      default:
        throw new Error('未知的 Git 操作。');
    }
    const latest=await this.state();
    if(syncMessage)latest.syncMessage=syncMessage;
    return latest;
  }
}
