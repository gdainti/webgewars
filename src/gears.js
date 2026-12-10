// Gear physics — ports of uGearsHandlersMess.pas (doStepFallingGear, doStepBomb, doStepShell,
// doStepCase/doStepTarget, doStepDrowningGear), uGearsUtils.pas (doMakeExplosion, CheckGearDrowning,
// AddSplashForGear, MakeHedgehogsStep) and uCollisions.pas (AddCI/DeleteCI).
import * as F from './fixed.js';
import {
  _0, _1, _3, _0_005, _0_02, _0_1, _0_2, _0_25, _0_3, _0_35, _0_8, _0_87, _0_9, _0_999, _0_001, _0_03, _1_5, _1_9,
  cGravity, cGravityf, cElastic, cHHKick, cHHRadius, cDrownSpeed, cVisibleWater,
  lfIce, lfBouncy, lfAll, lfNotCurHogCrate,
  gstCollision, gstMoving, gstDrowning, gstNoGravity, gstSubmersible,
  EXPLAutoSound, EXPLNoGfx, gfSolidLand,
} from './constants.js';
import { addVisualGear, VG } from './vgears.js';

export const GT = { Hedgehog: 'gtHedgehog', Shell: 'gtShell', Grenade: 'gtGrenade', Target: 'gtTarget' };

let gearUID = 1;
const random = (n) => Math.floor(Math.random() * n);

export class Gear {
  constructor(kind, x, y, dX, dY, timer) {
    this.uid = gearUID++;
    this.Kind = kind;
    this.X = F.int2hw(x);
    this.Y = F.int2hw(y);
    this.dX = dX || _0;
    this.dY = dY || _0;
    this.State = 0;
    this.Timer = timer | 0;
    this.Tag = 0;
    this.Radius = 1;
    this.Elasticity = _0;
    this.Friction = _0_999;
    this.Density = _1;
    this.AdvBounce = 0;
    this.Boom = 0;
    this.Damage = 0;
    this.Health = 0;
    this.CollisionMask = lfAll;
    this.nImpactSounds = 0;
    this.RenderTimer = false;
    this.DirAngle = 0;
    this.Hedgehog = null;
    this.ci = null;      // collision info written into land (AddCI)
    this.dead = false;
    this.drowning = false;
  }
}

// uGearsList.pas AddGear property defaults
export function initGear(g) {
  switch (g.Kind) {
    case GT.Grenade:
      g.Boom = 50; g.nImpactSounds = 1; g.AdvBounce = 1; g.Radius = 5;
      g.Elasticity = _0_8; g.Friction = _0_8; g.Density = _1_5; g.RenderTimer = true;
      if (g.Timer === 0) g.Timer = 3000;
      break;
    case GT.Shell:
      g.Boom = 50; g.Elasticity = _0_8; g.Friction = _0_8; g.Radius = 4; g.Density = _1; g.AdvBounce = 1;
      break;
    case GT.Hedgehog:
      g.Boom = 30; g.AdvBounce = 1; g.Radius = cHHRadius; g.Elasticity = _0_35; g.Friction = _0_999;
      g.Angle = 1024; g.Density = _3;
      break;
    case GT.Target:
      g.nImpactSounds = 1; g.Radius = 10; g.Elasticity = _0_3;
      break;
  }
}

// ---- gear collision info (uCollisions.pas AddCI/DeleteCI, ChangeRoundInLand) ----
export function addCI(world, g) {
  if (g.ci) return;
  const isCurrent = g === world.hog;
  const isHH = g.Kind === GT.Hedgehog;
  g.ci = { x: F.hwRound(g.X), y: F.hwRound(g.Y), r: g.Radius - 1, isCurrent, isHH };
  world.land.fillRoundFT(g.ci.x, g.ci.y, g.ci.r, isCurrent ? 'setCurrentHog' : isHH ? 'addHH' : 'addNotHHObj');
}
export function deleteCI(world, g) {
  const c = g.ci;
  if (!c) return;
  world.land.fillRoundFT(c.x, c.y, c.r, c.isCurrent ? 'removeCurrentHog' : c.isHH ? 'removeHH' : 'removeNotHHObj');
  g.ci = null;
}

// ---- doStepFallingGear (uGearsHandlersMess.pas) ----
export function doStepFallingGear(g, world) {
  const land = world.land;
  const gX = F.hwRound(g.X), gY = F.hwRound(g.Y);
  g.State &= ~gstCollision;

  if (F.gt(F.hwAbs(g.dX), _1_9)) g.dX = F.SignAs(_1_9, g.dX);
  if (F.gt(F.hwAbs(g.dY), _1_9)) g.dY = F.SignAs(_1_9, g.dY);

  if ((g.State & gstSubmersible) !== 0 && gY > land.waterLine) {
    g.dX = F.mul(g.dX, _0_999);
    g.dY = F.mul(g.dY, _0_999);
  }

  let collV = 0, collH = 0, isFalling, landV = 0, xland = 0;
  const tdX = g.dX, tdY = g.dY;

  if (gX < Math.min((land.width / -2) | 0, -2048) || gX > Math.max(((land.width * 3) / 2) | 0, 6144)) g.destroy = true;

  const cm = g.CollisionMask;
  const collY = (d) => land.testCollisionY(gX, gY, g.Radius, d, cm);
  const collX = (d) => land.testCollisionX(gX, gY, g.Radius, d, cm);

  if (F.isNegative(g.dY)) {
    landV = collY(-1);
    isFalling = landV === 0;
    if (landV !== 0) {
      collV = -1;
      if (landV & lfIce) g.dX = F.mul(g.dX, F.add(_0_9, F.mul(g.Friction, _0_1)));
      else g.dX = F.mul(g.dX, g.Friction);
      if (g.AdvBounce === 0 || (landV & lfBouncy) === 0) { g.dY = F.neg(F.mul(g.dY, g.Elasticity)); g.State |= gstCollision; }
      else g.dY = F.neg(F.mul(g.dY, cElastic));
    } else if (g.AdvBounce === 1) {
      landV = collY(1);
      if (landV !== 0) collV = 1;
    }
  } else {
    landV = collY(1);
    if (landV !== 0) {
      collV = 1;
      isFalling = false;
      if (landV & lfIce) g.dX = F.mul(g.dX, F.add(_0_9, F.mul(g.Friction, _0_1)));
      else g.dX = F.mul(g.dX, g.Friction);
      if (g.AdvBounce === 0 || (landV & lfBouncy) === 0) { g.dY = F.neg(F.mul(g.dY, g.Elasticity)); g.State |= gstCollision; }
      else g.dY = F.neg(F.mul(g.dY, cElastic));
    } else {
      isFalling = true;
      if (g.AdvBounce === 1) {
        landV = collY(-1);
        if (landV !== 0) collV = -1;
      }
    }
  }

  const sdx = F.hwSign(g.dX);
  xland = collX(sdx);
  if (xland !== 0) {
    collH = sdx;
    if (g.AdvBounce === 0 || (xland & lfBouncy) === 0) {
      g.dX = F.neg(F.mul(g.dX, g.Elasticity));
      g.dY = F.mul(g.dY, g.Elasticity);
      g.State |= gstCollision;
    } else {
      g.dX = F.neg(F.mul(g.dX, cElastic));
      g.dY = F.mul(g.dY, cElastic);
    }
  } else if (g.AdvBounce === 1) {
    xland = collX(-sdx);
    if (xland !== 0) collH = -sdx;
  }

  if (collV !== 0 && collH !== 0 &&
      (g.AdvBounce === 1 && (collV === -1 || F.gt(F.add(F.hwAbs(tdX), F.hwAbs(tdY)), _0_2)))) {
    if (((xland | landV) & lfBouncy) === 0) {
      g.dX = F.mul(F.mul(tdY, g.Elasticity), g.Friction);
      g.dY = F.mul(tdX, g.Elasticity);
      g.State |= gstCollision;
    } else {
      g.dX = F.mul(F.mul(tdY, cElastic), g.Friction);
      g.dY = F.mul(tdX, cElastic);
    }
    g.dX = F.SignAs(g.dX, tdX);
    g.dY = F.SignAs(g.dY, tdY);
    if (collV > 0 && collH > 0 && !F.isNegative(tdX) && !F.isNegative(tdY)) {
      g.dX = F.WithSign(g.dX, true); g.dY = F.WithSign(g.dY, true);
    } else if (collV > 0 && collH < 0 && (F.isNegative(tdX) || F.isNegative(tdY))) {
      g.dY = F.WithSign(g.dY, !F.isNegative(tdY));
      if (!F.isNegative(tdY)) g.dX = F.WithSign(g.dX, false);
    } else if (collV < 0 && collH > 0 && !F.isNegative(tdX)) {
      g.dX = F.WithSign(g.dX, true); g.dY = F.WithSign(g.dY, false);
    } else if (collV < 0 && collH < 0 && F.isNegative(tdX) && F.isNegative(tdY)) {
      g.dX = F.WithSign(g.dX, false);
    }
    isFalling = false;
    g.AdvBounce = 10;
  }

  if (g.AdvBounce > 1) g.AdvBounce--;

  if (isFalling && (g.State & gstNoGravity) === 0) g.dY = F.add(g.dY, cGravity); // gfMoreWind off

  g.X = F.add(g.X, g.dX);
  g.Y = F.add(g.Y, g.dY);
  checkGearDrowning(g, world);
  if (!isFalling && F.lt(F.add(F.hwAbs(g.dX), F.hwAbs(g.dY)), _0_02)) g.State &= ~gstMoving;
  else g.State |= gstMoving;
}

// ---- CheckGearDrowning (uGearsUtils.pas) ----
export function checkGearDrowning(g, world) {
  const land = world.land;
  const Y = F.hwRound(g.Y);
  const dist2Water = land.waterLine - (Y + g.Radius);
  if (dist2Water >= 0) return false;
  if (g.drowning) return true;

  let isSkip = false, isImpact = false;
  const isSubmersible = (g.State & gstSubmersible) !== 0;
  if (!isSubmersible && F.gt(F.add(F.hwSqr(g.dX), F.hwSqr(g.dY)), _0_25) &&
      F.gt(F.hwAbs(g.dX), F.mul(_1_9, F.hwAbs(g.dY)))) {
    isSkip = true;
    g.dY = F.neg(g.dY);
    g.Y = F.add(g.Y, g.dY);
    g.dY = F.mul(g.dY, _0_87);
    g.dX = F.mul(g.dX, _0_87);
  } else {
    isImpact = true;
    // heResurrectable hog: ResurrectHedgehog, exit without splash
    if (g.Kind === GT.Hedgehog) { world.resurrectHog(g); return true; }
    g.State = gstDrowning;
    g.RenderTimer = false;
    g.drowning = true;
    g.drownTimer = 5000;
    deleteCI(world, g);
  }
  if ((isImpact || isSkip) && !(((dist2Water + (g.Radius >> 1)) < 0) || (Math.abs(dist2Water + g.Radius) >= g.Radius)))
    addSplashForGear(world, g, isSkip);
  return !isSkip;
}

// doStepDrowningGear: sink slowly, delete when out of visible water (WaterOpacity < $FF)
function doStepDrowningGear(g, world) {
  if (g.drownTimer === 0) {
    const d = 2 * g.Radius;
    for (let i = ((g.Radius * g.Radius) / 4) | 0; i >= 0; i--) {
      const b = addVisualGear(world, F.hwRound(g.X) - g.Radius + random(d), F.hwRound(g.Y) - g.Radius + random(d), VG.Bubble);
      b.dY = 0.1 + random(20) / 10;
    }
    deleteGear(world, g);
    return;
  }
  g.drownTimer--;
  g.Y = F.add(g.Y, cDrownSpeed);
  if (random(12) === 0)
    addVisualGear(world, F.hwRound(g.X) - g.Radius + random(2 * g.Radius), F.hwRound(g.Y) - g.Radius, VG.Bubble);
  if (F.hwRound(g.Y) > g.Radius * 2 + world.land.waterLine + cVisibleWater) deleteGear(world, g);
}

// AddSplashForGear (uGearsUtils.pas), visuals only
function addSplashForGear(world, g, justSkipping) {
  const x = F.hwRound(g.X);
  const y = world.land.waterLine - 4;
  const speed = F.hwAbs(g.dY);
  world.playSound(justSkipping ? 'skip' : 'splash');
  const splash = addVisualGear(world, x, y, VG.Splash);
  const vs = Math.abs(F.hwFloat2Float(g.dX));
  const vi = F.hwFloat2Float(speed);
  let scale = Math.abs(F.hwFloat2Float(F.mul(F.div(g.Density, _3), speed)));
  if (scale > 1) scale = Math.pow(scale, 0.3333); else scale = scale + (1 - scale) / 2;
  splash.Scale = scale;
  splash.Timer = scale > 1 ? Math.round(Math.min(scale * 0.0005 / cGravityf, 4)) : 1;
  if (scale > 1) splash.Y += 10;
  splash.FrameTicks *= splash.Timer;
  const dens = F.hwRound(g.Density);
  const maxDrops = ((dens * 3) >> 1) + Math.round((vi + vs) * dens * 6);
  for (let i = Math.max((maxDrops / 3) | 0, Math.min(32, random(maxDrops))); i >= 0; i--) {
    const p = addVisualGear(world, x - 3 + random(7), y, VG.Droplet);
    p.dX = p.dX * (1 + vs / 10);
    p.dY = p.dY - vi / 5;
    if (splash.Scale > 1) { p.dX *= Math.pow(splash.Scale, 0.3333); p.dY *= Math.pow(splash.Scale, 0.3333); }
  }
}

// ---- doMakeExplosion (uGearsUtils.pas) ----
export function doMakeExplosion(world, X, Y, radius, attackingHog, mask) {
  if ((mask & EXPLNoGfx) === 0) {
    if (Y - radius > world.land.waterLine) {
      const cnt = 2 * radius;
      for (let i = ((radius * radius) / 4) | 0; i >= 0; i--) {
        const b = addVisualGear(world, X - radius + random(cnt), Y - radius + random(cnt), VG.Bubble);
        b.dY = 0.1 + random(20) / 10;
      }
    } else if (radius > 10) addVisualGear(world, X, Y, VG.Explosion);
  }
  if ((mask & EXPLAutoSound) !== 0) world.playSound('explosion');

  const dmgBase = (radius << 1) + ((cHHRadius / 2) | 0);
  const fX = F.int2hw(X), fY = F.int2hw(Y);
  for (const g of world.gears) {
    if (g.dead || g.drowning) continue;
    if (g.Kind !== GT.Hedgehog && g.Kind !== GT.Grenade && g.Kind !== GT.Target) continue;
    const tdX = F.sub(g.X, fX), tdY = F.sub(g.Y, fY);
    let dmg = 0;
    if (Math.abs(F.hwRound(tdX)) + Math.abs(F.hwRound(tdY)) + 2 < dmgBase)
      dmg = dmgBase - F.hwRound(F.Distance(tdX, tdY));
    if (dmg > 1) {
      dmg = Math.min(dmg >> 1, radius); // ModifyDamage, cDamageModifier = 1
      applyDamage(world, g, attackingHog, dmg);
      deleteCI(world, g);
      const kick = F.add(F.mul_int(_0_005, dmg), cHHKick);
      const dens = F.div(g.Density, _3);
      g.dX = F.add(g.dX, F.div(F.SignAs(kick, tdX), dens));
      g.dY = F.add(g.dY, F.div(F.SignAs(kick, tdY), dens));
      g.State |= gstMoving;
      world.followGear = g;
    }
  }
  if ((world.gameFlags & gfSolidLand) === 0) world.land.drawExplosion(X, Y, radius, 0xFF0033B0);
}

function applyDamage(world, g, attackingHog, dmg) {
  g.Damage += dmg;
  if (g.Kind === GT.Hedgehog) world.onHogDamage(g, dmg);
}

export function deleteGear(world, g) {
  if (g.dead) return;
  deleteCI(world, g);
  g.dead = true;
  if (world.followGear === g) world.followGear = null;
  world.onGearDelete(g);
}

// ---- doStepShell (bazooka) ----
function doStepShell(g, world) {
  g.dX = F.add(g.dX, world.windSpeed); // gfMoreWind off
  doStepFallingGear(g, world);
  if (g.drowning) return;
  if ((g.State & gstCollision) !== 0) {
    doMakeExplosion(world, F.hwRound(g.X), F.hwRound(g.Y), g.Boom, g.Hedgehog, EXPLAutoSound);
    deleteGear(world, g);
    return;
  }
  if ((world.gameTicks & 0x3F) === 0) addVisualGear(world, F.hwRound(g.X), F.hwRound(g.Y), VG.SmokeTrace);
}

// ---- doStepBomb (grenade) ----
function doStepBomb(g, world) {
  doStepFallingGear(g, world);
  if (g.drowning) return;
  if (g.nImpactSounds > 0 && (g.State & gstCollision) !== 0 &&
      ((g.Radius < 3 && F.lt(g.dY, F.neg(_0_1))) ||
       (g.Radius >= 3 && (F.gt(F.hwAbs(g.dX), _0_1) || F.gt(F.hwAbs(g.dY), _0_1)))))
    world.playSound('grenadeimpact');
  g.Timer--;
  if (g.Timer === 0) {
    doMakeExplosion(world, F.hwRound(g.X), F.hwRound(g.Y), g.Boom, g.Hedgehog, EXPLAutoSound);
    deleteGear(world, g);
  }
}

// ---- doStepTarget + doStepCase (targets fall vertically only) ----
function doStepTarget(g, world) {
  if (g.Timer === 0 && g.Tag === 0) world.playSound('warp');
  if (g.Tag === 0 && g.Timer < 1000) g.Timer++;
  // doStepCase
  if (g.Damage > 0) { world.onTargetHit(g); deleteGear(world, g); return; }
  if (g.Timer < 1833) g.Timer++;
  if (g.Timer < 1000) return;
  const collY = (d) => world.land.testCollisionY(F.hwRound(g.X), F.hwRound(g.Y), g.Radius, d, g.CollisionMask);
  if (!F.isZero(g.dY) || collY(1) === 0) {
    g.dY = F.add(g.dY, cGravity);
    if ((!F.isNegative(g.dY) && collY(1) !== 0) || (F.isNegative(g.dY) && collY(-1) !== 0)) g.dY = _0;
    else g.Y = F.add(g.Y, g.dY);
    if (!F.isNegative(g.dY) && collY(1) !== 0) {
      g.dY = F.neg(F.mul(g.dY, g.Elasticity));
      if (F.gt(g.dY, F.neg(_0_001))) g.dY = _0;
      else if (F.lt(g.dY, F.neg(_0_03))) world.playSound('grenadeimpact');
    }
    checkGearDrowning(g, world);
  }
  if (g.drowning) return;
  if (F.isZero(g.dY)) addCI(world, g); else deleteCI(world, g);
}

// ---- MakeHedgehogsStep (uGearsUtils.pas, classic) ----
export function makeHedgehogStep(g, world) {
  const land = world.land, cm = g.CollisionMask;
  const sdx = F.hwSign(g.dX);
  const collX = (d) => land.testCollisionX(F.hwRound(g.X), F.hwRound(g.Y), g.Radius, d, cm);
  const collY = (d) => land.testCollisionY(F.hwRound(g.X), F.hwRound(g.Y), g.Radius, d, cm);
  if (collX(sdx) !== 0) {
    let k = 0;
    while (k < 6 && collY(-1) === 0 && collX(sdx) !== 0) { g.Y = F.sub(g.Y, _1); k++; }
    if (collX(sdx) !== 0) g.Y = F.add(g.Y, F.int2hw(k));
  }
  let moved = false;
  if (collX(sdx) === 0) { g.X = F.add(g.X, F.SignAs(_1, g.dX)); moved = true; }
  if (collY(1) === 0) {
    let dropped = 0;
    while (collY(1) === 0) {
      g.Y = F.add(g.Y, _1);
      if (++dropped === 7) { g.Y = F.sub(g.Y, F.int2hw(6)); g.dY = _0; g.State |= gstMoving; break; }
    }
  }
  return moved;
}

// ---- hedgehog: rests with CI; when moving, falls (doStepHedgehogMoving approximated by the faller) ----
function doStepHedgehog(g, world) {
  if ((g.State & gstMoving) !== 0) {
    deleteCI(world, g);
    doStepFallingGear(g, world);
    if (g.drowning) return;
    if ((g.State & gstMoving) === 0) {
      g.dX = F.SignAs(_0, g.dX);
      g.dY = _0;
      addCI(world, g);
    }
  } else addCI(world, g);
}

export function stepGear(g, world) {
  if (g.dead) return;
  if (g.drowning) { doStepDrowningGear(g, world); return; }
  switch (g.Kind) {
    case GT.Shell: doStepShell(g, world); break;
    case GT.Grenade: doStepBomb(g, world); break;
    case GT.Target: doStepTarget(g, world); break;
    case GT.Hedgehog: doStepHedgehog(g, world); break;
  }
  if (g.destroy && !g.dead) deleteGear(world, g);
}
