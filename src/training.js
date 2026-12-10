// Training mode: floating platforms (Hedgewars-training style), a controllable hog,
// and targets to destroy with bazooka / grenade. Terrain uses the real theme textures.
import * as F from './fixed.js';
import { Land } from './land.js';
import { World } from './engine.js';
import { GT } from './gears.js';
import { lfBasic } from './constants.js';
import { Assets } from './assets.js';

const BORDER = 'rgb(176,51,0)';

export function buildTraining() {
  const W = 2048, H = 1024;
  const land = new Land(W, H);
  land.waterLine = Math.floor(H * 0.80);
  land.explosionBorderColor = BORDER;
  land.landBackColor = '#241403';

  // platform definitions (ellipses) — main one for the hog, others for targets
  const plats = [
    { cx: 430,  cy: 560, rx: 240, ry: 90 },   // hog platform
    { cx: 980,  cy: 470, rx: 150, ry: 70 },
    { cx: 1360, cy: 600, rx: 180, ry: 80 },
    { cx: 1720, cy: 440, rx: 140, ry: 75 },
    { cx: 1150, cy: 740, rx: 120, ry: 55 },
  ];

  paintTerrain(land, plats);

  const world = new World(land);
  world.newWind();

  // hog on main platform
  const hog = world.addGear(GT.Hedgehog, plats[0].cx, plats[0].cy - plats[0].ry - 9, null, null, 0);
  hog.Health = 100;
  world.hog = hog;
  // settle hog onto the platform
  settle(world, hog);

  // targets resting on the other platforms
  const targetSpots = [
    { x: 980,  y: 470 - 70 - 16 },
    { x: 1360, y: 600 - 80 - 16 },
    { x: 1720, y: 440 - 75 - 16 },
    { x: 1150, y: 740 - 55 - 16 },
    { x: 1030, y: 470 - 70 - 16 },
  ];
  world.targets = [];
  for (const s of targetSpots) {
    const t = world.addGear(GT.Target, s.x, s.y, null, null, 0);
    t.Health = 1;
    settle(world, t);
    world.targets.push(t);
  }

  return { world, land };
}

function settle(world, g) {
  // drop the gear a few hundred ticks so it rests on the platform
  for (let i = 0; i < 400; i++) {
    const gY = F.hwRound(g.Y);
    const land = world.land;
    if (land.testCollisionY(F.hwRound(g.X), gY, g.Radius, 1, g.CollisionMask) !== 0) break;
    g.Y = F.add(g.Y, F.int2hw(1));
  }
}

function paintTerrain(land, plats) {
  const W = land.width, H = land.height;

  // 1) shape mask canvas
  const shape = document.createElement('canvas');
  shape.width = W; shape.height = H;
  const sctx = shape.getContext('2d');
  sctx.fillStyle = '#fff';
  for (const p of plats) {
    sctx.beginPath();
    sctx.ellipse(p.cx, p.cy, p.rx, p.ry, 0, 0, Math.PI * 2);
    sctx.fill();
  }

  // 2) collision mask from shape alpha
  const data = sctx.getImageData(0, 0, W, H).data;
  for (let i = 0, p = 3; i < W * H; i++, p += 4) {
    if (data[p] > 128) land.mask[i] = lfBasic;
  }

  // 3) textured fill clipped to shape
  const ctx = land.ctx;
  const tex = Assets.landTex;
  if (tex) {
    const pat = ctx.createPattern(tex, 'repeat');
    ctx.fillStyle = pat;
    ctx.fillRect(0, 0, W, H);
  } else {
    ctx.fillStyle = '#4a7a2a';
    ctx.fillRect(0, 0, W, H);
  }
  ctx.globalCompositeOperation = 'destination-in';
  ctx.drawImage(shape, 0, 0);
  ctx.globalCompositeOperation = 'source-over';

  // 4) border outline + grass top highlight
  ctx.lineJoin = 'round';
  for (const p of plats) {
    ctx.beginPath();
    ctx.ellipse(p.cx, p.cy, p.rx, p.ry, 0, 0, Math.PI * 2);
    ctx.strokeStyle = BORDER;
    ctx.lineWidth = 4;
    ctx.stroke();
    // grass highlight on the upper arc
    ctx.beginPath();
    ctx.ellipse(p.cx, p.cy, p.rx - 1, p.ry - 1, 0, Math.PI * 1.05, Math.PI * 1.95);
    ctx.strokeStyle = 'rgba(120,200,70,0.9)';
    ctx.lineWidth = 3;
    ctx.stroke();
  }
}
