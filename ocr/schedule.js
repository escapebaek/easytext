// OCR로 읽은 글자 조각들을 줄 단위로 묶어 수술방·순서·환자를 찾습니다.
"use strict";
(function(){
const median=a=>a.slice().sort((x,y)=>x-y)[a.length>>1];
// 사진이 기울거나 비스듬하면 줄마다 기울기가 다릅니다. 줄 기울기 = a + b*높이 로 보고 가장 또렷하게 모이는 값을 찾습니다.
function groupRows(boxes,W,H){
  if(!boxes.length)return[];
  const h=median(boxes.map(b=>b.h))/W,pts=boxes.map(b=>({b,x:(b.x-W/2)/W,y:(b.y-H/2)/W}));
  const y0=(p,a,b)=>(p.y-a*p.x)/(1+b*p.x),bin=h/4,N=Math.ceil(4/bin);
  const wide=boxes.filter(b=>b.w>b.h*2.5),tilt=wide.length?Math.tan(median(wide.map(b=>b.a))):0;
  const score=(a,b)=>{const c=new Float32Array(N+3);for(const p of pts){const t=(y0(p,a,b)+2)/bin,i=Math.floor(t);if(i<0||i>N)continue;c[i]+=1-(t-i);c[i+1]+=t-i}let s=0;for(const v of c)s+=v*v;return s};
  let best={s:-1,a:0,b:0};
  const scan=(ca,cb,ra,rb,na,nb)=>{for(let i=-na;i<=na;i++)for(let j=-nb;j<=nb;j++){const a=ca+ra*i/na,b=cb+rb*j/nb,s=score(a,b);if(s>best.s)best={s,a,b}}};
  scan(tilt,0,.08,.6,40,60);scan(best.a,best.b,.004,.02,10,10);scan(best.a,best.b,.0008,.004,8,8);
  for(const p of pts)p.r=y0(p,best.a,best.b);
  pts.sort((p,q)=>p.r-q.r);
  const rows=[];let last=-9;
  for(const p of pts){if(p.r-last>h*.45)rows.push([]);rows.at(-1).push(p.b);last=p.r}
  return rows.map(r=>r.sort((p,q)=>p.x-q.x));
}
const ROOM=/(?:(\d+)구역)?(\d+)번방/,ORDER=/^(TF\d+|\d{1,2}[AP]\d{0,2})/i,SEX=/^[FM]$/,AGE=/^\d{1,3}세$/;
const clean=b=>b.text.replace(/\s/g,"");
function parseRow(row){
  const t=row.map(clean),field=(value,bs)=>({value,boxes:bs,low:bs.length?Math.min(...bs.map(b=>b.low)):0});
  const none=()=>field("",[]);
  let room=none(),zone="",order=none(),name=none();
  const ri=t.findIndex(s=>ROOM.test(s));
  if(ri>=0){
    const m=t[ri].match(ROOM);zone=m[1]||"";room=field(m[2],[row[ri]]);
    const rest=t[ri].slice(m.index+m[0].length);
    if(ORDER.test(rest))order=field(rest.match(ORDER)[1].toUpperCase(),[row[ri]]);
  }
  if(!order.value){const oi=t.findIndex((s,i)=>i>ri&&ORDER.test(s)&&!/^\d+세/.test(s));if(oi>=0)order=field(t[oi].match(ORDER)[1].toUpperCase(),[row[oi]])}
  // 환자명은 등록번호와 성별(또는 나이) 사이에 있습니다.
  const ii=t.findIndex((s,i)=>i>ri&&/\d{7,9}/.test(s)&&!/^\d{4}-/.test(s));
  let si=t.findIndex((s,i)=>i>Math.max(ii,ri)&&(SEX.test(s)||AGE.test(s)));
  if(ii>=0){
    const tail=t[ii].replace(/^.*?\d{7,9}/,""),end=si<0?Math.min(ii+2,t.length):si;
    const bs=row.slice(ii+1,end),v=tail+t.slice(ii+1,end).join("");
    if(/[가-힣]{2}/.test(v))name=field(v,tail?[row[ii],...bs]:bs);
  }else if(si>0&&si-1>ri&&/[가-힣]{2}/.test(t[si-1]))name=field(t[si-1],[row[si-1]]);
  if(ri<0&&ii<0)return null;
  return{zone,room,order,name};
}
function parse(boxes,W,H){
  const rows=groupRows(boxes,W,H).map(parseRow).filter(r=>r&&(r.order.value||r.name.value));
  if(new Set(rows.map(r=>r.zone).filter(Boolean)).size>1)for(const r of rows)if(r.zone)r.room.value=`${r.zone}구역${r.room.value}번방`;
  return rows;
}
self.Schedule={parse};
})();
