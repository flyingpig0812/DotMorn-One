import {displayLocale} from '../../../i18n/format.ts';
import type { DraftApi, DraftKey, SaveSettings } from '../../../shared/drafts.ts';
import { defaultSaves, saveReason } from '../../../shared/drafts.ts';

export type Editing = {
  key: string;
  root: string;
  path: string;
  windowId: string;
  revision: string;
  text: string;
  dirty: boolean;
  conflict: boolean;
  recovered?: DraftKey;
  manualOnly?: boolean;
};
type Slot = {
  doc: Editing;
  id: string;
  seq: number;
  protectedSeq: number;
  saving: boolean;
  firstChange?: number;
  firstCache?: number;
  saveTimer?: ReturnType<typeof setTimeout>;
  cacheTimer?: ReturnType<typeof setTimeout>;
  cacheError?: string;
  failed?: boolean;
  lastSaved?: string;
  lastWrite?: number;
  cacheAt?: number;
  hold: boolean;
};
export type SavePort = {
  api: Pick<DraftApi, 'writeDraft' | 'clearDraft'>;
  save: (doc: Editing) => Promise<boolean>;
  blocked: (doc: Editing, commit: boolean) => boolean;
  selection: (doc: Editing) => { cursor: number; anchor: number };
  changed: () => void;
  warn: (message: string) => void;
};

// 每个编辑实例分别计时。手动操作只需等待正在执行的请求，不用等待防抖计时器。
export class AutoSave {
  private slots = new Map<string, Slot>();
  private active = new Set<Promise<void>>();
  private settings = defaultSaves;
  private port: SavePort;
  constructor(port: SavePort) {
    this.port = port;
  }
  connect(port: SavePort) {
    this.port = port;
  }
  private track(job: Promise<void>) {
    this.active.add(job);
    void job.finally(() => this.active.delete(job));
  }
  async settled() {
    while (this.active.size) await Promise.all([...this.active]);
  }
  get pending() {
    return this.active.size > 0;
  }
  liveIds() {
    return new Set([...this.slots.values()].map((s) => s.id));
  }

  private stop(s: Slot) {
    clearTimeout(s.saveTimer);
    clearTimeout(s.cacheTimer);
    s.firstCache = undefined;
    s.firstChange = undefined;
  }
  dispose() {
    for (const s of this.slots.values()) this.stop(s);
    this.slots.clear();
  }

  sync(docs: Editing[], settings: SaveSettings) {
    const reconfigure = this.settings !== settings;
    this.settings = settings;
    if (reconfigure) this.port.changed();
    const keys = new Set(docs.map((d) => d.key));
    for (const [key, slot] of this.slots) {
      if (!keys.has(key)) {
        this.stop(slot);
        this.slots.delete(key);
      }
    }
    for (const doc of docs) {
      let s = this.slots.get(doc.key);
      if (s && (doc.root !== s.doc.root || doc.path !== s.doc.path)) {
        this.stop(s);
        this.slots.delete(doc.key);
        s = undefined;
      }
      if (!s) {
        s = {
          doc,
          id: doc.recovered?.documentId ?? crypto.randomUUID(),
          seq: doc.recovered?.sequence ?? 0,
          protectedSeq: doc.recovered?.sequence ?? 0,
          saving: false,
          hold: !!doc.recovered || !!doc.manualOnly,
        };
        this.slots.set(doc.key, s);
        if (!doc.dirty || doc.recovered) continue;
      } else {
        const old = s.doc;
        s.doc = doc;
        if (
          old.text === doc.text &&
          old.revision === doc.revision &&
          old.dirty === doc.dirty &&
          old.conflict === doc.conflict &&
          !reconfigure
        )
          continue;
        if (old.text !== doc.text || old.revision !== doc.revision) {
          s.failed = false;
          s.cacheError = undefined;
        }
      }
      if (!doc.dirty) {
        this.stop(s);
        if (!s.saving && s.seq > 0 && !s.hold) this.remove(s);
        continue;
      }
      s.seq++;
      if (s.protectedSeq === -1) s.protectedSeq = 0;
      this.schedule(s);
    }
  }

  private schedule(s: Slot) {
    const now = Date.now();
    clearTimeout(s.saveTimer);
    clearTimeout(s.cacheTimer);
    if (this.settings.protect) {
      s.firstCache ??= now;
      s.cacheTimer = setTimeout(() => this.cache(s), Math.max(0, Math.min(500, s.firstCache + 2000 - now)));
    }
    if (!this.settings.automatic || s.hold || s.failed || s.doc.conflict) {
      s.firstChange = undefined;
      return;
    }
    s.firstChange ??= now;
    s.saveTimer = setTimeout(
      () => this.save(s),
      Math.max(0, Math.min(this.settings.seconds * 1000, s.firstChange + 30000 - now)),
    );
  }
  private current(s: Slot) {
    return this.slots.get(s.doc.key) === s;
  }
  private cache(s: Slot) {
    if (!this.current(s) || !this.settings.protect || !s.doc.dirty || s.protectedSeq === s.seq) return;
    if (this.port.blocked(s.doc, false)) {
      s.cacheTimer = setTimeout(() => this.cache(s), 120);
      return;
    }
    s.firstCache = undefined;
    const { doc, seq } = s;
    const pos = this.port.selection(doc);
    this.track(
      this.port.api
        .writeDraft(doc.root, {
          documentId: s.id,
          sequence: seq,
          path: doc.path,
          content: doc.text,
          baseRevision: doc.revision,
          windowId: doc.windowId,
          ...pos,
        })
        .then(() => {
          if (!this.current(s) || s.seq !== seq) return;
          s.protectedSeq = seq;
          s.cacheAt = Date.now();
          s.cacheError = undefined;
          this.port.changed();
        })
        .catch((error) => {
          if (!this.current(s) || s.seq !== seq) return;
          s.cacheError = '草稿写入失败 · ' + saveReason(error);
          this.port.changed();
        }),
    );
  }
  private save(s: Slot) {
    if (!this.current(s) || !s.doc.dirty || s.doc.conflict || s.hold || s.failed || !this.settings.automatic)
      return;
    if (s.saving || this.port.blocked(s.doc, true)) {
      s.saveTimer = setTimeout(() => this.save(s), 120);
      return;
    }
    s.firstChange = undefined;
    s.saving = true;
    const { doc, seq } = s;
    this.track(
      this.port
        .save(doc)
        .then((ok) => {
          if (!ok && this.current(s) && seq === s.seq) s.failed = true;
        })
        .catch(() => {
          if (this.current(s) && s.seq === seq) s.failed = true;
        })
        .finally(() => {
          s.saving = false;
          if (this.current(s)) this.port.changed();
        }),
    );
  }

  private remove(s: Slot) {
    const sequence = s.seq;
    if (sequence <= 0 || s.protectedSeq === -1) return;
    s.protectedSeq = -1;
    this.track(
      this.port.api.clearDraft(s.doc.root, { documentId: s.id, sequence }).catch(() => {
        if (this.current(s) && s.seq === sequence) s.protectedSeq = 0;
        this.port.warn('上次草稿清理失败，请在保存与恢复中核对。');
      }),
    );
  }

  // 必须同时匹配编辑实例和送出时的内容。迟到的回执只能更新磁盘基线。
  saved(key: string, text: string) {
    const s = this.slots.get(key);
    if (!s || s.doc.text !== text) return;
    this.stop(s);
    s.hold = false;
    s.cacheError = undefined;
    s.failed = false;
    s.lastWrite = Date.now();
    s.cacheAt = undefined;
    s.lastSaved = new Date(s.lastWrite).toLocaleTimeString(displayLocale(), { hour12: false });
    this.remove(s);
  }
  forget(key: string) {
    const s = this.slots.get(key);
    if (s) {
      this.stop(s);
      this.remove(s);
      this.slots.delete(key);
    }
  }
  details(key: string) {
    const slot = this.slots.get(key);
    if (!slot) return;
    const { path, root, revision, dirty } = slot.doc;
    return {
      path,
      root,
      revision,
      dirty,
      lastWrite: slot.lastWrite,
      cacheAt: slot.cacheAt,
      error: slot.cacheError,
      protectedNow: slot.seq > 0 && slot.protectedSeq === slot.seq,
    };
  }
  savedAt(key: string) {
    return this.slots.get(key)?.lastSaved;
  }
  status(key: string, normal: string) {
    const s = this.slots.get(key);
    if (!s) return this.settings.showStatus ? normal : '';
    const protectedNow = s.protectedSeq === s.seq && s.seq > 0;
    if (normal === '检测到外部变更')
      return '检测到外部变更，自动保存已暂停' + (s.cacheError ? ' · 草稿写入失败' : '');
    if (normal === '保存失败' || s.failed)
      return protectedNow
        ? '保存失败，草稿已保留'
        : s.cacheError
          ? '保存失败，草稿写入失败，请立即另存'
          : '保存失败，请另存副本';
    if (s.cacheError && s.doc.dirty) return '草稿写入失败，请及时保存';
    if (s.hold && s.doc.dirty)
      return s.doc.recovered ? '未保存 · 已载入草稿，请手动保存' : '未保存 · 已载入历史版本，请手动保存';
    if (!this.settings.showStatus) return '';
    if (normal === '未保存' && protectedNow)
      return this.settings.automatic ? '未保存 · 草稿已保护，等待保存' : '未保存 · 草稿已保护';
    return normal;
  }
}
