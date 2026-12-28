import {boot} from '../platform/boot.ts';
import {TaskPages} from './TaskPages.tsx';
import {platform as hostPlatform} from '../platform/index.ts';
import {lazy,Suspense} from 'react';
import {ChartNoAxesCombined} from 'lucide-react';
const Statistics=lazy(()=>import('./statistics/Statistics.tsx'));
import {taskContext,distinctTasks,identity} from '../shared/task-context.ts';
import {TaskViews,BatchBar} from './TaskViews.tsx';
import {useLocal} from './local.ts';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { RailAction } from './WorkspaceNavigation.tsx';
import { TaskSidebar } from './TaskSidebar.tsx';
import { List,CalendarDays,Columns3,ArrowDown, ArrowUp, ArrowUpRight, Bell, Download, FileText, GripVertical, Inbox, Keyboard, Pencil, Plus, Search, Trash2, Upload, X } from 'lucide-react';
import type {
  IndexState,
  TaskDraft,
  TaskImportEntry,
  TaskInboxDestination,
  TaskItem,
  TaskPriority,
  TaskQuickAddSettings,
  TaskQuickAddState,
  TaskReminderSettings,
  TaskRepeat,
  WindowsTaskNotificationStatus,
} from '../shared/contracts.ts';
import { inboxSource } from '../shared/task-view.ts';
import { canOrderInbox, filterTasks, taskFilters, taskSection, type TaskView } from '../shared/task-view.ts';
import {parseTasks,quickFields} from '../shared/task-import.ts';

type FormState = { kind: 'new'; continued?: boolean } | { kind: 'edit'; task: TaskItem };
type DropTarget = { offset: number; direction: 'before' | 'after' };
const pageSize = 80;
const emptyDraft: TaskDraft = { text: '', dueDate: null, priority: null, project: null, repeat: null };
const priorityLabels: Record<TaskPriority, string> = { high: '高', medium: '中', low: '低' };
const repeatLabels: Record<TaskRepeat, string> = { daily: '每天', weekly: '每周', monthly: '每月' };
const inboxDragType = 'application/x-mynode-inbox-task';

function dropDirection(event: DragEvent<HTMLLIElement>) {
  const { top, height } = event.currentTarget.getBoundingClientRect();
  return event.clientY < top + height / 2 ? 'before' : 'after';
}

function csvCell(value: string) {
  return /[",\r\n]/u.test(value) ? '"' + value.replaceAll('"', '""') + '"' : value;
}

function todayKeys(tasks:TaskItem[]){
 const map=new Map<TaskItem,string>(),counts=new Map<string,number>();
 for(const task of tasks){
  const key=JSON.stringify([task.path,task.text,task.project]);
  const ordinal=counts.get(key)??0;counts.set(key,ordinal+1);map.set(task,key+':'+ordinal);
 }
 return map;
}
type UserFilter={view:TaskView;order:string;name:string;today:boolean;inbox:boolean};
export function TaskCenter({ root, index, busy, open, change:commitCompletion, create, edit, remove, move, clearCompleted,
  reminderSettings, saveReminderSettings, view, changeView, position, sidebarHost, toolsHost, statsHost,
  initialTask,quickAddRequested, onQuickAddHandled, onImported }: {
  root: string;
  index: IndexState | null;
  busy: boolean;
  open: (task: TaskItem) => void;
  change: (task: TaskItem, completed: boolean) => Promise<boolean>;
  create: (draft: TaskDraft) => Promise<boolean>;
  edit: (task: TaskItem, draft: TaskDraft) => Promise<boolean>;
  remove: (task: TaskItem) => Promise<boolean>;
  move: (task: TaskItem, destination: TaskInboxDestination) => Promise<boolean>;
  clearCompleted: (revision: string,file:string) => Promise<{ ok: boolean; removed: number }>;
  reminderSettings: TaskReminderSettings | null;
  saveReminderSettings: (settings: TaskReminderSettings) => Promise<boolean>;
  view: TaskView;
  changeView: (next: TaskView) => void;
  position: RefObject<{ scroll: number; limit: number }>;
  sidebarHost: HTMLDivElement | null;
  toolsHost: HTMLDivElement | null;
  statsHost: HTMLDivElement | null;
  initialTask?:string;quickAddRequested?: number;
  onQuickAddHandled?: () => void;
  onImported?: () => Promise<void>;
}) {
  const [stats,showStats]=useState(false);
  const loadId=useRef(0);
  const [all, setRecords] = useState<TaskItem[] | null>(null);
  const [onlyInbox,restrict]=useLocal('task-only:'+root,false);
  const [registered,setRegistered]=useState<string[]>([]);
  useEffect(()=>{
    let active=true;
    const load=()=>hostPlatform.integrations.mcp({op:'projects'}).then(r=>{if(active)setRegistered(r.projects??[])}).catch(()=>{});
    void load();const timer=setInterval(load,3000);
    return ()=>{active=false;clearInterval(timer)};
  },[root]);
  const records=useMemo(()=>onlyInbox?all?.filter(t=>t.inbox)??null:all,[onlyInbox,all]);
  const [order,sort]=useLocal('task-order:'+root,'默认');
  const [saved,store]=useLocal<UserFilter[]>('task-saved:'+root,[]);
  const [label,typeLabel]=useState(''),[planned,showPlan]=useState(false);
  const [report,review]=useState<ReturnType<typeof parseTasks>>();
  const [previous,undo]=useState<TaskDraft>();
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const { filter, query, source, project, priority: priorityFilter } = view;
  const [limit, setLimit] = useState(() => position.current.limit || pageSize);
  const scroll = useRef<HTMLDivElement>(null);
  const section = taskSection(view);
  const [form, setForm] = useState<FormState | null>(null);
  const [draft, setDraft] = useState<TaskDraft>(emptyDraft);
  const [moreOptions, setMoreOptions] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null);
  const [reminderDraft, setReminderDraft] = useState<TaskReminderSettings | null>(null);
  const [notificationStatus, setNotificationStatus] = useState<WindowsTaskNotificationStatus | null>(null);
  const [notificationBusy, setNotificationBusy] = useState(false);
  const [notificationMessage, setNotificationMessage] = useState('');
  const [quickAddState, setQuickAddState] = useState<TaskQuickAddState | null>(null);
  const [quickAddDraft, setQuickAddDraft] = useState<TaskQuickAddSettings | null>(null);
  const [savingShortcut, setSavingShortcut] = useState(false);
  const watchingPortal = !!quickAddDraft && quickAddState?.backend === 'wayland' && !savingShortcut;
  useEffect(() => {
    if (!watchingPortal) return;
    // Desktop settings can change or revoke the binding while this form is
    // open. Refresh only the observed system status and keep the user's draft.
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const refresh = async () => {
      try {
        const state = await hostPlatform.reminders.getTaskQuickAdd();
        if (!stopped) setQuickAddState(state);
      } catch {
        if (!stopped) setQuickAddState(s => s && {...s,active:false,pending:false,error:'无法确认系统快捷键状态。'});
      }
      if (!stopped) timer = setTimeout(refresh, 1000);
    };
    timer = setTimeout(refresh, 350);
    return () => { stopped = true; clearTimeout(timer); };
  }, [watchingPortal]);
  const [ioOpen, setIoOpen] = useState(false);
  const [importText, setImportText] = useState('');
  const [importPreview, setImportPreview] = useState<TaskImportEntry[] | null>(null);
  const textInput = useRef<HTMLInputElement>(null);
  const [awaitingFocus, setAwaitingFocus] = useState(false);
  const draggedTask = useRef<TaskItem | null>(null);
  const reminderSettingsOpen = reminderDraft !== null;

  useEffect(() => {
    if (!quickAddRequested) return;
    if (form || saving) { onQuickAddHandled?.(); return; }
    setDraft({...emptyDraft,text:initialTask??''});undo(undefined);
    setMoreOptions(false);
    setNotice(initialTask?'来自笔记选区，确认后将独立写入收件箱。':'');
    setForm({ kind: 'new' });
    onQuickAddHandled?.();
  }, [quickAddRequested, onQuickAddHandled]);

  useEffect(() => {
    if (!reminderSettingsOpen) return;
    let current = true;
    setNotificationStatus(null);
    setNotificationMessage('');
    hostPlatform.reminders.getWindowsTaskNotificationStatus(root).then((status) => {
      if (current) setNotificationStatus(status);
    }).catch(() => {
      if (current) setNotificationMessage('无法读取 Windows 通知状态。');
    });
    return () => { current = false; };
  }, [root, reminderSettingsOpen]);

  useEffect(() => {
    if (!index) return;
    let active = true;
    const id=++loadId.current;
    hostPlatform.tasks.tasks(root).then((tasks) => {
      if (!active || id!==loadId.current) return;
      setRecords(tasks);
      setFailed(false);
    }).catch(() => { if (active && id===loadId.current) setFailed(true); });
    return () => { active = false; };
  }, [root, index?.indexing, index?.revision, retry]);

  useEffect(() => {
    if (!form) { setAwaitingFocus(false); return; }
    const input = textInput.current;
    // A Wayland compositor can keep another application in the foreground.
    // Prepare the input without waiting for background animation frames.
    if (boot?.os === 'linux' && !document.hasFocus()) {
      setAwaitingFocus(true);
      input?.focus();
      const resume = () => {
        setAwaitingFocus(false);
        if (document.activeElement === document.body) input?.focus();
      };
      window.addEventListener('focus', resume, {once:true});
      return () => window.removeEventListener('focus', resume);
    }
    setAwaitingFocus(false);
    const frame = requestAnimationFrame(() => input?.focus());
    return () => cancelAnimationFrame(frame);
  }, [form]);

  function chooseView(next: TaskView) {
    resetDrag();
    setNotice('');
    changeView(next);
  }

  const sources = useMemo(() => [...new Set(records?.filter((task) => !task.inbox).map((task) => task.path))], [records]);
  const projects = useMemo(() => [...new Set([...registered,...(records??[]).flatMap((record) => record.project ? [record.project] : [])])].sort(), [records,registered]);
  const today=new Date().toLocaleDateString('sv-SE');const [,updateToday]=useState(today);
  useEffect(()=>{const timer=setInterval(()=>updateToday(new Date().toLocaleDateString('sv-SE')),15000);return()=>clearInterval(timer)},[]);
  const [plan,updatePlan]=useLocal<string[]>('planned:'+today+':'+root,[]);
  const keys=useMemo(()=>todayKeys(records??[]),[records]);
  const quick=quickFields(draft);
  useEffect(()=>{if(!form)undo(undefined)},[form]);
  useEffect(()=>{if(onlyInbox&&view.source&&view.source!==inboxSource)changeView({...view,source:inboxSource})},[onlyInbox,view]);
  const context=useMemo(()=>taskContext(records??[]),[records]);
  const inboxTasks = useMemo(() => records?.filter((record) => record.inbox) ?? [], [records]);
  const multipleInboxes = new Set(inboxTasks.map(t=>t.path)).size>1;
  const inboxCompleted=useMemo(()=>inboxTasks.filter(t=>t.completed&&!context.childrenOf(t).some(c=>!c.completed)),[inboxTasks,context]);
  const siblingPositions=useMemo(()=>{
    const groups=new Map<string,TaskItem[]>(),positions=new Map<TaskItem,{index:number;length:number}>();
    for(const t of inboxTasks){
      const key=JSON.stringify([t.path,t.parent]);const list=groups.get(key)??[];
      list.push(t);groups.set(key,list);
    }
    for(const rows of groups.values())rows.forEach((t,index)=>positions.set(t,{index,length:rows.length}));
    return positions;
  },[inboxTasks]);
  const inboxRevision = inboxTasks[0]?.revision;
  useEffect(() => {
    if (draggedTask.current && draggedTask.current.revision !== inboxRevision) {
      draggedTask.current = null;
      setDropTarget(null);
      setNotice('收件箱已变化，任务列表已刷新，请重新拖动。');
    }
  }, [inboxRevision]);
  const results=useMemo(()=>{
    const chosen=new Set(plan);
    const list=distinctTasks(filterTasks(records??[],view,today)).filter(t=>!planned||chosen.has(keys.get(t)!));
    if(order==='日期')list.sort((a,b)=>(a.dueDate??'z').localeCompare(b.dueDate??'z'));
    if(order==='优先级'){const rank=['high','medium','low',''];list.sort((a,b)=>rank.indexOf(a.priority??'')-rank.indexOf(b.priority??''))}
    return list;
  },[records,view,today,planned,plan,keys,order]);
  const completed=useMemo(()=>results.filter(t=>t.completed).length,[results]);
  const [kind,style]=useLocal('task-view:'+root,'列表');
  const [batch,multi]=useState(false),[selected,select]=useState<string[]>([]);
  useEffect(()=>{select([])},[view,root,kind,records]);
  const {childrenOf,parentOf}=context;
  const canReorder = !planned&&order==='默认'&&!multipleInboxes && canOrderInbox(view);
  async function finish(message:string){
    setNotice(message);select([]);multi(false);await reloadRecords();await onImported?.();
  }

  // 切换分类或从提醒进入时清空分页。返回同一视图时等数据到齐，再恢复列表位置。
  useLayoutEffect(() => {
    setLimit(position.current.limit || pageSize);
    if (scroll.current) scroll.current.scrollTop = position.current.scroll;
  }, [view, !!records, position, stats]);

  function predict(task:TaskItem,patch:Partial<TaskItem>|null) {
    ++loadId.current;
    setRecords(old=>old?.flatMap(row=>identity(row)!==identity(task)?[row]:patch?[{...row,...patch}]:[])??null);
  }
  async function change(task:TaskItem,completed:boolean) {
    if (busy || saving) return;
    predict(task,{completed});
    try {
      if(!await commitCompletion(task,completed)){
        setRecords(all);
        setNotice('本次状态未保存，正在核对来源文件。');
      }
    } finally { await reloadRecords(); }
  }
  async function reloadRecords() {
    const id=++loadId.current;
    try {
      const rows=await hostPlatform.tasks.tasks(root);
      if(id!==loadId.current)return;
      setRecords(rows);
      setFailed(false);
    } catch {
      if(id===loadId.current)setFailed(true);
    }
  }

  function startCreate() {
    setDraft(emptyDraft);
    setMoreOptions(false);
    setNotice('');
    setForm({ kind: 'new' });
  }

  function startEdit(task: TaskItem) {
    setDraft({ text: task.text, dueDate: task.dueDate, priority: task.priority, project: task.project,
      repeat: task.recurrence?.frequency ?? null });
    setMoreOptions(true);
    setNotice('');
    setForm({ kind: 'edit', task });
  }

  async function saveForm(keepOpen = false) {
    if (!form || saving || busy) return;
    if (!draft.text.trim()) { setNotice('请填写任务内容。'); textInput.current?.focus(); return; }
    if (draft.repeat && !draft.dueDate) { setMoreOptions(true); setNotice('设置重复时需要填写截止日期。'); return; }
    const continueCreating = keepOpen && form.kind === 'new';
    setSaving(true);
    setNotice('');
    if(form.kind==='new'&&!continueCreating){
      setForm(null);
      setNotice('正在保存「'+draft.text+'」…');
    }
    try {
      if(form.kind==='edit')predict(form.task,{text:draft.text,dueDate:draft.dueDate,priority:draft.priority,project:draft.project});
      const ok = form.kind === 'edit' ? await edit(form.task, draft) : await create(draft);
      if (!ok) { setForm(form);setRecords(all); setNotice('任务或来源笔记已变化，请刷新后重试。'); await reloadRecords(); return; }
      if (!continueCreating) setForm(null);
      if(form.kind==='new'&&!continueCreating)setNotice(canReorder?'':'已保存到任务收件箱。');
      await reloadRecords();
      if (continueCreating) {
        setDraft(emptyDraft);
        setForm({ kind: 'new', continued: true });
      }
    } finally {
      setSaving(false);
    }
  }

  async function deleteTask(task: TaskItem) {
    const count=childrenOf(task).length;
    if (!window.confirm('删除收件箱任务“'+task.text+'”'+(count?'及全部 '+count+' 项子任务':'')+'？')) return;
    predict(task,null);
    const ok = await remove(task);
    if(!ok)setRecords(all);
    if (!ok) setNotice('任务或收件箱已变化，请刷新后重试。');
    await reloadRecords();
  }

  async function clearDone() {
    if (multipleInboxes || !inboxRevision || !inboxCompleted.length) return;
    if (!window.confirm(`将从任务收件箱移除 ${inboxCompleted.length} 项已完成任务。继续吗？`)) return;
    const result = await clearCompleted(inboxRevision,inboxTasks[0].path);
    if (!result.ok) setNotice('收件箱已变化，请刷新任务列表后重试。');
    else setNotice(`已清理 ${result.removed} 项已完成任务。`);
    await reloadRecords();
  }

  async function moveTask(task: TaskItem, destination: TaskInboxDestination) {
    setNotice('');
    const ok = await move(task, destination);
    if (!ok) setNotice('收件箱已变化，请刷新任务列表后重试。');
    await reloadRecords();
  }

  function resetDrag() {
    draggedTask.current = null;
    setDropTarget(null);
  }

  function startDrag(event: DragEvent, task: TaskItem) {
    if (!canReorder || busy || saving) { event.preventDefault(); return; }
    setNotice('');
    draggedTask.current = task;
    event.dataTransfer.setData(inboxDragType, 'move');
    event.dataTransfer.effectAllowed = 'move';
  }

  function dragSource(event: DragEvent<HTMLLIElement>, target: TaskItem) {
    if (!canReorder || busy || saving || !target.inbox || !event.dataTransfer.types.includes(inboxDragType)) return null;
    const source = draggedTask.current;
    if (source?.offset === target.offset && source.revision === target.revision) return null;
    return source;
  }

  function hoverTask(event: DragEvent<HTMLLIElement>, task: TaskItem) {
    if (!dragSource(event, task)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    const direction = dropDirection(event);
    setDropTarget((current) => current?.offset === task.offset && current.direction === direction
      ? current : { offset: task.offset, direction });
  }

  function leaveTask(event: DragEvent<HTMLLIElement>, task: TaskItem) {
    if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
    setDropTarget((current) => current?.offset === task.offset ? null : current);
  }

  function dropTask(event: DragEvent<HTMLLIElement>, target: TaskItem) {
    const source = dragSource(event, target);
    if (!source) return;
    event.preventDefault();
    resetDrag();
    if (source.revision !== target.revision) {
      setNotice('收件箱已变化，请刷新任务列表后重试。');
      void reloadRecords();
      return;
    }
    void moveTask(source, { direction: dropDirection(event), targetOffset: target.offset });
  }

  function closeForm() {
    if (!saving && !busy) { setForm(null); setNotice(''); }
  }

  async function saveReminder() {
    if (reminderDraft && !busy && !notificationBusy && await saveReminderSettings(reminderDraft)) setReminderDraft(null);
  }

  async function toggleQuickAddPanel() {
    if (quickAddDraft) { setQuickAddDraft(null); return; }
    try {
      const state = await hostPlatform.reminders.getTaskQuickAdd();
      setQuickAddState(state);
      setQuickAddDraft(state.settings);
    } catch {
      setNotice('无法读取全局快录快捷键配置。');
    }
  }

  async function saveQuickAdd() {
    if (!quickAddDraft || busy || savingShortcut) return;
    setSavingShortcut(true);
    try {
      const state = await hostPlatform.reminders.setTaskQuickAdd(quickAddDraft);
      setQuickAddState(state);
      setQuickAddDraft(state.settings);
      setNotice(state.backend === 'wayland' ? '' :
        state.error ?? (state.active ? `全局快速录入已启用（${state.settings.accelerator}）。` : '全局快速录入已关闭。'));
    } catch (error) {
      setNotice(error instanceof Error ? error.message : '无法保存全局快捷键。');
    } finally {
      setSavingShortcut(false);
    }
  }

  function exportTasks(format: 'markdown' | 'csv' | 'json') {
    let text = '';
    let mime = 'text/plain;charset=utf-8';
    let ext = 'md';
    if (format === 'json') {
      text = JSON.stringify(results.map((t) => ({
        text: t.text, completed: t.completed, dueDate: t.dueDate, priority: t.priority, project: t.project, path: t.path,
      })), null, 2);
      mime = 'application/json;charset=utf-8';
      ext = 'json';
    } else if (format === 'csv') {
      const header = '内容,截止日期,优先级,项目,已完成,来源';
      const rows = results.map((t) => [t.text, t.dueDate ?? '', t.priority ?? '', t.project ?? '', t.completed ? 'true' : 'false', t.path].map(csvCell).join(','));
      text = '\uFEFF' + [header, ...rows].join('\r\n');
      mime = 'text/csv;charset=utf-8';
      ext = 'csv';
    } else {
      text = results.map((t) => {
        const meta = [
          t.dueDate ? '📅 ' + t.dueDate : '',
          t.priority === 'high' ? '⏫' : t.priority === 'medium' ? '🔼' : t.priority === 'low' ? '🔽' : '',
          t.project ? '#项目/' + t.project : '',
        ].filter(Boolean).join(' ');
        return `- [${t.completed ? 'x' : ' '}] ${t.text}${meta ? ' ' + meta : ''}`;
      }).join('\n') + '\n';
    }
    const blob = new Blob([text], { type: mime });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `mynode-tasks-${today}.${ext}`;
    link.click();
    URL.revokeObjectURL(url);
    setNotice(`已导出 ${results.length} 条任务（${ext.toUpperCase()}）。`);
  }

  function previewImport() {
    try {
      const result=parseTasks(importText,inboxTasks.map(t=>t.text));
      review(result);setImportPreview(result.errors.length?null:result.entries);setNotice('');
    } catch {
      review(undefined);setImportPreview(null);
      setNotice('导入内容格式无法解析，请检查 JSON / CSV / Markdown。');
    }
  }

  async function confirmImport() {
    if (!importPreview?.length || saving || busy) return;
    setSaving(true);
    try {
      const result = await hostPlatform.tasks.importInboxTasks(root, importPreview);
      if (!result.ok) {
        setNotice('收件箱在导入期间发生变化，请重试。');
      } else {
        setNotice(`已导入 ${result.added} 条任务到收件箱${result.skipped ? `（跳过 ${result.skipped} 条无效项）` : ''}。`);
        setImportText('');review(undefined);
        setImportPreview(null);
        setIoOpen(false);
        await onImported?.();
        await reloadRecords();
      }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : '导入任务失败。');
    } finally {
      setSaving(false);
    }
  }

  async function windowsNotificationAction(action: 'configure' | 'test') {
    setNotificationBusy(true);
    setNotificationMessage('');
    try {
      if (action === 'configure') {
        const status = await hostPlatform.reminders.configureWindowsTaskNotification(root);
        setNotificationStatus(status);
        setNotificationMessage(status === 'ready' ? '开始菜单快捷方式已就绪。' : 'Windows 通知快捷方式尚未就绪。');
      } else {
        await hostPlatform.reminders.testWindowsTaskNotification(root);
        setNotificationMessage('测试通知已交给 Windows，请查看通知横幅或通知中心。');
      }
    } catch (error) {
      setNotificationMessage(error instanceof Error
        ? error.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/u, '')
        : '无法发送或配置 Windows 通知。');
    } finally {
      setNotificationBusy(false);
    }
  }

  return <section className={stats?"task-center st-host":"task-center"} aria-label="任务清单">
    {/* 侧栏、菜单和统计共用这一份任务快照，不额外读取笔记库。 */}
    {sidebarHost && createPortal(<TaskSidebar stats={stats} statistics={()=>showStats(true)} registered={registered} onlyInbox={onlyInbox} records={records} today={today} view={view} choose={t=>{showStats(false);showPlan(false);chooseView(t)}} />, sidebarHost)}
    {toolsHost && createPortal(<>
      <RailAction icon={ChartNoAxesCombined} label="统计" selected={stats} onClick={()=>showStats(!stats)}/>
      {!stats&&<>
      <RailAction icon={Plus} label="新建任务" disabled={busy || saving} onClick={startCreate} />
      <RailAction icon={Bell} label="到期提醒" disabled={!reminderSettings || busy || saving || notificationBusy}
        expanded={!!reminderDraft} onClick={() => {
          setQuickAddDraft(null); setIoOpen(false);
          setReminderDraft(reminderDraft ? null : reminderSettings);
        }} />
      <RailAction icon={Upload} label="导入导出" disabled={busy || saving} expanded={ioOpen}
        onClick={() => { setQuickAddDraft(null); setReminderDraft(null); setIoOpen((old) => !old); }} />
      <RailAction icon={Keyboard} label="全局快录" disabled={busy || saving} expanded={!!quickAddDraft}
        onClick={() => { setIoOpen(false); setReminderDraft(null); void toggleQuickAddPanel(); }} />
    </>}
    </>, toolsHost)}
    {stats&&failed&&<p role="alert">任务列表读取失败。<button onClick={()=>void reloadRecords()}>重试</button></p>}
    {stats?<Suspense fallback={<p>正在加载统计数据…</p>}><Statistics root={root} tasks={all} today={today} busy={busy||saving} indexing={!!index?.indexing} create={startCreate} open={open} back={()=>showStats(false)}/></Suspense>:<>
    {statsHost && records && createPortal(<>
      <span>当前视图 {results.length} 项</span><span>未完成 {results.length - completed} 项</span><span>已完成 {completed} 项</span>
    </>, statsHost)}
    <header className="task-header">
      <div className="task-title">
        <h1 title={section === '项目' ? project : section}>{planned?'计划今天做':section === '项目' ? project : section}</h1>
        {records && <span className="task-result-count" aria-live="polite">{results.length} 项</span>}
      </div>
      <div className="task-header-actions">
        <div className="segmented task-view-picker" role="group" aria-label="任务视图">
          {([['列表',List],['月历',CalendarDays],['看板',Columns3]] as const).map(([v,Icon])=>
            <button key={v} aria-pressed={kind===v} onClick={()=>{style(v);multi(false)}}><Icon size={14} aria-hidden="true"/>{v}</button>)}
        </div>
        {kind==='列表'&&<button className="button" onClick={()=>{multi(!batch);select([])}}>{batch?'退出多选':'批量处理'}</button>}
        {source === inboxSource && <button className="button task-clear" type="button" disabled={busy || saving || multipleInboxes || !inboxCompleted.length}
          title={multipleInboxes?'检测到两个收件箱，请按任务多选处理':'只清理任务收件箱中的已完成任务'} onClick={() => void clearDone()}>清理已完成</button>}
        <button className="button primary task-create" type="button" disabled={busy || saving} onClick={startCreate}>
          <Plus size={15} aria-hidden="true" /> 新建任务
        </button>
      </div>
    </header>

    {quickAddDraft && <form className="task-reminder-settings" aria-label="全局快录快捷键"
      onSubmit={(event) => { event.preventDefault(); void saveQuickAdd(); }}>
      <label className="task-reminder-field">
        <input type="checkbox" checked={quickAddDraft.enabled} disabled={busy || savingShortcut}
          onChange={(event) => setQuickAddDraft({ ...quickAddDraft, enabled: event.target.checked })} />
        {quickAddState?.backend === 'wayland' ? '向系统申请全局快速录入快捷键' : '启用全局快速录入快捷键'}
      </label>
      <label className="task-reminder-field">
        快捷键
        <input type="text" disabled={busy || savingShortcut} value={quickAddDraft.accelerator} maxLength={64} placeholder="CommandOrControl+Alt+Shift+T"
          onChange={(event) => setQuickAddDraft({ ...quickAddDraft, accelerator: event.target.value })} />
      </label>
      <button className="button" type="submit" disabled={busy || savingShortcut}>保存快捷键</button>
      {quickAddState && <p role="status">{quickAddState.pending ? '等待桌面授权，快捷键尚未启用。' :
        quickAddState.active ? `已启用 · ${quickAddState.trigger || quickAddState.settings.accelerator}` :
        '全局快捷键未启用。'}</p>}
      {quickAddState?.error && <p role="alert">{quickAddState.error}</p>}
      <p>默认关闭；注册成功后，在任意窗口按快捷键可唤起 DotMorn One 并打开新建任务。</p>
    </form>}

    {ioOpen && <section className="task-reminder-settings" aria-label="任务导入导出">
      <div className="base-editor-row">
        <strong>导出当前筛选结果（{results.length} 条）：</strong>
        <button type="button" className="button" disabled={!results.length} onClick={() => exportTasks('markdown')}><Download size={14} /> Markdown</button>
        <button type="button" className="button" disabled={!results.length} onClick={() => exportTasks('csv')}><Download size={14} /> CSV</button>
        <button type="button" className="button" disabled={!results.length} onClick={() => exportTasks('json')}><Download size={14} /> JSON</button>
      </div>
      <label className="task-form-field">
        <span>批量导入到任务收件箱（支持 Markdown 待办、JSON 数组、CSV 或纯文本行）</span>
        <textarea rows={4} value={importText} placeholder={'- [ ] 核对发布清单 📅 2026-12-20 ⏫ #项目/DotMorn-One'}
          onChange={(event) => { setImportText(event.target.value); setImportPreview(null);review(undefined); }} />
      </label>
      <div className="base-editor-row">
        <button type="button" className="button" disabled={!importText.trim() || saving} onClick={previewImport}>预览导入</button>
        {report&&<div role="status" className="task-inspect"><b>共 {report.count} 条 · {report.errors.length} 个问题 · 重复候选 {report.duplicates.length} 条</b>
        {!!report.duplicates.length&&<p>可能重复的行（确认后仍将导入） · {report.duplicates.join('、')}</p>}
        {report.errors.map((err,i)=><div key={i}>{err}</div>)}{!report.errors.length&&report.entries.map((t,i)=><div key={i}>{i+1}. {t.text}　{t.dueDate} {t.project}</div>)}
        {saving&&<progress aria-label="正在校验并写入任务"/>}</div>}
        {importPreview && <button type="button" className="button primary" disabled={!importPreview.length || saving}
          onClick={() => void confirmImport()}>确认导入 {importPreview.length} 条</button>}
      </div>
    </section>}

    {reminderDraft && <form id="task-reminder-settings" className="task-reminder-settings" aria-label="到期提醒设置"
      onSubmit={(event) => { event.preventDefault(); void saveReminder(); }}>
      <label className="task-reminder-field">
        <input type="checkbox" checked={reminderDraft.enabled} disabled={busy}
          onChange={(event) => setReminderDraft({ ...reminderDraft, enabled: event.target.checked })} />
        启用到期提醒
      </label>
      <label className="task-reminder-field">
        每日提醒时间
        <input type="time" required value={reminderDraft.time} disabled={busy}
          onChange={(event) => setReminderDraft({ ...reminderDraft, time: event.target.value })} />
      </label>
      <button className="button" type="submit" disabled={busy || notificationBusy}>保存提醒设置</button>
      <p>按本机时间，在 DotMorn One 中显示当前笔记库的到期和逾期任务。</p>
      <label className="task-reminder-field">
        <input type="checkbox" checked={reminderDraft.systemNotification === true}
          disabled={busy || notificationBusy || (!reminderDraft.systemNotification && notificationStatus !== 'ready')}
          onChange={(event) => setReminderDraft({ ...reminderDraft, systemNotification: event.target.checked })} />
        同时发送 Windows 通知
      </label>
      {notificationStatus && notificationStatus !== 'unsupported' &&
        <button className="button" type="button" disabled={busy || notificationBusy}
          onClick={() => void windowsNotificationAction('configure')}>创建或更新通知快捷方式</button>}
      {notificationStatus === 'ready' &&
        <button className="button" type="button" disabled={busy || notificationBusy}
          onClick={() => void windowsNotificationAction('test')}>发送测试通知</button>}
      {notificationStatus === 'needsShortcut' && <p>请先配置当前便携版的开始菜单快捷方式。</p>}
      {notificationStatus === 'unsupported' && <p>请在支持系统通知的 Windows 便携版中使用。</p>}
      {notificationMessage && <p role="status">{notificationMessage}</p>}
    </form>}
    <div className="personal-tasks">
      <label><input type="checkbox" role="switch" aria-label="仅独立任务" checked={onlyInbox} onChange={e=>{restrict(e.target.checked);select([]);chooseView({...view,source:e.target.checked?inboxSource:''})}}/>仅独立任务</label>
      <button className="button" aria-pressed={planned} onClick={()=>{showPlan(!planned);if(!planned)chooseView({filter:'未完成',query:'',project:'',priority:'',source:onlyInbox?inboxSource:''})}}>{planned?'退出今天计划':'计划今天做'}</button>
      <select className="dt-input" aria-label="任务排序" value={order} onChange={e=>sort(e.target.value)}>{['默认','日期','优先级'].map(n=><option key={n}>{n}</option>)}</select>
      <details><summary>个人筛选 · {saved.length}</summary><div className="dt-row">
       <input className="dt-input" maxLength={30} placeholder="筛选名称" value={label} onChange={e=>typeLabel(e.target.value)}/>
       <button className="button" disabled={!label.trim()||saved.some(s=>s.name===label.trim())||saved.length>=24} onClick={()=>{store([{view,order,name:label.trim(),today:planned,inbox:onlyInbox},...saved]);typeLabel('')}}>保存筛选</button>
       {saved.map((t,i)=><span key={i}><button className="button" onClick={()=>{restrict(t.inbox);showPlan(t.today);sort(t.order);chooseView(t.view)}}>{t.name}</button>
        <button className="button" aria-label={'移除筛选 '+t.name} onClick={()=>store(saved.filter((_,j)=>j!==i))}>×</button></span>)}</div></details>
    </div>
    <div className="task-controls" aria-label="任务筛选">
      <div className="task-status-filter segmented" role="group" aria-label="任务状态">
        {taskFilters.map((option) =>
          <button key={option} type="button" aria-pressed={filter === option}
            onClick={() => chooseView({ ...view, filter: option })}>{option}</button>)}
      </div>
      <div className="task-search">
        <Search size={16} aria-hidden="true" />
        <input type="search" aria-label="搜索任务" placeholder="搜索任务" title="按任务内容或笔记路径搜索" maxLength={256}
          value={query} onChange={(event) => chooseView({ ...view, query: event.target.value })} />
      </div>
      <select className="task-source" aria-label="来源笔记" value={source}
        onChange={(event) => chooseView({ ...view, source: event.target.value })}>
        <option value="">全部来源</option>
        <option value={inboxSource}>任务收件箱</option>
        {!onlyInbox&&<option value="notes">笔记待办</option>}
        {source && source !== 'notes' && source !== inboxSource && !sources.includes(source) && <option value={source}>{source}</option>}
        {sources.map((path) => <option value={path} key={path}>{path}</option>)}
      </select>
      <select className="task-source" aria-label="所属项目" value={project} disabled={!projects.length && !project}
        onChange={(event) => chooseView({ ...view, project: event.target.value })}>
        <option value="">全部项目</option>
        {project && !projects.includes(project) && <option value={project}>{project}</option>}
        {projects.map((name) => <option value={name} key={name}>{name}</option>)}
      </select>
      <select className="task-source" aria-label="按优先级筛选" value={priorityFilter}
        onChange={(event) => chooseView({ ...view, priority: event.target.value as TaskView['priority'] })}>
        <option value="">全部优先级</option>
        {Object.entries(priorityLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        <option value="unset">未设置</option>
      </select>
    </div>
    {batch&&<BatchBar root={root} items={results.filter(t=>selected.includes(identity(t)))} visible={results.slice(0,limit)}
      select={select} disabled={saving||busy} finish={finish}/>}
    {index?.skipped ? <p className="task-hint">有 {index.skipped} 篇笔记暂时无法读取。</p> : null}
    {notice && <p className="task-hint" role="status">{notice}</p>}
    {failed && records && <p role="alert">暂时无法刷新，保留上次任务。<button onClick={()=>void reloadRecords()}>重试</button></p>}
    {index?.indexing&&<p role="status">索引尚未完成，任务列表可能不完整。</p>}
    {failed && !records ? <div className="task-empty">
      <p role="alert">无法读取任务列表。</p>
      <button className="button" onClick={() => { setFailed(false); setRecords(null); setRetry((old) => old + 1); }}>重试</button>
    </div> : !records ? <p className="task-empty">正在读取任务列表…</p>
      : kind==='看板'||kind==='月历'?<TaskViews context={context} kind={kind} root={root} today={today} tasks={results} disabled={busy||saving}
        projects={projects} finish={finish} change={change} edit={startEdit} open={open}
        create={day=>{startCreate();setDraft({...emptyDraft,dueDate:day||null});setMoreOptions(true)}}/>
      : !results.length ? <div className="task-empty">
        {canReorder && !inboxTasks.length ? <>
          <Inbox size={30} aria-hidden="true" />
          <p>收件箱还是空的</p>
          <button className="button" type="button" disabled={busy || saving} onClick={startCreate}><Plus size={15} /> 新建第一个任务</button>
        </> : source === 'notes' && !sources.length ? <>
          <FileText size={30} aria-hidden="true" />
          <p>在笔记中输入 <code>- [ ] 待办内容</code>，保存后会显示在这里。</p>
        </> : <p>没有符合当前筛选条件的任务。</p>}
      </div>
      : <div className="task-scroll" ref={scroll} onScroll={(event) => { position.current.scroll = event.currentTarget.scrollTop; }}>
        <TaskPages list items={results.slice(0,limit)}>
          {(task) => {
            const children=childrenOf(task);
            const parent=parentOf(task);
            const {index:inboxIndex,length:siblingCount}=siblingPositions.get(task)??{index:-1,length:0};
            const dropClass = canReorder && dropTarget?.offset === task.offset ? ' task-drop-' + dropTarget.direction : '';
            const canEditNoteTask = !task.inbox && task.editable !== false;
            const id=identity(task);
            return <li key={id} style={{paddingLeft:Math.min(5,task.depth??0)*24}}
              className={`task-row${task.completed ? ' completed' : ''}${dropClass}`}
              onDragOver={canReorder ? (event) => hoverTask(event, task) : undefined}
              onDragLeave={canReorder ? (event) => leaveTask(event, task) : undefined}
              onDrop={canReorder ? (event) => dropTask(event, task) : undefined}>
              {batch&&<input type="checkbox" aria-label={'选择 '+task.text} checked={selected.includes(id)}
                onChange={e=>select(e.target.checked?[...selected,id]:selected.filter(v=>v!==id))}/>}
              {canReorder && task.inbox && <span className="task-drag-handle" title="拖动排序" aria-hidden="true"
                draggable={!busy && !saving} onDragStart={(event) => startDrag(event, task)} onDragEnd={resetDrag}>
                <GripVertical size={16} />
              </span>}
              <input type="checkbox" checked={task.completed} disabled={busy || saving}
                aria-label={task.text + '，' + (task.inbox && !multipleInboxes ? '任务收件箱' : task.path) + '第 ' + task.line + ' 行'}
                onChange={(event) => change(task, event.target.checked)} />
              <div className="task-detail">
                {parent&&!results.includes(parent)&&<small>父任务 · {parent.text}</small>}
                <div className="task-text">{task.text}</div>
                <div className="task-writeback"><small title={task.path}>{task.inbox?'独立任务':'笔记待办'} · 写回 {task.path} 第 {task.line} 行</small>
                 <button className="button" title="仅保存在本机，不修改截止日期" onClick={()=>{const key=keys.get(task)!;updatePlan(plan.includes(key)?plan.filter(p=>p!==key):[...plan,key])}}>{plan.includes(keys.get(task)!)?'移出今天计划':'加入今天计划'}</button></div>
                {children.length>0&&<small>子任务 {children.filter(t=>t.completed).length} / {children.length}</small>}
                {(task.dueDate || task.priority || task.project || task.recurrence) && <div className="task-meta">
                  {task.dueDate && <span className={task.dueDate < today && !task.completed ? 'overdue' : ''}>到期 {task.dueDate}</span>}
                  {task.priority && <span>优先级 {priorityLabels[task.priority]}</span>}
                  {task.project && <span>项目 {task.project}</span>}
                  {task.recurrence && <span>
                    {repeatLabels[task.recurrence.frequency]}重复{task.recurrence.generated && ' · 已生成下次'}
                  </span>}
                </div>}
                <button className="task-origin" type="button" disabled={busy || saving} title={task.path + ':' + task.line}
                  onClick={() => open(task)}>
                  {task.inbox ? <Inbox size={13} aria-hidden="true" /> : <FileText size={13} aria-hidden="true" />}
                  <span>{task.inbox && !multipleInboxes ? '任务收件箱' : task.path} · 第 {task.line} 行</span><ArrowUpRight size={13} aria-hidden="true" />
                </button>
              </div>
              {task.inbox ? <div className="task-row-actions" aria-label="收件箱任务操作">
                {task.parent===undefined && !task.recurrence && <button className="icon-button" title="添加子任务"
                  aria-label={'添加子任务 '+task.text} onClick={()=>{startCreate();setDraft({...emptyDraft,parentTask:{path:task.path,offset:task.offset,revision:task.revision}})}}><Plus size={15}/></button>}
                {canReorder && <>
                  <button className="icon-button" type="button" title="上移任务" aria-label={'上移 ' + task.text}
                    disabled={busy || saving || inboxIndex <= 0}
                    onClick={() => void moveTask(task, { direction: 'up' })}><ArrowUp size={15} /></button>
                  <button className="icon-button" type="button" title="下移任务" aria-label={'下移 ' + task.text}
                    disabled={busy || saving || inboxIndex < 0 || inboxIndex >= siblingCount - 1}
                    onClick={() => void moveTask(task, { direction: 'down' })}><ArrowDown size={15} /></button>
                </>}
                <button className="icon-button" type="button" title="编辑任务" aria-label={'编辑 ' + task.text}
                  disabled={busy || saving} onClick={() => startEdit(task)}><Pencil size={14} /></button>
                <button className="icon-button task-delete" type="button" title="删除任务" aria-label={'删除 ' + task.text}
                  disabled={busy || saving} onClick={() => void deleteTask(task)}><Trash2 size={14} /></button>
              </div> : canEditNoteTask && <div className="task-row-actions" aria-label="笔记任务操作">
                <button className="icon-button" type="button" title="编辑笔记任务（保留原文位置）" aria-label={'编辑 ' + task.text}
                  disabled={busy || saving} onClick={() => startEdit(task)}><Pencil size={14} /></button>
              </div>}
            </li>;
          }}
        </TaskPages>
        {results.length > limit &&
          <button className="button task-more" onClick={() => { position.current.limit = limit + pageSize; setLimit(limit + pageSize); }}>
            加载更多（已显示 {limit} 项，共 {results.length} 项）
          </button>}
      </div>}

    </>}
    {form && <div className="task-dialog-backdrop" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) closeForm();
    }}>
      <form className="task-dialog" role="dialog" aria-modal="true" aria-labelledby="task-dialog-title"
        onSubmit={(event) => { event.preventDefault(); void saveForm(); }}>
        <header className="task-dialog-header">
          <h2 id="task-dialog-title">{form.kind === 'edit' ? (form.task.inbox ? '编辑任务' : '编辑笔记任务') : draft.parentTask?'添加子任务':'新建任务'}</h2>
          <button className="icon-button" type="button" aria-label="关闭" disabled={saving || busy} onClick={closeForm}><X size={16} /></button>
        </header>
        <label className="task-form-field">
          {awaitingFocus && <span role="status" data-quick-add-focus="">窗口尚未获得焦点，点击输入框继续录入。</span>}
          <span>任务内容 <b aria-hidden="true">*</b></span>
          <input ref={textInput} type="text" maxLength={500} value={draft.text} readOnly={saving || busy}
            placeholder="输入任务内容，按 Enter 保存"
            onChange={(event) => setDraft((old) => ({ ...old, text: event.target.value }))}
            onKeyDown={(event) => { if (event.key === 'Escape') { event.preventDefault(); closeForm(); } }} />
        </label>
        {form.kind==='new'&&<div className="task-quick-hint"><small>例如　准备上线 2027-06-01 #发布 !高</small>
        {quick&&<button className="button" type="button" onClick={()=>{undo(draft);setDraft(quick);setMoreOptions(true)}}>应用识别 · {quick.dueDate} {quick.project} {quick.priority&&priorityLabels[quick.priority]}</button>}
        {!quick&&/\d{1,2}[/月]\d{1,2}/.test(draft.text)&&<small>日期不明确，保留原文</small>}
        {previous&&<button type="button" className="button" onClick={()=>{setDraft(previous);undo(undefined)}}>撤回识别</button>}</div>}
        <button className="task-options-toggle" type="button" aria-expanded={moreOptions} disabled={saving || busy}
          onClick={() => setMoreOptions((old) => !old)}>{moreOptions ? '收起选项　⌃' : '更多选项　⌄'}</button>
        {moreOptions && <div className="task-form-options">
          <label className="task-form-field"><span>截止日期</span>
            <input type="date" value={draft.dueDate ?? ''} readOnly={saving || busy} onChange={(event) =>
              setDraft((old) => ({ ...old, dueDate: event.target.value || null }))} />
          </label>
          <label className="task-form-field"><span>重复频率</span>
            <select aria-label="重复频率" value={draft.repeat ?? ''}
              disabled={saving||busy||!!draft.parentTask||(form.kind==='edit'&&(!!form.task.recurrence?.generated || !!form.task.parent || !!childrenOf(form.task).length))}
              onChange={(event) => setDraft((old) => ({ ...old, repeat: (event.target.value || null) as TaskRepeat | null }))}>
              <option value="">不重复</option>
              {Object.entries(repeatLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
            {form.kind === 'edit' && form.task.recurrence?.generated && <span>请在下次任务中调整重复规则。</span>}
          </label>
          <label className="task-form-field"><span>优先级</span>
            <select value={draft.priority ?? ''} disabled={saving || busy} onChange={(event) => setDraft((old) => ({
              ...old, priority: (event.target.value || null) as TaskPriority | null,
            }))}>
              <option value="">未设置</option>
              {Object.entries(priorityLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label className="task-form-field"><span>项目</span>
            <input type="text" maxLength={80} value={draft.project ?? ''} readOnly={saving || busy} placeholder="输入项目标记"
              onChange={(event) => setDraft((old) => ({ ...old, project: event.target.value || null }))} />
          </label>
        </div>}
        <p className="task-dialog-note">
          {form.kind === 'edit' && !form.task.inbox
            ? `原位保存到 ${form.task.path} 第 ${form.task.line} 行，保留原有缩进与列表符号`
            : '保存到任务收件箱 Markdown · 同步方式由当前笔记库设置决定'}
        </p>
        {notice && <p className="task-dialog-error" role="alert">{notice}</p>}
        {!notice && !saving && form.kind === 'new' && form.continued &&
          <p className="task-dialog-note" role="status">已保存，可以继续录入。</p>}
        <footer className="task-dialog-footer">
          <button className="button" type="button" disabled={saving || busy} onClick={closeForm}>取消</button>
          {form.kind === 'new' && <button className="button" type="button" disabled={saving || busy}
            onClick={() => void saveForm(true)}>保存并继续</button>}
          <button className="button task-create" type="submit" disabled={saving || busy}>{saving ? '正在保存…' : '保存任务'}</button>
        </footer>
      </form>
    </div>}
  </section>;
}
