/** NEXORA Ribbon — vector master traced from the approved December 11 identity.
 * Transparent, theme-aware artwork; no external fonts or network dependencies.
 */
const parse = s => s.trim().split(/\s+/).map(pair => pair.split(",").map(Number));
// Contours manually traced from the approved N ribbon / NEXORA uppercase reference.
const symbol = [
 [
  "0,151 2,140 8,129 17,119 65,88 76,84 86,83 96,85 106,89 121,100 303,239 303,341 300,345 294,344 285,339 83,181 67,168 57,163 46,161 35,163 25,168 16,177 8,188 4,201 3,216 3,290 0,288",
  "front"
 ],
 [
  "3,215 5,199 11,184 20,173 31,166 43,162 54,162 66,167 87,182 87,338 89,351 96,364 108,375 25,326 13,316 6,305 2,293",
  "left"
 ],
 [
  "87,261 270,385 214,421 204,426 194,428 184,427 173,423 106,379 96,368 90,354 87,337",
  "bottom"
 ],
 [
  "125,41 181,6 191,2 201,0 211,2 222,7 368,95 377,103 382,114 382,127 378,140 370,150 302,194 302,168 300,154 292,145 280,137",
  "top"
 ],
 [
  "378,106 384,116 387,129 388,145 388,282 386,295 381,307 373,316 328,343 318,347 310,346 305,343 302,337 302,194 308,185 370,143 379,133 382,122",
  "right"
 ],
 [
  "0,151 3,139 10,127 18,120 65,88 76,84 86,83 96,85 106,89 121,100 303,239 303,244 120,105 105,95 95,91 85,89 76,90 67,94 20,125 12,133 6,145 3,155",
  "edge"
 ],
 [
  "125,41 181,6 191,2 201,0 211,2 222,7 368,95 377,103 382,114 383,124 379,112 374,105 366,99 220,11 210,6 201,4 192,6 183,10 129,44",
  "edgeTop"
 ],
 [
  "2,282 4,297 10,309 23,321 174,419 184,424 194,425 204,423 215,417 266,383 270,385 214,421 204,426 194,428 184,427 173,423 21,325 9,314 4,304 0,290",
  "edgeTop"
 ]
];
const name = [
 [
  "0,0 21,0 32,4 41,11 159,127 159,0 200,0 200,192 169,192 158,188 149,181 43,72 43,192 0,192",
  "ink"
 ],
 [
  "259,0 363,0 396,40 273,40 265,42 260,48 260,74 380,74 358,113 260,113 260,141 262,147 268,149 396,149 364,192 259,192 245,190 234,185 225,177 220,166 218,154 218,41 220,27 226,16 235,8 246,3",
  "ink"
 ],
 [
  "380,0 431,0 441,3 450,10 525,93 451,181 442,189 432,192 380,192 462,93",
  "x"
 ],
 [
  "606,0 551,0 544,3 537,10 498,51 529,88",
  "lime"
 ],
 [
  "529,99 607,192 548,192 500,134",
  "ink"
 ],
 [
  "659,0 738,0 759,3 775,11 787,23 796,40 799,59 799,134 797,153 791,168 779,180 763,188 744,192 658,192 637,188 620,179 607,165 598,146 594,128 594,64 597,44 605,27 617,14 634,5",
  "ink",
  "660,40 736,40 745,42 751,47 755,55 756,66 756,127 754,137 749,145 741,149 659,149 650,147 643,141 638,133 636,124 636,65 638,55 643,47 650,42"
 ],
 [
  "817,0 945,0 965,3 982,10 994,21 1003,36 1008,53 1008,72 1004,91 995,106 983,117 966,124 945,127 997,192 943,192 859,86 940,86 951,83 959,77 965,68 966,56 963,48 956,43 945,40 859,40 859,192 817,192",
  "ink"
 ],
 [
  "998,192 1085,24 1092,13 1100,5 1109,1 1118,0 1127,2 1135,7 1141,14 1147,24 1240,192 1189,192 1117,55 1048,192",
  "ink"
 ],
 [
  "1078,192 1118,117 1160,192",
  "x"
 ]
];
const colors = {
 "dark": {
  "front": [
   [
    0,
    [
     196,
     255,
     105
    ]
   ],
   [
    0.24,
    [
     126,
     249,
     0
    ]
   ],
   [
    0.57,
    [
     98,
     245,
     112
    ]
   ],
   [
    1,
    [
     0,
     218,
     62
    ]
   ]
  ],
  "left": [
   [
    0,
    [
     0,
     67,
     29
    ]
   ],
   [
    0.52,
    [
     0,
     165,
     79
    ]
   ],
   [
    1,
    [
     0,
     128,
     72
    ]
   ]
  ],
  "bottom": [
   [
    0,
    [
     0,
     59,
     40
    ]
   ],
   [
    0.46,
    [
     0,
     113,
     72
    ]
   ],
   [
    1,
    [
     0,
     235,
     150
    ]
   ]
  ],
  "top": [
   [
    0,
    [
     0,
     232,
     134
    ]
   ],
   [
    0.32,
    [
     0,
     186,
     104
    ]
   ],
   [
    1,
    [
     0,
     66,
     43
    ]
   ]
  ],
  "right": [
   [
    0,
    [
     207,
     255,
     141
    ]
   ],
   [
    0.4,
    [
     117,
     240,
     0
    ]
   ],
   [
    1,
    [
     0,
     132,
     0
    ]
   ]
  ],
  "edge": [
   [
    0,
    [
     225,
     255,
     156
    ]
   ],
   [
    1,
    [
     18,
     245,
     130
    ]
   ]
  ],
  "edgeTop": [
   [
    0,
    [
     111,
     255,
     198
    ]
   ],
   [
    1,
    [
     0,
     213,
     138
    ]
   ]
  ],
  "ink": [
   [
    0,
    [
     255,
     255,
     255
    ]
   ],
   [
    1,
    [
     241,
     246,
     243
    ]
   ]
  ],
  "x": [
   [
    0,
    [
     63,
     255,
     148
    ]
   ],
   [
    0.42,
    [
     0,
     230,
     63
    ]
   ],
   [
    1,
    [
     0,
     194,
     43
    ]
   ]
  ],
  "lime": [
   [
    0,
    [
     78,
     239,
     0
    ]
   ],
   [
    1,
    [
     170,
     255,
     118
    ]
   ]
  ]
 },
 "light": {
  "front": [
   [
    0,
    [
     173,
     243,
     74
    ]
   ],
   [
    0.24,
    [
     112,
     222,
     0
    ]
   ],
   [
    0.57,
    [
     65,
     219,
     108
    ]
   ],
   [
    1,
    [
     0,
     182,
     60
    ]
   ]
  ],
  "left": [
   [
    0,
    [
     0,
     65,
     29
    ]
   ],
   [
    0.52,
    [
     0,
     150,
     73
    ]
   ],
   [
    1,
    [
     0,
     112,
     66
    ]
   ]
  ],
  "bottom": [
   [
    0,
    [
     0,
     61,
     40
    ]
   ],
   [
    0.46,
    [
     0,
     108,
     68
    ]
   ],
   [
    1,
    [
     0,
     200,
     132
    ]
   ]
  ],
  "top": [
   [
    0,
    [
     0,
     211,
     121
    ]
   ],
   [
    0.32,
    [
     0,
     168,
     95
    ]
   ],
   [
    1,
    [
     0,
     65,
     43
    ]
   ]
  ],
  "right": [
   [
    0,
    [
     184,
     244,
     111
    ]
   ],
   [
    0.4,
    [
     103,
     212,
     0
    ]
   ],
   [
    1,
    [
     0,
     117,
     0
    ]
   ]
  ],
  "edge": [
   [
    0,
    [
     210,
     255,
     140
    ]
   ],
   [
    1,
    [
     12,
     217,
     116
    ]
   ]
  ],
  "edgeTop": [
   [
    0,
    [
     75,
     237,
     174
    ]
   ],
   [
    1,
    [
     0,
     183,
     119
    ]
   ]
  ],
  "ink": [
   [
    0,
    [
     0,
     72,
     40
    ]
   ],
   [
    1,
    [
     0,
     52,
     31
    ]
   ]
  ],
  "x": [
   [
    0,
    [
     0,
     217,
     109
    ]
   ],
   [
    0.42,
    [
     0,
     196,
     61
    ]
   ],
   [
    1,
    [
     0,
     147,
     40
    ]
   ]
  ],
  "lime": [
   [
    0,
    [
     71,
     206,
     0
    ]
   ],
   [
    1,
    [
     137,
     222,
     72
    ]
   ]
  ]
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
 paint(image,symbol,[112,63,236,245],[389,430],theme);
 paint(image,name,[19,310,415,92],[1240,192],theme);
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
 const dimensions=variant==='access-stacked'?[306,184]:variant==='horizontal'?[556,128]:variant==='symbol'?[384,400]:variant==='wordmark'?[415,92]:[448,448];
 const [w,h]=dimensions;
 let body='';
 if(variant==='access-stacked') {
  body=svgPart(symbol,[100,5,106,118],[389,430],theme,'sym')+svgPart(name,[10,132,286,48],[1240,192],theme,'name');
 } else if(variant==='horizontal') {
  body=svgPart(symbol,[4,6,112,116],[389,430],theme,'sym')+svgPart(name,[143,20,403,89],[1240,192],theme,'name');
 } else if(variant==='symbol') {
  body=svgPart(symbol,[0,0,w,h],[389,430],theme,'sym');
 } else if(variant==='wordmark') {
  body=svgPart(name,[0,0,w,h],[1240,192],theme,'name');
 } else {
  body=svgPart(symbol,[112,63,236,245],[389,430],theme,'sym')+svgPart(name,[19,310,415,92],[1240,192],theme,'name');
 }
 return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+w+' '+h+'" width="'+w+'" height="'+h+'">'+body+'</svg>';
}
// Install icons share the same approved ribbon artwork.
colors.app=colors.dark;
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
 paint(image,symbol,[offset,offset,side,side],[389,430],'app');
 return image;
}
export function renderInstallVector() {
 return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">'+svgPart(symbol,[46,46,420,420],[389,430],'app','app')+'</svg>';
}
