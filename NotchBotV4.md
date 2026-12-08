<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>NotchAI · Notch</title>
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@fontsource-variable/inter/index.css">
<script src="https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.min.js"></script>
<style>
:root{
  --font:-apple-system,BlinkMacSystemFont,"SF Pro Text","Inter Variable",Inter,system-ui,sans-serif;
  --mono:ui-monospace,"SF Mono","Cascadia Code",Menlo,monospace;
  --text:#f2f2f4;--text-2:#a1a1a6;--text-3:#6b6b70;
  --line:rgba(255,255,255,.08);--fill:rgba(255,255,255,.055);--fill-2:rgba(255,255,255,.1);
  --accent:#e8e8ea;--ink:#000;--red:#ff5a5f;
  --spring:cubic-bezier(.32,1.2,.4,1);--dur:600ms;--ease:cubic-bezier(.25,.8,.25,1);
}
*{box-sizing:border-box;margin:0;padding:0}
html,body{height:100%;overflow:hidden}
body{font-family:var(--font);color:var(--text);-webkit-font-smoothing:antialiased;letter-spacing:-.01em;background:#0a0a0c}
button{font-family:inherit;color:inherit}
svg{display:block;flex:none}
::-webkit-scrollbar{width:0;height:0}

#wall{position:fixed;inset:0;background:#0d0d10 center/cover no-repeat;transition:opacity .5s}
#wall::after{content:"";position:absolute;inset:0;background:linear-gradient(rgba(0,0,0,.1),rgba(0,0,0,.3))}

.menubar{position:fixed;top:0;left:0;right:0;height:32px;display:flex;align-items:center;justify-content:space-between;padding:0 16px;font-size:13px;
  background:rgba(10,10,12,.35);backdrop-filter:blur(30px) saturate(160%);-webkit-backdrop-filter:blur(30px) saturate(160%);z-index:5}
.menubar .l,.menubar .r{display:flex;align-items:center;gap:18px}
.menubar span{color:rgba(255,255,255,.82)}

/* ---------- notch ---------- */
.notch{position:fixed;top:0;left:50%;transform:translateX(-50%);z-index:20;width:var(--w,190px);height:var(--h,32px);background:#000;
  border-radius:0 0 var(--r,12px) var(--r,12px);
  transition:width var(--dur) var(--spring),height var(--dur) var(--spring),border-radius var(--dur) var(--spring),box-shadow .4s var(--ease);--ear:8px}
.notch.open{box-shadow:0 22px 60px -12px rgba(0,0,0,.8),0 0 0 .5px rgba(255,255,255,.06);--ear:14px}
.notch.dragging{box-shadow:0 22px 60px -12px rgba(0,0,0,.8),0 0 0 1.5px var(--accent)}
.notch::before,.notch::after{content:"";position:absolute;top:0;width:var(--ear);height:var(--ear);transition:width .4s,height .4s}
.notch::before{right:100%;background:radial-gradient(circle at 0 100%,transparent calc(var(--ear) - .5px),#000 var(--ear))}
.notch::after{left:100%;background:radial-gradient(circle at 100% 100%,transparent calc(var(--ear) - .5px),#000 var(--ear))}
.notch.ping{animation:ping .7s var(--ease)}
@keyframes ping{30%{transform:translateX(-50%) scale(1.06)}60%{transform:translateX(-50%) scale(.98)}}
.cam{position:absolute;top:11px;left:50%;transform:translateX(-50%);width:9px;height:9px;border-radius:50%;
  background:radial-gradient(circle at 35% 35%,#1d2a3a 0 25%,#0a0d12 45%);box-shadow:0 0 0 1.5px #141416;z-index:3;transition:opacity .3s;pointer-events:none}

.pane{position:absolute;inset:0;opacity:0;filter:blur(8px);transform:scale(.95);pointer-events:none;
  transition:opacity .22s var(--ease),filter .3s var(--ease),transform var(--dur) var(--spring)}
.pane.on{opacity:1;filter:none;transform:none;pointer-events:auto;transition-delay:.1s,.1s,0s}

/* hello */
.hello{display:flex;flex-direction:column;align-items:center;justify-content:center;padding-top:14px}
.hello svg{width:190px;height:auto;overflow:visible}
.hello path{fill:none;stroke:#fff;stroke-width:5.5;stroke-linecap:round;stroke-linejoin:round;stroke-dasharray:1;stroke-dashoffset:1}
.hello.play path{animation:draw 2.6s cubic-bezier(.5,.05,.3,1) .25s forwards}
@keyframes draw{to{stroke-dashoffset:0}}
.hello small{font-size:12px;color:var(--text-3);margin-top:8px;opacity:0;transform:translateY(4px);transition:.5s var(--ease)}
.hello.play small{opacity:1;transform:none;transition-delay:2.3s}

/* live */
.live{display:flex;align-items:center;justify-content:space-between;padding:0 14px;font-size:12.5px;font-weight:500;font-variant-numeric:tabular-nums}
.live .lv{display:flex;align-items:center;gap:7px;color:var(--accent)}
.recdot{width:8px;height:8px;border-radius:50%;background:var(--red);animation:blink 1.2s ease-in-out infinite}
@keyframes blink{50%{opacity:.35}}
.bars{display:flex;align-items:center;gap:2.5px;height:14px}
.bars i{width:2.5px;border-radius:2px;background:#fff;animation:bar 1s ease-in-out infinite}
.bars i:nth-child(1){height:6px;animation-delay:-.2s}.bars i:nth-child(2){height:12px;animation-delay:-.5s}.bars i:nth-child(3){height:8px;animation-delay:-.1s}.bars i:nth-child(4){height:13px;animation-delay:-.7s}
@keyframes bar{50%{transform:scaleY(.35)}}

/* home */
.home{padding:10px 18px 6px;display:flex;flex-direction:column}
.h-head{display:flex;align-items:center;justify-content:space-between;height:26px;margin-bottom:10px}
.h-date{font-size:12px;color:var(--text-3);font-weight:500}
.h-act{display:flex;gap:2px}
.hbtn{height:26px;min-width:26px;padding:0 8px;border:0;border-radius:8px;background:none;color:var(--text-3);display:flex;align-items:center;justify-content:center;gap:6px;font-size:11.5px;cursor:pointer;transition:.15s}
.hbtn:hover{background:var(--fill);color:var(--text)}
.hbtn.on{color:var(--accent)}
kbd{font:500 10.5px var(--font);padding:1px 5px;border-radius:4px;border:1px solid var(--line);color:var(--text-3)}
.pages{overflow:hidden;flex:1}
.track{display:flex;height:100%;transition:transform .55s var(--spring)}
.page{flex:0 0 100%;display:grid;grid-template-columns:repeat(7,1fr);grid-auto-rows:96px;gap:8px;align-content:start}
.h-foot{height:26px;display:flex;align-items:center;justify-content:center;position:relative;margin-top:4px}
#flabel{font-size:11.5px;color:var(--text-2);font-weight:500}
.dots{position:absolute;right:0;display:flex;gap:5px}
.dots button{width:6px;height:6px;border-radius:50%;border:0;background:rgba(255,255,255,.2);cursor:pointer;transition:.2s}
.dots button.on{background:var(--accent);width:14px;border-radius:3px}

.tile{position:relative;border-radius:18px;background:var(--fill);padding:10px 12px;cursor:pointer;overflow:hidden;display:flex;flex-direction:column;
  transition:background .2s,transform .2s var(--ease);box-shadow:inset 0 0 0 .5px rgba(255,255,255,.05)}
.tile:hover{background:rgba(255,255,255,.09)}
.tile:active{transform:scale(.97)}
.tile.w{grid-column:span 2}.tile.b{grid-column:span 2;grid-row:span 2}
.tile.icon{align-items:center;justify-content:center;color:var(--text)}
.tile.icon svg{opacity:.92}
.fh{display:flex;align-items:center;gap:6px;font-size:12px;font-weight:600;height:20px}
.fh>svg{color:var(--text-2)}
.fh-r{margin-left:auto;font-size:11px;color:var(--text-3);font-weight:500}
.mini{margin-left:auto;width:22px;height:22px;border:0;border-radius:6px;background:none;color:var(--text-3);display:grid;place-items:center;cursor:pointer}
.mini:hover{background:var(--fill-2);color:var(--text)}
.t-row{display:flex;align-items:center;gap:6px;margin-top:auto}
.t-big{font-size:28px;font-weight:600;letter-spacing:-.03em;font-variant-numeric:tabular-nums;flex:1;text-align:center}
.tb{width:24px;height:24px;border:0;border-radius:7px;background:var(--fill);color:var(--text-2);display:grid;place-items:center;cursor:pointer}
.tb:hover{background:var(--fill-2);color:var(--text)}
.tb:disabled{opacity:.3;cursor:default}
.tplay{width:34px;height:34px;border-radius:50%;border:0;background:var(--accent);color:var(--ink);display:grid;place-items:center;cursor:pointer;flex:none;transition:transform .15s}
.tplay:active{transform:scale(.9)}
.f-empty{margin:auto;font-size:12px;color:var(--text-3)}
.f-bot{margin-top:auto;display:flex;flex-direction:column;gap:1px;min-width:0}
.f-bot b{font-size:12.5px;font-weight:600}
.f-bot span{font-size:11px;color:var(--text-3)}
.clamp{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.clip-list{display:flex;flex-direction:column;gap:5px;margin-top:8px}
.clip-i{font-size:11.5px;color:var(--text-2);padding:7px 9px;border-radius:9px;background:rgba(255,255,255,.04);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.m-top{display:flex;gap:10px;align-items:center}
.m-art{width:36px;height:36px;border-radius:9px;background:linear-gradient(150deg,color-mix(in srgb,var(--accent) 55%,#222),#141416);flex:none}
.m-txt{min-width:0;display:flex;flex-direction:column}
.m-txt b{font-size:12.5px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.m-txt span{font-size:11px;color:var(--text-3)}
.m-bot{display:flex;align-items:center;gap:8px;margin-top:auto}
.m-time{font-size:10.5px;color:var(--text-3);font-variant-numeric:tabular-nums;width:30px}
.track-bar{flex:1;height:3px;border-radius:3px;background:var(--fill-2);overflow:hidden}
.track-bar i{display:block;height:100%;background:var(--text);border-radius:3px;transition:width .3s}
.m-ctl{display:flex;gap:2px}
.m-ctl button{width:22px;height:22px;border:0;background:none;color:var(--text);display:grid;place-items:center;cursor:pointer;border-radius:6px}
.m-ctl button:hover{background:var(--fill-2)}
.ring-row{display:flex;align-items:center;gap:12px;height:100%;min-width:0}
.ring-t{min-width:0}
.ring-t b{display:block;font-size:12.5px;font-weight:600}
.ring-t span{display:block;font-size:11px;color:var(--text-3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.clock-f{display:flex;flex-direction:column;align-items:center;justify-content:center;height:100%;gap:6px}
.clock-f svg{width:128px;height:128px}
.clock-f span{font-size:11.5px;color:var(--text-3)}
.tile.wallt{background-size:cover;background-position:center;justify-content:flex-end}
.tile.wallt::before{content:"";position:absolute;inset:0;background:linear-gradient(transparent 30%,rgba(0,0,0,.55))}
.tile.wallt>*{position:relative}
.icol{display:flex;flex-direction:column;align-items:center;gap:7px}
.cust-l{width:34px;height:34px;border-radius:10px;background:var(--fill-2);display:grid;place-items:center;font-weight:700;font-size:15px}
.toggle{width:36px;height:20px;border-radius:999px;border:0;background:#2c2c30;position:relative;cursor:pointer;flex:none;transition:background .2s}
.toggle::after{content:"";position:absolute;top:2px;left:2px;width:16px;height:16px;border-radius:50%;background:#8e8e93;transition:transform .25s var(--ease),background .2s}
.toggle.on{background:var(--accent)}
.toggle.on::after{transform:translateX(16px);background:var(--ink)}
.toggle.sm{width:30px;height:18px;margin-left:auto}
.toggle.sm::after{width:14px;height:14px}
.toggle.sm.on::after{transform:translateX(12px)}

/* view chrome */
.view{padding:10px 18px 16px;display:flex;flex-direction:column}
.view.swap .v-body,.view.swap .v-head{animation:vin .35s var(--ease)}
@keyframes vin{from{opacity:0;transform:translateY(4px)}}
.v-head{display:flex;align-items:center;gap:8px;height:30px;margin-bottom:10px;flex:none}
.v-title{font-size:13.5px;font-weight:600;flex:1}
.v-act{display:flex;align-items:center;gap:6px}
.v-meta{font-size:11.5px;color:var(--text-3);margin-right:4px}
.v-body{flex:1;min-height:0;position:relative}
.iconbtn{width:28px;height:28px;border:0;border-radius:8px;background:none;color:var(--text-2);display:grid;place-items:center;cursor:pointer;flex:none}
.iconbtn:hover{background:var(--fill);color:var(--text)}
.iconbtn.sm{width:24px;height:24px}
.btn{height:30px;padding:0 12px;border-radius:9px;border:0;background:var(--fill-2);color:var(--text);font:500 12.5px var(--font);cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:6px;transition:.15s;white-space:nowrap}
.btn:hover{background:rgba(255,255,255,.15)}
.btn.primary{background:var(--accent);color:var(--ink)}
.btn.primary:hover{filter:brightness(1.08)}
.btn.ghost{background:none;color:var(--text-2)}
.btn.ghost:hover{background:var(--fill);color:var(--text)}
.btn.sm{height:26px;padding:0 10px;font-size:12px}
.input{height:32px;border-radius:9px;border:1px solid var(--line);background:rgba(255,255,255,.04);color:var(--text);font:13px var(--font);padding:0 11px;outline:none;width:100%}
.input:focus{border-color:rgba(255,255,255,.24)}
textarea.input{height:100%;padding:10px 12px;resize:none;line-height:1.55}
.mono{font-family:var(--mono)!important;font-size:12px!important}
.seg{display:inline-flex;padding:2px;border-radius:9px;background:rgba(255,255,255,.05);flex:none}
.seg button{border:0;background:none;color:var(--text-3);font:500 12px var(--font);padding:5px 10px;border-radius:7px;cursor:pointer;transition:.15s}
.seg button:hover{color:var(--text-2)}
.seg button.on{background:var(--fill-2);color:var(--text)}
.empty-s{height:100%;display:grid;place-items:center;text-align:center;color:var(--text-3);font-size:12.5px;line-height:1.5}
.empty-s svg{margin:0 auto 10px;color:var(--text-3)}
.empty-s .btn{margin-top:12px}
.list{height:100%;overflow:auto;display:flex;flex-direction:column;gap:2px}
.li{display:flex;align-items:center;gap:10px;padding:9px 10px;border-radius:10px;cursor:pointer}
.li:hover{background:var(--fill)}
.li-main{flex:1;min-width:0}
.li-main .t{font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.li-sub{font-size:11px;color:var(--text-3);margin-top:2px;display:block}
.li .iconbtn{opacity:0}.li:hover .iconbtn{opacity:1}
.clamp2{font-size:13px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;line-height:1.4}
.note{font-size:11.5px;color:var(--text-3);line-height:1.5}

/* tool layouts */
.ocr,.shot{display:grid;grid-template-columns:260px 1fr;gap:14px;height:100%}
.ocr-l{border:1.5px dashed rgba(255,255,255,.14);border-radius:14px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:16px;text-align:center}
.ocr-l p{font-size:12px;color:var(--text-3);line-height:1.5}
.ocr-r{display:flex;flex-direction:column;gap:8px;min-height:0}
.ocr-r textarea{flex:1}
.bar{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:11.5px;color:var(--text-3)}
.shot{grid-template-columns:1fr 170px}
.shot-prev{border-radius:14px;background:rgba(255,255,255,.03);overflow:hidden;display:grid;place-items:center;min-height:0}
.shot-prev img{max-width:100%;max-height:100%;display:block}
.shot-side{display:flex;flex-direction:column;gap:6px}
.shot-side .meta{font-size:11.5px;color:var(--text-3);margin-bottom:4px}
.colorv{display:grid;grid-template-columns:150px 1fr;gap:16px;height:100%}
.sw{border-radius:16px;box-shadow:inset 0 0 0 .5px rgba(255,255,255,.15)}
.c-info{display:flex;flex-direction:column;gap:10px;min-width:0}
.c-val{display:flex;align-items:center;justify-content:space-between;height:30px;padding:0 10px;border-radius:9px;background:var(--fill);font:12.5px var(--mono);cursor:pointer}
.c-val:hover{background:var(--fill-2)}
.c-val span{color:var(--text-3);font-family:var(--font);font-size:11.5px}
.shades{display:flex;gap:4px}
.shades i,.c-hist i{flex:1;height:22px;border-radius:6px;cursor:pointer}
.c-hist{display:flex;gap:4px}
.c-hist i{flex:none;width:22px;border-radius:50%;box-shadow:inset 0 0 0 .5px rgba(255,255,255,.2)}

.phone{display:grid;grid-template-columns:176px 1fr;gap:18px;height:100%}
.ph-left{display:flex;flex-direction:column;gap:8px;align-items:center}
.ph-dev{width:160px;flex:1;border-radius:26px;background:#0e0e12;box-shadow:inset 0 0 0 4px #1c1c21,inset 0 0 0 5px #2a2a30;padding:10px;position:relative;overflow:hidden}
.ph-scr{position:absolute;inset:5px;border-radius:22px;overflow:hidden;background:linear-gradient(170deg,color-mix(in srgb,var(--accent) 35%,#1b1b22),#0b0b0e 75%);display:flex;flex-direction:column;align-items:center}
.ph-isl{width:50px;height:14px;border-radius:10px;background:#000;margin-top:7px}
.ph-time{font-size:38px;font-weight:600;letter-spacing:-.03em;margin-top:18px}
.ph-date{font-size:11px;color:rgba(255,255,255,.7)}
.ph-apps{display:grid;grid-template-columns:repeat(4,1fr);gap:9px;padding:16px 12px;width:100%}
.ph-apps i{aspect-ratio:1;border-radius:9px;background:rgba(255,255,255,.14);display:grid;place-items:center;color:#fff}
.ph-nav{display:flex;gap:4px}
.ph-right{display:flex;flex-direction:column;gap:10px;min-width:0;min-height:0}
.ph-body{flex:1;min-height:0;display:flex;flex-direction:column;gap:9px;overflow:auto}
.card{display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:12px;background:var(--fill)}
.card b{font-size:13px;font-weight:600;display:block}
.card span{font-size:11.5px;color:var(--text-3)}
.okdot{width:7px;height:7px;border-radius:50%;background:#3dd68c;margin-left:auto}
.dz{border:1.5px dashed rgba(255,255,255,.14);border-radius:12px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:7px;padding:12px;font-size:12px;color:var(--text-3);transition:.2s;flex:none}
.notch.dragging .dz,.notch.dragging .ocr-l,.notch.dragging .space{border-color:var(--accent);background:var(--fill)}
.sendrow{display:flex;align-items:center;gap:8px;flex:none}
.sendrow>span{display:flex;align-items:center;gap:6px;font-size:12px;color:var(--text-2);white-space:nowrap}
.tlabel{font-size:11px;color:var(--text-3);font-weight:500}
.tr{display:flex;align-items:center;gap:10px;font-size:12px}
.tr-n{width:150px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tr-s{width:34px;text-align:right;color:var(--text-3);font-size:11px}
.tr-empty{display:flex;align-items:center;gap:7px;font-size:12px;color:var(--text-3);padding:6px 2px}
.ntf{display:flex;gap:10px;padding:10px 12px;border-radius:12px;background:var(--fill);align-items:flex-start}
.ntf .ap{width:28px;height:28px;border-radius:8px;background:var(--fill-2);display:grid;place-items:center;font-size:12px;font-weight:700;flex:none}
.ntf b{font-size:12.5px;font-weight:600}
.ntf p{font-size:12px;color:var(--text-2);margin-top:1px}
.ntf small{font-size:10.5px;color:var(--text-3);margin-left:6px;font-weight:400}
.setup{display:flex;gap:16px;align-items:center}
.setup .qrbox{width:130px;height:130px;flex:none;border-radius:14px;overflow:hidden}
.setup ol{font-size:12.5px;color:var(--text-2);line-height:1.9;padding-left:18px}

.calc{display:grid;grid-template-columns:180px 1fr;gap:14px;height:100%}
.c-tape{overflow:auto;display:flex;flex-direction:column;gap:2px;border-right:1px solid var(--line);padding-right:10px}
.c-tape div{padding:6px 8px;border-radius:8px;cursor:pointer;text-align:right}
.c-tape div:hover{background:var(--fill)}
.c-tape small{display:block;font-size:11px;color:var(--text-3);font-family:var(--mono)}
.c-tape b{font-size:14px;font-weight:600}
.c-main{display:flex;flex-direction:column;gap:8px}
.c-disp{text-align:right;padding:2px 6px 4px}
.c-expr{font:12.5px var(--mono);color:var(--text-3);height:18px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;direction:rtl}
.c-res{font-size:34px;font-weight:600;letter-spacing:-.03em;font-variant-numeric:tabular-nums;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.keys{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;flex:1}
.k{border:0;border-radius:12px;background:var(--fill);font-size:16px;font-weight:500;cursor:pointer;transition:background .12s,transform .12s}
.k:hover{background:var(--fill-2)}
.k:active{transform:scale(.95)}
.k.op{background:rgba(255,255,255,.1);color:var(--accent);font-size:18px}
.k.eq{background:var(--accent);color:var(--ink)}
.k.fn{color:var(--text-2)}

.qr{display:grid;grid-template-columns:270px 1fr;gap:20px;height:100%}
.qr-prev{border-radius:16px;overflow:hidden;display:grid;place-items:center;background:repeating-conic-gradient(#141418 0 25%,#1a1a1f 0 50%) 0 0/14px 14px}
.qr-prev svg{width:100%;height:100%}
.qr-ctl{display:grid;grid-template-columns:78px 1fr;gap:9px 12px;align-items:center;align-content:start}
.qr-ctl label{font-size:12px;color:var(--text-3)}
.swatches{display:flex;gap:7px}
.swatches i{width:22px;height:22px;border-radius:50%;cursor:pointer;box-shadow:inset 0 0 0 .5px rgba(255,255,255,.2);transition:transform .15s}
.swatches i.on{box-shadow:0 0 0 2px #000,0 0 0 3.5px var(--text)}
.qr-actions{grid-column:1/-1;display:flex;gap:8px;margin-top:6px}

.voice{display:grid;grid-template-columns:1fr 290px;gap:16px;height:100%}
.v-rec{display:flex;flex-direction:column;gap:10px;min-width:0}
.v-rec canvas{width:100%;height:0;flex:1 1 0;min-height:0;border-radius:14px;background:rgba(255,255,255,.03)}
.v-recrow{display:flex;align-items:center;gap:14px}
.recbtn{width:46px;height:46px;border-radius:50%;border:2px solid rgba(255,255,255,.85);background:none;display:grid;place-items:center;cursor:pointer;flex:none}
.recbtn i{width:32px;height:32px;border-radius:50%;background:var(--red);transition:all .25s var(--ease)}
.recbtn.on i{width:16px;height:16px;border-radius:4px}
.v-time{font-size:20px;font-weight:600;font-variant-numeric:tabular-nums}
.v-sub{font-size:11.5px;color:var(--text-3)}
.v-list{overflow:auto}
.v-list .li{cursor:default}
.playb{width:28px;height:28px;border-radius:50%;border:0;background:var(--fill-2);display:grid;place-items:center;cursor:pointer;flex:none}

.space{height:calc(100% - 22px);border:1.5px dashed transparent;border-radius:14px;overflow:auto;transition:.2s}
.sp-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(104px,1fr));gap:8px}
.fcard{position:relative;border-radius:12px;padding:8px;cursor:pointer;display:flex;flex-direction:column;gap:6px;transition:background .15s;animation:pop .45s var(--spring) both}
.fcard:hover{background:var(--fill)}
@keyframes pop{from{opacity:0;transform:scale(.7)}}
.fthumb{height:68px;border-radius:9px;background:rgba(255,255,255,.05) center/cover;display:grid;place-items:center;font-size:10px;font-weight:700;color:var(--text-2);letter-spacing:.04em}
.fcard .nm{font-size:11.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fcard .sz{font-size:10.5px;color:var(--text-3)}
.fcard .acts{position:absolute;top:12px;right:12px;display:flex;gap:3px;opacity:0;transition:.15s}
.fcard:hover .acts{opacity:1}
.fcard .acts button{width:22px;height:22px;border-radius:6px;border:0;background:rgba(0,0,0,.7);color:#fff;display:grid;place-items:center;cursor:pointer}
.sp-foot{height:22px;display:flex;align-items:flex-end;justify-content:space-between;font-size:11px;color:var(--text-3)}

.wall{display:grid;grid-template-columns:1fr 220px;gap:18px;height:100%}
.wall-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;align-content:start;overflow:auto}
.wthumb{aspect-ratio:16/10;border-radius:10px;background:center/cover;cursor:pointer;position:relative;box-shadow:inset 0 0 0 .5px rgba(255,255,255,.12);transition:transform .2s var(--ease)}
.wthumb:hover{transform:scale(1.03)}
.wthumb.on{box-shadow:0 0 0 2px #000,0 0 0 3.5px var(--accent)}
.wthumb span{position:absolute;left:8px;bottom:6px;font-size:11px;font-weight:600;text-shadow:0 1px 4px rgba(0,0,0,.6)}
.wall-side{display:flex;flex-direction:column;gap:12px}
.acc{display:flex;align-items:center;gap:10px}
.acc-sw{width:36px;height:36px;border-radius:10px;background:var(--accent)}
.acc b{font-size:12.5px;display:block}.acc span{font:11.5px var(--mono);color:var(--text-3)}

.build{display:grid;grid-template-columns:1fr 250px;gap:14px;height:100%}
.b-form{display:flex;flex-direction:column;gap:8px;min-height:0}
.b-form textarea{flex:1}
.b-row{display:flex;align-items:center;gap:8px}
.b-hint{flex:1;font-size:11px;color:var(--text-3);line-height:1.4}
.b-prev{border-radius:14px;background:rgba(255,255,255,.03);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;padding:12px}
.b-prev .tilep{width:102px;height:96px;border-radius:18px;background:var(--fill);overflow:hidden}
.b-prev .tilep.w{width:212px}
.b-prev iframe,.custom iframe{width:100%;height:100%;border:0;background:transparent;color-scheme:normal}
.custom{height:100%;border-radius:14px;background:rgba(255,255,255,.03);overflow:hidden}

/* search */
.search{padding:12px 16px 8px;display:flex;flex-direction:column}
.s-input{display:flex;align-items:center;gap:10px;height:42px;padding:0 4px;border-bottom:1px solid var(--line);margin-bottom:8px;color:var(--text-3)}
.s-input input{flex:1;min-width:0;border:0;background:none;outline:none;color:var(--text);font:400 17px var(--font);letter-spacing:-.015em}
.s-input input::placeholder{color:var(--text-3)}
.s-pre{font-size:12px;color:var(--text-2);background:var(--fill-2);padding:3px 8px;border-radius:6px;white-space:nowrap;max-width:200px;overflow:hidden;text-overflow:ellipsis}
.s-pre:empty{display:none}
.s-scope{display:flex;gap:4px;margin-bottom:6px}
.chip{border:0;background:none;color:var(--text-3);font:500 12px var(--font);padding:4px 10px;border-radius:7px;cursor:pointer}
.chip:hover{color:var(--text-2)}
.chip.on{background:var(--fill-2);color:var(--text)}
.s-res{flex:1;overflow:auto;min-height:0}
.res{display:flex;align-items:center;gap:10px;height:40px;padding:0 10px;border-radius:9px;cursor:pointer}
.res.sel{background:var(--fill-2)}
.ri{width:26px;height:26px;border-radius:7px;background:var(--fill);display:grid;place-items:center;color:var(--text-2);flex:none;font-size:8px;font-weight:700;letter-spacing:.02em}
.rx{flex:1;min-width:0}
.rn{font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rn b{color:var(--accent);font-weight:600}
.rp{font-size:11px;color:var(--text-3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;direction:rtl;text-align:left}
.rk{font-size:11px;color:var(--text-3);flex:none}
.s-head{font-size:11px;color:var(--text-3);font-weight:500;padding:8px 10px 4px}
.s-foot{display:flex;align-items:center;gap:8px;height:36px;border-top:1px solid var(--line);font-size:11px;color:var(--text-3);margin-top:6px}
.s-foot #sInfo{flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.roots{display:flex;gap:4px;overflow:auto;max-width:300px}
.root{display:flex;align-items:center;gap:5px;height:24px;padding:0 4px 0 8px;border-radius:7px;background:var(--fill);font-size:11px;color:var(--text-2);white-space:nowrap;cursor:pointer}
.root.need{color:#ffb347}
.root button{border:0;background:none;color:var(--text-3);cursor:pointer;display:grid;place-items:center;width:16px;height:16px;border-radius:4px}
.root button:hover{color:var(--text);background:var(--fill-2)}

/* overlay for region select */
#overlay{position:fixed;inset:0;z-index:100;background:rgba(0,0,0,.88);display:none;place-items:center;cursor:crosshair}
#overlay.on{display:grid}
#ovImg{display:block;user-select:none;-webkit-user-drag:none;border-radius:6px;opacity:.75}
#ovSel{position:fixed;border:1.5px solid #fff;box-shadow:0 0 0 9999px rgba(0,0,0,.35);border-radius:4px;display:none;pointer-events:none}
.ov-bar{position:fixed;top:18px;left:50%;transform:translateX(-50%);display:flex;align-items:center;gap:10px;padding:6px 6px 6px 14px;border-radius:12px;background:rgba(28,28,32,.9);border:1px solid var(--line);font-size:12.5px;color:var(--text-2);cursor:default}

.toast{position:fixed;bottom:76px;left:50%;transform:translate(-50%,10px);opacity:0;z-index:120;padding:9px 14px;border-radius:10px;background:rgba(24,24,28,.92);
  border:1px solid var(--line);font-size:13px;transition:.25s var(--ease);pointer-events:none;backdrop-filter:blur(20px)}
.toast.show{opacity:1;transform:translate(-50%,0)}
.hintbar{position:fixed;bottom:24px;left:50%;transform:translateX(-50%);display:flex;align-items:center;gap:18px;padding:8px 8px 8px 16px;border-radius:12px;
  background:rgba(16,16,20,.6);border:1px solid var(--line);backdrop-filter:blur(30px);-webkit-backdrop-filter:blur(30px);font-size:12px;color:var(--text-3);z-index:30;white-space:nowrap}
.hintbar span{display:flex;align-items:center;gap:5px}

/* ---- teleprompter ---- */
.tpf{display:flex;align-items:center;gap:10px;margin-top:auto}
.tpf-t{flex:1;font-size:12.5px;color:var(--text-2);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.golive{display:flex;align-items:center;gap:6px;height:30px;padding:0 12px 0 10px;border:0;border-radius:999px;background:var(--accent);color:var(--ink);font:600 12px var(--font);cursor:pointer;flex:none;transition:transform .15s}
.golive:active{transform:scale(.94)}
.tps{display:grid;grid-template-columns:210px 1fr;gap:14px;height:100%}
.tps-tray{display:flex;flex-direction:column;min-height:0;overflow:auto;border-right:1px solid var(--line);padding-right:10px}
.tray-h{display:flex;align-items:center;justify-content:space-between;font-size:11px;font-weight:500;color:var(--text-3);padding:0 4px 6px;min-height:24px}
.tray-list{display:flex;flex-direction:column;gap:2px}
.tray-i{display:flex;align-items:center;gap:9px;padding:7px 8px;border-radius:9px;cursor:pointer;color:var(--text-2)}
.tray-i:hover{background:var(--fill)}
.tray-i.on{background:var(--fill-2);color:var(--text)}
.tray-i>div{flex:1;min-width:0}
.tray-i b{display:block;font-size:12.5px;font-weight:500;color:var(--text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tray-i span{font-size:10.5px;color:var(--text-3)}
.tray-i .iconbtn{opacity:0}.tray-i:hover .iconbtn{opacity:1}
.tps-ed{display:flex;flex-direction:column;gap:8px;min-height:0}
.tps-ed textarea{flex:1}
.tp-link{flex:1;display:flex;flex-direction:column;gap:10px}
.tps-bar{display:flex;align-items:center;gap:8px}
.tps-bar .sp{flex:1}
.vf{display:flex;align-items:center;gap:7px;font-size:12px;color:var(--text-2);cursor:pointer;white-space:nowrap}
.tpl{padding:12px 24px 0;display:flex;flex-direction:column}
.tpl-head{display:flex;align-items:center;justify-content:space-between;height:24px;font-size:11.5px;color:var(--text-3);position:relative}
.tpl-st{display:flex;align-items:center;gap:7px;color:var(--text-2)}
.tpl-title,.tpl-ctl{position:absolute;left:50%;transform:translateX(-50%);transition:opacity .2s}
.tpl-title{max-width:260px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tpl-ctl{display:flex;align-items:center;gap:2px;opacity:0;pointer-events:none}
.notch:hover .tpl-ctl{opacity:1;pointer-events:auto}.notch:hover .tpl-title{opacity:0}
.tpl-ctl button{width:26px;height:24px;border:0;border-radius:7px;background:none;color:var(--text-2);display:grid;place-items:center;cursor:pointer;font-size:15px}
.tpl-ctl button:hover{background:var(--fill-2);color:var(--text)}
.tpl-ctl button.on{color:var(--accent)}
.tpl-ctl span{font-size:11.5px;color:var(--text-2);min-width:30px;text-align:center;font-variant-numeric:tabular-nums}
.tpl-left{font-variant-numeric:tabular-nums}
.tpl-view{height:96px;margin-top:6px;overflow:hidden;-webkit-mask:linear-gradient(transparent,#000 24%,#000 72%,transparent);mask:linear-gradient(transparent,#000 24%,#000 72%,transparent)}
.tpl-text{font-size:21px;line-height:30px;font-weight:500;letter-spacing:-.015em;transition:transform .45s var(--ease);padding-top:3px}
.tpl-text span{color:rgba(255,255,255,.5);transition:color .2s}
.tpl-text span.past{color:rgba(255,255,255,.24)}
.tpl-text span.now{color:#fff}
.tpl-text span.hl{font-weight:700}
.tpl-text span.hl.now{color:var(--accent)}
.tpl-prog{position:absolute;left:28px;right:28px;bottom:9px;height:2px;border-radius:2px;background:var(--fill-2);overflow:hidden}
.tpl-prog i{display:block;height:100%;width:0;background:var(--accent);transition:width .3s}
.glow{width:7px;height:7px;border-radius:50%;background:var(--accent);animation:glow 1.6s ease-out infinite;flex:none}
@keyframes glow{0%{box-shadow:0 0 0 0 color-mix(in srgb,var(--accent) 60%,transparent)}100%{box-shadow:0 0 0 7px transparent}}

/* ---- reminder alert ---- */
.alertp{display:flex;align-items:center;gap:14px;padding:6px 26px 0;border-radius:0 0 28px 28px;background:linear-gradient(100deg,#0d2a47 0%,#151b52 55%,#2e1764 100%);overflow:hidden}
.al-ic{width:40px;height:40px;display:grid;place-items:center;flex:none}
.al-tx{flex:1;min-width:0}
.al-tx b{display:block;font-size:17px;font-weight:700;letter-spacing:-.02em}
.al-tx span{font-size:13px;color:rgba(235,235,245,.6)}
.al-r{position:relative;display:flex;align-items:center;justify-content:flex-end;min-width:150px}
.al-time{font-size:20px;font-weight:700;font-variant-numeric:tabular-nums;transition:opacity .2s}
.al-act{position:absolute;right:0;display:flex;gap:6px;opacity:0;pointer-events:none;transition:opacity .2s}
.notch:hover .al-act{opacity:1;pointer-events:auto}.notch:hover .al-time{opacity:0}
.ic-moon{color:#ffd36b}.ic-drop{color:#6cb6ff}.ic-pill{color:#ff8fa3}.ic-call{color:#5fe0a0}.ic-walk{color:#ffb35c}.ic-bell{color:var(--accent)}

/* ---- reminders ---- */
.rf{display:flex;align-items:center;gap:10px;margin-top:auto;min-width:0}
.rf-ic{width:30px;height:30px;border-radius:9px;background:var(--fill-2);display:grid;place-items:center;flex:none}
.rf-t{min-width:0}.rf-t b{display:block;font-size:12.5px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.rf-t span{font-size:11px;color:var(--text-3)}
.rem{display:grid;grid-template-columns:1fr 316px;gap:16px;height:100%}
.rm-i{cursor:default}.rm-i.off{opacity:.45}
.rm-time{font-size:15px;font-weight:600;font-variant-numeric:tabular-nums}
.rem-form{display:flex;flex-direction:column;gap:8px;padding-left:16px;border-left:1px solid var(--line)}
.rm-icons{display:flex;gap:5px}
.rm-icons button{flex:1;height:30px;border-radius:8px;border:0;background:var(--fill);display:grid;place-items:center;cursor:pointer}
.rm-icons button.on{box-shadow:inset 0 0 0 1.5px currentColor;background:var(--fill-2)}
input[type=time]{color-scheme:dark}
.rem-form .seg button{padding:5px 8px}

/* ---- weather ---- */
.wf{display:flex;align-items:center;gap:10px;height:100%;min-width:0}
.wf-t b{display:block;font-size:26px;font-weight:600;letter-spacing:-.03em;line-height:1.05}
.wf-t span{font-size:11px;color:var(--text-3);white-space:nowrap}
.wf-r{margin-left:auto;text-align:right;min-width:0}
.wf-r b{display:block;font-size:12px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:84px}
.wf-r span{font-size:10.5px;color:var(--text-3);white-space:nowrap}
.wx{display:grid;grid-template-columns:210px 1fr;gap:18px;height:100%}
.wx-now{display:flex;flex-direction:column;gap:2px;min-height:0}
.wx-city{font-size:13px;font-weight:600}
.wx-big{display:flex;align-items:center;gap:10px;margin:2px 0}
.wx-big span{font-size:46px;font-weight:600;letter-spacing:-.04em;line-height:1}
.wx-desc{font-size:13px;color:var(--text-2)}.wx-hl{font-size:12px;color:var(--text-3)}
.wx-stats{display:grid;grid-template-columns:1fr 1fr;gap:8px 12px;margin-top:auto}
.wx-stats span{display:block;font-size:10.5px;color:var(--text-3)}.wx-stats b{font-size:13px;font-weight:600}
.wx-right{display:flex;flex-direction:column;gap:6px;min-width:0}
.wx-lbl{font-size:11px;color:var(--text-3);font-weight:500}
.wx-hours{display:grid;grid-template-columns:repeat(12,1fr);gap:2px}
.wh,.wd{display:flex;flex-direction:column;align-items:center;gap:4px;padding:6px 0;border-radius:10px;font-size:11px;color:var(--text-3)}
.wh.now{background:var(--fill)}
.wh b,.wd b{font-size:12.5px;color:var(--text);font-weight:600}
.wh small,.wd small{font-size:10px;color:#6cb6ff}
.wx-days{display:grid;grid-template-columns:repeat(5,1fr);gap:6px}
.wd{background:var(--fill);border-radius:12px;padding:8px 0}
.wd em{font-style:normal;color:var(--text-3);font-weight:500;margin-left:4px}
.wx-src{font-size:10.5px;color:var(--text-3);margin-top:auto;text-align:right}
.wx-search{position:relative}
.wx-search .input{height:28px;width:170px;font-size:12px}
.wx-drop{position:absolute;top:32px;right:0;width:240px;max-height:220px;overflow:auto;background:#141418;border:1px solid var(--line);border-radius:10px;padding:4px;display:none;z-index:5}
.wx-drop.on{display:block}
.wx-drop div{padding:7px 9px;border-radius:7px;cursor:pointer}
.wx-drop div:hover{background:var(--fill-2)}
.wx-drop b{display:block;font-size:12.5px;font-weight:500}.wx-drop span{font-size:11px;color:var(--text-3)}
.mirror{height:100%;border-radius:16px;overflow:hidden;background:#0d0d10}
.mirror video{width:100%;height:100%;object-fit:cover;transform:scaleX(-1)}

/* ---- pets ---- */
.tile.ghost{background:none;box-shadow:inset 0 0 0 1px rgba(255,255,255,.07);align-items:center;justify-content:center;color:var(--text-3)}
.tile.ghost:hover{color:var(--text);background:var(--fill)}
.xpbar{height:4px;border-radius:4px;background:var(--fill-2);overflow:hidden}
.xpbar i{display:block;height:100%;background:var(--accent);border-radius:4px;transition:width .4s}
.petf{display:flex;flex-direction:column;height:100%;gap:6px}
.petf-s{flex:1;display:grid;place-items:center;min-height:0}
.petf-s svg{width:108px;height:108px}
.petf-n{display:flex;justify-content:space-between;align-items:baseline;font-size:12.5px}
.petf-n span{font-size:11px;color:var(--text-3)}
.pet{overflow:visible}
.pet .bob{animation:bob 3.2s ease-in-out infinite;transform-origin:50% 90%;transform-box:fill-box}
@keyframes bob{50%{transform:translateY(-2px) scale(1.01,.99)}}
.pet .eyes-o{animation:pblink 4.6s infinite;transform-origin:center;transform-box:fill-box}
@keyframes pblink{0%,93%,100%{transform:scaleY(1)}96%{transform:scaleY(.08)}}
.pet .eyes-h{display:none}
.pet.happy .eyes-o{display:none}.pet.happy .eyes-h{display:inline}
.pet.happy .bob{animation:hop .45s var(--ease) 2}
@keyframes hop{40%{transform:translateY(-7px) scale(1.05,.95)}}
.pet .pupils{transform:translate(var(--px,0),var(--py,0));transition:transform .15s}
.pet .star{animation:tw 2.2s ease-in-out infinite}@keyframes tw{50%{opacity:.15}}
.pet .halo{animation:halo 3s ease-in-out infinite}@keyframes halo{50%{transform:translateY(-2px)}}
.pet .flick{animation:flick 1.3s ease-in-out infinite;transform-origin:50% 90%;transform-box:fill-box}
@keyframes flick{25%{transform:scale(1.03,.97) skewX(2deg)}50%{transform:scale(.98,1.04) skewX(-2deg)}75%{transform:scale(1.02,.99)}}
.pet .spark{animation:rise 2.4s linear infinite}.pet .s1{animation-delay:-.6s}.pet .s2{animation-delay:-1.2s}.pet .s3{animation-delay:-1.8s}
@keyframes rise{0%{transform:translateY(0);opacity:0}20%{opacity:1}100%{transform:translateY(-24px);opacity:0}}
.pet .scan{animation:scan 2.4s linear infinite}@keyframes scan{to{transform:translateY(26px)}}
.pet .led{animation:blink 1.4s infinite}
.peek{position:fixed;top:32px;left:50%;transform:translateX(-50%);z-index:19;width:70px;height:62px;pointer-events:none}
.peek-clip{position:absolute;inset:0;overflow:hidden}
.peek-in{width:70px;height:70px;transform:translateY(-100%);transition:transform .7s var(--spring);pointer-events:auto;cursor:pointer}
.peek.show .peek-in{transform:translateY(-38%)}
.peek.show.more .peek-in{transform:translateY(-12%)}
.peek-in svg{width:100%;height:100%}
.bubble{position:absolute;left:76px;top:12px;white-space:nowrap;padding:7px 11px;border-radius:12px 12px 12px 4px;background:rgba(24,24,28,.92);border:1px solid var(--line);font-size:12px;opacity:0;transform:translateY(-4px) scale(.95);transform-origin:left top;transition:.3s var(--ease);backdrop-filter:blur(20px)}
.bubble.on{opacity:1;transform:none}
.heart{position:fixed;z-index:60;pointer-events:none;color:#ff6b9a;animation:heart .9s var(--ease) forwards}
@keyframes heart{from{opacity:1;transform:translate(-50%,-50%) scale(.6)}to{opacity:0;transform:translate(-50%,-170%) scale(1.3)}}
.petv{display:grid;grid-template-columns:230px 1fr;gap:18px;height:100%}
.pet-stage{border-radius:16px;background:radial-gradient(80% 60% at 50% 85%,color-mix(in srgb,var(--accent) 16%,transparent),transparent 70%),rgba(255,255,255,.03);display:grid;place-items:center;cursor:pointer;position:relative}
.pet-stage svg{width:150px;height:150px;position:relative;z-index:1}
.pet-stage::after{content:"";position:absolute;bottom:calc(50% - 78px);width:86px;height:10px;border-radius:50%;background:rgba(0,0,0,.5);filter:blur(4px)}
.pet-info{display:flex;flex-direction:column;gap:8px;min-width:0}
.pi-top{display:flex;align-items:center;gap:10px}
.pi-name{background:none;border:0;outline:none;color:var(--text);font:600 17px var(--font);letter-spacing:-.02em;width:150px;field-sizing:content;min-width:40px;max-width:220px}
.lv{font-size:11px;color:var(--ink);background:var(--accent);padding:2px 8px;border-radius:999px;font-weight:600}
.xp{display:flex;align-items:center;gap:10px;font-size:11px;color:var(--text-3)}.xp .xpbar{flex:1}
.pi-stats{font-size:11.5px;color:var(--text-3)}
.pi-lbl{font-size:11px;color:var(--text-3);font-weight:500}
.pet-grid{display:grid;grid-template-columns:repeat(6,1fr);gap:6px}
.pcard{position:relative;border-radius:12px;background:var(--fill);padding:6px 4px 5px;display:flex;flex-direction:column;align-items:center;gap:2px;cursor:pointer;font-size:10.5px;color:var(--text-2);transition:background .15s}
.pcard:hover{background:var(--fill-2)}
.pcard.on{box-shadow:inset 0 0 0 1.5px var(--accent);color:var(--text)}
.pcard svg{width:40px;height:40px}
.pcard.lock svg{opacity:.55}
.pro-b{position:absolute;top:4px;right:4px;font-size:8px;font-weight:800;padding:1px 4px;border-radius:4px;background:linear-gradient(90deg,#ffcf4a,#ff8a3d);color:#000;z-index:1}
.pro-card{display:flex;align-items:center;gap:10px;padding:9px 12px;border-radius:12px;background:linear-gradient(100deg,rgba(124,92,255,.16),rgba(255,138,61,.1));border:1px solid rgba(255,255,255,.08);margin-top:auto}
.pro-card b{font-size:12.5px;display:block}.pro-card span{font-size:11px;color:var(--text-2)}
.pro-card>div{flex:1;min-width:0}
.seg button:disabled{opacity:.35;cursor:default}
</style>
</head>
<body>
<div id="wall"></div>

<div class="menubar">
  <div class="l"><b>NotchAI</b><span>File</span><span>Edit</span><span>View</span><span>Window</span></div>
  <div class="r">
    <svg width="16" height="12" viewBox="0 0 16 12" fill="none" stroke="#fff" stroke-width="1.4" stroke-linecap="round"><path d="M1 4.2a10 10 0 0 1 14 0M3.4 6.8a6.5 6.5 0 0 1 9.2 0M5.8 9.3a3 3 0 0 1 4.4 0"/></svg>
    <svg width="24" height="12" viewBox="0 0 24 12"><rect x=".5" y=".5" width="20" height="11" rx="3" fill="none" stroke="#fff" stroke-opacity=".5"/><rect x="2" y="2" width="14" height="8" rx="1.5" fill="#fff"/><path d="M22 4v4" stroke="#fff" stroke-opacity=".5" stroke-linecap="round"/></svg>
    <span id="clock"></span>
  </div>
</div>

<div class="notch" id="notch">
  <div class="cam" id="cam"></div>

  <div class="pane hello" data-pane="hello" id="hello">
    <svg viewBox="0 0 170 80"><path pathLength="1" d="M6 62 C18 58 30 44 34 26 C37 12 31 6 28 16 C25 30 24 48 24 64 C27 50 34 41 41 42 C48 43 46 56 48 61 C51 66 57 61 61 55 C66 50 76 47 75 41 C74 36 64 39 62 49 C60 58 66 65 75 62 C84 58 92 40 93 24 C94 10 86 9 86 22 C86 38 86 54 91 61 C95 66 101 60 105 52 C111 40 115 26 114 16 C113 7 106 10 106 23 C106 39 106 55 111 61 C116 66 121 59 124 51 C126 44 133 41 137 46 C141 52 136 63 128 62 C121 61 122 49 130 46 C137 44 145 46 160 40"/></svg>
    <small>Welcome to NotchAI</small>
  </div>

  <div class="pane live" data-pane="live"><div class="lv" id="lvL"></div><div id="lvR"></div></div>

  <div class="pane home" data-pane="home">
    <div class="h-head">
      <span class="h-date" id="hDate"></span>
      <div class="h-act">
        <button class="hbtn" id="hSearch"><i data-ic="search" data-s="14"></i><kbd>Alt F</kbd></button>
        <button class="hbtn" id="hPin" title="Keep open"><i data-ic="pin" data-s="14"></i></button>
      </div>
    </div>
    <div class="pages" id="pages"><div class="track" id="track"></div></div>
    <div class="h-foot"><span id="flabel"></span><div class="dots" id="dots"></div></div>
  </div>

  <div class="pane view" data-pane="view" id="viewPane"></div>

  <div class="pane tpl" data-pane="tp">
    <div class="tpl-head"><span class="tpl-st" id="tpSt"></span><span class="tpl-title" id="tpTitleL"></span>
      <div class="tpl-ctl" id="tpCtl"><button data-tp="slow" title="Slower (Ctrl Alt Down)">−</button><span id="tpWpmL">140</span><button data-tp="fast" title="Faster (Ctrl Alt Up)">+</button><button data-tp="pause" id="tpPause" title="Pause (Ctrl Alt Space)"></button><button data-tp="voice" id="tpVoiceB" title="Voice follow"><i data-ic="mic" data-s="14"></i></button><button data-tp="stop" title="Stop (Esc)"><i data-ic="x" data-s="14"></i></button></div>
      <span class="tpl-left" id="tpLeft"></span></div>
    <div class="tpl-view"><div class="tpl-text" id="tpText"></div></div>
    <div class="tpl-prog"><i id="tpBar"></i></div>
  </div>

  <div class="pane alertp" data-pane="alert"><div class="al-ic" id="alIc"></div><div class="al-tx"><b id="alT"></b><span id="alS"></span></div>
    <div class="al-r"><span class="al-time" id="alTime"></span><div class="al-act"><button class="btn sm" id="alSnooze">Snooze 5m</button><button class="btn sm primary" id="alDone">Done</button></div></div></div>

  <div class="pane search" data-pane="search">
    <div class="s-input"><i data-ic="search" data-s="18"></i><span class="s-pre" id="sPre"></span><input id="sQ" placeholder="Search files, folders and tools" autocomplete="off" spellcheck="false"><kbd>Esc</kbd></div>
    <div class="s-scope" id="sScope"><button class="chip on" data-sc="all">All</button><button class="chip" data-sc="files">This PC</button><button class="chip" data-sc="space">Notch Space</button><button class="chip" data-sc="tools">Tools</button></div>
    <div class="s-res" id="sRes"></div>
    <div class="s-foot"><span id="sInfo"></span><div class="roots" id="sRoots"></div><button class="btn sm" id="sAdd"><i data-ic="folder" data-s="13"></i>Add folder</button></div>
  </div>
</div>

<div class="peek" id="peek"><div class="peek-clip"><div class="peek-in" id="peekIn"></div></div><div class="bubble" id="bubble"></div></div>

<input type="file" id="dirIn" webkitdirectory multiple hidden>

<div id="overlay"><img id="ovImg" alt=""><div id="ovSel"></div>
  <div class="ov-bar">Drag over the area you want<button class="btn sm" id="ovFull">Use whole screen</button><button class="btn sm ghost" id="ovCancel">Cancel</button></div>
</div>

<div class="toast" id="toast"></div>
<div class="hintbar">
  <span>Hover the notch</span>
  <span><kbd>Alt</kbd><kbd>F</kbd> or <kbd>Ctrl</kbd><kbd>K</kbd> to search</span>
  <span>Drop files anywhere to save them</span>
  <button class="btn sm ghost" id="replay">Replay hello</button>
</div>

<script>
/* ================= helpers ================= */
const $=(s,r=document)=>r.querySelector(s),$$=(s,r=document)=>[...r.querySelectorAll(s)];
const notch=$('#notch');
const esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const fmtT=s=>{s=Math.max(0,Math.floor(s));return `${Math.floor(s/60)}:${String(s%60).padStart(2,'0')}`};
const fmtB=b=>b<1024?b+' B':b<1048576?(b/1024).toFixed(1)+' KB':b<1073741824?(b/1048576).toFixed(1)+' MB':(b/1073741824).toFixed(2)+' GB';
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,8);
const clamp=(v,a,b)=>Math.min(b,Math.max(a,v));
const ago=t=>{const s=(Date.now()-t)/1000;return s<60?'just now':s<3600?Math.floor(s/60)+'m ago':s<86400?Math.floor(s/3600)+'h ago':new Date(t).toLocaleDateString('en',{day:'numeric',month:'short'})};
const ext=n=>{const i=n.lastIndexOf('.');return i>0?n.slice(i+1,i+5).toUpperCase():'FILE'};
const store={get(k,d){try{const v=localStorage.getItem('notchai.'+k);return v==null?d:JSON.parse(v)}catch{return d}},set(k,v){try{localStorage.setItem('notchai.'+k,JSON.stringify(v))}catch{}}};
let tt;function toast(m){const t=$('#toast');t.textContent=m;t.classList.add('show');clearTimeout(tt);tt=setTimeout(()=>t.classList.remove('show'),2000)}
function download(blob,name){const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),4000)}
const scripts={};function loadScript(src){return scripts[src]??=new Promise((res,rej)=>{const s=document.createElement('script');s.src=src;s.onload=res;s.onerror=rej;document.head.append(s)})}

const I={
 timer:'<path d="M5 3h14M5 21h14M7 3v1.5c0 3 5 5.5 5 7.5s-5 4.5-5 7.5V21M17 3v1.5c0 3-5 5.5-5 7.5s5 4.5 5 7.5V21"/>',
 reset:'<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>',
 minus:'<path d="M5 12h14"/>',plus:'<path d="M12 5v14M5 12h14"/>',
 clipboard:'<path d="M9 3h6v3H9z"/><path d="M15 4.5h2a2 2 0 0 1 2 2V19a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6.5a2 2 0 0 1 2-2h2"/>',
 textgrab:'<path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M9 9h6M12 9v7"/>',
 coffee:'<path d="M4 9h13v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z"/><path d="M17 10h1.5a2.5 2.5 0 0 1 0 5H17M8 3v3M12 3v3"/>',
 notes:'<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
 pipette:'<path d="M14.5 6.5l3 3M5 19l1-4 8.5-8.5 3 3L9 18z"/><path d="M14 4l1.5-1.5a2.1 2.1 0 0 1 3 3L20 7l-2 2-4-4z"/>',
 shot:'<rect x="4" y="5" width="16" height="14" rx="2" stroke-dasharray="3 2.6"/>',
 phone:'<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/>',
 calc:'<rect x="5" y="3" width="14" height="18" rx="2.5"/><path d="M8.5 7h7"/><path d="M8.5 11h0M12 11h0M15.5 11h0M8.5 14.5h0M12 14.5h0M15.5 14.5h0M8.5 18h0M12 18h0M15.5 18h0" stroke-width="2.2"/>',
 mic:'<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
 qr:'<rect x="4" y="4" width="6" height="6" rx="1.2"/><rect x="14" y="4" width="6" height="6" rx="1.2"/><rect x="4" y="14" width="6" height="6" rx="1.2"/><path d="M14 14h2v2h-2zM18 18h2v2h-2zM18 14h2M14 19v1"/>',
 wallpaper:'<rect x="3" y="4" width="18" height="16" rx="2.5"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-9 9"/>',
 search:'<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
 cloud:'<path d="M7 18a4.5 4.5 0 0 1-.6-8.96A6 6 0 0 1 18 9.6 4.2 4.2 0 0 1 17.5 18z"/>',
 back:'<path d="M15 5l-7 7 7 7"/>',x:'<path d="M6 6l12 12M18 6L6 18"/>',
 download:'<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
 trash:'<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
 copy:'<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
 folder:'<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
 file:'<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/>',
 pin:'<path d="M12 17v5M8 3h8l-1 6 4 4H5l4-4z"/>',
 send:'<path d="M21 3L10 14M21 3l-7 18-4-7-7-4z"/>',
 upload:'<path d="M12 16V5M7 10l5-5 5 5M5 20h14"/>',
 bell:'<path d="M6 16v-5a6 6 0 0 1 12 0v5l2 2H4zM10 21h4"/>',
 music:'<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>',
 home:'<circle cx="12" cy="12" r="7"/>',
 app:'<rect x="4" y="4" width="16" height="16" rx="4"/>',
 code:'<path d="M8 7l-5 5 5 5M16 7l5 5-5 5M14 4l-4 16"/>',
 tool:'<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.5-.5-.5-2.5z"/>',
 todo:'<path d="M4 6l2 2 4-4M4 14l2 2 4-4M13 7h7M13 15h7"/>',
 prompter:'<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M7 8h10M7 12h6M12 16v4M8 20h8"/>',
 link:'<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
 moon:'<path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5z"/>',
 drop:'<path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z"/>',
 pill:'<path d="M10.5 20.5a5 5 0 0 1-7-7l6-6a5 5 0 0 1 7 7z"/><path d="M8.5 8.5l7 7"/>',
 call:'<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"/>',
 walk:'<circle cx="13" cy="4.5" r="1.8"/><path d="M9 21l2.5-6 2.5 2v4M7.5 11.5l3-3.5 3 2 3 1.5M11.5 15l1-6"/>',
 paw:'<circle cx="6.5" cy="10" r="1.8"/><circle cx="10.5" cy="6" r="1.8"/><circle cx="15.5" cy="6.5" r="1.8"/><circle cx="18.5" cy="11" r="1.6"/><path d="M8.5 17.5c0-3 2.5-5.5 4.5-5.5s4 2.5 4 5c0 2-1.5 3-3 2.5-1-.3-1.5-.3-2.5 0-1.8.6-3-.3-3-2z"/>',
 locate:'<circle cx="12" cy="12" r="3"/><circle cx="12" cy="12" r="7"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>',
 sparkle:'<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 15l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7z"/>',
 camera:'<circle cx="12" cy="10" r="6"/><circle cx="12" cy="10" r="2.2"/><path d="M8 20h8M12 16v4"/>',
 open:'<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>'
};
const svg=(n,s=18)=>`<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${I[n]||''}</svg>`;
const PLAY='<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M7 4.5v15l12-7.5z"/></svg>';
const PAUSE='<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z"/></svg>';
const PREV='<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><path d="M6 5h2v14H6zM20 5v14L9 12z"/></svg>';
const NEXT='<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><path d="M16 5h2v14h-2zM4 5v14l11-7z"/></svg>';
function ring(f,label,s=38){const c=94.25;return `<svg class="ring" width="${s}" height="${s}" viewBox="0 0 36 36"><circle cx="18" cy="18" r="15" fill="none" stroke="rgba(255,255,255,.1)" stroke-width="3.2"/><circle cx="18" cy="18" r="15" fill="none" style="stroke:var(--accent)" stroke-width="3.2" stroke-linecap="round" stroke-dasharray="${Math.max(.02,f)*c} ${c}" transform="rotate(-90 18 18)"/><text x="18" y="21.5" text-anchor="middle" font-size="9.5" font-weight="600" fill="#f2f2f4" font-family="inherit">${label}</text></svg>`}

/* IndexedDB: Notch Space, memos and remembered folders */
const db=(()=>{let p;const open=()=>p??=new Promise((res,rej)=>{const r=indexedDB.open('notchai',1);r.onupgradeneeded=()=>['space','memos','dirs'].forEach(s=>r.result.objectStoreNames.contains(s)||r.result.createObjectStore(s,{keyPath:'id'}));r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)});
 const tx=async(s,m,fn)=>{const d=await open();return new Promise((res,rej)=>{const t=d.transaction(s,m),q=fn(t.objectStore(s));t.oncomplete=()=>res(q?.result);t.onerror=()=>rej(t.error)})};
 return{all:s=>tx(s,'readonly',st=>st.getAll()),put:(s,v)=>tx(s,'readwrite',st=>st.put(v)),del:(s,id)=>tx(s,'readwrite',st=>st.delete(id))}})();

/* spring physics → CSS linear() */
(function(){if(!CSS.supports('transition-timing-function','linear(0, 1)'))return;let x=0,v=0,t=0;const dt=1/120,p=[];
 while(t<2.5){v+=(-230*(x-1)-21*v)*dt;x+=v*dt;t+=dt;p.push(x);if(Math.abs(x-1)<.0005&&Math.abs(v)<.005)break}
 const st=Math.max(1,Math.floor(p.length/70)),s=[0];for(let i=st;i<p.length;i+=st)s.push(+p[i].toFixed(4));s.push(1);
 document.documentElement.style.setProperty('--spring',`linear(${s.join(',')})`);document.documentElement.style.setProperty('--dur',Math.round(p.length*dt*1000)+'ms')})();

/* ================= state ================= */
const SZ={idle:[190,32,12],live:[300,32,12],hello:[340,136,34],home:[800,300,32],search:[680,430,30],tp:[660,164,30],alert:[480,86,28]};
const VSZ={_:[800,330],phone:[820,410],qr:[800,350],calc:[620,370],color:[640,290],build:[820,400],custom:[600,340],voice:[800,340],teleprompter:[840,400],weather:[860,340],reminders:[840,350],pet:[820,350],mirror:[400,280]};
let state='idle',pinned=false,leaveT,helloT,curTool=null,cleanup=null,page=0;

function liveInfo(){if(rec.active)return{kind:'rec',text:fmtT((Date.now()-rec.start)/1000)};if(timer.running)return{kind:'timer',text:fmtT(timer.remaining())};return null}
const base=()=>liveInfo()?'live':'idle';
function set(s,o={}){
  if(state==='view'&&s!=='view'){cleanup?.();cleanup=null;curTool=null}
  if(state==='tp'&&s!=='tp')tpStop();
  const z=s==='view'?[...(VSZ[o.size]||VSZ._),30]:SZ[s];
  notch.style.setProperty('--w',z[0]+'px');notch.style.setProperty('--h',z[1]+'px');notch.style.setProperty('--r',z[2]+'px');
  notch.classList.toggle('open',!['idle','live'].includes(s));
  $$('.pane',notch).forEach(p=>p.classList.toggle('on',p.dataset.pane===s));
  $('#cam').style.opacity=['idle','live','home'].includes(s)?1:0;
  state=s;pinned=!!o.pin;$('#hPin').classList.toggle('on',pinned);peekSync();
  if(s==='hello')playHello();
  if(s==='live')renderLive();
  if(s==='home')renderFaces();
}
const refreshIdle=()=>{if(state==='idle'||state==='live')set(base())};
function ping(){notch.classList.remove('ping');void notch.offsetWidth;notch.classList.add('ping')}
function playHello(){const h=$('#hello');h.classList.remove('play');void h.offsetWidth;h.classList.add('play');clearTimeout(helloT);helloT=setTimeout(()=>{if(state==='hello'){set(base());setTimeout(()=>peekNow(`Hi, I'm ${pet.name}! Hover the notch.`),700)}},4200)}
function renderLive(){const i=liveInfo();if(!i)return;
  $('#lvL').innerHTML=i.kind==='rec'?'<span class="recdot"></span><span style="color:var(--text)">Recording</span>':svg('timer',14)+'<span>Timer</span>';
  $('#lvR').innerHTML=(i.kind==='rec'?'<div class="bars" style="display:inline-flex;margin-right:8px;vertical-align:middle"><i></i><i></i><i></i><i></i></div>':'')+i.text}

/* hover / dismiss */
notch.addEventListener('mouseenter',()=>{clearTimeout(leaveT);if(state==='idle'||state==='live')set('home')});
notch.addEventListener('mouseleave',()=>{if(state!=='home'||pinned)return;leaveT=setTimeout(()=>set(base()),380)});
document.addEventListener('mousedown',e=>{if(notch.contains(e.target)||e.target.closest('#overlay,.hintbar'))return;if(!['idle','live','hello','tp'].includes(state))set(base())});
document.addEventListener('keydown',e=>{
  if((e.altKey&&e.code==='KeyF')||((e.ctrlKey||e.metaKey)&&e.code==='KeyK')){e.preventDefault();state==='search'?set(base()):openSearch();return}
  if(state==='tp'&&e.ctrlKey&&e.altKey){if(e.code==='Space'){e.preventDefault();return tpCtl('pause')}if(e.key==='ArrowUp'||e.key==='ArrowDown'){e.preventDefault();return tpCtl(e.key==='ArrowUp'?'fast':'slow')}}
  if(e.key==='Escape'&&!['idle','live'].includes(state))set(base());
});
$('#hPin').onclick=()=>{pinned=!pinned;$('#hPin').classList.toggle('on',pinned);toast(pinned?'Notch stays open':'Notch folds away on leave')};
$('#hSearch').onclick=()=>openSearch();
$('#replay').onclick=()=>set('hello');

/* ================= tools ================= */
const TOOLS={
 teleprompter:{name:'Teleprompter',span:'w',face:faceTp,view:viewTp},
 weather:{name:'Weather',span:'w',face:faceWeather,view:viewWeather},
 pet:{name:'Your pet',span:'b',face:facePet,view:viewPet},
 reminders:{name:'Reminders',span:'w',face:faceRem,view:viewRem},
 mirror:{name:'Mirror',icon:'camera',view:viewMirror},
 timer:{name:'Timer',span:'w',face:faceTimer},
 media:{name:'Now playing',span:'w',face:faceMedia},
 clipboard:{name:'Clipboard',span:'b',face:faceClip,view:viewClip},
 textgrab:{name:'Grab text',icon:'textgrab',view:viewText},
 coffee:{name:'Coffee · keep awake',face:faceCoffee,action:toggleCoffee},
 notes:{name:'Notes',face:faceNotes,view:viewNotes},
 color:{name:'Color picker',icon:'pipette',view:viewColor},
 shot:{name:'Screenshot',icon:'shot',view:viewShot},
 phone:{name:'Phone link',icon:'phone',view:viewPhone},
 calc:{name:'Calculator',icon:'calc',view:viewCalc},
 voice:{name:'Voice memos',icon:'mic',view:viewVoice},
 qr:{name:'QR code',icon:'qr',view:viewQR},
 clock:{name:'Clock',span:'b',face:faceClock},
 space:{name:'Notch Space',span:'w',face:faceSpace,view:viewSpace},
 wallpaper:{name:'Wallpaper',face:faceWall,view:viewWall},
 search:{name:'Search files',face:()=>`<div class="icol" style="margin:auto">${svg('search',22)}<kbd>Alt F</kbd></div>`,action:()=>openSearch()},
 build:{name:'Build a tile',icon:'code',view:viewBuild},
 todo:{name:'To-do',span:'w',face:faceTodo,view:viewTodo},
};
const PAGES=[['teleprompter','weather','pet','textgrab','reminders','timer','color'],['media','clipboard','coffee','notes','shot','phone','calc','voice','qr','search'],['clock','space','todo','wallpaper','build','mirror']];
function pagesList(){const ps=PAGES.map(p=>[...p]);let cells=11;const extra=[];
  for(const c of customs){const k='c_'+c.id,sz=c.size==='w'?2:1;if(!extra.length&&cells+sz<=14){ps[2].push(k);cells+=sz}else extra.push(k)}
  for(let i=cells;i<14;i++)ps[2].push('_ghost');for(let i=0;i<extra.length;i+=7)ps.push(extra.slice(i,i+7));return ps}
let customs=store.get('customs',[]);
function syncCustoms(){Object.keys(TOOLS).filter(k=>k.startsWith('c_')).forEach(k=>delete TOOLS[k]);
  customs.forEach(c=>TOOLS['c_'+c.id]={name:c.name,span:c.size,custom:c,face:()=>c.size==='w'?`<iframe sandbox="allow-scripts" style="width:100%;height:100%;border:0;pointer-events:none" srcdoc="${esc(frameDoc(c.code))}"></iframe>`:`<div class="icol" style="margin:auto"><div class="cust-l">${esc(c.name[0]||'?')}</div><span style="font-size:11px;color:var(--text-3)">${esc(c.name)}</span></div>`,view:viewCustom,size:'custom'})}
syncCustoms();

function renderFaces(){
  const pages=pagesList();
  page=Math.min(page,pages.length-1);
  $('#track').innerHTML=pages.map(p=>`<div class="page">${p.map(tileHTML).join('')}</div>`).join('');
  $('#track').style.transform=`translateX(${-page*100}%)`;
  $('#dots').innerHTML=pages.map((_,i)=>`<button class="${i===page?'on':''}" data-page="${i}"></button>`).join('');
  $('#hDate').textContent=new Date().toLocaleDateString('en',{weekday:'long',day:'numeric',month:'long'});
  tickFaces();
}
function tileHTML(k){if(k==='_ghost')return `<div class="tile ghost" data-tool="build" title="Add your own tile">${svg('plus',16)}</div>`;const t=TOOLS[k];const cls=(t.span==='w'?'w ':t.span==='b'?'b ':'')+(t.face?'':'icon')+(k==='wallpaper'?' wallt':'');
  const st=k==='wallpaper'?` style="background-image:url(${wallThumb()})"`:'';
  return `<div class="tile ${cls}" data-tool="${k}"${st}>${t.face?t.face():svg(t.icon,22)}</div>`}
function goPage(i){const n=$$('.page').length;page=clamp(i,0,n-1);$('#track').style.transform=`translateX(${-page*100}%)`;$$('#dots button').forEach((b,j)=>b.classList.toggle('on',j===page))}
$('#dots').onclick=e=>{const b=e.target.closest('[data-page]');if(b)goPage(+b.dataset.page)};
let wheelLock=0;$('#pages').addEventListener('wheel',e=>{const d=Math.abs(e.deltaX)>Math.abs(e.deltaY)?e.deltaX:e.deltaY;if(Math.abs(d)<12||Date.now()<wheelLock)return;wheelLock=Date.now()+550;goPage(page+(d>0?1:-1))},{passive:true});
$('#track').addEventListener('mouseover',e=>{const t=e.target.closest('.tile');$('#flabel').textContent=t?TOOLS[t.dataset.tool]?.name||'':''});
$('#track').addEventListener('mouseleave',()=>$('#flabel').textContent='');
$('#track').addEventListener('click',e=>{
  const a=e.target.closest('[data-act]');if(a){e.stopPropagation();return act(a.dataset.act)}
  const t=e.target.closest('.tile');if(t)openTool(t.dataset.tool)});
function act(a){
  if(a[0]==='t')return tAct(a);
  if(a==='mplay')media.playing=!media.playing;
  if(a==='mnext'||a==='mprev'){media.i=(media.i+(a==='mnext'?1:TRACKS.length-1))%TRACKS.length;media.pos=0}
  if(a==='coffee')return toggleCoffee();
  if(a==='golive')return startLive();
  renderFaces();
}
function openTool(k){const t=TOOLS[k];if(!t)return;if(t.action)return t.action();if(!t.view)return;
  cleanup?.();cleanup=null;curTool=k;
  const el=$('#viewPane');
  el.innerHTML=`<div class="v-head"><button class="iconbtn" data-back title="Back">${svg('back',16)}</button><div class="v-title">${esc(t.name)}</div><div class="v-act" id="vAct"></div></div><div class="v-body" id="vBody"></div>`;
  el.classList.remove('swap');void el.offsetWidth;el.classList.add('swap');
  set('view',{size:t.size||k,pin:true});curTool=k;
  $('[data-back]',el).onclick=()=>set('home');
  cleanup=t.view($('#vBody'),$('#vAct'),t)||null;
}

/* ---- per-second refresh: only paints when the notch is open (folds to zero work) ---- */
function tickFaces(){if(state!=='home')return;
  const tt=$('#tTime');if(tt)tt.textContent=fmtT(timer.remaining());
  const mp=$('#mPos');if(mp){mp.textContent=fmtT(media.pos);$('#mBar').style.width=media.pos/TRACKS[media.i].len*100+'%'}
  const h=$('#hS');if(h){const d=new Date(),s=d.getSeconds(),m=d.getMinutes()+s/60,hr=(d.getHours()%12)+m/60;
    h.setAttribute('transform',`rotate(${s*6} 50 50)`);$('#hM').setAttribute('transform',`rotate(${m*6} 50 50)`);$('#hH').setAttribute('transform',`rotate(${hr*30} 50 50)`)}
}
setInterval(()=>{if(media.playing){media.pos++;if(media.pos>=TRACKS[media.i].len){media.i=(media.i+1)%TRACKS.length;media.pos=0}}
  dueCheck();
  if(state==='home')tickFaces();else if(state==='live')renderLive();
  $('#clock').textContent=new Date().toLocaleString('en',{weekday:'short',day:'numeric',month:'short',hour:'numeric',minute:'2-digit'})},1000);

/* ---- Timer ---- */
const timer={dur:store.get('tdur',1500),left:0,running:false,end:0,to:null,remaining(){return this.running?Math.max(0,Math.ceil((this.end-Date.now())/1000)):this.left}};timer.left=timer.dur;
function faceTimer(){return `<div class="fh">${svg('timer',13)}<span>Timer</span><button class="mini" data-act="treset" title="Reset">${svg('reset',12)}</button></div>
 <div class="t-row"><button class="tb" data-act="tminus" ${timer.running?'disabled':''}>${svg('minus',13)}</button><div class="t-big" id="tTime">${fmtT(timer.remaining())}</div><button class="tb" data-act="tplus" ${timer.running?'disabled':''}>${svg('plus',13)}</button><button class="tplay" data-act="ttoggle">${timer.running?PAUSE:PLAY}</button></div>`}
function tAct(a){
  if(a==='ttoggle'){if(timer.running){timer.left=timer.remaining();timer.running=false;clearTimeout(timer.to)}else{if(timer.left<=0)timer.left=timer.dur;timer.end=Date.now()+timer.left*1000;timer.running=true;timer.to=setTimeout(tDone,timer.left*1000)}}
  else if(a==='treset'){timer.running=false;clearTimeout(timer.to);timer.left=timer.dur}
  else if(!timer.running){timer.dur=clamp(timer.dur+(a==='tplus'?60:-60),60,5940);timer.left=timer.dur;store.set('tdur',timer.dur)}
  renderFaces()}
function tDone(){pet.focus++;addXP(25);timer.running=false;timer.left=timer.dur;chime();toast('Timer finished');ping();if(state==='home')renderFaces();refreshIdle()}
function chime(){try{const c=new AudioContext();[880,1320].forEach((f,i)=>{const o=c.createOscillator(),g=c.createGain();o.frequency.value=f;o.connect(g);g.connect(c.destination);const t=c.currentTime+i*.18;g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(.15,t+.02);g.gain.exponentialRampToValueAtTime(.001,t+.6);o.start(t);o.stop(t+.65)})}catch{}}

/* ---- Now playing (sample) ---- */
const TRACKS=[{t:'Late Night Focus Mix',a:'Lo-fi Radio',len:2598},{t:'Morning Pages',a:'Quiet Keys',len:214},{t:'Deep Work',a:'Ambient Works',len:1810}];
const media={i:0,pos:973,playing:true};
function faceMedia(){const tr=TRACKS[media.i];return `<div class="m-top"><div class="m-art"></div><div class="m-txt"><b>${tr.t}</b><span>${tr.a}</span></div></div>
 <div class="m-bot"><span class="m-time" id="mPos">${fmtT(media.pos)}</span><div class="track-bar"><i id="mBar" style="width:${media.pos/tr.len*100}%"></i></div><div class="m-ctl"><button data-act="mprev">${PREV}</button><button data-act="mplay">${media.playing?PAUSE:PLAY}</button><button data-act="mnext">${NEXT}</button></div></div>`}

/* ---- Clipboard history ---- */
let clips=store.get('clips',[]);const clipL=new Set();
function saveClips(){store.set('clips',clips);clipL.forEach(f=>f());if(state==='home')renderFaces()}
function addClip(t){if(!t||!t.trim())return;clips=[{t,at:Date.now()},...clips.filter(c=>c.t!==t)].slice(0,50);saveClips()}
async function copyText(t){try{await navigator.clipboard.writeText(t)}catch{const a=document.createElement('textarea');a.value=t;document.body.append(a);a.select();document.execCommand('copy');a.remove()}addClip(t);toast('Copied')}
document.addEventListener('copy',()=>setTimeout(()=>{const a=document.activeElement;let t='';if(a&&/^(TEXTAREA|INPUT)$/.test(a.tagName)&&typeof a.selectionStart==='number')t=a.value.slice(a.selectionStart,a.selectionEnd);else t=String(getSelection());addClip(t)}));
addEventListener('focus',async()=>{try{if((await navigator.permissions.query({name:'clipboard-read'})).state==='granted')addClip(await navigator.clipboard.readText())}catch{}});
function faceClip(){return `<div class="fh">${svg('clipboard',13)}<span>Clipboard</span><span class="fh-r">${clips.length||''}</span></div>`+(clips.length?`<div class="clip-list">${clips.slice(0,4).map(c=>`<div class="clip-i">${esc(c.t.slice(0,120))}</div>`).join('')}</div>`:'<div class="f-empty">Copy something</div>')}
function viewClip(b,a){
  a.innerHTML=`<button class="btn sm" id="cPaste">${svg('clipboard',13)}Read clipboard</button><button class="btn sm ghost" id="cClear">Clear</button>`;
  const draw=()=>{b.innerHTML=clips.length?`<div class="list">${clips.map((c,i)=>`<div class="li" data-i="${i}" title="Click to copy"><div class="li-main"><div class="clamp2">${esc(c.t.slice(0,400))}</div><span class="li-sub">${ago(c.at)} · ${c.t.length} characters</span></div><button class="iconbtn sm" data-del="${i}">${svg('x',13)}</button></div>`).join('')}</div>`:`<div class="empty-s"><div>${svg('clipboard',22)}Copy anything and it lands here.<br>Click an item to copy it again.</div></div>`};
  draw();clipL.add(draw);
  b.onclick=e=>{const d=e.target.closest('[data-del]');if(d){clips.splice(+d.dataset.del,1);return saveClips()}const li=e.target.closest('.li');if(li)copyText(clips[+li.dataset.i].t)};
  $('#cPaste').onclick=async()=>{try{const t=await navigator.clipboard.readText();t?addClip(t):toast('Clipboard is empty')}catch{toast('Allow clipboard access to read it')}};
  $('#cClear').onclick=()=>{clips=[];saveClips()};
  return()=>clipL.delete(draw)}

/* ---- Coffee (keep screen awake) ---- */
const coffee={on:false,lock:null};
function faceCoffee(){return `<div class="fh">${svg('coffee',15)}<button class="toggle sm ${coffee.on?'on':''}" data-act="coffee"></button></div><div class="f-bot"><b>Coffee</b><span>${coffee.on?'Screen awake':'Off'}</span></div>`}
async function toggleCoffee(){
  if(coffee.on){coffee.on=false;try{await coffee.lock?.release()}catch{}coffee.lock=null;toast('Screen can sleep again')}
  else{if(!('wakeLock' in navigator)){toast('Keep-awake is not supported in this browser');return}try{coffee.lock=await navigator.wakeLock.request('screen');coffee.on=true;toast('Screen will stay awake')}catch{toast('Could not keep the screen awake')}}
  if(state==='home')renderFaces()}
document.addEventListener('visibilitychange',async()=>{if(coffee.on&&document.visibilityState==='visible'){try{coffee.lock=await navigator.wakeLock.request('screen')}catch{}}});

/* ---- Notes ---- */
let notes=store.get('notes','');
function faceNotes(){const l=notes.trim().split('\n')[0];return `<div class="fh">${svg('notes',13)}<span>Notes</span></div><div class="f-bot"><span class="clamp">${l?esc(l):'Write something'}</span></div>`}
function viewNotes(b,a){a.innerHTML='<span class="v-meta" id="nMeta"></span>';b.innerHTML='<textarea class="input" id="nTxt" placeholder="Write something…" spellcheck="false"></textarea>';
  const t=$('#nTxt'),m=$('#nMeta');t.value=notes;const meta=()=>m.textContent=`${(notes.match(/\S+/g)||[]).length} words · Saved`;meta();
  t.oninput=()=>{notes=t.value;store.set('notes',notes);meta()};setTimeout(()=>t.focus(),80)}

/* ---- To-do ---- */
let todos=store.get('todos',[{id:'a',t:'Ship the notch redesign',d:false},{id:'b',t:'Record the demo video',d:false},{id:'c',t:'Reply to client',d:true}]);
const saveTodos=()=>store.set('todos',todos);
function faceTodo(){const open=todos.filter(t=>!t.d),f=todos.length?(todos.length-open.length)/todos.length:0;
  return `<div class="ring-row">${ring(f,open.length)}<div class="ring-t"><b>To-do</b><span>${open[0]?esc(open[0].t):'All done'}</span></div></div>`}
function viewTodo(b,a){a.innerHTML='<span class="v-meta" id="tdMeta"></span>';
  b.innerHTML=`<div style="display:flex;flex-direction:column;gap:8px;height:100%"><input class="input" id="tdIn" placeholder="Add a task and press Enter"><div class="list" id="tdList"></div></div>`;
  const draw=()=>{$('#tdList').innerHTML=todos.map(t=>`<div class="li" data-id="${t.id}"><button class="iconbtn sm" data-tog style="${t.d?'color:var(--accent)':''}">${t.d?'<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="12" r="9"/><path d="M8 12l3 3 5-6" stroke="#000" stroke-width="2" fill="none" stroke-linecap="round"/></svg>':'<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="12" r="9"/></svg>'}</button><div class="li-main"><div class="t" style="${t.d?'color:var(--text-3);text-decoration:line-through':''}">${esc(t.t)}</div></div><button class="iconbtn sm" data-rm>${svg('x',13)}</button></div>`).join('');
    $('#tdMeta').textContent=`${todos.filter(t=>!t.d).length} left`};
  draw();
  $('#tdIn').onkeydown=e=>{if(e.key==='Enter'&&e.target.value.trim()){todos.unshift({id:uid(),t:e.target.value.trim(),d:false});e.target.value='';saveTodos();draw()}};
  $('#tdList').onclick=e=>{const li=e.target.closest('.li');if(!li)return;const t=todos.find(x=>x.id===li.dataset.id);
    if(e.target.closest('[data-rm]'))todos=todos.filter(x=>x!==t);else t.d=!t.d;saveTodos();draw()};
  setTimeout(()=>$('#tdIn').focus(),80)}

/* ---- Clock ---- */
function faceClock(){let ticks='';for(let i=0;i<12;i++)ticks+=`<line x1="50" y1="${i%3?9:7}" x2="50" y2="${i%3?13:15}" stroke="${i%3?'rgba(255,255,255,.3)':'#fff'}" stroke-width="${i%3?1.5:2.2}" stroke-linecap="round" transform="rotate(${i*30} 50 50)"/>`;
  return `<div class="clock-f"><svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="47" fill="rgba(255,255,255,.03)" stroke="rgba(255,255,255,.08)"/>${ticks}
  <line id="hH" x1="50" y1="50" x2="50" y2="28" stroke="#fff" stroke-width="3.2" stroke-linecap="round"/>
  <line id="hM" x1="50" y1="50" x2="50" y2="17" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/>
  <line id="hS" x1="50" y1="58" x2="50" y2="14" style="stroke:var(--accent)" stroke-width="1.2" stroke-linecap="round"/><circle cx="50" cy="50" r="2.6" style="fill:var(--accent)"/></svg>
  <span>${new Date().toLocaleDateString('en',{weekday:'short',day:'numeric',month:'short'})}</span></div>`}

/* ---- Screen capture + region select (shared by Grab text & Screenshot) ---- */
async function captureFrame(){const s=await navigator.mediaDevices.getDisplayMedia({video:true,audio:false});
  const v=document.createElement('video');v.srcObject=s;v.muted=true;await v.play();await new Promise(r=>setTimeout(r,180));
  const c=document.createElement('canvas');c.width=v.videoWidth;c.height=v.videoHeight;c.getContext('2d').drawImage(v,0,0);s.getTracks().forEach(t=>t.stop());return c}
async function grabRegion(){if(!navigator.mediaDevices?.getDisplayMedia){toast('Screen capture is not supported in this browser');return null}
  let f;try{f=await captureFrame()}catch{toast('Screen capture was cancelled');return null}return selectRegion(f)}
function selectRegion(cv){return new Promise(res=>{const ov=$('#overlay'),img=$('#ovImg'),sel=$('#ovSel');img.src=cv.toDataURL();sel.style.display='none';
  const r0=Math.min((innerWidth-80)/cv.width,(innerHeight-120)/cv.height,1);img.style.width=cv.width*r0+'px';img.style.height=cv.height*r0+'px';ov.classList.add('on');
  let st=null;
  const down=e=>{if(e.target.closest('.ov-bar'))return;const r=img.getBoundingClientRect();st={x:clamp(e.clientX,r.left,r.right),y:clamp(e.clientY,r.top,r.bottom),r};sel.style.display='block';move(e)};
  const move=e=>{if(!st)return;const r=st.r,x=clamp(e.clientX,r.left,r.right),y=clamp(e.clientY,r.top,r.bottom);Object.assign(sel.style,{left:Math.min(x,st.x)+'px',top:Math.min(y,st.y)+'px',width:Math.abs(x-st.x)+'px',height:Math.abs(y-st.y)+'px'})};
  const up=()=>{if(!st)return;const r=st.r,s=sel.getBoundingClientRect();st=null;if(s.width<6||s.height<6){sel.style.display='none';return}
    const k=cv.width/r.width,o=document.createElement('canvas');o.width=Math.round(s.width*k);o.height=Math.round(s.height*k);
    o.getContext('2d').drawImage(cv,(s.left-r.left)*k,(s.top-r.top)*k,o.width,o.height,0,0,o.width,o.height);done(o)};
  const key=e=>{if(e.key==='Escape'){e.stopPropagation();done(null)}else if(e.key==='Enter')done(cv)};
  const done=v=>{ov.classList.remove('on');ov.removeEventListener('mousedown',down);removeEventListener('mousemove',move);removeEventListener('mouseup',up);removeEventListener('keydown',key,true);res(v)};
  ov.addEventListener('mousedown',down);addEventListener('mousemove',move);addEventListener('mouseup',up);addEventListener('keydown',key,true);
  $('#ovFull').onclick=()=>done(cv);$('#ovCancel').onclick=()=>done(null)})}

/* ---- Grab text (OCR, runs locally with Tesseract.js) ---- */
let ocrBusy=false;
function viewText(b){
  b.innerHTML=`<div class="ocr"><div class="ocr-l"><button class="btn primary" id="oCap">${svg('textgrab',14)}Grab from screen</button><p>Pick a screen or window, then drag over any text, even text inside images or videos.<br><br>You can also paste or drop an image here.</p></div>
  <div class="ocr-r"><textarea class="input" id="oOut" placeholder="Text you grab appears here" spellcheck="false"></textarea><div class="bar"><span id="oStat">Runs on this device. Nothing is uploaded.</span><button class="btn sm" id="oCopy">${svg('copy',13)}Copy</button></div></div></div>`;
  $('#oCap').onclick=async()=>{const c=await grabRegion();if(c)ocr(c)};
  $('#oCopy').onclick=()=>{const t=$('#oOut').value.trim();t?copyText(t):toast('Nothing to copy yet')};
  const onPaste=e=>{const f=[...(e.clipboardData?.files||[])].find(f=>f.type.startsWith('image/'));if(f){e.preventDefault();ocr(f)}};
  document.addEventListener('paste',onPaste);return()=>document.removeEventListener('paste',onPaste)}
async function ocr(src){const stat=m=>{const s=$('#oStat');if(s)s.textContent=m};if(ocrBusy)return;ocrBusy=true;
  try{stat('Loading text engine…');await loadScript('https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js');
    const r=await Tesseract.recognize(src,'eng',{logger:m=>{if(m.status==='recognizing text')stat(`Reading… ${Math.round(m.progress*100)}%`)}});
    const t=r.data.text.trim();const o=$('#oOut');if(o)o.value=t;stat(t?`Found ${(t.match(/\S+/g)||[]).length} words`:'No text found');if(t){addClip(t)}}
  catch{stat('Could not load the text engine. Check your connection.')}ocrBusy=false}

/* ---- Screenshot ---- */
function viewShot(b){
  b.innerHTML=`<div class="shot"><div class="shot-prev" id="sPrev"><div class="empty-s"><div>${svg('shot',22)}Choose a screen, then drag over the area you want.<br><button class="btn primary" id="sGo">Capture</button></div></div></div><div class="shot-side" id="sSide"></div></div>`;
  const go=async()=>{const c=await grabRegion();if(c)show(c)};$('#sGo').onclick=go;
  function show(c){$('#sPrev').innerHTML=`<img src="${c.toDataURL()}" alt="">`;
    $('#sSide').innerHTML=`<div class="meta">${c.width} × ${c.height}px</div><button class="btn primary" id="sCopy">${svg('copy',13)}Copy</button><button class="btn" id="sSave">${svg('download',13)}Save PNG</button><button class="btn" id="sSpace">${svg('cloud',13)}Save to Space</button><button class="btn" id="sOcr">${svg('textgrab',13)}Grab text</button><button class="btn ghost" id="sAgain">New capture</button>`;
    const blob=()=>new Promise(r=>c.toBlob(r,'image/png'));const name=`Screenshot ${new Date().toLocaleString('en-GB').replace(/[/:,]/g,'-')}.png`;
    $('#sCopy').onclick=async()=>{try{await navigator.clipboard.write([new ClipboardItem({'image/png':blob()})]);toast('Screenshot copied')}catch{toast('Copy is blocked here. Use Save PNG.')}};
    $('#sSave').onclick=async()=>download(await blob(),name);
    $('#sSpace').onclick=async()=>addToSpace([new File([await blob()],name,{type:'image/png'})]);
    $('#sOcr').onclick=()=>{openTool('textgrab');ocr(c)};$('#sAgain').onclick=go}
  go()}

/* ---- Color picker ---- */
let colorHist=store.get('colors',[]);
const hex2rgb=h=>{h=h.replace('#','');if(h.length===3)h=h.split('').map(c=>c+c).join('');const n=parseInt(h,16);return[n>>16&255,n>>8&255,n&255]};
const rgb2hex=(r,g,b)=>'#'+[r,g,b].map(v=>Math.round(clamp(v,0,255)).toString(16).padStart(2,'0')).join('');
function rgb2hsl(r,g,b){r/=255;g/=255;b/=255;const M=Math.max(r,g,b),m=Math.min(r,g,b),l=(M+m)/2;let h=0,s=0;if(M!==m){const d=M-m;s=l>.5?d/(2-M-m):d/(M+m);h=M===r?(g-b)/d+(g<b?6:0):M===g?(b-r)/d+2:(r-g)/d+4;h*=60}return[h,s,l]}
function hsl2hex(h,s,l){const k=n=>(n+h/30)%12,a=s*Math.min(l,1-l),f=n=>l-a*Math.max(-1,Math.min(k(n)-3,Math.min(9-k(n),1)));return rgb2hex(f(0)*255,f(8)*255,f(4)*255)}
function normColor(c){if(c.startsWith('#'))return c.toLowerCase();const m=c.match(/\d+/g);return m?rgb2hex(+m[0],+m[1],+m[2]):'#ffffff'}
function viewColor(b,a){const has='EyeDropper' in window;
  a.innerHTML=has?`<button class="btn primary sm" id="cPick">${svg('pipette',13)}Pick from screen</button>`:`<label class="btn sm">Choose color<input type="color" id="cIn" hidden></label>`;
  b.innerHTML=`<div class="colorv"><div class="sw" id="cSw"></div><div class="c-info"><div id="cVals" style="display:flex;flex-direction:column;gap:5px"></div><div class="shades" id="cSh"></div><div class="c-hist" id="cHi"></div>${has?'':'<div class="note">Picking a pixel from anywhere on screen needs Chrome or Edge. The desktop app can pick from any app.</div>'}</div></div>`;
  const setC=hex=>{hex=normColor(hex);const[r,g,bb]=hex2rgb(hex),[h,s,l]=rgb2hsl(r,g,bb);$('#cSw').style.background=hex;
    const vals=[['HEX',hex.toUpperCase()],['RGB',`rgb(${r}, ${g}, ${bb})`],['HSL',`hsl(${Math.round(h)}, ${Math.round(s*100)}%, ${Math.round(l*100)}%)`]];
    $('#cVals').innerHTML=vals.map(v=>`<div class="c-val" data-c="${v[1]}">${v[1]}<span>${v[0]} · copy</span></div>`).join('');
    $('#cSh').innerHTML=[.12,.25,.38,.5,.62,.75,.88].map(L=>{const x=hsl2hex(h,s,L);return `<i style="background:${x}" data-set="${x}" title="${x}"></i>`}).join('');
    colorHist=[hex,...colorHist.filter(c=>c!==hex)].slice(0,12);store.set('colors',colorHist);
    $('#cHi').innerHTML=colorHist.map(c=>`<i style="background:${c}" data-set="${c}" title="${c}"></i>`).join('')};
  b.onclick=e=>{const v=e.target.closest('[data-c]');if(v)copyText(v.dataset.c);const s=e.target.closest('[data-set]');if(s)setC(s.dataset.set)};
  setC(colorHist[0]||'#e8e8ea');
  const pick=async()=>{try{const r=await new EyeDropper().open();setC(r.sRGBHex);copyText(normColor(r.sRGBHex).toUpperCase())}catch{}};
  if(has){$('#cPick').onclick=pick;pick()}else $('#cIn').oninput=e=>setC(e.target.value)}

/* ---- Phone link (interface preview; needs the phone app to go live) ---- */
let transfers=[],phTab='files',phMirror=false;
let alerts=[{a:'M',app:'Messages',t:'Riya',x:'Are we still on for 7?',time:'2m'},{a:'C',app:'Calendar',t:'Client call',x:'11:30 – 12:00 · Video meeting',time:'15m'},{a:'B',app:'Bank',t:'Payment received',x:'₹12,000 credited to your account',time:'1h'},{a:'@',app:'Mail',t:'Invoice #1042',x:'Your invoice is ready to download',time:'3h'}];
function phoneSend(name,size){const t={id:uid(),name,size,p:0};transfers.unshift(t);const iv=setInterval(()=>{t.p=Math.min(100,t.p+8+Math.random()*20);if(t.p>=100){clearInterval(iv);toast(`Sent ${name} to your phone`)}drawTransfers()},160);drawTransfers()}
function drawTransfers(){const el=$('#phTr');if(!el)return;el.innerHTML=transfers.length?transfers.slice(0,6).map(t=>`<div class="tr"><span class="tr-n">${esc(t.name)}</span><div class="track-bar"><i style="width:${t.p}%;background:var(--accent)"></i></div><span class="tr-s">${t.p>=100?'Sent':Math.round(t.p)+'%'}</span></div>`).join(''):`<div class="tr-empty">${svg('send',13)}Nothing sent yet</div>`}
function viewPhone(b,a){
  a.innerHTML=`<span class="v-meta" style="display:flex;align-items:center;gap:6px"><i class="okdot" style="margin:0"></i>Connected</span>`;
  b.innerHTML=`<div class="phone"><div class="ph-left"><div class="ph-dev"><div class="ph-scr" id="phScr"></div></div><div class="ph-nav"><button class="iconbtn sm" id="phLock" title="Lock screen">${svg('back',14)}</button><button class="iconbtn sm" id="phHome" title="Home screen">${svg('home',14)}</button><button class="iconbtn sm" id="phBell" title="Notifications">${svg('bell',14)}</button></div></div>
  <div class="ph-right"><div><div class="seg" id="phTabs"><button data-t="files">Files</button><button data-t="alerts">Alerts</button><button data-t="setup">Setup</button></div></div><div class="ph-body" id="phBody"></div></div></div>`;
  const scr=()=>{const d=new Date();$('#phScr').innerHTML=`<div class="ph-isl"></div>`+(phMirror?`<div class="ph-apps">${['phone','mic','music','calc','qr','notes','wallpaper','search','cloud','bell','pipette','timer','folder','send','code','todo'].map(i=>`<i>${svg(i,13)}</i>`).join('')}</div>`:`<div class="ph-time">${d.toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'})}</div><div class="ph-date">${d.toLocaleDateString('en',{weekday:'long',day:'numeric',month:'long'})}</div>`)};
  const tab=t=>{phTab=t;$$('#phTabs button').forEach(x=>x.classList.toggle('on',x.dataset.t===t));const B=$('#phBody');
    if(t==='files'){B.innerHTML=`<div class="card"><span style="color:var(--text-2)">${svg('phone',18)}</span><div><b>My phone</b><span>Connected over Wi-Fi · 78%</span></div><i class="okdot"></i></div>
      <div class="dz">${svg('upload',18)}<span>Drop files or folders here</span><label class="btn sm">${svg('folder',13)}Choose files<input type="file" multiple hidden id="phFile"></label></div>
      <div class="sendrow"><span>${svg('clipboard',14)}Send text</span><input class="input" id="phTxt" placeholder="Type or paste text"><button class="btn primary sm" id="phSend">${svg('send',12)}Send</button></div>
      <div class="tlabel">Transfers</div><div id="phTr" style="display:flex;flex-direction:column;gap:7px"></div>`;
      drawTransfers();$('#phFile').onchange=e=>[...e.target.files].forEach(f=>phoneSend(f.name,f.size));
      const send=()=>{const v=$('#phTxt').value.trim();if(!v)return;phoneSend('Text · '+v.slice(0,30),v.length);$('#phTxt').value=''};$('#phSend').onclick=send;$('#phTxt').onkeydown=e=>e.key==='Enter'&&send()}
    else if(t==='alerts'){B.innerHTML=alerts.length?`<div style="display:flex;justify-content:flex-end"><button class="btn sm ghost" id="aClr">Clear all</button></div>`+alerts.map((n,i)=>`<div class="ntf"><div class="ap">${n.a}</div><div style="flex:1;min-width:0"><b>${esc(n.t)}<small>${n.app} · ${n.time}</small></b><p>${esc(n.x)}</p></div><button class="iconbtn sm" data-dis="${i}">${svg('x',12)}</button></div>`).join(''):`<div class="empty-s"><div>${svg('bell',22)}No notifications from your phone</div></div>`;
      const c=$('#aClr');if(c)c.onclick=()=>{alerts=[];tab('alerts')};B.onclick=e=>{const d=e.target.closest('[data-dis]');if(d){alerts.splice(+d.dataset.dis,1);tab('alerts')}}}
    else{B.innerHTML=`<div class="setup"><div class="qrbox">${makeQR('notchai://pair?code='+uid(),{style:'rounded',corner:'rounded',fg:'#111214',bg:'white'})}</div><div><b style="font-size:13.5px">Pair your phone</b><ol><li>Install NotchAI on your phone</li><li>Open Link and scan this code</li><li>Keep both on the same Wi-Fi</li></ol><p class="note">This panel is a preview. Real pairing needs the NotchAI phone app.</p></div></div>`}};
  $('#phTabs').onclick=e=>{const x=e.target.closest('[data-t]');if(x)tab(x.dataset.t)};
  $('#phLock').onclick=()=>{phMirror=false;scr()};$('#phHome').onclick=()=>{phMirror=true;scr()};$('#phBell').onclick=()=>tab('alerts');
  scr();tab(phTab);const iv=setInterval(scr,15000);return()=>clearInterval(iv)}

/* ---- Calculator ---- */
let calcTape=store.get('tape',[]);
function viewCalc(b){let ex='';const K=['C','±','%','÷','7','8','9','×','4','5','6','−','1','2','3','+','0','.','⌫','='];
  b.innerHTML=`<div class="calc"><div class="c-tape" id="kTape"></div><div class="c-main"><div class="c-disp"><div class="c-expr" id="kEx"></div><div class="c-res" id="kRes">0</div></div><div class="keys">${K.map(k=>`<button class="k ${k==='='?'eq':'÷×−+'.includes(k)?'op':'C±%⌫'.includes(k)?'fn':''}" data-k="${k}">${k}</button>`).join('')}</div></div></div>`;
  const ev=s=>{const e=s.replace(/×/g,'*').replace(/÷/g,'/').replace(/−/g,'-').replace(/(\d+(?:\.\d+)?)%/g,'($1/100)');if(!/^[\d+\-*/().\s]*$/.test(e)||!e.trim())return null;try{const r=Function('"use strict";return('+e+')')();return Number.isFinite(r)?+r.toPrecision(12):null}catch{return null}};
  const draw=()=>{$('#kEx').textContent=ex;const r=ev(ex);$('#kRes').textContent=ex?(r??'…'):'0';$('#kTape').innerHTML=calcTape.length?calcTape.map((t,i)=>`<div data-i="${i}"><small>${esc(t.e)}</small><b>${t.r}</b></div>`).join(''):'<p class="note" style="padding:6px">Results show here. Click one to copy it.</p>'};
  const press=k=>{if(k==='C')ex='';else if(k==='⌫')ex=ex.slice(0,-1);else if(k==='±')ex=ex.replace(/(-?)(\d*\.?\d+)$/,(m,s,n)=>s?n:'-'+n);
    else if(k==='='){const r=ev(ex);if(r!=null){calcTape.unshift({e:ex,r});calcTape=calcTape.slice(0,30);store.set('tape',calcTape);ex=String(r)}}else ex+=k;draw()};
  b.onclick=e=>{const k=e.target.closest('[data-k]');if(k)press(k.dataset.k);const t=e.target.closest('[data-i]');if(t)copyText(String(calcTape[+t.dataset.i].r))};
  const kd=e=>{if(e.target.tagName==='INPUT')return;const m={'*':'×','/':'÷','-':'−','+':'+','Enter':'=','=':'=','Backspace':'⌫','%':'%','.':'.'};
    if(/^\d$/.test(e.key))press(e.key);else if(m[e.key]){e.preventDefault();press(m[e.key])}else if(e.key==='Escape'&&ex){e.stopImmediatePropagation();press('C')}};
  addEventListener('keydown',kd,true);draw();return()=>removeEventListener('keydown',kd,true)}

/* ---- QR code ---- */
const isDarkC=h=>{const[r,g,b]=hex2rgb(h);return(r*299+g*587+b*114)/1000<128};
function makeQR(text,o){if(typeof qrcode==='undefined')return'<div class="empty-s">QR engine did not load</div>';
  const q=qrcode(0,'M');q.addData(text||' ');q.make();const n=q.getModuleCount(),m=2,S=n+m*2;
  const bg={white:'#ffffff',cream:'#f5efe3',night:'#111216',clear:'none'}[o.bg];let fg=o.fg;if(o.bg==='night'&&isDarkC(fg))fg='#ffffff';if(o.bg!=='night'&&o.bg!=='clear'&&!isDarkC(fg)&&fg.toLowerCase()==='#ffffff')fg='#111214';
  const fin=(r,c)=>(r<7&&c<7)||(r<7&&c>=n-7)||(r>=n-7&&c<7);
  let s=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${S} ${S}">`;if(bg!=='none')s+=`<rect width="${S}" height="${S}" fill="${bg}"/>`;s+=`<g fill="${fg}">`;
  for(let r=0;r<n;r++)for(let c=0;c<n;c++){if(!q.isDark(r,c)||fin(r,c))continue;const x=c+m,y=r+m;
    s+=o.style==='dots'?`<circle cx="${x+.5}" cy="${y+.5}" r=".43"/>`:o.style==='rounded'?`<rect x="${x+.05}" y="${y+.05}" width=".9" height=".9" rx=".3"/>`:`<rect x="${x}" y="${y}" width="1.02" height="1.02"/>`}
  s+='</g>';
  for(const[r,c]of[[0,0],[0,n-7],[n-7,0]]){const x=c+m,y=r+m;
    if(o.corner==='circle')s+=`<circle cx="${x+3.5}" cy="${y+3.5}" r="3" fill="none" stroke="${fg}" stroke-width="1"/><circle cx="${x+3.5}" cy="${y+3.5}" r="1.55" fill="${fg}"/>`;
    else{const R=o.corner==='rounded'?[1.9,.9]:[0,0];s+=`<rect x="${x+.5}" y="${y+.5}" width="6" height="6" rx="${R[0]}" fill="none" stroke="${fg}" stroke-width="1"/><rect x="${x+2}" y="${y+2}" width="3" height="3" rx="${R[1]}" fill="${fg}"/>`}}
  return s+'</svg>'}
function svgToBlob(str,px=1024){return new Promise(res=>{const i=new Image();i.onload=()=>{const c=document.createElement('canvas');c.width=c.height=px;c.getContext('2d').drawImage(i,0,0,px,px);c.toBlob(res,'image/png')};i.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(str.replace('<svg ',`<svg width="${px}" height="${px}" `))})}
function viewQR(b){const q=store.get('qr',{text:'https://notchai.app',style:'rounded',corner:'rounded',color:'#14a3a8',bg:'white'});
  const COLORS=['accent','#111214','#14a3a8','#7c5cff','#e5484d'];const acc=()=>getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()||'#e8e8ea';
  const seg=(key,opts)=>`<div class="seg" data-q="${key}">${opts.map(v=>`<button data-v="${v.toLowerCase()}" class="${q[key]===v.toLowerCase()?'on':''}">${v}</button>`).join('')}</div>`;
  b.innerHTML=`<div class="qr"><div class="qr-prev" id="qPrev"></div><div class="qr-ctl">
   <label>Text</label><input class="input" id="qText" value="${esc(q.text)}">
   <label>Style</label><div>${seg('style',['Dots','Rounded','Square'])}</div>
   <label>Corners</label><div>${seg('corner',['Square','Rounded','Circle'])}</div>
   <label>Color</label><div class="swatches" id="qCol">${COLORS.map(c=>`<i data-c="${c}" style="background:${c==='accent'?'var(--accent)':c}" class="${q.color===c?'on':''}" title="${c==='accent'?'Wallpaper color':c}"></i>`).join('')}</div>
   <label>Background</label><div>${seg('bg',['White','Cream','Night','Clear'])}</div>
   <div class="qr-actions"><button class="btn primary" id="qCopy">${svg('copy',13)}Copy</button><button class="btn" id="qPng">${svg('download',13)}PNG</button><button class="btn" id="qSvg">${svg('download',13)}SVG</button></div></div></div>`;
  const cur=()=>makeQR(q.text,{style:q.style,corner:q.corner,bg:q.bg,fg:q.color==='accent'?normColor(acc()):q.color});
  const draw=()=>{$('#qPrev').innerHTML=cur();store.set('qr',q)};
  $('#qText').oninput=e=>{q.text=e.target.value;draw()};
  b.addEventListener('click',e=>{const sb=e.target.closest('[data-q] [data-v]');if(sb){const k=sb.parentElement.dataset.q;q[k]=sb.dataset.v;$$('button',sb.parentElement).forEach(x=>x.classList.toggle('on',x===sb));draw()}
    const c=e.target.closest('#qCol [data-c]');if(c){q.color=c.dataset.c;$$('#qCol i').forEach(x=>x.classList.toggle('on',x===c));draw()}});
  $('#qCopy').onclick=async()=>{try{await navigator.clipboard.write([new ClipboardItem({'image/png':svgToBlob(cur())})]);toast('QR code copied')}catch{toast('Copy is blocked here. Use PNG.')}};
  $('#qPng').onclick=async()=>download(await svgToBlob(cur()),'qr-code.png');
  $('#qSvg').onclick=()=>download(new Blob([cur()],{type:'image/svg+xml'}),'qr-code.svg');draw()}

/* ---- Voice memos ---- */
const rec={active:false};let memos=[],memoAudio=new Audio(),memoPlaying=null;const memoURL={};
const murl=m=>memoURL[m.id]??=URL.createObjectURL(m.blob);
async function startRec(){try{const s=await navigator.mediaDevices.getUserMedia({audio:true});const mr=new MediaRecorder(s),ch=[];
  mr.ondataavailable=e=>e.data.size&&ch.push(e.data);
  mr.onstop=async()=>{const blob=new Blob(ch,{type:mr.mimeType||'audio/webm'});const m={id:uid(),name:`Memo ${memos.length+1}`,dur:(Date.now()-rec.start)/1000,blob,at:Date.now()};
    memos.unshift(m);try{await db.put('memos',m)}catch{}s.getTracks().forEach(t=>t.stop());rec.ctx?.close();Object.assign(rec,{active:false,mr:null,an:null,ctx:null});voiceUI?.();refreshIdle();toast('Memo saved')};
  const ctx=new AudioContext(),an=ctx.createAnalyser();an.fftSize=1024;ctx.createMediaStreamSource(s).connect(an);
  Object.assign(rec,{active:true,start:Date.now(),mr,an,ctx});mr.start();voiceUI?.()}catch{toast('Microphone access was blocked')}}
const stopRec=()=>{if(rec.mr?.state==='recording')rec.mr.stop()};
let voiceUI=null;
function viewVoice(b,a){a.innerHTML=`<span class="v-meta" id="vMeta"></span>`;
  b.innerHTML=`<div class="voice"><div class="v-rec"><canvas id="vWave"></canvas><div class="v-recrow"><button class="recbtn" id="vRec" title="Record"><i></i></button><div><div class="v-time" id="vTime">0:00</div><div class="v-sub" id="vSub"></div></div></div></div><div class="v-list list" id="vList"></div></div>`;
  const cv=$('#vWave'),g=cv.getContext('2d');let raf;
  const size=()=>{const r=cv.getBoundingClientRect();cv.width=r.width*devicePixelRatio;cv.height=r.height*devicePixelRatio};setTimeout(size,450);
  const drawWave=()=>{raf=requestAnimationFrame(drawWave);const W=cv.width,H=cv.height;if(!W)return;g.clearRect(0,0,W,H);const n=64,bw=W/n;let data=null;
    if(rec.active&&rec.an){data=new Uint8Array(rec.an.fftSize);rec.an.getByteTimeDomainData(data);$('#vTime').textContent=fmtT((Date.now()-rec.start)/1000)}
    g.fillStyle=rec.active?getComputedStyle(document.documentElement).getPropertyValue('--accent'):'rgba(255,255,255,.18)';
    for(let i=0;i<n;i++){let v=.04;if(data){let mx=0;const st=Math.floor(i*data.length/n);for(let j=0;j<data.length/n;j++)mx=Math.max(mx,Math.abs(data[st+j]-128));v=Math.max(.04,mx/128*1.6)}
      const h=Math.min(H*.9,v*H);g.beginPath();g.roundRect?g.roundRect(i*bw+bw*.3,(H-h)/2,bw*.4,h,bw*.2):g.rect(i*bw+bw*.3,(H-h)/2,bw*.4,h);g.fill()}};
  drawWave();
  const list=()=>{$('#vMeta').textContent=`${memos.length} memo${memos.length===1?'':'s'}`;
    $('#vList').innerHTML=memos.length?memos.map(m=>`<div class="li" data-id="${m.id}"><button class="playb" data-play>${memoPlaying===m.id?PAUSE:PLAY}</button><div class="li-main"><div class="t">${esc(m.name)}</div><span class="li-sub">${fmtT(m.dur)} · ${ago(m.at)}</span></div><button class="iconbtn sm" data-dl title="Download">${svg('download',13)}</button><button class="iconbtn sm" data-sp title="Save to Space">${svg('cloud',13)}</button><button class="iconbtn sm" data-rm title="Delete">${svg('trash',13)}</button></div>`).join(''):`<div class="empty-s"><div>${svg('mic',22)}Your recordings appear here</div></div>`};
  voiceUI=()=>{$('#vRec').classList.toggle('on',rec.active);$('#vSub').textContent=rec.active?'Recording · tap to stop':'Tap to record';if(!rec.active)$('#vTime').textContent='0:00';list()};voiceUI();
  $('#vRec').onclick=()=>rec.active?stopRec():startRec();
  memoAudio.onended=()=>{memoPlaying=null;list()};
  $('#vList').onclick=async e=>{const li=e.target.closest('.li');if(!li)return;const m=memos.find(x=>x.id===li.dataset.id),fn=`${m.name}.webm`;
    if(e.target.closest('[data-play]')){if(memoPlaying===m.id){memoAudio.pause();memoPlaying=null}else{memoAudio.src=murl(m);memoAudio.play();memoPlaying=m.id}list()}
    else if(e.target.closest('[data-dl]'))download(m.blob,fn);
    else if(e.target.closest('[data-sp]'))addToSpace([new File([m.blob],fn,{type:m.blob.type})]);
    else if(e.target.closest('[data-rm]')){memos=memos.filter(x=>x!==m);try{await db.del('memos',m.id)}catch{}list()}};
  return()=>{cancelAnimationFrame(raf);voiceUI=null}}

/* ---- Notch Space: files kept in the notch (IndexedDB on this device) ---- */
let spaceFiles=[];const spURL={};const spL=new Set();
const surl=f=>spURL[f.id]??=URL.createObjectURL(f.blob);
async function addToSpace(files){if(!files.length)return;for(const f of files){const r={id:uid(),name:f.name,size:f.size,type:f.type,blob:f,added:Date.now()};spaceFiles.unshift(r);try{await db.put('space',r)}catch{}}
  toast(`Saved ${files.length} file${files.length>1?'s':''} to Notch Space`);spL.forEach(f=>f());if(state==='home')renderFaces();ping()}
async function removeSpace(f){spaceFiles=spaceFiles.filter(x=>x!==f);if(spURL[f.id]){URL.revokeObjectURL(spURL[f.id]);delete spURL[f.id]}try{await db.del('space',f.id)}catch{}spL.forEach(x=>x())}
const spaceUsed=()=>spaceFiles.reduce((a,f)=>a+f.size,0);
function faceSpace(){const n=spaceFiles.length;return `<div class="ring-row">${ring(Math.min(1,n/24),n)}<div class="ring-t"><b>Notch Space</b><span>${n?`${n} file${n>1?'s':''} · ${fmtB(spaceUsed())}`:'Drop files to keep them here'}</span></div></div>`}
function viewSpace(b,a){
  a.innerHTML=`<span class="v-meta" id="spMeta"></span><label class="btn sm primary">${svg('plus',13)}Add files<input type="file" multiple hidden id="spIn"></label>`;
  b.innerHTML=`<div class="space" id="spZone"></div><div class="sp-foot"><span id="spFoot"></span><span>Drag a file out to save it anywhere</span></div>`;
  const draw=()=>{$('#spMeta').textContent=`${spaceFiles.length} files · ${fmtB(spaceUsed())}`;
    $('#spZone').innerHTML=spaceFiles.length?`<div class="sp-grid">${spaceFiles.map(f=>`<div class="fcard" draggable="true" data-id="${f.id}" title="${esc(f.name)}"><div class="fthumb" ${f.type.startsWith('image/')?`style="background-image:url(${surl(f)})"`:''}>${f.type.startsWith('image/')?'':ext(f.name)}</div><div class="nm">${esc(f.name)}</div><div class="sz">${fmtB(f.size)}</div><div class="acts"><button data-dl title="Download">${svg('download',12)}</button><button data-rm title="Remove">${svg('trash',12)}</button></div></div>`).join('')}</div>`
      :`<div class="empty-s"><div>${svg('cloud',26)}Drop anything here and it stays in your notch.<br>Images, PDFs, zips, anything.</div></div>`};
  draw();spL.add(draw);
  navigator.storage?.estimate?.().then(e=>{const el=$('#spFoot');if(el)el.textContent=`Stored on this device · ${fmtB(Math.max(0,e.quota-e.usage))} free`});
  $('#spIn').onchange=e=>addToSpace([...e.target.files]);
  $('#spZone').onclick=e=>{const c=e.target.closest('.fcard');if(!c)return;const f=spaceFiles.find(x=>x.id===c.dataset.id);
    if(e.target.closest('[data-dl]'))download(f.blob,f.name);else if(e.target.closest('[data-rm]'))removeSpace(f);else window.open(surl(f),'_blank')};
  $('#spZone').addEventListener('dragstart',e=>{const c=e.target.closest('.fcard');if(!c)return;const f=spaceFiles.find(x=>x.id===c.dataset.id);
    e.dataTransfer.setData('DownloadURL',`${f.type||'application/octet-stream'}:${f.name}:${new URL(surl(f),location.href).href}`);e.dataTransfer.setData('text/uri-list',surl(f))});
  return()=>spL.delete(draw)}

/* ---- Wallpaper: NotchAI takes its accent from it ---- */
const PRESETS=[{id:'graphite',name:'Graphite',c:['#24262c','#0b0b0d'],g:'#5a5f6b',acc:'#e8e8ea'},{id:'dusk',name:'Dusk',c:['#1d1430','#0a0812'],g:'#7a4cff',acc:'#a48bff'},
 {id:'ocean',name:'Ocean',c:['#0f2532','#060d12'],g:'#1fb6c9',acc:'#5fd3e0'},{id:'ember',name:'Ember',c:['#2a1510','#0d0706'],g:'#ff6a2d',acc:'#ff9a62'},{id:'forest',name:'Forest',c:['#10241a','#050c08'],g:'#2fbf74',acc:'#5fe0a0'}];
const hexA=(h,a)=>{const[r,g,b]=hex2rgb(h);return`rgba(${r},${g},${b},${a})`};
const wallCache={};
function genWall(p,w=1600,h=1000){const k=p.id+w;if(wallCache[k])return wallCache[k];const c=document.createElement('canvas');c.width=w;c.height=h;const x=c.getContext('2d');
  const lg=x.createLinearGradient(0,0,0,h);lg.addColorStop(0,p.c[0]);lg.addColorStop(1,p.c[1]);x.fillStyle=lg;x.fillRect(0,0,w,h);
  const blob=(cx,cy,r,a)=>{const g=x.createRadialGradient(cx,cy,0,cx,cy,r);g.addColorStop(0,hexA(p.g,a));g.addColorStop(1,hexA(p.g,0));x.fillStyle=g;x.fillRect(0,0,w,h)};
  blob(w*.18,h*1.05,w*.62,.5);blob(w*.88,h*.12,w*.42,.22);return wallCache[k]=c.toDataURL('image/jpeg',.9)}
let wall=store.get('wall',{id:'graphite'});
const wallThumb=()=>wall.id==='custom'?store.get('wallImg',''):genWall(PRESETS.find(p=>p.id===wall.id)||PRESETS[0],320,200);
function setAccent(h){const r=document.documentElement.style;r.setProperty('--accent',h);const[R,G,B]=hex2rgb(h);r.setProperty('--ink',(R*.299+G*.587+B*.114)>150?'#000':'#fff')}
function applyWall(){let url,acc;if(wall.id==='custom'){url=store.get('wallImg','');acc=store.get('wallAcc','#e8e8ea')}if(!url){const p=PRESETS.find(p=>p.id===wall.id)||PRESETS[0];url=genWall(p);acc=p.acc}
  $('#wall').style.backgroundImage=`url(${url})`;setAccent(acc)}
function extractAccent(img){const c=document.createElement('canvas');c.width=c.height=48;const x=c.getContext('2d');x.drawImage(img,0,0,48,48);const d=x.getImageData(0,0,48,48).data;
  let sx=0,sy=0,ws=0,ss=0;for(let i=0;i<d.length;i+=4){const[h,s,l]=rgb2hsl(d[i],d[i+1],d[i+2]);const w=s*(1-Math.abs(l-.5)*2)**1.5;sx+=Math.cos(h*Math.PI/180)*w;sy+=Math.sin(h*Math.PI/180)*w;ws+=w;ss+=s*w}
  if(ws<20)return'#e8e8ea';const h=(Math.atan2(sy,sx)*180/Math.PI+360)%360;return hsl2hex(h,clamp(ss/ws,.5,.8),.68)}
function setWallFile(file){const img=new Image();img.onload=()=>{const k=Math.min(1,1920/img.width),c=document.createElement('canvas');c.width=img.width*k;c.height=img.height*k;c.getContext('2d').drawImage(img,0,0,c.width,c.height);
  const data=c.toDataURL('image/jpeg',.82),acc=extractAccent(img);store.set('wallImg',data);store.set('wallAcc',acc);wall={id:'custom'};store.set('wall',wall);applyWall();wallUI?.();toast('Wallpaper set. Colors matched.');URL.revokeObjectURL(img.src)};img.src=URL.createObjectURL(file)}
function faceWall(){return `<div class="fh" style="margin-top:auto">${svg('wallpaper',13)}<span>Wallpaper</span></div>`}
let wallUI=null;
function viewWall(b){b.innerHTML=`<div class="wall"><div class="wall-grid" id="wGrid"></div><div class="wall-side"><div class="acc"><div class="acc-sw"></div><div><b>Matched color</b><span id="wHex"></span></div></div><p class="note">Change your wallpaper and the notch changes with it. Buttons, rings and highlights take its color.</p><label class="btn primary">${svg('wallpaper',13)}Choose image<input type="file" accept="image/*" hidden id="wIn"></label><p class="note">You can also drop an image here.</p></div></div>`;
  wallUI=()=>{const ci=store.get('wallImg','');$('#wGrid').innerHTML=PRESETS.map(p=>`<div class="wthumb ${wall.id===p.id?'on':''}" data-w="${p.id}" style="background-image:url(${genWall(p,320,200)})"><span>${p.name}</span></div>`).join('')+(ci?`<div class="wthumb ${wall.id==='custom'?'on':''}" data-w="custom" style="background-image:url(${ci})"><span>Yours</span></div>`:'');
    $('#wHex').textContent=getComputedStyle(document.documentElement).getPropertyValue('--accent').trim().toUpperCase()};wallUI();
  $('#wGrid').onclick=e=>{const t=e.target.closest('[data-w]');if(!t)return;wall={id:t.dataset.w};store.set('wall',wall);applyWall();wallUI()};
  $('#wIn').onchange=e=>e.target.files[0]&&setWallFile(e.target.files[0]);return()=>wallUI=null}

/* ---- Build your own tile ---- */
const frameDoc=code=>`<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;height:100%;color:#f2f2f4;font-family:-apple-system,system-ui,sans-serif;background:transparent;overflow:hidden}</style></head><body>${code}</body></html>`;
const SAMPLE=`<div id="n" style="height:100%;display:grid;place-items:center;font:600 34px system-ui;cursor:pointer">0</div>
<script>
  let n = 0;
  document.body.onclick = () => document.getElementById('n').textContent = ++n;
  // Any web code works here: fetch an API, draw on a canvas, anything.
<\/script>`;
function viewBuild(b){let size='';
  b.innerHTML=`<div class="build"><div class="b-form"><div class="b-row"><input class="input" id="bName" value="Counter" placeholder="Tile name"><div class="seg" id="bSize"><button class="on" data-s="">Small</button><button data-s="w">Wide</button></div></div>
   <textarea class="input mono" id="bCode" spellcheck="false"></textarea>
   <div class="b-row"><span class="b-hint">HTML, CSS and JavaScript run in a sandbox. In the desktop app any language works: NotchAI runs your program and shows what it prints.</span><button class="btn primary" id="bAdd">${svg('plus',13)}Add tile</button></div></div>
   <div class="b-prev"><span class="note">Live preview</span><div class="tilep" id="bTile"><iframe sandbox="allow-scripts" id="bFrame"></iframe></div></div></div>`;
  const code=$('#bCode');code.value=SAMPLE;let to;const prev=()=>{$('#bFrame').srcdoc=frameDoc(code.value)};prev();
  code.oninput=()=>{clearTimeout(to);to=setTimeout(prev,400)};
  code.onkeydown=e=>{if(e.key==='Tab'){e.preventDefault();code.setRangeText('  ',code.selectionStart,code.selectionEnd,'end')}};
  $('#bSize').onclick=e=>{const x=e.target.closest('[data-s]');if(!x)return;size=x.dataset.s;$$('#bSize button').forEach(y=>y.classList.toggle('on',y===x));$('#bTile').classList.toggle('w',size==='w')};
  $('#bAdd').onclick=()=>{const name=$('#bName').value.trim()||'My tile';customs.push({id:uid(),name,size,code:code.value});store.set('customs',customs);syncCustoms();page=Math.max(2,pagesList().length-1);toast(`${name} added to your tiles`);set('home')}}
function viewCustom(b,a,t){const c=t.custom;
  a.innerHTML=`<button class="btn sm ghost" id="cuDel">${svg('trash',13)}Remove tile</button>`;
  b.innerHTML=`<div class="custom"><iframe sandbox="allow-scripts"></iframe></div>`;$('iframe',b).srcdoc=frameDoc(c.code);
  $('#cuDel').onclick=()=>{customs=customs.filter(x=>x.id!==c.id);store.set('customs',customs);syncCustoms();set('home')}}

/* ================= Alt F: search files, folders, Space and tools ================= */
const idx={roots:[],entries:[]};let scope='all',sPrefix=null,sSel=0,sResults=[];
const SKIP=new Set(['node_modules','.git','$Recycle.Bin','System Volume Information','AppData','.cache','__pycache__','.next','dist','build','.venv','venv']);
function openSearch(){set('search',{pin:true});const i=$('#sQ');i.value='';sPrefix=null;sSel=0;runSearch();setTimeout(()=>i.focus(),60)}
function matchPos(q,s){const i=s.indexOf(q);if(i>=0){return{score:1000-i*3-(s.length-q.length)*.4+(i===0?300:0),pos:[...Array(q.length)].map((_,k)=>i+k)}}
  let j=0,last=-2,sc=0;const pos=[];for(const ch of q){const k=s.indexOf(ch,j);if(k<0)return null;sc+=k===last+1?10:1;pos.push(k);last=k;j=k+1}return{score:sc-s.length*.3,pos}}
function hl(name,pos){if(!pos)return esc(name);const p=new Set(pos);let o='';for(let i=0;i<name.length;i++)o+=p.has(i)?`<b>${esc(name[i])}</b>`:esc(name[i]);return o}
function runSearch(){const raw=$('#sQ').value.trim(),q=raw.toLowerCase(),t0=performance.now();let out=[];
  const toolsP=Object.entries(TOOLS).filter(([,t])=>t.view||t.action).map(([k,t])=>({n:t.name,l:t.name.toLowerCase(),k:'tool',key:k,where:'Tool'}));
  const spaceP=spaceFiles.map(f=>({n:f.name,l:f.name.toLowerCase(),k:'space',f,where:'Notch Space',size:f.size}));
  if(!q&&!sPrefix){if(scope!=='files'&&scope!=='space')out.push({head:'Tools'},...toolsP.slice(0,scope==='tools'?99:5));
    if(scope!=='tools'&&scope!=='files'&&spaceP.length)out.push({head:'Notch Space'},...spaceP.slice(0,6));
    if(scope!=='tools'&&scope!=='space'){if(!idx.roots.length)out.push({head:'This PC'},{k:'cta',n:'Add a folder to search it instantly',where:'Pick a drive or folder. It is indexed once, then search is instant.'});
      else out.push({head:'This PC'},...idx.roots.map(r=>({n:r.name,k:'dir',full:r.name,where:r.needs?'Click to reconnect':`${(r.count||0).toLocaleString()} items`,root:r})))}}
  else{const pools=[];
    if(scope==='all'||scope==='files'){let ent=idx.entries;if(sPrefix)ent=q?ent.filter(e=>e.full.startsWith(sPrefix+'/')):ent.filter(e=>e.dir===sPrefix);pools.push(ent)}
    if(!sPrefix&&(scope==='all'||scope==='space'))pools.push(spaceP);
    if(!sPrefix&&(scope==='all'||scope==='tools'))pools.push(toolsP);
    for(const pool of pools)for(const e of pool){if(!q){out.push(e);if(out.length>300)break;continue}const m=matchPos(q,e.l);if(m)out.push({...e,score:m.score+(e.k==='tool'?120:e.k==='space'?60:0),pos:m.pos})}
    if(q)out.sort((a,b)=>b.score-a.score);else out.sort((a,b)=>(a.k==='dir'?0:1)-(b.k==='dir'?0:1)||a.l.localeCompare(b.l));out=out.slice(0,120)}
  const ms=performance.now()-t0;sResults=out.filter(r=>!r.head);sSel=clamp(sSel,0,Math.max(0,sResults.length-1));
  let i=0;$('#sRes').innerHTML=out.length?out.map(r=>{if(r.head)return`<div class="s-head">${r.head}</div>`;const n=i++;
    const ic=r.k==='tool'?svg(TOOLS[r.key].icon||({timer:'timer',media:'music',clipboard:'clipboard',coffee:'coffee',notes:'notes',clock:'timer',space:'cloud',wallpaper:'wallpaper',search:'search',todo:'todo',teleprompter:'prompter',weather:'cloud',pet:'paw',reminders:'bell'}[r.key])||'app',14):r.k==='dir'?svg('folder',14):r.k==='cta'?svg('plus',14):r.k==='space'?svg('cloud',14):ext(r.n);
    const where=r.where||r.dir||'';return`<div class="res ${n===sSel?'sel':''}" data-n="${n}"><div class="ri">${ic}</div><div class="rx"><div class="rn">${hl(r.n,r.pos)}</div><div class="rp">${esc(where)}</div></div><span class="rk">${r.k==='dir'?'Folder':r.k==='tool'?'Open':r.k==='space'?fmtB(r.size):r.k==='file'?'':''}</span></div>`}).join('')
    :`<div class="empty-s"><div>${svg('search',22)}No matches${sPrefix?' in this folder':''}</div></div>`;
  $('#sPre').textContent=sPrefix?sPrefix.split('/').slice(-2).join(' / ')+' /':'';
  $('#sInfo').textContent=`${idx.entries.length.toLocaleString()} items indexed`+(q?` · ${sResults.length>=120?'120+':sResults.length} results in ${ms<1?ms.toFixed(2):ms.toFixed(1)} ms`:'');renderRoots()}
async function openResult(r,shift){if(!r)return;
  if(r.k==='cta')return addFolder();
  if(r.k==='tool')return openTool(r.key);
  if(r.k==='dir'){if(r.root?.needs)return reconnect(r.root);sPrefix=r.full;$('#sQ').value='';sSel=0;return runSearch()}
  if(r.k==='space'){return shift?download(r.f.blob,r.f.name):window.open(surl(r.f),'_blank')}
  try{const f=r.file||await r.h.getFile();if(shift)return addToSpace([f]);const u=URL.createObjectURL(f);window.open(u,'_blank');setTimeout(()=>URL.revokeObjectURL(u),60000)}catch{toast('Could not open that file')}}
$('#sQ').addEventListener('input',()=>{sSel=0;runSearch()});
$('#sQ').addEventListener('keydown',e=>{
  if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();sSel=clamp(sSel+(e.key==='ArrowDown'?1:-1),0,sResults.length-1);$$('#sRes .res').forEach(x=>x.classList.toggle('sel',+x.dataset.n===sSel));$(`#sRes .res[data-n="${sSel}"]`)?.scrollIntoView({block:'nearest'})}
  else if(e.key==='Enter'){e.preventDefault();openResult(sResults[sSel],e.shiftKey)}
  else if(e.key==='Backspace'&&!e.target.value&&sPrefix){const p=sPrefix.split('/');p.pop();sPrefix=p.length>1?p.join('/'):null;runSearch()}});
$('#sRes').onclick=e=>{const r=e.target.closest('.res');if(r){sSel=+r.dataset.n;openResult(sResults[sSel],e.shiftKey)}};
$('#sScope').onclick=e=>{const c=e.target.closest('[data-sc]');if(!c)return;scope=c.dataset.sc;$$('#sScope .chip').forEach(x=>x.classList.toggle('on',x===c));sSel=0;runSearch();$('#sQ').focus()};
$('#sAdd').onclick=()=>addFolder();
function renderRoots(){$('#sRoots').innerHTML=idx.roots.map(r=>`<div class="root ${r.needs?'need':''}" data-r="${r.id}" title="${r.needs?'Click to reconnect':r.indexing?'Indexing…':(r.count||0)+' items'}">${svg('folder',12)}${esc(r.name)}${r.indexing?' …':''}<button data-x title="Remove">${svg('x',10)}</button></div>`).join('')}
$('#sRoots').onclick=async e=>{const el=e.target.closest('[data-r]');if(!el)return;const r=idx.roots.find(x=>x.id===el.dataset.r);
  if(e.target.closest('[data-x]')){idx.roots=idx.roots.filter(x=>x!==r);idx.entries=idx.entries.filter(x=>x.root!==r.id);try{await db.del('dirs',r.id)}catch{}return runSearch()}
  if(r.needs)reconnect(r)};
async function addFolder(){
  if(window.showDirectoryPicker){let h;try{h=await showDirectoryPicker({mode:'read'})}catch{return}const r={id:uid(),name:h.name,h};idx.roots.push(r);try{await db.put('dirs',{id:r.id,name:r.name,h})}catch{}indexRoot(r)}
  else $('#dirIn').click()}
async function reconnect(r){try{if(await r.h.requestPermission({mode:'read'})==='granted'){r.needs=false;indexRoot(r)}}catch{toast('Access was not granted')}}
async function indexRoot(r){r.indexing=true;renderRoots();const t0=performance.now(),out=[];let n=0;const st=[[r.h,r.name]];
  while(st.length&&n<300000){const[dir,path]=st.pop();try{for await(const[name,h]of dir.entries()){const full=path+'/'+name;
    out.push({n:name,l:name.toLowerCase(),dir:path,full,k:h.kind==='directory'?'dir':'file',h,root:r.id});
    if(h.kind==='directory'&&!SKIP.has(name))st.push([h,full]);
    if(++n%3000===0){$('#sInfo').textContent=`Indexing ${r.name}… ${n.toLocaleString()} items`;await new Promise(x=>setTimeout(x))}}}catch{}}
  idx.entries=idx.entries.filter(e=>e.root!==r.id).concat(out);r.count=out.length;r.indexing=false;
  toast(`Indexed ${out.length.toLocaleString()} items in ${((performance.now()-t0)/1000).toFixed(1)}s`);if(state==='search')runSearch();else renderRoots()}
$('#dirIn').onchange=e=>{const fs=[...e.target.files];if(!fs.length)return;const rootName=fs[0].webkitRelativePath.split('/')[0];const r={id:uid(),name:rootName,count:0};const dirs=new Set(),out=[];
  for(const f of fs){const parts=f.webkitRelativePath.split('/');const dir=parts.slice(0,-1).join('/');for(let i=2;i<parts.length;i++)dirs.add(parts.slice(0,i).join('/'));
    out.push({n:f.name,l:f.name.toLowerCase(),dir,full:f.webkitRelativePath,k:'file',file:f,root:r.id})}
  dirs.forEach(d=>{const p=d.split('/');out.push({n:p.at(-1),l:p.at(-1).toLowerCase(),dir:p.slice(0,-1).join('/'),full:d,k:'dir',root:r.id})});
  r.count=out.length;idx.roots.push(r);idx.entries=idx.entries.concat(out);toast(`Indexed ${out.length.toLocaleString()} items`);runSearch();e.target.value=''};

/* ================= drag & drop anywhere ================= */
let dragN=0;const isFiles=e=>[...(e.dataTransfer?.types||[])].includes('Files');
addEventListener('dragenter',e=>{if(!isFiles(e))return;dragN++;if(dragN===1){if(!(state==='view'&&['phone','textgrab','space','wallpaper'].includes(curTool)))openTool('space');notch.classList.add('dragging')}});
addEventListener('dragleave',e=>{if(!isFiles(e))return;dragN=Math.max(0,dragN-1);if(!dragN)notch.classList.remove('dragging')});
addEventListener('dragover',e=>{if(isFiles(e))e.preventDefault()});
addEventListener('drop',e=>{if(!e.dataTransfer?.files?.length)return;e.preventDefault();dragN=0;notch.classList.remove('dragging');const fs=[...e.dataTransfer.files],img=fs.find(f=>f.type.startsWith('image/'));
  if(state==='view'&&curTool==='phone')fs.forEach(f=>phoneSend(f.name,f.size));
  else if(state==='view'&&curTool==='textgrab'&&img)ocr(img);
  else if(state==='view'&&curTool==='wallpaper'&&img)setWallFile(img);
  else addToSpace(fs)});

/* ================= Teleprompter: setup, tray, links, live mode ================= */
let tpScripts=store.get('tpScripts',null)||[{id:'welcome',title:'Welcome to NotchAI',src:'write',body:"Hi, I'm NotchAI. I live right under your camera, so you can read this and still look your audience in the eye.\n\nTurn on **voice follow** and I'll scroll as you speak. Pause, and I'll wait for you. Skip a line, and I'll catch up.\n\nHighlight the words that matter with double asterisks, like **this**, and they'll stand out while you read.\n\nPress Ctrl + Alt + Space to pause, and Ctrl + Alt + Up or Down to change the pace. When you're done, press Escape."}];
let tpCur=store.get('tpCur',tpScripts[0].id);
const tpSet=store.get('tpSet',{wpm:140,voice:false});
const SR=window.SpeechRecognition||window.webkitSpeechRecognition;
const tp={live:false,words:[],spans:[],i:0,last:-1,paused:false,voice:false,rec:null,raf:0,t:0};
const LINE=30;
const saveTp=()=>{store.set('tpScripts',tpScripts);store.set('tpCur',tpCur);if(state==='home')renderFaces()};
const curScript=()=>tpScripts.find(s=>s.id===tpCur)||tpScripts[0];
const wcount=t=>(String(t).replace(/\*\*/g,'').match(/\S+/g)||[]).length;
const normW=w=>w.toLowerCase().replace(/[^\p{L}\p{N}']/gu,'');
function faceTp(){const s=curScript(),n=s?wcount(s.body):0;
  return `<div class="fh">${svg('prompter',13)}<span>Teleprompter</span><span class="fh-r">${n} words · ${fmtT(n/tpSet.wpm*60)}</span></div><div class="tpf"><div class="tpf-t">${esc(s?.title||'No script yet')}</div><button class="golive" data-act="golive">${PLAY}<span>Go live</span></button></div>`}
function viewTp(b,a){
  a.innerHTML=`<span class="v-meta">${SR?'Voice follow ready':'Voice follow needs Chrome or Edge'}</span>`;
  b.innerHTML=`<div class="tps"><div class="tps-tray"><div class="tray-h"><span>Tray</span><button class="iconbtn sm" id="tpNew" title="New script">${svg('plus',14)}</button></div><div class="tray-list" id="tpList"></div>
    <div class="tray-h" style="margin-top:10px"><span>From Notch Space</span></div><div class="tray-list" id="tpSpace"></div></div>
   <div class="tps-ed"><div class="b-row"><input class="input" id="tpTitle" placeholder="Script title"><div class="seg" id="tpMode"><button data-m="write">Write</button><button data-m="link">Add a link</button></div></div>
    <textarea class="input" id="tpBody" placeholder="Paste or write your script. Wrap words in **double asterisks** to highlight them." spellcheck="false"></textarea>
    <div class="tp-link" id="tpLink"><div class="b-row"><input class="input" id="tpUrl" placeholder="Paste a link: Google Doc, Notion page, blog post…"><button class="btn primary" id="tpImp">${svg('link',13)}Import</button></div>
     <p class="note" id="tpLs">NotchAI reads the text on the page and turns it into a script you can edit. The page has to be public. If a site blocks direct reading, the link is read through the r.jina.ai reader.</p></div>
    <div class="tps-bar"><span class="v-meta" id="tpMeta"></span><span class="sp"></span><div class="seg" id="tpWpm">${[110,130,140,160,180].map(w=>`<button data-w="${w}" class="${tpSet.wpm===w?'on':''}">${w}</button>`).join('')}</div><span class="v-meta">wpm</span>
     <label class="vf">${svg('mic',13)}Voice follow<button class="toggle ${tpSet.voice?'on':''}" id="tpVoice"></button></label><button class="btn primary" id="tpGo">${PLAY}Go live</button></div></div></div>`;
  const list=()=>{$('#tpList').innerHTML=tpScripts.map(s=>`<div class="tray-i ${s.id===tpCur?'on':''}" data-id="${s.id}">${svg(s.src==='link'?'link':s.src==='space'?'cloud':'prompter',14)}<div><b>${esc(s.title||'Untitled')}</b><span>${wcount(s.body)} words${s.src==='link'?' · from link':''}</span></div><button class="iconbtn sm" data-rm title="Remove">${svg('x',11)}</button></div>`).join('');
    const txt=spaceFiles.filter(f=>/\.(txt|md|markdown)$/i.test(f.name)||(f.type||'').startsWith('text/'));
    $('#tpSpace').innerHTML=txt.length?txt.map(f=>`<div class="tray-i" data-sp="${f.id}">${svg('file',14)}<div><b>${esc(f.name)}</b><span>${fmtB(f.size)}</span></div></div>`).join(''):`<p class="note" style="padding:2px 6px">Drop a .txt or .md file on the notch and it shows up here.</p>`};
  const meta=()=>{const n=wcount($('#tpBody').value);$('#tpMeta').textContent=`${n} words · ${fmtT(n/tpSet.wpm*60)}`};
  const load=()=>{const s=curScript();$('#tpTitle').value=s.title;$('#tpBody').value=s.body;meta()};
  const mode=m=>{$$('#tpMode button').forEach(x=>x.classList.toggle('on',x.dataset.m===m));$('#tpBody').style.display=m==='write'?'':'none';$('#tpLink').style.display=m==='link'?'':'none';if(m==='link')setTimeout(()=>$('#tpUrl').focus(),60)};
  list();load();mode('write');
  $('#tpTitle').oninput=e=>{curScript().title=e.target.value;saveTp();list()};
  $('#tpBody').oninput=e=>{curScript().body=e.target.value;saveTp();meta()};
  $('#tpBody').onblur=list;
  $('#tpMode').onclick=e=>{const x=e.target.closest('[data-m]');if(x)mode(x.dataset.m)};
  $('#tpNew').onclick=()=>{const s={id:uid(),title:'Untitled script',body:'',src:'write'};tpScripts.unshift(s);tpCur=s.id;saveTp();list();load();mode('write');$('#tpBody').focus()};
  $('#tpList').onclick=e=>{const it=e.target.closest('[data-id]');if(!it)return;
    if(e.target.closest('[data-rm]')){if(tpScripts.length<2)return toast('Keep at least one script');tpScripts=tpScripts.filter(s=>s.id!==it.dataset.id);if(tpCur===it.dataset.id)tpCur=tpScripts[0].id;saveTp();list();load();return}
    tpCur=it.dataset.id;saveTp();list();load();mode('write')};
  $('#tpSpace').onclick=async e=>{const it=e.target.closest('[data-sp]');if(!it)return;const f=spaceFiles.find(x=>x.id===it.dataset.sp);
    const s={id:uid(),title:f.name.replace(/\.[^.]+$/,''),body:(await f.blob.text()).trim(),src:'space'};tpScripts.unshift(s);tpCur=s.id;saveTp();list();load();mode('write');toast('Script added from Notch Space')};
  const imp=async()=>{const u=$('#tpUrl').value.trim();if(!u)return;$('#tpLs').textContent='Reading the page…';$('#tpImp').disabled=true;const r=await importLink(u);$('#tpImp').disabled=false;
    if(!r){$('#tpLs').textContent='Could not read that page. Check that it is public, or copy the text and paste it under Write.';return}
    const s={id:uid(),title:r.title,body:r.text,src:'link',url:u};tpScripts.unshift(s);tpCur=s.id;saveTp();list();load();mode('write');$('#tpUrl').value='';toast(`Imported ${wcount(r.text)} words`)};
  $('#tpImp').onclick=imp;$('#tpUrl').onkeydown=e=>{if(e.key==='Enter')imp()};
  $('#tpWpm').onclick=e=>{const x=e.target.closest('[data-w]');if(!x)return;tpSet.wpm=+x.dataset.w;store.set('tpSet',tpSet);$$('#tpWpm button').forEach(y=>y.classList.toggle('on',y===x));meta()};
  $('#tpVoice').onclick=e=>{e.preventDefault();if(!SR)return toast('Voice follow needs Chrome or Edge');tpSet.voice=!tpSet.voice;store.set('tpSet',tpSet);$('#tpVoice').classList.toggle('on',tpSet.voice)};
  $('#tpGo').onclick=()=>startLive()}
async function importLink(u){if(!/^https?:\/\//i.test(u))u='https://'+u;let url=u;const g=u.match(/docs\.google\.com\/document\/d\/([\w-]+)/);if(g)url=`https://docs.google.com/document/d/${g[1]}/export?format=txt`;
  let text='',title='';
  try{const r=await fetch(url);if(r.ok){const t=await r.text();if(/html/.test(r.headers.get('content-type')||'')){const d=new DOMParser().parseFromString(t,'text/html');title=d.title;text=htmlText(d)}else text=t}}catch{}
  if(!text.trim()){try{const r=await fetch('https://r.jina.ai/'+url);if(r.ok){let t=await r.text();const tm=t.match(/^Title:\s*(.+)$/m);if(tm)title=tm[1];const i=t.indexOf('Markdown Content:');if(i>=0)t=t.slice(i+17);text=mdText(t)}}catch{}}
  text=text.replace(/\r/g,'').replace(/[ \t]+\n/g,'\n').replace(/\n{3,}/g,'\n\n').trim();if(!text)return null;
  if(!title)title=g?'Google Doc':new URL(u).hostname.replace(/^www\./,'');return{title:title.trim().slice(0,80),text}}
function htmlText(d){d.querySelectorAll('script,style,nav,header,footer,aside,noscript,svg,form').forEach(e=>e.remove());const root=d.querySelector('article')||d.querySelector('main')||d.body;if(!root)return'';
  return [...root.querySelectorAll('h1,h2,h3,p,li,blockquote')].map(e=>e.textContent.replace(/\s+/g,' ').trim()).filter(Boolean).join('\n\n')||root.textContent}
const mdText=t=>t.replace(/!\[[^\]]*\]\([^)]*\)/g,'').replace(/\[([^\]]*)\]\([^)]*\)/g,'$1').replace(/^#{1,6}\s*/gm,'').replace(/^\s*[-*+]\s+/gm,'').replace(/`+/g,'').replace(/^\s*>\s?/gm,'');

function startLive(){const s=curScript();if(!s||!s.body.trim()){openTool('teleprompter');return toast('Add a script first')}
  let html='',words=[],hl=false;
  for(const t of s.body.replace(/\r/g,'').split(/(\s+)/)){if(!t)continue;if(/^\s+$/.test(t)){html+=/\n\s*\n/.test(t)?'<br>':' ';continue}
    const c=(t.match(/\*\*/g)||[]).length,mark=hl||c>0;if(c%2)hl=!hl;const w=t.replace(/\*\*/g,'');if(!w)continue;
    html+=`<span${mark?' class="hl"':''}>${esc(w)}</span>`;words.push(normW(w))}
  Object.assign(tp,{words,i:0,last:-1,paused:false,live:true});
  $('#tpText').innerHTML=html;tp.spans=[...$('#tpText').querySelectorAll('span')];$('#tpText').style.transform='translateY(0)';
  $('#tpTitleL').textContent=s.title;$('#tpBar').style.width='0';
  set('tp',{pin:true});
  tp.voice=!!(tpSet.voice&&SR);if(tp.voice)startVoice();
  tpHead();tp.t=performance.now();cancelAnimationFrame(tp.raf);
  setTimeout(()=>{if(!tp.live)return;tpPaint(true);tp.t=performance.now();tp.raf=requestAnimationFrame(tpLoop)},700)}
function tpLoop(now){tp.raf=requestAnimationFrame(tpLoop);const dt=Math.min(.1,(now-tp.t)/1000);tp.t=now;if(!tp.paused&&!tp.voice)tp.i+=tpSet.wpm/60*dt;tpPaint()}
function tpPaint(force){const n=tp.spans.length,idx=Math.min(n,Math.floor(tp.i));if(idx===tp.last&&!force)return;
  for(let k=Math.max(0,tp.last);k<idx&&k<n;k++){tp.spans[k].classList.add('past');tp.spans[k].classList.remove('now')}
  if(idx<n){tp.spans[idx].classList.add('now');const tx=$('#tpText'),k=tx.getBoundingClientRect().height/tx.offsetHeight||1;tx.style.transform=`translateY(${LINE-(tp.spans[idx].getBoundingClientRect().top-tx.getBoundingClientRect().top)/k+3}px)`}
  tp.last=idx;$('#tpBar').style.width=(n?idx/n*100:0)+'%';$('#tpLeft').textContent=fmtT((n-idx)/tpSet.wpm*60)+' left';
  if(idx>=n&&n)tpFinish()}
function tpFinish(){if(!tp.live)return;tp.live=false;cancelAnimationFrame(tp.raf);stopVoice();pet.lives++;addXP(15);$('#tpLeft').textContent='Done';$('#tpSt').innerHTML='<span>Nice delivery</span>';ping();
  setTimeout(()=>{if(state==='tp')set(base())},1600)}
function tpStop(){cancelAnimationFrame(tp.raf);stopVoice();tp.live=false;
  if(pendingAlert){const r=pendingAlert;pendingAlert=null;setTimeout(()=>fireRem(r),900)}}
function tpHead(){$('#tpSt').innerHTML=tp.paused?`${PAUSE}<span>Paused</span>`:`<span class="glow"></span><span>${tp.voice?'Voice follow':'Auto-scroll'}</span>`;
  $('#tpWpmL').textContent=tpSet.wpm;$('#tpPause').innerHTML=tp.paused?PLAY:PAUSE;$('#tpVoiceB').classList.toggle('on',tp.voice)}
function tpCtl(a){
  if(a==='slow'||a==='fast'){tpSet.wpm=clamp(tpSet.wpm+(a==='fast'?10:-10),80,260);store.set('tpSet',tpSet)}
  else if(a==='pause')tp.paused=!tp.paused;
  else if(a==='voice'){if(tp.voice){tp.voice=false;stopVoice()}else if(SR){tp.voice=true;startVoice()}else toast('Voice follow needs Chrome or Edge')}
  else if(a==='stop')return set(base());
  tpHead();tpPaint(true)}
$('#tpCtl').onclick=e=>{const b=e.target.closest('[data-tp]');if(b)tpCtl(b.dataset.tp)};
function startVoice(){try{const r=new SR();r.continuous=true;r.interimResults=true;r.lang=navigator.language||'en-US';
  r.onresult=e=>{let s='';for(let i=e.resultIndex;i<e.results.length;i++)s+=' '+e.results[i][0].transcript;tpFollow(s)};
  r.onerror=e=>{if(/not-allowed|service-not-allowed/.test(e.error)){tp.voice=false;tpHead();toast('Microphone blocked. Switched to auto-scroll.')}};
  r.onend=()=>{if(tp.live&&tp.voice&&tp.rec===r)try{r.start()}catch{}};r.start();tp.rec=r}catch{tp.voice=false}}
function stopVoice(){const r=tp.rec;tp.rec=null;if(r){r.onend=null;try{r.stop()}catch{}}}
const weq=(a,b)=>a===b||(a.length>3&&b.length>3&&a.slice(0,4)===b.slice(0,4));
function tpFollow(s){if(tp.paused||!tp.live)return;const sw=s.split(/\s+/).map(normW).filter(Boolean).slice(-6);if(!sw.length)return;
  const from=Math.floor(tp.i),to=Math.min(tp.words.length,from+20);let best=-1,bs=0;
  for(let j=from;j<to;j++){let sc=0;for(let k=0;k<sw.length;k++){const x=j-(sw.length-1-k);if(x>=0&&weq(tp.words[x],sw[k]))sc+=1+k*.25}sc-=(j-from)*.04;if(sc>bs){bs=sc;best=j}}
  if(best>=0&&bs>=1.2)tp.i=Math.max(tp.i,best+1)}

/* ================= Weather (Open-Meteo, no key needed) ================= */
let wx=store.get('wx',{loc:{name:'New Delhi',lat:28.61,lon:77.21},unit:'C'});let wxUI=null;
const WDESC={0:'Clear',1:'Mostly clear',2:'Partly cloudy',3:'Cloudy',45:'Fog',48:'Fog',51:'Light drizzle',53:'Drizzle',55:'Heavy drizzle',56:'Freezing drizzle',57:'Freezing drizzle',61:'Light rain',63:'Rain',65:'Heavy rain',66:'Freezing rain',67:'Freezing rain',71:'Light snow',73:'Snow',75:'Heavy snow',77:'Snow grains',80:'Showers',81:'Showers',82:'Heavy showers',85:'Snow showers',86:'Snow showers',95:'Thunderstorm',96:'Thunderstorm',99:'Thunderstorm'};
function wIcon(code,day=1,s=24){
  const sun=`<circle cx="12" cy="12" r="4.2" fill="#ffcc4d"/><g stroke="#ffcc4d" stroke-width="1.8" stroke-linecap="round"><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/></g>`;
  const moon=`<path d="M17.5 14.5A6.5 6.5 0 1 1 10 6a5.2 5.2 0 0 0 7.5 8.5z" fill="#ffd98a"/>`;
  const cloud=(x=0,y=0,f='#d6dae2')=>`<path transform="translate(${x} ${y})" d="M7.5 19a4 4 0 0 1-.4-8A5.5 5.5 0 0 1 17.6 10a3.6 3.6 0 0 1 .4 9z" fill="${f}"/>`;
  const rain=`<g stroke="#6cb6ff" stroke-width="1.8" stroke-linecap="round"><path d="M9 19.5l-1 2.5M13 19.5l-1 2.5M17 19.5l-1 2.5"/></g>`;
  const snow=`<g fill="#e8f1ff"><circle cx="8.5" cy="20.5" r="1.1"/><circle cx="12.5" cy="22" r="1.1"/><circle cx="16.5" cy="20.5" r="1.1"/></g>`;
  const bolt=`<path d="M12.8 15l-2.6 4h3l-1.4 4 4-5.5h-3l1.5-2.5z" fill="#ffcc4d"/>`;
  const fog=`<g stroke="#c4c9d2" stroke-width="1.8" stroke-linecap="round"><path d="M4 9h16M6 13h12M4 17h16"/></g>`;
  const c=+code;let g;
  if(c===0)g=day?sun:moon;else if(c<=2)g=`<g transform="translate(-2.5 -3) scale(.85)">${day?sun:moon}</g>`+cloud(1.5,1);else if(c===3)g=cloud(0,0,'#c3c8d1');
  else if(c===45||c===48)g=fog;else if(c>=95)g=cloud(0,-3,'#a9b0bc')+bolt;else if((c>=71&&c<=77)||c===85||c===86)g=cloud(0,-3)+snow;else if(c>=51)g=cloud(0,-3,'#bcc3cf')+rain;else g=cloud();
  return `<svg width="${s}" height="${s}" viewBox="0 0 24 24">${g}</svg>`}
async function loadWeather(force){if(!force&&wx.data&&Date.now()-wx.at<20*60e3)return;
  try{const u=`https://api.open-meteo.com/v1/forecast?latitude=${wx.loc.lat}&longitude=${wx.loc.lon}&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,is_day&hourly=temperature_2m,weather_code,precipitation_probability,is_day&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,uv_index_max&timezone=auto&forecast_days=6${wx.unit==='F'?'&temperature_unit=fahrenheit':''}`;
    const r=await fetch(u);if(!r.ok)throw 0;wx.data=await r.json();wx.at=Date.now();wx.err=false;store.set('wx',wx)}catch{wx.err=true}
  wxUI?.();if(state==='home')renderFaces()}
function faceWeather(){const d=wx.data;if(!d)return `<div class="fh">${svg('cloud',13)}<span>Weather</span></div><div class="f-empty">${wx.err?'Weather unavailable':'Loading…'}</div>`;
  const c=d.current,dl=d.daily;
  return `<div class="wf">${wIcon(c.weather_code,c.is_day,40)}<div class="wf-t"><b>${Math.round(c.temperature_2m)}°</b><span>${WDESC[c.weather_code]||''}</span></div><div class="wf-r"><b>${esc(wx.loc.name)}</b><span>H ${Math.round(dl.temperature_2m_max[0])}° · L ${Math.round(dl.temperature_2m_min[0])}°</span></div></div>`}
function viewWeather(b,a){
  a.innerHTML=`<div class="wx-search"><input class="input" id="wxQ" placeholder="Search a city" autocomplete="off"><div class="wx-drop" id="wxDrop"></div></div><button class="iconbtn" id="wxLoc" title="Use my location">${svg('locate',15)}</button><div class="seg" id="wxU"><button data-u="C" class="${wx.unit==='C'?'on':''}">°C</button><button data-u="F" class="${wx.unit==='F'?'on':''}">°F</button></div>`;
  wxUI=()=>{const d=wx.data;
    if(!d){b.innerHTML=`<div class="empty-s"><div>${svg('cloud',24)}${wx.err?'Could not load the weather.<br><button class="btn" id="wxRetry">Try again</button>':'Loading the weather…'}</div></div>`;const rt=$('#wxRetry');if(rt)rt.onclick=()=>{wx.err=false;wxUI();loadWeather(true)};return}
    const c=d.current,dl=d.daily,h=d.hourly;let i0=h.time.findIndex(t=>t.slice(0,13)===c.time.slice(0,13));if(i0<0)i0=0;
    const uv=Math.round(dl.uv_index_max?.[0]??0),uvT=uv<3?'Low':uv<6?'Moderate':uv<8?'High':'Very high';
    const hrs=[];for(let i=i0;i<i0+12&&i<h.time.length;i++)hrs.push(`<div class="wh ${i===i0?'now':''}"><span>${i===i0?'Now':h.time[i].slice(11,13)}</span>${wIcon(h.weather_code[i],h.is_day[i],22)}<b>${Math.round(h.temperature_2m[i])}°</b><small>${h.precipitation_probability[i]??0}%</small></div>`);
    const days=dl.time.slice(0,5).map((t,i)=>`<div class="wd"><span>${i===0?'Today':new Date(t+'T12:00').toLocaleDateString('en',{weekday:'short'})}</span>${wIcon(dl.weather_code[i],1,26)}<b>${Math.round(dl.temperature_2m_max[i])}°<em>${Math.round(dl.temperature_2m_min[i])}°</em></b><small>${dl.precipitation_probability_max[i]??0}%</small></div>`);
    b.innerHTML=`<div class="wx"><div class="wx-now"><div class="wx-city">${esc(wx.loc.name)}</div><div class="wx-big">${wIcon(c.weather_code,c.is_day,54)}<span>${Math.round(c.temperature_2m)}°</span></div><div class="wx-desc">${WDESC[c.weather_code]||''}</div><div class="wx-hl">H ${Math.round(dl.temperature_2m_max[0])}° · L ${Math.round(dl.temperature_2m_min[0])}°</div>
      <div class="wx-stats"><div><span>Feels like</span><b>${Math.round(c.apparent_temperature)}°</b></div><div><span>Humidity</span><b>${c.relative_humidity_2m}%</b></div><div><span>Wind</span><b>${Math.round(c.wind_speed_10m)} km/h</b></div><div><span>UV</span><b>${uv} · ${uvT}</b></div></div></div>
      <div class="wx-right"><div class="wx-lbl">Next 12 hours</div><div class="wx-hours">${hrs.join('')}</div><div class="wx-lbl">Next 5 days</div><div class="wx-days">${days.join('')}</div><div class="wx-src">Updated ${ago(wx.at)} · Open-Meteo</div></div></div>`};
  wxUI();loadWeather();
  let st;$('#wxQ').oninput=e=>{clearTimeout(st);const q=e.target.value.trim();if(q.length<2){$('#wxDrop').classList.remove('on');return}
    st=setTimeout(async()=>{try{const R=(await (await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=6&language=en`)).json()).results||[];
      $('#wxDrop').innerHTML=R.length?R.map((x,i)=>`<div data-i="${i}"><b>${esc(x.name)}</b><span>${esc([x.admin1,x.country].filter(Boolean).join(', '))}</span></div>`).join(''):'<p class="note" style="padding:8px">No places found</p>';
      $('#wxDrop').classList.add('on');$('#wxDrop').onclick=ev=>{const it=ev.target.closest('[data-i]');if(!it)return;const x=R[+it.dataset.i];setLoc({name:x.name,lat:x.latitude,lon:x.longitude})}}catch{toast('City search is unavailable')}},250)};
  $('#wxLoc').onclick=()=>{if(!navigator.geolocation)return toast('Location is not available');toast('Finding your location…');
    navigator.geolocation.getCurrentPosition(async p=>{const{latitude:lat,longitude:lon}=p.coords;let name='My location';
      try{const r=await (await fetch(`https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lon}&localityLanguage=en`)).json();name=r.city||r.locality||r.principalSubdivision||name}catch{}setLoc({name,lat,lon})},()=>toast('Location access was blocked'),{timeout:8000})};
  $('#wxU').onclick=e=>{const x=e.target.closest('[data-u]');if(!x)return;wx.unit=x.dataset.u;$$('#wxU button').forEach(y=>y.classList.toggle('on',y===x));loadWeather(true)};
  return()=>wxUI=null}
function setLoc(l){wx.loc=l;wx.data=null;store.set('wx',wx);$('#wxDrop')?.classList.remove('on');const q=$('#wxQ');if(q)q.value='';wxUI?.();loadWeather(true)}

/* ================= Reminders ================= */
const RICONS=['bell','moon','drop','pill','call','walk'];
let rems=store.get('rems',null)||[{id:'r1',title:'Maghrib',note:"It's time to pray",time:'17:48',repeat:'daily',icon:'moon',on:true},{id:'r2',title:'Drink water',note:'Stay hydrated',time:'11:00',repeat:'daily',icon:'drop',on:true},{id:'r3',title:'Team stand-up',note:'Daily sync call',time:'10:30',repeat:'weekdays',icon:'call',on:true}];
let remUI=null,alertR=null,pendingAlert=null,alTo;
const saveRems=()=>{store.set('rems',rems);remUI?.();if(state==='home')renderFaces()};
function nextOcc(r,from=new Date()){if(!r.on)return null;if(r.snooze)return new Date(r.snooze);const[h,m]=r.time.split(':').map(Number);
  for(let i=0;i<8;i++){const d=new Date(from);d.setDate(d.getDate()+i);d.setHours(h,m,0,0);if(d<=from)continue;if(r.repeat==='weekdays'&&(d.getDay()===0||d.getDay()===6))continue;return d}return null}
function nextRem(){let best=null;for(const r of rems){const d=nextOcc(r);if(d&&(!best||d<best.d))best={r,d}}return best}
const until=d=>{const m=Math.round((d-Date.now())/60000);return m<1?'now':m<60?`in ${m}m`:m<1440?`in ${Math.floor(m/60)}h ${m%60}m`:`in ${Math.floor(m/1440)}d`};
function dueCheck(){const d=new Date(),hm=d.toTimeString().slice(0,5),key=d.toDateString();let ch=false;
  for(const r of rems){if(!r.on)continue;
    if(r.snooze){if(Date.now()>=r.snooze){r.snooze=0;ch=true;fireRem(r)}continue}
    if(r.time===hm&&r.last!==key){if(r.repeat==='weekdays'&&(d.getDay()===0||d.getDay()===6))continue;r.last=key;if(r.repeat==='once')r.on=false;ch=true;fireRem(r)}}
  if(ch)saveRems()}
function fireRem(r){if(state==='tp'){pendingAlert=r;return}alertR=r;
  $('#alIc').innerHTML=svg(r.icon,28);$('#alIc').className='al-ic ic-'+r.icon;$('#alT').textContent=r.title;$('#alS').textContent=r.note||'Reminder';$('#alTime').textContent=r.time;
  set('alert');chime();ping();try{if(Notification.permission==='granted'&&document.hidden)new Notification(r.title,{body:r.note||''})}catch{}
  clearTimeout(alTo);alTo=setTimeout(()=>{if(state==='alert')set(base())},12000)}
$('#alDone').onclick=()=>{addXP(5);set(base())};
$('#alSnooze').onclick=()=>{if(alertR?.id){alertR.snooze=Date.now()+5*60e3;saveRems()}toast('Snoozed for 5 minutes');set(base())};
function faceRem(){const n=nextRem();return `<div class="fh">${svg('bell',13)}<span>Reminders</span><span class="fh-r">${rems.filter(r=>r.on).length} on</span></div>`+
  (n?`<div class="rf"><div class="rf-ic ic-${n.r.icon}">${svg(n.r.icon,16)}</div><div class="rf-t"><b>${esc(n.r.title)}</b><span>${n.r.time} · ${until(n.d)}</span></div></div>`:`<div class="f-empty">No reminders set</div>`)}
function viewRem(b,a){let icon='bell',rep='daily';
  a.innerHTML=`<button class="btn sm" id="rmNotif">${svg('bell',13)}${window.Notification&&Notification.permission==='granted'?'Desktop alerts on':'Allow desktop alerts'}</button>`;
  b.innerHTML=`<div class="rem"><div class="list" id="rmList"></div><div class="rem-form"><div class="pi-lbl">New reminder</div><input class="input" id="rmT" placeholder="Title, like Drink water"><input class="input" id="rmN" placeholder="Note (optional)">
    <div class="b-row"><input class="input" type="time" id="rmTime" style="width:122px;flex:none"><div class="seg" id="rmRep"><button data-r="once">Once</button><button data-r="daily" class="on">Daily</button><button data-r="weekdays">Weekdays</button></div></div>
    <div class="rm-icons" id="rmIc">${RICONS.map(i=>`<button data-i="${i}" class="${i==='bell'?'on':''} ic-${i}" title="${i}">${svg(i,15)}</button>`).join('')}</div>
    <div class="b-row" style="margin-top:auto"><button class="btn primary" id="rmAdd" style="flex:1">${svg('plus',13)}Add reminder</button><button class="btn" id="rmTest">Preview</button></div></div></div>`;
  $('#rmTime').value=new Date(Date.now()+5*60e3).toTimeString().slice(0,5);
  remUI=()=>{$('#rmList').innerHTML=rems.length?rems.map(r=>{const n=nextOcc(r);return `<div class="li rm-i ${r.on?'':'off'}" data-id="${r.id}"><div class="rf-ic ic-${r.icon}">${svg(r.icon,16)}</div><div class="li-main"><div class="t">${esc(r.title)}</div><span class="li-sub">${r.note?esc(r.note)+' · ':''}${{once:'Once',daily:'Every day',weekdays:'Weekdays'}[r.repeat]}${n?' · '+until(n):''}</span></div><span class="rm-time">${r.time}</span><button class="toggle sm ${r.on?'on':''}" data-tog style="margin-left:8px"></button><button class="iconbtn sm" data-rm title="Delete">${svg('trash',12)}</button></div>`}).join(''):`<div class="empty-s"><div>${svg('bell',22)}No reminders yet</div></div>`};
  remUI();
  $('#rmList').onclick=e=>{const it=e.target.closest('[data-id]');if(!it)return;const r=rems.find(x=>x.id===it.dataset.id);if(e.target.closest('[data-tog]')){r.on=!r.on;r.snooze=0;saveRems()}else if(e.target.closest('[data-rm]')){rems=rems.filter(x=>x!==r);saveRems()}};
  $('#rmRep').onclick=e=>{const x=e.target.closest('[data-r]');if(!x)return;rep=x.dataset.r;$$('#rmRep button').forEach(y=>y.classList.toggle('on',y===x))};
  $('#rmIc').onclick=e=>{const x=e.target.closest('[data-i]');if(!x)return;icon=x.dataset.i;$$('#rmIc button').forEach(y=>y.classList.toggle('on',y===x))};
  $('#rmAdd').onclick=()=>{const title=$('#rmT').value.trim();if(!title)return toast('Give it a title');rems.push({id:uid(),title,note:$('#rmN').value.trim(),time:$('#rmTime').value||'09:00',repeat:rep,icon,on:true});$('#rmT').value='';$('#rmN').value='';saveRems();toast('Reminder added')};
  $('#rmTest').onclick=()=>fireRem({title:$('#rmT').value.trim()||'Maghrib',note:$('#rmN').value.trim()||"It's time to pray",time:$('#rmTime').value||'17:48',icon:$('#rmT').value.trim()?icon:'moon'});
  $('#rmNotif').onclick=async()=>{if(!window.Notification)return toast('Desktop alerts are not supported here');const p=await Notification.requestPermission();toast(p==='granted'?'Desktop alerts on':'Desktop alerts blocked')};
  return()=>remUI=null}

/* ================= Mirror ================= */
function viewMirror(b){b.innerHTML=`<div class="mirror"><video autoplay playsinline muted></video></div>`;let s,dead=false;const v=$('video',b);
  navigator.mediaDevices?.getUserMedia({video:true}).then(x=>{if(dead)return x.getTracks().forEach(t=>t.stop());s=x;v.srcObject=x}).catch(()=>{b.innerHTML=`<div class="empty-s"><div>${svg('camera',22)}Camera unavailable</div></div>`});
  return()=>{dead=true;s?.getTracks().forEach(t=>t.stop())}}

/* ================= Pets: the little AI buddy that peeks out ================= */
const PETS={luma:{name:'Luma',c:['#a3ccff','#3d6ff2']},mochi:{name:'Mochi',c:['#ffd3e0','#f27aa0']},pip:{name:'Pip',c:['#c9f8de','#33b07a']},nova:{name:'Nova',pro:true},byte:{name:'Byte',pro:true},ember:{name:'Ember',pro:true}};
const ACCS=[['none','None',1],['bow','Bow',2],['glasses','Glasses',3],['headphones','Headphones',4],['crown','Crown',5]];
let pet=store.get('pet',{kind:'luma',acc:'none',name:'Luma',xp:0,level:1,clicks:0,focus:0,lives:0});
let isPro=store.get('pro',false),petUI=null,lastPat=0,pk=0;
const need=l=>50+(l-1)*25;const savePet=()=>store.set('pet',pet);
function petSVG(kind,acc='none'){const id='pg'+(++pk);const P=PETS[kind]||PETS.luma;
  const BODY='M14 72C14 38 30 16 50 16S86 38 86 72c0 12-8 18-20 18H34C22 90 14 84 14 72Z';
  const eyes=dark=>`<g class="eyes-o">${dark?'':'<ellipse cx="38" cy="55" rx="7.5" ry="9" fill="#fff"/><ellipse cx="62" cy="55" rx="7.5" ry="9" fill="#fff"/>'}<g class="pupils"><ellipse cx="38" cy="56" rx="${dark?4.8:4.4}" ry="${dark?6:4.8}" fill="#1b1f2e"/><ellipse cx="62" cy="56" rx="${dark?4.8:4.4}" ry="${dark?6:4.8}" fill="#1b1f2e"/><circle cx="39.8" cy="53.4" r="1.8" fill="#fff"/><circle cx="63.8" cy="53.4" r="1.8" fill="#fff"/></g></g><g class="eyes-h"><path d="M31 57q7-8 14 0M55 57q7-8 14 0" stroke="#1b1f2e" stroke-width="3.2" fill="none" stroke-linecap="round"/></g>`;
  const face=(ck='#ff7aa8')=>`<ellipse cx="27" cy="67" rx="5" ry="3" fill="${ck}" opacity=".55"/><ellipse cx="73" cy="67" rx="5" ry="3" fill="${ck}" opacity=".55"/><path d="M45.5 66.5q4.5 4.5 9 0" stroke="#1b1f2e" stroke-width="2.6" fill="none" stroke-linecap="round"/>`;
  let defs='',body='';
  if(kind==='byte'){defs=`<linearGradient id="${id}a" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f3f5f9"/><stop offset="1" stop-color="#97a1b3"/></linearGradient><filter id="${id}f" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="1.8"/></filter><clipPath id="${id}v"><rect x="22" y="40" width="56" height="28" rx="12"/></clipPath>`;
    body=`<line x1="50" y1="21" x2="50" y2="9" stroke="#97a1b3" stroke-width="2.5"/><circle class="led" cx="50" cy="7.5" r="3.6" fill="#ff4d6d"/><rect x="7" y="46" width="9" height="18" rx="3.5" fill="#7d8698"/><rect x="84" y="46" width="9" height="18" rx="3.5" fill="#7d8698"/><rect x="14" y="20" width="72" height="68" rx="20" fill="url(#${id}a)"/><rect x="22" y="40" width="56" height="28" rx="12" fill="#0b0f19"/>
     <g clip-path="url(#${id}v)"><rect class="scan" x="22" y="40" width="56" height="3" fill="#5ff5ff" opacity=".22"/></g>
     <g class="eyes-o"><g class="pupils"><rect x="30" y="46" width="12" height="15" rx="5" fill="#5ff5ff" filter="url(#${id}f)" opacity=".9"/><rect x="58" y="46" width="12" height="15" rx="5" fill="#5ff5ff" filter="url(#${id}f)" opacity=".9"/><rect x="32" y="48" width="8" height="11" rx="3.5" fill="#c8fcff"/><rect x="60" y="48" width="8" height="11" rx="3.5" fill="#c8fcff"/></g></g>
     <g class="eyes-h"><path d="M31 57q5-7 10 0M59 57q5-7 10 0" stroke="#5ff5ff" stroke-width="3" fill="none" stroke-linecap="round"/></g><rect x="42" y="75" width="16" height="3" rx="1.5" fill="#5b6475"/><circle cx="25" cy="78" r="2.4" fill="#ff9ab8" opacity=".7"/><circle cx="75" cy="78" r="2.4" fill="#ff9ab8" opacity=".7"/>`}
  else if(kind==='ember'){const F='M50 8C56 24 80 34 80 62C80 80 67 90 50 90S20 80 20 62C20 46 32 40 36 26C42 36 46 30 50 8Z';
    defs=`<linearGradient id="${id}a" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffe27a"/><stop offset=".45" stop-color="#ff8a3d"/><stop offset="1" stop-color="#e8366f"/></linearGradient><filter id="${id}f" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="5"/></filter>`;
    body=`<path class="flick" d="${F}" fill="#ff7a3d" filter="url(#${id}f)" opacity=".75"/><g class="flick"><path d="${F}" fill="url(#${id}a)"/><path d="M50 40C54 50 66 56 66 70C66 80 59 86 50 86S34 80 34 70C34 60 44 56 50 40Z" fill="#ffe9a8" opacity=".5"/></g>
     ${[0,1,2,3].map(i=>`<circle class="spark s${i}" cx="${28+i*14}" cy="${30+(i%2)*6}" r="${1.4+(i%2)}" fill="#ffd27a"/>`).join('')}`+eyes(true)+face('#ff3d6e')}
  else if(kind==='nova'){defs=`<radialGradient id="${id}a" cx=".35" cy=".3" r=".9"><stop offset="0" stop-color="#8d7bff"/><stop offset=".55" stop-color="#3a2a9a"/><stop offset="1" stop-color="#12103d"/></radialGradient><clipPath id="${id}c"><path d="${BODY}"/></clipPath><filter id="${id}f" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="2.2"/></filter>`;
    const stars=[[28,34],[66,28],[76,44],[22,50],[58,82],[36,82],[46,26],[80,70],[20,74]].map(([x,y],i)=>`<circle class="star" style="animation-delay:${-i*.37}s" cx="${x}" cy="${y}" r="${i%3?.9:1.5}" fill="#fff"/>`).join('');
    body=`<ellipse class="halo" cx="50" cy="9" rx="18" ry="4.5" fill="none" stroke="#7ff0ff" stroke-width="2.4" filter="url(#${id}f)"/><ellipse class="halo" cx="50" cy="9" rx="18" ry="4.5" fill="none" stroke="#d2fcff" stroke-width="1.2"/>
     <path d="${BODY}" fill="url(#${id}a)"/><g clip-path="url(#${id}c)">${stars}<ellipse cx="50" cy="97" rx="40" ry="12" fill="#7ff0ff" opacity=".2"/></g><path d="${BODY}" fill="none" stroke="#7ff0ff" stroke-opacity=".55" stroke-width="1.5"/>`+eyes(false)+face('#ff8fd8')}
  else{const c=P.c;defs=`<linearGradient id="${id}a" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c[0]}"/><stop offset="1" stop-color="${c[1]}"/></linearGradient>`;let top='';
    if(kind==='luma')top=`<line x1="50" y1="18" x2="50" y2="8" stroke="${c[1]}" stroke-width="2.6" stroke-linecap="round"/><circle cx="50" cy="7" r="4.2" fill="${c[0]}"/>`;
    if(kind==='mochi')top=`<path d="M24 36L22 13 41 24Z" fill="${c[1]}"/><path d="M76 36L78 13 59 24Z" fill="${c[1]}"/><path d="M26 30L25.5 19 34 25Z" fill="#fff" opacity=".6"/><path d="M74 30L74.5 19 66 25Z" fill="#fff" opacity=".6"/>`;
    if(kind==='pip')top=`<path d="M50 17C50 12 51 9 53 6" stroke="#2f8f5f" stroke-width="2.6" fill="none" stroke-linecap="round"/><path d="M53 7C58 1 67 2 68 6C63 10 57 10 53 7Z" fill="#5fd99a"/><path d="M52 9C47 4 40 5 39 9C43 12 49 12 52 9Z" fill="#86eab8"/>`;
    body=top+`<path d="${BODY}" fill="url(#${id}a)"/><ellipse cx="35" cy="30" rx="9" ry="5" fill="#fff" opacity=".35" transform="rotate(-28 35 30)"/>`+eyes(false)+face()}
  const A={bow:`<g transform="translate(71 25) rotate(15)"><path d="M0 0L-11-7v14zM0 0l11-7v14z" fill="#ff6b9a"/><circle r="3.4" fill="#ff9bbb"/></g>`,
    glasses:`<g fill="rgba(255,255,255,.14)" stroke="#15161c" stroke-width="2.6"><circle cx="38" cy="55" r="11"/><circle cx="62" cy="55" r="11"/></g><path d="M49 54h2" stroke="#15161c" stroke-width="2.6"/>`,
    headphones:`<path d="M16 56C16 18 84 18 84 56" fill="none" stroke="#2b2f3a" stroke-width="6" stroke-linecap="round"/><rect x="8" y="47" width="12" height="20" rx="5" style="fill:var(--accent)"/><rect x="80" y="47" width="12" height="20" rx="5" style="fill:var(--accent)"/>`,
    crown:`<path d="M34 21L36 5l8 8 6-10 6 10 8-8 2 16z" fill="#ffcf4a" stroke="#e0a91c" stroke-width="1" stroke-linejoin="round"/><circle cx="50" cy="14" r="2.2" fill="#ff4d6d"/>`}[acc]||'';
  return `<svg class="pet pet-${kind}" viewBox="0 0 100 100"><defs>${defs}</defs><g class="bob">${body}${A}</g></svg>`}
function petHappy(el){if(!el)return;el.classList.remove('happy');void el.getBoundingClientRect();el.classList.add('happy');setTimeout(()=>el.classList.remove('happy'),1200)}
function heart(x,y){const h=document.createElement('div');h.className='heart';h.style.left=x+'px';h.style.top=y+'px';h.innerHTML='<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M12 21s-8-5.2-8-11a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 10c0 5.8-8 11-8 11z"/></svg>';document.body.append(h);setTimeout(()=>h.remove(),950)}
function addXP(n){pet.xp+=n;let up=false;while(pet.xp>=need(pet.level)){pet.xp-=need(pet.level);pet.level++;up=true}savePet();
  if(up){toast(`${pet.name} reached level ${pet.level}!`);setTimeout(()=>peekNow(`Level ${pet.level}! Something new unlocked`),400)}petUI?.();if(state==='home')renderFaces()}
function pat(){pet.clicks++;if(Date.now()-lastPat>1500){lastPat=Date.now();addXP(1)}else{savePet();petUI?.()}}
function facePet(){return `<div class="petf"><div class="petf-s">${petSVG(pet.kind,pet.acc)}</div><div class="petf-n"><b>${esc(pet.name)}</b><span>Level ${pet.level}</span></div><div class="xpbar"><i style="width:${pet.xp/need(pet.level)*100}%"></i></div></div>`}
function viewPet(b,a){a.innerHTML=`<span class="v-meta">Earn XP: focus timer +25 · live read +15 · reminder done +5 · pat +1</span>`;
  petUI=()=>{b.innerHTML=`<div class="petv"><div class="pet-stage" id="pvSt" title="Pat me">${petSVG(pet.kind,pet.acc)}</div><div class="pet-info">
    <div class="pi-top"><input class="pi-name" id="pvName" value="${esc(pet.name)}" maxlength="14" spellcheck="false" title="Rename"><span class="lv">Level ${pet.level}</span></div>
    <div class="xp"><div class="xpbar"><i style="width:${pet.xp/need(pet.level)*100}%"></i></div><span>${pet.xp} / ${need(pet.level)} XP</span></div>
    <div class="pi-stats">Focus done ${pet.focus}× · Live reads ${pet.lives}× · Pats ${pet.clicks}×</div>
    <div class="pi-lbl">Pets</div><div class="pet-grid">${Object.entries(PETS).map(([k,p])=>`<div class="pcard ${pet.kind===k?'on':''} ${p.pro&&!isPro?'lock':''}" data-k="${k}">${p.pro?'<span class="pro-b">PRO</span>':''}${petSVG(k)}${p.name}</div>`).join('')}</div>
    <div class="pi-lbl">Accessories</div><div><div class="seg" id="pvAcc">${ACCS.map(([k,n,l])=>`<button data-a="${k}" class="${pet.acc===k?'on':''}" ${pet.level<l?`disabled title="Unlocks at level ${l}"`:''}>${n}${pet.level<l?` · Lv ${l}`:''}</button>`).join('')}</div></div>
    <div class="pro-card">${svg('sparkle',18)}<div><b>${isPro?'Pro pets unlocked':'NotchAI Pro'}</b><span>${isPro?'Nova glows, Byte scans, Ember flickers.':'Legendary animated pets: Nova, Byte and Ember.'}</span></div><button class="btn sm ${isPro?'':'primary'}" id="pvPro">${isPro?'End preview':'Preview Pro'}</button></div></div></div>`;
    $('#pvSt').onclick=e=>{pat();petHappy($('#pvSt svg'));heart(e.clientX,e.clientY)};
    $('#pvName').onchange=e=>{pet.name=e.target.value.trim()||PETS[pet.kind].name;savePet()};
    $$('.pcard',b).forEach(c=>c.onclick=()=>{const k=c.dataset.k;if(PETS[k].pro&&!isPro){toast(`${PETS[k].name} is a Pro pet`);$('.pro-card',b).animate([{transform:'scale(1)'},{transform:'scale(1.03)'},{transform:'scale(1)'}],{duration:420});return}
      if(pet.name===PETS[pet.kind].name)pet.name=PETS[k].name;pet.kind=k;savePet();petUI();petHappy($('#pvSt svg'))});
    $('#pvAcc').onclick=e=>{const x=e.target.closest('[data-a]');if(!x||x.disabled)return;pet.acc=x.dataset.a;savePet();petUI()};
    $('#pvPro').onclick=()=>{isPro=!isPro;store.set('pro',isPro);if(!isPro&&PETS[pet.kind].pro){pet.kind='luma';pet.name='Luma';savePet()}toast(isPro?'Pro preview on':'Pro preview off');petUI()}};
  petUI();return()=>petUI=null}
/* peeking out from under the notch */
const peek={el:$('#peek'),shown:false,to:null,hover:false};
function peekSync(){if(!['idle','live'].includes(state))peekHide()}
function peekShow(dur=6000){if(!['idle','live'].includes(state))return;if(!peek.shown)$('#peekIn').innerHTML=petSVG(pet.kind,pet.acc);peek.shown=true;peek.el.classList.add('show');
  clearTimeout(peek.to);peek.to=setTimeout(()=>{if(!peek.hover)peekHide()},dur)}
function peekHide(){peek.shown=false;peek.hover=false;peek.el.classList.remove('show','more');$('#bubble').classList.remove('on')}
function peekNow(msg){peekShow(7000);if(msg&&peek.shown)bubble(msg)}
let bto;function bubble(m){const b=$('#bubble');b.textContent=m;b.classList.add('on');clearTimeout(bto);bto=setTimeout(()=>b.classList.remove('on'),3400)}
function petLine(){const n=nextRem(),L=['Hover the notch for tools','Alt F finds any file','Ready to go live?','Time for some water?','You are doing great','Drop files on me, I keep them safe',`${need(pet.level)-pet.xp} XP to level ${pet.level+1}`];
  if(n)L.push(`Next up: ${n.r.title} at ${n.r.time}`);if(wx?.data)L.push(`It's ${Math.round(wx.data.current.temperature_2m)}° in ${wx.loc.name}`);return L[Math.floor(Math.random()*L.length)]}
$('#peekIn').addEventListener('mouseenter',()=>{peek.hover=true;peek.el.classList.add('more')});
$('#peekIn').addEventListener('mouseleave',()=>{peek.hover=false;peek.el.classList.remove('more');clearTimeout(peek.to);peek.to=setTimeout(peekHide,1800)});
$('#peekIn').addEventListener('click',e=>{pat();petHappy($('#peekIn svg'));heart(e.clientX,e.clientY);bubble(petLine())});
let eyeRaf=0,mx=innerWidth/2,my=200;
addEventListener('mousemove',e=>{mx=e.clientX;my=e.clientY;if(!eyeRaf)eyeRaf=requestAnimationFrame(eyesFollow);
  if(['idle','live'].includes(state)&&!peek.shown&&my<80&&Math.abs(mx-innerWidth/2)<170)peekShow(4500)});
function eyesFollow(){eyeRaf=0;$$('svg.pet').forEach(s=>{const r=s.getBoundingClientRect();if(!r.width)return;const dx=mx-(r.left+r.width/2),dy=my-(r.top+r.height*.55),d=Math.hypot(dx,dy)||1,k=Math.min(1,d/220)*2.6;
  s.style.setProperty('--px',(dx/d*k).toFixed(2)+'px');s.style.setProperty('--py',(dy/d*k).toFixed(2)+'px')})}

/* ================= start ================= */
$$('[data-ic]').forEach(e=>e.outerHTML=svg(e.dataset.ic,+e.dataset.s||16));
applyWall();
$('#clock').textContent=new Date().toLocaleString('en',{weekday:'short',day:'numeric',month:'short',hour:'numeric',minute:'2-digit'});
(async()=>{try{spaceFiles=(await db.all('space')).sort((a,b)=>b.added-a.added);memos=(await db.all('memos')).sort((a,b)=>b.at-a.at);
  for(const d of await db.all('dirs')){const r={id:d.id,name:d.name,h:d.h};idx.roots.push(r);try{if(await d.h.queryPermission({mode:'read'})==='granted')indexRoot(r);else r.needs=true}catch{r.needs=true}}}catch{}})();
loadWeather();
setInterval(()=>{if(['idle','live'].includes(state)&&!peek.shown&&Math.random()<.14)peekNow(Math.random()<.55?petLine():'')},5000);
setTimeout(()=>set('hello'),700);
</script>
</body>
</html>