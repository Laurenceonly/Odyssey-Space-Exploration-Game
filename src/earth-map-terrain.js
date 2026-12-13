import {EARTH_PATHS,EARTH_LOOP,EARTH_RIDGE_ROUTE,earthGrassDryness,earthMeadowCover,earthWoodland} from './earth-layout.js';
import {SITE_RADIUS,terrainHeight,waterLevelAt} from './earth-physics.js';
import {MAP_EXTENT} from './earth-map-state.js';

export const CHART_BACKGROUND='#081b27';
const RASTER_SIZE=768;
const CHART_SPAN=MAP_EXTENT*2;
const clamp=(value,min,max)=>Math.min(max,Math.max(min,value));
const lowland=[15,54,69],meadow=[65,132,119],woodland=[10,66,65];
const shallows=[69,207,222],deepWater=[15,76,149];

export function paintEarthTerrain(canvas){
  const ctx=canvas.getContext('2d'),size=canvas.width;
  const scale=size/CHART_SPAN,screen=value=>(value+MAP_EXTENT)*scale;
  const raster=document.createElement('canvas');
  raster.width=raster.height=RASTER_SIZE;
  const rasterContext=raster.getContext('2d');
  const image=rasterContext.createImageData(RASTER_SIZE,RASTER_SIZE),pixels=image.data;
  const spacing=CHART_SPAN/RASTER_SIZE, stride=RASTER_SIZE+2;
  const heights=new Float32Array(stride*stride);
  for(let row=0;row<stride;row++)for(let col=0;col<stride;col++){
    heights[row*stride+col]=terrainHeight((col-.5)*spacing-MAP_EXTENT,(row-.5)*spacing-MAP_EXTENT);
  }
  for(let row=0;row<RASTER_SIZE;row++)for(let col=0;col<RASTER_SIZE;col++){
    const x=(col+.5)*spacing-MAP_EXTENT,z=(row+.5)*spacing-MAP_EXTENT;
    if(x*x+z*z>SITE_RADIUS**2)continue;
    const sample=(row+1)*stride+col+1,offset=(row*RASTER_SIZE+col)*4;
    const height=heights[sample],water=waterLevelAt(x,z);
    const light=(heights[sample+1]-heights[sample-1])+(heights[sample+stride]-heights[sample-stride])*.8;
    const grain=((Math.imul(col+1,374761393)^Math.imul(row+1,668265263))>>>0)%13-6;
    if(water!==null){
      const depth=clamp((water-height)/5,0,1);
      for(let channel=0;channel<3;channel++){
        pixels[offset+channel]=shallows[channel]+(deepWater[channel]-shallows[channel])*depth+grain*.45;
      }
    }else{
      const warmth=clamp(.32+earthGrassDryness(x,z)*.5+earthMeadowCover(x,z)*.28+height*.012,0,1);
      const canopy=clamp(earthWoodland(x,z)*1.8,0,.93);
      const relief=clamp(light*23,-28,27)+grain*(.7+canopy*1.6);
      for(let channel=0;channel<3;channel++){
        const grass=lowland[channel]+(meadow[channel]-lowland[channel])*warmth;
        pixels[offset+channel]=grass+(woodland[channel]-grass)*canopy+relief;
      }
    }
    pixels[offset+3]=255;
  }
  rasterContext.putImageData(image,0,0);
  ctx.clearRect(0,0,size,size);
  ctx.save();
  ctx.beginPath();ctx.arc(size/2,size/2,SITE_RADIUS*scale,0,Math.PI*2);ctx.clip();
  ctx.fillStyle=CHART_BACKGROUND;ctx.fillRect(0,0,size,size);
  ctx.drawImage(raster,0,0,size,size);

  ctx.restore();
  // Sample contour vertices once. Skip flat cells and draw index lines every 10 m.
  const steps=192,step=CHART_SPAN/steps,points=steps+1;
  const grid=new Float32Array(points*points);
  for(let row=0;row<points;row++)for(let col=0;col<points;col++){
    grid[row*points+col]=terrainHeight(col*step-MAP_EXTENT,row*step-MAP_EXTENT);
  }
  const contours=new Map();
  for(let row=0;row<steps;row++)for(let col=0;col<steps;col++){
    const i=row*points+col;
    const a=grid[i],b=grid[i+1],c=grid[i+points+1],d=grid[i+points];
    const min=Math.min(a,b,c,d),max=Math.max(a,b,c,d);
    const x=col*step,z=row*step,width=step;
    for(let level=(Math.floor(min/2)+1)*2;level<=max;level+=2){
      const hits=[];
      if((a<level)!==(b<level))hits.push([x+width*(level-a)/(b-a),z]);
      if((b<level)!==(c<level))hits.push([x+width,z+width*(level-b)/(c-b)]);
      if((c<level)!==(d<level))hits.push([x+width*(level-d)/(c-d),z+width]);
      if((d<level)!==(a<level))hits.push([x,z+width*(level-a)/(d-a)]);
      const segments=contours.get(level)??[];
      if(hits.length===4&&((a+b+c+d)/4<level)===(a<level))hits.push(hits.shift());
      segments.push(...hits);contours.set(level,segments);
    }
  }
  return contours;
}

export function drawGeography(ctx,contours,sx,sz,scale,ratio,zoom){
  ctx.save();
  ctx.beginPath();
  ctx.arc(sx(0),sz(0),SITE_RADIUS*scale,0,Math.PI*2);
  ctx.clip();
  const step=CHART_SPAN/192;
  const origin=sx(-MAP_EXTENT),top=sz(-MAP_EXTENT);
  const factor=scale;
  for(const [level,hits] of contours){
    const major=level%10===0;
    if(!major&&zoom<1.75)continue;
    ctx.beginPath();
    for(let i=0;i<hits.length;i+=2){
      const [x,z]=hits[i],end=hits[i+1];
      const left=origin+x*factor,y=top+z*factor;
      const margin=step*scale;
      if(left < -margin||left>ctx.canvas.width+margin||y < -margin||y>ctx.canvas.height+margin)continue;
      ctx.moveTo(left,y);
      ctx.lineTo(origin+end[0]*factor,top+end[1]*factor);
    }
    ctx.lineWidth=ratio*(major?1.2:.85);
    ctx.strokeStyle=major?'#b0ffe28c':'#98eedc50';
    ctx.stroke();
  }
  ctx.lineJoin='round';
  ctx.lineCap='round';
  for(const trail of EARTH_PATHS){
    const primary=trail===EARTH_LOOP;
    const width=ratio*(primary?2.8:1.65)*Math.min(1,zoom/2+.35);
    ctx.beginPath();
    for(const [index,[x,z]] of trail.entries()){
      if(index===0)ctx.moveTo(sx(x),sz(z));
      else ctx.lineTo(sx(x),sz(z));
    }
    ctx.lineWidth=width+2*ratio;
    ctx.strokeStyle='#061e2a99';
    ctx.stroke();
    if(trail===EARTH_RIDGE_ROUTE)ctx.setLineDash([3*ratio,4*ratio]);
    ctx.lineWidth=width;
    ctx.strokeStyle=primary?'#ffecb3':'#decfa5';
    ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.restore();
}
