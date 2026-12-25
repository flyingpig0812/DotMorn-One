import {app,BrowserWindow,Tray,nativeImage,screen,ipcMain,dialog,Notification} from 'electron';
import path from 'node:path';
import {readFileSync,writeFileSync,renameSync} from 'node:fs';
import {trayCommands,trayOptions,type TrayOptions,type TrayStatus,type TrayModel,type TrayCommand} from '../shared/tray.ts';
import {loginEnabled,registerLogin} from './startup.ts';

export class DesktopTray {
  updateVersion?:string;
  private icon?:Tray;
  private menu?:BrowserWindow;
  private click?:ReturnType<typeof setTimeout>;
  private hiddenPanes = new Set<BrowserWindow>();
  private file=path.join(app.getPath('userData'),'tray.json');
  private notified=false;
  private showing=false;
  private status?:TrayStatus;
  private signature='';
  private opts:TrayOptions;
  private confirming=false;
  private shownRoot?:string;
  constructor(private main:BrowserWindow, private image:string,
    private panes:()=>BrowserWindow[], private context:()=>{root:string;theme:TrayModel['theme'];counts:TrayModel['counts']},
    private exit:()=>void) {
    let data;
    try {data=JSON.parse(readFileSync(this.file,'utf8'))} catch {}
    this.notified=data?.notified===true;
    this.opts=trayOptions(data);
    this.opts.startup=loginEnabled();
    if(process.platform!=='win32')this.opts=trayOptions({enabled:false});
    if(this.opts.enabled&&!this.create())this.opts=trayOptions({...this.opts,enabled:false});
    ipcMain.on('tray:choose',(e,cmd:TrayCommand)=>{
      if(!this.menu||e.sender!==this.menu.webContents||e.senderFrame!==e.sender.mainFrame||!this.showing)return;
      this.dismiss();
      if(!trayCommands.includes(cmd))return;
      if(cmd==='quit'){this.quit();return}
      this.restore();
      if(cmd==='open')return;
      if(cmd!=='settings'&&cmd!=='update'&&(!this.shownRoot||this.context().root!==this.shownRoot))return;
      this.main.webContents.send('tray:action',cmd);
    });
    this.main.on('minimize',()=>{if(this.opts.minimize&&this.icon)this.hide()});
    this.main.on('show',()=>this.background());
    this.main.on('hide',()=>this.background());
    this.main.once('closed',()=>this.destroy());
    app.once('will-quit',()=>this.destroy());
  }
  get options(){return {...this.opts,startup:loginEnabled()}}
  get quiet(){return !!this.icon&&this.opts.quiet&&(process.argv.includes('--dotmorn-one-login')||process.argv.includes('--dottask-login'))}
  get reminders(){return this.opts.reminders||this.main.isVisible()}
  get closeToTray(){return !!this.icon&&this.opts.close}
  private persist(opts:TrayOptions){
    writeFileSync(this.file+'.tmp',JSON.stringify({...opts,notified:this.notified}));
    renameSync(this.file+'.tmp',this.file);
  }
  configure(raw:unknown){
    const next=trayOptions(raw),old=this.options;
    if(next.enabled&&!this.create())throw Error('无法创建系统托盘图标，请检查系统设置。');
    try {
      if(old.startup!==next.startup)registerLogin(next.startup);
      this.persist(next);
    } catch(error) {
      if(!old.enabled)this.destroy();
      if(old.startup!==loginEnabled())registerLogin(old.startup);
      throw error;
    }
    this.opts=next;
    if(!next.enabled){if(!this.main.isVisible())this.restore();this.destroy()}
    this.background();this.refresh();
  }
  private background(){
    if(!this.main.isDestroyed())this.main.webContents.send('tray:background',this.main.isVisible()||this.opts.sync);
  }
  private create(){
    if(this.icon)return true;
    try {
      const image=nativeImage.createFromPath(this.image);
      if(image.isEmpty())return false;
      const multi=nativeImage.createEmpty();
      for(const width of [16,20,24,32,48])multi.addRepresentation({scaleFactor:width/16,buffer:image.resize({width,height:width,quality:'best'}).toPNG()});
      const tray=this.icon=new Tray(multi);
      tray.setToolTip('DotMorn One');
      tray.on('click',()=>{
        clearTimeout(this.click);
        this.click=setTimeout(()=>{
          if(this.main.isDestroyed())return;
          if(this.main.isVisible()&&this.main.isFocused()&&!this.main.isMinimized())this.hide();
          else this.restore();
        },280);
      });
      tray.on('double-click',()=>{clearTimeout(this.click);this.restore()});
      tray.on('right-click',()=>{clearTimeout(this.click);this.toggleMenu()});
      return true;
    }catch{this.destroy();return false}
  }
  restore(){
    if(this.main.isDestroyed())return;
    this.dismiss();
    if(this.main.isMinimized())this.main.restore();
    this.main.show();
    for(const child of this.hiddenPanes)if(!child.isDestroyed())child.showInactive();
    this.hiddenPanes.clear();
    this.main.focus();
  }
  hide(){
    if(!this.icon||this.main.isDestroyed())return;
    this.dismiss();
    for(const child of this.panes())if(!child.isDestroyed()&&child.isVisible()){
      this.hiddenPanes.add(child);child.hide();
    }
    this.main.hide();
    if(!this.notified){
      this.notified=true;
      try {
        this.persist(this.opts);
        if(Notification.isSupported())new Notification({title:'DotMorn One 正在后台运行',body:'从系统托盘重新打开或完全退出。',silent:true}).show();
      } catch {}
    }
  }
  quit(){
    if(this.confirming||this.main.isDestroyed())return;
    this.restore();
    this.confirming=true;
    try {
      if(this.opts.confirm&&dialog.showMessageBoxSync(this.main,{type:'question',message:'确定完全退出 DotMorn One？',detail:'退出后将停止后台提醒和同步。',buttons:['退出','取消'],defaultId:1,cancelId:1})!==0)return;
      this.exit();
    } finally {this.confirming=false}
  }
  update(status:TrayStatus){this.status=status;this.refresh()}
  refresh(){
    if(!this.icon)return;
    const {root,theme,counts}=this.context();
    const s=this.status?.root===root?this.status:undefined;
    const name=root?path.basename(root)||root:'';
    const model:TrayModel={updateVersion:this.updateVersion,name,theme,counts:this.opts.counts&&root?counts:undefined,
      caption:this.opts.status?(s?.caption||''):'',canSync:!!s?.canSync,conflict:!!s?.conflict,
      font:s?.font||'',scale:s?.scale||1,accent:s?.accent||''};
    const tip=['DotMorn One',name?name.slice(0,38):'未打开笔记库',model.counts?'今日待办 '+model.counts.dueToday+' 项 · 逾期 '+model.counts.overdue+' 项':'',model.caption].filter(Boolean).join('\n');
    if(this.signature!==tip){this.icon.setToolTip(tip);this.signature=tip}
    if(this.showing&&this.menu&&!this.menu.isDestroyed()){
      this.shownRoot=root;
      this.menu.webContents.send('tray:model',model);
    }
  }
  private dismiss(){this.showing=false;this.menu?.hide()}
  private toggleMenu(){
    if(this.showing){this.dismiss();return}
    this.showing=true;
    if(!this.menu){
      const menu=this.menu=new BrowserWindow({width:280,height:480,frame:false,show:false,transparent:true,
        resizable:false,skipTaskbar:true,alwaysOnTop:true,hasShadow:false,fullscreenable:false,
        webPreferences:{preload:path.join(__dirname,'tray-preload.cjs'),sandbox:true,contextIsolation:true,nodeIntegration:false}});
      menu.webContents.setWindowOpenHandler(()=>({action:'deny'}));
      menu.webContents.on('will-navigate',e=>e.preventDefault());
      menu.on('blur',()=>this.dismiss());
      menu.once('closed',()=>{if(this.menu===menu){this.menu=undefined;this.showing=false}});
      menu.webContents.on('render-process-gone',()=>{menu.destroy();this.restore()});
      menu.webContents.ipc.on('tray:size',(_e,height:number)=>{
        if(!this.showing||!this.icon||menu.isDestroyed()||!Number.isFinite(height))return;
        const b=this.icon.getBounds(),point=b.width?{x:b.x+b.width,y:b.y}:screen.getCursorScreenPoint();
        const a=screen.getDisplayNearestPoint(point).workArea;
        const w=Math.min(280,a.width),h=Math.min(Math.ceil(height)+20,a.height);
        const x=Math.max(a.x,Math.min(point.x-w+10,a.x+a.width-w));
        const y=Math.max(a.y,Math.min(point.y-h>=a.y?point.y-h:point.y+b.height,a.y+a.height-h));
        menu.setBounds({x,y,width:w,height:h});
        if(!menu.isVisible()){menu.show();menu.focus()}
      });
      void menu.loadFile(path.join(__dirname,'..','index.html'),{hash:'tray'}).then(()=>this.refresh()).catch(()=>{menu.destroy();this.restore()});
    } else this.refresh();
  }
  destroy(){
    clearTimeout(this.click);this.showing=false;this.signature='';
    this.menu?.destroy();this.menu=undefined;
    this.icon?.destroy();this.icon=undefined;
  }
}
