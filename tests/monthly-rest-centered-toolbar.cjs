const assert=require('node:assert/strict'),fs=require('node:fs');
const ui=fs.readFileSync('assets/port79-monthly-rest-dashboard.js','utf8'),core=fs.readFileSync('assets/port79-monthly-rest-overtime.js','utf8'),html=fs.readFileSync('work-hours/index.html','utf8');
const dialog=ui.match(/#p79MonthlyRest\[open\]\{([^}]+)\}/)[1];
for(const rule of ['position:fixed!important','inset:0!important','margin:auto!important','transform:none!important','max-height:calc(100dvh - 32px)!important'])assert(dialog.includes(rule),rule);
const toolbar=ui.match(/#p79MonthlyRest \.mr-ux-tools\{([^}]+)\}/)[1];
assert(toolbar.includes('flex-wrap:nowrap'));
assert.match(ui,/@media\(max-width:1320px\)\{#p79MonthlyRest \.mr-ux-tools\{flex-wrap:wrap\}/);
const markup=ui.slice(ui.indexOf('<div class="mr-ux-tools">'),ui.indexOf('<div class="mr-ux-actions"')+28);
for(const id of ['Month','Cutoff','Dept','Job','Name','State'])assert.equal((markup.match(new RegExp('id="mrUx'+id+'"','g'))||[]).length,1,id);
assert(!markup.includes('mrUxFrom'));
assert.match(ui,/<div class="mr-ux-banner">[^\n]*id="mrUxFrom"/);
for(const id of ['Auto','Batch','Export','Repair']){assert(ui.includes('id="mrUx'+id+'"'));assert(ui.includes("q('#mrUx"+id+"').onclick="));}
assert(core.includes('centeredSingleToolbar=20261224-v1')&&html.includes('centeredSingleToolbar=20261224-v1'));
console.log('PASS centered viewport dialog, single desktop toolbar, responsive compact layout and retained controls/cache keys');
