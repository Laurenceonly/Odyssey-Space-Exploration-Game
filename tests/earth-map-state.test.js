import {SITE_RADIUS} from '../src/earth-physics.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {MAP_GRID,createEarthMapState,earthMapStorageKey} from '../src/earth-map-state.js';

test('visiting local scenery reveals nearby ground',()=>{
  const state=createEarthMapState();assert.equal(state.explored.size,0);
  assert.equal(state.visit(6,7),true);assert.equal(state.isExplored(6,7),true);assert.equal(state.isExplored(-70,-40),false);
  const before=state.explored.size;assert.equal(state.visit(6,7),false);assert.equal(state.explored.size,before);
  for(const [x,z]of [[-16,-37],[34,-30],[-67,-9]])state.visit(x,z);
  assert.ok(state.explored.size>before);
});
test('fog progress survives serialization and ignores corrupt or unknown discoveries',()=>{
  const state=createEarthMapState();state.visit(6,7);state.visit(-20,-35);
  const restored=createEarthMapState(JSON.parse(JSON.stringify(state.snapshot())));
  assert.deepEqual(restored.snapshot(),state.snapshot());
  const corrupt=createEarthMapState({explored:[-1,0,1.5,NaN,'4',MAP_GRID*MAP_GRID,5]});
  assert.deepEqual([...corrupt.explored],[0,5]);
  for(const saved of [null,[],{},'bad',{visited:'bad',explored:{}}])assert.doesNotThrow(()=>createEarthMapState(saved));
});
test('positions and waypoints reject invalid coordinates and the landing boundary',()=>{
  const state=createEarthMapState();
  for(const [x,z]of [[SITE_RADIUS+1,0],[SITE_RADIUS,SITE_RADIUS],[NaN,0],[Infinity,0],[null,0]]){
    assert.equal(state.visit(x,z),false);assert.equal(state.setWaypoint(x,z),false);
  }
  assert.equal(state.setWaypoint(34,-30),true);assert.deepEqual(state.waypoint,{x:34,z:-30});
  assert.equal(state.setWaypoint(SITE_RADIUS+1,0),false);assert.deepEqual(state.waypoint,{x:34,z:-30});
  state.clearWaypoint();assert.equal(state.waypoint,null);
});
test('Discovery and Exploration keep separate map progress',()=>{
  assert.notEqual(earthMapStorageKey('discovery'),earthMapStorageKey('exploration'));
  assert.equal(earthMapStorageKey('invalid'),earthMapStorageKey('discovery'));
});

test('expanded Fernlilt retains fog progress from the original small map',()=>{
  const oldId=Math.floor((7+112)/4)*56+Math.floor((6+112)/4);
  const state=createEarthMapState({version:1,visited:['fernlilt'],explored:[oldId]});
  assert.equal(state.isExplored(6,7),true);assert.equal(state.isExplored(400,0),false);
  assert.equal(state.snapshot().version,4);
  assert.equal(state.visit(400,0),true);assert.equal(state.setWaypoint(450,0),true);
});


test('legacy maps keep landing-area fog and drop fog from removed destinations',()=>{
  const v2=createEarthMapState({version:2,explored:[0,5]});
  assert.deepEqual(v2.snapshot(),{version:4,explored:[0,5]});
  const v3=createEarthMapState({version:3,visited:['fernlilt','rainselve'],regions:{fernlilt:{explored:[0,5]},rainselve:{explored:[8]}}});
  assert.deepEqual(v3.snapshot(),{version:4,explored:[0,5]});
  v3.setWaypoint(45,30);
  assert.equal(createEarthMapState(v3.snapshot()).waypoint,null,'waypoints stay session-local');
});
