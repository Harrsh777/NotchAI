const pre = `window.__toolMock['productivity:clipboard-list']=()=>({paused:false,items:[
{id:'1',t:'https://notchai.com/docs/getting-started',len:41,at:Date.now()-60e3},
{id:'2',t:'Meeting notes: ship the notch redesign by Friday, then record the demo video and send it to the client.',len:104,at:Date.now()-18*60e3},
{id:'3',t:'npm run build -w apps/desktop',len:29,at:Date.now()-3*3600e3},
{id:'4',t:'harsh@example.com',len:17,at:Date.now()-26*3600e3},
{id:'5',t:'Call dentist',len:12,at:Date.now()-50*3600e3}]});
window.__toolMock['productivity:coffee']=(v)=>typeof v==='boolean'?v:false;`;
const page = (n) => `await hoverNotch(); document.querySelectorAll('.dots button')[${n}].click(); await w(700)`;
const openIcon = (cls) => `await hoverNotch(); for(let i=0;i<4;i++){const t=[...document.querySelectorAll('.tile')].find(x=>x.querySelector('svg.${cls}'));if(t){t.click();break}document.querySelectorAll('.dots button')[i]?.click();await w(600)} await w(900)`;
const open = (name) => `await hoverNotch(); for(let i=0;i<4;i++){const t=[...document.querySelectorAll('.tile')].find(x=>x.textContent.includes(${JSON.stringify(name)}));if(t){t.click();break}document.querySelectorAll('.dots button')[i]?.click();await w(600)} await w(900)`;
module.exports = [
  ["pm-1-set", `localStorage.setItem('harness.media', JSON.stringify({active:true,app:'Spotify.exe',title:'Late Night Focus Mix',artist:'Lo-fi Radio',playing:true,art:null}))`],
  ["pm-3-home1", pre + page(0)],
  ["pm-2-home2", pre + page(1)],
  ["p-home3", pre + page(2)],
  ["p-reminders", pre + open("Reminders")],
  ["p-todo", pre + open("To-do") + `;const i=$('.todo-v input');i.focus();`],
  ["p-calc", pre + openIcon("lucide-calculator") + `;window.dispatchEvent(new KeyboardEvent('keydown',{key:'7',bubbles:true}));window.dispatchEvent(new KeyboardEvent('keydown',{key:'*',bubbles:true}));window.dispatchEvent(new KeyboardEvent('keydown',{key:'6',bubbles:true}));window.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));window.dispatchEvent(new KeyboardEvent('keydown',{key:'-',bubbles:true}));window.dispatchEvent(new KeyboardEvent('keydown',{key:'(',bubbles:true}));await w(300)`],
  ["p-clipboard", pre + open("Clipboard")],
  ["p-media-clear", `localStorage.removeItem('harness.media')`],
];
