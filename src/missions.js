// Ports of Data/Missions/Training/Basic_Training_-_Bazooka.lua and Basic_Training_-_Grenade.lua
import { AM } from './engine.js';
import { GT } from './gears.js';

const amBazooka = AM.Bazooka, amGrenade = AM.Grenade;

export class BazookaTraining {
  static title = 'Basic Bazooka Training';
  static map = { kind: 'drawn', width: 4096, height: 2048 };
  static flags = ['gfDisableWind', 'gfOneClanMode', 'gfInfAttack', 'gfSolidLand'];

  constructor(w) {
    this.w = w;
    this.weaponSelected = false;
    this.gamePhase = 0;
    this.targetsLeft = 0;
    this.targetGears = new Set();
    this.bazookasInGame = 0;
    this.bazookaGears = new Set();
    this.limitedAmmo = 10;
    this.limitedAmmoReset = -1;
    this.gameOver = false;
    this.shotsFired = 0;
    this.maxTargets = 0;
    this.flawless = true;
    this.missedTauntTimer = -1;
  }
  onGameInit() {
    const w = this.w;
    this.hog = w.addMissionHog(100);
    w.setGearPosition(this.hog, 1485, 2001);
  }
  onAmmoStoreInit() { this.w.setAmmo(amBazooka, 9); }
  onGearResurrect(gear) {
    if (gear === this.hog) {
      this.flawless = false;
      this.w.setGearPosition(this.hog, 1485, 2001);
      this.w.addCaption('Your hedgehog has been revived!');
    }
  }
  placeGirders() {
    const P = (x, y, f) => this.w.placeGirder(x, y, f);
    P(1520, 2018, 4); P(1449, 1927, 6); P(1341, 1989, 0); P(1141, 1990, 0); P(2031, 1907, 6);
    P(2031, 1745, 6); P(2398, 1985, 4); P(2542, 1921, 7); P(2617, 1954, 6); P(2565, 2028, 0);
    P(2082, 1979, 0); P(2082, 1673, 0); P(1980, 1836, 0); P(1716, 1674, 0); P(1812, 1832, 0);
    P(1665, 1744, 6); P(2326, 1895, 6); P(2326, 1734, 6); P(2326, 1572, 6); P(2275, 1582, 0);
    P(1738, 1714, 7); P(1818, 1703, 0); P(1939, 1703, 4); P(2805, 1781, 3); P(2905, 1621, 3);
    P(3005, 1441, 3); P(945, 1340, 5);
  }
  spawnTargets(phase) {
    if (phase === undefined) phase = this.gamePhase;
    const T = (x, y) => this.w.addGear(GT.Target, x, y, null, null, 0);
    if (phase === 0) { T(1734, 1656); T(1812, 1814); T(1974, 1818); }
    else if (phase === 2) { T(2102, 1655); T(2278, 1564); T(2080, 1961); }
    else if (phase === 3) { T(1141, 1972); T(1345, 1971); T(1892, 1680); }
    else if (phase === 4) { T(2584, 2010); }
    else if (phase === 5) { T(955, 1320); }
    else if (phase === 6) { T(2794, 1759); T(2894, 1599); T(2994, 1419); }
  }
  onGameStart() {
    this.placeGirders();
    this.spawnTargets();
    this.w.showMission('Basic Bazooka Training', 'Basic Training', 'Destroy all the targets!', -amBazooka, 0);
  }
  newGamePhase() {
    const w = this.w;
    if (this.gamePhase === 0) {
      w.showMission('Basic Bazooka Training', 'Select Weapon',
        'To begin with the training, select the bazooka from the ammo menu!|Open ammo menu: [Right click]|Select weapon: [Left click]', 2, 5000);
    } else if (this.gamePhase === 1) {
      w.showMission('Basic Bazooka Training', 'My First Bazooka',
        "Let's get started!|Launch some bazookas to destroy the targets!|Hold the Attack key pressed for more power.|Don't hit yourself!|Attack: [Space]|Aim: [Up]/[Down]|Walk: [Left]/[Right]", 2, 10000);
      this.spawnTargets();
    } else if (this.gamePhase === 2) {
      w.showMission('Basic Bazooka Training', 'Wind',
        'Bazookas are influenced by wind.|You see the wind strength at the bottom right corner.|Destroy the targets!', 2, 5000);
      w.setWind(50);
      this.spawnTargets();
    } else if (this.gamePhase === 3) {
      for (const g of this.bazookaGears) { w.deleteGear(g); w.playSound('vaporize'); }
      w.showMission('Basic Bazooka Training', 'Limited Ammo',
        'Your ammo is limited this time.|Destroy all targets with no more than 10 bazookas.', 2, 8000);
      w.setWind(-20);
      w.addAmmo(amBazooka, this.limitedAmmo);
      this.spawnTargets();
    } else if (this.gamePhase === 4) {
      w.showMission('Basic Bazooka Training', 'Bouncing Bomb',
        'The next target can only be reached by something called “bouncing bomb”.|Hint: Launch the bazooka horizontally at full power.', 2, 8000);
      w.setWind(90);
      this.spawnTargets();
      w.addAmmo(amBazooka, 100);
      if (w.curAmmo !== amBazooka) w.setWeapon(amBazooka);
    } else if (this.gamePhase === 5) {
      w.showMission('Basic Bazooka Training', 'High Target',
        'By the way, not only bazookas will bounce on water, but also grenades and many other things.|The next target is high in the sky.', 2, 8000);
      w.setWind(-33);
      this.spawnTargets();
    } else if (this.gamePhase === 6) {
      w.showMission('Basic Bazooka Training', 'Final Targets',
        'The final targets are quite tricky. You need to aim well.|Precise Aim: [Left Shift] + [Up]/[Down]|Hint: It might be easier if you vary the angle only slightly.', 2, 12000);
      w.setWind(75);
      this.spawnTargets();
    } else if (this.gamePhase === 7) {
      w.showMission('Basic Bazooka Training', 'Training complete!', 'Congratulations!', 4, 0);
      w.inputEnabled = false;
      w.addAmmo(amBazooka, 0);
      if (this.shotsFired > this.maxTargets) this.flawless = false;
      w.playSound(this.flawless ? 'flawless' : 'victory');
      this.gameOver = true;
      w.endGame();
    }
    this.gamePhase++;
  }
  onNewTurn() { if (this.gamePhase === 0) this.newGamePhase(); }
  onAttack(am) { if (am === amBazooka) this.w.hideMission(); }
  onGearAdd(g) {
    if (g.Kind === GT.Target) { this.targetsLeft++; this.maxTargets++; this.targetGears.add(g); }
    else if (g.Kind === GT.Shell) { this.bazookasInGame++; this.bazookaGears.add(g); this.shotsFired++; }
  }
  onGearDelete(g) {
    if (g.Kind === GT.Target) {
      this.targetsLeft--;
      this.targetGears.delete(g);
      if (this.targetsLeft <= 0) this.newGamePhase();
    } else if (g.Kind === GT.Shell) {
      this.bazookasInGame--;
      this.bazookaGears.delete(g);
      if (this.bazookasInGame === 0 && this.w.getAmmoCount(amBazooka) === 0) { this.limitedAmmoReset = 20; this.flawless = false; }
    }
  }
  onGearDamage(g) { if (g === this.hog) this.flawless = false; }
  onGameTick20() {
    const w = this.w;
    if (this.limitedAmmoReset > 0) this.limitedAmmoReset -= 20;
    if (this.limitedAmmoReset === 0) {
      if (!this.gameOver && this.bazookasInGame === 0 && w.getAmmoCount(amBazooka) === 0) {
        for (const g of [...this.targetGears]) w.deleteGear(g);
        this.spawnTargets(3);
        w.addCaption('Out of ammo! Try again!');
        w.addAmmo(amBazooka, this.limitedAmmo);
        w.setWeapon(amBazooka);
        this.missedTauntTimer = 1000;
      }
      this.limitedAmmoReset = -1;
    }
    if (this.missedTauntTimer > 0) this.missedTauntTimer -= 20;
    if (this.missedTauntTimer === 0) { w.playSound('missed'); this.missedTauntTimer = -1; }
    if (!this.weaponSelected && this.gamePhase === 1 && w.curAmmo === amBazooka) {
      this.newGamePhase();
      this.weaponSelected = true;
    }
  }
}

export class GrenadeTraining {
  static title = 'Basic Grenade Training';
  static map = { kind: 'image', name: 'Mushrooms' };
  static flags = ['gfDisableWind', 'gfOneClanMode', 'gfInfAttack', 'gfSolidLand', 'gfArtillery'];

  constructor(w) {
    this.w = w;
    this.weaponSelected = false;
    this.gamePhase = 0;
    this.targetsLeft = 0;
    this.targetGears = new Set();
    this.gameOver = false;
    this.shotsFired = 0;
    this.maxTargets = 0;
    this.flawless = true;
  }
  onGameInit() {
    this.hog = this.w.addMissionHog(1);
    this.w.setGearPosition(this.hog, 570, 157);
  }
  onAmmoStoreInit() { this.w.setAmmo(amGrenade, 9); }
  onGearResurrect(gear) {
    if (gear === this.hog) {
      this.flawless = false;
      this.w.setGearPosition(this.hog, 570, 157);
      this.w.addCaption('Your hedgehog has been revived!');
    }
  }
  placeGirders() {
    const P = (x, y, f) => this.w.placeGirder(x, y, f);
    P(918, 248, 1); P(888, 129, 6); P(844, 35, 1); P(932, 37, 3); P(926, 148, 6);
    P(73, 812, 5); P(189, 930, 5); P(15, 669, 6); P(15, 507, 6); P(15, 344, 6);
    P(62, 27, 0); P(229, 115, 0); P(1195, 250, 7); P(1285, 205, 1); P(1358, 201, 3);
    P(1756, 415, 6); P(1893, 95, 6); P(1005, 333, 5); P(1860, 187, 0);
  }
  spawnTargets() {
    const T = (x, y) => this.w.addGear(GT.Target, x, y, null, null, 0);
    const p = this.gamePhase;
    if (p === 0) T(945, 498);
    else if (p === 2) { T(233, 97); T(333, 255); T(753, 225); }
    else if (p === 3) { T(15, 240); T(61, 9); T(882, 39); }
    else if (p === 4) { T(1318, 208); T(1697, 250); T(323, 960); T(1852, 100); }
    else if (p === 5) { T(186, 473); T(950, 250); T(1102, 345); T(1556, 297); }
  }
  onGameStart() {
    this.placeGirders();
    this.spawnTargets();
    this.w.showMission('Basic Grenade Training', 'Basic Training', 'Destroy all the targets!', -amGrenade, 0);
  }
  newGamePhase() {
    const w = this.w;
    if (this.gamePhase === 0) {
      w.showMission('Basic Grenade Training', 'Select Weapon',
        'To begin with the training, select the grenade from the ammo menu!|Open ammo menu: [Right click]|Select weapon: [Left click]', 2, 5000);
    } else if (this.gamePhase === 1) {
      w.showMission('Basic Grenade Training', 'Warming Up',
        'Throw a grenade to destroy the target!|Hold the Attack key pressed for more power.|Attack: [Space]|Aim: [Up]/[Down]|Change direction: [Left]/[Right]|Note: Walking is disabled in this mission.', 2, 20000);
      this.spawnTargets();
    } else if (this.gamePhase === 2) {
      w.showMission('Basic Grenade Training', 'Timer',
        'You can change the detonation timer of grenades.|Grenades explode after 1 to 5 seconds (you decide).|Set detonation timer: [1]-[5]', 2, 15000);
      this.spawnTargets();
    } else if (this.gamePhase === 3) {
      w.showMission('Basic Grenade Training', 'No Wind Influence',
        'Unlike bazookas, grenades are not influenced by wind.|Destroy the targets!', 2, 6000);
      w.setWind(50);
      this.spawnTargets();
    } else if (this.gamePhase === 4) {
      w.showMission('Basic Grenade Training', 'Bounciness',
        'You can set the bounciness of grenades (and grenade-like weapons).|Grenades with high bounciness bounce a lot and behave chaotic.|With low bounciness, it barely bounces at all, but it is much more predictable.|Try out different bounciness levels to reach difficult targets.|Set bounciness: [Left Shift] + [1]-[5]', 2, 20000);
      this.spawnTargets();
    } else if (this.gamePhase === 5) {
      w.showMission('Basic Grenade Training', 'Final Targets',
        'Good job! Now destroy the final targets to finish the training.|Precise Aim: [Left Shift] + [Up]/[Down]', 2, 7000);
      this.spawnTargets();
    } else if (this.gamePhase === 6) {
      w.showMission('Basic Grenade Training', 'Training complete!', 'Congratulations!', 4, 0);
      w.inputEnabled = false;
      w.addAmmo(amGrenade, 0);
      if (this.shotsFired > this.maxTargets) this.flawless = false;
      w.playSound(this.flawless ? 'flawless' : 'victory');
      this.gameOver = true;
      w.endGame();
    }
    this.gamePhase++;
  }
  onNewTurn() { if (this.gamePhase === 0) this.newGamePhase(); }
  onGameTick20() {
    if (!this.weaponSelected && this.gamePhase === 1 && this.w.curAmmo === amGrenade) {
      this.newGamePhase();
      this.weaponSelected = true;
    }
  }
  onAttack(am) { if (am === amGrenade) this.w.hideMission(); }
  onGearAdd(g) {
    if (g.Kind === GT.Target) { this.targetsLeft++; this.maxTargets++; this.targetGears.add(g); }
    else if (g.Kind === GT.Grenade) this.shotsFired++;
  }
  onGearDelete(g) {
    if (g.Kind === GT.Target) {
      this.targetsLeft--;
      this.targetGears.delete(g);
      if (this.targetsLeft <= 0) this.newGamePhase();
    }
  }
  onGearDamage(g) { if (g === this.hog) this.flawless = false; }
}

export const Missions = [BazookaTraining, GrenadeTraining];
