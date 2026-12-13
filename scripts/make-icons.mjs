// Generate PWA PNGs using the Lagos stealth-fiction mark (no image dependencies).
import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const out = fileURLToPath(new URL("../public/icons/", import.meta.url));
mkdirSync(out, { recursive: true });
const C = { bg:[12,13,15], red:[181,43,39], redGlow:[75,20,20], steel:[119,113,107], pale:[213,208,200], ink:[5,6,8] };
const table=(()=>{const t=new Uint32Array(256);for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xedb88320^(c>>>1):c>>>1;t[n]=c>>>0;}return t;})();
function crc32(b){let c=0xffffffff;for(const v of b)c=table[(c^v)&255]^(c>>>8);return(c^0xffffffff)>>>0;}
function chunk(type,data){const l=Buffer.alloc(4);l.writeUInt32BE(data.length);const body=Buffer.concat([Buffer.from(type),data]);const c=Buffer.alloc(4);c.writeUInt32BE(crc32(body));return Buffer.concat([l,body,c]);}
function png(s,pixel){const raw=Buffer.alloc(s*(s*4+1));for(let y=0;y<s;y++)for(let x=0;x<s;x++){const [r,g,b,a=255]=pixel(x,y,s),o=y*(s*4+1)+1+x*4;raw[o]=r;raw[o+1]=g;raw[o+2]=b;raw[o+3]=a;}const h=Buffer.alloc(13);h.writeUInt32BE(s,0);h.writeUInt32BE(s,4);h[8]=8;h[9]=6;return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk("IHDR",h),chunk("IDAT",deflateSync(raw,{level:9})),chunk("IEND",Buffer.alloc(0))]);}
const inside=(x,y,p)=>{let v=false;for(let i=0,j=p.length-1;i<p.length;j=i++){const[a,b]=p[i],[c,d]=p[j];if((b>y)!==(d>y)&&x<(c-a)*(y-b)/(d-b)+a)v=!v;}return v;};
const dist=(x,y,a,b,c,d)=>{const dx=c-a,dy=d-b,t=Math.max(0,Math.min(1,((x-a)*dx+(y-b)*dy)/(dx*dx+dy*dy)));return Math.hypot(x-a-t*dx,y-b-t*dy);};
const figure=[[.31,.68],[.33,.56],[.37,.49],[.44,.44],[.46,.40],[.45,.35],[.46,.30],[.49,.27],[.54,.27],[.58,.30],[.59,.35],[.57,.41],[.63,.44],[.68,.51],[.70,.68]];
function mark(x,y,s,maskable){const nx=(x+.5)/s,ny=(y+.5)/s;const k=maskable?.78:1,X=(nx-.5)/k+.5,Y=(ny-(maskable?.46:.40))/k+.40;let bg=[Math.round(41-(29*ny)),Math.round(39-(30*ny)),Math.round(37-(28*ny))];const glow=Math.max(0,1-Math.hypot(X-.49,Y-.38)/.45)*.34;bg=bg.map((v,i)=>Math.round(v*(1-glow)+C.redGlow[i]*glow));if(!maskable){const ax=Math.abs(nx-.5),ay=Math.abs(ny-.5),r=.14;if(ax>.5-r&&ay>.5-r&&Math.hypot(ax-(.5-r),ay-(.5-r))>r)return[0,0,0,0];}
if(Math.abs(Math.hypot(X-.5,Y-.37)-.295)<.006)return C.red;
if((Math.abs(X-.5)<.006&&(Y<.15||(Y>.59&&Y<.68)))||(Math.abs(Y-.37)<.006&&((X>.17&&X<.23)||(X>.77&&X<.83))))return C.red;
if(Math.hypot(X-.525,Y-.335)<.052||inside(X,Y,figure))return C.ink;
if(dist(X,Y,.62,.43,.705,.29)<.012||dist(X,Y,.705,.29,.735,.305)<.012||dist(X,Y,.735,.305,.715,.39)<.012)return C.pale;
if(inside(X,Y,[[.59,.43],[.65,.40],[.70,.44],[.66,.50],[.61,.49]]))return C.ink;
const skyline=[[0,.75],[.08,.71],[.13,.74],[.18,.68],[.23,.73],[.29,.70],[.34,.76],[.40,.72],[.46,.75],[.52,.69],[.58,.74],[.64,.70],[.70,.75],[.77,.68],[.83,.73],[.90,.69],[1,.74],[1,1],[0,1]];
if(inside(nx,ny,skyline))return C.bg;
if(ny>.83&&ny<.835)return C.pale;
return[...bg,255];}
const normal=(x,y,s)=>mark(x,y,s,false),safe=(x,y,s)=>mark(x,y,s,true);
writeFileSync(join(out,"icon-192.png"),png(192,normal));
writeFileSync(join(out,"icon-512.png"),png(512,normal));
writeFileSync(join(out,"apple-touch-icon.png"),png(180,normal));
writeFileSync(join(out,"maskable-512.png"),png(512,safe));
console.log("Stealth-themed icons written to public/icons.");
