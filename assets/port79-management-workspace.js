/* PORT79 | Configurable same-origin system tabs. Browser preference only. */
(function(){
'use strict';
if(window.P79SystemNavigation)return;
const KEY='port79_system_new_tab_v1';
const source=document.currentScript?.src||new URL('assets/port79-management-workspace.js',location.href).href;
const root=new URL('../',source);
const modules=new Set(['','attendance/','schedule/','leave/','hr/','work-hours/','aqc-efficiency/','history-data/','settings/','yard-dashboard/']);
const authKeys=['port79_user_session','port79_user_token','port79_admin_token','port79_gc_token','port79_gc_superadmin_token','admin_session','aqc_admin_logged_in','aqc_admin_id','aqc_admin_role','aqc_admin_name','aqc_admin_active_tab','port79_sso_verified','port79_home_emp_id','port79_leave_emp_id','port79_entry_mode','port79_gas_url','p79_workhours_permission','port79_attendance_return_mode','port79_idle_last_activity_v1','port79_idle_login_fingerprint_v1'];
function enabled(){try{return localStorage.getItem(KEY)!=='0';}catch(_){return true;}}
function systemPath(url){
 if(url.origin!==root.origin||!url.pathname.startsWith(root.pathname))return null;
 const path=url.pathname.slice(root.pathname.length).replace(/index\.html$/i,'');
 return modules.has(path)?path:null;
}
function nativeDesktop(){return location.origin==='https://port79assets.example'&&typeof window.chrome?.webview?.postMessage==='function';}
function open(href){
 if(!enabled()||nativeDesktop())return false;
 let url,current;try{url=new URL(href,location.href);current=new URL(location.href);}catch(_){return false;}
 const target=systemPath(url),from=systemPath(current);
 if(target===null||from===null||target===from||url.searchParams.has('logout'))return false;
 let child;
 try{
  // about:blank inherits this trusted same-origin context. Keep only existing
  // login/entry metadata; never duplicate unsaved report queues or edit locks.
  child=window.open('about:blank','_blank');
  if(!child)throw Error('popup blocked');
  const keep=authKeys.map(k=>[k,sessionStorage.getItem(k)]).filter(([,v])=>v!==null);
  child.sessionStorage.clear();
  keep.forEach(([k,v])=>child.sessionStorage.setItem(k,v));
  child.opener=null;
  child.location.replace(url.href);
 }catch(_){
  try{child?.close();}catch(e){}
  alert('瀏覽器未能開啟新分頁，請允許彈出視窗後再試；原頁面保留。');
 }
 return true;
}
window.P79SystemNavigation=Object.freeze({key:KEY,enabled,open});
document.addEventListener('click',event=>{
 // The homepage cards/sidebar retain their existing permission and SSO
 // launch handlers. Only intercept actual system links in subpages.
 if(systemPath(new URL(location.href))===''||event.defaultPrevented||event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
 const anchor=event.target?.closest?.('#p79SevenNav a[href], .main-nav a[data-nav][href], .nav a[href], a[href="../leave/"]');
 if(!anchor||anchor.hasAttribute('download')||anchor.target==='_blank'||anchor.dataset.p79SystemLogout==='1')return;
 if(open(anchor.href)){event.preventDefault();event.stopImmediatePropagation();}
},true);
})();
/* PORT79 IDLE-LOGOUT SHARED LOADER 2026-11-11 */
(function(){
 if(document.currentScript?.dataset.p79NavigationOnly==='1'||window.__port79IdleTimeoutLoader)return;
 window.__port79IdleTimeoutLoader=true;
 const source=document.currentScript?.src||new URL('assets/port79-management-workspace.js',location.href).href;
 const s=document.createElement('script');
 s.src=new URL('port79-session-timeout.js?v=20261115-shared-user-activity-v3&read=20261125-fast-config-v1',source).href;
 s.async=true;
 s.onerror=()=>{console.error('登入逾時控制元件載入失敗');};
 document.head.appendChild(s);
})();
/* Presentation only: reuse existing navigation, permissions, actions and DOM nodes. */
(function(){
'use strict';
if(document.currentScript?.dataset.p79NavigationOnly==='1')return;
const d=document,home=!d.body.dataset.p79System;
const paths={attendance:'attendance/',schedule:'schedule/',leave:'leave/',hr:'hr/',workhours:'work-hours/',efficiency:'aqc-efficiency/',history:'history-data/',settings:'settings/'};
const meta={home:['首頁','整合人力、考勤、排班與船舶作業，讓每一天的管理更順暢。'],attendance:['考勤管理','查詢出勤紀錄、核對異常與補卡，掌握每日出勤狀況。'],schedule:['排班管理','依月份、單位與組別查看班表，安排班別與人力。'],leave:['請假管理','請假申請、審核與可休天數，集中管理。'],hr:['人資管理','維護員工主檔、組織資料與系統權限。'],workhours:['加班管理','查詢出勤統計、核對申報加班與月結工時。'],efficiency:['碼頭系統管理','船舶作業明細、人員效率與月報輸出，集中查詢。'],history:['歷史資料庫','依月份查詢考勤、排班與船舶歷史資料。'],settings:['系統設置','集中管理實際可用的全域設定、備份與系統管理入口。']};
const order=['attendance','schedule','efficiency','hr','workhours','leave','history','settings'];
const icons={home:'<path d="m3 10 9-7 9 7M5 9v12h14V9M9 21v-8h6v8"/>',attendance:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l4 2"/>',schedule:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18m-14 4h2m3 0h2m3 0h1m-11 4h2m3 0h2"/>',leave:'<path d="M14 3H5v18h14V8zM14 3v5h5M8 12h8m-8 4h5"/>',hr:'<circle cx="9" cy="8" r="3"/><path d="M3 21v-3a6 6 0 0 1 12 0v3m1-15a3 3 0 0 1 0 6m2 3a5 5 0 0 1 3 5"/>',workhours:'<path d="M4 20V11h3v9m4 0V5h3v15m4 0V2h3v18"/>',efficiency:'<path d="m3 13 9-3 9 3-3 6H6zm4-2V6h10v5M10 6V3h4v3M2 22q3-3 5 0 3-3 5 0 3-3 5 0 3-3 5 0"/>',history:'<path d="M3 5h18v5H3zm2 5v11h14V10m-10 4h6"/>',settings:'<circle cx="12" cy="12" r="3"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2.2 2.2m9.6 9.6L19 19M19 5l-2.2 2.2M5 19l2.2-2.2"/>',search:'<circle cx="10" cy="10" r="6"/><path d="m15 15 6 6"/>',menu:'<path d="M4 6h16M4 12h16M4 18h16"/>',user:'<circle cx="12" cy="8" r="4"/><path d="M4 22a8 8 0 0 1 16 0"/>',arrow:'<path d="m9 5 7 7-7 7"/>'};
const icon=k=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+(icons[k]||icons.leave)+'</svg>';
const logo='<svg class="p79-port-mark" viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="27" r="24" fill="#dcefff"/><path d="M8 31 32 21l24 10-10 14H18z" fill="#1689ef"/><path d="M24 23V12h16v11M30 12V5" fill="none" stroke="#fff" stroke-width="5"/><path d="M2 49q12-9 28 0t32-2M5 57q12-7 27 0t27-2" fill="none" stroke="#197be1" stroke-width="4"/></svg>';
let shell,bar,frame=0,navObserver,homePermissionSignature="";
function account(){
 let user=null,admin=null;
 try{user=JSON.parse(sessionStorage.getItem('port79_user_session')||'null')}catch(_){}
 try{admin=JSON.parse(sessionStorage.getItem('admin_session')||'null')}catch(_){}
 const mode=String(sessionStorage.getItem('port79_entry_mode')||user?.entryMode||'').toLowerCase();
 if(mode==='punch'||user?.punchOnly===true)return user||{};
 const userRole=String(user?.adminRole||user?.role||'').toLowerCase();
 if(['admin','superadmin'].includes(userRole))return user;
 const adminRole=String(admin?.adminRole||admin?.role||'').toLowerCase();
 const verified=sessionStorage.getItem('aqc_admin_logged_in')==='1'
  && !!String(sessionStorage.getItem('port79_admin_token')||
    sessionStorage.getItem('port79_gc_superadmin_token')||
    sessionStorage.getItem('port79_gc_token')||'').trim();
 if(verified&&['admin','superadmin'].includes(adminRole)&&admin?.punchOnly!==true)return admin;
 return user||admin||{};
}
function enabled(){if(home){const s=account();return d.getElementById('systems')?.classList.contains('show')&&['admin','superadmin'].includes(String(s.adminRole||s.role).toLowerCase())&&!s.punchOnly;}return d.body.dataset.p79System!=='attendance'||d.documentElement.classList.contains('p79-attendance-management-chrome')&&!d.documentElement.classList.contains('p79-punch-only');}
function button(label,cls,html,fn){const b=d.createElement('button');b.type='button';b.className=cls;b.setAttribute('aria-label',label);b.innerHTML=html;b.addEventListener('click',fn);return b;}
function homeTarget(){return home?'./':'../';}
// The homepage and all seven management systems use this exact module order,
// label and icon source. Aliases must not masquerade as separate systems.
function settingsNavAllowed(session=account()){
 return String(session?.adminRole||session?.role||'').toLowerCase()==='superadmin'&&!session?.punchOnly;
}
function decorateNav(){
 const nav=shell?.querySelector('#p79SevenNav');if(!nav)return;
 if(!settingsNavAllowed())nav.querySelectorAll('a[href$="settings/"],[data-p79-settings-link]').forEach(a=>a.remove());
 if(!home&&settingsNavAllowed()&&!nav.querySelector('[data-p79-settings-link]')){
  const a=d.createElement('a');a.href='../settings/';a.dataset.p79SettingsLink='1';a.textContent='系統設置';nav.append(a);
 }
 if(!nav.querySelector('[data-p79-workspace-home]')){
  const a=d.createElement('a');a.href=homeTarget();a.dataset.p79WorkspaceHome='1';
  if(home)a.className='active';
  a.innerHTML=icon('home')+'<span>首頁</span>';nav.prepend(a);
 }
 const links=[...nav.querySelectorAll('a')];
 const rank=a=>{
  if(a.dataset.p79WorkspaceHome)return -1;
  const key=order.find(k=>(a.getAttribute('href')||'').includes(paths[k]));
  return key?order.indexOf(key):order.length;
 };
 links.sort((a,b)=>rank(a)-rank(b));
 links.forEach((a,i)=>{if(nav.children[i]!==a)nav.insertBefore(a,nav.children[i]||null);});
 nav.querySelectorAll('a:not([data-p79-workspace-home])').forEach(a=>{
  const key=order.find(k=>(a.getAttribute('href')||'').includes(paths[k]));
  if(!key||a.dataset.p79Decorated==='1')return;
  a.innerHTML=icon(key)+'<span>'+meta[key][0]+'</span><span class="p79-nav-arrow">›</span>';
  a.dataset.p79Decorated='1';
 });

}
function homeNavAllowed(key,source){
 const s=account(),role=String(s.adminRole||s.role||'employee').toLowerCase();
 if(key==='settings')return settingsNavAllowed(s);
 // Reuse the homepage cards already evaluated from HR system permissions.
 if(!['admin','superadmin'].includes(role)||s.punchOnly)return false;
 return !!source&&!source.hidden&&!source.disabled&&source.style.display!=='none';
}
function buildHomeNav(){
 const nav=d.createElement('nav');nav.id='p79SevenNav';nav.setAttribute('aria-label','系統模組');
 const ids={attendance:'cardAttendance',schedule:'cardSchedule',leave:'cardLeave',hr:'cardHr',workhours:'cardWorkhours',efficiency:'cardEfficiency',history:'cardHistory'};
 order.forEach(key=>{
  const source=d.getElementById(ids[key]);
  if(!homeNavAllowed(key,source))return;
  const a=d.createElement('a');a.href='./'+paths[key];
  a.innerHTML=icon(key)+'<span>'+meta[key][0]+'</span><span class="p79-nav-arrow">›</span>';
  a.dataset.p79Decorated='1';
  a.addEventListener('click',e=>{
   e.preventDefault();
   if(!homeNavAllowed(key,source))return;
   if(key==='settings'){const target='./settings/';if(typeof window.p79NavigateWhileBackingUp==='function')window.p79NavigateWhileBackingUp(target);else location.href=target;return;}
   if(key==='history'){source.click();return;}
   if(typeof window.launchSystem==='function')window.launchSystem(key);
  });
  nav.append(a);
 });
 return nav;
}
function buildHomeFunctionMenu(){
 const menu=d.createElement('details');menu.id='p79HomeFunctionMenu';menu.className='p79-home-function-menu';
 menu.innerHTML='<summary>功能選單</summary><div class="p79-home-function-links" role="group" aria-label="可用系統入口"></div>';
 return menu;
}
function syncHomeFunctionMenu(){
 if(!home)return;
 const menu=d.getElementById('p79HomeFunctionMenu'),list=menu?.querySelector('.p79-home-function-links');
 if(list){
  list.replaceChildren();
  const ids={attendance:'cardAttendance',schedule:'cardSchedule',efficiency:'cardEfficiency',
   hr:'cardHr',workhours:'cardWorkhours',leave:'cardLeave',history:'cardHistory'};
  for(const key of order){
   const source=d.getElementById(ids[key]);
   if(!source||source.hidden||source.disabled||source.style.display==='none'||!homeNavAllowed(key,source))continue;
   const label=source.querySelector('.name')?.textContent?.trim()||meta[key][0];
   list.append(button(label,'p79-home-function-link',icon(key)+'<span>'+label+'</span>',()=>{
    menu.open=false;source.click();
   }));
  }
  if(!list.children.length){const empty=d.createElement('p');empty.textContent='目前沒有可使用的系統';list.append(empty);}
 }
 const state=d.getElementById('p79SevenStatus');
 if(state){
  // Preserve the status DOM. The live cloud-activity listener updates these nodes;
  // recreating them on every permission sync would erase genuine read/write states.
  if(!state.querySelector('.cloud-title')){
   const cloud=d.createElement('span');cloud.className='cloud-title';cloud.textContent='☁️ 雲端';
   state.prepend(cloud);
  }
  const statusSystems=[['attendance','考勤管理','🕒'],['workhours','加班管理','📊'],
   ['leave','請假管理','📝'],['schedule','排班管理','📅'],
   ['efficiency','船舶管理','🚢'],['hr','人資管理','👥'],['history','歷史資料管理','🗄️']];
  const ids={attendance:'cardAttendance',schedule:'cardSchedule',efficiency:'cardEfficiency',
   hr:'cardHr',workhours:'cardWorkhours',leave:'cardLeave',history:'cardHistory'};
  for(const [key,title,symbol] of statusSystems){
   const source=d.getElementById(ids[key]);
   const permitted=!!source&&!source.hidden&&!source.disabled&&source.style.display!=='none'&&homeNavAllowed(key,source);
   let item=state.querySelector('[data-sys="'+key+'"]');
   if(!item){
    item=d.createElement('span');item.className='sys';item.dataset.sys=key;
    const pict=d.createElement('span');pict.className='p79-sys-icon';pict.textContent=symbol;pict.setAttribute('aria-hidden','true');
    const lamp=d.createElement('i');lamp.className='p79-status-light';lamp.setAttribute('aria-hidden','true');
    const name=d.createElement('b');name.textContent=title;
    const live=d.createElement('span');live.className='p79-sys-state';live.textContent='狀態準備中…';
    item.append(pict,name,lamp,live);state.append(item);
   }
   item.classList.toggle('is-unavailable',!permitted);
   item.classList.toggle('is-available',permitted);
   if(!permitted){item.dataset.state='unavailable';item.querySelector('.p79-sys-state').textContent='無權限';item.title=title+'｜此帳號尚無此系統權限';}
   else if(item.dataset.state==='unavailable'){item.dataset.state='waiting';item.querySelector('.p79-sys-state').textContent='狀態準備中…';item.title=title+'｜等待取得真實雲端狀態';}
  }
 }
}
function buildShell(){const sys=d.body.dataset.p79System||'home';shell=home?d.createElement('aside'):d.getElementById('p79SevenTop');if(!shell)return false;
 if(home){shell.id='p79WorkspaceSidebar';d.body.prepend(shell);}shell.classList.add('p79-workspace-sidebar');shell.setAttribute('aria-label','系統導覽');
 const brand=d.createElement('div');brand.className='p79-workspace-brand';brand.innerHTML=logo+'<div><strong>79號碼頭</strong><small>雲端智慧系統</small></div>';
 const nav=home?buildHomeNav():shell.querySelector('#p79SevenNav');if(!nav)return false;
 const menuWrap=shell.querySelector('#p79SevenMenuWrap');const status=shell.querySelector('#p79SevenStatus');
 // Existing menu and status nodes keep their original listeners and refresh behavior.
 shell.prepend(brand);shell.append(nav);
 const footer=d.createElement('div');footer.className='p79-sidebar-footer';footer.innerHTML='<div class="p79-sidebar-harbor"></div><strong>79號碼頭</strong><small>專業 · 高效 · 安全</small><small>連接海洋，創造未來</small>';shell.append(footer);
 bar=d.createElement('header');bar.id='p79WorkspaceTopbar';
 const toggle=button('切換系統導覽','p79-toolbar-toggle',icon('menu'),event=>{
  event.preventDefault();event.stopPropagation();
  const mobile=matchMedia('(max-width: 900px)').matches;
  if(mobile){d.body.classList.remove('p79-nav-collapsed');d.body.classList.toggle('p79-nav-open');}
  else{d.body.classList.remove('p79-nav-open');d.body.classList.toggle('p79-nav-collapsed');}
  toggle.setAttribute('aria-expanded',String(mobile?d.body.classList.contains('p79-nav-open'):!d.body.classList.contains('p79-nav-collapsed')));
 });toggle.setAttribute('aria-controls',shell.id);toggle.setAttribute('aria-expanded',String(!matchMedia('(max-width: 900px)').matches));bar.append(toggle);
 bar.append(button('搜尋系統功能','p79-toolbar-search',icon('search')+'<span>搜尋船舶、航次、員工、班表、報表…</span><kbd>Ctrl K</kbd>',openSearch));
 const tools=d.createElement('div');tools.className='p79-toolbar-tools';if(home)tools.append(buildHomeFunctionMenu());if(menuWrap){const action=shell.querySelector('.action');if(action){tools.append(action);}else tools.append(menuWrap);}
 // 舊版只在不存在系統選單時才顯示切換鈕；正式首頁有選單，因此切換鈕消失。
 // 保留舊按鈕既有的 localStorage 主題設定邏輯，不創造第二份狀態來源。
 if(home||!menuWrap){
  const themeBtn=button('切換深淺色','p79-toolbar-theme','◐',()=>{
   d.getElementById('themeToggle')?.click();
   const isDark=d.documentElement.getAttribute('data-theme')==='dark';
   themeBtn.setAttribute('aria-pressed',String(isDark));
   themeBtn.setAttribute('title',isDark?'切換亮色模式':'切換暗色模式');
  });
  themeBtn.setAttribute('aria-pressed',String(d.documentElement.getAttribute('data-theme')==='dark'));
  themeBtn.setAttribute('title',d.documentElement.getAttribute('data-theme')==='dark'?'切換亮色模式':'切換暗色模式');
  tools.append(themeBtn);
 }
 const user=d.createElement('div');user.className='p79-toolbar-user';user.innerHTML=(home?'<span class="p79-toolbar-user-caption">登入人員</span>':'')+'<span class="p79-avatar">'+icon('user')+'</span><span><strong class="p79-user-name"></strong><small class="p79-user-role"></small></span>';tools.append(user);if(home&&d.getElementById('p79Dashboard')){const logout=d.getElementById('logoutBtn');if(logout)tools.append(logout);}bar.append(tools);d.body.prepend(bar);
 const backdrop=button('關閉系統導覽','p79-nav-backdrop','',()=>d.body.classList.remove('p79-nav-open'));d.body.append(backdrop);
 if(status){const tray=d.createElement('div');tray.id='p79WorkspaceStatus';tray.append(status);d.body.insertBefore(tray,shell.nextSibling);}
 else if(home){const tray=d.createElement('div');tray.id='p79WorkspaceStatus';
  tray.setAttribute('aria-label','可使用系統狀態');const state=d.createElement('div');state.id='p79SevenStatus';
  state.setAttribute('role','status');tray.append(state);d.body.insertBefore(tray,shell.nextSibling);}
 // All seven systems already show their names in the persistent sidebar.
 // Keep native homepage content, but do not insert a redundant title/breadcrumb/date panel.
 if(home)decorateHome();
 decorateNav();navObserver=new MutationObserver(decorateNav);navObserver.observe(nav,{childList:true});
 if(home)window.dispatchEvent(new Event('p79-home-status-ready'));
 return true;
}
function decorateHome(){const intro=d.querySelector('.p79-modern-home-intro');if(intro){
 // Keep the original title, subtitle and system-entry wording from index.html.
 // Only add the account greeting; never replace the user's existing home header.
 intro.classList.add('p79-photo-hero');
 if(!intro.querySelector('.p79-hero-greeting')){
  const greeting=d.createElement('div');greeting.className='p79-hero-greeting';
  greeting.innerHTML='<strong class="p79-home-greeting"></strong><span class="p79-home-date"></span><small>掌握工作，讓管理更順暢</small>';
  const decoration=intro.querySelector('.p79-modern-home-ship');
  if(decoration)decoration.replaceWith(greeting);else intro.append(greeting);
 }
}
 // The seven native system cards keep their original names, icons, order,
 // onclick handlers and permission checks. No visual rewrite of their contents.
 const map={cardAttendance:'attendance',cardSchedule:'schedule',cardLeave:'leave',cardHr:'hr',cardWorkhours:'workhours',cardEfficiency:'efficiency',cardHistory:'history'};
 const preserve=d.querySelector('.p79-modern-home-preserve');if(preserve)preserve.innerHTML='<span class="p79-modern-lock" aria-hidden="true">🔒</span><div><strong>員工刷卡上下班</strong><small>維持現行介面與操作流程</small></div>';
 const side=d.createElement('section');side.className='p79-home-quick';side.innerHTML='<h2>快速操作</h2><p>前往常用工作模組</p><div class="p79-quick-grid"></div>';const ids=['cardAttendance','cardSchedule','cardWorkhours','cardEfficiency','cardHr','cardHistory'];ids.forEach(id=>{const source=d.getElementById(id);if(!source||source.hidden||source.disabled||source.style.display==='none')return;const k=map[id];side.querySelector('.p79-quick-grid').append(button(source.querySelector('.name')?.textContent?.trim()||meta[k][0],'p79-quick-link',icon(k)+'<span>'+(source.querySelector('.name')?.textContent?.trim()||meta[k][0])+'</span>',()=>source.click()));});d.getElementById('systems').append(side);
}
function updateAccount(){const s=account();const name=String(s.name||s.empName||s.empId||'尚未登入');const role=String(s.adminRole||s.role||'');bar.querySelector('.p79-user-name').textContent=name;bar.querySelector('.p79-user-role').textContent=role==='superadmin'?'超級管理員':role==='admin'?'管理員':'登入狀態待確認';const date=new Intl.DateTimeFormat('zh-TW',{timeZone:'Asia/Taipei',year:'numeric',month:'long',day:'numeric',weekday:'long'}).format(new Date());d.querySelectorAll('.p79-page-date,.p79-home-date').forEach(x=>{x.textContent=date;});const greeting=d.querySelector('.p79-home-greeting');if(greeting)greeting.textContent='您好，'+name;}
function openSearch(){if(!enabled())return;let dialog=d.getElementById('p79WorkspaceSearch');if(dialog){dialog.showModal();dialog.querySelector('input').focus();return;}
 dialog=d.createElement('dialog');dialog.id='p79WorkspaceSearch';dialog.setAttribute('aria-label','搜尋系統功能');dialog.innerHTML='<div class="p79-search-head"><label for="p79WorkspaceQuery">搜尋功能</label><button type="button" aria-label="關閉搜尋">✕</button></div><input id="p79WorkspaceQuery" type="search" placeholder="輸入模組、報表或功能名稱…" autocomplete="off"><div class="p79-search-results"></div><p class="p79-search-hint">只顯示目前帳號可使用的功能</p>';d.body.append(dialog);const input=dialog.querySelector('input'),result=dialog.querySelector('.p79-search-results');dialog.querySelector('button').onclick=()=>dialog.close();dialog.addEventListener('click',e=>{if(e.target===dialog)dialog.close();});dialog.addEventListener('close',()=>dialog.remove());
 function render(){result.replaceChildren();const q=input.value.trim().toLocaleLowerCase();const sources=[...shell.querySelectorAll('#p79SevenNav a'),...d.querySelectorAll('#p79SevenStandardMenu button[data-action]')].filter(x=>!x.disabled&&!x.hidden&&x.getAttribute('aria-disabled')!=='true'&&!['logout-system','reset-cloud','clearDeleted'].includes(x.dataset.action));sources.filter(x=>x.textContent.toLocaleLowerCase().includes(q)).forEach(source=>{const b=button(source.textContent.trim(),'p79-search-result','',()=>{dialog.close();source.click();});b.textContent=source.textContent.trim();result.append(b);});if(!result.children.length){const empty=d.createElement('p');empty.textContent='找不到符合的功能，請換個關鍵字。';result.append(empty);}}
 input.addEventListener('input',render);render();dialog.showModal();input.focus();}
function syncHomePermissions(){const signature=JSON.stringify([settingsNavAllowed(),...d.querySelectorAll('#systems .system-card')].map(x=>typeof x==='boolean'?x:[x.id,x.hidden,x.disabled,x.style.display]));if(signature===homePermissionSignature){syncHomeFunctionMenu();return;}homePermissionSignature=signature;const old=shell.querySelector('#p79SevenNav'),nav=buildHomeNav();navObserver?.disconnect();old.replaceWith(nav);decorateNav();navObserver=new MutationObserver(decorateNav);navObserver.observe(nav,{childList:true});const ids={attendance:'cardAttendance',schedule:'cardSchedule',workhours:'cardWorkhours',efficiency:'cardEfficiency',hr:'cardHr',history:'cardHistory'};const quick=d.querySelector('.p79-quick-grid');if(quick){quick.replaceChildren();Object.entries(ids).forEach(([k,id])=>{const source=d.getElementById(id);if(!source||source.hidden||source.disabled||source.style.display==='none')return;quick.append(button(source.querySelector('.name')?.textContent?.trim()||meta[k][0],'p79-quick-link',icon(k)+'<span>'+(source.querySelector('.name')?.textContent?.trim()||meta[k][0])+'</span>',()=>source.click()));});}syncHomeFunctionMenu();}
function sync(){frame=0;const on=enabled();d.body.classList.toggle('p79-workspace',!!on);if(!on){d.body.classList.remove('p79-nav-open','p79-nav-collapsed');d.getElementById('p79WorkspaceSearch')?.close();return;}if(!shell&&!buildShell())return;if(home)syncHomePermissions();updateAccount();
}
function queue(){if(!frame)frame=requestAnimationFrame(sync);}
function start(){sync();const target=home?d.getElementById('systems'):d.documentElement;if(target)new MutationObserver(queue).observe(target,{attributes:true,attributeFilter:['class']});if(home&&target){const observer=new MutationObserver(queue);target.querySelectorAll('.system-card').forEach(card=>observer.observe(card,{attributes:true,attributeFilter:['hidden','disabled','style']}));}d.addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'&&enabled()){e.preventDefault();openSearch();}if(e.key==='Escape')d.body.classList.remove('p79-nav-open');});window.addEventListener('resize',()=>{const mobile=matchMedia('(max-width: 900px)').matches;if(mobile)d.body.classList.remove('p79-nav-collapsed');else d.body.classList.remove('p79-nav-open');const btn=bar?.querySelector('.p79-toolbar-toggle');if(btn)btn.setAttribute('aria-expanded',String(mobile?d.body.classList.contains('p79-nav-open'):!d.body.classList.contains('p79-nav-collapsed')));});if(!home&&!shell){const ob=new MutationObserver(()=>{if(d.getElementById('p79SevenTop')){ob.disconnect();queue();}});ob.observe(d.body,{childList:true});}}
if(d.readyState==='loading')d.addEventListener('DOMContentLoaded',start,{once:true});else start();
})();
