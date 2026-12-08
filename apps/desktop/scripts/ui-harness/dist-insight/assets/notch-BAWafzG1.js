import{B as e,H as t,U as n,z as r}from"./MailConnect-CSBL1T3f.js";import{Ct as i,r as a,t as o}from"./types-65p6SU1G.js";import{t as s}from"./mock-D2Wt3-RN.js";var c=e(),l=n(t()),u=r(),{files:d}=s(),f=new URLSearchParams(location.search);function p(){let e=(0,l.useMemo)(()=>new EventTarget,[]),t=(0,l.useRef)(f.get(`files`)===`text`?{files:[],text:`Meeting at 3pm
Room 4

Agenda
- Budget
- Launch plan`}:{files:[new File([`x`],`x.pdf`)],text:``}),n={settings:{...o,drop:{...o.drop,cloudConsent:`ask`}},snap:{},view:`drop`,open(){},close(){},flash:e=>window.__flash=e,bus:e,dragging:!1,pendingDrop:null,consumeDrop:()=>{let e=t.current;return t.current=null,e}};return(0,u.jsx)(i.Provider,{value:n,children:(0,u.jsx)(`div`,{className:`harness-notch`,children:(0,u.jsx)(a,{})})})}(0,c.createRoot)(document.getElementById(`root`)).render((0,u.jsx)(p,{}));