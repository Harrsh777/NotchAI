// Shots for the insight tiles. SHOTS_FILE=scripts/ui-harness/shots-insight.cjs HARNESS_DIST=dist-insight HARNESS_SHOTS=shots-insight
const MOCK = `localStorage.clear();
const mk=(t,c,code,day=1)=>({t,c,code,day});
const hrs=[];const base=new Date();base.setMinutes(0,0,0);
const iso=(d)=>{const p=n=>String(n).padStart(2,'0');return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate())+'T'+p(d.getHours())+':00'};
const codes=[0,1,2,3,61,63,80,95,45,71,2,1];
const hourly={time:[],temperature_2m:[],weather_code:[],precipitation_probability:[],is_day:[]};
for(let i=0;i<30;i++){const d=new Date(base.getTime()+i*3600e3);hourly.time.push(iso(d));hourly.temperature_2m.push(24+Math.round(6*Math.sin(i/4)));hourly.weather_code.push(codes[i%12]);hourly.precipitation_probability.push((i*7)%60);hourly.is_day.push(d.getHours()>=6&&d.getHours()<19?1:0)}
const daily={time:[0,1,2,3,4,5].map(i=>iso(new Date(base.getTime()+i*864e5)).slice(0,10)),weather_code:[2,61,3,0,95,71],temperature_2m_max:[31,29,28,32,27,24],temperature_2m_min:[22,21,20,23,19,17],precipitation_probability_max:[10,60,30,0,80,40],uv_index_max:[7.2,4,3,8,2,1]};
window.__toolMock['insight:weather']=()=>({current:{time:iso(base),temperature_2m:27.4,apparent_temperature:29.1,relative_humidity_2m:58,weather_code:2,wind_speed_10m:11.2,is_day:1},hourly,daily});
window.__toolMock['insight:geocode']=(q)=>[{name:'Pune',admin1:'Maharashtra',country:'India',lat:18.52,lon:73.85},{name:'Punta Arenas',admin1:'Magallanes',country:'Chile',lat:-53.1,lon:-70.9}];
window.__toolMock['insight:locate']=()=>({name:'Mumbai',lat:19.07,lon:72.87});
const city=()=>localStorage.setItem('notchai.wx',JSON.stringify({loc:{name:'Pune',lat:18.52,lon:73.85},unit:'C'}));
const tileAt=(p,i)=>document.querySelectorAll('.page')[p].querySelectorAll('.tile')[i];
const home=async()=>{await hoverNotch()};
const openAt=async(p,i)=>{await home();if(p){document.querySelectorAll('.dots button')[p].click();await w(700)}tileAt(p,i).click();await w(1100)};
`;
module.exports = [
  ["i01-weather-first-run", MOCK + `await home()`],
  ["i02-weather-face", MOCK + `city();await home()`],
  ["i03-weather-view-empty", MOCK + `await openAt(0,1)`],
  ["i04-weather-view", MOCK + `city();await openAt(0,1)`],
  ["i05-weather-search", MOCK + `city();await openAt(0,1);const i=$('.wx-search input');const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;set.call(i,'pun');i.dispatchEvent(new Event('input',{bubbles:true}));await w(800)`],
  ["i06-weather-fahrenheit", MOCK + `city();await openAt(0,1);[...document.querySelectorAll('.seg button')].find(b=>b.textContent==='°F').click();await w(500)`],
  ["i07-weather-offline", MOCK + `window.__toolMock['insight:weather']=()=>{throw new Error('offline')};city();await openAt(0,1)`],
  ["i10-pet-face", MOCK + `await home()`],
  ["i11-pet-view", MOCK + `await openAt(0,2)`],
  ["i12-pet-view-level", MOCK + `localStorage.setItem('notchai.pet',JSON.stringify({kind:'mochi',acc:'bow',name:'Mochi',xp:30,level:3,clicks:12,focus:2,lives:1,greeted:true}));await openAt(0,2)`],
  ["i13-pet-pro-preview", MOCK + `localStorage.setItem('notchai.petPreview','true');localStorage.setItem('notchai.pet',JSON.stringify({kind:'nova',acc:'crown',name:'Nova',xp:30,level:6,clicks:12,focus:2,lives:1,greeted:true}));await openAt(0,2)`],
  ["i14-pet-peek", MOCK + `window.dispatchEvent(new MouseEvent('mousemove',{clientX:innerWidth/2+20,clientY:60}));await w(1200)`],
  ["i15-pet-peek-bubble", MOCK + `localStorage.setItem('notchai.pet',JSON.stringify({kind:'luma',acc:'none',name:'Luma',xp:0,level:1,clicks:0,focus:0,lives:0}));await w(7500)`],
  ["i16-pet-levelup", MOCK + `window.dispatchEvent(new CustomEvent('nx:xp',{detail:60}));await w(1500)`],
  ["i20-color-view", MOCK + `localStorage.setItem('notchai.colors',JSON.stringify(['#3d6ff2','#ff6a2d','#2fbf74']));await openAt(0,6)`],
  ["i30-qr-view", MOCK + `await openAt(1,8)`],
  ["i40-wallpaper-face", MOCK + `await home();document.querySelectorAll('.dots button')[2].click();await w(700)`],
  ["i41-wallpaper-view", MOCK + `await openAt(2,3)`],
  ["i42-wallpaper-follow", MOCK + `await openAt(2,3);[...document.querySelectorAll('.wthumb')].find(x=>x.textContent==='Ember').click();await w(700)`],
  ["i50-build-view", MOCK + `await openAt(2,4)`],
  ["i51-build-custom-tiles", MOCK + `localStorage.setItem('notchai.customs',JSON.stringify([{id:'a1',name:'Counter',size:'',code:'<b>x</b>'},{id:'a2',name:'Clock face',size:'w',code:'<b>y</b>'}]));await home();document.querySelectorAll('.dots button')[2].click();await w(700)`],
  ["i52-custom-view", MOCK + `localStorage.setItem('notchai.customs',JSON.stringify([{id:'a1',name:'Counter',size:'',code:'<b>x</b>'}]));await home();document.querySelectorAll('.dots button')[2].click();await w(700);[...document.querySelectorAll('.tile')].find(t=>t.textContent.includes('Counter')).click();await w(1100)`],
];
