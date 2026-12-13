import {Vector3} from 'three';
import {SITE_RADIUS,terrainHeight as earthHeight} from './earth-physics.js';
import {landmarks,drawSymbol,drawHeading} from './earth-map-symbols.js';
import {drawGeography,CHART_BACKGROUND,paintEarthTerrain} from './earth-map-terrain.js';
import {MAP_EXTENT,MAP_CELL,MAP_GRID,createEarthMapState,earthMapStorageKey} from './earth-map-state.js';

const SIZE=1024,SCALE=SIZE/(MAP_EXTENT*2);
const DEPLOY_MS=560;
const screen=value=>(value+MAP_EXTENT)*SCALE;
const element=id=>document.getElementById(id);

export function createEarthMap({getSurface,getMode,onOpen=()=>{},onClose=()=>{},onEdit=()=>{}}){
  const terrainHeight=(x,z)=>(getSurface()?.terrainHeight||earthHeight)(x,z);
  const dialog=element('earthMapDialog'),button=element('surfaceMap'),canvas=element('earthMapCanvas'),ctx=canvas.getContext('2d');
  const waypointLabel=element('earthMapWaypoint'),clearButton=element('earthMapClear');
  const pinButton=element('earthMapPin'),pinControls=element('earthMapPinControls');
  const minimap=element('earthMinimap'),miniCanvas=element('earthMinimapCanvas'),mini=miniCanvas.getContext('2d');
  const worldMarker=element('surfaceMapWaypoint'),worldMarkerText=element('surfaceMapWaypointText'),markerArrow=element('surfaceMapWaypointArrow'),projected=new Vector3();
  let lastMiniFrame=-Infinity,lastMapFrame=-Infinity,lastFogState=null,lastFogSize=-1,followPlayer=true,restoreOnClose=true;
  let openedAt=-Infinity,placedAt=-Infinity,invalidUntil=0;
  let lastView=null;
  let contours,discoveryTimer,selectedLandmark=null;
  const discovery=element('earthDiscovery'),miniDistance=element('earthMiniDistance');
  const miniBase=document.createElement('canvas');
  miniBase.width=miniBase.height=SIZE;
  const reduced=window.matchMedia?.('(prefers-reduced-motion: reduce)');
  function visit(position){
    const nearby=landmarks.find(point=>Math.hypot(position.x-point.x,position.z-point.z)<48&&!state.isExplored(point.x,point.z));
    if(!state.visit(position.x,position.z))return;
    dirty=true;
    if(!nearby||!state.isExplored(nearby.x,nearby.z))return;
    element('earthDiscoveryName').textContent=nearby.name;
    discovery.hidden=false;
    clearTimeout(discoveryTimer);
    discoveryTimer=setTimeout(()=>{discovery.hidden=true;},3200);
  }
  const base=document.createElement('canvas');base.width=base.height=SIZE;
  const fog=document.createElement('canvas');fog.width=fog.height=SIZE;
  let mode=null,state=null,dirty=false,lastSaved=0,returnFocus=null,baseReady=false,zoom=1,centerX=0,centerZ=0,projection=null,drag=null,suppressClick=false,closeTimer=null;
  function load(){
    const nextMode=getMode();
    if(mode!==nextMode||!state){save();selectedLandmark=null;discovery.hidden=true;mode=nextMode;let saved=null;try{saved=JSON.parse(localStorage.getItem(earthMapStorageKey(mode))||'null');}catch{}state=createEarthMapState(saved);dirty=false;lastFogState=null;}
  }
  function save(){
    if(!dirty||!state||!mode)return;
    try{localStorage.setItem(earthMapStorageKey(mode),JSON.stringify(state.snapshot()));dirty=false;}catch{}
    lastSaved=Date.now();
  }
  function buildBase(){
    if(baseReady)return;
    contours=paintEarthTerrain(base);
    const chart=miniBase.getContext('2d');
    chart.drawImage(base,0,0);
    drawGeography(chart,contours,screen,screen,SCALE,1.3,1);
    baseReady=true;
  }
  function buildFog(){
    if(lastFogState===state&&lastFogSize===state.explored.size)return;
    lastFogState=state;lastFogSize=state.explored.size;
    const f=fog.getContext('2d');f.globalCompositeOperation='source-over';f.filter='none';f.clearRect(0,0,SIZE,SIZE);
    f.fillStyle='rgba(5,24,38,.47)';f.fillRect(0,0,SIZE,SIZE);
    f.globalCompositeOperation='destination-out';f.fillStyle='#000';f.filter='blur(11px)';f.beginPath();
    for(const id of state.explored){const x=(id%MAP_GRID+.5)*MAP_CELL-MAP_EXTENT,z=(Math.floor(id/MAP_GRID)+.5)*MAP_CELL-MAP_EXTENT;f.moveTo(screen(x)+MAP_CELL*SCALE,screen(z));f.arc(screen(x),screen(z),MAP_CELL*SCALE,0,Math.PI*2);}
    f.fill();f.filter='none';f.globalCompositeOperation='source-over';  }
  function drawMinimap(surface){
    buildBase();buildFog();
    const size=320,range=118,p=surface.mode==='walking'?surface.position:{x:0,z:4},scale=size/(range*2);
    const sx=x=>size/2+(x-p.x)*scale,sz=z=>size/2+(z-p.z)*scale;
    if(miniCanvas.width!==size||miniCanvas.height!==size){miniCanvas.width=size;miniCanvas.height=size;}
    mini.fillStyle=CHART_BACKGROUND;mini.fillRect(0,0,size,size);
    for(const layer of [miniBase,fog])mini.drawImage(layer,sx(-MAP_EXTENT),sz(-MAP_EXTENT),MAP_EXTENT*2*scale,MAP_EXTENT*2*scale);
    for(const point of landmarks){
      if(state.isExplored(point.x,point.z)&&Math.hypot(point.x-p.x,point.z-p.z)<range*.76)
        drawSymbol(mini,point.kind,sx(point.x),sz(point.z),1.12);
    }
    function indicator(kind,x,z){
      const distance=Math.hypot(x-p.x,z-p.z)*scale;
      const factor=Math.min(125/Math.max(distance,1),1);
      const px=size/2+(x-p.x)*scale*factor,py=size/2+(z-p.z)*scale*factor;
      if(distance>125){
        mini.save();
        mini.translate(px,py);
        mini.rotate(Math.atan2(z-p.z,x-p.x));
        mini.fillStyle=kind==='ship'?'#79e3f2':'#f4ca81';
        mini.beginPath();
        mini.moveTo(22,0);
        mini.lineTo(15,-6);
        mini.lineTo(15,6);
        mini.fill();
        mini.restore();
      }
      if(distance>20||surface.mode==='parked')drawSymbol(mini,kind,px,py,1.4);
    }
    indicator('ship',0,4);
    const w=state.waypoint;
    miniDistance.hidden=!w;
    if(w){
      indicator('pin',w.x,w.z);
      miniDistance.textContent=Math.round(Math.hypot(w.x-p.x,w.z-p.z))+' m';
    }
    if(surface.mode==='walking')drawHeading(mini,160,160,surface.heading??0,1.7);
  }
  function updateWaypoint(surface){
    const w=state.waypoint;worldMarker.hidden=!w||surface.mode!=='walking'||dialog.open;
    if(worldMarker.hidden||!surface.camera)return;
    const p=surface.position,distance=Math.hypot(w.x-p.x,w.z-p.z),camera=surface.camera;
    projected.set(w.x,terrainHeight(w.x,w.z)+1.8,w.z).project(camera);
    const width=window.innerWidth,height=window.innerHeight;
    const bearing=Math.atan2(-(w.x-camera.position.x),-(w.z-camera.position.z));
    const cameraYaw=Math.atan2(Math.sin(camera.rotation.y),Math.cos(camera.rotation.y));
    const relative=Math.atan2(Math.sin(bearing-cameraYaw),Math.cos(bearing-cameraYaw));
    const onscreen=projected.z>=-1&&projected.z<=1&&Math.abs(projected.x)<.85&&Math.abs(projected.y)<.65;
    const x=onscreen?(projected.x*.5+.5)*width:Math.max(90,Math.min(width-130,width/2-Math.sin(relative)*width*.43));
    const y=onscreen?(-projected.y*.5+.5)*height:height*.28;
    worldMarker.style.transform='translate3d('+x+'px,'+y+'px,0) translate(-50%,-50%)';
    markerArrow.textContent=onscreen?'◆':'↑';markerArrow.style.transform=onscreen?'none':'rotate('+(-relative)+'rad)';
    worldMarkerText.textContent=distance<8?'Waypoint reached':'Waypoint · '+Math.round(distance)+' m';
  }
  function render(){
    if(!dialog.open)return;
    const surface=getSurface();
    if(!surface)return;
    lastView={x:surface.position?.x,z:surface.position?.z,heading:surface.heading,mode:surface.mode};
    const rect=canvas.getBoundingClientRect(),ratio=Math.min(window.devicePixelRatio||1,1.5);
    const width=Math.max(1,Math.round(rect.width*ratio)),height=Math.max(1,Math.round(rect.height*ratio));
    if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height;}
    const scale=Math.min(width,height)/(MAP_EXTENT*2)*zoom;
    const sx=x=>width/2+(x-centerX)*scale,sz=z=>height/2+(z-centerZ)*scale;
    projection={scale,width,height,sx,sz};
    buildBase();ctx.clearRect(0,0,width,height);ctx.fillStyle=CHART_BACKGROUND;ctx.fillRect(0,0,width,height);
    ctx.drawImage(base,sx(-MAP_EXTENT),sz(-MAP_EXTENT),MAP_EXTENT*2*scale,MAP_EXTENT*2*scale);
    drawGeography(ctx,contours,sx,sz,scale,ratio,zoom);
    buildFog();ctx.drawImage(fog,sx(-MAP_EXTENT),sz(-MAP_EXTENT),MAP_EXTENT*2*scale,MAP_EXTENT*2*scale);
    ctx.strokeStyle='#c5eee822';ctx.lineWidth=ratio;
    const gridStep=zoom>=2.5?50:100;
    ctx.beginPath();
    for(let value=-600;value<=600;value+=gridStep){
      ctx.moveTo(sx(value),0);ctx.lineTo(sx(value),height);
      ctx.moveTo(0,sz(value));ctx.lineTo(width,sz(value));
    }
    ctx.stroke();
    ctx.strokeStyle='#a7c8bd8c';ctx.lineWidth=ratio;ctx.setLineDash([3*ratio,7*ratio]);ctx.beginPath();ctx.arc(sx(0),sz(0),SITE_RADIUS*scale,0,Math.PI*2);ctx.stroke();ctx.setLineDash([]);
    const occupied=[];
    const label=(text,x,z,align='left',terrain=false)=>{
      if(x<16*ratio||x>width-16*ratio||z<16*ratio||z>height-16*ratio)return;
      ctx.font=terrain?'600 '+13*ratio+'px Oxanium,sans-serif':'600 '+12*ratio+'px "DM Sans",sans-serif';
      const length=ctx.measureText(text)?.width??text.length*7*ratio;
      const left=x-(align==='right'?length:align==='center'?length/2:0);
      if(left<8*ratio||left+length>width-8*ratio)return;
      if(occupied.some(box=>left<box.right&&left+length>box.left&&Math.abs(z-box.z)<19*ratio))return;
      occupied.push({left:left-6*ratio,right:left+length+6*ratio,z});
      ctx.textAlign=align;ctx.lineJoin='round';ctx.lineWidth=3*ratio;ctx.strokeStyle='#132b2dcc';
      ctx.fillStyle=terrain?'#abf2f3':'#f6f2df';
      ctx.strokeText(text,x,z);ctx.fillText(text,x,z);ctx.textAlign='left';
    };
    const walking=surface.mode==='walking',position=walking?surface.position:{x:0,z:4};
    const shipX=sx(0),shipY=sz(4),playerX=sx(position.x),playerY=sz(position.z);
    const crowded=walking&&Math.hypot(shipX-playerX,shipY-playerY)<28*ratio;
    const dockX=crowded?playerX-31*ratio:shipX;
    const dockY=crowded?playerY+14*ratio:shipY;
    if(crowded){
      ctx.strokeStyle='#79e3f2';
      ctx.beginPath();
      ctx.moveTo(shipX,shipY);
      ctx.lineTo(dockX,dockY);
      ctx.stroke();
    }
    drawSymbol(ctx,'ship',dockX,dockY,ratio);
    label('Your ship',dockX-15*ratio,dockY+5*ratio,'right');
    if(walking)label('You are here',playerX+16*ratio,playerY-10*ratio);
    const waypoint=state.waypoint;
    for(const point of landmarks){
      const x=sx(point.x),y=sz(point.z);
      if(!state.isExplored(point.x,point.z)||Math.hypot(x-playerX,y-playerY)<24*ratio)continue;
      if(point!==selectedLandmark)drawSymbol(ctx,point.kind,x,y,ratio*.94);
      if(zoom>=1.75&&point!==selectedLandmark)label(point.name,x,y-16*ratio,'center',true);
    }
    if(waypoint){
      const px=sx(waypoint.x),pz=sz(waypoint.z);
      ctx.strokeStyle='#e8c48299';ctx.lineWidth=1.5*ratio;ctx.setLineDash([5*ratio,6*ratio]);ctx.beginPath();ctx.moveTo(sx(position.x),sz(position.z));ctx.lineTo(px,pz);ctx.stroke();ctx.setLineDash([]);
      const phase=(performance.now()-placedAt)/440;
      if(phase<1&&!reduced?.matches){
        ctx.strokeStyle='rgba(244,202,129,'+(1-phase)+')';
        ctx.beginPath();
        ctx.arc(px,pz,(12+phase*28)*ratio,0,Math.PI*2);
        ctx.stroke();
      }
      drawSymbol(ctx,'pin',px,pz,ratio);
      const name=selectedLandmark?.name??'Waypoint';
      label(name,px+16*ratio,pz);
      const distance=Math.hypot(position.x-waypoint.x,position.z-waypoint.z);
      waypointLabel.textContent=name+(distance<8?' reached':' \u00b7 '+Math.round(distance)+' m');
      clearButton.hidden=false;
    }else{
      waypointLabel.textContent='Click to pin';
      clearButton.hidden=true;
    }
    if(performance.now()<invalidUntil)waypointLabel.textContent='Outside landing area';
    if(walking)drawHeading(ctx,playerX,playerY,surface.heading??0,ratio);
    const metres=zoom>=6?20:zoom>2?50:100,bx=18*ratio,by=height-22*ratio;
    ctx.strokeStyle='#d2dbd4';ctx.lineWidth=1.5*ratio;ctx.beginPath();ctx.moveTo(bx,by-4*ratio);ctx.lineTo(bx,by);ctx.lineTo(bx+metres*scale,by);ctx.lineTo(bx+metres*scale,by-4*ratio);ctx.stroke();
    label(metres+' m',bx,by-11*ratio);
    element('earthMapZoomLabel').textContent=zoom.toFixed(1)+'×';element('earthMapZoomOut').disabled=zoom<=1;element('earthMapZoomIn').disabled=zoom>=8;
    element('earthMapProgress').textContent=state.progress.toFixed(1)+'% explored';
    element('earthMapCoordinates').textContent=Math.round(Math.abs(position.x))+' m '+(position.x<0?'W':'E')+' / '+Math.round(Math.abs(position.z))+' m '+(position.z<0?'N':'S');
    canvas.setAttribute('aria-label','Earth map. '+(walking?'You are '+Math.round(Math.hypot(position.x,position.z-4))+' metres from your ship.':'You are aboard your parked ship.')+' Fog marks unexplored ground.');
  }
  function changeZoom(next,event){
    const previous=zoom;
    zoom=Math.max(1,Math.min(8,next));
    if(zoom===1){
      centerX=centerZ=0;
      followPlayer=false;
    }else if(event&&zoom!==previous){
      const rect=canvas.getBoundingClientRect();
      const delta=2*MAP_EXTENT*(1/previous-1/zoom)/Math.min(rect.width,rect.height);
      const bound=value=>Math.max(-SITE_RADIUS,Math.min(SITE_RADIUS,value));
      centerX=bound(centerX+(event.clientX-rect.left-rect.width/2)*delta);
      centerZ=bound(centerZ+(event.clientY-rect.top-rect.height/2)*delta);
      followPlayer=false;
    }
    render();
  }
  function close(restoreFocus=true,animate=false){
    if(!dialog.open)return;
    restoreOnClose=restoreFocus!==false;
    if(closeTimer!==null){clearTimeout(closeTimer);closeTimer=null;}
    if(animate&&!reduced?.matches){
      dialog.classList.add('is-closing');
      const duration=200;
      closeTimer=setTimeout(()=>{closeTimer=null;dialog.close();dialog.classList.remove('is-closing');},duration);
    }else{dialog.close();dialog.classList.remove('is-closing');}
  }
  function open(){
    if(dialog.open)return;
    const surface=getSurface();if(!surface?.active||surface.worldId!=='earth'||!['walking','parked'].includes(surface.mode))return;
    load();if(surface.mode==='walking')visit(surface.position);
    zoom=3;followPlayer=true;lastMapFrame=-Infinity;const p=surface.mode==='walking'?surface.position:{x:0,z:4};centerX=p.x;centerZ=p.z;returnFocus=document.activeElement;onOpen();
    dialog.style.removeProperty?.('--projection-x');
    dialog.style.removeProperty?.('--projection-y');
    buildBase();buildFog();
    openedAt=performance.now();dialog.show();pinControls.hidden=true;pinButton.setAttribute('aria-expanded','false');render();element('closeEarthMap').focus();save();
  }
  function toggle(){
    if(dialog.classList.contains('is-closing')){
      clearTimeout(closeTimer);
      dialog.classList.remove('is-closing');
    }else if(dialog.open)close(true,true);
    else open();
  }
  function place(x,z,point=null){
    if(!state.setWaypoint(x,z)){
      invalidUntil=performance.now()+2000;
      render();
      return;
    }
    selectedLandmark=point;
    invalidUntil=0;
    placedAt=performance.now();
    if(!pinControls.hidden)pinButton.focus();
    pinControls.hidden=true;
    pinButton.setAttribute('aria-expanded','false');
    render();
  }
  const onMapClick=event=>{
    if(suppressClick){suppressClick=false;return;}if(!projection)return;
    const rect=canvas.getBoundingClientRect(),x=(event.clientX-rect.left)/rect.width*projection.width,z=(event.clientY-rect.top)/rect.height*projection.height;
    const target=landmarks.find(point=>state.isExplored(point.x,point.z)&&
      Math.hypot(x-projection.sx(point.x),z-projection.sz(point.z))<15*projection.width/rect.width);
    if(target){place(target.x,target.z,target);return;}
    place(centerX+(x-projection.width/2)/projection.scale,centerZ+(z-projection.height/2)/projection.scale);
  };
  canvas.addEventListener('pointerdown',event=>{if(event.button!==0)return;drag={x:event.clientX,y:event.clientY,centerX,centerZ,moved:false};canvas.setPointerCapture?.(event.pointerId);});
  canvas.addEventListener('pointermove',event=>{
    if(!drag||!projection)return;const dx=event.clientX-drag.x,dz=event.clientY-drag.y;
    if(Math.hypot(dx,dz)>4)drag.moved=true;if(!drag.moved)return;followPlayer=false;
    const rect=canvas.getBoundingClientRect();centerX=Math.max(-SITE_RADIUS,Math.min(SITE_RADIUS,drag.centerX-dx/rect.width*projection.width/projection.scale));centerZ=Math.max(-SITE_RADIUS,Math.min(SITE_RADIUS,drag.centerZ-dz/rect.height*projection.height/projection.scale));render();
  });
  canvas.addEventListener('pointerup',()=>{suppressClick=drag?.moved===true;drag=null;});
  canvas.addEventListener('pointercancel',()=>{drag=null;suppressClick=false;});
  canvas.addEventListener('wheel',event=>{event.preventDefault();changeZoom(zoom+(event.deltaY<0?.25:-.25),event);},{passive:false});
  element('earthMapOverview').addEventListener('click',()=>changeZoom(1));
  element('earthMapZoomIn').addEventListener('click',()=>changeZoom(zoom+.5));
  element('earthMapZoomOut').addEventListener('click',()=>changeZoom(zoom-.5));
  element('earthMapCenter').addEventListener('click',()=>{const surface=getSurface(),p=surface.mode==='walking'?surface.position:{x:0,z:4};centerX=p.x;centerZ=p.z;zoom=3;followPlayer=true;render();});
  window.addEventListener('resize',()=>{if(dialog.open)render();});
  minimap.addEventListener('click',open);
  button.addEventListener('click',toggle);canvas.addEventListener('click',onMapClick);element('closeEarthMap').addEventListener('click',()=>close(true,true));
  clearButton.addEventListener('click',()=>{state.clearWaypoint();selectedLandmark=null;invalidUntil=0;render();});
  pinButton.addEventListener('click',()=>{
    pinControls.hidden=!pinControls.hidden;
    pinButton.setAttribute('aria-expanded',String(!pinControls.hidden));
    if(!pinControls.hidden){
      const surface=getSurface(),p=surface.mode==='walking'?surface.position:{x:0,z:4};
      element('earthMapPinX').value=Math.round(p.x);element('earthMapPinZ').value=Math.round(p.z);element('earthMapPinX').focus();
    }
  });
  element('earthMapPlacePin').addEventListener('click',()=>{
    const x=element('earthMapPinX').valueAsNumber,z=element('earthMapPinZ').valueAsNumber;place(x,z);
  });
  const isEditing=target=>target instanceof HTMLInputElement||target?.isContentEditable||['SELECT','TEXTAREA'].includes(target?.tagName);
  dialog.addEventListener('focusin',event=>{if(isEditing(event.target))onEdit();});
  dialog.addEventListener('keydown',event=>{
    const editing=isEditing(event.target);
    if(editing&&event.code!=='Escape'){event.stopPropagation();return;}
    if(event.code==='Escape'||event.code==='KeyM'&&!event.ctrlKey&&!event.metaKey&&!event.altKey){
      event.stopPropagation();event.preventDefault();if(event.repeat)return;
      if(event.code==='KeyM')toggle();
      else close();
    }
    // Movement keys bubble to the game; mouse gestures remain map-only.
  });
  dialog.addEventListener('click',event=>{const r=dialog.getBoundingClientRect();if(event.target===dialog&&(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom))close();});
  dialog.addEventListener('close',()=>{save();onClose();if(!restoreOnClose){restoreOnClose=true;return;}if(returnFocus?.isConnected&&!returnFocus.hidden)returnFocus.focus({preventScroll:true});else element('universe').focus({preventScroll:true});});
  window.addEventListener('pagehide',save);
  return {
    open,close,toggle,get active(){return dialog.open;},
    get deployment(){return dialog.open&&!dialog.classList.contains('is-closing')?Math.min(1,(performance.now()-openedAt)/DEPLOY_MS):null;},
    projectFrom(point){
      if(!point)return;
      const rect=dialog.getBoundingClientRect();
      const x=Math.max(0,Math.min(100,(point.x-rect.left)/rect.width*100));
      const y=Math.max(0,Math.min(100,(point.y-rect.top)/rect.height*100));
      dialog.style.setProperty('--projection-x',x+'%');
      dialog.style.setProperty('--projection-y',y+'%');
    },
    update(){
      const surface=getSurface();const available=surface?.active&&surface.worldId==='earth'&&['walking','parked'].includes(surface.mode);
      button.hidden=!available;minimap.hidden=!available||dialog.open;worldMarker.hidden=true;if(!available){discovery.hidden=true;close();save();return;}
      load();
      if(surface.mode==='walking')visit(surface.position);
      if(dirty&&Date.now()-lastSaved>1000)save();
      const now=Date.now();
      if(dialog.open){
        if(now-lastMapFrame>100||(now-lastMapFrame>16&&performance.now()-placedAt<460)){
          if(followPlayer&&surface.mode==='walking'){centerX=surface.position.x;centerZ=surface.position.z;}
          const moved=lastView?.x!==surface.position?.x||lastView?.z!==surface.position?.z||
            lastView?.heading!==surface.heading||lastView?.mode!==surface.mode;
          const expired=invalidUntil>0&&performance.now()>=invalidUntil;
          if(expired)invalidUntil=0;
          const pinAnimating=Number.isFinite(placedAt);
          if(performance.now()-placedAt>=440||reduced?.matches)placedAt=-Infinity;
          if(moved||expired||pinAnimating)render();
          lastMapFrame=now;
        }
      }else{updateWaypoint(surface);if(now-lastMiniFrame>50){drawMinimap(surface);lastMiniFrame=now;}}
    },
    reset(resetMode){if(resetMode===mode){selectedLandmark=null;dirty=false;state=createEarthMapState();lastFogState=null;}try{localStorage.removeItem(earthMapStorageKey(resetMode));}catch{}},
  };
}
