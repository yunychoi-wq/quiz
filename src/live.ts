import Peer, { util, type DataConnection } from "peerjs";
import { h } from "./ui";
import { showQr } from "./qr-view";
import type { Quiz, Question } from "./engine/quiz-schema";
import "./live.css";
import { celebrate, confettiRain, sfx } from "./fx";

type Medal={rank:number;score:number;names:string[]};
type Ceremony={quiz:string;count:number;medals:Medal[]};
function podium(list:Player[]){
 const medals:Medal[]=[];
 for(const [i,p] of list.entries()){
  const last=medals[medals.length-1];
  if(last&&last.score===p.score)last.names.push(p.name);
  else if(i<3)medals.push({rank:i+1,score:p.score,names:[p.name]});
  else break;
 }
 return medals;
}
function ceremony(box:HTMLElement,data:Ceremony,teacher=false){
 const current=data.medals[0];
 const stage=h("div",{class:"aw-stage",attrs:{"aria-live":"polite"}},
  h("small",{text:data.quiz+" · "+data.count+"명 참여"}),
  title(current.rank===1?"🏆 우승을 축하합니다!":"✨ "+current.rank+"위 수상을 축하합니다!"));
 const steps=h("div",{class:"aw-steps"});
 for(const medal of data.medals){
  const {rank,score,names}=medal;
  steps.append(h("div",{class:"aw-step aw-"+rank+(medal===current?" aw-new":"")},
   h("div",{class:"aw-medal",text:["","👑","🥈","🥉"][rank]}),
   h("strong",{text:(names.length>1?"공동 ":"")+rank+"위"}),
   h("div",{class:"aw-names"},...names.map(name=>h("div",{text:name}))),
   h("div",{class:"aw-score",text:score.toLocaleString("ko-KR")+"점"})));
 }
 stage.append(steps);
 box.replaceChildren(stage);
 window.scrollTo(0,0);
 if(!matchMedia("(prefers-reduced-motion: reduce)").matches){
  celebrate(teacher?1:0.4);
  if(current.rank===1)confettiRain(teacher?3:1);
 }
 if(teacher){if(current.rank===1)sfx.fanfare();else sfx.reveal()}
}


type Phase="lobby"|"ask"|"reveal"|"final";
const BASE_POINTS=50;
const streakBonus=(streak:number)=>Math.min(5,Math.max(0,streak-1))*5;
function awardPoints(streak:number,left:number,seconds:number){
 const speed=seconds?Math.round(50*Math.min(1,Math.max(0,left)/(seconds*1000))):0;
 return BASE_POINTS+speed+streakBonus(streak);
}
type Player={name:string; link:DataConnection; score:number; hits:number; streak:number; answer?:string; gain:number};
type View={ceremony?:Ceremony;phase:Phase; index:number; count:number; question:string; options:string[]; solution:string; note:string; left:number; score:number; gain:number; streak:number; rank:number; submitted:boolean; leaders:string[]};
const button=(text:string,click:()=>void)=>h("button",{text,on:{click}});
const line=(text:string)=>h("p",{text});
const title=(text:string)=>h("h2",{text});
// Keep PeerJS defaults and try TCP to the same TURN servers alongside UDP.
const networkOptions={config:{...util.defaultConfig,iceServers:util.defaultConfig.iceServers.map(server=>{
 const urls=Array.isArray(server.urls)?server.urls:[server.urls];
 return {...server,urls:urls.flatMap(url=>url.startsWith("turn:")&&!url.includes("?")?[url,url+"?transport=tcp"]:[url])};
})}};
const roomId=(code:string)=>"qb-class-v1-"+code;
const norm=(v:string)=>v.trim().normalize("NFC").toLowerCase().replace(/\s+/g,"");
function options(q:Question){
 return q.type==="choice"?q.choices:q.type==="ox"?["O","X"]:[];
}
function solution(q:Question){
 return q.type==="choice"?q.choices[q.answer]:q.type==="ox"?(q.answer?"O":"X"):q.answer.join(" / ");
}
function shell(app:HTMLElement,studentLeave?:HTMLButtonElement){
 const body=h("section",{class:"live"});
 const leave=studentLeave??button("나가기",()=>{if(confirm("배틀에서 나갈까요? 교사가 나가면 방이 종료됩니다."))location.assign(location.pathname)});
 app.replaceChildren(h("div",{class:"live-wrap"},h("header",{},h("strong",{text:"⚡ 실시간 배틀"}),leave),body));
 window.scrollTo(0,0);
 return body;
}
function clock(el:HTMLElement,deadline:number){
 const tick=()=>{
  el.textContent=deadline?Math.max(0,Math.ceil((deadline-Date.now())/1000))+"초":"시간 제한 없음";
  if(el.isConnected&&Date.now()<deadline)setTimeout(tick,250);
 };
 tick();
}
function grid(labels:string[],pick?:(i:number)=>void){
 const box=h("div",{class:"live-grid"});
 labels.forEach((s,i)=>box.append(pick?button(s,()=>pick(i)):h("div",{text:s})));
 return box;
}
export function host(app:HTMLElement,quiz:Quiz,seconds:number){
 const box=shell(app),code=String(100000+crypto.getRandomValues(new Uint32Array(1))[0]%900000);
 const peer=new Peer(roomId(code),networkOptions);
 const url=location.origin+location.pathname+"?room="+code;
 let phase:Phase="lobby",index=-1,end=0,timer=0;
 const players=new Map<string,Player>();
 let activeAwards:Ceremony|undefined;
 const all=()=>[...players.values()].sort((a,b)=>b.score-a.score);
 const seen=new WeakMap<DataConnection,number>();
 const connected=()=>all().filter(p=>p.link.open&&Date.now()-(seen.get(p.link)??0)<30000);
 const attendance=h("strong",{attrs:{"aria-live":"polite"}});
 const info=line("방을 여는 중…"),room=line(""),network=line("");
 box.before(network);
 box.replaceChildren(info);
 const opening=window.setTimeout(()=>{
  if(index<0 && !peer.open && info.isConnected){
   info.textContent="방 연결이 지연되고 있어요. 인터넷 연결을 확인해 주세요.";
   const retry=button("방 열기 다시 시도",()=>{peer.destroy();host(app,quiz,seconds)});
   box.append(retry);
  }
 },15000);
 const refresh=()=>{
  const online=connected();
  info.textContent="접속 "+online.length+"명"+(phase==="ask"?" · 제출 "+all().filter(p=>p.answer!==undefined).length+"명":"");
  room.textContent=online.map(p=>p.name).join("   ·   ");
  attendance.textContent=info.textContent;
  if(online.length && peer.open && network.textContent?.includes("연결"))network.textContent=""; if(players.size>online.length) info.append(" · 연결 확인 중 "+(players.size-online.length)+"명");
 };
 function send(p:Player,rank:number,leaders:string[]){
  const q=quiz.questions[index];
  const view:View={ceremony:activeAwards,phase,index,count:quiz.questions.length,question:q?.question||"",options:q?options(q):[],
   solution:phase==="reveal"?solution(q):"",note:phase==="reveal"?q.explanation||"":"",
   left:end?Math.max(0,end-Date.now()):0,score:p.score,gain:p.gain,streak:p.streak,rank,submitted:p.answer!==undefined,leaders};
  if(p.link.open)p.link.send(view);
 }
 function broadcast(single?:Player){
  const list=all(),leaders=!activeAwards&&(phase==="final"||phase==="reveal")?list.slice(0,5).map(p=>p.name+" · "+p.score+"점"):[];
  let rank=1;
  list.forEach((p,i)=>{if(i&&list[i-1].score!==p.score)rank=i+1;if(!single||single===p)send(p,rank,leaders)});
  return leaders;
 }
 function ask(){
  if(!connected().length)return alert("학생이 접속한 뒤 시작해 주세요.");
  index++;phase="ask";
  for(const p of players.values()){delete p.answer;p.gain=0}
  const q=quiz.questions[index],time=h("b");
  end=seconds?Date.now()+seconds*1000:0;
  box.replaceChildren(line((index+1)+" / "+quiz.questions.length),time,title(q.question),grid(options(q)),info,button("마감 · 정답 공개",reveal));
  clock(time,end);refresh();broadcast();
  if(end)timer=window.setTimeout(reveal,seconds*1000);
 }
 function reveal(){
  if(phase!=="ask")return;
  clearTimeout(timer);phase="reveal";end=0;
  for(const p of players.values())if(!p.gain)p.streak=0;
  const q=quiz.questions[index],labels=options(q);
  const counts=labels.map((v,i)=>v+" · "+all().filter(p=>p.answer===String(i)).length+"명");
  box.replaceChildren(title("정답  "+solution(q)),line(q.explanation||""),grid(counts),
   line("정답 "+all().filter(p=>p.gain>0).length+"명 / 제출 "+all().filter(p=>p.answer!==undefined).length+"명"),
   title("현재 TOP 5"),...broadcast().map(line),
   index+1<quiz.questions.length?button("다음 문제",ask):h("div",{},button("🏆 시상식 시작",startAwards),button("최종 순위",finish)));
 }
 function startAwards(){
  const list=all(),medals=podium(list);
  if(!medals.length)return;
  phase="final";
  function show(i:number){
   activeAwards={quiz:quiz.title,count:list.length,medals:medals.slice(i)};
   broadcast();
   ceremony(box,activeAwards,true);
   const next=i>0?button(medals[i-1].rank+"위 공개",()=>show(i-1)):button("🎉 시상식 다시 보기",startAwards);
   box.append(next,button("전체 순위 보기",finish));
  }
  show(medals.length-1);
 }
 function finish(){
  activeAwards=undefined;
  phase="final";broadcast();
  const list=all();
  const save=button("결과 CSV 저장",()=>{
   const rows=[["순위","퀴즈","방식","번호","별명","점수","맞힌 수","문제 수"],...list.map(p=>[list.findIndex(x=>x.score===p.score)+1,quiz.title,"실시간","",p.name,p.score,p.hits,quiz.questions.length])];
   const csv=rows.map(r=>r.map(v=>'"'+String(v).replace(/^([\s]*[=+@-])/,"'$1").replace(/"/g,'""')+'"').join(",")).join("\r\n");
   const a=h("a");a.href=URL.createObjectURL(new Blob(["\uFEFF",csv],{type:"text/csv"}));a.download="battle.csv";a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
  });
  box.replaceChildren(title("🏆 최종 순위"),button("🏆 시상식 시작",startAwards),save,...list.map(p=>line((list.findIndex(x=>x.score===p.score)+1)+"위   "+p.name+" · "+p.score+"점   ("+p.hits+"개 정답)")));
 }
 peer.on("open",()=>{
  clearTimeout(opening);network.textContent=""; if(index>=0)return;
  box.replaceChildren(title(quiz.title),line("참여 코드"),h("strong",{class:"live-code",text:code}),
   line("정답 50점 · "+(seconds?seconds+"초 · 속도 보너스 최대 50점":"시간 제한 없음 · 속도 보너스 없음")),
   line("🔥 2연속부터 5점씩 추가 · 6연속 이상은 매번 +25점 · 오답이나 미응답 시 초기화"),
   button("참여 QR",()=>void showQr({url,title:quiz.title,badge:"실시간 배틀 "+code,tone:"solo",collecting:false,attendance})),
   button("링크 복사",()=>void navigator.clipboard.writeText(url).then(()=>network.textContent="링크를 복사했어요.").catch(()=>prompt("참여 링크",url))),
   info,room,button("첫 문제 시작",ask));refresh();
 });
 peer.on("error",e=>{if(phase==="final")return;if(players.size){network.textContent="입장 서버 연결을 확인하세요. 기존 참가자는 아래 접속 인원으로 확인할 수 있어요.";return}network.textContent="연결 오류 ("+e.type+") · 학교망에서 WebRTC가 허용되는지 확인하세요. 방을 열 수 없으면 새로고침하세요."});
 peer.on("disconnected",()=>{if(!peer.destroyed)peer.reconnect()});
 const check=()=>{for(const p of players.values())if(p.link.open)p.link.send({ping:true});refresh()};
 const pulse=window.setInterval(check,5000);peer.on("close",()=>clearInterval(pulse));
 document.addEventListener("visibilitychange",()=>{if(!document.hidden)check()});
 peer.on("connection",link=>{
  let player:Player|undefined;
  const register=()=>{
   if(player||!link.open)return;
   const {key,name}=link.metadata||{};
   if(typeof key!=="string"||!/^[a-f0-9]{32}$/.test(key)||typeof name!=="string"||!name.trim()||name.length>14){link.close();return}
   const prev=players.get(key);
   if(!prev&&(phase!=="lobby"||players.size>=200||all().some(p=>p.name===name))){
    link.send({error:"이미 시작했거나 인원이 찼거나 같은 별명이 있어요."});setTimeout(()=>link.close(),800);return;
   }
   if(prev){const old=prev.link;prev.link=link;old.close()}
   player=prev||{name,link,score:0,hits:0,gain:0,streak:0};
   seen.set(link,Date.now());players.set(key,player);refresh();broadcast(player);
  };
  link.on("open",register);
  if(link.open)register();
  link.on("data",raw=>{
   const p=player,d=raw as {index:number;answer:string;pong?:boolean};
   if(p?.link===link){
    const stale=Date.now()-(seen.get(link)??0)>=30000;
    seen.set(link,Date.now());
    if(stale)refresh();
    if(d?.pong)return;
   }
   if(!p||p.link!==link||phase!=="ask"||p.answer!==undefined||d?.index!==index||typeof d.answer!=="string"||!d.answer.trim()||d.answer.length>120)return;
   const now=Date.now();
   if(end&&now>=end){reveal();return}
   const q=quiz.questions[index];
   const ok=q.type==="short"?q.answer.some(a=>norm(a)===norm(d.answer)):d.answer===String(q.type==="ox"?(q.answer?0:1):q.answer);
   p.answer=d.answer;
   if(ok){
    p.hits++;p.streak++;
    p.gain=awardPoints(p.streak,end-now,seconds);
    p.score+=p.gain;
   }
   refresh();link.send({ack:index});
  });
  link.on("close",()=>{seen.delete(link);refresh()});link.on("error",refresh);
 });
}
export function join(app:HTMLElement,code:string){
 const leave=button("나가기",()=>{
  if(!confirm("배틀에서 나가고 학생 참여 화면으로 돌아갈까요?"))return;
  location.replace(location.pathname+"?room=");
 });
 const box=shell(app,leave),name=h("input",{attrs:{placeholder:"별명 (14자 이내)",maxlength:"14",autocomplete:"off"}}),pin=h("input",{attrs:{placeholder:"6자리 참여 코드",maxlength:"6",inputmode:"numeric"}});
 pin.value=code;
 const warn=line("");
 const peer=new Peer(networkOptions);
 let current:DataConnection|undefined,queued=false; peer.on("open",()=>{if(queued){queued=false;connect()}});
 let lastSeen=0,attempts=0,again=0,finished=false,joined=false;
 const cancel=()=>{
  queued=false;clearTimeout(again);attempts=0;
  const old=current;current=undefined;old?.close();form("코드와 별명을 확인하고 다시 참여하세요.");
 };
 const waiting=(message:string)=>{
  warn.textContent=message;
  box.replaceChildren(title("배틀 입장 · "+(attempts+1)+"/"+(joined?4:2)+"차 시도"),warn,
   line("선생님이 방을 열어 둔 상태인지 확인하세요."),button("취소하고 다시 입력",cancel));
 };
 const connect=()=>{
  clearTimeout(again);
  const value=pin.value.trim(),nick=name.value.trim();
  if(!/^\d{6}$/.test(value)||!nick){warn.textContent="참여 코드와 별명을 입력하세요.";return}
  if(peer.destroyed){form("입장 서버 연결이 종료됐어요. 이 페이지를 새로고침하세요.");return}
  if(!peer.open){
   queued=true;waiting("입장 서버에 연결 중…");
   again=window.setTimeout(()=>{queued=false;form("입장 서버 응답이 없어요. 인터넷 연결을 확인하고 새로고침하세요.")},12000);
   return;
  }
  const id="live-"+value;
  const key=sessionStorage.getItem(id)||Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,"0")).join("");
  sessionStorage.setItem(id,key);
  const old=current;current=undefined;old?.close();waiting("교사와 연결 중…");
  const link=current=peer.connect(roomId(value),{reliable:true,metadata:{key,name:nick}});
  lastSeen=Date.now();
  const retry=(text:string,auto=true)=>{
   if(current!==link||finished)return;
   current=undefined;link.close();
   if(auto&&attempts<(joined?3:1)){
    attempts++;
    waiting(text+" 자동으로 다시 시도합니다.");
    again=window.setTimeout(connect,1000*attempts);
   }else form(text);
  };
  let ready=false;
  const onChannel=()=>{if(current===link&&!ready)warn.textContent="교사 기기 연결됨 · 입장 승인 대기 중…"};
  link.on("open",onChannel);
  const hint="교사 기기와 연결되지 않았어요. 방 코드를 확인하고, 계속되면 다른 네트워크에서 시도하세요.";
  setTimeout(()=>{
   if(current!==link||ready||link.open)return;
   warn.textContent=link.peerConnection?.remoteDescription?"교사 응답 확인 · 기기 간 연결이 지연되고 있어요.":"교사 응답 대기 중 · 최신 방 코드인지 확인하세요.";
  },4000);
  setTimeout(()=>{if(!ready)retry(link.open?"교사 화면에서 방을 확인하세요.":hint)},joined?16000:12000);
  link.on("error",()=>retry(hint));
  link.on("close",()=>retry(joined?"연결이 끊겼어요. 같은 탭에서 다시 입장하세요.":hint));
  link.on("data",raw=>{
   if(current!==link)return;
   lastSeen=Date.now();
   const d=raw as View & {error?:string;ack?:number;ping?:boolean};
   if(d.ping){if(link.open)link.send({pong:true});return}
   if(d.error){retry(d.error,false);return}
   leave.hidden=false;ready=true;joined=true;attempts=0;
   finished=d.phase==="final";
   window.scrollTo(0,0);
   if(d.ceremony?.medals?.length){
    ceremony(box,d.ceremony);
    box.append(line(nick+" · "+d.rank+"위 · "+d.score+"점"));
    return;
   }
   if(d.ack!==undefined){box.replaceChildren(title("제출 완료"),line("정답 공개를 기다려 주세요."));return}
   if(d.phase==="lobby"){box.replaceChildren(title(nick+" 님, 입장 완료"),line("교사가 시작하면 첫 문제가 나타납니다."));return}
   if(d.phase==="ask"){
    if(d.submitted){box.replaceChildren(title("이미 제출했어요."));return}
    const time=h("b");
    box.replaceChildren(line((d.index+1)+" / "+d.count),time,title(d.question));
    const submit=(answer:string)=>{if(!answer.trim()||!link.open)return;link.send({index:d.index,answer});box.replaceChildren(title("제출 중…"))};
    if(d.options.length)box.append(grid(d.options,i=>submit(String(i))));
    else{const input=h("input",{attrs:{placeholder:"정답 입력",maxlength:"120"}});box.append(input,button("제출",()=>submit(input.value)))}
    clock(time,d.left?Date.now()+d.left:0);return;
   }
   box.replaceChildren(title(d.phase==="final"?"🏆 최종 결과":d.gain?"정답! +"+d.gain+"점":d.submitted?"아쉬워요":"시간 종료"),
    line(nick+" · "+d.rank+"위 · "+d.score+"점"));
   if(d.phase==="reveal"){
    if(d.gain){
     const bonus=streakBonus(d.streak||1);
     const speed=d.gain-BASE_POINTS-bonus;
     box.append(line("기본 50점 · 속도 +"+speed+"점"));
     if(bonus)box.append(h("b",{text:"🔥 "+d.streak+"연속 정답 · 보너스 +"+bonus+"점"}));
    }else box.append(line("연속 정답 기록이 초기화됐어요."));
    box.append(line("정답  "+d.solution),line(d.note));
   }
   box.append(title("TOP 5"),...d.leaders.map(line));
  });
 };
 function form(text:string){leave.hidden=true;queued=false;attempts=0;clearTimeout(again);warn.textContent=text;box.replaceChildren(title("배틀 입장"),pin,name,button("참여하기",connect),warn,line("실명 대신 별명을 사용하세요. 교사가 진행하는 동안 이 탭을 열어 두세요."))}
 window.setInterval(()=>{
  if(!finished&&current&&Date.now()-lastSeen>22000){
   if(current.open)current.close();
   else if(!document.hidden)connect();
  }
 },3000);
 document.addEventListener("visibilitychange",()=>{
  if(!document.hidden&&current?.open&&!finished)current.send({pong:true});
 });
 peer.on("error",e=>{
  if(finished||current?.open)return;
  const old=current;current=undefined;old?.close();clearTimeout(again);
  form(e.type==="peer-unavailable"?"이 코드로 열린 방을 찾지 못했어요. 선생님 화면의 최신 QR을 다시 찍어 주세요.":"입장 서버와 연결되지 않았어요. 네트워크를 확인하세요. ("+e.type+")");
 });
 peer.on("disconnected",()=>{if(!peer.destroyed)peer.reconnect()});
 form("");
}



