/** Emerald brand master. Contours traced from the approved silver/green Nexora
 * reference, adapted to transparent artwork and high-contrast light surfaces.
 * Pure JS rasterization; no fonts, network or native image dependencies.
 */
const parse = s => s.trim().split(/\s+/).map(pair => pair.split(",").map(Number));
const symbol = [
 // Faceted upper cap and the inward arrow.
 ["37,57 41,53 120,5 127,2 140,2 242,62 246,66 250,74 250,80 246,88 198,116 192,118 191,107 190,101 181,93 175,88 158,73 142,63 127,53 123,53 119,56 116,62 116,104", "roof"],
 // Open C-shaped shell on the left.
 ["15,69 21,67 29,69 48,77 116,120 116,122 90,143 51,120 47,119 45,121 45,172 48,180 51,183 141,238 143,241 144,252 140,260 133,267 124,271 113,271 104,266 16,210 7,202 3,193 3,90 5,83 8,78", "shell"],
 // Check mark on the front face, separate from the cap.
 ["58,142 59,141 66,143 91,158 169,97 180,89 180,117 175,127 168,133 149,148 99,186 95,188 88,188 60,171 58,165", "check"],
 // Four modular panels on the right face.
 ["209,123 250,99 252,100 252,141 250,145 209,168 208,165 208,130", "panel"],
 ["157,154 195,130 200,129 201,131 201,164 200,173 158,198 157,195", "panel"],
 ["208,178 248,154 251,154 252,155 252,191 247,203 240,209 210,226 208,221", "panel"],
 ["158,207 193,186 199,184 201,187 200,231 197,234 180,243 157,256 157,250", "panel"]
];
const name = [
 ["5,4 36,4 50,11 138,105 139,12 143,6 148,4 179,4 179,163 149,163 135,158 46,65 45,157 43,160 36,163 5,163", "ink"],
 ["223,44 212,52 204,61 196,75 192,89 192,110 195,122 202,136 214,149 225,156 240,162 254,165 274,166 295,163 307,159 323,150 334,138 333,136 308,125 295,135 285,139 257,139 242,132 236,126 230,114 231,109 342,109 342,90 339,76 330,59 319,48 302,38 272,32 244,35", "ink", "230,85 234,75 242,66 253,60 262,58 275,58 288,62 300,72 305,83 304,87 231,87"],
 ["337,36 380,36 386,38 394,45 439,98 436,104 391,156 384,161 336,162 346,148 389,99 337,40", "x"],
 ["497,36 449,37 444,40 424,65 444,89 450,93", "ink"],
 ["424,132 441,154 449,161 498,162 449,103", "ink"],
 ["527,40 512,49 501,60 493,73 489,85 489,114 497,133 503,141 513,150 527,158 546,164 563,166 591,163 603,159 622,148 636,132 644,111 643,84 635,65 629,57 610,42 582,33 551,33", "ink", "548,62 558,59 579,60 591,66 601,76 606,88 607,106 601,122 590,133 574,139 558,139 544,134 532,123 526,108 527,86 533,74"],
 ["740,34 710,33 693,36 673,46 663,57 656,77 656,163 693,163 693,86 695,76 706,64 716,61 740,61", "ink"],
 ["754,40 754,66 788,59 817,59 831,64 838,70 841,77 841,87 815,84 784,85 766,89 750,98 740,113 739,134 744,146 753,155 775,164 801,166 822,162 836,154 841,149 843,163 878,163 878,75 873,59 863,47 850,39 825,33 789,33", "ink", "775,126 776,120 780,114 794,108 816,107 841,111 841,121 838,128 830,136 817,141 796,142 785,139 777,132"]
];
const colors = {
 dark: {
  roof:[[0,[248,251,250]],[.45,[178,220,206]],[.75,[25,166,110]],[1,[17,94,58]]],
  shell:[[0,[250,252,251]],[.29,[221,240,233]],[.7,[78,164,131]],[1,[24,190,119]]],
  check:[[0,[242,250,245]],[.38,[147,216,179]],[1,[17,112,72]]],
  panel:[[0,[100,215,154]],[.42,[33,172,103]],[1,[17,94,58]]],
  ink:[[0,[250,252,251]],[1,[213,229,219]]],
  x:[[0,[100,218,155]],[.38,[37,128,68]],[.72,[23,107,64]],[1,[49,190,111]]]
 },
 light: {
  roof:[[0,[72,165,114]],[.45,[37,128,68]],[1,[17,94,58]]],
  shell:[[0,[37,128,68]],[.42,[23,107,64]],[1,[50,167,105]]],
  check:[[0,[67,166,111]],[1,[17,94,58]]],
  panel:[[0,[58,165,108]],[1,[17,94,58]]],
  ink:[[0,[20,37,29]],[1,[35,63,46]]],
  x:[[0,[56,164,101]],[.42,[23,107,64]],[1,[37,128,68]]]
 }
};
const inside = (pts,x,y) => {
 let yes=false;
 for(let i=0,j=pts.length-1;i<pts.length;j=i++){
  const [a,b]=pts[i], [c,d]=pts[j];
  if((b>y)!==(d>y) && x<(c-a)*(y-b)/(d-b)+a) yes=!yes;
 }
 return yes;
};
const blend = (stops,v) => {
 const q=Math.max(0,Math.min(1,v));
 let i=1;while(i<stops.length-1 && stops[i][0]<q)i++;
 const [a,c]=stops[i-1], [b,d]=stops[i];
 const f=(q-a)/(b-a);
 return c.map((v,j)=>Math.round(v+(d[j]-v)*f));
};
function paint(img,shapes,box,source,theme) {
 const [bx,by,bw,bh]=box, [sw,sh]=source;
 const k=Math.min(bw/sw,bh/sh), ox=bx+(bw-sw*k)/2,oy=by+(bh-sh*k)/2;
 for(const [path,tone,...holePaths] of shapes){
  const p=parse(path).map(([x,y])=>[ox+x*k,oy+y*k]);
  const holes=holePaths.map(h=>parse(h).map(([x,y])=>[ox+x*k,oy+y*k]));
  const x0=Math.max(0,Math.floor(Math.min(...p.map(v=>v[0])))),x1=Math.min(img.w,Math.ceil(Math.max(...p.map(v=>v[0]))));
  const y0=Math.max(0,Math.floor(Math.min(...p.map(v=>v[1])))),y1=Math.min(img.h,Math.ceil(Math.max(...p.map(v=>v[1]))));
  const stops=colors[theme][tone];
  for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){
   let hits=0;
   for(const dy of [.125,.375,.625,.875])for(const dx of [.125,.375,.625,.875]){
    if(inside(p,x+dx,y+dy) && !holes.some(h=>inside(h,x+dx,y+dy)))hits++;
   }
   if(!hits)continue;
   const v=(y-y0)/Math.max(1,y1-y0-1),rgb=blend(stops,v),a=hits/16,i=(y*img.w+x)*4;
   const prev=img.pixels[i+3]/255, alpha=a+prev*(1-a);
   for(let j=0;j<3;j++)img.pixels[i+j]=Math.round((rgb[j]*a+img.pixels[i+j]*prev*(1-a))/alpha);
   img.pixels[i+3]=Math.round(alpha*255);
  }
 }
}
export function renderEmeraldBrand(theme) {
 const image={w:448,h:448,pixels:Buffer.alloc(448*448*4)};
 paint(image,symbol,[112,63,236,245],[255,273],theme);
 paint(image,name,[19,310,415,92],[883,167],theme);
 return image;
}

// Vector master: preserve the existing contours and gradients; no raster embedded in SVG.
function svgPart(shapes,box,source,theme,prefix) {
 const [bx,by,bw,bh]=box,[sw,sh]=source;
 const k=Math.min(bw/sw,bh/sh),ox=bx+(bw-sw*k)/2,oy=by+(bh-sh*k)/2;
 const defs=Object.entries(colors[theme]).map(([tone,stops])=>
  '<linearGradient id="'+prefix+'-'+tone+'" x1="0" y1="0" x2="0" y2="1">'+
  stops.map(([offset,rgb])=>'<stop offset="'+offset+'" stop-color="rgb('+rgb.join(',')+')"/>').join('')+'</linearGradient>').join('');
 const polygons=shapes.map(([path,tone,...holes])=>{
  const d=[path,...holes].map(points=>'M'+parse(points).map(p=>p.join(',')).join('L')+'Z').join(' ');
  return '<path d="'+d+'" fill-rule="evenodd" fill="url(#'+prefix+'-'+tone+')"/>';
 }).join('');
 return '<defs>'+defs+'</defs><g transform="translate('+ox+' '+oy+') scale('+k+')">'+polygons+'</g>';
}
export function renderEmeraldVector(theme,variant) {
 const dimensions=variant==='horizontal'?[556,128]:variant==='symbol'?[384,400]:variant==='wordmark'?[415,92]:[448,448];
 const [w,h]=dimensions;
 let body='';
 if(variant==='horizontal') {
  body=svgPart(symbol,[4,6,112,116],[255,273],theme,'sym')+svgPart(name,[143,20,403,89],[883,167],theme,'name');
 } else if(variant==='symbol') {
  body=svgPart(symbol,[0,0,w,h],[255,273],theme,'sym');
 } else if(variant==='wordmark') {
  body=svgPart(name,[0,0,w,h],[883,167],theme,'name');
 } else {
  body=svgPart(symbol,[112,63,236,245],[255,273],theme,'sym')+svgPart(name,[19,310,415,92],[883,167],theme,'name');
 }
 return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+w+' '+h+'" width="'+w+'" height="'+h+'">'+body+'</svg>';
}
// Installation artwork: same cube/check mark, emerald with cool highlights,
// rendered independently at each requested pixel size instead of enlarging 192px.
colors.app={
 ...colors.dark,
 roof:[[0,[65,239,163]],[.42,[19,184,143]],[.8,[18,142,137]],[1,[12,101,97]]],
 shell:[[0,[73,250,179]],[.4,[23,186,133]],[1,[14,103,92]]],
 check:[[0,[224,255,229]],[.38,[136,244,180]],[1,[22,164,116]]],
 panel:[[0,[82,237,173]],[.42,[30,184,145]],[1,[13,112,115]]]
};
export function renderInstallIcon(size,kind='any') {
 const image={w:size,h:size,pixels:Buffer.alloc(size*size*4)};
 if(kind!=='any'){
  for(let i=0;i<image.pixels.length;i+=4){
   image.pixels[i]=10;image.pixels[i+1]=25;image.pixels[i+2]=19;image.pixels[i+3]=255;
  }
 }
 const fraction=kind==='maskable'?.61:kind==='apple'?.78:.82;
 const side=Math.round(size*fraction);
 const offset=Math.floor((size-side)/2);
 paint(image,symbol,[offset,offset,side,side],[255,273],'app');
 return image;
}
export function renderInstallVector() {
 return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">'+svgPart(symbol,[46,46,420,420],[255,273],'app','app')+'</svg>';
}
