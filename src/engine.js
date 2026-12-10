// World: 1ms tick loop, hedgehog control (aim, power, fire, walk), weapons, scripting hooks.
import * as F from './fixed.js';
import { Gear, GT, initGear, stepGear, addCI, deleteCI, deleteGear, makeHedgehogStep } from './gears.js';
import { stepVisualGears, startWindBar, addVisualGear, VG } from './vgears.js';
import {
  _0, _1, _1000, cMaxPower, cPowerDivisor, cMaxAngle, cMaxWindSpeed, cHHStepTicks, gstMoving,
  lfNotCurHogCrate, gfArtillery, AMMO_INFINITE, bouncinessLevels, defaultBounciness, clanColor,
} from './constants.js';

// TAmmoType ordinals (uTypes.pas)
export const AM = { Nothing: 0, Grenade: 1, Bazooka: 3 };

// Ammoz + English locale strings (Data/Locale/en.txt)
export const AmmoInfo = {
  [AM.Bazooka]: {
    name: 'Bazooka', slot: 0, timerable: false, setBounce: false,
    caption: 'Ballistic weapon',
    desc: 'Attack your enemies using a ballistic projectile|that might be influenced by wind.|Attack: Hold to shoot with more power',
  },
  [AM.Grenade]: {
    name: 'Grenade', slot: 1, timerable: true, setBounce: true,
    caption: 'Timed grenade',
    desc: "Attack your enemies using a simple grenade.|It will explode once its timer reaches zero.|1-5: Set grenade's timer|Precise + 1-5: Set bounce strength|Attack: Hold to throw with more power",
  },
};
const bounceNames = ['Slight', 'Low', 'Normal', 'High', 'Extreme'];

export class World {
  constructor(land, gameFlags) {
    this.land = land;
    this.gameFlags = gameFlags;
    this.gears = [];
    this.vgears = [];
    this.gameTicks = 0;
    this.realTicks = 0;
    this.pending = 0;
    this.windSpeed = _0;      // cWindSpeed (physics)
    this.windSpeedf = 0;      // cWindSpeedf (visuals)
    this.windBar = { width: 0, tag: 0, target: 0, rate: 0, active: false, timer: 0 };
    this.followGear = null;
    this.hog = null;
    this.input = { left: false, right: false, up: false, down: false, precise: false, attack: false };
    this.power = 0;
    this.attacking = false;
    this.stepTicks = 0;
    this.curAmmo = AM.Nothing;
    this.ammo = {};           // am -> { count, timer, bounciness }
    this.script = null;
    this.captions = {};       // group -> { text, color, end }
    this.mission = null;      // { caption, sub, text, icon, timer }
    this.showFinger = true;
    this.inputEnabled = true;
    this.gameOver = false;
    this.sound = () => {};
  }

  playSound(name) { this.sound(name); }

  // ---------------- gears ----------------
  addGear(kind, x, y, dX, dY, timer) {
    const g = new Gear(kind, x, y, dX, dY, timer);
    initGear(g);
    this.gears.push(g);
    if (this.script && this.script.onGearAdd) this.script.onGearAdd(g);
    return g;
  }
  deleteGear(g) { deleteGear(this, g); }
  onGearDelete(g) { if (this.script && this.script.onGearDelete) this.script.onGearDelete(g); }
  onTargetHit() {}
  onHogDamage(g, dmg) {
    g.Health -= dmg;
    if (this.script && this.script.onGearDamage) this.script.onGearDamage(g);
    if (g.Health <= 0) this.resurrectHog(g);
  }
  // heResurrectable: ResurrectHedgehog -> onGearResurrect
  resurrectHog(g) {
    deleteCI(this, g);
    g.Health = g.maxHealth; g.Damage = 0;
    g.dX = _0; g.dY = _0; g.State = gstMoving;
    g.drowning = false;
    this.power = 0; this.attacking = false;
    if (this.script && this.script.onGearResurrect) this.script.onGearResurrect(g);
    this.followGear = g;
  }

  // ---------------- script API (subset of the Lua API) ----------------
  setGearPosition(g, x, y) { deleteCI(this, g); g.X = F.int2hw(x); g.Y = F.int2hw(y); }
  // SetWind: cWindSpeed := int2hwfloat(w) / 100 * cMaxWindSpeed
  setWind(w) {
    this.windSpeed = F.mul(F.div_int(F.int2hw(w), 100), cMaxWindSpeed);
    this.windSpeedf = F.hwFloat2Float(this.windSpeed);
    startWindBar(this);
  }
  setAmmo(am, count) { this.ammo[am] = { count: count === 9 ? AMMO_INFINITE : count, timer: 3000, bounciness: defaultBounciness }; }
  addAmmo(am, count) {
    if (!this.ammo[am]) this.setAmmo(am, 0);
    this.ammo[am].count = count;
    if (count === 0 && this.curAmmo === am) this.curAmmo = AM.Nothing;
  }
  getAmmoCount(am) { return this.ammo[am] ? this.ammo[am].count : 0; }
  showMission(caption, sub, text, icon, time) {
    this.mission = { caption, sub, text, icon, timer: time === 0 ? 5000 : time, version: (this.mission ? this.mission.version : 0) + 1 };
  }
  hideMission() { if (this.mission) this.mission.timer = 0; }
  addCaption(text, color = 0xffffff, group = 'message') {
    const w = text.length * 14; // approx texture width for the display time formula
    this.captions[group] = { text, color, end: this.realTicks + (group === 'gameState' ? 2200 : 1400 + w * 3) };
  }

  // ---------------- weapons ----------------
  setWeapon(am) {
    const a = this.ammo[am];
    if (!a || a.count <= 0) return;
    this.curAmmo = am;
    this.applyAmmoChanges();
  }
  // ApplyAmmoChanges: weapon caption (clan colour, capgrpAmmoinfo)
  applyAmmoChanges() {
    const am = this.curAmmo;
    if (am === AM.Nothing) return;
    const info = AmmoInfo[am], a = this.ammo[am];
    let s = info.name;
    if (a.count !== AMMO_INFINITE) s += ` (${a.count})`;
    if (info.timerable) s += `, ${(a.timer / 1000) | 0} sec`;
    this.addCaption(s, clanColor, 'ammoinfo');
  }
  // HHSetTimer: 1-5, or Precise + 1-5 for bounciness
  setTimer(n) {
    const am = this.curAmmo;
    if (am === AM.Nothing) return;
    const info = AmmoInfo[am], a = this.ammo[am];
    if (this.input.precise && info.setBounce) {
      this.addCaption(`${bounceNames[n - 1]} Bounce`, clanColor, 'ammostate');
      a.bounciness = bouncinessLevels[n - 1];
    } else if (info.timerable) {
      a.timer = 1000 * n;
      this.applyAmmoChanges();
    }
  }
  selectSlot(slot) {
    for (const k of Object.keys(this.ammo)) {
      const am = +k;
      if (AmmoInfo[am] && AmmoInfo[am].slot === slot && this.ammo[am].count > 0) { this.setWeapon(am); return; }
    }
  }

  // ---------------- input commands ----------------
  anyInput() { this.showFinger = false; }

  // ---------------- simulation ----------------
  // DoGameTick: one ProcessGears per elapsed millisecond, at most 100 per frame
  advance(dtMs) {
    this.realTicks += dtMs;
    this.pending += dtMs;
    let lag = Math.floor(this.pending);
    this.pending -= lag;
    if (lag > 100) lag = 100;
    for (let i = 0; i < lag; i++) this.tick();
    stepVisualGears(this, lag);
    this.land.commit();
    if (this.mission && this.mission.timer > 0) this.mission.timer = Math.max(0, this.mission.timer - lag);
  }

  tick() {
    if (this.hog && this.inputEnabled) this.controlHog();
    const list = this.gears.slice();
    for (const g of list) stepGear(g, this);
    this.gears = this.gears.filter(g => !g.dead);
    this.gameTicks++;
    if (this.script && this.script.onGameTick20 && this.gameTicks % 20 === 0) this.script.onGameTick20();
  }

  controlHog() {
    const hog = this.hog, inp = this.input;
    if (hog.drowning) return;
    // HedgehogChAngle (da = 1; precise: only every 5th tick)
    if (!inp.precise || this.gameTicks % 5 === 1) {
      if (inp.up && hog.Angle >= 0 + 1) hog.Angle -= 1;
      else if (inp.down && hog.Angle + 1 <= cMaxAngle) hog.Angle += 1;
    }
    const moving = (hog.State & gstMoving) !== 0;
    // Attack: power grows 1 per tick while held; fires on release or at max power
    const am = this.curAmmo;
    const canAttack = am !== AM.Nothing && this.getAmmoCount(am) > 0;
    if (this.attacking) {
      if (!canAttack) { this.attacking = false; this.power = 0; }
      else if (inp.attack && this.power < cMaxPower) this.power++;
      else this.fire();
    } else if (inp.attack && canAttack && !moving && !this.attackLatch) {
      this.attacking = true;
      this.attackLatch = true;
      this.power = 1;
      this.playSound('throwpowerup');
      // onAttack is called when the attack key is pressed (uCommandHandlers chAttack_p)
      if (this.script && this.script.onAttack) this.script.onAttack(am);
    }
    if (!inp.attack) this.attackLatch = false;
    // HedgehogStep: turn immediately, then one step every cHHStepTicks
    if ((inp.left || inp.right) && !moving && !this.attacking) {
      if (this.stepTicks > 0) this.stepTicks--;
      else {
        const wantNeg = inp.left;
        this.stepTicks = cHHStepTicks;
        if (F.isNegative(hog.dX) !== wantNeg) {
          hog.dX = F.WithSign(_0, wantNeg);
          this.followGear = hog;
        } else if ((this.gameFlags & gfArtillery) === 0) {
          deleteCI(this, hog);
          makeHedgehogStep(hog, this);
          addCI(this, hog);
        }
      }
    } else if (!inp.left && !inp.right) this.stepTicks = 0;
  }

  fire() {
    const hog = this.hog, am = this.curAmmo, a = this.ammo[am];
    const power = this.power;
    this.attacking = false;
    this.power = 0;
    this.playSound('throwrelease');
    // xx := SignAs(AngleSin(Angle), dX); yy := -AngleCos(Angle)
    const xx = F.SignAs(F.AngleSin(hog.Angle), hog.dX);
    const yy = F.neg(F.AngleCos(hog.Angle));
    const newDx = F.div_int(F.mul_int(xx, power), cPowerDivisor);
    const newDy = F.div_int(F.mul_int(yy, power), cPowerDivisor);
    const x = F.hwRound(hog.X), y = F.hwRound(hog.Y);
    const g = am === AM.Bazooka
      ? this.addGear(GT.Shell, x, y, newDx, newDy, 0)
      : this.addGear(GT.Grenade, x, y, newDx, newDy, a.timer);
    g.Hedgehog = hog;
    g.CollisionMask = lfNotCurHogCrate; // spawned at the current hog's position
    if (AmmoInfo[am].setBounce) {
      const elastic = F.div(F.int2hw(a.bounciness), _1000);
      if (F.lt(elastic, _1)) g.Elasticity = F.mul(g.Elasticity, elastic);
      else if (F.gt(elastic, _1)) g.Elasticity = F.sub(_1, F.div(F.sub(_1, g.Elasticity), elastic));
    }
    this.followGear = g;
    if (a.count !== AMMO_INFINITE) {
      a.count--;
      if (a.count === 0) this.curAmmo = AM.Nothing;
    }
  }
}
