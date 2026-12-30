const fs=require('fs'),vm=require('vm'),a=require('assert/strict');
const html=fs.readFileSync('schedule/index.html','utf8');
const begin=html.indexOf('    function p79CompactOvertimeCode('),end=html.indexOf('    function p79SubstituteShiftLabel(',begin);
const c={};vm.createContext(c);vm.runInContext(html.slice(begin,end),c);
for(const prefix of ['颱','選','國','休','例','代'])for(const period of ['08-11','24-08','24-01'])a.equal(c.p79CompactOvertimeCode(prefix+period),prefix+period);
a.equal(c.p79CompactOvertimeCode('颱08:00-11:00'),'颱08-11');a.equal(c.p79CompactOvertimeCode('選25-08'),'');
for(const [type,prefix]of [['颱風日加班','颱'],['選舉日加班','選']]){a.equal(c.p79OvertimePeriodLabel({code:'國08-11',category:'國',typeName:type}),prefix+'08-11');a.equal(c.p79OvertimePeriodLabel({code:prefix+'24-01',category:'國',typeName:type}),prefix+'24-01');}
a.equal(c.p79OvertimePeriodLabel({code:'國08-11',category:'國',typeName:'國定假日加班'}),'國08-11');a.equal(c.p79OvertimePeriodLabel({code:'代08-20',category:'延',overtimeStart:'16',overtimeEnd:'20'}),'延16-20');
const style=()=>({values:{},setProperty(k,v,p){this.values[k]=[v,p]},removeProperty(k){delete this.values[k]}}),headCells=Array.from({length:35},()=>({style:style()}));
let widths=[108,84,84,84,...Array(30).fill(60),56];
const sourceCells=widths.map((_,i)=>({getBoundingClientRect:()=>({width:widths[i]})}));
const stats=sourceCells.slice(1,4);stats.forEach((cell,i)=>cell.dataset={restCategory:['例','休','國'][i]});
const nameClone={style:{}},dragClone={style:{}},statClones=stats.map(()=>({style:{}}));
const row={dataset:{p79DragEmp:"E"},cells:sourceCells,querySelectorAll:()=>stats,getBoundingClientRect:()=>({top:100,height:50})},source=sourceCells[0],clone={style:{},querySelector:(selector)=>selector==='.p79-frozen-drag'?dragClone:nameClone,querySelectorAll:()=>statClones};
const fixedLabel={style:{},children:[],get childElementCount(){return this.children.length},replaceChildren(...children){this.children=children;}};
const headTable={style:style(),querySelectorAll:()=>headCells};const main={isConnected:true,clientWidth:1100,clientTop:0,scrollTop:0,scrollLeft:250,getBoundingClientRect:()=>({top:100})};
const header={style:style(),scrollLeft:0,querySelector:()=>headTable},bar={scrollLeft:0},fixedInner={style:{}};
const g={disposed:false,geometryFrame:0,requestAnimationFrame:()=>1,setStyle:(el,key,val,priority)=>el.style.setProperty?el.style.setProperty(key,val,priority):el.style[key]=val,syncViewport:()=>{header.scrollLeft=main.scrollLeft;bar.scrollLeft=main.scrollLeft;},main,header,bar,fixedInner,fixed:{style:{}},fixedLabel,document:{createElement:()=>({style:{}})},pairs:[{row,source,clone}],table:{style:style(),scrollWidth:widths.reduce((a,b)=>a+b),getBoundingClientRect:()=>({height:500})},spacer:{style:{}}};vm.createContext(g);
const geometry=html.slice(html.indexOf('      const updateGeometry=()=>{'),html.indexOf('      const queueGeometry=',html.indexOf('      const updateGeometry=()=>{')));
const uniform=html.slice(html.indexOf('    function p79UniformRosterRowHeight('),html.indexOf('    function p79ConnectRosterScroll('));
vm.runInContext(uniform+geometry+';this.update=updateGeometry;',g);
for(const quotaWidths of [[84,84,84],[64,64,64],[84.25,92.5,84]]){
 widths.splice(1,3,...quotaWidths);main.clientWidth-=10;g.update();a.equal(g.table.style.values['--p79-uniform-employee-height'][0],'50px');a.deepEqual(headCells.map(x=>Number.parseFloat(x.style.values.width[0])),widths);a.equal(Number.parseFloat(headTable.style.values.width[0]),widths.reduce((a,b)=>a+b));a.equal(header.style.values.width[0],main.clientWidth+'px');a.equal(header.scrollLeft,250);a.equal(bar.scrollLeft,250);
 const frozenWidth=widths.slice(0,4).reduce((a,b)=>a+b);a.equal(parseFloat(g.fixed.style.width),frozenWidth);a.equal(parseFloat(fixedLabel.style.width),frozenWidth);a.deepEqual(statClones.map(x=>parseFloat(x.style.width)),quotaWidths);a.equal(parseFloat(nameClone.style.width),86);a.deepEqual(fixedLabel.children.map(c=>c.textContent),['姓名','例','休','國','']);a.deepEqual(fixedLabel.children.map(c=>parseFloat(c.style.width)),[86,...quotaWidths,22]);
 // Every date boundary must align, not only the first day.
 let body=0,head=0;for(let i=0;i<widths.length;i++){a.equal(head,body);body+=widths[i];head+=Number.parseFloat(headCells[i].style.values.width[0]);}
}
console.log('PASS expanded quota columns, fractional/resized widths, all date boundaries, horizontal scroll, and typhoon/election code labels');
