import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, cpSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const out=resolve("public/nx-ocr");
const temp=mkdtempSync(join(tmpdir(),"nx-ocr-"));
function extract(spec){
  const dir=mkdtempSync(join(temp,"pkg-"));
  const result=JSON.parse(execFileSync("npm",["pack",spec,"--ignore-scripts","--json","--pack-destination",dir],{encoding:"utf8"}));
  execFileSync("tar",["-xzf",join(dir,result[0].filename),"-C",dir]);
  return join(dir,"package");
}
try{
  const engine=extract("tesseract.js@6.0.1");
  const core=extract("tesseract.js-core@6.0.0");
  const es=extract("@tesseract.js-data/spa@1.0.0");
  const en=extract("@tesseract.js-data/eng@1.0.0");
  const staged=join(temp,"assets");
  mkdirSync(join(staged,"lang"),{recursive:true});
  cpSync(join(engine,"dist/tesseract.min.js"),join(staged,"tesseract.min.js"));
  cpSync(join(engine,"dist/worker.min.js"),join(staged,"worker.min.js"));
  for(const name of ["tesseract-core-lstm.wasm.js","tesseract-core-lstm.wasm"]) {
    if(existsSync(join(core,name)))cpSync(join(core,name),join(staged,name));
  }
  if(!existsSync(join(staged,"tesseract-core-lstm.wasm.js")))throw new Error("Falta el núcleo OCR.");
  cpSync(join(es,"4.0.0_best_int/spa.traineddata.gz"),join(staged,"lang/spa.traineddata.gz"));
  cpSync(join(en,"4.0.0_best_int/eng.traineddata.gz"),join(staged,"lang/eng.traineddata.gz"));
  for(const [dir,name] of [[engine,"tesseract"],[core,"core"],[es,"spa"],[en,"eng"]]) {
    for(const license of ["LICENSE","LICENSE.md","LICENSE.txt"])if(existsSync(join(dir,license))){cpSync(join(dir,license),join(staged,name+"-"+license));break;}
  }
  rmSync(out,{recursive:true,force:true});cpSync(staged,out,{recursive:true});
  console.log("Recursos OCR preparados localmente.");
}finally{rmSync(temp,{recursive:true,force:true});}
