import {createRenderScale,sceneRenderPixelRatio} from './render-scale.js';
import {createFrameRateMeter} from './frame-rate.js';
import {createEarthMap} from './earth-map.js';
import { setLoadingProgress, setLoadingFailure, revealScene } from './loading-screen.js';
import * as THREE from 'three';
import { gameUpdates } from './game-updates.js';
import { createAutopilotProgress } from './autopilot-progress.js';
import { inject } from '@vercel/analytics';
import { createShipAudio, musicTracks } from './audio.js';
import { discovery } from './discovery.js';
import { planetPhotos } from './planet-photos.js';
import { createFlybyTracker } from './flyby-tracker.js';
import { cometPosition } from './space-events.js';
import { cometTailCount, cometTailShape, writeCometTail } from './comet-tail.js';
import { rockContact, resolveRockImpact } from './rock-physics.js';
import { orbitalSafeHeight, clearOrbitalSweep, clearBodyOverlap } from './body-clearance.js';
import { createAtmosphere } from './atmosphere.js';
import { applyPlanetSurface, applyEarthNightLights, applyRingShadow, loadPlanetTexture, waitForPlanetTextures } from './planet-materials.js';
import { landmarks, surfaceLandmarkAt } from './landmarks.js';
import { createEarthSurface } from './earth-surface.js';
import { getVisitSite, canStartVisit } from './visit-sites.js';
import { flightScale } from './flight-scale.js';
import { followChaseCamera } from './camera-follow.js';
import { previewRegion, previewDistance } from './preview-framing.js';
import { createShipCabin } from './ship-cabin.js';
import { createBackpack } from './backpack.js';

if (import.meta.env.PROD) inject({ mode: 'production' });

const canvas = document.querySelector('#universe');
const speedCanvas = document.querySelector('#speedFx');
const speedContext = speedCanvas.getContext('2d');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
let shadowsEnabled=true;
try{shadowsEnabled=localStorage.getItem('odyssey-shadows-enabled')!=='off';}catch{}
renderer.shadowMap.enabled=shadowsEnabled;
renderer.shadowMap.type=THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x000104);
const camera = new THREE.PerspectiveCamera(67, 1, 0.1, 5000);
camera.rotation.order = 'YXZ';
const clock = new THREE.Clock();
const frameRateMeter=createFrameRateMeter();
const fpsValue=document.getElementById('fpsValue');
let savedGraphicsQuality='auto';
try{savedGraphicsQuality=localStorage.getItem('odyssey-graphics-quality')||'auto';}catch{}
const renderScale=createRenderScale(savedGraphicsQuality);
function updateGraphicsQualityHint(){
  const descriptions={auto:'Adapts resolution and grass detail for smoother play.',low:'Softer scenery and lighter detail for smoother play. Keeps the full grass canopy.',medium:'Balanced resolution and grass detail.',high:'Full resolution with balanced grass detail. More demanding.'};
  document.getElementById('graphicsQualityHint').textContent=descriptions[renderScale.quality]+' Applies immediately; saved in this browser.';
}
function scenePixelRatio(){return sceneRenderPixelRatio({width:innerWidth,height:innerHeight,pixelRatio:window.devicePixelRatio||1,coarse:matchMedia('(pointer: coarse)').matches,quality:renderScale.quality,scale:renderScale.value});}
const shipAudio = createShipAudio({deferMusic:true});
let graphicsLost=false,disposed=false,animationFrame=0;
let loadingRevealFinished=false;
const loadingScreen=document.getElementById('loadingScreen');
const loadingStatus=document.getElementById('loadingStatus');
canvas.addEventListener('webglcontextlost',event=>{
  event.preventDefault();
  if(disposed)return;
  graphicsLost=true;
  cancelAnimationFrame(animationFrame);
  loadingScreen.hidden=false;
  loadingScreen.classList.remove('revealing');
  loadingScreen.classList.add('recovering');
  loadingStatus.textContent='Graphics interrupted. Restoring the scene…';
});
canvas.addEventListener('webglcontextrestored',()=>{
  if(disposed||!graphicsLost)return;
  graphicsLost=false;
  loadingScreen.classList.remove('recovering');
  // Three has rebuilt the context. A load still in progress owns its first frame.
  if(!firstFrameRendered||loadingScreen.classList.contains('failed'))return;
  clock.getDelta();
  animate();
  revealScene(loadingScreen,finishLoadingReveal);
});
window.addEventListener('pagehide',event=>{
  // Back/forward cache entries must be able to resume the same scene.
  if(event.persisted)return;
  disposed=true;
  cancelAnimationFrame(animationFrame);
  shipAudio.dispose();
  renderer.dispose();
  renderer.forceContextLoss();
});
const shipPosition = new THREE.Vector3();
const shipRotation = new THREE.Euler(0, 0, 0, 'YXZ');
const worldUp = new THREE.Vector3(0,1,0);
let shipMesh;
let sunMesh;
let cometBody;
let cometTail;
let cometTailPositions;
let cometTailColors;
let cometElapsed=0;
let cometComa;
let saturnRingPlane;
let saturnShardMesh;
let saturnRingDust;
const saturnShards=[];
const saturnRingBands=[];
const orbitGuides=[];
const landmarkMeshes=[];
const scannedLandmarks=new Set();
const engineGlows = [];
const boostPlumes = [];
const attitudeJets = [];
const asteroidFields = [];
const asteroidRocks = [];
const asteroidFragments = [];
let asteroidFragmentMesh;
let impactDustMesh;
const impactDust=[];
let impactShake=0;
let impactShakeAge=0;
let impactFeedbackUntil=0;
let impactFeedbackText='';
let boostAmount = 0;
let idleMotion = 0;
let cameraMode = 'chase';
const cameraShipAnchor=new THREE.Vector3();
const cameraShipShift=new THREE.Vector3();
let cameraAnchorReady=false;
let previewTarget = null;
let previewOrbitAngle = 0;
let previewOrbitTargetAngle = 0;
let arrivalPreview = false;
let parkedTarget = null;
const parkedOffset = new THREE.Vector3();
let cameraTransition = null;
let launchTransition = null;
let introActive = true;
let introDive = false;
let introHideTimer = null;
let returningToIntro = false;
let discoveryLaunchPending = false;
let discoveryDrift = false;
const discoveryStartPosition = new THREE.Vector3(0,90,1500);
const titleLayer=1;
const titleCamera=new THREE.PerspectiveCamera(52,1,.1,5000);
const titleRadial=new THREE.Vector3();
const titleRight=new THREE.Vector3();
const titleShipOffset=new THREE.Vector3();
const direction = new THREE.Vector3();
const levelDirection = new THREE.Vector3();
const desiredVelocity = new THREE.Vector3();
const velocity = new THREE.Vector3();
const temp = new THREE.Vector3();
const raycaster = new THREE.Raycaster();
const reticlePosition = new THREE.Vector2();
const keys = new Set();
const bodies = [];
const asteroidObstacles = [];
const scannedBodies = new Set();
let captainLog = [];
let pendingLogSnapshots = [];
let photos = [];
let photoPending = false;
let photoFeedbackTimer = null;
let lastPhotoTrigger = null;
const maxPhotos = 24;
const flybyTracker = createFlybyTracker();
const suppressedFlybyWorlds = new Set();
const maxCaptainLogEntries = 250;
const clickableMeshes = [];
const planetSurfaces = new Map();
let selectedId = 'earth';
let gameMode = 'discovery';
let yaw = 0;
let pitch = 0;
let targetYaw = 0;
let targetPitch = 0;
let bank = 0;
let autopilotTarget = null;
let autopilotMessage = 'Manual flight';
let autopilotWaypoint = null;
let autopilotWaypointExit = null;
let autopilotLastTargetPosition = null;
const autopilotTargetVelocity = new THREE.Vector3();
let autopilotProgress = null;
let autopilotRecoveryTime = 0;
let autopilotWaypointAge = 0;
let lastHudUpdate = 0;
let lastFlightSave = 0;
let scanTargetId = null;
let scanSeconds = 0;
let scanResultUntil = 0;
let unlockCinematicActive = false;
let unlockCinematicTimer = null;
let unlockHideTimer = null;
let unlockLens = 0;
let shipName = 'Odyssey';
let pilotName = 'Leenard';
let exitFromSettings = false;
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const maxManualPitch = THREE.MathUtils.degToRad(75);
const maxAutopilotPitch = THREE.MathUtils.degToRad(89);
const worldScale = 3.2;
const sunRadius = 40;
const moonOrbitRadius = 25;

const planets = [
  { id:'mercury', name:'Mercury', index:'01', symbol:'☿', type:'ROCKY WORLD', distance:'0.39 AU', diameter:'4,879 km', description:'A cratered little world racing closest to the Sun.', orbit:34, radius:6, angle:1.45, speed:.00013, color:'#999b9a', base:[143,143,139], style:'rock', gradient:'radial-gradient(circle at 29% 24%,#c6c6bf,#727879 57%,#252c32 92%)' },
  { id:'venus', name:'Venus', index:'02', symbol:'♀', type:'CLOUD WORLD', distance:'0.72 AU', diameter:'12,104 km', description:'A brilliant globe hidden beneath thick golden clouds.', orbit:47, radius:15.2, angle:-.75, speed:.00009, color:'#d8ad7e', base:[201,157,109], style:'cloud', gradient:'radial-gradient(circle at 28% 20%,#f7d4a2,#c28c60 60%,#3a2c2b 95%)' },
  { id:'earth', name:'Earth', index:'03', symbol:'♁', type:'TERRESTRIAL', distance:'1.00 AU', diameter:'12,742 km', description:'Our pale blue home, wrapped in a thin, living atmosphere.', orbit:65, radius:16.4, angle:.58, speed:.00007, color:'#4b9ac9', base:[42,98,166], style:'earth', gradient:'radial-gradient(circle at 27% 23%,#85c6d3,#3488b7 44%,#174c78 70%,#071a32 95%)' },
  { id:'mars', name:'Mars', index:'04', symbol:'♂', type:'ROCKY WORLD', distance:'1.52 AU', diameter:'6,779 km', description:'Rust-red deserts, giant volcanoes, and ancient riverbeds.', orbit:84, radius:8.8, angle:2.6, speed:.00005, color:'#c97759', base:[174,83,59], style:'rock', gradient:'radial-gradient(circle at 29% 22%,#e2a379,#a94d38 62%,#331f23 96%)' },
  { id:'jupiter', name:'Jupiter', index:'05', symbol:'♃', type:'GAS GIANT', distance:'5.20 AU', diameter:'139,820 km', description:'A vast storm-wrapped giant with bands of amber and cream.', orbit:123, radius:45.6, angle:-2.45, speed:.000028, color:'#d0a685', base:[190,151,123], style:'gas', gradient:'repeating-linear-gradient(175deg,#ead5b6 0 11px,#c29170 12px 20px,#a66f5b 21px 27px,#dfba99 28px 38px)' },
  { id:'saturn', name:'Saturn', index:'06', symbol:'♄', type:'RINGED GIANT', distance:'9.58 AU', diameter:'116,460 km', description:'A luminous world encircled by a broad field of icy rings.', orbit:164, radius:36.8, angle:1.95, speed:.00002, color:'#d8c39b', base:[194,174,129], style:'gas', gradient:'repeating-linear-gradient(175deg,#e7d8b5 0 14px,#c6ae83 15px 23px,#ab946e 24px 29px,#decda7 30px 41px)' },
  { id:'uranus', name:'Uranus', index:'07', symbol:'♅', type:'ICE GIANT', distance:'19.2 AU', diameter:'50,724 km', description:'A quiet cyan giant turning on its side in the outer dark.', orbit:204, radius:26.4, angle:-1.48, speed:.000013, color:'#98d7db', base:[131,192,195], style:'ice', gradient:'radial-gradient(circle at 28% 22%,#c7efeb,#75b8c4 67%,#254e67 95%)' },
  { id:'neptune', name:'Neptune', index:'08', symbol:'♆', type:'ICE GIANT', distance:'30.1 AU', diameter:'49,244 km', description:'Deep blue, windswept, and far beyond the familiar worlds.', orbit:243, radius:25.2, angle:2.95, speed:.000009, color:'#5279ce', base:[49,83,164], style:'ice', gradient:'radial-gradient(circle at 27% 22%,#789bdc,#3452a6 68%,#152454 96%)' },
];
const moonData = {id:'moon',name:'Moon',index:'03A',seed:9,symbol:'☾',type:'EARTH SATELLITE',distance:'1.00 AU',diameter:'3,474 km',description:'Earth’s cratered companion, with ancient highlands and quiet maria.',radius:5,color:'#aeb9c0',base:[151,157,159],style:'rock',gradient:'radial-gradient(circle at 28% 24%,#d3d5d0,#8a9499 58%,#343b42 96%)'};
const sunData={id:'sun',name:'Sun',index:'00',symbol:'☼',type:'YELLOW DWARF STAR',distance:'0 AU',diameter:'1.4 million km',description:'The star at the center of our solar system, powered by nuclear fusion.',radius:sunRadius,color:'#ffae45',base:[255,171,72],style:'sun'};
const cometData={id:'comet',name:'Comet',index:'C1',seed:41,symbol:'☄',type:'ICY VISITOR',distance:'Changing',diameter:'Simulated nucleus',description:'An icy visitor sweeps through the planetary region, trailing dust and blue ionized gas. Its coma and tails brighten near the Sun.',radius:3.8,color:'#b7c4c4',base:[83,91,92],style:'rock',gradient:'radial-gradient(circle at 27% 24%,#aeb9b9,#626d70 60%,#252c30 95%)'};
const destinations=[sunData,...planets.slice(0,3),moonData,...planets.slice(3),cometData];
const voyages=[
  {id:'inner',name:'Inner Worlds',stops:['mercury','venus','earth','moon','mars']},
  {id:'giants',name:'Giant Planets',stops:['jupiter','saturn','uranus','neptune']},
  {id:'outer',name:'Outer Dark',stops:['saturn','uranus','neptune']},
];
let voyageState=null;
let moonBody;


let resetMouseLook = () => {};
let shipCabin = null;
let cabinActive = false;
const cabinHoldPosition = new THREE.Vector3();
const cabinOrientation = new THREE.Quaternion();
let earthSurface = null;
const backpack=createBackpack({button:document.getElementById('backpackToggle'),panel:document.getElementById('backpackPanel'),closeButton:document.getElementById('backpackClose'),itemButton:document.getElementById('hoverboardItem'),onToggleBoard:()=>earthSurface?.toggleHoverboard()});
const earthMap=createEarthMap({getSurface:()=>earthSurface,getMode:()=>gameMode,
  onOpen:()=>{keys.delete('KeyR');if(earthSurface?.factOpen)earthSurface.closeFact();resetMouseLook();},
  onClose:()=>{resetMouseLook();},
  onEdit:()=>{for(const code of keys)menuHeldKeys.add(code);keys.clear();},
});
let surfaceEntryPending = false;
const visitApproaches=new Map();
let earthApproachReady=false;
let earthApproachDistance=0;
const menuHeldKeys=new Set();
let settingsReturnFocus=null;
function blockingModalOpen(){
  return ['helpOverlay','logOverlay','voyageOverlay','settingsOverlay','exitOverlay','photoViewer'].some(id=>!document.getElementById(id).hidden);
}
function modalOpen(){return earthMap.active||blockingModalOpen();}
function canEnterCabin() {
  return !cabinActive && !introActive && !introDive && !returningToIntro &&
    !autopilotTarget && (!previewTarget || arrivalPreview) && !surfaceEntryPending && !earthSurface?.active && !modalOpen() &&
    (!parkedTarget || shipPosition.distanceTo(parkedTarget.group.position) > parkedTarget.data.radius + flightScale.clearance);
}
function updateCabinUI() {
  document.getElementById('enterCabin').hidden = !canEnterCabin();
  if (!cabinActive) return;
  const status = document.getElementById('cabinStatus');
  const text = parkedTarget ? 'Parked near ' + parkedTarget.data.name : 'Holding position in space';
  if (status.textContent !== text) status.textContent = text;
  const control=shipCabin.pointedControl;
  canvas.classList.toggle('over-control',Boolean(control));
  document.getElementById('cabinRoom').textContent = shipCabin.inCockpit ? 'Cockpit' : 'Cabin';
}
function openShipCabin() {
  if (!canEnterCabin()) return;
  if (!shipCabin) shipCabin = createShipCabin({ keys, onControl:activateCabinControl });
  endUnlockCinematic(true);
  for(const code of keys)menuHeldKeys.add(code);
  keys.clear(); resetMouseLook(); velocity.set(0, 0, 0); boostAmount = 0; discoveryDrift = false;
  previewTarget = null; arrivalPreview = false; cameraTransition = null;
  previewOrbitAngle = previewOrbitTargetAngle = 0;
  document.getElementById('returnToShip').hidden = true;
  cabinHoldPosition.copy(shipPosition); cabinOrientation.copy(shipMesh.quaternion);
  cabinActive = true; shipCabin.reset();
  const app = document.getElementById('app');
  app.classList.remove('destination-preview'); app.classList.add('cabin-mode');
  document.getElementById('cabinHud').hidden = false;
  document.getElementById('leaveCabin').hidden = false;
  document.getElementById('fieldGuide').inert = true;
  document.querySelector('.destination-panel').inert = true;
  document.querySelectorAll('.panel-toggle, .camera-switch').forEach(control => control.inert = true);
  canvas.setAttribute('aria-label', 'Ship interior. WASD to walk, drag or arrow keys to look. Walk through the doorway into the cockpit. Escape returns to flight.');
  updateCabinUI(); saveFlightState(); canvas.focus({ preventScroll: true });
}
function activateCabinControl(action) {
  if(!cabinActive||modalOpen())return;
  for(const code of keys)menuHeldKeys.add(code);
  keys.clear();resetMouseLook();
  if(action==='destinations'){
    closeShipCabin();
    if(document.getElementById('app').classList.contains('destinations-hidden'))document.getElementById('destinationsToggle').click();
    selectPlanet(parkedTarget?.data.id || selectedId);showGuide();

  }else if(action==='log')openLog();
  else if(action==='photo')requestPhoto();
  else if(action==='sound'){shipAudio.setEnabled(!shipAudio.isEnabled());photoFeedback(shipAudio.isEnabled()?'Sound on':'Sound off');}
  else if(action==='next-track'){const id=shipAudio.nextTrack();photoFeedback('Soundtrack · '+musicTracks.find(track=>track.id===id).name.split(' · ')[0]);}
  else if(action==='volume-down'||action==='volume-up'){const volume=shipAudio.setMusicVolume(shipAudio.getMusicVolume()+(action==='volume-up'?10:-10));photoFeedback('Music volume · '+volume+'%');}
  else if(action==='settings')openSettings();
  else if(action==='take-controls')closeShipCabin();
  else if(action==='camera-first'||action==='camera-chase'){closeShipCabin();setCameraMode(action==='camera-first'?'first-person':'chase');}
}
function closeShipCabin() {
  if (!cabinActive) return;
  cabinActive = false;
  for(const code of keys)menuHeldKeys.add(code);
  keys.clear(); resetMouseLook(); canvas.classList.remove('over-control');
  document.getElementById('cabinHud').hidden = true;
  document.getElementById('leaveCabin').hidden = true;
  document.getElementById('app').classList.remove('cabin-mode');
  document.querySelector('.destination-panel').inert = document.getElementById('app').classList.contains('destinations-hidden');
  document.querySelectorAll('.panel-toggle, .camera-switch').forEach(control => control.inert = false);
  setGuideHidden(guideHidden);
  canvas.setAttribute('aria-label', 'Interactive 3D solar system');
  cameraTransition = null; cameraAnchorReady = false; updateCamera(0, true);
  updateCabinUI(); saveFlightState(); canvas.focus({ preventScroll: true });
}
function visitApproachLimit(body){return body.data.id==='saturn'?Math.max(25,body.data.radius*1.7):Math.max(25,body.data.radius*.6);}
function canVisitDestination(id=selectedId) {
  const body=bodies.find(body=>body.data.id===id),site=getVisitSite(id);
  return canStartVisit({site,locked:isWorldLocked(id),intro:introActive||introDive||returningToIntro,
    autopilot:Boolean(autopilotTarget),distance:body?shipPosition.distanceTo(body.group.position)-body.data.radius:Infinity,
    maxDistance:body?visitApproachLimit(body):25,parkedId:parkedTarget?.data.id,
    manualReady:(visitApproaches.get(id)||0)>=4||(id==='earth'&&earthApproachReady)});
}
function observationKey(){return 'odyssey-'+gameMode+'-observations';}
let observationCache=null;
function readObservations(){
  if(observationCache?.mode===gameMode)return observationCache.items;
  let saved=[];try{saved=JSON.parse(localStorage.getItem(observationKey())||'[]');}catch{}
  const items=new Set(Array.isArray(saved)?saved.filter(id=>getVisitSite(id)):[]);
  observationCache={mode:gameMode,items};return items;
}
function openLandingSite(resume=null) {
  if(!resume?.worldId)resume=null;
  const site=getVisitSite(resume?.worldId??selectedId);
  if(!site||cabinActive||introActive||introDive||surfaceEntryPending||earthSurface?.active||modalOpen()||(!resume&&!canVisitDestination()))return;
  keys.clear();resetMouseLook();velocity.set(0,0,0);boostAmount=0;discoveryDrift=false;
  endUnlockCinematic(true);saveFlightState();
  surfaceEntryPending=true;
  shipAudio.loadSurfaceSamples();
  const curtain=document.getElementById('sceneCurtain');curtain.classList.add('covered');
  window.setTimeout(()=>{
    try{
      if(earthSurface&&earthSurface.worldId!==site.id){earthSurface.dispose();earthSurface=null;}
      if(!earthSurface)earthSurface=createEarthSurface({
        ship:shipMesh,keys,reducedMotion,site,getPilotName:()=>pilotName,onMotion:motion=>shipAudio.surfaceMotion(motion),
        hasObservation:()=>readObservations().has(site.id),
        onEvent:(type,details={})=>{
          if(type==='landing'&&site.id==='earth')shipAudio.enterEarthMusic();
          if(type==='observation'){
            shipAudio.cue('discovery');
            const observations=readObservations();if(observations.has(site.id))return;
            observations.add(site.id);try{localStorage.setItem(observationKey(),JSON.stringify([...observations]));}catch{}
          }
          recordLog(type,site.id,{site:site.title,pilot:pilotName,...details});
        },
        onExit:departed=>{
          if(site.id==='earth')shipAudio.leaveEarthMusic();
          keys.clear();resetMouseLook();
          document.querySelector('.destination-panel').inert=document.querySelector('#app').classList.contains('destinations-hidden');
          setGuideHidden(guideHidden);
          if(departed){
            exitPreview();autopilotMessage=site.name+' departure complete · manual flight';updateAutopilotUI();
            requestAnimationFrame(()=>requestAnimationFrame(()=>curtain.classList.remove('covered')));
          }
          document.querySelectorAll('[data-camera]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.camera===cameraMode)));
          canvas.setAttribute('aria-label','Interactive 3D solar system');
          canvas.focus({preventScroll:true});saveFlightState();
        },
      });
      earthSurface.setGraphicsQuality(renderScale.quality,renderScale.value);
      earthSurface.open(resume);
      if(site.id==='earth'&&resume&&['walking','parked'].includes(resume.mode))shipAudio.enterEarthMusic();
      canvas.setAttribute('aria-label',site.name+' exploration. WASD walk, drag to look, Space jump and press again for suit boost, hold R near a survey flag to scan, E board near the ship.');
    }catch(error){console.error('Visit could not start',error);photoFeedback('Could not start this visit. Try again.');}
    finally{surfaceEntryPending=false;requestAnimationFrame(()=>requestAnimationFrame(()=>curtain.classList.remove('covered')));}
  },reducedMotion.matches?80:250);
}
function updateLandingUI() {
  const site=getVisitSite(selectedId),button=document.getElementById('landingSiteButton'),copy=document.getElementById('visitDescription');
  const available=Boolean(site)&&canVisitDestination();
  button.hidden=!available;copy.hidden=!available;
  if(!available)return;
  button.textContent='Land on '+site.name;
  copy.textContent=site.title+' · '+(site.kind==='imagined'?'Imagined landscape. ':site.id==='venus'?'Fictional shielding required. ':'')+'Ready to explore.';
}
function setupLandingControls() {
  document.getElementById('enterCabin').addEventListener('click', openShipCabin);
  document.getElementById('leaveCabin').addEventListener('click', closeShipCabin);
  document.querySelector('#landingSiteButton').addEventListener('click',openLandingSite);
  const overlayObserver=new MutationObserver(()=>{if(blockingModalOpen()){earthMap.close(false);keys.clear();}});
  for(const id of ['helpOverlay','logOverlay','voyageOverlay','settingsOverlay','exitOverlay','photoViewer'])
    overlayObserver.observe(document.getElementById(id),{attributes:true,attributeFilter:['hidden']});
}

function hash(x, y, seed = 0) {
  let n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453;
  return n - Math.floor(n);
}

function noiseField(width,height,seed) {
  const values=new Float32Array(width*height);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++)values[y*width+x]=hash(x,y,seed);
  return {width,height,values};
}

function sampleNoise(field,u,v) {
  const gx=u*field.width;
  const gy=v*(field.height-1);
  const x0=Math.floor(gx)%field.width;
  const x1=(x0+1)%field.width;
  const y0=Math.min(field.height-1,Math.floor(gy));
  const y1=Math.min(field.height-1,y0+1);
  const fx=(gx-Math.floor(gx))**2*(3-2*(gx-Math.floor(gx)));
  const fy=(gy-y0)**2*(3-2*(gy-y0));
  const a=THREE.MathUtils.lerp(field.values[y0*field.width+x0],field.values[y0*field.width+x1],fx);
  const b=THREE.MathUtils.lerp(field.values[y1*field.width+x0],field.values[y1*field.width+x1],fx);
  return THREE.MathUtils.lerp(a,b,fy);
}

const nextFrame=()=>new Promise(resolve=>requestAnimationFrame(resolve));

async function surfaceTexture(planet) {
  const surface = document.createElement('canvas');
  surface.width = planet.id==='mercury'?1536:768;
  surface.height = surface.width/2;
  const ctx = surface.getContext('2d');
  const frame = ctx.createImageData(surface.width, surface.height);
  const [r0,g0,b0] = planet.base;
  const seed=Number(planet.seed??planet.index);
  const fields=[noiseField(6,4,seed),noiseField(14,8,seed+11),noiseField(32,16,seed+23),noiseField(70,34,seed+37)];
  const cloudFields=[noiseField(10,5,seed+91),noiseField(34,16,seed+103)];
  // Yield between scanlines on slower machines so the loader keeps painting.
  let yieldAt=performance.now()+7;
  for (let y=0;y<surface.height;y++) {
    if(y%8===0&&performance.now()>=yieldAt){
      await nextFrame();
      yieldAt=performance.now()+7;
    }
    const lat = y / surface.height;
    for (let x=0;x<surface.width;x++) {
      const lon = x / surface.width;
      const n0=sampleNoise(fields[0],lon,lat);
      const n1=sampleNoise(fields[1],lon,lat);
      const n2=sampleNoise(fields[2],lon,lat);
      const n3=sampleNoise(fields[3],lon,lat);
      const terrain=n0*.5+n1*.27+n2*.15+n3*.08;
      let r=r0, g=g0, b=b0;
      if (planet.style === 'earth') {
        const continent=terrain+.055*Math.sin(lon*13+Math.sin(lat*11)*2)-Math.abs(lat-.5)*.035;
        if(continent>.525) {
          const green=n2*.65+n3*.35;
          const desert=Math.abs(lat-.5)>.12 && Math.abs(lat-.5)<.31 && green>.54;
          if(desert){r=151+green*25;g=132+green*20;b=82+green*13;}
          else {r=45+green*48;g=91+green*65;b=59+green*33;}
        } else {
          const coast=THREE.MathUtils.clamp((continent-.45)*8,0,1);
          r=15+coast*25;g=51+coast*56;b=105+coast*59;
        }
        const polar=Math.abs(lat-.5)>.44+(n1-.5)*.04;
        if(polar){r=193;g=218;b=225;}
        const clouds=sampleNoise(cloudFields[0],lon,lat)*.65+sampleNoise(cloudFields[1],lon,lat)*.35;
        const cloudAmount=THREE.MathUtils.clamp((clouds-.59)*3.5,0,.5);
        r=THREE.MathUtils.lerp(r,225,cloudAmount);g=THREE.MathUtils.lerp(g,238,cloudAmount);b=THREE.MathUtils.lerp(b,239,cloudAmount);
      } else if (planet.style === 'gas' || planet.style === 'ice') {
        const warp=(n0-.5)*6+(n1-.5)*2;
        const stripes=Math.sin(lat*(planet.id==='jupiter'?84:67)+warp)*.65+Math.sin(lat*149+warp*1.5)*.25;
        const contrast=planet.style==='ice'?11:29;
        r+=(stripes+(terrain-.5)*.6)*contrast;
        g+=(stripes+(terrain-.5)*.5)*contrast*.8;
        b+=(stripes+(terrain-.5)*.4)*contrast*.65;
        if(planet.id==='jupiter'){
          const dx=Math.min(Math.abs(lon-.365),1-Math.abs(lon-.365))/.045;
          const dy=(lat-.61)/.055;
          const spot=THREE.MathUtils.clamp(1-(dx*dx+dy*dy),0,1);
          r+=spot*43;g-=spot*25;b-=spot*27;
        }
      } else if (planet.style === 'cloud') {
        const sweep=Math.sin(lat*65+terrain*11)*10;
        r+=(terrain-.5)*48+sweep;g+=(terrain-.5)*38+sweep*.8;b+=(terrain-.5)*23+sweep*.5;
      } else if (planet.style === 'sun') {
        const plasma=Math.sin(lat*91+terrain*17)*11+(terrain-.5)*90;
        r=245+plasma*.15;g=146+plasma;b=51+plasma*.63;
      } else {
        const relief=(terrain-.5)*96+(n3-.5)*20;
        r+=relief;g+=relief*.8;b+=relief*.68;
        if(planet.id==='mars'&&Math.abs(lat-.5)>.445+(n1-.5)*.025){r=205;g=195;b=180;}
      }
      const p=(y*surface.width+x)*4;
      frame.data[p]=r;
      frame.data[p+1]=g;
      frame.data[p+2]=b;
      frame.data[p+3]=255;
    }
  }
  ctx.putImageData(frame,0,0);
  if(planet.id==='mars'){
    const x=surface.width*.127,y=surface.height*.40;
    const glow=ctx.createRadialGradient(x,y,3,x,y,39);
    glow.addColorStop(0,'rgba(218,167,128,.65)');
    glow.addColorStop(.55,'rgba(150,88,69,.28)');
    glow.addColorStop(1,'rgba(89,51,46,0)');
    ctx.fillStyle=glow;ctx.beginPath();ctx.ellipse(x,y,43,26,-.2,0,Math.PI*2);ctx.fill();
    ctx.strokeStyle='rgba(83,49,43,.3)';ctx.lineWidth=3;
    ctx.beginPath();ctx.ellipse(x,y,11,7,-.2,0,Math.PI*2);ctx.stroke();
  }
  if (planet.style==='rock') {
    for(let i=0;i<165;i++) {
      const x=hash(i,3,seed)*surface.width;
      const y=hash(i,8,seed)*surface.height;
      const size=1+hash(i,12,seed)*7;
      ctx.fillStyle='rgba(24,21,23,.1)';
      ctx.beginPath();ctx.ellipse(x,y,size,size*.67,0,0,Math.PI*2);ctx.fill();
      ctx.strokeStyle='rgba(239,207,174,.14)';ctx.lineWidth=1;
      ctx.beginPath();ctx.ellipse(x-1,y-1,size,size*.67,0,0,Math.PI*2);ctx.stroke();
    }
  }
  const texture = new THREE.CanvasTexture(surface);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = Math.min(renderer.capabilities.getMaxAnisotropy(),8);
  return texture;
}

function earthCloudTexture() {
  const surface=document.createElement('canvas');
  surface.width=768;surface.height=384;
  const ctx=surface.getContext('2d');
  const image=ctx.createImageData(surface.width,surface.height);
  const broad=noiseField(22,12,271);
  const fine=noiseField(88,44,283);
  for(let y=0;y<surface.height;y++)for(let x=0;x<surface.width;x++){
    const u=x/surface.width,v=y/surface.height;
    const cloud=sampleNoise(broad,u,v)*.7+sampleNoise(fine,u,v)*.3;
    const swirl=Math.sin(v*55+u*19+cloud*9)*.035;
    const alpha=THREE.MathUtils.clamp((cloud+swirl-.53)*4.5,0,.72);
    const p=(y*surface.width+x)*4;
    image.data[p]=239;image.data[p+1]=245;image.data[p+2]=247;
    image.data[p+3]=Math.round(alpha*255);
  }
  ctx.putImageData(image,0,0);
  const texture=new THREE.CanvasTexture(surface);
  texture.colorSpace=THREE.SRGBColorSpace;
  return texture;
}

function makeGlow(color, size, opacity) {
  const c=document.createElement('canvas');c.width=c.height=128;
  const cx=c.getContext('2d');
  const g=cx.createRadialGradient(64,64,6,64,64,64);
  g.addColorStop(0,`rgba(${color},${opacity})`);
  g.addColorStop(.25,`rgba(${color},${opacity*.42})`);
  g.addColorStop(1,`rgba(${color},0)`);
  cx.fillStyle=g;cx.fillRect(0,0,128,128);
  const sprite=new THREE.Sprite(new THREE.SpriteMaterial({map:new THREE.CanvasTexture(c),transparent:true,depthWrite:false,blending:THREE.AdditiveBlending}));
  sprite.scale.set(size,size,1);
  return sprite;
}

function makeOrbit(radius) {
  const points=[];
  for(let i=0;i<=192;i++) {
    const a=i/192*Math.PI*2;
    points.push(new THREE.Vector3(Math.cos(a)*radius,0,Math.sin(a)*radius));
  }
  const orbit=new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(points),new THREE.LineBasicMaterial({color:0xffffff,transparent:true,opacity:.11,depthWrite:false}));
  orbitGuides.push(orbit);
  scene.add(orbit);
}

function makeRings(parent, inner, outer) {
  const count=8;
  for(let i=0;i<count;i++) {
    const start=inner+(outer-inner)*i/count;
    const geometry=new THREE.RingGeometry(start,start+(outer-inner)/count*.76,128);
    const material=new THREE.MeshStandardMaterial({color:i%3===0?0x625b53:0x938b80,roughness:1,transparent:true,opacity:.18+(i%3)*.04,side:THREE.DoubleSide,depthWrite:false});
    applyRingShadow(material,parent.position,outer/1.75);
    const ring=new THREE.Mesh(geometry,material);
    ring.rotation.x=-Math.PI/2;
    parent.add(ring);
  }
}

function makeSaturnRings(parent,radius) {
  const inner=radius*1.24,gapInner=radius*1.73,gapOuter=radius*1.79,outer=radius*2.15;
  saturnRingPlane=new THREE.Group();
  saturnRingPlane.rotation.x=-Math.PI/2;
  parent.add(saturnRingPlane);
  for(const [from,to,count] of [[inner,gapInner,6],[gapOuter,outer,5]])for(let i=0;i<count;i++){
    const start=from+(to-from)*i/count;
    const end=start+(to-from)/count*.88;
    const opacity=.31+(i%3)*.07;
    const ringMaterial=new THREE.MeshStandardMaterial({color:i%3===0?0x9f8d71:0xd5c4a5,roughness:1,transparent:true,opacity,side:THREE.DoubleSide,depthWrite:false});
    applyRingShadow(ringMaterial,parent.position,radius);
    const ring=new THREE.Mesh(new THREE.RingGeometry(start,end,128),ringMaterial);
    ring.userData.baseOpacity=opacity;
    saturnRingPlane.add(ring);
    saturnRingBands.push(ring);
  }
  const gapTarget=new THREE.Mesh(new THREE.RingGeometry(gapInner,gapOuter,128),new THREE.MeshBasicMaterial({transparent:true,opacity:0,side:THREE.DoubleSide,depthWrite:false}));
  gapTarget.userData.landmarkId='cassini-division';
  saturnRingPlane.add(gapTarget);
  landmarkMeshes.push(gapTarget);
  const positions=new Float32Array(15000*3),colors=new Float32Array(15000*3);
  const palette=[new THREE.Color(0xe4ddd0),new THREE.Color(0xb9afa0),new THREE.Color(0xf0e8db)];
  for(let i=0;i<15000;i++){
    const band=hash(i,201)<.57?[inner,gapInner]:[gapOuter,outer];
    const r=Math.sqrt(THREE.MathUtils.lerp(band[0]**2,band[1]**2,hash(i,202)));
    const angle=hash(i,203)*Math.PI*2,offset=i*3;
    positions[offset]=Math.cos(angle)*r;
    positions[offset+1]=Math.sin(angle)*r;
    positions[offset+2]=(hash(i,204)-.5)*.45;
    const color=palette[i%palette.length];
    colors[offset]=color.r;colors[offset+1]=color.g;colors[offset+2]=color.b;
  }
  const particles=new THREE.BufferGeometry();
  particles.setAttribute('position',new THREE.BufferAttribute(positions,3));
  particles.setAttribute('color',new THREE.BufferAttribute(colors,3));
  const ringGrain=makeGlow('255,255,255',1,1);
  saturnRingDust=new THREE.Points(particles,new THREE.PointsMaterial({map:ringGrain.material.map,size:.18,sizeAttenuation:true,vertexColors:true,transparent:true,opacity:.48,depthWrite:false}));
  ringGrain.material.dispose();
  saturnRingPlane.add(saturnRingDust);
  saturnShardMesh=new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1,0),new THREE.MeshStandardMaterial({color:0xd7d0c0,roughness:1,flatShading:true}),260);
  saturnShardMesh.frustumCulled=false;
  saturnRingPlane.add(saturnShardMesh);
  for(let i=0;i<260;i++){
    const band=hash(i,211)<.57?[inner,gapInner]:[gapOuter,outer];
    saturnShards.push({id:10000+i,origin:'ring',angle:hash(i,212)*Math.PI*2,orbitRadius:THREE.MathUtils.lerp(band[0],band[1],hash(i,213)),height:(hash(i,214)-.5)*.7,size:.2+hash(i,215)*.95,radius:.2+hash(i,215)*.95+flightScale.clearance,position:new THREE.Vector3(),velocity:new THREE.Vector3(),driftVelocity:new THREE.Vector3(),driftOffset:new THREE.Vector3(),spin:new THREE.Vector3(),alive:true});
  }
}

const saturnShardDummy=new THREE.Object3D();
const saturnWorldInverse=new THREE.Matrix4();
let saturnEffectsDt=0;
let saturnEffectsReady=false;
function updateSaturnRings(elapsed,dt) {
  if(!saturnRingPlane)return;
  saturnEffectsDt+=dt;
  const detailed=previewTarget?.data.id==='saturn'||shipPosition.distanceToSquared(saturnRingPlane.parent.position)<120**2;
  if(saturnEffectsReady&&!detailed&&saturnEffectsDt<.1)return;
  dt=saturnEffectsDt;saturnEffectsDt=0;saturnEffectsReady=true;
  saturnRingPlane.updateWorldMatrix(true,false);
  saturnWorldInverse.copy(saturnRingPlane.matrixWorld).invert();
  saturnRingDust.rotation.z=elapsed*.004;
  const distance=shipPosition.distanceTo(saturnRingPlane.parent.position);
  const solidity=THREE.MathUtils.clamp((distance-105)/140,0,1);
  for(const band of saturnRingBands)band.material.opacity=band.userData.baseOpacity*(.08+.92*solidity);
  saturnShards.forEach((shard,index)=>{
    if(!shard.alive){saturnShardDummy.scale.setScalar(0);saturnShardDummy.updateMatrix();saturnShardMesh.setMatrixAt(index,saturnShardDummy.matrix);return;}
    const angle=shard.angle+elapsed*.015*(58/shard.orbitRadius)**1.5;
    saturnShardDummy.position.set(Math.cos(angle)*shard.orbitRadius,Math.sin(angle)*shard.orbitRadius,shard.height);
    shard.driftRotation??=new THREE.Vector3();
    shard.driftRotation.addScaledVector(shard.spin,dt);
    saturnShardDummy.rotation.set(elapsed*.03+index+shard.driftRotation.x,index*.4+elapsed*.02+shard.driftRotation.y,index*.17+shard.driftRotation.z);
    saturnShardDummy.scale.setScalar(shard.size);
    shard.previousPosition??=new THREE.Vector3();
    shard.previousPosition.copy(shard.position);
    shard.position.copy(saturnShardDummy.position);
    shard.position.applyMatrix4(saturnRingPlane.matrixWorld);
    shard.driftOffset.addScaledVector(shard.driftVelocity,dt);
    shard.position.add(shard.driftOffset);
    if(shard.initialized&&dt>0)shard.velocity.copy(shard.position).sub(shard.previousPosition).divideScalar(dt);
    else shard.previousPosition.copy(shard.position);
    shard.initialized=true;
    saturnShardDummy.position.copy(shard.position);
    saturnShardDummy.position.applyMatrix4(saturnWorldInverse);
    saturnShardDummy.updateMatrix();
    saturnShardMesh.setMatrixAt(index,saturnShardDummy.matrix);
  });
  saturnShardMesh.instanceMatrix.needsUpdate=true;
}

function fuselageGeometry() {
  const sections=[[-3.2,.035,.045],[-2.25,.34,.19],[-.9,.62,.34],[.3,.74,.42],[1.45,.61,.34],[2.05,.42,.25]];
  const sides=10;
  const positions=[];
  const indices=[];
  for(const [z,width,height] of sections)for(let side=0;side<sides;side++){
    const angle=side/sides*Math.PI*2;
    positions.push(Math.cos(angle)*width,Math.sin(angle)*height,z);
  }
  for(let row=0;row<sections.length-1;row++)for(let side=0;side<sides;side++){
    const a=row*sides+side,b=row*sides+(side+1)%sides;
    const c=(row+1)*sides+side,d=(row+1)*sides+(side+1)%sides;
    indices.push(a,b,c,b,d,c);
  }
  for(let side=1;side<sides-1;side++){
    indices.push(0,side+1,side);
    const base=(sections.length-1)*sides;
    indices.push(base,base+side,base+side+1);
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function wingGeometry(side) {
  const outline=[[.48,-.86],[2.8,.72],[2.53,1.35],[.52,1.65]];
  const positions=[];
  for(const y of [-.04,-.18])for(const [x,z] of outline)positions.push(side*x,y,z);
  const indices=[0,1,2,0,2,3,4,6,5,4,7,6];
  for(let i=0;i<4;i++){
    const j=(i+1)%4;
    indices.push(i,j,4+i,j,4+j,4+i);
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function deckPanel(points,y) {
  const geometry=new THREE.BufferGeometry();
  const positions=[];
  points.forEach(([x,z])=>positions.push(x,y,z));
  const indices=[];
  for(let i=1;i<points.length-1;i++)indices.push(0,i,i+1);
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function createShip() {
  const hull = new THREE.MeshStandardMaterial({color:0x8199a1,metalness:.62,roughness:.31,side:THREE.DoubleSide});
  const wingMaterial = new THREE.MeshStandardMaterial({color:0x294a58,metalness:.55,roughness:.39,side:THREE.DoubleSide});
  const deckMaterial = new THREE.MeshStandardMaterial({color:0x597984,metalness:.57,roughness:.35,side:THREE.DoubleSide});
  const darkMetal = new THREE.MeshStandardMaterial({color:0x183342,metalness:.5,roughness:.45});
  const glass = new THREE.MeshStandardMaterial({color:0x10384f,metalness:.58,roughness:.17,emissive:0x0a344a,emissiveIntensity:.4});
  const engineMaterial = new THREE.MeshBasicMaterial({color:0x6ddbd7});
  const accentMaterial = new THREE.MeshStandardMaterial({color:0xd9ddd1,metalness:.48,roughness:.4,side:THREE.DoubleSide});
  shipMesh = new THREE.Group();
  shipMesh.rotation.order='YXZ';
  shipMesh.add(new THREE.Mesh(fuselageGeometry(),hull));
  const canopy = new THREE.Mesh(new THREE.SphereGeometry(.54,18,12),glass);
  canopy.scale.set(1,.49,1.47);canopy.position.set(0,.39,-.63);shipMesh.add(canopy);
  const canopyBase=new THREE.Mesh(new THREE.BoxGeometry(1.06,.08,1.65),darkMetal);
  canopyBase.position.set(0,.36,-.62);shipMesh.add(canopyBase);
  const cockpitFrame=new THREE.Mesh(new THREE.TorusGeometry(.43,.022,6,28,Math.PI),darkMetal);
  cockpitFrame.rotation.x=Math.PI/2;cockpitFrame.position.set(0,.61,-.65);shipMesh.add(cockpitFrame);
  for(const side of [-1,1]) {
    shipMesh.add(new THREE.Mesh(wingGeometry(side),wingMaterial));
    shipMesh.add(new THREE.Mesh(deckPanel([[side*.72,-.49],[side*2.21,.47],[side*2.16,.78],[side*.7,.7]],-.025),deckMaterial));
    shipMesh.add(new THREE.Mesh(deckPanel([[side*.85,.83],[side*2.22,.91],[side*2.06,1.06],[side*.8,1.02]],-.02),darkMetal));
    shipMesh.add(new THREE.Mesh(deckPanel([[side*1.7,.35],[side*2.48,.83],[side*2.36,1.01],[side*1.62,.55]],-.012),accentMaterial));
    const wingMark=new THREE.Mesh(new THREE.BoxGeometry(.38,.018,.055),new THREE.MeshBasicMaterial({color:0x80e6e2}));
    wingMark.position.set(side*1.56,.005,.68);wingMark.rotation.y=side*.62;shipMesh.add(wingMark);
    const leadingEdge=new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(side*.48,-.015,-.86),new THREE.Vector3(side*2.8,-.015,.72)]),new THREE.LineBasicMaterial({color:0x8cb7bd,transparent:true,opacity:.75}));
    shipMesh.add(leadingEdge);
    const finGeometry=new THREE.BufferGeometry();
    finGeometry.setAttribute('position',new THREE.Float32BufferAttribute([side*.51,.22,.7,side*.51,1.12,1.55,side*.51,.22,1.73],3));
    finGeometry.computeVertexNormals();
    shipMesh.add(new THREE.Mesh(finGeometry,wingMaterial));
    const engine=new THREE.Mesh(new THREE.CylinderGeometry(.23,.27,.92,16),darkMetal);
    engine.rotation.x=Math.PI/2;engine.position.set(side*.45,-.1,1.7);shipMesh.add(engine);
    const nacelle=new THREE.Mesh(new THREE.CylinderGeometry(.32,.34,1.12,16),deckMaterial);
    nacelle.rotation.x=Math.PI/2;nacelle.position.set(side*.45,-.1,1.55);shipMesh.add(nacelle);
    const engineCowl=new THREE.Mesh(new THREE.CylinderGeometry(.35,.31,.22,16),accentMaterial);
    engineCowl.rotation.x=Math.PI/2;engineCowl.position.set(side*.45,-.1,1.17);shipMesh.add(engineCowl);
    const intake=new THREE.Mesh(new THREE.TorusGeometry(.3,.035,8,24),darkMetal);
    intake.position.set(side*.45,-.1,.99);shipMesh.add(intake);
    const engineRing=new THREE.Mesh(new THREE.TorusGeometry(.23,.04,8,24),engineMaterial);
    engineRing.position.set(side*.45,-.1,2.17);shipMesh.add(engineRing);
    const exhaust=new THREE.Mesh(new THREE.CircleGeometry(.19,16),engineMaterial);
    exhaust.position.set(side*.45,-.1,2.18);shipMesh.add(exhaust);
    const engineGlow=makeGlow('106,245,237',1.25,.55);
    engineGlow.position.set(side*.45,-.1,2.23);shipMesh.add(engineGlow);
    engineGlows.push(engineGlow);
    const plume=new THREE.Mesh(
      new THREE.ConeGeometry(.16,1.25,16,1,true),
      new THREE.MeshBasicMaterial({color:0x64dfff,transparent:true,opacity:0,depthWrite:false,side:THREE.DoubleSide,blending:THREE.AdditiveBlending})
    );
    plume.rotation.x=Math.PI/2;
    plume.position.set(side*.45,-.1,2.8);
    shipMesh.add(plume);
    boostPlumes.push(plume);
    const markerColor=side<0?0xff715e:0x8bf4cf;
    const marker=new THREE.Mesh(new THREE.SphereGeometry(.085,12,8),new THREE.MeshBasicMaterial({color:markerColor}));
    marker.position.set(side*2.67,.02,.92);shipMesh.add(marker);
    const markerGlow=makeGlow(side<0?'255,92,74':'93,245,190',.9,.65);
    markerGlow.position.copy(marker.position);shipMesh.add(markerGlow);
    const attitudeJet=makeGlow('180,225,235',.48,.5);
    attitudeJet.position.set(side*2.58,-.08,1.18);
    attitudeJet.material.opacity=0;
    shipMesh.add(attitudeJet);
    attitudeJets.push({sprite:attitudeJet,side});
  }
  const stripe=new THREE.Mesh(new THREE.BoxGeometry(.075,.03,1.5),new THREE.MeshBasicMaterial({color:0x8cf9ef}));
  stripe.position.set(0,.38,.85);shipMesh.add(stripe);
  for(const side of [-1,1]) {
    const nosePanel=new THREE.Mesh(deckPanel([[side*.12,-2.34],[side*.27,-1.94],[side*.38,-1.14],[side*.24,-1.28]],.19),deckMaterial);
    shipMesh.add(nosePanel);
  }
  // Light intensity and reach do not inherit the group’s visual scale.
  const hullLight=new THREE.PointLight(0xa3e9e8,18*flightScale.ship**2,9*flightScale.ship,2);
  hullLight.name='ship-hull-light';
  hullLight.position.set(0,.95,-.55);shipMesh.add(hullLight);
  for(const side of [-1,1]) {
    const headlamp=new THREE.Mesh(new THREE.SphereGeometry(.1,12,8),new THREE.MeshBasicMaterial({color:0xe1fbf3}));
    headlamp.position.set(side*.28,-.1,-2.48);shipMesh.add(headlamp);
    const lampGlow=makeGlow('216,255,243',1.1,.6);
    lampGlow.position.copy(headlamp.position);shipMesh.add(lampGlow);
  }
  shipMesh.scale.setScalar(flightScale.ship);
  scene.add(shipMesh);
}

function createStars() {
  const count=3000;
  const coords=new Float32Array(count*3);
  const colors=new Float32Array(count*3);
  for(let i=0;i<count;i++) {
    const z=hash(i,1)*2-1;
    const a=hash(i,2)*Math.PI*2;
    const radius=850+hash(i,3)*950;
    const k=Math.sqrt(1-z*z);
    coords[i*3]=Math.cos(a)*k*radius;
    coords[i*3+1]=z*radius;
    coords[i*3+2]=Math.sin(a)*k*radius;
    const tint=hash(i,4);
    colors[i*3]=tint>.82?1:.57+tint*.35;
    colors[i*3+1]=tint>.82?.73:.72+tint*.2;
    colors[i*3+2]=1;
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.BufferAttribute(coords,3));
  geometry.setAttribute('color',new THREE.BufferAttribute(colors,3));
  const material=new THREE.PointsMaterial({size:1.8,vertexColors:true,sizeAttenuation:false,transparent:true,opacity:.9,depthWrite:false});
  scene.add(new THREE.Points(geometry,material));
  const titleStars=new THREE.Points(geometry,new THREE.PointsMaterial({size:1.25,vertexColors:true,sizeAttenuation:false,transparent:true,opacity:.56,depthWrite:false}));
  titleStars.layers.set(titleLayer);
  scene.add(titleStars);
}

async function createAsteroidBelt() {
  const variants=3;
  const countPerVariant=100;
  const dummy=new THREE.Object3D();
  const palette=[new THREE.Color(0x8b8176),new THREE.Color(0x6f7675),new THREE.Color(0xa0927e)];
  for(let variant=0;variant<variants;variant++) {
    const geometry=new THREE.DodecahedronGeometry(1,1);
    const positions=geometry.getAttribute('position');
    for(let vertex=0;vertex<positions.count;vertex++) {
      const x=positions.getX(vertex),y=positions.getY(vertex),z=positions.getZ(vertex);
      const roughness=.78+hash(Math.round(x*100),Math.round(y*100+z*100),variant+41)*.38;
      positions.setXYZ(vertex,x*roughness,y*roughness,z*roughness);
    }
    geometry.computeVertexNormals();
    const texture=await surfaceTexture({...moonData,seed:50+variant,base:[133,126,115]});
    setLoadingProgress(18*(variant+1)/variants);
    const material=new THREE.MeshStandardMaterial({map:texture,bumpMap:texture,bumpScale:.12,color:0xffffff,roughness:1,metalness:0,flatShading:true});
    const mesh=new THREE.InstancedMesh(geometry,material,countPerVariant);
    mesh.frustumCulled=false;
    const rocks=[];
    for(let i=0;i<countPerVariant;i++) {
      const index=variant*countPerVariant+i;
      const angle=hash(index,51)*Math.PI*2;
      const radius=(94+hash(index,52)*10)*worldScale;
      const altitude=(hash(index,53)-.5)*17;
      const size=index%9===0?2.1+hash(index,54)*1.7:.35+hash(index,54)*1.1;
      dummy.position.set(Math.cos(angle)*radius,altitude,Math.sin(angle)*radius);
      dummy.rotation.set(hash(index,55)*Math.PI,hash(index,56)*Math.PI*2,hash(index,57)*Math.PI);
      dummy.scale.set(size*(.75+hash(index,58)*.55),size*(.65+hash(index,59)*.6),size*(.72+hash(index,60)*.5));
      dummy.updateMatrix();
      mesh.setMatrixAt(i,dummy.matrix);
      mesh.setColorAt(i,palette[(index+variant)%palette.length]);
      const rock={
        id:index,
        position:dummy.position.clone(),
        rotation:dummy.rotation.clone(),
        scale:dummy.scale.clone(),
        spin:new THREE.Vector3((hash(index,61)-.5)*.09,(hash(index,62)-.5)*.12,(hash(index,63)-.5)*.08),
        velocity:new THREE.Vector3(),
        radius:Math.max(dummy.scale.x,dummy.scale.y,dummy.scale.z)*1.16+flightScale.clearance,
        size,
        alive:true,
      };
      rocks.push(rock);
      asteroidRocks.push(rock);
      if(index%9===0)asteroidObstacles.push(rock);
    }
    mesh.instanceMatrix.needsUpdate=true;
    mesh.instanceColor.needsUpdate=true;
    scene.add(mesh);
    asteroidFields.push({mesh,rocks});
  }
  asteroidFragmentMesh=new THREE.InstancedMesh(
    new THREE.DodecahedronGeometry(1,0),
    new THREE.MeshStandardMaterial({color:0xffffff,roughness:1,flatShading:true}),
    192,
  );
  asteroidFragmentMesh.count=0;
  asteroidFragmentMesh.frustumCulled=false;
  scene.add(asteroidFragmentMesh);
  const dustGeometry=new THREE.BufferGeometry();
  dustGeometry.setAttribute('position',new THREE.BufferAttribute(new Float32Array(160*3),3));
  dustGeometry.setAttribute('color',new THREE.BufferAttribute(new Float32Array(160*3),3));
  dustGeometry.setDrawRange(0,0);
  const dustGlow=makeGlow('255,255,255',1,.65);
  impactDustMesh=new THREE.Points(dustGeometry,new THREE.PointsMaterial({map:dustGlow.material.map,vertexColors:true,size:.7,transparent:true,opacity:.35,depthWrite:false}));
  dustGlow.material.dispose();
  impactDustMesh.frustumCulled=false;
  scene.add(impactDustMesh);
}

const asteroidDummy=new THREE.Object3D();
function updateAsteroids(dt) {
  for(const {mesh,rocks} of asteroidFields) {
    rocks.forEach((rock,index)=>{
      if(!rock.alive){asteroidDummy.scale.setScalar(0);asteroidDummy.updateMatrix();mesh.setMatrixAt(index,asteroidDummy.matrix);return;}
      rock.previousPosition??=rock.position.clone();
      rock.previousPosition.copy(rock.position);
      rock.position.addScaledVector(rock.velocity,dt);
      if(!reducedMotion.matches){
        rock.rotation.x+=rock.spin.x*dt;
        rock.rotation.y+=rock.spin.y*dt;
        rock.rotation.z+=rock.spin.z*dt;
      }
      asteroidDummy.position.copy(rock.position);
      asteroidDummy.rotation.copy(rock.rotation);
      asteroidDummy.scale.copy(rock.scale);
      asteroidDummy.updateMatrix();
      mesh.setMatrixAt(index,asteroidDummy.matrix);
    });
    mesh.instanceMatrix.needsUpdate=true;
  }
  for(let index=asteroidFragments.length-1;index>=0;index--){
    const fragment=asteroidFragments[index];
    fragment.life-=dt;
    if(fragment.life<=0){asteroidFragments.splice(index,1);continue;}
    fragment.position.addScaledVector(fragment.velocity,dt);
    fragment.rotation.addScaledVector(fragment.spin,dt);
  }
  asteroidFragments.forEach((fragment,index)=>{
    asteroidDummy.position.copy(fragment.position);
    asteroidDummy.rotation.set(fragment.rotation.x,fragment.rotation.y,fragment.rotation.z);
    asteroidDummy.scale.setScalar(fragment.size*Math.min(1,fragment.life/.5));
    asteroidDummy.updateMatrix();
    asteroidFragmentMesh.setMatrixAt(index,asteroidDummy.matrix);
    asteroidFragmentMesh.setColorAt(index,fragment.color);
  });
  asteroidFragmentMesh.count=asteroidFragments.length;
  asteroidFragmentMesh.instanceMatrix.needsUpdate=true;
  if(asteroidFragmentMesh.instanceColor)asteroidFragmentMesh.instanceColor.needsUpdate=true;
  const dustPositions=impactDustMesh.geometry.attributes.position;
  const dustColors=impactDustMesh.geometry.attributes.color;
  for(let i=impactDust.length-1;i>=0;i--){
    const dust=impactDust[i];
    dust.life-=dt;
    if(dust.life<=0){impactDust.splice(i,1);continue;}
    dust.position.addScaledVector(dust.velocity,dt);
  }
  impactDust.forEach((dust,i)=>{
    dustPositions.setXYZ(i,dust.position.x,dust.position.y,dust.position.z);
    const fade=Math.min(1,dust.life/.8);
    dustColors.setXYZ(i,dust.color.r*fade,dust.color.g*fade,dust.color.b*fade);
  });
  dustPositions.needsUpdate=true;dustColors.needsUpdate=true;
  impactDustMesh.geometry.setDrawRange(0,impactDust.length);
}

function breakAsteroid(rock,impactSpeed) {
  rock.alive=false;
  for(let piece=0;piece<8;piece++) {
    const pair=Math.floor(piece/2);
    const azimuth=hash(rock.id,pair+72)*Math.PI*2;
    const rise=hash(rock.id,pair+84)*2-1;
    const spread=Math.sqrt(1-rise*rise);
    const outward=new THREE.Vector3(Math.cos(azimuth)*spread,rise,Math.sin(azimuth)*spread);
    if(piece%2)outward.negate();
    asteroidFragments.push({
      position:rock.position.clone(),
      velocity:outward.multiplyScalar(.5+impactSpeed*.075).add(rock.velocity),
      rotation:new THREE.Vector3(),
      spin:new THREE.Vector3((hash(rock.id,piece+96)-.5)*3,(hash(rock.id,piece+108)-.5)*3,(hash(rock.id,piece+120)-.5)*3),
      size:rock.size*.5,
      color:new THREE.Color(rock.origin==='ring'?0xd2dce0:0x9a9083),
      life:4+hash(rock.id,piece+144)*3,
    });
  }
  if(asteroidFragments.length>192)asteroidFragments.splice(0,asteroidFragments.length-192);
}

function hitAsteroid(rock,contact,dt) {
  const {normal}=contact;
  const impact=resolveRockImpact(velocity,rock.velocity,normal,rock.size,rock.origin==='ring');
  if(impact.speed<.05)return false;
  if(rock.driftVelocity)rock.driftVelocity.add(impact.rockVelocity.clone().sub(rock.velocity));
  rock.velocity.copy(impact.rockVelocity);
  velocity.copy(impact.shipVelocity);
  rock.spin.add(new THREE.Vector3(normal.z,-normal.x,normal.y).multiplyScalar(Math.min(impact.impulse/impact.rockMass*.015,.6)));
  if(impact.broken)breakAsteroid(rock,impact.speed);
  shipPosition.copy(contact.point).addScaledVector(normal,.03);
  // Spend the remaining frame moving after contact; a broken pebble must not
  // snap the ship backwards to the outside of its former collision sphere.
  shipPosition.addScaledVector(velocity,dt*(1-contact.fraction));
  if(!impact.broken&&shipPosition.distanceToSquared(rock.position)<rock.radius**2){
    shipPosition.copy(rock.position).addScaledVector(normal,rock.radius+.03);
  }
  const pan=-normal.dot(new THREE.Vector3(Math.cos(yaw),0,-Math.sin(yaw)));
  shipAudio.asteroidImpact(impact.broken,impact.speed,rock.size,pan,impact.severity);
  logAsteroidEncounter(rock,impact.broken,impact.speed);
  impactShake=Math.max(impactShake,impact.severity);impactShakeAge=0;
  impactFeedbackUntil=clock.elapsedTime+1.8;
  impactFeedbackText=impact.broken?'ROCK FRACTURED':impact.speed<8?'GENTLE CONTACT':'HULL IMPACT';
  if(impact.broken){
    for(let i=0;i<24;i++){
      const spread=new THREE.Vector3(hash(i,rock.id)-.5,hash(i,rock.id+1)-.5,hash(i,rock.id+2)-.5).normalize();
      impactDust.push({position:rock.position.clone(),velocity:rock.velocity.clone().addScaledVector(spread,1+impact.speed*.08),life:1.5+hash(i,91),color:new THREE.Color(rock.origin==='ring'?0xc3d8e0:0x8e8270)});
    }
    if(impactDust.length>160)impactDust.splice(0,impactDust.length-160);
  }
  if(autopilotTarget){autopilotWaypoint=null;autopilotWaypointExit=null;autopilotProgress?.contact();}
  return true;
}

function updateImpactCamera(dt) {
  impactShakeAge+=dt;
  impactShake*=Math.exp(-7*dt);
  if(reducedMotion.matches||introActive||introDive||previewTarget||impactShake<.002)return;
  const envelope=impactShake*Math.exp(-impactShakeAge*2);
  camera.translateX(Math.sin(impactShakeAge*43)*envelope*.12);
  camera.translateY(Math.sin(impactShakeAge*31)*envelope*.08);
  camera.rotateZ(Math.sin(impactShakeAge*37)*envelope*.009);
}

function logAsteroidEncounter(rock,broken,speed) {
  if(introActive||speed<2||clock.elapsedTime-(rock.lastLoggedImpactAt??-Infinity)<1.2)return;
  rock.lastLoggedImpactAt=clock.elapsedTime;
  recordLog('impact',null,{broken,speed:Math.round(speed),source:rock.origin||'belt'});
}

function updateIdleShip(elapsed,dt) {
  const idle=!introActive&&!introDive&&!returningToIntro&&!previewTarget&&!autopilotTarget&&velocity.lengthSq()<.04&&keys.size===0;
  idleMotion=THREE.MathUtils.damp(idleMotion,idle&&!reducedMotion.matches?1:0,2.3,dt);
  const cycle=Math.floor(elapsed/6);
  const phase=elapsed-cycle*6;
  const pulseAt=1+hash(cycle,65)*3;
  const pulse=Math.exp(-(((phase-pulseAt)/.16)**2))*idleMotion;
  const activeSide=hash(cycle,66)>.5?1:-1;
  if(idleMotion>.001){
    const idleRoll=(Math.sin(elapsed*.58)*.012+Math.sin(elapsed*.23)*.006+activeSide*pulse*.004)*idleMotion;
    const idlePitch=Math.sin(elapsed*.43+.7)*.006*idleMotion;
    shipMesh.rotation.z+=idleRoll;
    shipMesh.rotation.x+=idlePitch;
    if(cameraMode==='first-person'&&!previewTarget){
      camera.rotateZ(idleRoll*.4);
      camera.rotateX(idlePitch*.4);
    }
  }
  attitudeJets.forEach(({sprite,side})=>{
    sprite.material.opacity=side===activeSide?pulse*.65:0;
  });
}

async function createSolarSystem() {
  createStars();
  const ambient=new THREE.AmbientLight(0xb5d0e8,.09);
  const titleAmbient=new THREE.AmbientLight(0xd0dbed,.16);
  titleAmbient.layers.set(titleLayer);
  scene.add(ambient,titleAmbient);
  // Distances are compressed for play: preserve readable sunlight throughout
  // the system while keeping a single correct light direction and terminator.
  const sunlight=new THREE.PointLight(0xfff4e8,3.4,0,0);
  sunlight.layers.enable(titleLayer);
  sunlight.position.set(0,0,0);scene.add(sunlight);
  sunMesh=new THREE.Mesh(new THREE.SphereGeometry(sunRadius,64,40),new THREE.MeshBasicMaterial({toneMapped:false}));
  sunMesh.userData.id='sun';sunMesh.userData.name='Sun';sunMesh.userData.radius=sunRadius;
  applyPlanetSurface(sunMesh,'sun',image=>updatePlanetSurface('sun',image),()=>surfaceTexture(sunData));
  scene.add(sunMesh);clickableMeshes.push(sunMesh);
  scene.add(makeGlow('255,151,59',175,.4));
  scene.add(makeGlow('255,207,112',90,.48));
  const asteroidPositions=[];
  for(let i=0;i<650;i++) {
    const angle=hash(i,5)*Math.PI*2;
    const radius=(94+hash(i,6)*10)*worldScale;
    asteroidPositions.push(Math.cos(angle)*radius,(hash(i,7)-.5)*3,Math.sin(angle)*radius);
  }
  const asteroidGeo=new THREE.BufferGeometry();asteroidGeo.setAttribute('position',new THREE.Float32BufferAttribute(asteroidPositions,3));
  scene.add(new THREE.Points(asteroidGeo,new THREE.PointsMaterial({color:0x8b958f,size:.4,transparent:true,opacity:.6})));
  await createAsteroidBelt();
  planets.forEach((planet)=>{
    makeOrbit(planet.orbit*worldScale);
    const group=new THREE.Group();
    const mesh=new THREE.Mesh(new THREE.SphereGeometry(planet.radius,80,56),new THREE.MeshStandardMaterial({roughness:planet.id==='earth'?.72:1,metalness:0}));
    applyPlanetSurface(mesh,planet.id,image=>updatePlanetSurface(planet.id,image),()=>surfaceTexture(planet));
    const axialTilt={mercury:.0006,venus:3.096,earth:.409,mars:.439,jupiter:.055,saturn:.466,uranus:1.706,neptune:.494}[planet.id];
    if(['saturn','uranus'].includes(planet.id))group.rotation.z=axialTilt;
    else mesh.rotation.z=axialTilt;
    mesh.userData.name=planet.name;
    mesh.userData.id=planet.id;
    mesh.userData.radius=planet.radius;
    group.add(mesh);
    let clouds=null;
    if(planet.id==='earth') {
      clouds=new THREE.Mesh(new THREE.SphereGeometry(planet.radius*1.018,80,56),new THREE.MeshStandardMaterial({transparent:true,depthWrite:false,roughness:1,opacity:.86}));
      clouds.rotation.z=axialTilt;
      group.add(clouds);
      loadPlanetTexture('earth_clouds',texture=>{
        clouds.material.alphaMap=texture;
        clouds.material.needsUpdate=true;
      },{data:true,onError:()=>{
        clouds.material.map=earthCloudTexture();
        clouds.material.needsUpdate=true;
      }});
      applyEarthNightLights(mesh);
      const titleAtmosphere=createAtmosphere(planet.radius,0xffcf9b,.72,true);
      titleAtmosphere.layers.set(titleLayer);
      group.add(createAtmosphere(planet.radius,0x6cbdff,.7),titleAtmosphere);
      for(const layer of [mesh,clouds])layer.layers.enable(titleLayer);
      const lunarOrbit=new THREE.Mesh(new THREE.RingGeometry(moonOrbitRadius-.02,moonOrbitRadius+.02,128),new THREE.MeshBasicMaterial({color:0x76909b,transparent:true,opacity:.24,side:THREE.DoubleSide,depthWrite:false}));
      lunarOrbit.rotation.x=-Math.PI/2;group.add(lunarOrbit);
    }
    if(planet.id==='saturn') makeSaturnRings(group,planet.radius);
    if(planet.id==='uranus') makeRings(group,planet.radius*1.35,planet.radius*1.75);
    if(['venus','jupiter','saturn','uranus','neptune'].includes(planet.id))group.add(createAtmosphere(planet.radius,planet.color,.28));
    if(planet.id==='mars')group.add(createAtmosphere(planet.radius,0xd99670,.12));
    group.position.set(Math.cos(planet.angle)*planet.orbit*worldScale,0,Math.sin(planet.angle)*planet.orbit*worldScale);
    scene.add(group);
    bodies.push({data:planet,group,mesh,clouds});
    clickableMeshes.push(mesh);
    if(planet.id==='earth') {
      const moonGroup=new THREE.Group();
      const moonMesh=new THREE.Mesh(new THREE.SphereGeometry(moonData.radius,40,28),new THREE.MeshStandardMaterial({roughness:1}));
      applyPlanetSurface(moonMesh,'moon',image=>updatePlanetSurface('moon',image),()=>surfaceTexture(moonData));
      moonMesh.userData.name='Moon';moonMesh.userData.id='moon';moonMesh.userData.radius=moonData.radius;
      moonGroup.add(moonMesh);
      moonGroup.position.copy(group.position).add(new THREE.Vector3(moonOrbitRadius,0,0));
      scene.add(moonGroup);
      moonBody={data:moonData,group:moonGroup,mesh:moonMesh};
      bodies.push(moonBody);
      clickableMeshes.push(moonMesh);
    }
  });
  const cometGroup=new THREE.Group();
  const cometSurface=await surfaceTexture(cometData);
  setLoadingProgress(24);
  planetSurfaces.set('comet',cometSurface.image);
  const nucleusGeometry=new THREE.IcosahedronGeometry(cometData.radius,2);
  const vertices=nucleusGeometry.getAttribute('position');
  for(let i=0;i<vertices.count;i++){
    const x=vertices.getX(i),y=vertices.getY(i),z=vertices.getZ(i);
    const relief=1+.14*Math.sin(x*2.7+y*1.9+z*.8)*Math.cos(z*2.2-x*1.3);
    vertices.setXYZ(i,x*relief,y*relief,z*relief);
  }
  nucleusGeometry.computeVertexNormals();
  const nucleus=new THREE.Mesh(nucleusGeometry,new THREE.MeshStandardMaterial({map:cometSurface,bumpMap:cometSurface,bumpScale:.13,roughness:1}));
  cometGroup.add(nucleus);
  cometComa=makeGlow('175,222,255',21,.65);
  cometGroup.add(cometComa);
  const hit=new THREE.Mesh(new THREE.SphereGeometry(10,16,12),new THREE.MeshBasicMaterial({transparent:true,opacity:0,depthWrite:false}));
  hit.userData={id:'comet',name:'Comet',radius:cometData.radius};
  cometGroup.add(hit);clickableMeshes.push(hit);
  const tailGeometry=new THREE.BufferGeometry();
  cometTailPositions=new Float32Array(cometTailCount*3);
  cometTailColors=new Float32Array(cometTailCount*3);
  tailGeometry.setAttribute('position',new THREE.BufferAttribute(cometTailPositions,3));
  tailGeometry.setAttribute('color',new THREE.BufferAttribute(cometTailColors,3));
  tailGeometry.attributes.position.setUsage(THREE.DynamicDrawUsage);
  tailGeometry.attributes.color.setUsage(THREE.DynamicDrawUsage);
  const tailGlow=makeGlow('255,255,255',1,1);
  cometTail=new THREE.Points(tailGeometry,new THREE.PointsMaterial({map:tailGlow.material.map,vertexColors:true,size:6,sizeAttenuation:true,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending}));
  tailGlow.material.dispose();
  cometGroup.add(cometTail);
  scene.add(cometGroup);
  cometBody={data:cometData,group:cometGroup,mesh:nucleus};
  bodies.push(cometBody);
  updateComet(0);
}

let cometTailDt=0;
let cometTailReady=false;
const cometOrbitalVelocity=new THREE.Vector3();
function updateComet(dt) {
  if(!cometBody)return;
  cometElapsed+=dt;
  const orbit=cometPosition(cometElapsed);
  cometBody.group.position.set(orbit.x,orbit.y,orbit.z);
  cometBody.mesh.rotation.y+=dt*.16;
  cometComa.material.opacity=.5+orbit.activity*.3;
  cometComa.scale.setScalar(21+orbit.activity*22);
  cometTailDt+=dt;
  const detailed=previewTarget?.data.id==='comet'||shipPosition.distanceToSquared(cometBody.group.position)<400**2;
  if(cometTailReady&&!detailed&&cometTailDt<.1)return;
  cometTailDt=0;cometTailReady=true;
  const earlier=cometPosition(cometElapsed-.1),later=cometPosition(cometElapsed+.1);
  const orbitalVelocity=cometOrbitalVelocity.set(later.x-earlier.x,later.y-earlier.y,later.z-earlier.z);
  const shape=writeCometTail(cometTailPositions,cometTailColors,reducedMotion.matches?0:cometElapsed,orbit.activity,cometBody.group.position,orbitalVelocity);
  cometTail.material.opacity=shape.opacity;
  cometTail.geometry.attributes.position.needsUpdate=true;
  cometTail.geometry.attributes.color.needsUpdate=true;
  cometTail.geometry.computeBoundingSphere();
}

function lookAtPoint(point) {
  direction.copy(point).sub(shipPosition).normalize();
  yaw=Math.atan2(-direction.x,-direction.z);
  pitch=Math.asin(THREE.MathUtils.clamp(direction.y,-1,1));
  targetYaw=yaw;
  targetPitch=pitch;
}

function setupUpdates() {
  const dialog=document.getElementById('updatesDialog');
  const entries=document.getElementById('updatesEntries');
  const viewMore=document.getElementById('updatesViewMore');
  const dateFormat=new Intl.DateTimeFormat('en',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'});

  function render(expanded) {
    const updates=expanded?gameUpdates:gameUpdates.slice(0,2);
    const articles=updates.map(update=>{
      const article=document.createElement('article');
      const time=document.createElement('time');
      time.dateTime=update.date;
      time.textContent=dateFormat.format(new Date(update.date+'T00:00:00Z'));
      const heading=document.createElement('h3');
      heading.textContent=update.title;
      article.append(time,heading);
      if(expanded){
        const list=document.createElement('ul');
        for(const note of update.notes){
          const item=document.createElement('li');
          item.textContent=note;
          list.append(item);
        }
        article.append(list);
      }else{
        const summary=document.createElement('p');
        summary.textContent=update.summary;
        article.append(summary);
      }
      return article;
    });
    entries.replaceChildren(...articles);
    viewMore.setAttribute('aria-expanded',String(expanded));
    viewMore.textContent=expanded?'View less':'View more';
  }

  render(false);
  viewMore.addEventListener('click',()=>{
    const expanded=viewMore.getAttribute('aria-expanded')==='false';
    render(expanded);
    if(expanded){
      const heading=entries.querySelector('h3');
      heading.tabIndex=-1;
      heading.focus({preventScroll:true});
      dialog.scrollTop=0;
    }
  });
  dialog.addEventListener('close',()=>{
    if(viewMore.getAttribute('aria-expanded')==='true')render(false);
  });
}

function setupIntroDialog(dialogId,triggerId) {
  const dialog=document.getElementById(dialogId);
  const trigger=document.getElementById(triggerId);
  const closeButton=dialog.querySelector('.intro-dialog-close');
  trigger.addEventListener('click',()=>{
    dialog.showModal();
    dialog.scrollTop=0;
    closeButton.focus();
  });
  closeButton.addEventListener('click',()=>dialog.close());
  keepDialogFocus(dialog);
  dialog.addEventListener('click',event=>{const bounds=dialog.getBoundingClientRect();if(event.target===dialog&&(event.clientX<bounds.left||event.clientX>bounds.right||event.clientY<bounds.top||event.clientY>bounds.bottom))dialog.close();});
}

function keepDialogFocus(dialog) {
  dialog.addEventListener('keydown',event=>{
    if(event.key!=='Tab')return;
    const controls=[...dialog.querySelectorAll('button, a[href], input, select, textarea, [tabindex]:not([tabindex="-1"])')]
      .filter(element=>!element.matches(':disabled')&&element.getClientRects().length);
    const first=controls[0],last=controls.at(-1);
    if(event.shiftKey&&(document.activeElement===first||document.activeElement===dialog)){event.preventDefault();last?.focus();}
    else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}
  });
}

function setupStart() {
  const earth=bodies.find(b=>b.data.id==='earth');
  shipPosition.copy(earth.group.position).add(new THREE.Vector3(10,orbitalSafeHeight(moonData.radius,flightScale.clearance),18));
  lookAtPoint(earth.group.position);
  updateCamera(0,true);
  camera.fov=52;
  camera.updateProjectionMatrix();
}

function updateIntroFlight() {
  const earth=bodies.find(body=>body.data.id==='earth');
  const width=canvas.clientWidth,height=canvas.clientHeight;
  if(!width||!height)return;
  const elapsed=reducedMotion.matches?0:clock.elapsedTime;
  const size=Math.min(height*.82,width*.59);
  const focal=height/(2*Math.tan(THREE.MathUtils.degToRad(titleCamera.fov)/2));
  const distance=earth.data.radius/Math.sin(Math.atan(size/(2*focal)));
  titleRadial.copy(earth.group.position).normalize().applyAxisAngle(worldUp,1.48);
  titleRadial.y=.19;
  titleRadial.normalize();
  titleRight.crossVectors(worldUp,titleRadial).normalize();
  titleCamera.position.copy(earth.group.position).addScaledVector(titleRadial,distance);
  titleCamera.lookAt(earth.group.position);
  titleCamera.setViewOffset(width,height,-width*.245,height*.02,width,height);
  titleShipOffset.copy(titleRadial).multiplyScalar(23).addScaledVector(titleRight,-9+Math.sin(elapsed*.2)*.9);
  titleShipOffset.y=orbitalSafeHeight(moonData.radius,flightScale.clearance)+.6+Math.sin(elapsed*.38)*.35;
  shipMesh.position.copy(earth.group.position).add(titleShipOffset);
  shipMesh.rotation.set(.15,Math.atan2(titleRadial.x,titleRadial.z)-1.05,.32+Math.sin(elapsed*.28)*.06,'YXZ');
  shipMesh.visible=true;
}

function startGame(discoveryStart=false) {
  if(!introActive||discoveryLaunchPending)return;
  const overlay=document.querySelector('#introOverlay');
  if(discoveryStart){
    discoveryLaunchPending=true;
    overlay.inert=true;
    const curtain=document.querySelector('#sceneCurtain');
    curtain.classList.add('covered');
    introHideTimer=window.setTimeout(()=>{
      introHideTimer=null;
      shipPosition.copy(discoveryStartPosition);
      yaw=targetYaw=0;
      pitch=targetPitch=bank=0;
      velocity.set(0,0,0);
      boostAmount=0;
      discoveryDrift=!reducedMotion.matches;
      cameraMode='chase';
      introActive=false;
      discoveryLaunchPending=false;
      introDive=false;
      launchTransition=null;
      cameraTransition=null;
      keys.clear();
      try{sessionStorage.setItem('odyssey-flight-active','yes');}catch{}
      overlay.hidden=true;
      canvas.tabIndex=0;
      document.querySelector('#app').classList.remove('intro-mode','launching');
      updateCamera(0,true);
      saveFlightState();
      shipAudio.start();
      requestAnimationFrame(()=>requestAnimationFrame(()=>{
        curtain.classList.remove('covered');
        canvas.focus({preventScroll:true});
      }));
    },reducedMotion.matches?80:250);
    return;
  }
  discoveryDrift=false;
  cameraTransition=null;
  cameraMode='chase';
  document.querySelector('#app').classList.add('camera-chase');
  document.querySelectorAll('[data-camera]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.camera==='chase')));
  shipPosition.copy(shipMesh.position);
  // Read the displayed orientation in the flight controller's axis order.
  // XYZ Euler components can turn a gentle intro tilt into a near-180° roll.
  shipRotation.setFromQuaternion(shipMesh.quaternion,'YXZ');
  yaw=targetYaw=shipRotation.y;
  pitch=targetPitch=shipRotation.x;
  bank=shipRotation.z;
  introDive=!reducedMotion.matches;
  if(introDive){
    camera.position.copy(titleCamera.position);
    camera.quaternion.copy(titleCamera.quaternion);
    camera.fov=titleCamera.fov;
    camera.updateProjectionMatrix();
    launchTransition={
      startOffset:camera.position.clone().sub(shipPosition),
      startFocus:camera.position.clone().addScaledVector(camera.getWorldDirection(new THREE.Vector3()),camera.position.distanceTo(shipPosition)),
      startFov:camera.fov,
      viewX:titleCamera.view.offsetX/titleCamera.view.fullWidth,
      viewY:titleCamera.view.offsetY/titleCamera.view.fullHeight,
      elapsed:0,
      duration:1.9,
    };
  }
  introActive=false;
  try{sessionStorage.setItem('odyssey-flight-active','yes');}catch{}
  saveFlightState();
  keys.clear();
  shipAudio.start();
  document.querySelector('#app').classList.remove('intro-mode');
  document.querySelector('#app').classList.toggle('launching',introDive);
  overlay.classList.add('leaving');
  overlay.inert=true;
  canvas.tabIndex=0;
  updateCamera(0,reducedMotion.matches);
  introHideTimer=window.setTimeout(()=>{overlay.hidden=true;canvas.focus({preventScroll:true});introHideTimer=null;},reducedMotion.matches?0:850);
}

function returnToIntro() {
  if(returningToIntro)return;
  if(cabinActive)closeShipCabin();
  if(earthSurface?.active)earthSurface.close();

  flybyTracker.clear();
  suppressedFlybyWorlds.clear();
  endUnlockCinematic(true);
  saveFlightState();
  returningToIntro=true;
  keys.clear();
  const curtain=document.querySelector('#sceneCurtain');
  curtain.classList.add('covered');
  window.setTimeout(()=>{
    try{sessionStorage.removeItem('odyssey-flight-active');sessionStorage.removeItem('odyssey-flight-state');}catch{}
    if(introHideTimer!==null){window.clearTimeout(introHideTimer);introHideTimer=null;}
    document.querySelector('#exitOverlay').hidden=true;
    document.querySelector('#settingsOverlay').hidden=true;
    document.querySelector('#helpOverlay').hidden=true;
    document.querySelector('#logOverlay').hidden=true;
    document.querySelector('#voyageOverlay').hidden=true;
    document.querySelector('#photoViewer').hidden=true;
    document.querySelector('#photoFeedback').hidden=true;
    photoPending=false;
    const app=document.querySelector('#app');
    app.classList.remove('destination-preview','autopilot-active','launching');
    app.classList.add('intro-mode','camera-chase');
    const overlay=document.querySelector('#introOverlay');
    overlay.classList.remove('leaving');
    overlay.hidden=false;
    overlay.inert=false;
    canvas.tabIndex=-1;
    introActive=true;
    introDive=false;
    discoveryLaunchPending=false;
    discoveryDrift=false;
    cameraTransition=null;
    launchTransition=null;
    previewTarget=null;
    document.querySelector('#returnToShip').hidden=true;
    previewOrbitAngle=previewOrbitTargetAngle=0;
    arrivalPreview=false;
    parkedTarget=null;
    autopilotTarget=null;
    earthApproachReady=false;earthApproachDistance=0;visitApproaches.clear();
    autopilotWaypoint=null;autopilotWaypointExit=null;
    autopilotProgress=null;
    autopilotRecoveryTime=0;
    autopilotMessage='Manual flight';
    velocity.set(0,0,0);
    boostAmount=0;
    bank=0;
    cameraMode='chase';
    document.querySelectorAll('[data-camera]').forEach(button=>button.setAttribute('aria-pressed',button.dataset.camera==='chase'?'true':'false'));
    setDiscoveryOpen(false);
    setGuideHidden(true);
    selectPlanet('earth');
    updateDiscoveryChoice();
    showIntroModes(false,false);
    updateAutopilotUI();
    camera.fov=52;
    camera.updateProjectionMatrix();
    updateIntroFlight();
    exitFromSettings=false;
    requestAnimationFrame(()=>requestAnimationFrame(()=>{
      curtain.classList.remove('covered');
      returningToIntro=false;
      document.querySelector('#introMenu button:not([hidden])').focus({preventScroll:true});
    }));
  },reducedMotion.matches?80:250);
}

function saveFlightState() {
  if(introActive)return;
  try {
    if(sessionStorage.getItem('odyssey-flight-active')!=='yes')return;
    const state=JSON.stringify({
      position:shipPosition.toArray(),yaw,pitch,cameraMode,selectedId,discoveryDrift,earthApproachReady,visitApproaches:[...visitApproaches.entries()],
      autopilotId:autopilotTarget?.data.id??null,
      parkedPreviewId:arrivalPreview?previewTarget?.data.id??null:null,
      parkedId:parkedTarget?.data.id??null,
      parkedOffset:parkedTarget?parkedOffset.toArray():null,
      previewOrbitAngle:arrivalPreview?previewOrbitTargetAngle:0,
      discoveryOpen:!document.querySelector('#discoveryPanel').hidden,
      guideOpen:!guideHidden,
    });
    sessionStorage.setItem('odyssey-flight-state',JSON.stringify({...JSON.parse(state),visit:earthSurface?.active?earthSurface.snapshot():null,cabin:cabinActive?shipCabin.snapshot():null}));
    if(gameMode==='discovery')localStorage.setItem('odyssey-discovery-flight',state);
  } catch {}
}

let pendingSceneRestore=null;
function restoreSessionScene(){
  const resume=pendingSceneRestore;pendingSceneRestore=null;
  if(resume?.visit&&getVisitSite(resume.visit.worldId)&&!isWorldLocked(resume.visit.worldId)){
    selectPlanet(resume.visit.worldId);openLandingSite(resume.visit);
  }else if(resume?.cabin){openShipCabin();if(cabinActive)shipCabin.restore(resume.cabin);}
}
function restoreFlightState(savedState=null) {
  try {
    const state=savedState??JSON.parse(sessionStorage.getItem('odyssey-flight-state')||'null');
    if(!state||!Array.isArray(state.position)||state.position.length!==3||!state.position.every(Number.isFinite)||!Number.isFinite(state.yaw)||!Number.isFinite(state.pitch))return false;
    shipPosition.fromArray(state.position);
    earthApproachReady=state.earthApproachReady===true;earthApproachDistance=0;visitApproaches.clear();
    if(Array.isArray(state.visitApproaches))for(const entry of state.visitApproaches){if(Array.isArray(entry)&&getVisitSite(entry[0])&&Number.isFinite(entry[1])&&entry[1]>=0)visitApproaches.set(entry[0],Math.min(4,entry[1]));}
    yaw=targetYaw=state.yaw;
    pitch=targetPitch=THREE.MathUtils.clamp(state.pitch,-maxAutopilotPitch,maxAutopilotPitch);
    bank=0;
    velocity.set(0,0,0);
    discoveryDrift=gameMode==='discovery'&&state.discoveryDrift===true&&!reducedMotion.matches;
    cameraMode=state.cameraMode==='first-person'?'first-person':'chase';
    document.querySelector('#app').classList.toggle('camera-chase',cameraMode==='chase');
    document.querySelectorAll('[data-camera]').forEach(button=>button.setAttribute('aria-pressed',button.dataset.camera===cameraMode?'true':'false'));
    if(destinations.some(planet=>planet.id===state.selectedId))selectPlanet(state.selectedId);
    if(state.autopilotId&&state.autopilotId!=='sun'&&!isWorldLocked(state.autopilotId)&&destinations.some(planet=>planet.id===state.autopilotId)){
      autopilotTarget=bodies.find(body=>body.data.id===state.autopilotId);
      if(autopilotTarget){
        autopilotWaypoint=null;autopilotWaypointExit=null;
        autopilotMessage=`Course set for ${autopilotTarget.data.name}`;
        updateAutopilotUI();
      }
    }
    if((state.parkedId||state.parkedPreviewId)&&!autopilotTarget&&Array.isArray(state.parkedOffset)&&state.parkedOffset.length===3&&state.parkedOffset.every(Number.isFinite)){
      const body=bodies.find(item=>item.data.id===(state.parkedId||state.parkedPreviewId));
      if(body&&!isWorldLocked(body.data.id)){
        arrivalPreview=state.parkedPreviewId===body.data.id;
        parkedTarget=body;
        suppressedFlybyWorlds.add(body.data.id);
        parkedOffset.fromArray(state.parkedOffset);
        shipPosition.copy(body.group.position).add(parkedOffset);
        clearBodyOverlap(shipPosition,velocity,body.group.position,body.data.radius+flightScale.clearance);
        parkedOffset.copy(shipPosition).sub(body.group.position);
        previewTarget=arrivalPreview?body:null;
        document.querySelector('#returnToShip').hidden=!arrivalPreview;
        previewOrbitAngle=previewOrbitTargetAngle=Number.isFinite(state.previewOrbitAngle)?state.previewOrbitAngle:0;
        document.querySelector('#app').classList.toggle('destination-preview',arrivalPreview);
      }
    }
    if(gameMode==='exploration'&&!autopilotTarget&&!parkedTarget){
      const earth=bodies.find(body=>body.data.id==='earth');
      clearOrbitalSweep(shipPosition,earth.group.position,moonOrbitRadius,moonData.radius,flightScale.clearance);
    }
    if(!savedState)pendingSceneRestore={visit:state.visit,cabin:state.cabin};
    if(state.discoveryOpen)setDiscoveryOpen(true);
    if(state.guideOpen)showGuide();
    return true;
  } catch {return false;}
}

function savedDiscoveryFlight() {
  try {
    const state=JSON.parse(localStorage.getItem('odyssey-discovery-flight')||'null');
    return state&&Array.isArray(state.position)&&state.position.length===3&&state.position.every(Number.isFinite)&&Number.isFinite(state.yaw)&&Number.isFinite(state.pitch)?state:null;
  } catch {return null;}
}

function hasDiscoverySave() {
  return Boolean(savedDiscoveryFlight())||scannedBodies.size>0;
}

function updateDiscoveryChoice() {
  document.getElementById('resumeGameButton').hidden=!hasDiscoverySave();
}

function startNewDiscoveryGame() {
  earthMap.reset('discovery');
  observationCache=null;
  scannedBodies.clear();
  scannedLandmarks.clear();
  captainLog=[];
  pendingLogSnapshots=[];
  photos=[];
  photoPending=false;
  flybyTracker.clear();
  suppressedFlybyWorlds.clear();
  asteroidRocks.forEach(rock=>{delete rock.lastLoggedImpactAt;});
  renderCaptainLog();
  renderPhotoGallery();
  scanSeconds=0;scanTargetId=null;scanResultUntil=0;
  document.querySelector('#scanFeedback').hidden=true;
  try {
    localStorage.removeItem('odyssey-scanned-worlds');
    localStorage.removeItem('odyssey-discovery-flight');
    localStorage.removeItem('odyssey-discovery-log');
    localStorage.removeItem('odyssey-discovery-landmarks');
    localStorage.removeItem('odyssey-discovery-photos');
    localStorage.removeItem('odyssey-discovery-observations');
    sessionStorage.removeItem('odyssey-flight-state');
  } catch {}
  setDiscoveryOpen(false);
  setGuideHidden(true);
  refreshDiscoveryUI();
  startGame(true);
}

function resumeDiscoveryGame() {
  if(!introActive||discoveryLaunchPending||!hasDiscoverySave())return;
  setGameMode('discovery');
  const saved=savedDiscoveryFlight();
  if(!saved){startGame(true);return;}
  discoveryLaunchPending=true;
  const overlay=document.getElementById('introOverlay');
  overlay.inert=true;
  const curtain=document.querySelector('#sceneCurtain');
  curtain.classList.add('covered');
  window.setTimeout(()=>{
    if(!introActive)return;
    discoveryLaunchPending=false;
    if(!restoreFlightState(saved)){
      curtain.classList.remove('covered');
      overlay.inert=false;
      updateDiscoveryChoice();
      return;
    }
    introActive=false;
    introDive=false;
    launchTransition=null;
    cameraTransition=null;
    keys.clear();
    try{sessionStorage.setItem('odyssey-flight-active','yes');}catch{}
    shipAudio.start();
    overlay.hidden=true;
    canvas.tabIndex=0;
    document.querySelector('#app').classList.remove('intro-mode','launching');
    updateCamera(0,true);
    saveFlightState();
    requestAnimationFrame(()=>requestAnimationFrame(()=>{
      curtain.classList.remove('covered');
      canvas.focus({preventScroll:true});
    }));
  },reducedMotion.matches?80:250);
}

function showIntroModes(show,focus=true) {
  const menu=document.getElementById('introMenu');
  const modes=document.getElementById('introModes');
  menu.inert=show;
  modes.inert=!show;
  menu.setAttribute('aria-hidden',String(show));
  modes.setAttribute('aria-hidden',String(!show));
  const newGame=document.getElementById('newGameButton');
  newGame.setAttribute('aria-expanded',String(show));
  if(focus)(show?document.getElementById('discoveryModeButton'):newGame).focus();
}

function setupIntro() {
  const overlay=document.getElementById('introOverlay');
  const confirm=document.getElementById('newDiscoveryDialog');
  const discoveryButton=document.getElementById('discoveryModeButton');
  function startDiscovery(){setGameMode('discovery');startNewDiscoveryGame();}
  document.getElementById('newGameButton').addEventListener('click',()=>showIntroModes(true));
  document.getElementById('introBackButton').addEventListener('click',()=>showIntroModes(false));
  document.getElementById('resumeGameButton').addEventListener('click',resumeDiscoveryGame);
  discoveryButton.addEventListener('click',()=>{
    if(discoveryLaunchPending)return;
    if(!hasDiscoverySave()){startDiscovery();return;}
    confirm.returnValue='';
    confirm.showModal();
  });
  confirm.addEventListener('close',()=>{
    if(confirm.returnValue==='start')startDiscovery();
    else discoveryButton.focus();
  });
  document.getElementById('explorationModeButton').addEventListener('click',()=>{
    if(discoveryLaunchPending)return;
    setGameMode('exploration');
    startGame();
  });
  overlay.addEventListener('keydown',event=>{
    const modesOpen=!document.getElementById('introModes').inert;
    if(event.key==='Escape'&&modesOpen){event.preventDefault();showIntroModes(false);return;}
    const menu=document.getElementById(modesOpen?'introModes':'introMenu');
    const options=[...menu.querySelectorAll('button:not([hidden])')];
    const index=options.indexOf(document.activeElement);
    const directions={ArrowUp:-1,ArrowDown:1};
    if(index>=0&&Object.hasOwn(directions,event.key)){
      event.preventDefault();
      options[(index+directions[event.key]+options.length)%options.length].focus();
    }
    if(event.key==='Tab'){
      const first=options[0],last=document.getElementById('openCredits');
      if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}
      if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
    }
  });
  try {
    if(sessionStorage.getItem('odyssey-flight-active')==='yes'&&restoreFlightState()) {
      introActive=false;
      document.querySelector('#introOverlay').hidden=true;
      document.querySelector('#app').classList.remove('intro-mode');
      updateCamera(0,true);
      restoreSessionScene();
      return;
    }
  } catch {}
  canvas.tabIndex=-1;
}

function isWorldLocked(id) {
  return gameMode==='discovery'&&!scannedBodies.has(id);
}

function setGameMode(mode,save=true) {
  gameMode=mode==='exploration'?'exploration':'discovery';
  document.querySelector('#app').classList.toggle('exploration-mode',gameMode==='exploration');
  loadCaptainLog();
  loadPhotos();
  loadLandmarks();
  renderVoyages();
  refreshDiscoveryUI();
  if(isWorldLocked(selectedId)){
    setDiscoveryOpen(false);
    setGuideHidden(true);
  }
  updateAutopilotUI();
  updateDiscoveryChoice();
  if(save)try{localStorage.setItem('odyssey-flight-mode',gameMode);}catch{}
}

function setupGameModes() {
  let saved='discovery';
  try{saved=localStorage.getItem('odyssey-flight-mode')==='exploration'?'exploration':'discovery';}catch{}
  setGameMode(saved,false);
}

function setupDestinationToggle() {
  const button=document.querySelector('#destinationsToggle');
  const close=document.querySelector('#destinationsClose');
  const panel=document.querySelector('.destination-panel');
  const guide=document.getElementById('fieldGuide');
  const panelSizeObserver=new ResizeObserver(()=>{
    const height=panel.getBoundingClientRect().height;
    if(height>0)guide.style.setProperty('--destinations-panel-height',`${height}px`);
  });
  panelSizeObserver.observe(panel,{box:'border-box'});
  window.addEventListener('pagehide',event=>{
    if(!event.persisted)panelSizeObserver.disconnect();
  });
  let hidden=matchMedia('(max-width:800px)').matches;
  try{if(!hidden)hidden=localStorage.getItem('odyssey-hide-destinations')==='yes';}catch{}
  function applyHidden() {
    const hadFocus=panel.contains(document.activeElement);
    document.querySelector('#app').classList.toggle('destinations-hidden',hidden);
    panel.inert=hidden;
    panel.setAttribute('aria-hidden',hidden?'true':'false');
    button.setAttribute('aria-expanded',hidden?'false':'true');
    button.hidden=!hidden;
    if(hidden&&hadFocus)button.focus({preventScroll:true});
    try{localStorage.setItem('odyssey-hide-destinations',hidden?'yes':'no');}catch{}
  }
  button.addEventListener('click',()=>{hidden=false;applyHidden();});
  close.addEventListener('click',()=>{hidden=true;applyHidden();});
  applyHidden();
}

let guideHidden=true;

function setGuideHidden(hidden) {
  guideHidden=hidden;
  const panel=document.querySelector('#fieldGuide');
  const hadFocus=panel.contains(document.activeElement);
  document.querySelector('#app').classList.toggle('guide-hidden',hidden);
  panel.inert=hidden;
  panel.setAttribute('aria-hidden',hidden?'true':'false');
  if(hidden&&hadFocus)canvas.focus({preventScroll:true});
}

function showGuide() {
  if(isWorldLocked(selectedId))return;
  setGuideHidden(false);
}

function setupFieldGuide() {
  setGuideHidden(true);
  document.querySelector('#guideClose').addEventListener('click',()=>setGuideHidden(true));
}

function pointedPlanet() {
  if(previewTarget)return null;
  const reticle=document.querySelector('#crosshair').getBoundingClientRect();
  const bounds=canvas.getBoundingClientRect();
  reticlePosition.set((reticle.left+reticle.width/2-bounds.left)/bounds.width*2-1,1-(reticle.top+reticle.height/2-bounds.top)/bounds.height*2);
  raycaster.setFromCamera(reticlePosition,camera);
  const hit=raycaster.intersectObjects(clickableMeshes,false).find(item=>item.distance<2000);
  return destinations.some(planet=>planet.id===hit?.object.userData.id)?hit:null;
}

function pointedLandmark(worldHit=pointedPlanet()) {
  if(previewTarget)return null;
  const surfaceId=worldHit?.object.userData.id;
  if(surfaceId&&worldHit.uv){
    const landmark=surfaceLandmarkAt(surfaceId,worldHit.uv.x,worldHit.uv.y);
    if(landmark&&!isWorldLocked(landmark.worldId))return {landmark,hit:worldHit};
  }
  const ringHit=raycaster.intersectObjects(landmarkMeshes,false).find(hit=>hit.distance<2000&&(!worldHit||hit.distance<worldHit.distance));
  const landmark=landmarks.find(item=>item.id===ringHit?.object.userData.landmarkId);
  return landmark&&!isWorldLocked(landmark.worldId)?{landmark,hit:ringHit}:null;
}

function beginCameraTransition(duration=1.2) {
  if(reducedMotion.matches){cameraTransition=null;return;}
  cameraTransition={position:camera.position.clone(),quaternion:camera.quaternion.clone(),elapsed:0,duration};
}

function applyCameraTransition(dt) {
  if(!cameraTransition)return;
  cameraTransition.elapsed=Math.min(cameraTransition.duration,cameraTransition.elapsed+dt);
  const t=cameraTransition.elapsed/cameraTransition.duration;
  const eased=t*t*(3-2*t);
  const destinationPosition=camera.position.clone();
  const destinationQuaternion=camera.quaternion.clone();
  camera.position.lerpVectors(cameraTransition.position,destinationPosition,eased);
  camera.quaternion.slerpQuaternions(cameraTransition.quaternion,destinationQuaternion,eased);
  if(t===1){cameraTransition=null;introDive=false;document.querySelector('#app').classList.remove('launching');}
}

function chaseCameraPosition(){
  const fit=Math.max(1,.85/camera.aspect);
  const behind=new THREE.Vector3(Math.sin(yaw),0,Math.cos(yaw));
  return shipPosition.clone().addScaledVector(behind,flightScale.chaseDistance*fit).addScaledVector(worldUp,flightScale.chaseHeight*fit);
}

function updateCamera(dt,instant=false) {
  if(cameraAnchorReady)cameraShipShift.copy(shipPosition).sub(cameraShipAnchor);
  else cameraShipShift.set(0,0,0);
  cameraShipAnchor.copy(shipPosition);
  cameraAnchorReady=true;
  camera.up.copy(worldUp);
  // Panels overlay the scene; preview position and scale depend only on the viewport.
  const previewFrame=previewTarget?previewRegion(innerWidth,innerHeight):null;
  if(previewFrame){
    // Center above the flight HUD using a fixed offset independent of open panels.
    const centerY=(previewFrame.top+previewFrame.bottom)/2;
    camera.setViewOffset(innerWidth,innerHeight,0,innerHeight/2-centerY,innerWidth,innerHeight);
  }else if(camera.view?.enabled)camera.clearViewOffset();
  if(introActive){cameraAnchorReady=false;updateIntroFlight();return;}
  if(launchTransition){
    const transition=launchTransition;
    transition.elapsed=Math.min(transition.duration,transition.elapsed+dt);
    const t=transition.elapsed/transition.duration;
    const eased=t*t*(3-2*t);
    const endDirection=new THREE.Vector3(-Math.sin(yaw),0,-Math.cos(yaw));
    const endPosition=chaseCameraPosition();
    const startDirection=transition.startOffset.clone().normalize();
    const finalOffset=endPosition.clone().sub(shipPosition);
    const arc=new THREE.Quaternion().setFromUnitVectors(startDirection,finalOffset.clone().normalize());
    const turn=new THREE.Quaternion().identity().slerp(arc,eased);
    const distance=THREE.MathUtils.lerp(transition.startOffset.length(),finalOffset.length(),eased);
    camera.position.copy(shipPosition).add(startDirection.applyQuaternion(turn).multiplyScalar(distance));
    const endFocus=shipPosition.clone().addScaledVector(endDirection,flightScale.chaseFocus);
    camera.lookAt(transition.startFocus.clone().lerp(endFocus,eased));
    if(!reducedMotion.matches)camera.rotateZ(bank*.13*eased);
    shipRotation.set(pitch,yaw,bank,'YXZ');
    shipMesh.position.copy(shipPosition);shipMesh.rotation.copy(shipRotation);
    camera.fov=THREE.MathUtils.lerp(transition.startFov,64,eased);
    if(t<1)camera.setViewOffset(innerWidth,innerHeight,transition.viewX*innerWidth*(1-eased),transition.viewY*innerHeight*(1-eased),innerWidth,innerHeight);
    else camera.clearViewOffset();
    shipMesh.visible=true;
    if(t===1){
      launchTransition=null;
      introDive=false;
      document.querySelector('#app').classList.remove('launching');
    }
    return;
  }
  unlockLens=THREE.MathUtils.damp(unlockLens,unlockCinematicActive&&!reducedMotion.matches?1:0,unlockCinematicActive?2.5:4,dt);
  const previewLens=['saturn','uranus'].includes(previewTarget?.data.id)?18:53;
  const targetFov=previewTarget?previewLens:(cameraMode==='first-person'?72+(reducedMotion.matches?0:boostAmount*3):64+(reducedMotion.matches?0:boostAmount*4))-unlockLens*5;
  const nextFov=instant?targetFov:THREE.MathUtils.damp(camera.fov,targetFov,5,dt);
  if(Math.abs(camera.fov-nextFov)>.005){camera.fov=nextFov;camera.updateProjectionMatrix();}
  engineGlows.forEach(glow=>{
    const size=1.25+boostAmount*1.1;
    glow.scale.set(size,size,1);
    glow.material.opacity=.75+boostAmount*.25;
  });
  boostPlumes.forEach(plume=>{
    plume.material.opacity=boostAmount*.7;
    plume.scale.setScalar(.7+boostAmount*.55);
  });
  shipRotation.set(pitch,yaw,bank,'YXZ');
  direction.set(0,0,-1).applyEuler(shipRotation);
  shipMesh.position.copy(shipPosition);
  shipMesh.rotation.copy(shipRotation);
  const cameraDistance=camera.position.distanceTo(shipPosition);
  for(const guide of orbitGuides)guide.visible=!previewTarget;
  shipMesh.visible=!previewTarget&&(cameraTransition?cameraDistance>flightScale.transitionVisibilityDistance:cameraMode!=='first-person');
  if(previewTarget) {
    const center=previewTarget.group.position;
    const radius=previewTarget.data.radius;
    previewOrbitAngle=reducedMotion.matches?previewOrbitTargetAngle:THREE.MathUtils.damp(previewOrbitAngle,previewOrbitTargetAngle,5,dt);
    if(previewTarget.data.id==='comet'){
      const outward=center.clone().normalize();
      const side=new THREE.Vector3().crossVectors(outward,worldUp).normalize();
      side.applyAxisAngle(worldUp,previewOrbitAngle);
      // Center the nucleus in the available preview area, like the other destinations.
      const focus=center.clone();
      const headDistance=previewDistance(radius,1.35,previewFrame,innerWidth,innerHeight,camera.fov);
      const headView=side.clone().addScaledVector(outward,-.65).addScaledVector(worldUp,.18).normalize();
      camera.position.copy(focus).addScaledVector(headView,headDistance);
      camera.lookAt(focus);
      applyCameraTransition(dt);
      return;
    }
    const sunward=previewTarget.data.id==='sun'
      ?shipPosition.clone().normalize()
      :center.clone().multiplyScalar(-1).normalize();
    sunward.applyAxisAngle(worldUp,previewOrbitAngle+(previewTarget.data.id==='sun'?0:.6));
    const elevation=previewTarget.data.id==='saturn'?.38:.2;
    const viewDirection=sunward.addScaledVector(worldUp,elevation).normalize();
    const distance=previewDistance(radius,1,previewFrame,innerWidth,innerHeight,camera.fov);
    camera.position.copy(center).addScaledVector(viewDirection,distance);
    camera.lookAt(center);
    applyCameraTransition(dt);
    return;
  }
  if(cameraMode==='first-person') {
    camera.position.copy(shipPosition);
    camera.rotation.set(pitch,yaw,reducedMotion.matches?0:bank*.28,'YXZ');
    applyCameraTransition(dt);
    return;
  }
  const targetPosition=chaseCameraPosition();
  levelDirection.set(-Math.sin(yaw),0,-Math.cos(yaw));
  if(instant || cameraTransition || camera.position.distanceToSquared(targetPosition)>2500)camera.position.copy(targetPosition);
  else followChaseCamera(camera.position,targetPosition,cameraShipShift,dt,flightScale.cameraResponse);
  camera.lookAt(temp.copy(shipPosition).addScaledVector(levelDirection,flightScale.chaseFocus));
  if(!reducedMotion.matches)camera.rotateZ(bank*.13);
  applyCameraTransition(dt);
}

function setCameraMode(mode) {
  if(cabinActive)return;
  if(earthSurface?.active){earthSurface.setView(mode);return;}
  if(!['first-person','chase'].includes(mode))return;
  exitPreview();
  beginCameraTransition(.95);
  cameraMode=mode;
  document.querySelector('#app').classList.toggle('camera-chase',mode==='chase');
  document.querySelectorAll('[data-camera]').forEach(button=>button.setAttribute('aria-pressed',button.dataset.camera===mode?'true':'false'));
  updateCamera(0);
}

function updatePlanetSurface(id,image) {
  // This copy is sampled only for 96px menu icons. Keep the full map on the GPU.
  const surface=document.createElement('canvas');
  surface.width=512;surface.height=256;
  surface.getContext('2d').drawImage(image,0,0,surface.width,surface.height);
  planetSurfaces.set(id,surface);
  const row=document.querySelector(`.planet-row[data-id="${id}"]`);
  const planet=destinations.find(item=>item.id===id);
  if(row&&planet)row.querySelector('.planet-mini')?.replaceWith(createPlanetIcon(planet));
}

function createPlanetIcon(planet) {
  const icon=document.createElement('canvas');
  icon.className='planet-mini';
  icon.width=96;icon.height=72;
  icon.setAttribute('aria-hidden','true');
  const ctx=icon.getContext('2d');
  const source=planetSurfaces.get(planet.id);
  if(!source)return icon;
  const sourceCtx=source.getContext('2d');
  const pixels=sourceCtx.getImageData(0,0,source.width,source.height).data;
  const cx=48,cy=36,radius=28;
  const ringed=planet.id==='saturn'||planet.id==='uranus';
  const ringAngle=planet.id==='uranus'?-1.2:-.32;
  const drawRings=(front)=>{
    const bands=planet.id==='saturn'
      ? [[44,10.5,3.5,'#e7d7ad'],[38,8.4,2,'#aa9271'],[33,6.8,1.2,'#f2e5c8']]
      : [[39,9,2.6,'#bad4cf'],[34,7.8,1.2,'#789fa8']];
    for(const [rx,ry,width,color] of bands){
      ctx.beginPath();
      ctx.ellipse(cx,cy,rx,ry,ringAngle,front?0:Math.PI,front?Math.PI:Math.PI*2);
      ctx.strokeStyle=color;ctx.globalAlpha=front?.85:.58;ctx.lineWidth=width;ctx.stroke();
    }
    ctx.globalAlpha=1;
  };
  const discCanvas=document.createElement('canvas');
  discCanvas.width=icon.width;discCanvas.height=icon.height;
  const discCtx=discCanvas.getContext('2d');
  const disc=discCtx.createImageData(icon.width,icon.height);
  for(let y=cy-radius-1;y<=cy+radius+1;y++)for(let x=cx-radius-1;x<=cx+radius+1;x++){
    const nx=(x+.5-cx)/radius,ny=(y+.5-cy)/radius;
    const distance=nx*nx+ny*ny;
    if(distance>=1.07)continue;
    const nz=Math.sqrt(Math.max(0,1-Math.min(distance,1)));
    const u=(.5+Math.atan2(nx,nz)/(Math.PI*2)+1)%1;
    const v=Math.acos(Math.max(-1,Math.min(1,-ny)))/Math.PI;
    const sx=Math.min(source.width-1,Math.floor(u*source.width));
    const sy=Math.min(source.height-1,Math.floor(v*source.height));
    const sourceIndex=(sy*source.width+sx)*4;
    const destIndex=(y*icon.width+x)*4;
    const light=Math.max(0,nx*-.38+ny*-.42+nz*.82);
    const shade=.31+.69*light;
    disc.data[destIndex]=pixels[sourceIndex]*shade;
    disc.data[destIndex+1]=pixels[sourceIndex+1]*shade;
    disc.data[destIndex+2]=pixels[sourceIndex+2]*shade;
    disc.data[destIndex+3]=Math.round(Math.max(0,Math.min(1,(1.015-Math.sqrt(distance))*radius))*255);
  }
  discCtx.putImageData(disc,0,0);
  if(ringed)drawRings(false);
  ctx.drawImage(discCanvas,0,0);
  if(ringed)drawRings(true);
  return icon;
}

function buildPlanetList() {
  const list=document.querySelector('#planetList');
  destinations.forEach(planet=>{
    const button=document.createElement('button');
    button.type='button';button.className='planet-row';button.dataset.id=planet.id;
    button.setAttribute('aria-label',`Select ${planet.name}`);
    button.innerHTML=`<span class="planet-row-name">${planet.name}</span><span class="planet-row-index"></span>`;
    button.prepend(createPlanetIcon(planet));
    button.addEventListener('click',()=>{
      selectPlanet(planet.id,true);
      if(matchMedia('(max-width:800px)').matches)document.querySelector('#destinationsClose').click();
    });
    list.append(button);
  });
  refreshDiscoveryUI();
}

function loadDiscoveries() {
  try {
    const saved=JSON.parse(localStorage.getItem('odyssey-scanned-worlds')||'[]');
    if(Array.isArray(saved))for(const id of saved){
      if(destinations.some(planet=>planet.id===id))scannedBodies.add(id);
    }
  } catch {}
}

function loadLandmarks() {
  scannedLandmarks.clear();
  try{
    const saved=JSON.parse(localStorage.getItem(`odyssey-${gameMode}-landmarks`)||'[]');
    if(Array.isArray(saved))for(const id of saved)if(landmarks.some(item=>item.id===id))scannedLandmarks.add(id);
  }catch{}
  renderLandmarkList();
}

function renderLandmarkList() {
  const list=document.querySelector('#landmarkList');
  if(!list)return;
  list.replaceChildren();
  const local=landmarks.filter(item=>item.worldId===selectedId);
  list.hidden=!local.length||isWorldLocked(selectedId);
  if(list.hidden)return;
  const heading=document.createElement('h4');heading.textContent=`LANDMARKS · ${local.filter(item=>scannedLandmarks.has(item.id)).length}/${local.length}`;
  list.append(heading);
  for(const landmark of local){
    const item=document.createElement('div');item.className='landmark-item';
    const name=document.createElement('strong');name.textContent=scannedLandmarks.has(landmark.id)?landmark.name:'Undiscovered feature';
    const description=document.createElement('p');description.textContent=scannedLandmarks.has(landmark.id)?landmark.fact:`${landmark.hint} Aim nearby and hold R to scan.`;
    item.append(name,description);
    if(scannedLandmarks.has(landmark.id)){
      const source=document.createElement('a');source.href=landmark.source;source.target='_blank';source.rel='noopener noreferrer';source.textContent='NASA source';item.append(source);
    }
    list.append(item);
  }
}

function refreshDiscoveryUI() {
  document.querySelector('#discoveryCount').textContent=gameMode==='discovery'?`${scannedBodies.size} / ${destinations.length} scanned`:'';
  document.querySelectorAll('.planet-row').forEach(row=>{
    const planet=destinations.find(item=>item.id===row.dataset.id);
    const scanned=scannedBodies.has(row.dataset.id);
    const locked=isWorldLocked(row.dataset.id);
    row.disabled=locked;
    row.classList.toggle('locked',locked);
    row.classList.toggle('active',!locked&&row.dataset.id===selectedId);
    row.setAttribute('aria-current',!locked&&row.dataset.id===selectedId?'true':'false');
    row.querySelector('.planet-row-name').textContent=locked?(planet.id==='comet'?'Unknown object':'Unknown world'):planet.name;
    row.querySelector('.planet-row-index').textContent=locked?'LOCKED':scanned?'✓':planet.index;
    row.setAttribute('aria-label',locked?`${planet.id==='comet'?'Unknown object':'Unknown destination'}. Scan it to unlock.`:`Select ${planet.name}${scanned?', scanned':''}`);
  });
  document.querySelector('#discoveryToggle').hidden=isWorldLocked(selectedId);
}

function scanRangeFor(id) {
  const planet=destinations.find(item=>item.id===id);
  const center=id==='sun'?sunMesh.position:bodies.find(body=>body.data.id===id)?.group.position;
  if(!planet||!center)return false;
  return shipPosition.distanceTo(center)-planet.radius<=(id==='comet'?90:Math.max(24,planet.radius*.7));
}

function endUnlockCinematic(immediate=false) {
  if(unlockCinematicTimer!==null){window.clearTimeout(unlockCinematicTimer);unlockCinematicTimer=null;}
  if(unlockHideTimer!==null){window.clearTimeout(unlockHideTimer);unlockHideTimer=null;}
  unlockCinematicActive=false;
  const overlay=document.querySelector('#unlockCinematic');
  overlay.classList.remove('active');
  document.querySelector('#app').classList.remove('unlock-active');
  if(immediate){overlay.hidden=true;unlockLens=0;}
  else unlockHideTimer=window.setTimeout(()=>{overlay.hidden=true;unlockHideTimer=null;},350);
}

function showUnlockCinematic(planet,fact) {
  endUnlockCinematic(true);
  const overlay=document.querySelector('#unlockCinematic');
  document.querySelector('#unlockName').textContent=planet.name+' discovered';
  document.querySelector('#unlockCount').textContent=`${scannedBodies.size} of ${destinations.length} scanned`;
  document.querySelector('#unlockFact').textContent=fact;
  overlay.hidden=false;
  unlockCinematicActive=true;
  requestAnimationFrame(()=>{
    if(!unlockCinematicActive)return;
    overlay.classList.add('active');
    document.querySelector('#app').classList.add('unlock-active');
  });
  unlockCinematicTimer=window.setTimeout(()=>endUnlockCinematic(),reducedMotion.matches?1600:3100);
}

function updateScanner(dt,elapsed) {
  const feedback=document.querySelector('#scanFeedback');
  const blocked=introActive||introDive||returningToIntro||previewTarget||unlockCinematicActive||
    !document.querySelector('#helpOverlay').hidden||
    !document.querySelector('#logOverlay').hidden||
    !document.querySelector('#voyageOverlay').hidden||
    !document.querySelector('#settingsOverlay').hidden||
    !document.querySelector('#exitOverlay').hidden;
  if(blocked){feedback.hidden=true;scanSeconds=0;scanTargetId=null;return;}
  // Reticle labels update in the HUD; full surface raycasts are needed here
  // only while the player actually scans.
  if(!keys.has('KeyR')){
    scanSeconds=0;scanTargetId=null;feedback.hidden=elapsed>=scanResultUntil;return;
  }
  const worldHit=pointedPlanet();
  const aimed=pointedLandmark(worldHit);
  if(keys.has('KeyR')&&aimed&&!scannedLandmarks.has(aimed.landmark.id)){
    const {landmark,hit}=aimed;
    feedback.hidden=false;
    feedback.classList.remove('complete');
    document.querySelector('#scanFact').hidden=true;
    if(shipPosition.distanceTo(hit.point)>landmark.range){
      document.querySelector('#scanTitle').textContent='Move closer to scan this feature';
      document.querySelector('#scanFill').style.width='0%';
      document.querySelector('#scanMeter').setAttribute('aria-valuenow','0');
      scanSeconds=0;scanTargetId=null;
      return;
    }
    if(scanTargetId!==landmark.id){scanTargetId=landmark.id;scanSeconds=0;}
    scanSeconds=Math.min(2.2,scanSeconds+dt);
    document.querySelector('#scanTitle').textContent=`Scanning feature · ${Math.round(scanSeconds/2.2*100)}%`;
    document.querySelector('#scanFill').style.width=`${scanSeconds/2.2*100}%`;
    document.querySelector('#scanMeter').setAttribute('aria-valuenow',String(Math.round(scanSeconds/2.2*100)));
    if(scanSeconds>=2.2){
      scannedLandmarks.add(landmark.id);
      try{localStorage.setItem(`odyssey-${gameMode}-landmarks`,JSON.stringify([...scannedLandmarks]));}catch{}
      recordLog('landmark',landmark.worldId,{landmarkId:landmark.id});
      renderLandmarkList();
      const fact=document.querySelector('#scanFact');fact.textContent=landmark.fact;fact.hidden=false;
      document.querySelector('#scanTitle').textContent=`${landmark.name} discovered`;
      feedback.classList.add('complete');
      scanResultUntil=elapsed+5;
      scanSeconds=0;scanTargetId=null;
      shipAudio.cue('discovery');
    }
    return;
  }
  const id=worldHit?.object.userData.id;
  if(gameMode==='discovery'&&keys.has('KeyR')&&id&&!scannedBodies.has(id)){
    const planet=destinations.find(item=>item.id===id);
    const targetKind=id==='comet'?'object':'world';
    feedback.hidden=false;
    feedback.classList.remove('complete');
    document.querySelector('#scanFact').hidden=true;
    if(!scanRangeFor(id)){
      document.querySelector('#scanTitle').textContent=`Move closer to scan unknown ${targetKind}`;
      document.querySelector('#scanFill').style.width='0%';
      document.querySelector('#scanMeter').setAttribute('aria-valuenow','0');
      scanSeconds=0;scanTargetId=null;
      return;
    }
    if(scanTargetId!==id){scanTargetId=id;scanSeconds=0;}
    scanSeconds=Math.min(2.4,scanSeconds+dt);
    document.querySelector('#scanTitle').textContent=`Scanning unknown ${targetKind} · ${Math.round(scanSeconds/2.4*100)}%`;
    document.querySelector('#scanFill').style.width=`${scanSeconds/2.4*100}%`;
    document.querySelector('#scanMeter').setAttribute('aria-valuenow',String(Math.round(scanSeconds/2.4*100)));
    if(scanSeconds>=2.4){
      scannedBodies.add(id);
      recordLog('scan',id,{});
      try{localStorage.setItem('odyssey-scanned-worlds',JSON.stringify([...scannedBodies]));}catch{}
      refreshDiscoveryUI();
      updateAutopilotUI();
      const [title,description]=discovery[id].notes.find(([note])=>!landmarks.some(item=>item.worldId===id&&item.name===note))||['Discovery',discovery[id].lead];
      document.querySelector('#scanTitle').textContent=`${planet.name} discovered · ${scannedBodies.size}/${destinations.length}`;
      const fact=document.querySelector('#scanFact');
      fact.textContent=`${title}: ${description}`;
      fact.hidden=false;
      feedback.classList.add('complete');
      scanResultUntil=elapsed+5;
      scanSeconds=0;scanTargetId=null;
      showUnlockCinematic(planet,`${title}: ${description}`);
      feedback.hidden=true;
      shipAudio.cue('discovery');
    }
    return;
  }
  scanSeconds=0;scanTargetId=null;
  feedback.hidden=elapsed>=scanResultUntil;
}

function setDiscoveryOpen(open) {
  if(open&&isWorldLocked(selectedId))return;
  const planet=destinations.find(item=>item.id===selectedId);
  const facts=discovery[planet.id];
  const details=document.querySelector('#discoveryPanel');
  const toggle=document.querySelector('#discoveryToggle');
  details.hidden=!open;
  toggle.setAttribute('aria-expanded',String(open));
  toggle.textContent=open?'Hide facts':'More facts';
  if(!open)return;
  document.querySelector('#discoveryHeading').textContent=`${planet.name} facts`;
  document.querySelector('#discoveryLead').textContent=facts.lead;
  const stats=document.querySelector('#discoveryStats');
  stats.replaceChildren();
  for(const [label,value] of [['ROTATION',facts.rotation],['ORBIT',facts.orbit],['ATMOSPHERE',facts.atmosphere]]){
    const item=document.createElement('div');
    const term=document.createElement('span');term.textContent=label;
    const detail=document.createElement('strong');detail.textContent=value;
    item.append(term,detail);stats.append(item);
  }
  const notes=document.querySelector('#discoveryNotes');
  notes.replaceChildren();
  for(const [title,description] of facts.notes){
    if(landmarks.some(item=>item.worldId===planet.id&&item.name===title))continue;
    const item=document.createElement('div');
    const heading=document.createElement('h4');heading.textContent=title;
    const copy=document.createElement('p');copy.textContent=description;
    item.append(heading,copy);notes.append(item);
  }
  document.querySelector('#discoverySource').href=facts.source;
  renderLandmarkList();
  document.querySelector('#discoveryInspect').textContent=`Preview ${planet.name}`;
}

function selectPlanet(id,preview=false) {
  if(cabinActive)return;
  const planet=destinations.find(p=>p.id===id);
  if(!planet||isWorldLocked(id))return;
  if(selectedId!==id){
    setDiscoveryOpen(false);
    document.querySelector('#fieldGuide').scrollTop=0;
  }

  if(selectedId!==id&&!autopilotTarget)autopilotMessage='Manual flight';
  selectedId=id;
  document.querySelector('#discoveryToggle').hidden=false;
  document.querySelectorAll('.planet-row').forEach(row=>{
    const active=row.dataset.id===id;row.classList.toggle('active',active);row.setAttribute('aria-current',active?'true':'false');
  });
  document.querySelector('#planetType').textContent=planet.type;
  document.querySelector('#planetName').textContent=planet.name;
  document.querySelector('#planetSymbol').textContent=planet.symbol;
  document.querySelector('#planetDescription').textContent=planet.description;
  document.querySelector('#planetDistance').textContent=planet.distance;
  document.querySelector('#planetDiameter').textContent=planet.diameter;
  const art=document.querySelector('#planetArt');
  art.hidden=false;
  art.classList.toggle('saturn-art',id==='saturn');
  art.classList.toggle('moon-art',id==='moon');
  if(planetPhotos[id]){
    const photo=planetPhotos[id];
    const image=document.querySelector('#planetPhoto');
    image.src=`${import.meta.env.BASE_URL}planet-photos/${photo.file}`;
    image.alt=photo.alt??`NASA image of ${planet.name}`;
    const credit=document.querySelector('#planetPhotoCredit');
    credit.textContent=photo.credit;
    credit.href=photo.source;
  }
  updateAutopilotUI();
  updateLandingUI();
  if(preview&&autopilotTarget)showGuide();
  if(preview&&!autopilotTarget) {
    discoveryDrift=false;
    arrivalPreview=false;
    parkedTarget=null;
    previewOrbitAngle=previewOrbitTargetAngle=0;
    showGuide();
    beginCameraTransition(1.35);
    previewTarget=id==='sun'?{data:sunData,group:sunMesh}:bodies.find(body=>body.data.id===id);
    document.querySelector('#returnToShip').hidden=false;
    document.querySelector('#app').classList.add('destination-preview');
    updateCamera(0);
  }
}

function showArrivalPreview(body) {
  if(body.data.id==='earth'){earthApproachReady=true;autopilotMessage='Parked near Earth · ready to land';}
  selectPlanet(body.data.id);
  endUnlockCinematic(true);
  completeVoyageStop(body.data.id);
  suppressedFlybyWorlds.add(body.data.id);
  recordLog('station',body.data.id,{
    distance:Math.max(0,Math.round(shipPosition.distanceTo(body.group.position)-body.data.radius)),
  });
  setDiscoveryOpen(false);
  showGuide();
  arrivalPreview=true;
  parkedTarget=body;
  parkedOffset.copy(shipPosition).sub(body.group.position);
  previewOrbitAngle=previewOrbitTargetAngle=0;
  beginCameraTransition(1.35);
  previewTarget=body;
  document.querySelector('#returnToShip').hidden=false;
  document.querySelector('#app').classList.add('destination-preview');
  updateCamera(0);
}

function rotatePreview(direction) {
  if(!previewTarget)return;
  previewOrbitTargetAngle+=direction*Math.PI/4;
}

function exitPreview() {
  if(cabinActive)return;
  if(!previewTarget)return;
  beginCameraTransition(1.05);
  previewTarget=null;
  document.querySelector('#returnToShip').hidden=true;
  previewOrbitAngle=previewOrbitTargetAngle=0;
  arrivalPreview=false;
  parkedTarget=null;
  document.querySelector('#app').classList.remove('destination-preview');
  updateCamera(0);
}

function updateAutopilotUI() {
  updateLandingUI();
  const button=document.querySelector('#autopilotButton');
  button.hidden=isWorldLocked(selectedId)||(selectedId==='sun'&&!autopilotTarget);
  button.setAttribute('aria-pressed',autopilotTarget?'true':'false');
  button.textContent=autopilotTarget?'Cancel autopilot':`Fly to ${destinations.find(p=>p.id===selectedId).name}`;
  document.querySelector('#autopilotStatus').textContent=selectedId==='sun'&&!autopilotTarget?'Observe from a safe distance.':autopilotMessage;
  document.querySelector('#app').classList.toggle('autopilot-active',Boolean(autopilotTarget));
}

function stopAutopilot(message='Manual flight') {
  if(message.startsWith('Arrived'))shipAudio.cue('arrival');
  autopilotTarget=null;
  autopilotWaypoint=null;autopilotWaypointExit=null;
  autopilotProgress=null;
  autopilotLastTargetPosition=null;autopilotTargetVelocity.set(0,0,0);
  autopilotRecoveryTime=0;
  document.getElementById('sceneCurtain').classList.remove('covered');
  autopilotMessage=message;
  updateAutopilotUI();
}

function toggleAutopilot() {
  if(cabinActive)return;
  shipAudio.start();
  if(autopilotTarget){stopAutopilot();return;}
  if(selectedId==='sun'||isWorldLocked(selectedId))return;
  exitPreview();
  parkedTarget=null;arrivalPreview=false;
  autopilotTarget=bodies.find(body=>body.data.id===selectedId);
  if(!autopilotTarget)return;
  discoveryDrift=false;
  autopilotWaypoint=null;autopilotWaypointExit=null;
  autopilotProgress=null;
  autopilotLastTargetPosition=null;autopilotTargetVelocity.set(0,0,0);
  autopilotRecoveryTime=0;
  autopilotWaypointAge=0;

  autopilotMessage=`Course set for ${autopilotTarget.data.name}`;
  keys.clear();
  updateAutopilotUI();
  shipAudio.cue('engage');
}

function musicPlaybackLabel(){
  const name=shipAudio.getActiveTrackName();
  if(!shipAudio.isEnabled())return `Sound off · ${name}`;
  const pending=shipAudio.getPendingTrackName();if(pending)return `Changing to: ${pending}`;
  return shipAudio.isPlaying()?`Now playing: ${name}`:shipAudio.getMusicVolume()===0?`Music muted · ${name}`:`Selected track: ${name}`;
}

function setupAudioControls() {
  const soundEnabled=document.querySelector('#soundEnabledInput');
  const volume=document.querySelector('#musicVolume');
  const volumeValue=document.querySelector('#musicVolumeValue');
  const track=document.querySelector('#musicTrack');
  track.replaceChildren(...musicTracks.map(item=>{const option=document.createElement('option');option.value=item.id;option.textContent=item.name;return option;}));
  const nowPlaying=document.querySelector('#musicNowPlaying');
  volume.value=String(shipAudio.getMusicVolume());
  volumeValue.value=`${shipAudio.getMusicVolume()}%`;
  volume.addEventListener('input',()=>{volumeValue.value=`${shipAudio.setMusicVolume(volume.value)}%`;});
  track.value=shipAudio.getMusicSelection();
  const refreshTrack=()=>{nowPlaying.textContent=musicPlaybackLabel();};
  track.addEventListener('change',()=>{shipAudio.setMusicSelection(track.value);refreshTrack();});
  document.getElementById('nextMusicTrack').addEventListener('click',()=>{shipAudio.nextTrack();track.value=shipAudio.getMusicSelection();refreshTrack();});
  refreshTrack();
  function unlock(event) {
    if(event?.target?.closest?.('#soundToggleLabel'))return;
    shipAudio.start();
  }
  function refresh() {
    const supported=shipAudio.isSupported(),enabled=shipAudio.isEnabled()&&supported;
    const running=shipAudio.isRunning();
    soundEnabled.checked=enabled;
    soundEnabled.disabled=!supported;
    refreshTrack();
    track.value=shipAudio.getMusicSelection();volume.value=String(shipAudio.getMusicVolume());volumeValue.textContent=volume.value+'%';
    if(enabled&&!running){
      document.addEventListener('pointerdown',unlock);
      document.addEventListener('keydown',unlock);
    }else{
      document.removeEventListener('pointerdown',unlock);
      document.removeEventListener('keydown',unlock);
    }
  }
  soundEnabled.addEventListener('change',()=>{shipAudio.setEnabled(soundEnabled.checked);refresh();});
  shipAudio.onStateChange(refresh);
  shipAudio.start();
  document.addEventListener('visibilitychange',()=>{if(!document.hidden){clock.getDelta();shipAudio.start();}});
}

function captainLogKey() {
  return gameMode==='discovery'?'odyssey-discovery-log':'odyssey-exploration-log';
}

function photoKey() {
  return gameMode==='discovery'?'odyssey-discovery-photos':'odyssey-exploration-photos';
}

function loadPhotos() {
  photoPending=false;
  try {
    const saved=JSON.parse(localStorage.getItem(photoKey())||'[]');
    photos=Array.isArray(saved)?saved.filter(photo=>
      photo&&typeof photo.id==='string'&&Number.isFinite(photo.at)&&Math.abs(photo.at)<=8.64e15&&
      (photo.worldId===null||destinations.some(world=>world.id===photo.worldId))&&
      typeof photo.image==='string'&&/^data:image\/jpeg;base64,/.test(photo.image)
    ).slice(0,maxPhotos):[];
  }catch{photos=[];}
  renderPhotoGallery();
}

function photoFeedback(message) {
  const feedback=document.querySelector('#photoFeedback');
  feedback.textContent=message;
  feedback.hidden=false;
  if(photoFeedbackTimer!==null)window.clearTimeout(photoFeedbackTimer);
  photoFeedbackTimer=window.setTimeout(()=>{feedback.hidden=true;photoFeedbackTimer=null;},3600);
}

function requestPhoto() {
  if(introActive||introDive||launchTransition||returningToIntro||photoPending||unlockCinematicActive||
    ['helpOverlay','logOverlay','voyageOverlay','settingsOverlay','exitOverlay'].some(id=>!document.getElementById(id).hidden))return;
  if(photos.length>=maxPhotos){photoFeedback('Gallery full · delete a photo in Captain’s log');return;}
  photoPending=true;
}

function capturePhoto() {
  if(!photoPending)return;
  photoPending=false;
  const target=earthSurface?.active?earthSurface.worldId:cabinActive?(parkedTarget?.data.id??null):previewTarget?.data.id||pointedPlanet()?.object.userData.id||null;
  const at=Date.now();
  const id=`${at}-${Math.random().toString(36).slice(2,7)}`;
  for(const [width,quality] of [[960,.76],[640,.65]]){
    try {
      const frame=document.createElement('canvas');
      frame.width=Math.min(width,canvas.width);
      frame.height=Math.max(1,Math.round(frame.width*canvas.height/canvas.width));
      frame.getContext('2d').drawImage(canvas,0,0,frame.width,frame.height);
      const image=frame.toDataURL('image/jpeg',quality);
      const next=[{id,at,worldId:target,image},...photos];
      localStorage.setItem(photoKey(),JSON.stringify(next));
      photos=next;
      renderPhotoGallery();
      photoFeedback('Photo saved · L → Photo gallery');
      return;
    }catch{}
  }
  photoFeedback('Could not save photo · browser storage may be full');
}

function loadCaptainLog() {
  try {
    const saved=JSON.parse(localStorage.getItem(captainLogKey())||'[]');
    captainLog=Array.isArray(saved)?saved.filter(entry=>
      entry&&['scan','landmark','flyby','station','impact','landing','explore','board','takeoff','observation'].includes(entry.type)&&Number.isFinite(entry.at)&&Math.abs(entry.at)<=8.64e15&&
      (entry.worldId===null||destinations.some(world=>world.id===entry.worldId))&&
      (entry.image===undefined||typeof entry.image==='string'&&/^data:image\/(jpeg|webp);base64,/.test(entry.image))
    ).slice(0,maxCaptainLogEntries):[];
  } catch {captainLog=[];}
  pendingLogSnapshots=[];
  flybyTracker.clear();
  renderCaptainLog();
}

function saveCaptainLog() {
  try{localStorage.setItem(captainLogKey(),JSON.stringify(captainLog));}
  catch {
    // Keep the written record when browser storage is tight; older photos go first.
    for(let index=captainLog.length-1;index>=0;index--){
      if(!captainLog[index].image)continue;
      delete captainLog[index].image;
      try{localStorage.setItem(captainLogKey(),JSON.stringify(captainLog));return;}catch{}
    }
  }
}

function recordLog(type,worldId,details) {
  const entry={id:`${Date.now()}-${Math.random().toString(36).slice(2,7)}`,type,worldId,at:Date.now(),...details};
  captainLog.unshift(entry);
  captainLog.length=Math.min(captainLog.length,maxCaptainLogEntries);
  if(!entry.image)pendingLogSnapshots.push(entry.id);
  saveCaptainLog();
  if(!document.querySelector('#logOverlay').hidden)renderCaptainLog();
}

let logSnapshotEncoding=false;
function captureLogSnapshots() {
  if(!pendingLogSnapshots.length||logSnapshotEncoding)return;
  const ids=new Set(pendingLogSnapshots);
  const snapshotLog=captainLog,snapshotMode=gameMode;
  pendingLogSnapshots=[];
  logSnapshotEncoding=true;
  try {
    const thumbnail=document.createElement('canvas');
    thumbnail.width=320;thumbnail.height=180;
    thumbnail.getContext('2d').drawImage(canvas,0,0,thumbnail.width,thumbnail.height);
    // JPEG encoding runs asynchronously instead of blocking the flight frame.
    thumbnail.toBlob(blob=>{
      if(!blob){logSnapshotEncoding=false;return;}
      const reader=new FileReader();
      reader.onload=()=>{
        logSnapshotEncoding=false;
        // A mode switch or New game must not attach an old flight photo.
        if(snapshotLog!==captainLog||snapshotMode!==gameMode)return;
        captainLog.forEach(entry=>{if(ids.has(entry.id))entry.image=reader.result;});
        let images=0;
        for(const entry of captainLog)if(entry.image&&++images>32)delete entry.image;
        saveCaptainLog();
        if(!document.querySelector('#logOverlay').hidden)renderCaptainLog();
      };
      reader.onerror=reader.onabort=()=>{logSnapshotEncoding=false;};
      reader.readAsDataURL(blob);
    },'image/jpeg',.62);
  } catch {logSnapshotEncoding=false;}
}

function updateFlybyLog() {
  if(introActive||introDive||returningToIntro||previewTarget||autopilotTarget){flybyTracker.clear();return;}
  if(!document.querySelector('#logOverlay').hidden||!document.querySelector('#voyageOverlay').hidden||!document.querySelector('#helpOverlay').hidden||
    !document.querySelector('#settingsOverlay').hidden||!document.querySelector('#exitOverlay').hidden)return;
  for(const body of [{data:sunData,group:sunMesh},...bodies]){
    if(suppressedFlybyWorlds.has(body.data.id)){
      const distance=shipPosition.distanceTo(body.group.position)-body.data.radius;
      if(distance>Math.max(35,body.data.radius*1.3))suppressedFlybyWorlds.delete(body.data.id);
      continue;
    }
    const encounter=flybyTracker.update(body.data.id,shipPosition,body.group.position,body.data.radius,velocity.length());
    if(encounter)recordLog('flyby',encounter.worldId,{distance:encounter.distance,passKind:encounter.passKind});
  }
}

function saveVoyage() {
  try{
    if(voyageState)localStorage.setItem('odyssey-exploration-voyage',JSON.stringify(voyageState));
    else localStorage.removeItem('odyssey-exploration-voyage');
  }catch{}
}

function renderVoyages() {
  const list=document.querySelector('#voyageRoutes');
  if(!list)return;
  list.replaceChildren();
  for(const route of voyages){
    const button=document.createElement('button');button.type='button';button.className='voyage-route';
    button.setAttribute('aria-pressed',String(voyageState?.id===route.id));
    const title=document.createElement('strong');title.textContent=route.name;
    const stops=document.createElement('span');stops.textContent=route.stops.map(id=>destinations.find(item=>item.id===id).name).join(' · ');
    const action=document.createElement('small');action.textContent=voyageState?.id===route.id?'RESTART ROUTE':'CHOOSE ROUTE';
    button.append(title,stops,action);
    button.addEventListener('click',()=>{
      voyageState={id:route.id,index:0};saveVoyage();renderVoyages();
      document.querySelector('#voyageNext').focus({preventScroll:true});
    });
    list.append(button);
  }
  const progress=document.querySelector('#voyageProgress');
  const current=voyages.find(route=>route.id===voyageState?.id);
  progress.hidden=!current;
  const label=current?`Voyages ${voyageState.index}/${current.stops.length}`:'Voyages';
  document.querySelector('#voyageButton span').textContent=label;
  document.querySelector('#voyagePanelButton').textContent=label;
  if(!current)return;
  const done=voyageState.index>=current.stops.length;
  const next=done?null:destinations.find(item=>item.id===current.stops[voyageState.index]);
  document.querySelector('#voyageStatus').textContent=done
    ?`${current.name} complete · ${current.stops.length} stops visited`
    :`${current.name} · ${voyageState.index+1} of ${current.stops.length} · next: ${next.name}`;
  const stopList=document.querySelector('#voyageStops');stopList.replaceChildren();
  current.stops.forEach((id,index)=>{
    const item=document.createElement('span');item.textContent=destinations.find(body=>body.id===id).name;
    if(index<voyageState.index)item.className='done';
    else if(index===voyageState.index)item.className='current';
    stopList.append(item);
  });
  const nextButton=document.querySelector('#voyageNext');
  nextButton.disabled=done;
  nextButton.textContent=done?'Route complete':`Fly to ${next.name}`;
}

function completeVoyageStop(id) {
  if(gameMode!=='exploration'||!voyageState)return;
  const route=voyages.find(item=>item.id===voyageState.id);
  if(!route||route.stops[voyageState.index]!==id)return;
  voyageState.index++;
  saveVoyage();renderVoyages();
}

function updateVoyageProgress() {
  if(gameMode!=='exploration'||!voyageState||introActive||introDive||returningToIntro||previewTarget||autopilotTarget||!document.querySelector('#voyageOverlay').hidden)return;
  const route=voyages.find(item=>item.id===voyageState.id);
  const id=route?.stops[voyageState.index];
  if(!id)return;
  const body=bodies.find(item=>item.data.id===id);
  if(body&&shipPosition.distanceTo(body.group.position)-body.data.radius<=Math.max(24,body.data.radius*.7))completeVoyageStop(id);
}

function openVoyages() {
  if(introActive||returningToIntro||gameMode!=='exploration')return;
  keys.clear();renderVoyages();
  document.querySelector('#voyageOverlay').hidden=false;
  document.querySelector('#closeVoyages').focus({preventScroll:true});
}

function closeVoyages() {
  if(document.querySelector('#voyageOverlay').hidden)return;
  document.querySelector('#voyageOverlay').hidden=true;
  const trigger=document.querySelector('#app').classList.contains('destinations-hidden')
    ?document.querySelector('#voyageButton'):document.querySelector('#voyagePanelButton');
  trigger.focus({preventScroll:true});
}

function setupVoyages() {
  try{
    const saved=JSON.parse(localStorage.getItem('odyssey-exploration-voyage')||'null');
    const route=voyages.find(item=>item.id===saved?.id);
    if(route&&Number.isInteger(saved.index)&&saved.index>=0&&saved.index<=route.stops.length)voyageState={id:route.id,index:saved.index};
  }catch{}
  document.querySelector('#voyageButton').addEventListener('click',openVoyages);
  document.querySelector('#voyagePanelButton').addEventListener('click',openVoyages);
  document.querySelector('#closeVoyages').addEventListener('click',closeVoyages);
  document.querySelector('#voyageOverlay').addEventListener('click',event=>{if(event.target.id==='voyageOverlay')closeVoyages();});
  document.querySelector('#voyageEnd').addEventListener('click',()=>{voyageState=null;saveVoyage();renderVoyages();});
  document.querySelector('#voyageNext').addEventListener('click',()=>{
    const route=voyages.find(item=>item.id===voyageState?.id);
    const id=route?.stops[voyageState.index];
    if(!id)return;
    closeVoyages();
    if(cabinActive)closeShipCabin();
    exitPreview();
    if(autopilotTarget)stopAutopilot('Route changed');
    selectPlanet(id);
    toggleAutopilot();
  });
  renderVoyages();
}

function renderCaptainLog() {
  const list=document.querySelector('#logEntries');
  if(!list)return;
  list.replaceChildren();
  document.querySelector('#logTitle').textContent=`Captain ${pilotName}'s Log`;
  if(document.querySelector('#logTab').getAttribute('aria-selected')==='true')setLogTab('log');
  if(!captainLog.length){
    const empty=document.createElement('p');empty.className='log-empty';
    empty.textContent='Your flight story begins with a scan, a close approach, or an encounter.';
    list.append(empty);return;
  }
  for(const entry of captainLog){
    const article=document.createElement('article');article.className='log-entry';
    if(entry.image){
      const imageButton=document.createElement('button');imageButton.type='button';imageButton.className='log-entry-image-button';
      imageButton.setAttribute('aria-label','Expand flight snapshot');imageButton.setAttribute('aria-expanded','false');
      const image=document.createElement('img');image.className='log-entry-image';image.src=entry.image;image.alt='View captured during this flight event';
      imageButton.append(image);
      imageButton.addEventListener('click',()=>{
        const expanded=article.classList.toggle('expanded');
        imageButton.setAttribute('aria-expanded',String(expanded));
        imageButton.setAttribute('aria-label',expanded?'Shrink flight snapshot':'Expand flight snapshot');
      });
      article.append(imageButton);
    }else{
      const fallback=document.createElement('div');fallback.className='log-entry-image log-entry-image-fallback';fallback.textContent='NO IMAGE';article.append(fallback);
    }
    const content=document.createElement('div');
    const meta=document.createElement('div');meta.className='log-entry-meta';
    const kind=document.createElement('span');kind.textContent=['landing','explore','board','takeoff','observation'].includes(entry.type)?'EXPEDITION':entry.type==='scan'?'DISCOVERY':entry.type==='landmark'?'LANDMARK':entry.type==='flyby'?(entry.passKind==='approach'?'CLOSE APPROACH':'FLYBY'):entry.type==='station'?'STATION KEEPING':'ENCOUNTER';
    const date=document.createElement('time');date.dateTime=new Date(entry.at).toISOString();date.textContent=new Date(entry.at).toLocaleString();
    meta.append(kind,date);
    const heading=document.createElement('h3');
    const detail=document.createElement('p');
    const world=destinations.find(item=>item.id===entry.worldId);
    const name=world&&(gameMode!=='discovery'||scannedBodies.has(world.id)||entry.type==='scan')?world.name:entry.worldId==='comet'?'Unknown object':'Unknown world';
    if(['landing','explore','board','takeoff','observation'].includes(entry.type)){
      heading.textContent={landing:'Landed on '+name,explore:'Began exploring '+name,board:'Boarded the spaceship',takeoff:'Departed '+name,observation:getVisitSite(entry.worldId)?.feature||'Observation recorded'}[entry.type];
      detail.textContent=(entry.pilot||pilotName)+' · '+(entry.site||'Lakeside clearing')+' · '+({landing:'Touchdown complete.',explore:'Surface walk started.',board:'Returned safely to the ship.',takeoff:'Returned to orbital flight.',observation:getVisitSite(entry.worldId)?.fact||'Discovery recorded.'}[entry.type]);
    }else if(entry.type==='scan'){
      heading.textContent=`${name} discovered`;
      detail.textContent=`Scan complete. This ${entry.worldId==='comet'?'object':'world'} is now available in Destinations and the Field Guide.`;
    }else if(entry.type==='landmark'){
      const landmark=landmarks.find(item=>item.id===entry.landmarkId);
      heading.textContent=landmark?`${landmark.name} discovered`:`${name} landmark discovered`;
      detail.textContent=landmark?.fact||'A close-range feature was recorded.';
    }else if(entry.type==='flyby'){
      heading.textContent=`${name} · ${entry.passKind==='approach'?'close approach':'flyby'}`;
      detail.textContent=`Closest approach: ${Math.max(0,Math.round(entry.distance||0))} units above the surface.`;
    }else if(entry.type==='station'){
      heading.textContent=`Holding position near ${name}`;
      detail.textContent=entry.worldId==='earth'?'Earth approach complete · parked and ready to land.':`Autopilot arrival · ${Math.max(0,Math.round(entry.distance||0))} units above the surface.`;
    }else{
      heading.textContent=entry.source==='ring'?(entry.broken?'Ring particle fractured':'Ring particle impact'):entry.broken?'Asteroid fractured':'Asteroid impact';
      detail.textContent=entry.broken
        ?`The ${entry.source==='ring'?'ice particle':'rock'} broke into drifting fragments at ${Math.max(0,Math.round(entry.speed||0))} units/s.`
        :`The ship deflected a larger rock at ${Math.max(0,Math.round(entry.speed||0))} units/s.`;
    }
    content.append(meta,heading,detail);article.append(content);list.append(article);
  }
}

function renderPhotoGallery() {
  const gallery=document.querySelector('#photoEntries');
  if(!gallery)return;
  gallery.replaceChildren();
  document.querySelector('#photosTab').textContent=`Photo gallery (${photos.length})`;
  if(!photos.length){
    const empty=document.createElement('p');
    empty.className='log-empty';
    empty.textContent='Frame a view and press T, or use Take photo during flight.';
    gallery.append(empty);
    return;
  }
  for(const photo of photos){
    const card=document.createElement('article');card.className='photo-card';
    const imageButton=document.createElement('button');imageButton.type='button';imageButton.className='photo-card-image-button';imageButton.setAttribute('aria-label','View photo');
    const image=document.createElement('img');image.src=photo.image;image.alt='Photo taken during space flight';
    imageButton.append(image);
    imageButton.addEventListener('click',()=>openPhotoViewer(photo,imageButton));
    const details=document.createElement('div');details.className='photo-details';
    const world=destinations.find(item=>item.id===photo.worldId);
    const title=document.createElement('strong');
    title.textContent=world?(isWorldLocked(world.id)?'Unidentified object':world.name):'Open space';
    const date=document.createElement('time');date.dateTime=new Date(photo.at).toISOString();date.textContent=new Date(photo.at).toLocaleString();
    const actions=document.createElement('div');actions.className='photo-actions';
    const download=document.createElement('a');download.href=photo.image;download.download=`odyssey-${photo.at}.jpg`;download.textContent='Download';
    const remove=document.createElement('button');remove.type='button';remove.textContent='Delete';remove.setAttribute('aria-label',`Delete photo from ${date.textContent}`);
    remove.addEventListener('click',()=>{
      const next=photos.filter(item=>item.id!==photo.id);
      try{localStorage.setItem(photoKey(),JSON.stringify(next));photos=next;renderPhotoGallery();setLogTab('photos');}
      catch{photoFeedback('Could not update the gallery');}
    });
    actions.append(download,remove);
    details.append(title,date,actions);
    card.append(imageButton,details);gallery.append(card);
  }
}

function openPhotoViewer(photo,trigger) {
  lastPhotoTrigger=trigger;
  const world=destinations.find(item=>item.id===photo.worldId);
  document.querySelector('#photoViewerTitle').textContent=world?(isWorldLocked(world.id)?'Unidentified object':world.name):'Open space';
  document.querySelector('#photoViewerDate').textContent=new Date(photo.at).toLocaleString();
  document.querySelector('#photoViewerImage').src=photo.image;
  const download=document.querySelector('#photoViewerDownload');
  download.href=photo.image;
  download.download=`odyssey-${photo.at}.jpg`;
  document.querySelector('#photoViewer').hidden=false;
  document.querySelector('#closePhotoViewer').focus({preventScroll:true});
}

function closePhotoViewer() {
  const viewer=document.querySelector('#photoViewer');
  if(viewer.hidden)return;
  viewer.hidden=true;
  document.querySelector('#photoViewerImage').removeAttribute('src');
  lastPhotoTrigger?.focus({preventScroll:true});
  lastPhotoTrigger=null;
}

function setLogTab(tab) {
  const showPhotos=tab==='photos';
  document.querySelector('#logTab').setAttribute('aria-selected',String(!showPhotos));
  document.querySelector('#photosTab').setAttribute('aria-selected',String(showPhotos));
  document.querySelector('#logEntries').hidden=showPhotos;
  document.querySelector('#photoEntries').hidden=!showPhotos;
  const photoCount=document.getElementById('logCount');
  photoCount.hidden=!showPhotos;
  photoCount.textContent=showPhotos?`${photos.length} ${photos.length===1?'PHOTO':'PHOTOS'}`:'';
}

function openLog() {
  if(introActive||returningToIntro)return;
  keys.clear();
  renderCaptainLog();
  renderPhotoGallery();
  setLogTab('log');
  document.querySelector('#logOverlay').hidden=false;
  document.querySelector('#closeLog').focus({preventScroll:true});
}

function closeLog() {
  if(document.querySelector('#logOverlay').hidden)return;
  document.querySelector('#logOverlay').hidden=true;
  const bottomLog=document.getElementById('surfaceLog');
  const trigger=bottomLog.getClientRects().length?bottomLog:document.getElementById('logButton');
  (trigger.getClientRects().length?trigger:canvas).focus({preventScroll:true});
}

function setupControls() {
  let mouseDrag=null;
  let lookDistance=0;
  const canLook=()=>!introActive&&!introDive&&!returningToIntro&&!surfaceEntryPending&&!modalOpen();
  function stopLooking(){
    const pointerId=mouseDrag?.id;mouseDrag=null;
    canvas.classList.remove('looking');
    if(pointerId!==undefined&&canvas.hasPointerCapture(pointerId))canvas.releasePointerCapture(pointerId);
  }
  resetMouseLook=stopLooking;
  canvas.addEventListener('pointerdown',event=>{
    if(event.pointerType==='touch'||event.button!==0||!canLook())return;
    if(autopilotTarget&&!previewTarget&&!earthSurface?.active)return;
    lookDistance=0;
    mouseDrag={id:event.pointerId,x:event.clientX,y:event.clientY};
    canvas.setPointerCapture(event.pointerId);
    canvas.classList.add('looking');canvas.focus({preventScroll:true});event.preventDefault();
  });
  canvas.addEventListener('pointermove',event=>{
    if(!mouseDrag||event.pointerId!==mouseDrag.id)return;
    if(!canLook()||!(event.buttons&1)){stopLooking();return;}
    const dx=event.clientX-mouseDrag.x,dy=event.clientY-mouseDrag.y;
    lookDistance+=Math.hypot(dx,dy);
    mouseDrag.x=event.clientX;mouseDrag.y=event.clientY;
    if(cabinActive)shipCabin.drag(dx,dy);
    else if(earthSurface?.active)earthSurface.drag(dx,dy);
    else if(previewTarget)previewOrbitTargetAngle-=dx*.006;
    else if(!autopilotTarget){
      discoveryDrift=false;targetYaw-=dx*.006;
      targetPitch=THREE.MathUtils.clamp(targetPitch-dy*.004,-maxManualPitch,maxManualPitch);
    }
    event.preventDefault();
  });
  canvas.addEventListener('click',event=>{
    if(!cabinActive||modalOpen()||event.button!==0||lookDistance>5)return;
    shipCabin.point(event.clientX,event.clientY,canvas.getBoundingClientRect());shipCabin.activatePointedControl();
  });
  for(const event of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(event,stopLooking);
  window.addEventListener('blur',stopLooking);
  const prevent=new Set(['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space']);
  const manualCodes=new Set(['KeyW','KeyS','KeyA','KeyD','KeyQ','KeyE','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','ShiftLeft','ShiftRight']);
  document.addEventListener('keydown',event=>{
    if(menuHeldKeys.has(event.code)){event.preventDefault();return;}
    if(document.querySelector('.updates-dialog[open]'))return;
    if(surfaceEntryPending)return;
    if(earthMap.active){
      if(blockingModalOpen())return;
      const editing=event.target instanceof HTMLInputElement||event.target instanceof HTMLSelectElement||event.target instanceof HTMLTextAreaElement||event.target.isContentEditable;
      if(editing)return;
      if(event.code==='Escape'||event.code==='KeyM'&&!event.ctrlKey&&!event.metaKey&&!event.altKey){event.preventDefault();if(!event.repeat)earthMap.close();return;}
      if(event.ctrlKey||event.metaKey||event.altKey)return;
      if(event.code==='KeyH'&&!event.repeat&&earthSurface?.mode==='walking'&&!earthSurface.factOpen){event.preventDefault();earthSurface.toggleHoverboard();return;}
      if(event.code==='KeyE'&&!event.repeat){event.preventDefault();earthSurface?.activate();return;}
      if(['KeyW','KeyS','KeyA','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','ShiftLeft','ShiftRight','Space','KeyJ'].includes(event.code)){
        event.preventDefault();keys.add(event.code);
        if(['Space','KeyJ'].includes(event.code)&&!event.repeat)earthSurface?.requestJump(event.code);
      }
      return;
    }
    if(backpack.active&&event.code==='Escape'){event.preventDefault();backpack.close();return;}
    if(event.code==='KeyH'&&!event.repeat&&!event.ctrlKey&&!event.metaKey&&!event.altKey&&earthSurface?.active&&earthSurface.mode==='walking'&&!modalOpen()&&!earthSurface.factOpen&&!(event.target instanceof HTMLInputElement||event.target instanceof HTMLSelectElement||event.target instanceof HTMLTextAreaElement||event.target.isContentEditable)){event.preventDefault();earthSurface.toggleHoverboard();return;}
    if(event.code==='KeyB'&&!event.repeat&&!event.ctrlKey&&!event.metaKey&&!event.altKey&&earthSurface?.active&&earthSurface.mode==='walking'&&!modalOpen()&&!earthSurface.factOpen&&!(event.target instanceof HTMLInputElement||event.target instanceof HTMLSelectElement||event.target instanceof HTMLTextAreaElement||event.target.isContentEditable)){event.preventDefault();backpack.toggle();return;}
    if(earthSurface?.active&&!modalOpen()&&event.code==='Escape'){
      if(earthSurface.factOpen){earthSurface.closeFact();return;}
      openExit();
      return;
    }
    if(event.code==='Escape') {
      if(unlockCinematicActive){endUnlockCinematic(true);return;}
      if(!document.querySelector('#photoViewer').hidden)closePhotoViewer();
      else if(!document.querySelector('#exitOverlay').hidden)closeExit();
      else if(!document.querySelector('#logOverlay').hidden)closeLog();
      else if(!document.querySelector('#voyageOverlay').hidden)closeVoyages();
      else if(!document.querySelector('#helpOverlay').hidden)closeHelp();
      else if(!document.querySelector('#settingsOverlay').hidden)closeSettings();
      else if(cabinActive){menuHeldKeys.add('Escape');closeShipCabin();}
      else if(previewTarget)exitPreview();
      else if(!introActive)openExit();
      return;
    }
    if(introActive)return;
    if(event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement || event.target instanceof HTMLTextAreaElement || !document.querySelector('#helpOverlay').hidden || !document.querySelector('#logOverlay').hidden || !document.querySelector('#voyageOverlay').hidden || !document.querySelector('#settingsOverlay').hidden || !document.querySelector('#exitOverlay').hidden)return;
    if(cabinActive&&modalOpen())return;
    if(event.code==='KeyM'&&!event.repeat&&!event.ctrlKey&&!event.metaKey&&!event.altKey&&earthSurface?.active&&!modalOpen()){event.preventDefault();earthMap.toggle();return;}
    if(event.code==='KeyI'&&!event.repeat&&!event.ctrlKey&&!event.metaKey&&!event.altKey){event.preventDefault();openShipCabin();return;}
    if(event.code==='KeyL'&&!event.repeat&&!event.ctrlKey&&!event.metaKey&&!event.altKey){openLog();return;}
    if(event.code==='KeyT'&&!event.repeat&&!event.ctrlKey&&!event.metaKey&&!event.altKey){requestPhoto();return;}
    if(cabinActive){
      if(event.ctrlKey||event.metaKey||event.altKey)return;
      if(['KeyW','KeyS','KeyA','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','ShiftLeft','ShiftRight'].includes(event.code)){event.preventDefault();keys.add(event.code);}
      if(event.code==='KeyE'&&!event.repeat){event.preventDefault();menuHeldKeys.add('KeyE');if(!shipCabin.activatePointedControl()&&shipCabin.nearCockpit)closeShipCabin();}
      return;
    }
    if(earthSurface?.active){
      if(event.ctrlKey||event.metaKey||event.altKey)return;
      if(['KeyW','KeyS','KeyA','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space','KeyJ','ShiftLeft','ShiftRight'].includes(event.code)){event.preventDefault();keys.add(event.code);}
      if(['Space','KeyJ'].includes(event.code)&&!event.repeat)earthSurface.requestJump(event.code);
      if(event.code==='KeyR'&&!event.ctrlKey&&!event.metaKey&&!event.altKey){event.preventDefault();keys.add('KeyR');}
      if(event.code==='KeyE'&&!event.repeat&&earthSurface.mode==='walking')earthSurface.activate();
      if(event.code==='KeyC'&&!event.repeat)earthSurface.setView(earthSurface.viewMode==='chase'?'first-person':'chase');
      return;
    }
    if(unlockCinematicActive&&event.code!=='KeyR')endUnlockCinematic(true);
    if(previewTarget&&!event.ctrlKey&&!event.metaKey&&!event.altKey&&(event.code==='Comma'||event.code==='Period')){
      event.preventDefault();
      if(!event.repeat)rotatePreview(event.code==='Comma'?-1:1);
      return;
    }
    if(prevent.has(event.code))event.preventDefault();
    if(event.code==='KeyC' && !event.repeat) {
      const modes=['first-person','chase'];
      setCameraMode(modes[(modes.indexOf(cameraMode)+1)%modes.length]);
    }
    if(event.code==='KeyP' && !event.repeat){toggleAutopilot();return;}
    if(event.code==='KeyR'&&!event.ctrlKey&&!event.metaKey&&!event.altKey){event.preventDefault();keys.add('KeyR');return;}
    if(event.code==='KeyF' && !event.repeat && !event.ctrlKey && !event.metaKey && !event.altKey){
      if(previewTarget){setGuideHidden(!guideHidden);return;}
      const hit=pointedPlanet();
      const id=hit?.object.userData.id;
      if(!guideHidden&&(!id||id===selectedId))setGuideHidden(true);
      else if(id&&isWorldLocked(id))setGuideHidden(true);
      else if(id){
        selectPlanet(id);
        showGuide();
      }
      return;
    }
    if(discoveryDrift&&manualCodes.has(event.code))discoveryDrift=false;
    if(previewTarget&&manualCodes.has(event.code))exitPreview();
    if(autopilotTarget&&manualCodes.has(event.code)){event.preventDefault();return;}
    else if(autopilotMessage.startsWith('Arrived')&&manualCodes.has(event.code)){autopilotMessage='Manual flight';updateAutopilotUI();}
    keys.add(event.code);
  });
  document.addEventListener('keyup',event=>{keys.delete(event.code);menuHeldKeys.delete(event.code);});
  document.querySelector('#app').addEventListener('pointerdown',()=>{if(unlockCinematicActive)endUnlockCinematic(true);});
  window.addEventListener('blur',()=>{keys.clear();menuHeldKeys.clear();});
  document.querySelectorAll('[data-camera]').forEach(button=>button.addEventListener('click',()=>setCameraMode(button.dataset.camera)));
  document.querySelector('#autopilotButton').addEventListener('click',toggleAutopilot);
  document.querySelector('#discoveryToggle').addEventListener('click',()=>{
    const open=document.querySelector('#discoveryPanel').hidden;
    setDiscoveryOpen(open);
    if(open&&!document.querySelector('#discoveryPanel').hidden){
      document.querySelector('#discoveryHeading').scrollIntoView({
        block:'nearest',
        behavior:reducedMotion.matches?'auto':'smooth',
      });
    }
  });
  document.querySelector('#discoveryInspect').addEventListener('click',()=>selectPlanet(selectedId,true));
  document.querySelector('#returnToShip').addEventListener('click',exitPreview);
  document.querySelector('#helpButton').addEventListener('click',openHelp);
  document.querySelector('#logButton').addEventListener('click',openLog);
  document.querySelector('#surfaceLog').addEventListener('click',openLog);
  document.querySelector('#takePhoto').addEventListener('click',requestPhoto);
  document.querySelector('#logTab').addEventListener('click',()=>setLogTab('log'));
  document.querySelector('#photosTab').addEventListener('click',()=>setLogTab('photos'));
  document.querySelector('#closePhotoViewer').addEventListener('click',closePhotoViewer);
  document.querySelector('#photoViewer').addEventListener('click',event=>{if(event.target.id==='photoViewer')closePhotoViewer();});
  document.querySelector('#closeLog').addEventListener('click',closeLog);
  document.querySelector('#logOverlay').addEventListener('click',event=>{if(event.target.id==='logOverlay')closeLog();});
  document.querySelector('#closeHelp').addEventListener('click',closeHelp);
  document.querySelector('#helpOverlay').addEventListener('click',event=>{if(event.target.id==='helpOverlay')closeHelp();});
  document.querySelector('#graphicsQuality').value=renderScale.quality;
  updateGraphicsQualityHint();
  document.querySelector('#graphicsQuality').addEventListener('change',event=>{
    renderScale.setQuality(event.target.value);
    earthSurface?.setGraphicsQuality(renderScale.quality,renderScale.value);
    renderer.setPixelRatio(scenePixelRatio());
    updateGraphicsQualityHint();
    try{localStorage.setItem('odyssey-graphics-quality',renderScale.quality);}catch{}
  });
  const shadowsInput=document.querySelector('#shadowsEnabledInput');
  shadowsInput.checked=shadowsEnabled;
  shadowsInput.addEventListener('change',()=>{
    shadowsEnabled=shadowsInput.checked;
    renderer.shadowMap.enabled=shadowsEnabled;renderer.shadowMap.needsUpdate=true;
    const materials=new Set();
    for(const world of [scene,earthSurface?.scene,shipCabin?.scene])world?.traverse(object=>{
      for(const material of (Array.isArray(object.material)?object.material:object.material?[object.material]:[]))materials.add(material);
    });
    for(const material of materials)material.needsUpdate=true;
    try{localStorage.setItem('odyssey-shadows-enabled',shadowsEnabled?'on':'off');}catch{}
  });
  document.querySelector('#settingsButton').addEventListener('click',openSettings);
  document.querySelector('#introSettingsButton').addEventListener('click',openSettings);
  document.querySelector('#closeSettings').addEventListener('click',closeSettings);
  document.querySelector('#settingsOverlay').addEventListener('click',event=>{if(event.target.id==='settingsOverlay')closeSettings();});
  document.querySelector('#settingsExitButton').addEventListener('click',openExit);
  document.querySelector('#cancelExit').addEventListener('click',closeExit);
  document.querySelector('#confirmExit').addEventListener('click',returnToIntro);
  document.querySelector('#exitOverlay').addEventListener('click',event=>{if(event.target.id==='exitOverlay')closeExit();});
  const settingsForm=document.getElementById('settingsForm');
  keepDialogFocus(settingsForm);
  settingsForm.addEventListener('submit',event=>{
    event.preventDefault();
    shipName=document.querySelector('#shipNameInput').value.trim().slice(0,20)||'Odyssey';
    pilotName=document.querySelector('#pilotNameInput').value.trim().slice(0,20)||'Leenard';
    updateNameReadout();
    try{localStorage.setItem('odyssey-names',JSON.stringify({shipName,pilotName}));}catch{}
    closeSettings();
  });
}

function openExit() {
  if(introActive||returningToIntro)return;
  exitFromSettings=!document.querySelector('#settingsOverlay').hidden;
  closeHelp(false);
  closeSettings(false);
  keys.clear();
  document.querySelector('#exitOverlay').hidden=false;
  document.querySelector('.exit-card').focus({preventScroll:true});
}

function closeExit() {
  if(document.querySelector('#exitOverlay').hidden)return;
  document.querySelector('#exitOverlay').hidden=true;
  if(exitFromSettings)openSettings();
  else canvas.focus({preventScroll:true});
  exitFromSettings=false;
}

function openHelp() {
  closeSettings(false);
  keys.clear();
  document.querySelector('#helpOverlay').hidden=false;
  document.querySelector('#closeHelp').focus();
}
function closeHelp(restoreFocus=true) {
  if(document.querySelector('#helpOverlay').hidden)return;
  document.querySelector('#helpOverlay').hidden=true;
  if(restoreFocus)document.querySelector('#helpButton').focus({preventScroll:true});
}

function updateNameReadout() {
  document.querySelector('#pilotNameReadout').textContent=pilotName;
  document.querySelector('#logTitle').textContent=`Captain ${pilotName}'s Log`;
  document.querySelector('#shipNameInput').value=shipName;
  document.querySelector('#pilotNameInput').value=pilotName;
}

function loadNames() {
  try {
    const saved=JSON.parse(localStorage.getItem('odyssey-names')||'{}');
    if(typeof saved.shipName==='string')shipName=saved.shipName.trim().slice(0,20)||'Odyssey';
    if(typeof saved.pilotName==='string')pilotName=saved.pilotName.trim().slice(0,20)||'Leenard';
  } catch {}
  updateNameReadout();
}

function openSettings(event) {
  const fromTitle=event?.currentTarget?.id==='introSettingsButton';
  if((introActive&&!fromTitle)||document.querySelector('#app').classList.contains('loading-mode'))return;
  settingsReturnFocus=document.getElementById(fromTitle?'introSettingsButton':'settingsButton');
  if(fromTitle)document.getElementById('introOverlay').inert=true;
  closeHelp(false);
  document.querySelector('#settingsExitButton').hidden=introActive;
  for(const code of keys)menuHeldKeys.add(code);
  keys.clear();
  updateNameReadout();
  document.querySelector('#settingsOverlay').hidden=false;
  document.querySelector('#settingsForm').focus({preventScroll:true});
}

function closeSettings(restoreFocus=true) {
  if(document.querySelector('#settingsOverlay').hidden)return;
  document.querySelector('#settingsOverlay').hidden=true;
  if(settingsReturnFocus?.id==='introSettingsButton')document.getElementById('introOverlay').inert=false;
  if(restoreFocus)settingsReturnFocus?.focus({preventScroll:true});
}

function autopilotGuidance(dt,activeTime=dt) {
  const body=autopilotTarget;
  const target=body.group.position;
  if(autopilotLastTargetPosition&&dt>0){
    autopilotTargetVelocity.copy(target).sub(autopilotLastTargetPosition).divideScalar(dt);
    autopilotTargetVelocity.clampLength(0,40);
  }else autopilotTargetVelocity.set(0,0,0);
  autopilotLastTargetPosition??=target.clone();
  autopilotLastTargetPosition.copy(target);
  const surfaceDistance=shipPosition.distanceTo(target)-body.data.radius;
  const viewingDistance=body.data.id==='saturn'?body.data.radius*1.5:Math.max(10.5,body.data.radius*.45);
  autopilotProgress??=createAutopilotProgress(Math.max(0,surfaceDistance-viewingDistance));
  if(autopilotRecoveryTime>0||autopilotProgress.advance(activeTime,Math.max(0,surfaceDistance-viewingDistance))){
    const startingRecovery=autopilotRecoveryTime===0;
    autopilotRecoveryTime+=activeTime;
    velocity.set(0,0,0);
    if(startingRecovery){
      autopilotMessage='Reacquiring a safe arrival approach';
      updateAutopilotUI();
      document.getElementById('sceneCurtain').classList.add('covered');
    }
    if(autopilotRecoveryTime>=.35){
      const solids=[{position:sunMesh.position,radius:sunRadius+3},
        ...bodies.filter(other=>other!==body).map(other=>({position:other.group.position,radius:other.data.radius+3})),
        ...asteroidObstacles.filter(rock=>rock.alive)];
      let parking=null;
      for(let scale=1;scale<=4&&!parking;scale++){
        const radius=(body.data.radius+viewingDistance)*scale;
        for(let i=0;i<48;i++){
          const y=1-2*i/48,angle=i*2.399963229728653;
          const offset=new THREE.Vector3(Math.cos(angle)*Math.sqrt(1-y*y),y,Math.sin(angle)*Math.sqrt(1-y*y)).multiplyScalar(radius);
          const candidate=target.clone().add(offset);
          if(solids.every(o=>candidate.distanceTo(o.position)>o.radius+2)){parking=candidate;break;}
        }
      }
      parking??=new THREE.Vector3(target.x,Math.max(target.y+body.data.radius+viewingDistance,...solids.map(o=>o.position.y+o.radius+20)),target.z);
      shipPosition.copy(parking);
      stopAutopilot(`Arrived near ${body.data.name}`);
      showArrivalPreview(body);
      cameraTransition=null;
      updateCamera(0,true);
    }
    return null;
  }
  if(surfaceDistance<=viewingDistance+.5) {
    velocity.set(0,0,0);
    stopAutopilot(`Arrived near ${body.data.name}`);
    showArrivalPreview(body);
    return null;
  }
  autopilotWaypointAge+=dt;
  if(autopilotWaypoint&&(shipPosition.distanceTo(autopilotWaypoint)<4||autopilotWaypointAge>10)){
    autopilotWaypoint=autopilotWaypointExit;autopilotWaypointExit=null;autopilotWaypointAge=0;
  }
  if(!autopilotWaypoint) {
    const route=target.clone().sub(shipPosition);
    const routeLength=route.length();
    const forward=route.clone().normalize();
    let blocking=null;
    let nearestAlong=Infinity;
    for(const obstacle of [{position:new THREE.Vector3(),radius:sunRadius+2},...bodies.filter(other=>other!==body).map(other=>({position:other.group.position,radius:other.data.radius+flightScale.clearance})),...asteroidObstacles.filter(rock=>rock.alive)]) {
      if(obstacle.alive===false)continue;
      const along=obstacle.position.clone().sub(shipPosition).dot(forward);
      if(along<0||along>routeLength||along>=nearestAlong)continue;
      const closest=shipPosition.clone().addScaledVector(forward,along);
      if(closest.distanceTo(obstacle.position)>obstacle.radius+6)continue;
      blocking=obstacle;
      nearestAlong=along;
    }
    if(blocking){
      const lateral=new THREE.Vector3(-forward.z,0,forward.x);
      if(lateral.lengthSq()<1e-4)lateral.set(Math.cos(yaw),0,-Math.sin(yaw));
      lateral.normalize();
      if(lateral.dot(shipPosition.clone().sub(blocking.position))<0)lateral.negate();
      autopilotWaypoint=blocking.position.clone().addScaledVector(lateral,blocking.radius+11).addScaledVector(forward,-blocking.radius-5);
      autopilotWaypointExit=blocking.position.clone().addScaledVector(lateral,blocking.radius+11).addScaledVector(forward,blocking.radius+8);
      autopilotWaypoint.y=Math.max(shipPosition.y,7);
      autopilotWaypointExit.y=autopilotWaypoint.y;
      autopilotWaypointAge=0;
    }
  }
  const remainingDistance=Math.max(0,surfaceDistance-viewingDistance);
  const leadTime=Math.min(4,remainingDistance/48);
  const aim=autopilotWaypoint||target.clone().addScaledVector(autopilotTargetVelocity,leadTime);
  const toward=aim.clone().sub(shipPosition).normalize();
  const horizontalDistance=Math.hypot(aim.x-shipPosition.x,aim.z-shipPosition.z);
  const verticalDistance=Math.abs(aim.y-shipPosition.y);
  if(horizontalDistance>Math.max(8,verticalDistance*.12)){
    const desiredYaw=Math.atan2(-toward.x,-toward.z);
    targetYaw=yaw+Math.atan2(Math.sin(desiredYaw-yaw),Math.cos(desiredYaw-yaw));
  }else targetYaw=yaw;
  targetPitch=THREE.MathUtils.clamp(Math.atan2(aim.y-shipPosition.y,horizontalDistance),-maxAutopilotPitch,maxAutopilotPitch);
  const remaining=autopilotWaypoint?shipPosition.distanceTo(autopilotWaypoint):surfaceDistance-viewingDistance;
  const speed=THREE.MathUtils.clamp(remaining*.65,.8,48);
  return {toward,speed,targetVelocity:autopilotWaypoint?null:autopilotTargetVelocity};
}

function moveShip(dt,activeTime=dt) {
  if(document.hidden){velocity.set(0,0,0);return;}
  if(returningToIntro){velocity.set(0,0,0);boostAmount=0;return;}
  if(introDive){velocity.set(0,0,0);boostAmount=0;return;}
  if(introActive){velocity.set(0,0,0);boostAmount=0;return;}
  if(parkedTarget&&!autopilotTarget&&!modalOpen()&&['KeyW','KeyS','KeyA','KeyD','KeyQ','KeyE','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].some(code=>keys.has(code))){
    parkedTarget=null; arrivalPreview=false;
  }
  if(parkedTarget&&!autopilotTarget){
    shipPosition.copy(parkedTarget.group.position).add(parkedOffset);
    velocity.set(0,0,0);
    boostAmount=THREE.MathUtils.damp(boostAmount,0,5,dt);
    targetPitch=0;
    pitch=THREE.MathUtils.damp(pitch,0,3,dt);
    bank=THREE.MathUtils.damp(bank,0,5,dt);
    return;
  }
  if(!document.querySelector('#helpOverlay').hidden || !document.querySelector('#logOverlay').hidden || !document.querySelector('#voyageOverlay').hidden || !document.querySelector('#settingsOverlay').hidden || !document.querySelector('#exitOverlay').hidden){velocity.multiplyScalar(Math.exp(-6*dt));bank*=Math.exp(-7*dt);boostAmount=THREE.MathUtils.damp(boostAmount,0,5,dt);return;}
  const guidance=autopilotTarget?autopilotGuidance(dt,activeTime):null;
  if(parkedTarget||autopilotRecoveryTime>0)return;
  if(!autopilotTarget) {
    const reverseSteering=keys.has('KeyS')&&!keys.has('KeyW')?-1:1;
    if(keys.has('KeyA')||keys.has('ArrowLeft'))targetYaw+=dt*1.35*reverseSteering;
    if(keys.has('KeyD')||keys.has('ArrowRight'))targetYaw-=dt*1.35*reverseSteering;
    const pitchInput=Number(keys.has('KeyQ')||keys.has('ArrowUp'))-Number(keys.has('KeyE')||keys.has('ArrowDown'));
    if(pitchInput)targetPitch=THREE.MathUtils.clamp(targetPitch+pitchInput*dt*1.1,-maxManualPitch,maxManualPitch);
    else {
      targetPitch=THREE.MathUtils.damp(targetPitch,0,1.6,dt);
      if(Math.abs(targetPitch)<.002)targetPitch=0;
    }
  }
  const previousYaw=yaw;
  if(autopilotTarget){
    const yawError=Math.atan2(Math.sin(targetYaw-yaw),Math.cos(targetYaw-yaw));
    const pitchError=targetPitch-pitch;
    yaw+=THREE.MathUtils.clamp(yawError*(1-Math.exp(-3*dt)),-1.1*dt,1.1*dt);
    pitch+=THREE.MathUtils.clamp(pitchError*(1-Math.exp(-3*dt)),-.85*dt,.85*dt);
  }else{
    yaw=THREE.MathUtils.damp(yaw,targetYaw,reducedMotion.matches?22:12,dt);
    pitch=THREE.MathUtils.damp(pitch,targetPitch,reducedMotion.matches?22:7,dt);
  }
  const turnRate=dt>0?(yaw-previousYaw)/dt:0;
  const desiredBank=reducedMotion.matches?0:THREE.MathUtils.clamp(turnRate*.13,-.22,.22);
  bank=THREE.MathUtils.damp(bank,desiredBank,6,dt);
  shipRotation.set(pitch,yaw,bank,'YXZ');
  direction.set(0,0,-1).applyEuler(shipRotation);
  desiredVelocity.set(0,0,0);
  if(autopilotTarget&&guidance) {
    const alignment=direction.dot(guidance.toward);
    desiredVelocity.copy(guidance.toward).multiplyScalar(guidance.speed*THREE.MathUtils.clamp((alignment-.7)/.3,.25,1));
    if(guidance.targetVelocity)desiredVelocity.add(guidance.targetVelocity).clampLength(0,60);
    const boostTarget=THREE.MathUtils.clamp((desiredVelocity.length()-10)/38,0,1);
    boostAmount=THREE.MathUtils.damp(boostAmount,boostTarget,3.2,dt);
  } else if(discoveryDrift) {
    const nearestSurface=Math.min(...bodies.map(body=>shipPosition.distanceTo(body.group.position)-body.data.radius));
    const coastSpeed=THREE.MathUtils.clamp((nearestSurface-100)*.1,0,22);
    desiredVelocity.copy(direction).multiplyScalar(coastSpeed);
    if(coastSpeed===0)discoveryDrift=false;
  } else {
    if(keys.has('KeyW'))desiredVelocity.add(direction);
    if(keys.has('KeyS'))desiredVelocity.sub(direction);
    const forwardOnly=keys.has('KeyW')&&!keys.has('KeyS');
    const boostPressed=forwardOnly&&(keys.has('ShiftLeft')||keys.has('ShiftRight'));
    boostAmount=keys.has('KeyS')?0:THREE.MathUtils.damp(boostAmount,boostPressed?1:0,boostPressed?3.2:2.1,dt);
    if(desiredVelocity.lengthSq()>0)desiredVelocity.normalize().multiplyScalar(forwardOnly?14+boostAmount*29:14);
  }
  velocity.lerp(desiredVelocity,1-Math.exp(-4.6*dt));
  const next=shipPosition.clone().addScaledVector(velocity,dt);
  const solidBodies=[{position:new THREE.Vector3(),radius:sunRadius+2},...bodies.map(b=>({position:b.group.position,radius:b.data.radius+flightScale.clearance}))];
  if(solidBodies.some(o=>next.distanceToSquared(o.position)<o.radius*o.radius)){
    velocity.set(0,0,0);
    discoveryDrift=false;
    if(autopilotTarget){autopilotWaypoint=null;autopilotWaypointExit=null;autopilotProgress?.contact();}
    return;
  }
  const contacts=[];
  for(const rock of [...asteroidRocks,...saturnShards]){
    if(!rock.alive||!rock.initialized&&rock.origin==='ring')continue;
    const previous=rock.previousPosition??rock.position;
    const reach=rock.radius+velocity.length()*dt+previous.distanceTo(rock.position);
    if(shipPosition.distanceToSquared(previous)>reach*reach)continue;
    const contact=rockContact(shipPosition,next,previous,rock.radius,rock.position);
    if(contact)contacts.push({rock,contact});
  }
  contacts.sort((a,b)=>a.contact.fraction-b.contact.fraction);
  for(const {rock,contact} of contacts)if(hitAsteroid(rock,contact,dt))return;
  for(const body of bodies){
    if(!getVisitSite(body.data.id))continue;
    const distance=next.distanceTo(body.group.position)-body.data.radius,limit=visitApproachLimit(body);
    if(distance>limit+15){visitApproaches.delete(body.data.id);if(body.data.id==='earth'){earthApproachReady=false;earthApproachDistance=0;}}
    else if(!autopilotTarget&&!discoveryDrift&&!previewTarget&&distance<=limit&&(keys.has('KeyW')||keys.has('KeyS'))){
      const travelled=Math.min(4,(visitApproaches.get(body.data.id)||0)+shipPosition.distanceTo(next));
      visitApproaches.set(body.data.id,travelled);
      if(body.data.id==='earth'&&travelled>=4)earthApproachReady=true;
    }
  }
  shipPosition.copy(next);
}

function clearShipBodyOverlaps() {
  if(introActive||introDive||returningToIntro)return;
  let cleared=clearBodyOverlap(shipPosition,velocity,sunMesh.position,sunRadius+2);
  for(const body of bodies){
    if(clearBodyOverlap(shipPosition,velocity,body.group.position,body.data.radius+flightScale.clearance))cleared=true;
  }
  if(cleared){
    discoveryDrift=false;
    parkedTarget=null;
    arrivalPreview=false;
    if(autopilotTarget){autopilotWaypoint=null;autopilotWaypointExit=null;autopilotProgress?.contact();}
  }
}

function updateBodies(elapsed,dt) {
  sunMesh.rotation.y+=dt*.025;
  bodies.forEach(({data,group,mesh,clouds})=>{
    if(data.id==='moon')return;
    if(data.id==='comet')return;
    data.angle+=dt*data.speed;
    group.position.set(Math.cos(data.angle)*data.orbit*worldScale,0,Math.sin(data.angle)*data.orbit*worldScale);
    mesh.rotation.y+=dt*.08;
    if(clouds)clouds.rotation.y+=dt*.09;
  });
  const earth=bodies.find(body=>body.data.id==='earth');
  moonBody.group.position.copy(earth.group.position).add(new THREE.Vector3(Math.cos(elapsed*.14)*moonOrbitRadius,0,Math.sin(elapsed*.14)*moonOrbitRadius));
  moonBody.mesh.rotation.y+=dt*.04;
}

function updateHud(elapsed) {
  if(elapsed-lastHudUpdate<.08)return;
  lastHudUpdate=elapsed;
  updateLandingUI();
  updateCabinUI();
  if(!document.querySelector('#settingsOverlay').hidden)document.querySelector('#musicNowPlaying').textContent=musicPlaybackLabel();
  const nearest=bodies.reduce((best,body)=>{
    const distance=Math.max(0,shipPosition.distanceTo(body.group.position)-body.data.radius);
    return distance<best.distance?{body,distance}:best;
  },{body:null,distance:Infinity});
  document.querySelector('#speedReadout').textContent=Math.round(velocity.length()).toString();
  document.querySelector('#nearestReadout').textContent=isWorldLocked(nearest.body.data.id)?'Unknown':nearest.body.data.name;
  document.querySelector('#distanceReadout').textContent=parkedTarget?`Parked near ${parkedTarget.data.name}`:`${Math.round(nearest.distance)} units away`;
  if(autopilotTarget)document.querySelector('#autopilotStatus').textContent=autopilotRecoveryTime>0?autopilotMessage:modalOpen()?`Paused · close the menu to continue to ${autopilotTarget.data.name}`:`Flying to ${autopilotTarget.data.name} · ${Math.max(0,Math.round(shipPosition.distanceTo(autopilotTarget.group.position)-autopilotTarget.data.radius))} units`;
  let degrees=((THREE.MathUtils.radToDeg(yaw)%360)+360)%360;
  document.querySelector('#bearingReadout').textContent=`N ${String(Math.round(degrees)).padStart(3,'0')}°`;
  const bankDegrees=Math.round(Math.abs(THREE.MathUtils.radToDeg(bank)));
  const pitchDegrees=Math.round(Math.abs(THREE.MathUtils.radToDeg(pitch)));
  document.querySelector('#bankReadout').textContent=bankDegrees>2?`BANK ${bank>0?'LEFT':'RIGHT'} ${bankDegrees}°`:pitchDegrees>2?`NOSE ${pitch>0?'UP':'DOWN'} ${pitchDegrees}°`:'FREE FLIGHT';
  if(discoveryDrift)document.querySelector('#bankReadout').textContent='COASTING';
  if(boostAmount>.45)document.querySelector('#bankReadout').textContent='BOOST ENGAGED';
  if(autopilotTarget)document.querySelector('#bankReadout').textContent='AUTOPILOT';
  if(elapsed<impactFeedbackUntil)document.querySelector('#bankReadout').textContent=impactFeedbackText;
  if(selectedId==='comet')document.querySelector('#planetDistance').textContent=`${Math.round(cometBody.group.position.length())} units`;
  updateSignal();
  document.querySelector('.hud-arc').style.transform=`rotate(${THREE.MathUtils.radToDeg(bank)*.7}deg)`;
  const hit=pointedPlanet();
  const landmarkTarget=pointedLandmark(hit);
  const label=document.querySelector('#objectLabel');
  if(landmarkTarget){
    const {landmark,hit:featureHit}=landmarkTarget;
    const name=scannedLandmarks.has(landmark.id)?landmark.name:'Unidentified landmark';
    label.textContent=scannedLandmarks.has(landmark.id)?name:`${name} · ${shipPosition.distanceTo(featureHit.point)<=landmark.range?'Hold R to scan':'move closer to scan'}`;
  }else if(hit){
    const id=hit.object.userData.id;
    if(isWorldLocked(id)){
      label.textContent=`Unknown ${id==='comet'?'object':'world'} · ${scanRangeFor(id)?'Hold R to scan':'move closer to scan'}`;
    }else{
      const scanHint=gameMode==='discovery'?' · Scanned':'';
      label.textContent=`${hit.object.userData.name} · F ${!guideHidden&&selectedId===id?'close':'info'}${scanHint}`;
    }
  }else label.textContent='';
}

function updateSignal() {
  if(gameMode!=='discovery'||introActive||introDive||returningToIntro||previewTarget||unlockCinematicActive||
    !document.querySelector('#helpOverlay').hidden||!document.querySelector('#logOverlay').hidden||!document.querySelector('#voyageOverlay').hidden||!document.querySelector('#settingsOverlay').hidden||!document.querySelector('#exitOverlay').hidden){
    return;
  }
  const unknown=[{data:sunData,position:sunMesh.position},...bodies.map(body=>({data:body.data,position:body.group.position}))]
    .filter(body=>!scannedBodies.has(body.data.id));
  const target=unknown.reduce((best,body)=>{
    const distance=shipPosition.distanceTo(body.position)-body.data.radius;
    return distance<best.distance?{body,distance}:best;
  },{body:null,distance:Infinity});
  if(!target.body||target.distance>1500)return;
  const offset=temp.copy(target.body.position).sub(shipPosition);
  const targetYaw=Math.atan2(-offset.x,-offset.z);
  const angle=Math.atan2(Math.sin(targetYaw-yaw),Math.cos(targetYaw-yaw));
  const strength=THREE.MathUtils.clamp(1-target.distance/1500,0,1);
  shipAudio.signalPulse(strength,Math.sin(angle));
}

function resize() {
  const width=document.querySelector('#app').clientWidth,height=document.querySelector('#app').clientHeight;
  if(!width||!height||disposed||graphicsLost)return;
  const pixelRatio=scenePixelRatio();
  renderer.setDrawingBufferSize(width,height,pixelRatio);
  speedCanvas.width=Math.round(width*pixelRatio);
  speedCanvas.height=Math.round(height*pixelRatio);
  speedContext.setTransform(pixelRatio,0,0,pixelRatio,0,0);
  camera.aspect=width/height;camera.updateProjectionMatrix();
}

function drawBoostStreaks(elapsed) {
  const width=window.innerWidth,height=window.innerHeight;
  speedContext.clearRect(0,0,width,height);
  if(reducedMotion.matches||introActive||introDive||previewTarget||boostAmount<.08)return;
  const reach=Math.hypot(width,height)*.52;
  const intensity=boostAmount*boostAmount;
  speedContext.lineWidth=1;
  for(let i=0;i<24;i++) {
    const angle=hash(i,19)*Math.PI*2;
    const phase=(hash(i,23)+elapsed*(.22+hash(i,29)*.1))%1;
    const radius=(.12+phase*.8)*reach;
    const length=(12+phase*40)*intensity;
    const dx=Math.cos(angle),dy=Math.sin(angle);
    speedContext.strokeStyle=`rgba(220,236,245,${intensity*(.02+phase*.06)})`;
    speedContext.beginPath();
    speedContext.moveTo(width/2+dx*radius,height/2+dy*radius);
    speedContext.lineTo(width/2+dx*(radius+length),height/2+dy*(radius+length));
    speedContext.stroke();
  }
}

let introEffectsDt=0;
let worldEffectsReady=false;

function revealFirstFrame(){
  if(!firstFrameRendered){
    firstFrameRendered=true;
    requestAnimationFrame(()=>document.querySelector('#sceneCurtain').classList.remove('covered'));
  }
}

function renderScene(){renderer.render(scene,introActive?titleCamera:camera);revealFirstFrame();}

function animate() {
  if(disposed||graphicsLost)return;
  animationFrame=requestAnimationFrame(animate);
  const fps=frameRateMeter.tick(performance.now(),document.hidden);
  if(fps!==null)fpsValue.textContent=String(fps);
  const nextRenderScale=renderScale.tick(performance.now(),Boolean(earthSurface?.active)&&!document.hidden&&!blockingModalOpen()&&!earthSurface.factOpen);
  if(nextRenderScale!==null){renderer.setPixelRatio(scenePixelRatio());earthSurface?.setGraphicsQuality(renderScale.quality,renderScale.value);}
  const frameDelta=clock.getDelta();
  const dt=Math.min(frameDelta,.05);
  const elapsed=clock.elapsedTime;
  earthMap.update();
  backpack.update(Boolean(earthSurface?.active&&earthSurface.mode==='walking'),modalOpen()||Boolean(earthSurface?.factOpen),Boolean(earthSurface?.hoverboardEquipped));
  if(earthSurface?.active){
    shipAudio.setEarthWind(earthSurface.worldId==='earth'&&!document.hidden&&!blockingModalOpen()&&!earthSurface.factOpen);
    const mapDeployment=earthMap.deployment;
    earthSurface.update(dt,blockingModalOpen()||document.hidden||earthSurface.factOpen,mapDeployment);
    if(mapDeployment!==null&&mapDeployment<.56)earthMap.projectFrom(earthSurface.mapProjectionOrigin());
    shipAudio.setHoverboardSound(earthSurface.hoverboardEquipped&&!document.hidden&&!blockingModalOpen()&&!earthSurface.factOpen,earthSurface.hoverboardSpeed);
    speedContext.clearRect(0,0,speedCanvas.width,speedCanvas.height);
    shipAudio.update(0,0,true,false);
    renderer.render(earthSurface.scene,earthSurface.camera);
    revealFirstFrame();
    capturePhoto();
    captureLogSnapshots();
    if(elapsed-lastFlightSave>.5){saveFlightState();lastFlightSave=elapsed;}
    return;
  }
  shipAudio.setEarthWind(false);
  shipAudio.setHoverboardSound(false);
  if(introActive&&reducedMotion.matches)updateBodies(0,0);
  else updateBodies(elapsed,dt);
  if(cabinActive){
    introEffectsDt+=dt;
    if(introEffectsDt>=.1){updateComet(introEffectsDt);updateSaturnRings(elapsed,introEffectsDt);introEffectsDt=0;}
    const cabinTarget=parkedTarget;
    if(cabinTarget)shipPosition.copy(cabinTarget.group.position).add(parkedOffset);
    else shipPosition.copy(cabinHoldPosition);
    clearShipBodyOverlaps();
    parkedTarget=cabinTarget;
    if(cabinTarget)parkedOffset.copy(shipPosition).sub(cabinTarget.group.position);
    else cabinHoldPosition.copy(shipPosition);
    shipMesh.position.copy(shipPosition);
    shipCabin.update(dt,modalOpen()||document.hidden);
    updateCabinUI();
    speedContext.clearRect(0,0,speedCanvas.width,speedCanvas.height);
    shipAudio.update(0,0,true,false);
    if(!document.hidden){
      shipCabin.render(renderer,scene,shipMesh,shipPosition,parkedTarget?.group.position??null,parkedTarget?.data.radius??0,cabinOrientation);
      revealFirstFrame();
      capturePhoto();captureLogSnapshots();
    }
    if(elapsed-lastFlightSave>.5){saveFlightState();lastFlightSave=elapsed;}
    return;
  }
  introEffectsDt+=dt;
  // The title scene needs smooth ship and planet motion, but distant debris
  // and the comet's particle tail can update at 10 Hz until flight begins.
  if(!worldEffectsReady||!introActive||introEffectsDt>=.1){
    updateComet(introEffectsDt);
    updateSaturnRings(elapsed,introEffectsDt);
    updateAsteroids(introEffectsDt);
    introEffectsDt=0;
    worldEffectsReady=true;
  }
  if(introActive){
    updateCamera(dt);
    renderScene();
    return;
  }
  moveShip(dt,frameDelta);
  clearShipBodyOverlaps();
  updateVoyageProgress();
  updateFlybyLog();
  const thrust=!introActive&&!introDive&&!returningToIntro&&(Boolean(autopilotTarget)||keys.has('KeyW')||keys.has('KeyS'));
  shipAudio.update(velocity.length(),boostAmount,Boolean(previewTarget),thrust);
  updateCamera(dt);
  updateImpactCamera(dt);
  updateIdleShip(elapsed,dt);
  updateScanner(dt,elapsed);
  drawBoostStreaks(elapsed);
  updateHud(elapsed);
  if(!introActive&&elapsed-lastFlightSave>.5){saveFlightState();lastFlightSave=elapsed;}
  renderScene();
  capturePhoto();
  captureLogSnapshots();
}

let firstFrameRendered=false;
await createSolarSystem();
createShip();
titleCamera.layers.set(titleLayer);
setupStart();
loadDiscoveries();
buildPlanetList();
selectPlanet('earth');
loadNames();
setupControls();
setupLandingControls();
setupAudioControls();
setupDestinationToggle();
setupFieldGuide();
setupGameModes();
setupVoyages();
// Apply the saved mode after the discovery gate is active. This populates the
// guide in free exploration while keeping unscanned worlds masked in Discovery.
selectPlanet(selectedId);
setupIntro();
setupUpdates();
setupIntroDialog('updatesDialog','openUpdates');
setupIntroDialog('creditsDialog','openCredits');
resize();
window.addEventListener('resize',resize);
window.addEventListener('pagehide',saveFlightState);

async function prepareIntro() {
  const screen=document.querySelector('#loadingScreen');
  const status=document.querySelector('#loadingStatus');
  try{
    await nextFrame();
    status.textContent='Loading planetary surfaces…';
    // Field Guide photos are loaded on selection, independently of 3D maps.
    await Promise.all([
      waitForPlanetTextures((completed,total)=>setLoadingProgress(total?24+completed/total*41:65)),
      document.fonts.ready,
    ]);
    status.textContent='Preparing planet details…';
    setLoadingProgress(65);
    // Upload every material map before revealing the scene, even maps used
    // by planets outside the intro camera's view.
    const textures=new Set();
    scene.traverse(object=>{
      const materials=Array.isArray(object.material)?object.material:[object.material];
      for(const material of materials){
        if(!material)continue;
        for(const value of Object.values(material))if(value?.isTexture)textures.add(value);
      }
    });
    let uploaded=0;
    for(const texture of textures){
      while(graphicsLost&&!disposed)await nextFrame();
      if(disposed)return;
      renderer.initTexture(texture);
      setLoadingProgress(65+(++uploaded/textures.size)*25);
      await nextFrame();
    }
    status.textContent='Preparing the first view…';
    setLoadingProgress(90);
    if(introActive)shipAudio.cue('eclipse');
    updateBodies(0,0);
    updateComet(0);
    updateSaturnRings(0,0);
    updateAsteroids(0);
    await nextFrame();
    await renderer.compileAsync(scene,camera);
    if(introActive){
      updateIntroFlight();
      await renderer.compileAsync(scene,titleCamera);
    }
    await nextFrame();
    while(graphicsLost&&!disposed)await nextFrame();
    if(disposed)return;
    renderer.render(scene,introActive?titleCamera:camera);
    // Wait for the first frame without blocking input and animation on gl.finish().
    const gl=renderer.getContext();
    const fence=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);
    if(fence){
      gl.flush();
      try{
        while(gl.clientWaitSync(fence,0,0)===gl.TIMEOUT_EXPIRED)await nextFrame();
      }finally{gl.deleteSync(fence);}
    }
    setLoadingProgress(100);
    await nextFrame();
    while(graphicsLost&&!disposed)await nextFrame();
    if(disposed)return;
    clock.start();
    document.querySelector('#app').classList.remove('loading-mode');
    animate();
    revealScene(screen,finishLoadingReveal);
  }catch(error){
    console.error('Solar system preparation failed',error);
    setLoadingFailure('Unable to prepare the scene. Refresh to retry.');
  }
}

function finishLoadingReveal() {
  if(loadingRevealFinished)return;
  loadingRevealFinished=true;
  document.getElementById('introOverlay').inert=false;
  shipAudio.startMusic();
}

prepareIntro();
