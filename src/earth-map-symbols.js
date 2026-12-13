import {LAKE} from './earth-physics.js';
import {EARTH_RIDGE,earthStreamAt} from './earth-layout.js';

export const landmarks=[
  {name:'Azure Pond',kind:'water',x:LAKE.x,z:LAKE.z},
  {name:'West Ridge',kind:'ridge',x:EARTH_RIDGE.x,z:EARTH_RIDGE.z},
  {name:'Willow Bend',kind:'water',x:earthStreamAt(0,-82).center,z:-82},
  {name:'Sunlit Meadow',kind:'meadow',x:-150,z:145},
  {name:'North Clearing',kind:'meadow',x:-220,z:-170},
];

export function drawSymbol(ctx,kind,x,y,size){
  ctx.save();
  ctx.translate(x,y);
  ctx.scale(size,size);
  ctx.lineCap='round';
  ctx.lineJoin='round';
  ctx.strokeStyle='#051d2c';
  ctx.lineWidth=2;
  ctx.beginPath();
  if(kind==='ship'){
    ctx.fillStyle='#79e3f2';
    ctx.moveTo(0,-11);
    ctx.lineTo(4,-3);
    ctx.lineTo(11,5);
    ctx.lineTo(11,8);
    ctx.lineTo(3,5);
    ctx.lineTo(2,9);
    ctx.lineTo(-2,9);
    ctx.lineTo(-3,5);
    ctx.lineTo(-11,8);
    ctx.lineTo(-11,5);
    ctx.lineTo(-4,-3);
    ctx.closePath();
    ctx.stroke();
    ctx.fill();
  }else if(kind==='pin'){
    ctx.fillStyle='#f4ca81';
    ctx.arc(0,-4,8,Math.PI*.8,Math.PI*2.2);
    ctx.lineTo(0,10);
    ctx.closePath();
    ctx.stroke();
    ctx.fill();
    ctx.fillStyle='#352915';
    ctx.beginPath();
    ctx.arc(0,-4,3,0,2*Math.PI);
    ctx.fill();
  }else{
    ctx.fillStyle='#092a34';
    ctx.strokeStyle='#a4edd6';
    ctx.lineWidth=1.4;
    ctx.arc(0,0,11,0,Math.PI*2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    if(kind==='ridge'){
      ctx.moveTo(-7,4);
      ctx.lineTo(-2,-5);
      ctx.lineTo(3,4);
      ctx.moveTo(1,0);
      ctx.lineTo(4,-3);
      ctx.lineTo(7,4);
    }else if(kind==='water'){
      for(const row of [-2,2]){
        ctx.moveTo(-6,row);
        ctx.bezierCurveTo(-2,row-5,2,row+5,6,row);
      }
    }else{
      for(const dx of [-5,0,5]){
        ctx.moveTo(0,5);
        ctx.lineTo(dx,dx?-2:-6);
      }
    }
    ctx.stroke();
  }
  ctx.restore();
}

export function drawHeading(ctx,x,y,heading,size){
  ctx.save();
  ctx.translate(x,y);
  ctx.rotate(-heading);
  ctx.scale(size,size);
  const cone=ctx.createRadialGradient(0,0,0,0,0,66);
  cone.addColorStop(0,'#c9fffe99');
  cone.addColorStop(1,'#c9fffe00');
  ctx.fillStyle=cone;
  ctx.beginPath();
  ctx.moveTo(0,0);
  ctx.arc(0,0,66,-Math.PI*.69,-Math.PI*.31);
  ctx.fill();
  ctx.fillStyle='#fff';
  ctx.strokeStyle='#07212e';
  ctx.lineWidth=2;
  ctx.lineJoin='round';
  ctx.beginPath();
  ctx.moveTo(0,-12);
  ctx.lineTo(9,9);
  ctx.lineTo(0,5);
  ctx.lineTo(-9,9);
  ctx.closePath();
  ctx.stroke();
  ctx.fill();
  ctx.restore();
}
