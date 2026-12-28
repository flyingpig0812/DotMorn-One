//! Shared application services. No GUI dependencies; the same services run in the stdio server.
pub use dotmorn_vault as vault;
mod indexing;
mod knowledge;
pub mod mcp;
pub mod mobile;
pub mod profiles;
pub mod reminders;
mod tasks;
pub mod workspace;
use anyhow::{anyhow, bail, ensure, Context, Result};
use serde::{de::DeserializeOwned, Deserialize};
use serde_json::{json, Value as V};
use std::{
    fs,
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
};

pub type Notify = Arc<dyn Fn(&str, Vec<V>) + Send + Sync>;
#[derive(Deserialize, Debug)]
#[serde(deny_unknown_fields)]
pub struct Request {
    pub op: String,
    #[serde(default)]
    pub args: Vec<V>,
}
impl Request {
    pub fn value(&self, i: usize) -> &V {
        self.args.get(i).unwrap_or(&V::Null)
    }
    pub fn string(&self, i: usize) -> Result<&str> {
        self.value(i).as_str().context("缺少文本参数")
    }
    pub fn decode<T: DeserializeOwned>(&self, i: usize) -> Result<T> {
        serde_json::from_value(self.value(i).clone()).context("无效的请求参数")
    }
}
pub struct Engine {
    pub profile: PathBuf,
    workspace: workspace::Workspace,
    pub notify: Notify,
    preferences: Mutex<()>,
}
impl Engine {
    pub fn new(profile: &Path, notify: Notify) -> Result<Self> {
        fs::create_dir_all(profile)?;
        let profile = dunce::canonicalize(profile)?;
        ensure!(
            profile.parent().is_some(),
            "不能将磁盘根目录作为应用数据目录"
        );
        Ok(Self {
            profile,
            notify,
            workspace: Default::default(),
            preferences: Mutex::new(()),
        })
    }
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    pub fn clone_vault(&self, path: &Path, remote: &str) -> Result<V> {
        let path = dunce::canonicalize(path)?;
        if let Ok(s) = self.session() {
            ensure!(
                !path.starts_with(&s.vault.root),
                "请选择当前笔记库外的独立空目录。"
            )
        }
        dotmorn_sync::git::clone_into(&path, &self.profile, remote)?;
        self.open(&path)
    }
    pub fn preference(&self, file: &str, default: V) -> Result<V> {
        self.check_pref(file)?;
        match fs::read(self.profile.join(file)) {
            Ok(bytes) => serde_json::from_slice(&bytes).context("配置损坏，原文已保留"),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(default),
            Err(e) => Err(e.into()),
        }
    }
    fn check_pref(&self, file: &str) -> Result<()> {
        ensure!(
            file.ends_with(".json") && !file.contains(['/', '\\', ':']) && !file.starts_with('.'),
            "配置路径错误"
        );
        let p = self.profile.join(file);
        if let Ok(meta) = fs::symlink_metadata(p) {
            ensure!(meta.is_file(), "配置文件无效")
        }
        Ok(())
    }
    pub fn configure(&self, file: &str, value: &V) -> Result<V> {
        self.check_pref(file)?;
        let _guard = self
            .preferences
            .lock()
            .map_err(|_| anyhow!("设置写入失败"))?;
        vault::atomic_json(&self.profile.join(file), value)?;
        Ok(value.clone())
    }
    pub fn execute(&self, domain: &str, r: &Request) -> Result<V> {
        let a = r.value(0);
        match (domain,r.op.as_str()) {
            ("appearance","get")=>{let v=self.preference("appearance.json",json!("dark"))?;Ok(v.get("theme").cloned().unwrap_or(v))},
            ("appearance","set")=>{
                ensure!(matches!(r.string(0)?,"dark"|"light"|"lavender"),"无效主题");
                self.configure("appearance.json",&json!({"theme":a}))
            }
            ("drafts","settings")=>self.preference("save-settings.json",json!({"automatic":true,"seconds":3,"protect":true,"prompt":true,"showStatus":true})),
            ("drafts","configure")=>{
                ensure!([1,3,5,10,30].contains(&a["seconds"].as_u64().unwrap_or(0))&&["automatic","protect","prompt","showStatus"].iter().all(|k|a[*k].is_boolean()),"保存设置有误");
                self.configure("save-settings.json",a)
            }
            ("files","catalog"|"scan-broken-links"|"fix-broken-links")|("work","replace")=>{
                let s=self.session()?;s.authorize(r.string(0)?)?;
                let v=&s.vault;let check=||s.check();
                if r.op=="catalog"{return v.catalog(r.value(1)==true,check)}
                if r.op=="scan-broken-links"{return v.links(None,check)}
                let _guard=s.writing()?;
                let result=if r.op=="replace"{v.replace_set(r.value(1),r.decode(2)?,check)?}
                    else{v.links(Some((r.string(1)?,r.value(2).as_array().context("无效断链操作")?)),check)?};
                if r.op!="replace"||matches!(r.value(1)["kind"].as_str(),Some("apply"|"undo")){
                    s.jobs.changed(vec![],true);(self.notify)("sync:saved",vec![json!(v.root)]);
                }
                Ok(result)
            }
            ("knowledge","statistics")=>{
                let s=self.session()?;s.authorize(r.string(0)?)?;
                let files=s.jobs.catalog.all().into_iter().filter(|d|!d.facts.tasks.is_empty()).map(|d|dotmorn_storage::statistics::Snapshot{
                    file:d.path.clone(),inbox:d.facts.inbox,tasks:d.facts.tasks.iter().map(dotmorn_storage::statistics::fact).collect()
                }).collect::<Vec<_>>();
                s.statistics.report(r.value(1),&files)
            }
            ("knowledge","tasks"|"tasks-page"|"set-task"|"create-inbox-task"|"edit-inbox-task"|"edit-task"|"move-inbox-task"|"delete-inbox-task"|"import-inbox-tasks"|"clear-inbox-completed")|("work","batchTasks")=>self.task_request(r),
            ("library",_)|("knowledge","state"|"search")|("work","indexPrefs"|"clearIndex"|"query"|"orphanCaches")=>self.indexing(domain,r),
            ("properties",_)|("knowledge","backlinks"|"graph"|"properties"|"snapshot"|"snapshot-batch"|"commit")|("base","snapshot"|"commit")=>self.knowledge(domain,r),
            ("vault"|"drafts"|"work"|"files"|"layout"|"base",_)=>self.work(domain,r),
            ("mcp","editing")=>{
                let s=self.session()?;s.authorize(r.string(0)?)?;
                let paths:Vec<String>=r.decode(1)?;
                ensure!(paths.len()<=4096,"同时编辑的文件过多");
                for p in &paths { for part in p.split('/') {vault::segment(part)?;} }
                let _guard=s.writing()?;
                vault::atomic_json(&vault::checked_dir(&self.profile,"MCP")?.join("editing.json"),
                    &json!({"pid":std::process::id(),"root":s.vault.root,"paths":paths}))?;
                Ok(V::Null)
            }
            ("tray","get")=>self.preference("tray.json",json!({"startup":false,"quiet":false,"enabled":false,"close":false,"minimize":false,"counts":true,"status":true,"reminders":true,"sync":true,"confirm":false})),
            ("tray","set")=>self.configure("tray.json",a),
            ("tray","status")=>Ok(V::Null),
            #[cfg(not(any(target_os="android",target_os="ios")))]
            ("git",_)=>{
                let s=self.session()?;
                if !matches!(r.op.as_str(),"act"|"state"|"diff"){s.authorize(r.string(0)?)?;}
                let result=s.sync()?.git(&r.op,&r.args);
                if s.check().is_ok()&&(r.op=="resolve-conflict"||r.op=="act"&&matches!(r.value(0).as_str(),Some("pull"|"sync"))){
                    s.jobs.changed(vec![],true);
                }
                result
            }
            ("sync","run")=>{
                let s=self.session()?;s.authorize(r.string(0)?)?;
                let reply=s.sync()?.request(r.value(1));
                if reply["changed"]==true&&s.check().is_ok(){s.jobs.changed(vec![],true)}
                Ok(reply)
            }
            ("network","save")=>{
                let prefs:dotmorn_sync::network::Network=r.decode(0)?;
                self.configure("network.json",&json!(prefs.checked()?))?;
                Ok(V::Null)
            }
            ("network","get")=>self.preference("network.json",json!({"mode":"auto","bypassLocal":true,"proxy":""})),
            ("task-quick-add","get")=>Ok(json!({"settings":self.preference("quick-add.json",json!({"enabled":false,"accelerator":"Ctrl+Shift+Space"}))?,"active":false,"error":null})),
            _=>bail!("当前平台暂不支持该操作（{domain}/{}）",r.op),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn preferences_round_trip() {
        let tmp = tempfile::tempdir().unwrap();
        let engine = || Engine::new(tmp.path(), Arc::new(|_, _| {})).unwrap();
        let mut r = Request {
            op: "set".into(),
            args: vec![json!("lavender")],
        };
        engine().execute("appearance", &r).unwrap();
        r.op = "get".into();
        assert_eq!(engine().execute("appearance", &r).unwrap(), "lavender");
        assert!(engine().configure("../bad.json", &V::Null).is_err());
    }
}
