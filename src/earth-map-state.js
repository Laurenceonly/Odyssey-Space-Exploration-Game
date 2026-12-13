import {SITE_RADIUS} from './earth-physics.js';
export const MAP_EXTENT=576,MAP_CELL=12,MAP_GRID=MAP_EXTENT*2/MAP_CELL;
let playableCells=0;
for(let row=0;row<MAP_GRID;row++){
  for(let col=0;col<MAP_GRID;col++){
    if(Math.hypot((col+.5)*MAP_CELL-MAP_EXTENT,(row+.5)*MAP_CELL-MAP_EXTENT)<=SITE_RADIUS)playableCells++;
  }
}
const validCell=id=>Number.isInteger(id)&&id>=0&&id<MAP_GRID*MAP_GRID;
export const earthMapStorageKey=mode=>'odyssey-'+(mode==='exploration'?'exploration':'discovery')+'-earth-map-v1';
export function createEarthMapState(saved=null){
  const explored=new Set();
  const savedCells=saved?.version===3?saved.regions?.fernlilt?.explored:saved?.explored;
  if(Array.isArray(savedCells))for(const id of savedCells){
    if(saved.version===1){
      if(!Number.isInteger(id)||id<0||id>=56*56)continue;
      const x=(id%56+.5)*4-112,z=(Math.floor(id/56)+.5)*4-112;
      explored.add(Math.floor((z+MAP_EXTENT)/MAP_CELL)*MAP_GRID+Math.floor((x+MAP_EXTENT)/MAP_CELL));
    }else if(validCell(id))explored.add(id);
  }

  let waypoint=null;
  const inside=(x,z)=>Number.isFinite(x)&&Number.isFinite(z)&&Math.hypot(x,z)<=SITE_RADIUS;
  return {
    explored,
    get progress(){return Math.min(100,100*explored.size/playableCells);},
    visit(x,z){
      if(!inside(x,z))return false;
      const oldSize=explored.size;
      const cx=Math.floor((x+MAP_EXTENT)/MAP_CELL),cz=Math.floor((z+MAP_EXTENT)/MAP_CELL);
      for(let iz=Math.max(0,cz-4);iz<=Math.min(MAP_GRID-1,cz+4);iz++)for(let ix=Math.max(0,cx-4);ix<=Math.min(MAP_GRID-1,cx+4);ix++){
        const px=(ix+.5)*MAP_CELL-MAP_EXTENT,pz=(iz+.5)*MAP_CELL-MAP_EXTENT;
        if(Math.hypot(px-x,pz-z)<=36&&inside(px,pz))explored.add(iz*MAP_GRID+ix);
      }
      return explored.size!==oldSize;
    },
    isExplored(x,z){
      if(!inside(x,z))return false;
      const ix=Math.floor((x+MAP_EXTENT)/MAP_CELL),iz=Math.floor((z+MAP_EXTENT)/MAP_CELL);
      return explored.has(iz*MAP_GRID+ix);
    },
    setWaypoint(x,z){if(!inside(x,z))return false;waypoint={x,z};return true;},
    clearWaypoint(){waypoint=null;},
    get waypoint(){return waypoint;},
    snapshot(){return {version:4,explored:[...explored]};},
  };
}
