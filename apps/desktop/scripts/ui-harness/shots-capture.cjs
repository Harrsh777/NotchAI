// Shots for the capture area (shot, textgrab, space, search, voice, phone). Run:
//   HARNESS_DIST=dist-capture HARNESS_SHOTS=shots-capture npx vite build -c scripts/ui-harness/vite.config.mts
//   HARNESS_DIST=dist-capture HARNESS_SHOTS=shots-capture SHOTS_FILE=scripts/ui-harness/shots-capture.cjs npx electron scripts/ui-harness/shoot-notch.cjs cap-
const MOCKS = `
const svg=(bg,l)=>'data:image/svg+xml;utf8,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="208" height="136"><rect width="208" height="136" fill="'+bg+'"/><text x="104" y="76" font-size="22" fill="white" text-anchor="middle" font-family="Segoe UI">'+l+'</text></svg>');
const prev=svg('#2b59ff','Screenshot preview');
const items=[{id:'a1',name:'Holiday photo.png',size:2845113,mime:'image/png',added:Date.now()},{id:'a2',name:'Invoice-March_2024.pdf',size:482331,mime:'application/pdf',added:Date.now()},{id:'a3',name:'Design files.zip',size:14*1048576,mime:'application/zip',added:Date.now()},{id:'a4',name:'Memo 1.webm',size:91000,mime:'audio/webm',added:Date.now()}];
window.__toolMock['capture:space-list']=()=>({items:window.__empty?[]:items,stats:{count:window.__empty?0:4,bytes:window.__empty?0:17.4*1048576,free:212e9,cap:8e9}});
window.__toolMock['capture:space-thumbs']=(ids)=>({a1:svg('#17803d','photo')});
window.__toolMock['capture:take-pending']=()=>null;
window.__toolMock['capture:region']=async()=>({id:'s1',width:1280,height:720,preview:prev});
window.__toolMock['capture:ocr-state']=()=>({phase:'idle',at:0});
window.__toolMock['capture:ocr']=()=>({phase:'done',text:'Hello from the screen.\nSecond line of text.',words:8,at:Date.now()});
`;
const open = (name) => `await hoverNotch(); const pg=${JSON.stringify(name)}; let hit=false; const dots=document.querySelectorAll('.dots button'); for(let i=0;i<dots.length&&!hit;i++){dots[i].click();await w(500); for(const t of document.querySelectorAll('.tile')){t.dispatchEvent(new MouseEvent('mouseover',{bubbles:true,relatedTarget:document.body}));await w(30); if(document.querySelector('#flabel').textContent===pg){t.click();hit=true;await w(1100);break}}}`;
module.exports = [
  ["cap-space-face", `${MOCKS}; await hoverNotch(); document.querySelectorAll('.dots button')[2].click(); await w(900)`],
  ["cap-space-view", `${MOCKS}; ${open("Notch Space")}`],
  ["cap-space-empty", `${MOCKS}; window.__empty=true; ${open("Notch Space")}`],
  ["cap-shot", `${MOCKS}; ${open("Screenshot")}`],
  ["cap-textgrab", `${MOCKS}; ${open("Grab text")}`],
  ["cap-textgrab-done", `${MOCKS}; ${open("Grab text")}; click('.ocr-l .btn'); await w(900)`],
];
