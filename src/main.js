import { loadAssets, loadMapImages, imageToPixels, Assets, sprite } from './assets.js';
import { Land } from './land.js';
import { World, AM } from './engine.js';
import { Renderer } from './render.js';
import { attachInput } from './input.js';
import { initBackground } from './vgears.js';
import { GT, addCI } from './gears.js';
import { BazookaTraining, GrenadeTraining } from './missions.js';
import { gfSolidLand, gfInfAttack, gfArtillery, gfDisableWind, cMaxAngle } from './constants.js';
import * as F from './fixed.js';

const FLAG = { gfSolidLand, gfInfAttack, gfArtillery, gfDisableWind };

async function startMission(MissionClass, canvas) {
  // --- map ---
  let land;
  if (MissionClass.map.kind === 'drawn') {
    // GenDrawnMap with no drawn data: empty land of playWidth x playHeight
    land = new Land(MissionClass.map.width, MissionClass.map.height);
  } else {
    const { map, mask } = await loadMapImages(MissionClass.map.name);
    land = new Land(map.width, map.height);
    land.loadMap(map, mask);
  }

  let flags = 0;
  for (const f of MissionClass.flags) flags |= (FLAG[f] || 0);

  const world = new World(land, flags);
  const script = new MissionClass(world);
  world.script = script;

  // script API bits that need the world
  world.addMissionHog = (health) => {
    const g = world.addGear(GT.Hedgehog, 0, 0, null, null, 0);
    g.Health = health; g.maxHealth = health;
    g.Angle = cMaxAngle / 2;
    g.dX = F.WithSign(F.int2hw(0), false);
    world.hog = g;
    return g;
  };
  world.placeGirder = (x, y, frame) => {
    const s = sprite('girder');
    if (!s) return false;
    if (!s.px) s.px = imageToPixels(s.img);
    return land.tryPlaceOnLand(x - (s.w >> 1), y - (s.h >> 1),
      { data: s.px.u32, iw: s.px.width, ih: s.px.height, w: s.w, h: s.h }, frame, true, 0);
  };
  world.endGame = () => { world.gameOver = true; };
  world.visStepPos = 0;

  // onGameInit -> onAmmoStoreInit -> onGameStart -> onNewTurn
  script.onGameInit();
  script.onAmmoStoreInit();
  addCI(world, world.hog);
  script.onGameStart();
  world.followGear = world.hog;

  const renderer = new Renderer(canvas, world);
  renderer.snapCamera();
  initBackground(world, renderer.vw);
  attachInput(world, canvas, renderer);
  window.addEventListener('resize', () => renderer.resize());

  script.onNewTurn();

  // walk animation counter (visStepPos), advanced on each hedgehog step
  const origStep = world.controlHog.bind(world);
  world.controlHog = function () {
    const before = world.stepTicks;
    origStep();
    if (world.stepTicks === 0 && before === 0 && (world.input.left || world.input.right))
      world.visStepPos = (world.visStepPos + 1) & 7;
  };

  let last = performance.now();
  function frame(now) {
    const dt = Math.min(now - last, 500);
    last = now;
    world.advance(dt);
    renderer.draw(dt);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  window.world = world;
  window.renderer = renderer;
}

async function boot() {
  await loadAssets();
  const canvas = document.getElementById('game');
  const menu = document.getElementById('menu');
  const pick = (cls) => { menu.style.display = 'none'; startMission(cls, canvas); };
  document.getElementById('btn-bazooka').onclick = () => pick(BazookaTraining);
  document.getElementById('btn-grenade').onclick = () => pick(GrenadeTraining);
  const m = /[?&]m=(\w+)/.exec(location.search);
  if (m) pick(m[1] === 'grenade' ? GrenadeTraining : BazookaTraining);
  else menu.style.display = '';
}

boot();
