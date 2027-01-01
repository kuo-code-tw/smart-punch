'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'..');
const src=fs.readFileSync(path.join(root,'MainForm.cs'),'utf8');
const release=fs.readFileSync(path.join(root,'ReleaseUpdater.cs'),'utf8');
const updater=fs.readFileSync(path.join(root,'Updater.cs'),'utf8');
assert.match(src,/ToolStripMenuItem\("檢查79號碼頭電腦版更新"/);
assert.match(src,/a=>a=="--port79-verify-attendance-inline"/,'native test flag remains explicit');
assert.match(src,/if\(!inlineSmoke\)_=CheckUpdates\(false\)/,
 'normal Windows startup still checks automatically; only the test isolated');
assert.match(src,/ATTENDANCE INLINE CHECK: startup auto update deferred/,
 'verification mode records why it did not restart during an embedded iframe test');
assert.match(src,/await ProbeAttendanceInlineChannel\(\)/,
 'same-origin attendance iframe handshake must still run and cannot be skipped');

assert.match(src,/private bool manualUpdateQueued=false;/);
assert.match(src,/if\(updateBusy\)\s*\{\s*if\(manual&&!updateAccepted&&!updateDeclined&&!updatePromptOpen\)/,
 'Manual click during automatic check must be queued and acknowledged');
assert.match(src,/manualUpdateQueued=true/);
assert.match(src,/BeginInvoke\(new Action\(\(\)=>\{if\(!exit\) _=CheckUpdates\(true\);\}\)\)/,
 'Queued manual action must actually run after background work');
assert.doesNotMatch(src,/checkUpdatesMenu\.Enabled=false/,
 'Do not disable tray item and silently discard operator clicks');
assert.match(src,/private void UpdateStatus\(string message,bool visible=false\)/);
assert.match(src,/updateProgressWindow=new Form[\s\S]*StartPosition=FormStartPosition.CenterParent/);
assert.match(src,/updateProgressWindow.Show\(this\)/,'Checking/downloading uses a centered owned native window');
assert.match(src,/updateProgressBar.Style=ProgressBarStyle.Continuous/);
assert.match(src,/100L\*completed\/total/,'Progress comes from actual completed units');
assert.match(src,/updateProgressBar.Style=ProgressBarStyle.Marquee/,'Unknown durations do not fabricate percentages');
assert.doesNotMatch(src,/updateNotice|updateAvailableBadge/,'No update notifications in the top-right overlay');
assert.match(src,/MessageBoxButtons\.YesNo/,
 'Synchronizing or unsaved work requires explicit operator choice before restart');
assert.match(src,/MessageBoxDefaultButton\.Button2/,
 'Default must protect active data downloads');
assert.match(src,/if\(\(shell!=null\|\|websitePending\)&&!restartSafe\)/);
assert.match(src,/if\(answer==DialogResult\.Yes\)\{restartSafe=true;ShowUpdateProgress\(\);\}/);
assert.match(src,/if\(shell!=null\)\{[\s\S]*?await ReleaseUpdater\.LaunchAsync\(shell,root,Process\.GetCurrentProcess\(\)\.Id\);[\s\S]*?ExitApp\(\)/);
assert.match(src,/if\(websitePending\)\{[\s\S]*?exit=true;Application\.Restart\(\);Close\(\)/);
assert.match(src,/if\(manual\|\|updateAccepted\)MessageBox\.Show\(this,[\s\S]*?"79號碼頭電腦版｜已是最新版"/);
assert.match(src,/if\(manual\|\|updateAccepted\)MessageBox\.Show\(this,[\s\S]*?"79號碼頭電腦版｜更新未完成"/);
assert.match(src,/log/i);
assert.match(release,/UPDATER_READY|runner-ready-/);
assert.match(updater,/baseBundleVersion/);
assert.doesNotMatch(src,/Directory\.Delete\(DataRoot/,'Never delete user cache on update');
assert.match(src,/checkUpdatesMenu\.Text=available\?"有79號碼頭電腦版更新｜點此更新":"檢查79號碼頭電腦版更新"/);
assert.match(src,/if\(shell!=null\|\|websitePending\)SetUpdateAvailable\(true\);\s*else if\(siteFailure==null&&shellFailure==null\)SetUpdateAvailable\(false\);/);
assert.match(src,/dialog.ShowDialog\(this\)==DialogResult.OK/,'Every update requires an affirmative operator click');
assert.match(src,/Text="立即更新",DialogResult=DialogResult.OK/);
assert.match(src,/Text="稍後再說",DialogResult=DialogResult.Cancel/);
assert.match(src,/if\(\(shell!=null\|\|websitePending\)&&\(!updateAccepted\|\|exit\)\)return/,'No unattended restart');
assert.match(src,/if\(!manual&&DateTime.Now<updateDeferredUntil\)return/,'Postponed update is not repeatedly prompted');
assert.match(src,/if\(websitePending&&!ConfirmUpdate\(\)\)return/,'Staged site update still needs explicit consent');
assert.match(src,/if\(stagedSite<0\|\|updateDeclined\)return/);
assert.match(src,/if\(updateDeclined\)return/);
assert.match(updater,/if\(confirm!=null&&!confirm\(\)\)return -1/);
assert(updater.indexOf('if(confirm!=null&&!confirm())return -1')<updater.indexOf('client.GetByteArrayAsync(url)'), 'Website files download only after the choice');
assert.match(updater,/progress\?\.Invoke\("下載並校驗網站程式",i\+1,changed.Length\)/);
assert(release.indexOf('if(!sameBundle&&confirm!=null&&!confirm())return null')<release.indexOf('client.GetAsync(url,HttpCompletionOption.ResponseHeadersRead'), 'A new Windows ZIP downloads only after the choice');
assert.match(release,/progress\?\.Invoke\("下載電腦版更新包",\(int\)memory.Length,\(int\)asset.size\)/);
assert.match(release,/if\(sameBundle&&confirm!=null&&!confirm\(\)\)return null/,'Repair of same-version executable also requires consent');
assert.match(release,/bytes.LongLength!=asset.size\|\|Sha256\(bytes\)!=digest/,'Do not relax the verified digest');
const helper=fs.readFileSync(path.join(root,'NativeUpdater','Program.cs'),'utf8');
assert.match(helper,/if\(TestOnly\)return;[\s\S]*ProgressWindow=new Form/);
assert.match(helper,/ReportProgress\("安裝新版程式",\+\+applied,all.Length\)/);
assert.match(helper,/ReportProgress\("重新開啟系統並核對主視窗",0,0\)/);
assert.match(helper,/WINDOW_VISIBLE_CONFIRMED/);

const trayStart=src.indexOf('var menu=new ContextMenuStrip();');
const trayEnd=src.indexOf('tray.ContextMenuStrip=menu;',trayStart);
assert(trayStart>=0&&trayEnd>trayStart,'System tray menu exists');
const trayMenu=src.slice(trayStart,trayEnd);
assert.doesNotMatch(trayMenu,/menu\.Items\.Add\(systemUpdateStatusMenu\)/,
 'Hide duplicate, disabled updater status row');
assert.doesNotMatch(trayMenu,/menu\.Items\.Add\(cacheStatusMenu\)/,
 'Hide duplicate, disabled sync status row');
assert.doesNotMatch(trayMenu,/目前程式版本：/,
 'Hide disabled version row; the running version remains in title and tray tooltip');
assert.match(trayMenu,/menu\.Items\.Add\("開啟系統"/);
assert.match(trayMenu,/menu\.Items\.Add\("縮小到系統匣"/);
assert.match(trayMenu,/menu\.Items\.Add\(checkUpdatesMenu\)/);
assert.match(trayMenu,/menu\.Items\.Add\(syncDataMenu\)/);
assert.match(trayMenu,/menu\.Items\.Add\("開啟本機資料夾"/);
assert.match(trayMenu,/menu\.Items\.Add\("開啟目前程式資料夾"/);
assert.match(trayMenu,/menu\.Items\.Add\("關閉程式"/);
assert.match(src,/systemUpdateStatusMenu\.Text=/,
 'Status handling still works internally; only the duplicate menu text was removed');
assert.match(src,/cacheStatusMenu\.Text=/,
 'Sync progress remains available in the original status UI');
console.log('PASS centered consent, measured download/install progress, deferred update, safe synchronization prompt, verified restart and explicit no-op/failure');
