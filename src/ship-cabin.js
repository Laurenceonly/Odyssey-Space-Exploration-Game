import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { createAstronaut } from './astronaut.js';
import { cabinLayout, cabinPositionClear, cabinRoomName, moveCabinWalker, nearCabinCockpit, windowRenderSize } from './cabin-physics.js';

export function createShipCabin({ keys, onControl, onStep, reducedMotion }) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x090a0b);
  const camera = new THREE.PerspectiveCamera(66, 1, .025, 40);
  camera.rotation.order = 'YXZ';
  const player = new THREE.Vector3(0, cabinLayout.eyeHeight, 1.3);
  const basis = new THREE.Matrix4(), orientation = new THREE.Quaternion();
  const exteriorOffset = new THREE.Vector3(), viewDirection = new THREE.Vector3();
  const sunward = new THREE.Vector3(), windowAim = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  const renderSize = new THREE.Vector2(), viewMatrix = new THREE.Matrix4(), frustum = new THREE.Frustum();
  const portals = [];
  const drawingSize = new THREE.Vector2();
  const windowTarget = new THREE.WebGLRenderTarget(1,1,{depthBuffer:true,samples:4,colorSpace:THREE.SRGBColorSpace});
  const exteriorCamera = new THREE.PerspectiveCamera(66,1,.015,5000);
  const windowMaterial = new THREE.MeshBasicMaterial({map:windowTarget.texture,toneMapped:false});
  windowMaterial.onBeforeCompile = shader => {
    shader.uniforms.windowResolution={value:drawingSize};
    shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\nuniform vec2 windowResolution;')
      .replace('#include <map_fragment>','diffuseColor *= texture2D(map,gl_FragCoord.xy/windowResolution);');
  };
  windowMaterial.customProgramCacheKey=()=> 'live-window-screen-pixels-v1';
  let yaw = 0, pitch = 0;
  const controlRay = new THREE.Raycaster(), pointer = new THREE.Vector2();
  function resolveControl() {
    camera.updateMatrixWorld(); scene.updateMatrixWorld();
    controlRay.setFromCamera(pointer, camera);
    const hit = controlRay.intersectObjects(scene.children, false).find(hit => hit.object.visible);
    return hit?.distance <= 3.4 && hit.object.userData.action ? hit.object : null;
  }
  function point(clientX, clientY, rect) {
    pointer.set((clientX - rect.left) / rect.width * 2 - 1, -(clientY - rect.top) / rect.height * 2 + 1);
    return resolveControl();
  }
  const standing=new THREE.Vector3();
  let resting=null, sleeping=false, flushTime=0, stride=0, sway=0;
  function stand(){
    if(!resting)return false;
    if(sleeping){sleeping=false;return true;}
    if(resting==='sit')flushTime=1.4;
    resting=null;
    poseSuit();
    player.copy(standing);
    pitch=0;
    return true;
  }
  function activatePointedControl(center=false) {
    if(center&&stand())return true;
    if(sleeping)return true;
    if(center)pointer.set(0,0);
    const control = resolveControl();
    if (!control) return false;
    const {action,zone}=control.userData;
    if(action==='light'){
      levels[zone]=(levels[zone]+1)%3;
      setBrightness(brightness);
    }else if(['sit','bench','pilot','bed'].includes(action)){
      if(resting)return true;
      standing.copy(player);
      resting=action;
      sway=0;
      if(action==='bench'){
        player.set(-2.39,1.22,THREE.MathUtils.clamp(player.z,.89,2.11));
        yaw=-Math.PI/2;pitch=-.19;
      }else if(action==='pilot'){
        player.set(0,1.37,-5.23);
        yaw=0;pitch=-.21;
      }else if(action==='bed'){
        player.set(-5.46,1.59,3.83);
        yaw=Math.PI;pitch=-.23;
      }else{
        player.set(3.84,1.22,5.72);
        yaw=0;pitch=-.16;
      }
      poseSuit();
      if(resting!=='bed'){
        // Locate the eye just forward of the visor, clear of the chest unit.
        player.x-=.13*Math.sin(yaw);
        player.z-=.13*Math.cos(yaw);
        player.y=suit.position.y+1.7;
      }
    }else onControl(action);
    return true;
  }
  const materials = {
    wall: new THREE.MeshStandardMaterial({ color: 0x969995, roughness: .62, metalness: .18 }),
    panel: new THREE.MeshStandardMaterial({ color: 0x25272a, roughness: .65, metalness: .25 }),
    frame: new THREE.MeshStandardMaterial({ color: 0x121416, roughness: .48, metalness: .55 }),
    deck: new THREE.MeshStandardMaterial({ color: 0x17191b, roughness: .9 }),
    trim: new THREE.MeshStandardMaterial({ color: 0x878b90, metalness: .65, roughness: .38 }),
    seat: new THREE.MeshStandardMaterial({ color: 0x663e2d, roughness: .8 }),
    guide: new THREE.MeshBasicMaterial({ color: 0x9fe6ec }),
    warm: new THREE.MeshBasicMaterial({ color: 0xffcf92 }),
    light: new THREE.MeshBasicMaterial({ color: 0xeeeeee }),
  };
  function box(name, size, position, material, rotation = 0) {
    const geometry = material === materials.seat || name === 'storage-door' || name === 'console-wing' || name === 'equipment-locker'
      ? new RoundedBoxGeometry(...size, 3, .055) : new THREE.BoxGeometry(...size);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name; mesh.position.set(...position); mesh.rotation.z = rotation; scene.add(mesh); return mesh;
  }
  const { aft, cockpit, quarters, halfWidth } = cabinLayout;
  const cabinLength = aft - cockpit.doorway;
  const cabinCenter = (aft + cockpit.doorway)/2;
  box('continuous-deck', [6, .18, aft-cockpit.front+.4], [0,-.09,(aft+cockpit.front)/2], materials.deck);
  box('cabin-ceiling', [6,.16,cabinLength+.2], [0,3.28,cabinCenter], materials.panel);
  box('aft-sill', [6,.76,.18], [0,.38,aft+.09], materials.panel);
  box('aft-header', [6,.46,.18], [0,2.97,aft+.09], materials.panel);
  portal('aft-observation-window',{width:5.8,height:2,x:0,y:1.75,z:aft-.01,yaw:Math.PI});
  for(const height of [.76,2.74])box('aft-frame',[5.8,.1,.18],[0,height,aft-.04],materials.frame);
  box('observation-rail',[5.75,.06,.22],[0,.83,aft-.08],materials.trim);
  // The panes share a screen-space texture, so adjacent windows show a continuous sky.
  function sideWindow(side, x, front, aft, layout) {
    const {width,height,y,z}=layout;
    const bottom=y-height/2, top=y+height/2;
    const center=(front+aft)/2;
    const near=z-width/2, far=z+width/2;
    function wall(start,end,low,high){
      box('hull-liner',[.18,high-low,end-start],[side*(x+.09),(low+high)/2,(start+end)/2],materials.wall);
    }
    wall(front,aft,0,bottom);
    wall(front,aft,top,3.2);
    wall(front,near,bottom,top);
    wall(far,aft,bottom,top);
    for(const edge of [near,far]){
      box('window-jamb',[.16,height+.16,.09],[side*(x-.04),y,edge],materials.frame);
    }
    for(const edge of [bottom,top]){
      box('window-rail',[.18,.085,width+.16],[side*(x-.04),edge,z],materials.frame);
    }
    box('window-sill',[.19,.035,width+.14],[side*(x-.05),bottom-.065,z],materials.trim);
    box('ceiling-cove',[.58,.17,aft-front],[side*(x-.19),2.99,center],materials.panel,side*Math.PI/4);
    portal('live-side-window',{...layout,x:side*(x-.01),yaw:-side*Math.PI/2});
  }
  for (const side of [-1, 1]) {
    sideWindow(side,halfWidth,cockpit.doorway,quarters.front,cabinLayout.sideWindow);
    box('aft-pillar',[.17,3.2,.21],[side*2.84,1.6,aft-.045],materials.frame);
    box('cockpit-door-side', [1.85, 3.2, .24], [side * 1.975, 1.6, -3.2], materials.wall);
    box('door-jamb', [.12, 2.16, .32], [side * 1.06, 1.08, -3.2], materials.frame);
    for (const z of [-2.9, 2.9]) box('cabin-rib', [.08, 3.15, .1], [side * 2.87, 1.6, z], materials.frame);
  }
  box('door-header', [2.18, .55, .28], [0, 2.925, -3.2], materials.panel);
  box('door-light', [1.14, .024, .026], [0, 2.65, -2.99], materials.warm);
  const corner = new THREE.Shape();
  corner.moveTo(0,.49);
  corner.lineTo(.49,.49);
  corner.lineTo(.49,0);
  corner.absarc(0,0,.49,0,Math.PI/2,false);
  const cornerGeometry=new THREE.ExtrudeGeometry(corner,{depth:.25,bevelEnabled:false});
  for (const side of [-1,1]) {
    const insert=new THREE.Mesh(cornerGeometry,materials.panel);
    insert.scale.x=side;
    insert.position.set(side*.57,2.16,-3.32);
    scene.add(insert);
    for(const [radius,material,depth] of [[.49,materials.frame,.072],[.49,materials.trim,.04],[.49,materials.warm,.012]]){
      const arc=new THREE.Mesh(new THREE.TorusGeometry(radius,depth,8,32,Math.PI/2),material);
      arc.position.set(side*.57,2.16,-3.08+(.072-depth)*1.5);
      arc.rotation.z=side<0 ? Math.PI/2 : 0;
      scene.add(arc);
    }
    box('recess', [1.52,2.54,.045], [side*1.98,1.58,-3.06], materials.frame);
    for(const bay of [-1,1]){
      const x=side*1.98+bay*.368;
      box('storage-door',[.714,1.16,.06],[x,1.79,-3.017],materials.wall);
      box('latch-recess',[.11,.29,.02],[x-bay*.24,1.78,-2.983],materials.frame);
      box('latch',[.024,.18,.048],[x-bay*.24,1.78,-2.958],materials.trim);
    }
    box('lower-access-panel', [1.46,.83,.055], [side*1.98,.76,-3.03], materials.panel);
    box('upper-access-panel', [1.46,.42,.055], [side*1.98,2.61,-3.03], materials.panel);
    box('handle', [.48,.036,.07], [side*1.98,1.05,-2.97], materials.trim);
    box('foot-light', [1.43,.018,.05], [side*1.98,.27,-3.03], materials.warm);
    for(let i=0;i<5;i++)box('vent',[.87,.019,.025],[side*1.98,2.5+i*.05,-2.99],materials.frame);
  }
  box('bench-base', [.85, .38, 1.8], [-2.45, .19, 1.5], materials.frame);
  box('bench-cushion', [.95, .14, 1.8], [-2.425, .45, 1.5], materials.seat);
  box('bench-back', [.12, .6, 1.8], [-2.79, .78, 1.5], materials.seat);
  for (const z of [.9, 1.5, 2.1]) box('cushion-seam', [.9, .012, .015], [-2.4, .525, z], materials.frame);
  box('equipment-locker', [.8, 2.15, 1.8], [2.5, 1.075, 1.55], materials.panel);
  for (const z of [1.08, 2]) {
    box('locker-door', [.03, 1.9, .8], [2.087, 1.1, z], materials.wall);
    box('locker-handle', [.09, .24, .025], [2.045, 1.1, z + .24], materials.trim);
  }
  // Continuous floor and an open passage into a separate, walkable cockpit.
  box('cockpit-ceiling', [5, .16, 4.65], [0, 3.28, -5.5], materials.panel);
  for (const side of [-1, 1]) {
    sideWindow(side,2.4,-7.6,-3.2,{width:3.64,height:1.88,y:1.85,z:-5.55});
    box('cockpit-light', [.04, .025, 4.1], [side * 1.9, 3.185, -5.4], materials.light);
    box('console-wing', [.65, .85, 1.25], [side * 1.95, .425, -6.35], materials.panel);
    box('windshield-jamb', [.15, 2.09, .22], [side * 2.225, 1.85, -7.48], materials.frame);
  }
  box('nose-lower-wall', [5, .9, .18], [0, .45, -7.69], materials.wall);
  box('nose-upper-wall', [5, .4, .18], [0, 3, -7.69], materials.wall);
  for (const side of [-1, 1]) box('nose-side-wall', [.25, 1.9, .18], [side * 2.275, 1.85, -7.69], materials.wall);
  for (const y of [.84, 2.86]) box('windshield-cross-member', [4.55, .12, .25], [0, y, -7.48], materials.frame);
  for (const side of [-1, 1]) {
    box('windshield-strut', [.075, 2.12, .1], [side*2.05, 1.85, -7.48], materials.frame, side*.15);
    box('windshield-trim', [.012, 2.12, .105], [side*2.05, 1.85, -7.48], materials.trim, side*.15);
    box('door-light-strip', [.024,2.06,.026], [side*1.06,1.13,-2.99], materials.warm);
    box('ceiling-rail', [.24,.08,cabinLength], [side*1.66,3.16,cabinCenter], materials.frame);
    for(const [start,end] of [[cockpit.doorway+.15,quarters.front],[quarters.front,aft-.15]]){
      box('ceiling-diffuser',[.13,.025,end-start],[side*1.66,3.113,(start+end)/2],materials.warm);
    }
    box('console-trim',[2.18,.02,.04],[side*1.13,.863,-6.59],materials.guide);
    box('control-grip',[.075,.22,.08],[side*.37,1.015,-5.75],materials.frame);
    box('grip-light',[.065,.018,.085],[side*.37,1.123,-5.75],materials.warm);
  }
  box('navigation-console', [4.5, .85, .94], [0, .425, -7.12], materials.panel);
  box('console-top', [4.55, .07, 1], [0, .88, -7.1], materials.frame);
  const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(.22, .32, .36, 12), materials.frame);
  pedestal.position.set(0, .18, -5.25); scene.add(pedestal);
  box('pilot-seat-base', [.82, .18, 1.06], [0, .46, -5.25], materials.frame);
  box('pilot-seat-cushion', [.75, .15, .92], [0, .605, -5.29], materials.seat);
  box('pilot-seat-back', [.82, .78, .17], [0, 1.01, -4.75], materials.seat);
  box('pilot-headrest', [.48, .22, .19], [0, 1.44, -4.75], materials.seat);
  box('seat-shell',[.68,.68,.085],[0,1.005,-4.65],materials.panel);
  box('seat-spine',[.14,.78,.09],[0,.92,-4.605],materials.trim);
  box('seat-indicator',[.08,.026,.03],[0,1.21,-4.55],materials.guide);
  for (const side of [-1,1]) {
    box('bolster',[.14,.68,.26],[side*.35,1.01,-4.84],materials.seat);
  }
  for (const side of [-1, 1]) {
    box('seat-arm', [.1, .09, .72], [side * .43, .9, -5.3], materials.frame);
    box('seat-support', [.065, .42, .065], [side * .43, .68, -5.08], materials.trim);
  }
  const symbols = {
    'take-controls':'M12 3L3 21L12 16L21 21Z',
    destinations:'M12 3A9 9 0 1 0 12 21A9 9 0 1 0 12 3 M15 8L13 13L8 16L10 11Z',
    log:'M5 3H19V21H5Z M8 3V21 M11 8H16 M11 12H15',
    photo:'M2 7H7L9 4H15L17 7H22V20H2Z M12 10A3.5 3.5 0 1 0 12 17A3.5 3.5 0 1 0 12 10',
    sound:'M3 9H7L12 5V19L7 15H3Z M16 9Q19 12 16 15 M19 6Q24 12 19 18',
    'next-track':'M5 4L17 12L5 20Z M19 4V20',
    'volume-down':'M5 12H19',
    'volume-up':'M5 12H19 M12 5V19',
    'camera-first':'M2 12Q12 -2 22 12Q12 26 2 12Z M12 9A3 3 0 1 0 12 15A3 3 0 1 0 12 9',
    'camera-chase':'M3 9V4H8 M16 4H21V9 M21 15V20H16 M8 20H3V15 M12 8L8 16L12 14L16 16Z',
    settings:'M3 7H8 M12 7H21 M8 5H12V9H8Z M3 17H13 M17 17H21 M13 15H17V19H13Z'
  };
  const icons=new Map();
  function icon(name){
    if(icons.has(name))return icons.get(name);
    const canvas=document.createElement('canvas');
    canvas.width=canvas.height=192;
    const ctx=canvas.getContext('2d');
    ctx.scale(8,8);
    ctx.strokeStyle='#f7f4ed';
    ctx.lineWidth=1.55;
    ctx.lineCap=ctx.lineJoin='round';
    ctx.stroke(new Path2D(symbols[name]));
    const texture=new THREE.CanvasTexture(canvas);
    texture.colorSpace=THREE.SRGBColorSpace;
    const material=new THREE.MeshBasicMaterial({map:texture,transparent:true,depthWrite:false});
    icons.set(name,material);
    return material;
  }
  const doors = [];
  let washroomDoor;
  const smokedGlass = new THREE.MeshStandardMaterial({
    color:0x81959a,transparent:true,opacity:.16,depthWrite:false,roughness:.35
  });
  function slidingDoor(x,z,halfOpening,across,glass=false) {
    const panels=[];
    for (const sign of [-1,1]) {
      const panel = new THREE.Group();
      scene.add(panel);
      const leaf = box('door-leaf',[halfOpening,2.64,.058],[0,1.32,0],glass?smokedGlass:materials.panel);
      const seal = box('pressure-seal',[.035,2.64,.07],[-sign*(halfOpening/2-.018),1.32,0],materials.frame);
      const indicator = box('door-indicator',[.014,.29,.075],[-sign*(halfOpening/2-.052),1.46,0],materials.warm);
      panel.add(leaf,seal,indicator);
      if (!glass) {
        panel.add(box('door-inset',[halfOpening-.16,2.21,.075],[sign*.025,1.32,0],materials.wall));
      }
      panel.rotation.y=across ? -Math.PI/2 : 0;
      panels.push({panel,sign});
    }
    const door={x,z,halfOpening,across,panels,progress:0};
    doors.push(door);
    return door;
  }
  function updateDoors(dt) {
    for(const door of doors){
      const {x,z,halfOpening,across,panels}=door;
      const normal=Math.abs(across ? player.x-x : player.z-z);
      const lateral=Math.abs(across ? player.z-z : player.x-x);
      const privacy=door===washroomDoor && resting==='sit';
      const open=!privacy && normal<1.65 && lateral<halfOpening+.72;
      const target=open ? 1 : 0;
      // Restoring a position inside a doorway must clear both leaves immediately.
      if (!dt || reducedMotion?.matches || (normal<.4 && open)) door.progress=target;
      else door.progress=THREE.MathUtils.clamp(target,door.progress-dt*2.3,door.progress+dt*3);
      const travel=THREE.MathUtils.smoothstep(door.progress,0,1);
      for(const {panel,sign} of panels){
        const offset=sign*halfOpening*(.5+travel);
        panel.position.set(across?x:x+offset,0,across?z+offset:z);
      }
    }
  }
  slidingDoor(0,cockpit.doorway,cockpit.doorwayHalfWidth,false,true);
  const {front,outer,doorZ,opening}=quarters;
  const roomWidth=outer-halfWidth;
  const roomDepth=aft-front;
  for(const side of [-1,1]){
    const center=side*(outer+halfWidth)/2;
    const divider=side*(halfWidth+.09);
    box('room-floor',[roomWidth+.1,.18,roomDepth],[center+side*.14,-.09,doorZ],materials.deck);
    box('room-ceiling',[roomWidth+.1,.16,roomDepth],[center+side*.14,3.28,doorZ],materials.panel);
    for(const end of [front-.09,aft+.09]){
      box('room-wall',[roomWidth+.18,3.2,.18],[center,1.6,end],materials.wall);
    }
    for(const sign of [-1,1]){
      const length=roomDepth/2-opening;
      box('door-pocket',[.18,3.2,length],[divider,1.6,doorZ+sign*(opening+length/2)],materials.wall);
      box('door-frame',[.23,2.67,.07],[divider,1.335,doorZ+sign*opening],materials.frame);
    }
    box('room-header',[.21,.56,opening*2+.12],[divider,2.92,doorZ],materials.frame);
    box('room-light',[.22,.025,2.66],[center,3.18,doorZ],materials.warm);
    const light=new THREE.PointLight(side<0?0xffd3a2:0xf5faff,9,4.5,2);
    light.position.set(center,2.64,doorZ);
    scene.add(light);
    const door=slidingDoor(divider,doorZ,opening,true);
    if(side>0)washroomDoor=door;
  }
  sideWindow(-1,outer,front,aft,{width:2.64,height:1.53,y:1.86,z:doorZ});
  const bedding=new THREE.MeshStandardMaterial({color:0xe8dfcf,roughness:.96});
  const blanket=new THREE.MeshStandardMaterial({color:0x465961,roughness:.98});
  function cushion(name,size,position,material){
    const mesh=new THREE.Mesh(new RoundedBoxGeometry(...size,4,.083),material);
    mesh.name=name;
    mesh.position.set(...position);
    scene.add(mesh);
    return mesh;
  }
  box('berth-base',[1.18,.43,2.54],[-5.46,.215,4.39],materials.panel);
  cushion('mattress',[1.24,.2,2.46],[-5.46,.53,4.39],bedding);
  cushion('pillow',[.87,.17,.45],[-5.46,.7,3.53],bedding);
  cushion('duvet',[1.27,.14,1.6],[-5.46,.66,4.83],blanket);
  cushion('fold',[1.28,.1,.27],[-5.46,.744,4.19],blanket);
  box('reading-light',[1,.045,.07],[-5.46,1.46,2.78],materials.warm);
  box('washroom-wall',[.18,3.2,roomDepth],[outer+.09,1.6,doorZ],materials.wall);
  box('vanity',[.54,.78,1.82],[5.83,.48,3.72],materials.panel);
  cushion('counter',[.66,.11,1.85],[5.77,.92,3.72],bedding);
  const sink=new THREE.Mesh(new THREE.TorusGeometry(.23,.033,12,48),bedding);
  sink.rotation.x=Math.PI/2;
  sink.scale.y=1.5;
  sink.position.set(5.74,.98,3.82);
  scene.add(sink);
  box('faucet',[.05,.29,.065],[6,1.1,3.82],materials.trim);
  box('spout',[.18,.045,.065],[5.92,1.23,3.82],materials.trim);
  const mirror=new Reflector(new THREE.CircleGeometry(.44,64),{
    textureWidth:512,textureHeight:512,color:0xe9ebeb,clipBias:.003,multisample:0
  });
  mirror.position.set(6.05,1.86,3.82);
  mirror.rotation.y=-Math.PI/2;
  scene.add(mirror);
  // The same articulated suit is visible in the mirror and below the player's eyes.
  const suit=createAstronaut({backpack:false}).root;
  const helmet=suit.getObjectByName('helmet-head');
  const torso=suit.getObjectByName('torso');
  let bodyYaw=0;
  function poseSuit(){
    const bed=resting==='bed';
    const seated=Boolean(resting)&&!bed;
    bodyYaw=yaw;
    suit.visible=Boolean(resting);
    helmet.visible=false;
    if(bed){
      // The pillow supports a slightly raised upper body. Feet point aft.
      suit.position.set(-5.46,.925,5.27);
      suit.rotation.set(Math.PI/2,bodyYaw,0,'YXZ');
    }else{
      const seatHeight=resting==='pilot'?.68:resting==='bench'?.52:.51;
      suit.position.set(player.x+.14*Math.sin(bodyYaw),seatHeight+.11-.88,player.z+.14*Math.cos(bodyYaw));
      suit.rotation.set(0,bodyYaw,0,'YXZ');
    }
    torso.rotation.x=bed?-.31:0;
    for(const side of ['left','right']){
      const sign=side==='left'?-1:1;
      const joint=name=>suit.getObjectByName(side+'-'+name);
      joint('hip').rotation.set(seated?1.52:bed?.34:0,0,sign*(seated?.12:.045),'XYZ');
      joint('knee').rotation.x=seated?-1.37:bed?-.64:0;
      joint('foot').rotation.set(seated?-.15:bed?.05:0,bed?-sign*.18:0,0);
      joint('shoulder').rotation.set(seated?.19:bed?.12:0,0,sign*.08);
      joint('elbow').rotation.set(seated?1.37:bed?.21:0,seated?sign*.5:sign*.12,0);
    }
  }
  scene.add(suit);
  poseSuit();
  const reflect=mirror.onBeforeRender;
  mirror.onBeforeRender=function(...args){
    if(!resting){
      suit.position.set(player.x,player.y-cabinLayout.eyeHeight,player.z);
      suit.rotation.y=yaw;
    }
    helmet.rotation.set(pitch,resting?yaw-bodyYaw:0,0,'YXZ');
    suit.visible=helmet.visible=true;
    try{reflect.apply(this,args);}
    finally{helmet.visible=false;suit.visible=Boolean(resting);mirror.visible=true;}
  };
  const halo=new THREE.Mesh(new THREE.TorusGeometry(.46,.016,8,64),materials.warm);
  halo.rotation.copy(mirror.rotation);
  halo.position.copy(mirror.position);
  scene.add(halo);
  box('shower-screen',[1.26,2.42,.05],[5.46,1.21,5],smokedGlass);
  box('shower-post',[.045,2.45,.06],[4.83,1.225,5],materials.trim);
  box('shower-rail',[.04,1.32,.05],[5.48,1.68,6.12],materials.trim);
  box('shower-head',[.34,.055,.43],[5.48,2.36,5.95],materials.trim);
  const porcelain=bedding.clone();
  porcelain.roughness=.35;
  const base=cushion('pedestal',[.36,.32,.44],[3.84,.16,5.82],porcelain);
  const profile=[[.01,.22],[.17,.22],[.24,.32],[.27,.46],[.22,.46],[.16,.33],[.01,.30]];
  const bowl=new THREE.Mesh(new THREE.LatheGeometry(profile.map(p=>new THREE.Vector2(...p)),48),porcelain);
  bowl.position.set(3.84,0,5.72);bowl.scale.z=1.22;
  const seat=new THREE.Mesh(new THREE.TorusGeometry(.245,.048,16,64),materials.panel.clone());
  seat.rotation.x=-Math.PI/2;seat.scale.set(1,1.23,.64);seat.position.set(3.84,.49,5.72);
  const water=new THREE.Mesh(new THREE.CircleGeometry(.15,40),new THREE.MeshStandardMaterial({color:0x537279,roughness:.15}));
  water.position.set(3.84,.328,5.72);water.rotation.x=-Math.PI/2;water.scale.y=1.22;
  scene.add(bowl,seat,water);
  const tank=cushion('cistern',[.59,.85,.16],[3.84,.425,6.1],porcelain);
  const lid=cushion('raised-lid',[.54,.59,.055],[3.84,.81,6],porcelain);
  for(const item of [base,bowl,seat,water,tank,lid])item.userData={action:'sit',label:'Sit',button:seat};
  const displays=[];
  let nextRefresh=0;
  function furniture(action,label,names){
    for(const item of scene.children){
      if(!names.includes(item.name))continue;
      item.userData={action,label};
    }
  }
  furniture('bench','Sit',['bench-base','bench-cushion','bench-back','cushion-seam']);
  furniture('pilot','Sit in pilot chair',['pilot-seat-base','pilot-seat-cushion','pilot-seat-back','pilot-headrest','seat-shell','seat-spine','seat-indicator','bolster','seat-arm']);
  furniture('bed','Lie down',['berth-base','mattress','pillow','duvet','fold']);
  function instrument(x,primary,controls){
    const screen=box('instrument',[.92,.42,.055],[x,1.14,-7.04],materials.frame.clone());
    screen.rotation.x=-.42;
    screen.userData.action=primary;
    const surface=document.createElement('canvas');
    surface.width=480;surface.height=210;
    const texture=new THREE.CanvasTexture(surface);
    texture.colorSpace=THREE.SRGBColorSpace;
    const display=new THREE.Mesh(new THREE.PlaneGeometry(.87,.38),new THREE.MeshBasicMaterial({map:texture,toneMapped:false}));
    display.position.z=.03;
    screen.add(display);
    displays.push({ctx:surface.getContext('2d'),texture});
    controls.forEach((action,i)=>{
      const dx=(i/(controls.length-1)-.5)*.78;
      const key=box('console-key',[.215,.035,.2],[x+dx,.936,-6.87],materials.panel.clone());
      key.userData.action=action;
      const face=new THREE.Mesh(new THREE.PlaneGeometry(.145,.145),icon(action));
      face.rotation.x=-Math.PI/2;
      face.position.y=.019;
      key.add(face);
    });
  }
  instrument(-1.25,'destinations',['destinations','log','photo']);
  instrument(0,'settings',['sound','next-track','volume-down','volume-up']);
  instrument(1.25,'take-controls',['take-controls','camera-first','camera-chase','settings']);
  const relative=new THREE.Vector3(), inverseFlight=new THREE.Quaternion();
  function updateDisplays({time,bodies,target,mode,boost,speed,alert},position,rotation){
    if(time<nextRefresh)return;
    nextRefresh=time+.15;
    const paper='#fff8ec',amber='#ffc478',muted='#bcc6c5';
    const angles=new THREE.Euler().setFromQuaternion(rotation,'YXZ');
    const degrees=THREE.MathUtils.radToDeg;
    const heading=(Math.round(-degrees(angles.y))+360)%360;
    const pitch=Math.round(degrees(angles.x));
    inverseFlight.copy(rotation).invert();
    displays.forEach(({ctx:c,texture},i)=>{
      c.fillStyle='#101618';c.fillRect(0,0,480,210);
      c.lineWidth=4;
      const label=(text,x,y,size=32,color=paper)=>{
        c.font='600 '+size+'px monospace';c.fillStyle=color;c.fillText(text,x,y);
      };
      const circle=(x,y,r,color,fill=false)=>{
        c.beginPath();c.arc(x,y,r,0,Math.PI*2);
        if(fill){c.fillStyle=color;c.fill();}
        else{c.strokeStyle=color;c.stroke();}
      };
      if(i===0){
        for(const radius of [46,91])circle(110,105,radius,'#475355');
        label('RADAR',227,53,29,muted);
        label(target?.data.name.toUpperCase()||'NO TARGET',227,112,37,amber);
        for(const body of bodies){
          relative.copy(body.group.position).sub(position).applyQuaternion(inverseFlight);
          const distance=relative.length();
          const scale=Math.min(88,Math.log1p(distance)*13)/Math.max(.01,Math.hypot(relative.x,relative.z));
          const active=body===target;
          circle(110+relative.x*scale,105+relative.z*scale,active?10:5,active?amber:paper,true);
          if(active)label(Math.round(Math.max(0,distance-body.data.radius))+' UNITS',227,164,29);
        }
        c.beginPath();c.moveTo(110,89);c.lineTo(99,117);c.lineTo(121,117);c.closePath();c.fillStyle=amber;c.fill();
      }else if(i===1){
        c.save();circle(108,105,90,muted);c.clip();
        c.translate(108,105);c.rotate(angles.z);
        const horizon=THREE.MathUtils.clamp(pitch*1.6,-85,85);
        c.fillStyle='#354953';c.fillRect(-100,-100,200,100+horizon);
        c.fillStyle='#594233';c.fillRect(-100,horizon,200,200);
        c.fillStyle=paper;c.fillRect(-100,horizon-2,200,4);
        c.restore();c.fillStyle=amber;c.fillRect(53,101,40,8);c.fillRect(123,101,40,8);
        label('ATTITUDE',223,52,29,muted);
        label('HDG '+String(heading).padStart(3,'0')+'°',223,115,40);
        label('PIT '+pitch+'°',223,170,40);
      }else{
        label(alert||mode,24,55,38,amber);
        label('BOOST',24,119);label(Math.round(boost*100)+'%',297,119);
        label('SPEED',24,174);label(Math.round(speed)+' u/s',297,174);
      }
      texture.needsUpdate=true;
    });
  }
  function portal(name, layout) {
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(layout.width,layout.height),windowMaterial);
    pane.name=name;pane.position.set(layout.x,layout.y,layout.z);pane.rotation.y=layout.yaw;scene.add(pane);portals.push(pane);
  }
  portal('live-cockpit-windshield',cabinLayout.window);
  scene.add(new THREE.HemisphereLight(0xf3f4f6, 0x45484b, 1.55));
  for(const z of [.5,-5.2,4.5]){
    const light=new THREE.PointLight(0xf0f1f3,z>4?9:19,z>4?4.5:7,2);
    light.position.set(0,2.7,z);scene.add(light);
  }
  const levels={}, switches=[];
  const names=['Bright','Soft','Night'], factors=[1,.48,.09];
  const lamps=scene.children.filter(item=>item.isLight).map(light=>({
    light,base:light.intensity,zone:light.isPointLight?cabinRoomName(light.position):null
  }));
  const emitters=[];
  scene.traverse(mesh=>{
    if(![materials.warm,materials.guide,materials.light].includes(mesh.material))return;
    const zone=cabinRoomName(mesh.getWorldPosition(new THREE.Vector3()));
    mesh.material=mesh.material.clone();
    emitters.push({material:mesh.material,base:mesh.material.color.clone(),zone});
  });
  function wallSwitch(x,z,angle){
    const zone=cabinRoomName({x,z});
    levels[zone]=0;
    const plate=cushion('switch',[.185,.275,.032],[x,1.48,z],materials.trim.clone());
    plate.rotation.y=angle;
    plate.userData={action:'light',zone};
    function part(parent,size,position,material){
      const mesh=cushion('switch-part',size,position,material);
      parent.add(mesh);
      return mesh;
    }
    part(plate,[.13,.18,.018],[0,0,.019],materials.frame);
    for(const y of [-.112,.112]){
      const screw=new THREE.Mesh(new THREE.CylinderGeometry(.008,.008,.005,12),materials.frame);
      screw.rotation.x=Math.PI/2;screw.position.set(0,y,.017);plate.add(screw);
    }
    const pivot=new THREE.Group();
    pivot.position.z=.032;
    plate.add(pivot);
    const pilot=new THREE.MeshBasicMaterial();
    part(pivot,[.097,.156,.045],[0,0,0],bedding);
    part(pivot,[.044,.008,.004],[0,.05,.023],pilot);
    switches.push(dt=>{
      const angle=(levels[zone]-1)*.28;
      pivot.rotation.x=dt&&!reducedMotion.matches?THREE.MathUtils.damp(pivot.rotation.x,angle,22,dt):angle;
      pilot.color.setHex([0xffe2a5,0xae8152,0x503625][levels[zone]]);
      plate.userData.label='Lights / '+names[levels[zone]];
    });
  }
  wallSwitch(1.54,-2.91,0);
  wallSwitch(1.48,-3.39,Math.PI);
  wallSwitch(2.84,3.24,-Math.PI/2);
  for(const side of [-1,1])wallSwitch(side*3.76,2.7,0);
  let brightness=1;
  function setBrightness(value){
    brightness=value;
    for(const {light,base,zone} of lamps)light.intensity=base*value*(zone?factors[levels[zone]]:1);
    for(const {material,base,zone} of emitters)material.color.copy(base).multiplyScalar(value*factors[levels[zone]]);

  }
  setBrightness(1);
  const sunlight=new THREE.DirectionalLight(0xffe2bc,1);
  const inverseOrientation=new THREE.Quaternion();
  scene.add(sunlight);
  function reset() {
    resting=null;sleeping=false;stride=sway=flushTime=0;
    player.set(0, cabinLayout.eyeHeight, 1.3); yaw = pitch = 0; pointer.set(0,0);
    poseSuit();update(0);
  }
  function drag(dx, dy) { if(sleeping)return; yaw -= dx * .004; pitch = THREE.MathUtils.clamp(pitch - dy * .003, -1.45, 1.1); }
  function update(dt, paused = false) {
    if (!paused&&!sleeping) {
      yaw += (Number(keys.has('ArrowLeft')) - Number(keys.has('ArrowRight'))) * dt * 1.3;
      pitch = THREE.MathUtils.clamp(pitch + (Number(keys.has('ArrowUp')) - Number(keys.has('ArrowDown'))) * dt, -1.45, 1.1);
      flushTime-=dt;
      water.scale.x=flushTime>0?1-.8*Math.sin(Math.PI*flushTime/1.4):1;
      water.scale.y=water.scale.x*1.22;
      if(!resting){
        const forward=Number(keys.has('KeyW'))-Number(keys.has('KeyS'));
        const strafe=Number(keys.has('KeyD'))-Number(keys.has('KeyA'));
        const shift=keys.has('ShiftLeft')||keys.has('ShiftRight');
        const distance=moveCabinWalker(player,forward,strafe,yaw,dt,shift?3.2:2.3);
        const previous=Math.floor(stride);
        stride+=distance/(shift?1.06:.89);
        if(Math.floor(stride)!==previous)onStep?.(previous%2===0);
        sway=reducedMotion.matches?0:THREE.MathUtils.damp(sway,distance>0?1:0,14,dt);
      }
    }
    if(resting){
      yaw=THREE.MathUtils.clamp(yaw,bodyYaw-1.4,bodyYaw+1.4);
      pitch=THREE.MathUtils.clamp(pitch,resting==='bed'?-.63:-1.45,1.1);
    }
    if (!paused) updateDoors(dt);
    for(const refresh of switches)refresh(dt);
    if(!dt||reducedMotion.matches||resting)camera.position.copy(player);
    else{
      camera.position.x=player.x;camera.position.z=player.z;
      camera.position.y=THREE.MathUtils.damp(camera.position.y,player.y,12,dt);
    }
    camera.rotation.set(pitch, yaw, 0, 'YXZ');
    if(!resting&&!reducedMotion.matches){
      camera.translateX(.017*sway*Math.cos(stride*Math.PI));
      camera.position.y=player.y-.022*sway*Math.cos(stride*2*Math.PI);
    }
  }
  function render(renderer, exteriorScene, ship, shipPosition, target, radius, flightOrientation, telemetry) {
    updateDisplays(telemetry,shipPosition,flightOrientation);
    mirror.visible=player.x>halfWidth-1 && player.z>quarters.front;
    const size = renderer.getSize(renderSize);
    if (camera.aspect !== size.x / size.y) { camera.aspect = size.x / size.y; camera.updateProjectionMatrix(); }
    camera.updateMatrixWorld(); scene.updateMatrixWorld();
    frustum.setFromProjectionMatrix(viewMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    if(target){
      viewDirection.copy(target).sub(shipPosition).normalize(); sunward.copy(target).negate().projectOnPlane(viewDirection);
      if (sunward.lengthSq() < .001) sunward.crossVectors(viewDirection, up);
      windowAim.copy(target).addScaledVector(sunward.normalize(), radius * .65);
      basis.lookAt(shipPosition, windowAim, up); orientation.setFromRotationMatrix(basis);
    }else orientation.copy(flightOrientation);
    sunlight.position.copy(shipPosition).negate().normalize().applyQuaternion(inverseOrientation.copy(orientation).invert());
    sunlight.intensity=(.28+1.12*brightness)*Math.max(0,-sunlight.position.z,-sunlight.position.x*.6);
    exteriorOffset.copy(camera.position).multiplyScalar(.06).applyQuaternion(orientation);
    renderer.getDrawingBufferSize(drawingSize);
    const dimensions=windowRenderSize(drawingSize.x,drawingSize.y,Math.min(4096,renderer.capabilities.maxTextureSize));
    if(windowTarget.width!==dimensions.width||windowTarget.height!==dimensions.height){windowTarget.setSize(dimensions.width,dimensions.height);windowTarget.samples=Math.min(4,renderer.capabilities.maxSamples);}
    exteriorCamera.aspect=camera.aspect;exteriorCamera.fov=camera.fov;exteriorCamera.updateProjectionMatrix();
    exteriorCamera.position.copy(shipPosition).add(exteriorOffset);
    exteriorCamera.quaternion.copy(orientation).multiply(camera.quaternion);
    // Both panes sample the exterior by screen pixel. Approaching the glass
    // never magnifies a fixed-resolution image or discards its offscreen area.
    const previousTarget=renderer.getRenderTarget(),visible=ship.visible;
    try{
      if(portals.some(pane=>frustum.intersectsObject(pane))){
        ship.visible=false;renderer.setRenderTarget(windowTarget);renderer.render(exteriorScene,exteriorCamera);
      }
    }finally{ship.visible=visible;renderer.setRenderTarget(previousTarget);}
    renderer.render(scene, camera);
  }
  reset();
  return { scene, camera, player, exteriorCamera, windowTarget, reset, setBrightness, drag, update, render, point, activatePointedControl,
    stand,
    toggleSleep(){
      if(resting==='bed')sleeping=!sleeping;
    },
    get sleeping(){return sleeping;},
    snapshot(){return {position:(resting?standing:player).toArray(),yaw,pitch,levels:{...levels}};},
    restore(state){if(!Array.isArray(state?.position)||state.position.length!==3||!state.position.every(Number.isFinite)||!Number.isFinite(state.yaw)||!Number.isFinite(state.pitch)||!cabinPositionClear(state.position[0],state.position[2]))return false;player.fromArray(state.position);
      player.y=cabinLayout.eyeHeight;
      for(const zone in levels)if([0,1,2].includes(state.levels?.[zone]))levels[zone]=state.levels[zone];
      setBrightness(brightness);
      yaw=state.yaw;pitch=THREE.MathUtils.clamp(state.pitch,-1.1,1.1);update(0);return true;},
    get roomName() { return cabinRoomName(player); },
    get nearCockpit() { return nearCabinCockpit(player); },
  };
}
