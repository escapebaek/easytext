// OCR 실행 파일과 모델을 ocr/*.js 로 묶습니다. 사용자는 실행할 필요가 없습니다.
// 사용법: node tools/build-ocr-assets.mjs <det.onnx> <rec.onnx> <dict.txt> <onnxruntime-web 폴더> <esbuild 모듈 경로>
import{readFileSync,writeFileSync}from"node:fs";
import{gzipSync}from"node:zlib";
import{pathToFileURL}from"node:url";
import{resolve}from"node:path";
const[det,rec,dict,ortDir,esb]=process.argv.slice(2);
if(!esb)throw Error("인자 5개가 필요합니다.");
const{build}=await import(pathToFileURL(resolve(esb)));
await build({entryPoints:[`${ortDir}/dist/ort.wasm.bundle.min.mjs`],bundle:true,minify:true,format:"iife",globalName:"ort",platform:"browser",
  external:["node:*","module","worker_threads","fs","path","url","os"],define:{"import.meta.url":"location.href"},outfile:"ocr/ort.js",legalComments:"inline"});
for(const[name,file]of Object.entries({det,rec,dict,wasm:`${ortDir}/dist/ort-wasm-simd-threaded.wasm`}))
  writeFileSync(`ocr/${name}.js`,`(self.OCR_ASSETS??={}).${name}="${gzipSync(readFileSync(file),{level:9}).toString("base64")}";\n`);
