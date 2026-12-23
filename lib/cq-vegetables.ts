import sharp from "sharp";
import patterns from "../content/cq-print-features.json";
type Box = [number,number];
type Pixels = {data:Buffer; w:number; h:number};
function runs(n:number, ink:(i:number)=>boolean) {
  const out: Box[] = [];
  for (let i=0;i<n;i++) {
    if (!ink(i)) continue;
    const start=i;
    while(i<n && ink(i)) i++;
    out.push([start,i]);
  }
  return out;
}

// Features describe ink density, independent of position within the changing table.
function shape({data,w}:Pixels, [l,r]:Box,[t,b]:Box,nx:number,ny:number) {
  while(t<b && !data.subarray(t*w+l,t*w+r).some(v=>v<135))t++;
  while(b>t && !data.subarray((b-1)*w+l,(b-1)*w+r).some(v=>v<135))b--;
  const bins=new Uint16Array(nx*ny);
  for(let y=t;y<b;y++)for(let x=l;x<r;x++)if(data[y*w+x]<135){
    bins[Math.floor((y-t)*ny/(b-t))*nx+Math.floor((x-l)*nx/(r-l))]++;
  }
  return Array.from(bins,n=>Math.min(15,Math.round(n*nx*ny*12/((r-l)*(b-t)||1))).toString(16)).join("");
}
export async function features(image:Buffer) {
  const {data,info}=await sharp(image,{limitInputPixels:4000000}).flatten({background:"#fff"}).greyscale().raw().toBuffer({resolveWithObject:true});
  const {width:w,height:h}=info;
  const pixels={data,w,h};
  const rows=runs(h,y=>data.subarray(y*w,y*w+Math.floor(w*0.96)).some(v=>v<135)).filter(([a,b])=>b-a>13);
  if(rows.length!==25 || w<1250 || w>1750 || h<1200)throw Error("未识别蔬菜表格");
  const boxes=(row:Box)=>runs(w,x=>{
    for(let y=row[0];y<row[1];y++)if(data[y*w+x]<135)return true;
    return false;
  });
  function field(row:Box,start:number,end:number,n:number) {
    const xs=boxes(row).filter(([x])=>x>=w*start && x<w*end);
    if(!xs.length)return "";
    return shape(pixels,[xs[0][0],xs[xs.length-1][1]],row,n,12);
  }
  const title=boxes(rows[0]).filter(([x])=>x<0.94*w);
  const end=title.at(-1)?.[1]??0;
  if(end<400)throw Error("标题缺失");
  const header=shape(pixels,[end-320,end],rows[0],60,10);
  const unit=field(rows[1],0.24,0.51,40);
  return {header,unit,lines:rows.slice(2,-1).map(row=>{
    const name=field(row,0,0.19,26);
    const digits=boxes(row).filter(([x])=>x>w*0.27&&x<w*0.54).map(([l,r])=>
      r-l<=6?".":shape(pixels,[l,r],row,9,14));
    return {name,digits};
  })};
}

// Calibrated on Chongqing agriculture reports 2026/49 and 2026/50.
// Match the retail heading and 元/公斤 header before reading any values.
// Week-to-week ordering changes, so never map an item by row number.
function distance(a:string,b:string) {
  if(!a || a.length!==b.length) return Infinity;
  let sum=0;
  for(let i=0;i<a.length;i++) sum+=(parseInt(a[i],16)-parseInt(b[i],16))**2;
  return sum/a.length;
}
function identify(bank:Record<string,string[]>,value:string) {
  const scores=Object.entries(bank).map(([key,variants])=>({
    key, error: Math.min(...variants.map(s=>distance(s,value))),
  })).sort((a,b)=>a.error-b.error);
  return scores[0].error<1.25 && scores[1].error-scores[0].error>2 ? scores[0].key : "";
}
export async function readVegetables(image:Buffer) {
  const {header,unit,lines}=await features(image);
  if (!patterns.header.some(s=>distance(s,header)<1) || !patterns.unit.some(s=>distance(s,unit)<1)) {
    throw Error("表头或单位不符");
  }
  const seen=new Set<string>();
  const values:Record<string,number>={};
  for(const line of lines) {
    const id=identify(patterns.name,line.name);
    if(!id || id.startsWith("_")) continue;
    if(seen.has(id)) throw Error("品名重复");
    seen.add(id);
    const number=line.digits.map(d=>d==="."?".":identify(patterns.numbers,d)||"?").join("");
    if(!/^\d{1,2}\.\d{2}$/.test(number)) continue;
    const cents=Number(number.replace(".",""));
    if(cents>=20) values["home-"+id]=Math.round(cents/2)/100;
  }
  if(Object.keys(values).length<10)throw Error("可确认的蔬菜报价不足");
  return values;
}
