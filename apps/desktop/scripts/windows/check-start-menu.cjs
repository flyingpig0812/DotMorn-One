const { app, shell } = require('electron');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');

// Use the same Unicode shortcut reader as the app, including on English runners.
app.whenReady().then(() => {
  const [shortcut, dir, mode] = process.argv.slice(2);
  const link = shell.readShortcutLink(shortcut);
  const target = path.join(dir, 'DotTask.exe');
  const icon = path.join(dir, 'resources/app/dist/desktop/dottask.ico');
  if (process.env.DOTTASK_LINK_REPORT) fs.writeFileSync(process.env.DOTTASK_LINK_REPORT,
    JSON.stringify({mode, dir, target:link.target, icon:link.icon, index:link.iconIndex, id:link.appUserModelId}));
  const canonical = file => fs.realpathSync.native(file).toLowerCase();
  assert.equal(canonical(link.target), canonical(target), 'Start menu launch target');
  assert.equal(link.appUserModelId, 'MyNode.Personal.Notes', 'Start menu application identity');
  if (mode === 'legacy') {
    assert.ok(shell.writeShortcutLink(shortcut, 'update', { target, icon: target, iconIndex: 0 }));
    assert.equal(canonical(shell.readShortcutLink(shortcut).icon), canonical(target));
  } else {
    assert.equal(canonical(link.icon), canonical(icon), 'Start menu icon file');
    assert.equal(link.iconIndex, 0, 'Start menu icon index');
  }
  app.exit(0);
}).catch(error => {
  if (process.env.DOTTASK_LINK_REPORT) fs.appendFileSync(process.env.DOTTASK_LINK_REPORT, '\n'+error.stack);
  console.error(error);
  app.exit(1);
});
