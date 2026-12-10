// Visual gears — ports of uVisualGearsList.pas (init) and uVisualGearsHandlers.pas (doStep*).
import * as F from './fixed.js';
import { cGravityf, cDrownSpeedf, cExplFrameTicks, cCloudOffset, cMaxWindSpeed } from './constants.js';

export const VG = {
  Cloud: 'cloud', Flake: 'flake', Explosion: 'explosion', ExplPart: 'explpart', ExplPart2: 'explpart2',
  Fire: 'fire', SmokeTrace: 'smoketrace', Splash: 'splash', Droplet: 'droplet', Bubble: 'bubble',
};

const random = (n) => Math.floor(Math.random() * n);
const sinF = (a) => F.hwFloat2Float(F.AngleSin(a));
const cosF = (a) => F.hwFloat2Float(F.AngleCos(a));

// Nature theme: "flakes = 55, 40, 0, 30, 200"
export const vob = { count: 55, framesCount: 40, frameTicks: 0, velocity: 30, fallSpeed: 200 };

export function addVisualGear(world, X, Y, kind, state) {
  const g = {
    kind, X, Y, dX: 0, dY: 0, tdX: 0, tdY: 0, Frame: 0, FrameTicks: 0, Timer: 0, State: 0,
    Scale: 1, Angle: 0, dAngle: 0, alpha: 255, layer: 1, dead: false, started: false,
  };
  switch (kind) {
    case VG.Flake:
      g.Frame = random(vob.framesCount);
      g.Angle = random(360);
      g.dX = 0.0000038654705 * random(10000);
      g.dY = 0.000003506096 * random(7000);
      if (random(2) === 0) g.dX = -g.dX;
      g.dAngle = (random(2) * 2 - 1) * (vob.velocity + random(vob.velocity)) / 1000;
      if (random(3) === 0) { g.Scale = 0.5; g.layer = 0; }
      else if (random(3) === 0) { g.Scale = 0.8; g.layer = 4; }
      else if (random(3) !== 0) g.layer = 5;
      else if (random(2) === 0) g.layer = 6;
      else { g.Scale = 1.5; g.layer = 2; }
      break;
    case VG.Cloud:
      g.Frame = random(4);
      g.dX = 0.5 + 0.1 * random(5);
      g.Timer = random(4096);
      if (random(3) === 0) { g.Scale = 0.25; g.layer = 0; }
      else if (random(2) === 0) g.layer = 5;
      else { g.Scale = 0.4; g.layer = 4; }
      break;
    case VG.ExplPart:
    case VG.ExplPart2: {
      const t = random(1024), sp = 0.001 * (random(95) + 70);
      g.dX = sinF(t) * sp; g.dY = cosF(t) * sp;
      if (random(2) === 0) g.dX = -g.dX;
      if (random(2) === 0) g.dY = -g.dY;
      g.Frame = 7 - random(3);
      g.FrameTicks = cExplFrameTicks;
      g.layer = 2;
      break;
    }
    case VG.Fire: {
      const t = random(1024), sp = 0.001 * (random(85) + 95);
      g.dX = sinF(t) * sp; g.dY = cosF(t) * sp;
      if (random(2) === 0) g.dX = -g.dX;
      if (random(2) === 0) g.dY = -g.dY;
      g.FrameTicks = 650 + random(250);
      g.Frame = random(8);
      break;
    }
    case VG.SmokeTrace:
      g.X -= 16; g.Y -= 16; g.State = 8;
      break;
    case VG.Splash:
      g.FrameTicks = 740; g.Frame = 19; g.Scale = 0.75; g.Timer = 1;
      break;
    case VG.Droplet: {
      g.dX = 0.001 * (98 + random(121));
      const a = 129 + random(1791);
      g.dY = -g.dX * sinF(a);
      g.dX = g.dX * cosF(a) / 2;
      g.FrameTicks = 250 + random(1751);
      g.Frame = random(3);
      break;
    }
    case VG.Bubble:
      g.dX = 0.0000038654705 * random(10000);
      if (random(2) === 0) g.dX = -g.dX;
      g.FrameTicks = 250 + random(1751);
      g.Frame = random(5);
      break;
    case VG.Explosion:
      g.layer = 2;
      break;
  }
  if (state) g.State = state;
  world.vgears.push(g);
  return g;
}

function inWater(world, x, y) { return y > world.land.waterLine; }

export function stepVisualGear(world, g, steps) {
  const L = world.land;
  switch (g.kind) {
    case VG.Cloud: {
      g.X += world.windSpeedf * 750 * g.dX * g.Scale * steps;
      const s = (world.gameTicks + g.Timer) % 4096;
      let t = 8 * g.Scale * sinF(s % 2048);
      if (s < 2048) t = -t;
      g.Y = L.height - cCloudOffset + (g.Timer % 8) + t;
      if (Math.round(g.X) < world.cLeftScreenBorder) g.X += world.cScreenSpace;
      else if (Math.round(g.X) > world.cRightScreenBorder) g.X -= world.cScreenSpace;
      break;
    }
    case VG.Flake: {
      g.X += (world.windSpeedf * 400 + g.dX + g.tdX) * steps * g.Scale;
      g.Y += (g.dY + g.tdY + cGravityf * vob.fallSpeed) * steps * g.Scale;
      g.Angle += g.dAngle * steps;
      if (g.Angle > 360) g.Angle -= 360; else if (g.Angle < -360) g.Angle += 360;
      if (Math.round(g.X) < world.cLeftScreenBorder) g.X += world.cScreenSpace;
      else if (Math.round(g.X) > world.cRightScreenBorder) g.X -= world.cScreenSpace;
      const spawnMargin = g.layer === 2 ? 400 : 200;
      if (Math.round(g.Y) - spawnMargin + 50 > L.height) {
        g.Y -= 1024 + spawnMargin + random(50);
        g.State = 0xFF; // fade in
      }
      if (g.State > 0) g.State = Math.max(0, g.State - steps);
      g.alpha = 0xFF - g.State;
      break;
    }
    case VG.Explosion:
      if (!g.started) {
        g.started = true;
        const gX = Math.round(g.X), gY = Math.round(g.Y);
        for (let i = 0; i <= 31; i++) {
          const f = addVisualGear(world, gX, gY, VG.Fire);
          f.tmp = true; f.FrameTicks += f.FrameTicks;
        }
        for (let i = 0; i <= 8; i++) addVisualGear(world, gX, gY, VG.ExplPart);
        for (let i = 0; i <= 8; i++) addVisualGear(world, gX, gY, VG.ExplPart2);
        steps -= 1;
      }
      g.Timer += steps;
      if (g.Timer > 75) {
        g.State += Math.floor(g.Timer / 76);
        g.Timer %= 76;
        if (g.State > 5) g.dead = true;
      }
      break;
    case VG.ExplPart:
    case VG.ExplPart2: {
      const s = Math.min(steps, cExplFrameTicks);
      g.X += g.dX * s; g.Y += g.dY * s;
      if (g.FrameTicks <= steps) {
        if (g.Frame === 0) g.dead = true;
        else { g.Frame--; g.FrameTicks = cExplFrameTicks; }
      } else g.FrameTicks -= steps;
      break;
    }
    case VG.Fire: {
      g.X += g.dX * steps; g.Y += g.dY * steps;
      let s = steps;
      if (!g.tmp) g.dY += cGravityf * steps; else s += s;
      if (g.FrameTicks <= s) g.dead = true; else g.FrameTicks -= s;
      break;
    }
    case VG.SmokeTrace:
      g.Timer += steps;
      if (g.Timer > 64) {
        if (g.State === 0) { g.dead = true; break; }
        g.State -= Math.floor(g.Timer / 65);
        if (g.State < 0) g.State = 0;
        g.Timer %= 65;
      }
      g.dX += world.windSpeedf * steps;
      g.X += g.dX;
      break;
    case VG.Splash:
      if (g.FrameTicks <= steps) g.dead = true; else g.FrameTicks -= steps;
      break;
    case VG.Droplet:
      g.X += g.dX * steps; g.Y += g.dY * steps;
      g.dY += cGravityf * steps;
      if (inWater(world, Math.round(g.X), Math.round(g.Y))) g.dead = true;
      break;
    case VG.Bubble:
      g.X += g.dX * steps; g.Y += g.dY * steps;
      g.Y -= cDrownSpeedf * steps;
      g.dX /= 1.001 * steps; g.dY /= 1.001 * steps;
      if (g.FrameTicks <= steps || !inWater(world, Math.round(g.X), Math.round(g.Y))) g.dead = true;
      else g.FrameTicks -= steps;
      break;
  }
}

export function stepVisualGears(world, steps) {
  if (steps <= 0) return;
  const list = world.vgears;
  for (let i = 0; i < list.length; i++) if (!list[i].dead) stepVisualGear(world, list[i], steps);
  world.vgears = list.filter(v => !v.dead);
  stepWindBar(world, steps);
}

// initScreenSpaceVars + AddClouds + AddFlakes (uVisualGears.pas)
export function initBackground(world, screenWidth) {
  const W = world.land.width;
  world.cLeftScreenBorder = Math.round(-3.0 * screenWidth);
  world.cRightScreenBorder = Math.round(3.0 * screenWidth + W);
  world.cScreenSpace = world.cRightScreenBorder - world.cLeftScreenBorder;
  const H = world.land.height;
  const nClouds = Math.floor(9 * world.cScreenSpace / 4096);
  for (let i = 0; i < nClouds; i++)
    addVisualGear(world, world.cLeftScreenBorder + i * Math.floor(world.cScreenSpace / (nClouds + 1)), H - cCloudOffset, VG.Cloud);
  const nFlakes = Math.floor(vob.count * world.cScreenSpace / 4096);
  for (let i = 0; i < nFlakes; i++)
    addVisualGear(world, world.cLeftScreenBorder + random(world.cScreenSpace), H - cCloudOffset + random(cCloudOffset), VG.Flake);
}

// vgtSmoothWindBar: bar moves 1px / 10ms toward Tag, cWindSpeedf toward the new wind
export function startWindBar(world) {
  const w = world.windSpeed;
  world.windBar.tag = F.hwRound(F.div(F.mul_int(w, 72), cMaxWindSpeed));
  world.windBar.target = F.hwFloat2Float(w);
  world.windBar.rate = F.hwFloat2Float(cMaxWindSpeed) * 2 / 1440;
  world.windBar.active = true;
  world.windBar.timer = 0;
}
function stepWindBar(world, steps) {
  const b = world.windBar;
  if (!b.active) return;
  b.timer += steps;
  while (b.timer >= 10) {
    b.timer -= 10;
    if (b.width < b.tag) b.width++; else if (b.width > b.tag) b.width--;
    if (b.width > 73) b.width = 73;
    if (b.width < -73) b.width = -73;
  }
  if (world.windSpeedf > b.target) world.windSpeedf = Math.max(b.target, world.windSpeedf - b.rate * steps);
  else if (world.windSpeedf < b.target) world.windSpeedf = Math.min(b.target, world.windSpeedf + b.rate * steps);
  if ((b.width === b.tag || Math.abs(b.width) >= 73) && world.windSpeedf === b.target) b.active = false;
}
