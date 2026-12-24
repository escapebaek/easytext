// 브라우저 안에서만 도는 OCR. PaddleOCR 모델(글자 위치 찾기 + 한국어 인식)을 onnxruntime-web으로 실행합니다.
"use strict";
(function(){
const DET_SIDE=1600,MAX_SIDE=4096,REC_H=48;
let ready;
const tick=()=>new Promise(r=>setTimeout(r));

function loadScript(src){return new Promise((ok,no)=>{const s=document.createElement("script");s.src=src;s.onload=ok;s.onerror=()=>no(Error("OCR 파일을 찾을 수 없습니다. index.html과 ocr 폴더가 함께 있는지 확인해 주세요."));document.head.append(s)})}
// 자료 파일은 gzip+base64로 담긴 스크립트입니다. file:// 에서는 fetch가 막혀 있어 이 방식을 씁니다.
async function asset(name){
  await loadScript(`ocr/${name}.js`);
  const s=atob(self.OCR_ASSETS[name]);delete self.OCR_ASSETS[name];
  const b=new Uint8Array(s.length);for(let i=0;i<s.length;i++)b[i]=s.charCodeAt(i);
  return new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
}
function init(){
  return ready??=(async()=>{
    await loadScript("ocr/ort.js");
    const ort=self.ort;ort.env.wasm.numThreads=1;ort.env.wasm.wasmBinary=(await asset("wasm")).buffer;
    const opt={executionProviders:["wasm"]};
    const det=await ort.InferenceSession.create(await asset("det"),opt);
    const rec=await ort.InferenceSession.create(await asset("rec"),opt);
    // 사전 0번은 "글자 없음" 자리라 모델 번호와 그대로 맞습니다.
    const dict=new TextDecoder().decode(await asset("dict")).split("\n");
    return{ort,det,rec,dict};
  })().catch(e=>{ready=undefined;throw e});
}
function canvas(w,h){const c=document.createElement("canvas");c.width=w;c.height=h;return c}
const ctx2d=c=>c.getContext("2d",{willReadFrequently:true});

// 겹친 점들을 감싸는 가장 작은 회전 사각형
function minRect(pts){
  pts.sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
  const cr=(o,a,b)=>(a[0]-o[0])*(b[1]-o[1])-(a[1]-o[1])*(b[0]-o[0]);
  const half=ps=>{const h=[];for(const p of ps){while(h.length>1&&cr(h.at(-2),h.at(-1),p)<=0)h.pop();h.push(p)}h.pop();return h};
  const hull=[...half(pts),...half(pts.slice().reverse())];
  let best=null;
  for(let i=0;i<hull.length;i++){
    const a=hull[i],b=hull[(i+1)%hull.length],L=Math.hypot(b[0]-a[0],b[1]-a[1]);if(!L)continue;
    const ux=(b[0]-a[0])/L,uy=(b[1]-a[1])/L;let u0=1e9,u1=-1e9,v0=1e9,v1=-1e9;
    for(const[x,y]of hull){const u=x*ux+y*uy,v=y*ux-x*uy;u0=Math.min(u0,u);u1=Math.max(u1,u);v0=Math.min(v0,v);v1=Math.max(v1,v)}
    const w=u1-u0,h=v1-v0;
    if(!best||w*h<best.w*best.h){const u=(u0+u1)/2,v=(v0+v1)/2;best={x:u*ux-v*uy,y:u*uy+v*ux,w,h,a:Math.atan2(uy,ux)}}
  }
  if(!best)return null;
  // 글자 방향이 가로가 되도록 각도를 -45~45도로 맞춤
  while(best.a>Math.PI/4){best.a-=Math.PI/2;[best.w,best.h]=[best.h,best.w]}
  while(best.a<=-Math.PI/4){best.a+=Math.PI/2;[best.w,best.h]=[best.h,best.w]}
  return best;
}
async function detect(e,src){
  const k=Math.min(DET_SIDE/Math.max(src.width,src.height),2);
  const W=Math.max(32,Math.round(src.width*k/32)*32),H=Math.max(32,Math.round(src.height*k/32)*32);
  const c=canvas(W,H),g=ctx2d(c);g.imageSmoothingQuality="high";g.drawImage(src,0,0,W,H);
  const d=g.getImageData(0,0,W,H).data,n=W*H,t=new Float32Array(3*n),m=[.485,.456,.406],s=[.229,.224,.225];
  for(let i=0;i<n;i++)for(let ch=0;ch<3;ch++)t[ch*n+i]=(d[i*4+2-ch]/255-m[ch])/s[ch];
  const out=await e.det.run({[e.det.inputNames[0]]:new e.ort.Tensor("float32",t,[1,3,H,W])});
  const p=out[e.det.outputNames[0]].data,seen=new Uint8Array(n),boxes=[];
  for(let i=0;i<n;i++){
    if(seen[i]||p[i]<=.3)continue;
    const st=[i],pts=[];seen[i]=1;let sum=0;
    while(st.length){
      const j=st.pop(),x=j%W,y=(j-x)/W;sum+=p[j];pts.push([x,y]);
      for(let dy=-1;dy<2;dy++)for(let dx=-1;dx<2;dx++){const X=x+dx,Y=y+dy,q=Y*W+X;if(X>=0&&Y>=0&&X<W&&Y<H&&!seen[q]&&p[q]>.3){seen[q]=1;st.push(q)}}
    }
    if(pts.length<12||sum/pts.length<.5)continue;
    const r=minRect(pts);if(!r||r.w<3||r.h<3)continue;
    const grow=2*r.w*r.h*1.6/(2*(r.w+r.h)),fx=src.width/W,fy=src.height/H;
    boxes.push({x:r.x*fx,y:r.y*fy,w:(r.w+grow)*fx,h:(r.h+grow)*fy,a:r.a});
  }
  return boxes;
}
async function recognize(e,src,b){
  const w=Math.min(1600,Math.max(24,Math.round(b.w/b.h*REC_H))),W=Math.max(w,48),c=canvas(W,REC_H),g=ctx2d(c);
  g.imageSmoothingQuality="high";g.fillStyle="#808080";g.fillRect(0,0,W,REC_H);
  g.translate(w/2,REC_H/2);g.scale(w/b.w,REC_H/b.h);g.rotate(-b.a);g.translate(-b.x,-b.y);g.drawImage(src,0,0);
  const d=g.getImageData(0,0,W,REC_H).data,n=W*REC_H,t=new Float32Array(3*n);
  for(let i=0;i<n;i++)for(let ch=0;ch<3;ch++)t[ch*n+i]=d[i*4+2-ch]/127.5-1;
  const out=(await e.rec.run({[e.rec.inputNames[0]]:new e.ort.Tensor("float32",t,[1,3,REC_H,W])}))[e.rec.outputNames[0]];
  const[,T,C]=out.dims,p=out.data;let last=0;const chars=[];
  for(let i=0;i<T;i++){
    let k=0,v=-1;for(let j=0;j<C;j++)if(p[i*C+j]>v){v=p[i*C+j];k=j}
    if(k&&k!==last)chars.push({c:e.dict[k]||" ",p:v,x:Math.min(1,(i+.5)/T*W/w)})
    last=k;
  }
  while(chars.length&&!chars[0].c.trim())chars.shift();
  while(chars.length&&!chars.at(-1).c.trim())chars.pop();
  // chars: 글자마다의 확신도(p)와 칸 안에서의 위치(x, 0~1). 붙어 읽힌 칸을 나눌 때 씁니다.
  return{text:chars.map(c=>c.c).join(""),chars,low:chars.length?Math.min(...chars.map(c=>c.p)):0};
}
async function read(file,onProgress=()=>{}){
  onProgress("OCR을 준비하는 중입니다…");await tick();
  const e=await init(),bmp=await createImageBitmap(file);
  const k=Math.min(1,MAX_SIDE/Math.max(bmp.width,bmp.height)),src=canvas(Math.round(bmp.width*k),Math.round(bmp.height*k)),g=ctx2d(src);
  g.imageSmoothingQuality="high";g.drawImage(bmp,0,0,src.width,src.height);bmp.close();
  onProgress("글자 위치를 찾는 중입니다…");await tick();
  const boxes=await detect(e,src);
  for(let i=0;i<boxes.length;i++){
    Object.assign(boxes[i],await recognize(e,src,boxes[i]));
    if(i%8===0){onProgress(`글자를 읽는 중입니다… ${i+1}/${boxes.length}`);await tick()}
  }
  return{image:src,boxes:boxes.filter(b=>b.text)};
}
self.LocalOCR={read};
})();
