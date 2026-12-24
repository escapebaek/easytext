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
// 칸의 일부 글자만 떼어 낸 새 칸을 만듭니다. from, to는 chars의 순번입니다.
function cut(b,from,to){
  const all=b.chars||[...b.text].map((c,i,a)=>({c,p:b.low,x:(i+.5)/a.length}));
  while(from<to&&!all[from].c.trim())from++;
  while(to>from&&!all[to-1].c.trim())to--;
  if(from<=0&&to>=all.length)return b;
  const edge=i=>i<=0?0:i>=all.length?1:(all[i-1].x+all[i].x)/2,l=edge(from),r=Math.max(edge(to),l+.01),part=all.slice(from,to),mid=((l+r)/2-.5)*b.w,w=b.w*(r-l);
  return{...b,text:part.map(c=>c.c).join(""),low:part.length?Math.min(...part.map(c=>c.p)):0,w,x:b.x+Math.cos(b.a)*mid,y:b.y+Math.sin(b.a)*mid,chars:part.map(c=>({...c,x:(c.x-l)/(r-l)}))};
}
// 빈칸을 뺀 글자 순번으로 자릅니다.
function cutClean(b,from,to){
  const idx=(b.chars?b.chars.map(c=>c.c):[...b.text]).map((c,i)=>c.trim()?i:-1).filter(i=>i>=0);
  return idx.length<to||from>=to?b:cut(b,idx[from],idx[to-1]+1);
}
function parseRow(row){
  const t=row.map(clean),field=(value,bs)=>({value,boxes:bs,low:bs.length?Math.min(...bs.map(b=>b.low)):0});
  const none=()=>field("",[]);
  let room=none(),zone="",order=none(),name=none();
  const ri=t.findIndex(s=>ROOM.test(s));
  if(ri>=0){
    const m=t[ri].match(ROOM);zone=m[1]||"";room=field(m[2],[cutClean(row[ri],m.index,m.index+m[0].length)]);
    const rest=t[ri].slice(m.index+m[0].length);
    if(ORDER.test(rest))order=field(rest.match(ORDER)[1].toUpperCase(),[row[ri]]);
  }
  if(!order.value){const oi=t.findIndex((s,i)=>i>ri&&ORDER.test(s)&&!/^\d+세/.test(s));if(oi>=0)order=field(t[oi].match(ORDER)[1].toUpperCase(),[row[oi]])}
  // 환자명은 등록번호와 성별(또는 나이) 사이에 있습니다.
  const ii=t.findIndex((s,i)=>i>ri&&/\d{7,9}/.test(s)&&!/^\d{4}-/.test(s));
  let si=t.findIndex((s,i)=>i>Math.max(ii,ri)&&(SEX.test(s)||AGE.test(s)));
  if(ii>=0){
    const at=t[ii].match(/^.*?\d{7,9}/)[0].length,tail=t[ii].slice(at),end=si<0?Math.min(ii+2,t.length):si;
    const bs=row.slice(ii+1,end),v=tail+t.slice(ii+1,end).join("");
    if(/[가-힣]{2}/.test(v))name=field(v,tail?[cutClean(row[ii],at,t[ii].length),...bs]:bs);
  }else if(si>0&&si-1>ri&&/[가-힣]{2}/.test(t[si-1]))name=field(t[si-1],[row[si-1]]);
  if(ri<0&&ii<0)return null;
  return{zone,room,order,name};
}
// 머리글 줄에서 각 열의 위치를 찾습니다. 모르는 머리글도 열로 기억해 옆 칸과 섞이지 않게 합니다.
const LABELS=[["room",/수술실/],["order",/시간/],["surg",/집도의/],["an",/마취(종류|방법|방식|구분)/],["anes",/마취의/],["id",/등록번호/],["name",/환자명/],["sex",/성별/],["age",/나이/],["op",/수술(처치|예정)?명|(예정|시행)수술|수술처치|수술내용|처치명|^op(eration)?\.?(name|명)?$/i],["diag",/진단명?|상병명?/],["dept",/진료과/],["ward",/병동/],["loc",/환자위치/],["date",/수술일자/],["kind",/^구분$/]];
const NAMES={diag:"진단명",room:"수술실",surg:"집도의",an:"마취종류",anes:"마취의",id:"등록번호",name:"환자명",op:"수술명",dept:"진료과",loc:"환자위치",date:"수술일자"};
// 머리글을 한 글자 잘못 읽어도(예: 수슬명) 알아봅니다.
const fuzzy=t=>Object.keys(NAMES).find(k=>NAMES[k].length===t.length&&[...t].filter((c,i)=>c!==NAMES[k][i]).length===1);
function findHeader(rows){
  let best=null;
  for(const row of rows){
    const cols=[];
    for(const b of row){
      const t=clean(b);let hit=false;
      for(const[key,re]of LABELS){const m=t.match(re);if(m){hit=true;cols.push({key,label:m[0],x:b.x-b.w/2+b.w*(m.index+m[0].length/2)/t.length,y:b.y})}}
      if(!hit)cols.push({key:fuzzy(t)||"?",label:t,x:b.x,y:b.y});
    }
    const n=new Set(cols.map(c=>c.key).filter(k=>k!=="?")).size;
    if(n>=4&&(!best||n>best.n))best={n,cols};
  }
  return best&&best.cols;
}
function solve(A,b){
  const n=b.length;
  for(let i=0;i<n;i++){
    let k=i;for(let j=i+1;j<n;j++)if(Math.abs(A[j][i])>Math.abs(A[k][i]))k=j;
    if(Math.abs(A[k][i])<1e-9)return null;
    [A[i],A[k]]=[A[k],A[i]];[b[i],b[k]]=[b[k],b[i]];
    for(let j=i+1;j<n;j++){const f=A[j][i]/A[i][i];for(let c=i;c<n;c++)A[j][c]-=f*A[i][c];b[j]-=f*b[i]}
  }
  for(let i=n-1;i>=0;i--){for(let c=i+1;c<n;c++)b[i]-=A[i][c]*b[c];b[i]/=A[i][i]}
  return b;
}
// 비스듬한 사진에서도 칸이 어느 열인지 알 수 있도록, 내용이 분명한 칸(방·순서·번호·성별·나이)으로 원근을 맞춥니다.
function columnMap(rows,cols,W,H){
  const at=k=>cols.find(c=>c.key===k),nx=x=>(x-W/2)/W,ny=y=>(y-H/2)/W,pts=cols.map(c=>[nx(c.x),ny(c.y),nx(c.x)]);
  const full=[["room",/^(\d+구역)?\d+번방$/],["order",/^(TF\d+|\d{1,2}[AP]\d{0,2})$/i],["id",/^\d{7,9}$/],["sex",SEX],["age",AGE]];
  let n=0;
  for(const row of rows)for(const b of row)for(const[k,re]of full)if(at(k)&&re.test(clean(b))){pts.push([nx(b.x),ny(b.y),nx(at(k).x)]);n++}
  if(n<3)return null;
  // 분모가 0에 가까워지는 엉뚱한 답을 피하려고, 기울기 없는 상태에서 시작해 조금씩 맞춥니다.
  let h=[1,0,0,0,0];
  for(let it=0;it<8;it++){
    const A=Array.from({length:5},()=>Array(5).fill(0)),v=Array(5).fill(0);
    for(const[x,y,u]of pts){
      const d=h[3]*x+h[4]*y+1,e=(h[0]*x+h[1]*y+h[2])/d-u,wt=1/(d*d)/(1+(e/.01)**2),f=[x,y,1,-u*x,-u*y];
      for(let i=0;i<5;i++){v[i]+=wt*f[i]*u;for(let j=0;j<5;j++)A[i][j]+=wt*f[i]*f[j]}
    }
    A[3][3]+=1e-3;A[4][4]+=1e-3;for(let i=0;i<3;i++)A[i][i]+=1e-9;
    const q=solve(A,v);if(!q||q.some(z=>!isFinite(z)))return null;
    h=q;
  }
  const to=(x,y)=>(h[0]*x+h[1]*y+h[2])/(h[3]*x+h[4]*y+1);
  return b=>{
    const dx=Math.cos(b.a)*b.w/2,dy=Math.sin(b.a)*b.w/2,l=to(nx(b.x-dx),ny(b.y-dy)),r=to(nx(b.x+dx),ny(b.y+dy)),m=to(nx(b.x),ny(b.y));
    let best=null,bd=1e9;
    for(const c of cols){const u=nx(c.x),d=Math.abs(u-m)-(u>=l&&u<=r?10:0);if(d<bd){bd=d;best=c}}
    return Object.assign({l,r},{col:best});
  };
}
// 수술명은 길고 왼쪽 정렬이라 옆 열(진단명 등)과 붙어 읽히기 쉽습니다. 열 경계를 찾아 나눕니다.
// 머리글은 열 가운데에 있으므로 오른쪽 경계 = 2 x 머리글 가운데 - 왼쪽 끝 입니다.
function splitOp(rows,cols,span,W){
  const sorted=cols.slice().sort((a,b)=>a.x-b.x),k=sorted.findIndex(c=>c.key==="op");
  if(k<0)return null;
  const u=c=>(c.x-W/2)/W,op=sorted[k],prev=k?u(sorted[k-1]):-9,next=sorted[k+1];
  const body=rows.filter(r=>r.some(b=>/\d{7,9}/.test(clean(b)))),mine=[];
  for(const row of body)for(const b of row){const s=span(b);if(s.l>prev&&s.l<u(op)&&s.r>s.l)mine.push(s.l)}
  if(!mine.length)return null;
  const h=median(body.flat().map(b=>b.h))/W,left=Math.min(...mine);
  let right=next?Math.min(2*u(op)-left,u(next)):9;
  if(next){
    // 여러 줄에서 낱말이 똑같이 시작하는 자리가 근처에 있으면 그곳이 진짜 경계입니다.
    const starts=[];
    body.forEach((row,i)=>{for(const b of row){const s=span(b),cs=b.chars||[];starts.push([s.l,i]);cs.forEach((c,j)=>{if(j&&c.c.trim()&&!cs[j-1].c.trim())starts.push([s.l+(s.r-s.l)*(cs[j-1].x+c.x)/2,i])})}});
    let top=.1;const guess=right;
    for(const[x]of starts){if(Math.abs(x-guess)>h*1.1||x<=u(op))continue;const n=new Set(starts.filter(q=>Math.abs(q[0]-x)<h*.5).map(q=>q[1])).size/body.length-Math.abs(x-guess)/h*.4;if(n>top){top=n;right=x}}
  }
  return{prev,right,h,key:next?next.key:"?",label:next?next.label:""};
}
function cutAtOp(row,span,e){
  return row.flatMap(b=>{
    const s=span(b);if(!(s.l>e.prev&&s.l<e.right-e.h&&s.r>e.right+e.h))return[b];
    const cs=b.chars||[...b.text].map((c,i,a)=>({c,x:(i+.5)/a.length}));let at=-1,bd=1e9;
    for(let j=1;j<cs.length;j++){const x=s.l+(s.r-s.l)*(cs[j-1].x+cs[j].x)/2,d=Math.abs(x-e.right)+(cs[j].c.trim()&&!cs[j-1].c.trim()?0:e.h*.6);if(d<bd){bd=d;at=j}}
    return at<0?[b]:[cut(b,0,at),cut(b,at,cs.length)];
  });
}
const OPWORD=/ectomy|plasty|scop|tomy|rrhaphy|graft|fixation|resection|release|debridement|operation|decompression|fusion|amputation|arthro|repair|biopsy|reconstruct|removal|excision|section|incision|drainage|ligation|implant|transplant|\b(TURB|TURP|RALP|URS|RIRS|PCNL|LAVH|TLH|BSO|D&C|C\/S|ORIF|THA|TKA)|이식|절제|성형|봉합|적출|고정|제거|생검|절개|문합|재건|치환|[가-힣]{2,}술$/i,NOTOP=/수술방|수술실|수술포함|과$|^\d{4}-/;
const PERSON=/^[가-힣]{2,4}[A-Z]?$/,ANWORD="전신|척추|신경차단|국소|기타|MAC|경막외|부위|수면|감시",ANTYPE=new RegExp(`^(${ANWORD})`,"i");
// "전신"과 옆 칸의 이름이 한 덩어리로 읽히면 나눕니다.
const GLUED=new RegExp(`^([가-힣]{2,4}[A-Z]?)??((?:${ANWORD})(?:마취)?)([가-힣]{2,4}[A-Z]?)?$`,"i");
function splitGlued(row){
  return row.flatMap(b=>{
    const t=clean(b),m=t.match(GLUED);if(!m||(!m[1]&&!m[3]))return[b];
    let at=0;
    return[m[1],m[2],m[3]].filter(Boolean).map(p=>{const q=cutClean(b,at,at+p.length);at+=p.length;return q});
  });
}
// 화면에 있는 말로 맞춥니다. 네 글자인 "신경차단"은 한 글자 틀려도 알아봅니다.
function anType(t){
  const m=t.match(ANTYPE);if(m)return m[1].toUpperCase();
  return t.length===4&&[...t].filter((c,i)=>c!=="신경차단"[i]).length===1?"신경차단":"";
}
const isType=t=>anType(t)!==""&&(t.length===4||new RegExp(`^(${ANWORD})(마취)?$`,"i").test(t));
function addStaff(rec,row,colOf){
  row=splitGlued(row);
  const field=bs=>({value:bs.map(b=>b.text).join(" ").trim(),boxes:bs,low:bs.length?Math.min(...bs.map(b=>b.low)):0}),none=()=>field([]);
  const pick=k=>colOf?row.filter(b=>colOf(b).key===k):[];
  const person=k=>{const f=field(pick(k));f.value=f.value.replace(/\s/g,"");return PERSON.test(f.value)&&!isType(f.value)?f:null};
  // 머리글이 안 보이면 "집도의 · 마취종류 · 마취의" 순서를 이용합니다.
  const ac=pick("an"),i=ac.length?row.indexOf(ac[0]):row.findIndex(b=>isType(clean(b))),near=j=>i>=0&&row[j]&&PERSON.test(clean(row[j]))&&!isType(clean(row[j]))?field([row[j]]):null;
  rec.surg=person("surg")||near(i-1)||none();
  rec.anes=person("anes")||near(i+1)||none();
  rec.an=field(ac.length?ac:i>=0?[row[i]]:[]);rec.an.value=[...new Set(rec.an.value.split(/[\s+,/]+/).map(anType).filter(Boolean))].join("+");
  rec.op=field(pick("op"));rec.op.value=rec.op.value.replace(/[\s·•,:(]+$/,"");
  // 머리글을 못 찾으면 수술에 흔히 쓰는 말이 든 칸을 수술명으로 봅니다.
  if(!rec.op.value)rec.op=field(row.filter(b=>OPWORD.test(b.text)&&!NOTOP.test(clean(b))&&(!colOf||colOf(b).key==="?")));
  rec.dept=pick("dept").map(clean).join("")||row.map(clean).find(t=>/^[가-힣]{1,10}과$/.test(t))||"";
  // 자동으로 고른 열이 틀렸을 때 사람이 바꿀 수 있도록 이름 모를 열의 내용도 넘깁니다.
  rec.other={};
  if(colOf)for(const b of row){const c=colOf(b);if(["?","op","diag"].includes(c.key))(rec.other[c.label]??=[]).push(b)}
  for(const k in rec.other)rec.other[k]=field(rec.other[k]);
  return rec;
}
function parse(boxes,W,H){
  let lines=groupRows(boxes,W,H);
  const cols=findHeader(lines),span=cols&&columnMap(lines,cols,W,H),edge=span&&splitOp(lines,cols,span,W);
  if(edge)lines=lines.map(l=>cutAtOp(l,span,edge));
  const colOf=span&&(b=>{
    const s=span(b);
    if(edge&&s.l>edge.prev){
      if(s.l<edge.right-edge.h*.6)return cols.find(c=>c.key==="op");
      if(s.col.key==="op")return{key:edge.key,label:edge.label};
    }
    return s.col;
  });
  const rows=lines.map(l=>{const r=parseRow(l);return r&&addStaff(r,l,colOf)}).filter(r=>r&&(r.order.value||r.name.value));
  if(new Set(rows.map(r=>r.zone).filter(Boolean)).size>1)for(const r of rows)if(r.zone)r.room.value=`${r.zone}구역${r.room.value}번방`;
  return rows;
}
self.Schedule={parse};
})();
