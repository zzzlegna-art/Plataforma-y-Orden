type OcrWorker = {
  setParameters: (params: Record<string, string>) => Promise<unknown>;
  recognize: (image: HTMLCanvasElement) => Promise<{data:{text:string;confidence:number}}>;
  terminate: () => Promise<unknown>;
};
type OcrEngine = {createWorker: (lang:string, oem:number, options:Record<string,unknown>)=>Promise<OcrWorker>};
let loadingEngine: Promise<OcrEngine> | undefined;
const root = () => new URL("nx-ocr/", new URL(import.meta.env.BASE_URL, window.location.origin)).href;
const loadEngine = () => {
  if (loadingEngine) return loadingEngine;
  loadingEngine = new Promise<OcrEngine>((resolve,reject) => {
    const script=document.createElement("script");
    script.src=root()+"tesseract.min.js";
    script.async=true;
    const fail=()=>{script.remove();reject(new Error("No se pudo cargar el lector de imágenes."));};
    const timeout=window.setTimeout(fail,30000);
    script.onerror=()=>{window.clearTimeout(timeout);fail();};
    script.onload=()=>{
      window.clearTimeout(timeout);
      const engine=(window as unknown as {Tesseract?:OcrEngine}).Tesseract;
      if(engine?.createWorker) resolve(engine); else fail();
    };
    document.head.appendChild(script);
  }).catch(error=>{loadingEngine=undefined;throw error;});
  return loadingEngine;
};

export async function prepareImageForOcr(file:File) {
  if (!["image/jpeg","image/png","image/webp"].includes(file.type) || file.size>15*1024*1024 || !file.size) {
    throw new Error("Selecciona una imagen JPG, PNG o WEBP de hasta 15 MB.");
  }
  const url=URL.createObjectURL(file);
  try {
    const image=new Image();
    image.src=url;
    await image.decode();
    if(!image.naturalWidth || !image.naturalHeight || image.naturalWidth*image.naturalHeight>40_000_000) throw new Error("La imagen es demasiado grande.");
    const scale=Math.min(2,2200/Math.max(image.naturalWidth,image.naturalHeight));
    const canvas=document.createElement("canvas");
    canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));
    canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));
    const ctx=canvas.getContext("2d",{willReadFrequently:true});
    if(!ctx) throw new Error("Tu dispositivo no permite preparar la imagen.");
    ctx.fillStyle="#fff";ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(image,0,0,canvas.width,canvas.height);
    const w=canvas.width,h=canvas.height;
    const pixels=ctx.getImageData(0,0,w,h);
    const d=pixels.data;
    // Conservar texto negro, reducir cabeceras coloreadas y líneas largas de tablas.
    for(let i=0;i<d.length;i+=4){
      const gray=Math.max(d[i],d[i+1],d[i+2]);
      const value=gray>150?255:Math.min(255,gray*1.5);
      d[i]=d[i+1]=d[i+2]=value;
    }
    // Medir las líneas antes de borrar nada: las intersecciones y el JPEG
    // pueden interrumpirlas, por lo que una secuencia continua no es fiable.
    const rowCounts=new Uint32Array(h),colCounts=new Uint32Array(w);
    for(let y=0;y<h;y++){
      for(let x=0;x<w;x++){
        if(d[(y*w+x)*4]<190){rowCounts[y]++;colCounts[x]++;}
      }
    }
    const clear=(x:number,y:number)=>{const i=(y*w+x)*4;d[i]=d[i+1]=d[i+2]=255;};
    for(let y=0;y<h;y++){
      if(rowCounts[y]>w*.45){
        for(let yy=Math.max(0,y-1);yy<=Math.min(h-1,y+1);yy++)for(let x=0;x<w;x++)clear(x,yy);
      }
    }
    for(let x=0;x<w;x++){
      if(colCounts[x]>h*.35){
        for(let xx=Math.max(0,x-1);xx<=Math.min(w-1,x+1);xx++)for(let y=0;y<h;y++)clear(xx,y);
      }
    }
    // El margen evita perder cabeceras o totales junto al borde de la captura.
    const padded=document.createElement("canvas");
    padded.width=w+48;padded.height=h+48;
    const paddedCtx=padded.getContext("2d");
    if(!paddedCtx)throw new Error("No se pudo preparar el margen de lectura.");
    paddedCtx.fillStyle="#fff";paddedCtx.fillRect(0,0,padded.width,padded.height);
    paddedCtx.putImageData(pixels,24,24);
    canvas.width=0;canvas.height=0;
    return padded;
  } finally { URL.revokeObjectURL(url); }
}

export async function readOrderImage(file:File, onProgress:(progress:number)=>void) {
  const canvas=await prepareImageForOcr(file);
  const engine=await loadEngine();
  const worker=await engine.createWorker("spa+eng",1,{
    workerPath:root()+"worker.min.js",corePath:root()+"tesseract-core-lstm.wasm.js",
    langPath:root()+"lang",workerBlobURL:false,
    logger:(message:{status?:string;progress?:number})=>{
      if(message.status==="recognizing text")onProgress(Math.max(20,Math.min(99,20+80*(message.progress??0))));
    },
  });
  try {
    await worker.setParameters({tessedit_pageseg_mode:"6",preserve_interword_spaces:"1"});
    const result=await worker.recognize(canvas);
    onProgress(100);
    return result.data;
  } finally { await worker.terminate(); canvas.width=0;canvas.height=0; }
}
