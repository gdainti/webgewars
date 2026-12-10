// Renderer — follows uWorld.DrawWorldStereo / uGearsRender / uVisualGears draw order.
// Transform matches the engine: pixelX = vw/2 + (x + WorldDx) * zoom/2
//                               pixelY = vh/2 + ((y + WorldDy) - vh/2) * zoom/2
// so at cDefaultZoomLevel (2.0) the world is drawn 1:1 in screen pixels.
import * as F from './fixed.js';
import { GT } from './gears.js';
import { VG } from './vgears.js';
import { AM, AmmoInfo } from './engine.js';
import { Assets, sprite } from './assets.js';
import {
  cMaxAngle, cPowerDivisor, cWaveHeight, cVisibleWater, cHHRadius, cCloudOffset,
  cDefaultZoomLevel, cMinZoomLevel, cMaxZoomLevel, cZoomDelta, cZoomDeltaSmall, cCursorEdgesDist, cCamLimitX, cCamLimitY, cGearScrEdgesDist, clanColor, AMMO_INFINITE,
} from './constants.js';

const WaterTop = [84, 92, 157];
const WaterBottom = [52, 60, 125];
const WaterOpacity = 0x80;
const SkyColor = 'rgb(19,18,82)';
const AMSlotSize = 32, AMSlotPadding = 0, BORDERSIZE = 2;

export class Renderer {
  constructor(canvas, world) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.world = world;
    this.zoom = cDefaultZoomLevel;
    const L = world.land;
    this.WorldDx = -(L.leftX + (L.playWidth >> 1));
    this.WorldDy = 0;
    this.zoomValue = cDefaultZoomLevel;
    this.userZoom = cDefaultZoomLevel;
    this.cursor = { x: 0, y: 0 };
    this.prev = { x: 0, y: 0 };
    this.cursorDelta = { x: 0, y: 0 };
    this.amShowing = false;
    this.resize();
    this.WorldDy = -(L.height - (L.playHeight >> 1)) + (this.vh >> 1);
    this.cursor.y = this.vh >> 1;
    this.prev.y = this.cursor.y;
  }

  resize() {
    const dpr = window.devicePixelRatio || 1;
    this.vw = this.canvas.clientWidth;
    this.vh = this.canvas.clientHeight;
    this.canvas.width = Math.round(this.vw * dpr);
    this.canvas.height = Math.round(this.vh * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  sx(x) { return this.vw / 2 + (x + this.WorldDx) * this.zoom / 2; }
  sy(y) { return this.vh / 2 + ((y + this.WorldDy) - this.vh / 2) * this.zoom / 2; }
  // engine-space helpers (already offset, as DrawTexture receives them)
  ex(x) { return this.vw / 2 + x * this.zoom / 2; }
  ey(y) { return this.vh / 2 + (y - this.vh / 2) * this.zoom / 2; }

  get viewW() { return Math.round(this.vw / this.zoom * 2) / 2; }

  // ---------------- camera (uWorld.MoveCamera / CameraBounds) ----------------
  // CursorPoint is screen-space relative to the centre in X and bottom-up in Y
  // (screen x = vw/2 + X, screen y = vh - Y). The mouse moves it by relative deltas
  // (SDL relative mouse mode -> pointer lock here); MoveCamera turns it into WorldDx/WorldDy.
  moveCamera() {
    const w = this.world;
    const cur = this.cursor, prev = this.prev;
    const menu = w.showAmmoMenu;
    const cursorVisible = menu; // updateCursorVisibility: ammo menu (no targeted weapons here)
    // uCursor.updatePosition
    if (document.hasFocus()) {
      cur.x += this.cursorDelta.x;
      cur.y -= this.cursorDelta.y;
    }
    this.cursorDelta.x = 0; this.cursorDelta.y = 0;

    // ShowAmmoMenu: AMShowingUp puts the cursor on the menu's top-right corner,
    // AMHiding sets prevPoint := CursorPoint; while showing, FollowGear := nil
    if (menu && !this.amShowing) {
      this.amShowing = true;
      const r = this.ammoRect();
      cur.x = r.x + r.w - 3;
      cur.y = this.vh - r.y - 1;
    } else if (!menu && this.amShowing) {
      this.amShowing = false;
      prev.x = cur.x; prev.y = cur.y;
    }
    if (menu) w.followGear = null;

    const z = Math.round(200 / this.zoom);
    const g = w.followGear;
    if (g && !cursorVisible && !menu) {
      if (Math.abs(cur.x - prev.x) + Math.abs(cur.y - prev.y) > 4) {
        // the player grabbed the camera
        w.followGear = null;
        prev.x = cur.x; prev.y = cur.y;
        return;
      }
      const dstX = F.hwRound(g.X) + F.hwSign(g.dX) * z + this.WorldDx;
      cur.x = Math.trunc((prev.x * 7 + dstX) / 8);
      if (this.vh < 600 || F.lt(F.hwAbs(F.mul_int(g.dY, z)), F.int2hw(10)))
        cur.y = Math.trunc((prev.y * 7 + this.vh - (F.hwRound(g.Y) + this.WorldDy)) / 8);
      else
        cur.y = Math.trunc((prev.y * 7 + this.vh - (F.hwRound(g.Y) + F.hwSign(g.dY) * z + this.WorldDy)) / 8);
    }

    if (cur.x === prev.x && cur.y === prev.y) { this.cameraBounds(); return; }

    if (menu) {
      const r = this.ammoRect();
      if (cur.x < r.x + 3) cur.x = r.x + 3;
      if (cur.x > r.x + r.w - 3) cur.x = r.x + r.w - 3;
      if (cur.y > this.vh - r.y - 1) cur.y = this.vh - r.y - 1;
      if (cur.y < this.vh - (r.y + r.h - AMSlotSize - 5)) cur.y = this.vh - (r.y + r.h - AMSlotSize - 5);
      prev.x = cur.x; prev.y = cur.y;
      this.cameraBounds();
      return;
    }

    const E = cursorVisible ? cCursorEdgesDist : cGearScrEdgesDist;
    if (cursorVisible || w.followGear) {
      // the border around the screen that moves the camera when the cursor is near it
      const sw = Math.trunc(this.vw / this.zoom); // trunc(cScreenWidth / cScaleFactor)
      if (cur.x < -sw + E) { this.WorldDx -= cur.x + sw - E; cur.x = -sw + E; }
      else if (cur.x > sw - E) { this.WorldDx -= cur.x - sw + E; cur.x = sw - E; }
      const shs = Math.min((this.vh >> 1) - Math.trunc(this.vh / this.zoom) + E, this.vh - E);
      if (cur.y < shs) { this.WorldDy += cur.y - shs; cur.y = shs; }
      else if (cur.y > this.vh - E) { this.WorldDy += cur.y - this.vh + E; cur.y = this.vh - E; }
    } else if (document.hasFocus()) {
      // free camera: the mouse drags the world directly
      this.WorldDx -= cur.x - prev.x;
      this.WorldDy += cur.y - prev.y;
      cur.x = 0;
      cur.y = this.vh >> 1;
    }
    prev.x = cur.x; prev.y = cur.y;
    this.cameraBounds();
  }
  // settle the camera onto the follow gear (the engine converges over its first frames)
  snapCamera() { for (let i = 0; i < 120; i++) this.moveCamera(); }

  // chZoomIn / chZoomOut / chZoomReset (wheel up / wheel down / middle button)
  zoomIn(precise) { this.zoomValue = Math.min(cMinZoomLevel, this.zoomValue + (precise ? cZoomDeltaSmall : cZoomDelta)); }
  zoomOut(precise) { this.zoomValue = Math.max(cMaxZoomLevel, this.zoomValue - (precise ? cZoomDeltaSmall : cZoomDelta)); }
  zoomReset(precise) { this.zoomValue = precise ? cDefaultZoomLevel : this.userZoom; }
  // DrawWorld: zoom approaches ZoomValue by 0.002 per ms
  stepZoom(lag) {
    if (this.zoomValue < this.zoom) this.zoom = Math.max(this.zoomValue, this.zoom - 0.002 * lag);
    else if (this.zoomValue > this.zoom) this.zoom = Math.min(this.zoomValue, this.zoom + 0.002 * lag);
  }

  cameraBounds() {
    const L = this.world.land;
    const sw = this.vw / this.zoom * 2 / 2, sh = this.vh / this.zoom * 2 / 2;
    if (this.WorldDy > -sh + this.vh / 2 - L.topY + cCamLimitY)
      this.WorldDy = Math.trunc(-sh + this.vh / 2 - L.topY + cCamLimitY);
    if ((L.rightX - L.leftX + cCamLimitX * 2) / 2 < sw) this.WorldDx = -((L.leftX + L.rightX) / 2) | 0;
    else {
      if (this.WorldDx < -L.width - cCamLimitX + sw) this.WorldDx = Math.trunc(-L.width - cCamLimitX + sw);
      if (this.WorldDx > cCamLimitX - sw) this.WorldDx = Math.trunc(cCamLimitX - sw);
    }
    const lowBound = Math.trunc(sh) + (this.vh >> 1) - L.waterLine - cVisibleWater;
    if (this.WorldDy < lowBound) this.WorldDy = lowBound;
  }

  // ---------------- main ----------------
  draw(lag = 16) {
    const w = this.world, L = w.land, ctx = this.ctx;
    this.stepZoom(lag);
    this.moveCamera();
    ctx.imageSmoothingEnabled = false;

    const screenBottom = this.WorldDy - this.vh / this.zoom * 2 / 2 - (this.vh >> 1) + L.waterLine;
    const offsetY = 10 * Math.min(0, -145 - screenBottom);
    const skyOffset = (offsetY / 35 | 0) + cWaveHeight;
    let horizontOffset = skyOffset;
    if (screenBottom > skyOffset) horizontOffset += ((screenBottom - skyOffset) / 20) | 0;

    ctx.fillStyle = SkyColor;
    ctx.fillRect(0, 0, this.vw, this.vh);

    this.drawRepeated(Assets.sky, ((this.WorldDx + (L.width >> 1)) * 3 / 8) | 0, skyOffset);
    this.drawRepeated(Assets.horizont, ((this.WorldDx + (L.width >> 1)) * 3 / 5) | 0, horizontOffset);

    this.drawVGLayer(0, skyOffset);
    this.drawVGLayer(4, skyOffset);

    // distant water + waves
    this.drawWater(255, skyOffset);
    this.drawWaves(1, 0 - (this.WorldDx / 32 | 0), (offsetY / 35 | 0), -49, 64);
    this.drawWaves(-1, 25 + (this.WorldDx / 25 | 0), (offsetY / 38 | 0), -37, 48);
    this.drawWaves(1, 75 - (this.WorldDx / 19 | 0), (offsetY / 45 | 0), -23, 32);
    this.drawWaves(-1, 100 + (this.WorldDx / 14 | 0), (offsetY / 70 | 0), -7, 24);

    this.drawVGLayer(5, 0);
    this.drawLand();
    this.drawWater(255, 0);

    this.drawVGLayer(1, 0);
    this.drawGears();
    this.drawVGLayer(6, 0);

    this.drawWater(WaterOpacity, 0);
    this.drawWaves(1, 25 - (this.WorldDx / 9 | 0), 0, 0, 12);
    this.drawWaves(-1, 50 + (this.WorldDx / 6 | 0), -(offsetY / 40 | 0), 23, 8);
    this.drawWater(WaterOpacity, -(offsetY / 20 | 0), 23);
    this.drawWaves(1, 75 - (this.WorldDx / 4 | 0), -(offsetY / 20 | 0), 37, 2);
    this.drawWater(WaterOpacity, -(offsetY / 10 | 0), 47);
    this.drawWaves(-1, 25 + (this.WorldDx / 3 | 0), -(offsetY / 10 | 0), 59, 0);

    this.drawGearsGui();
    this.drawVGLayer(2, 0);
    this.drawVGLayer(3, 0);

    this.renderAttackBar();
    this.drawCaptions();
    this.drawMission();
    this.drawWindBar();
    if (w.showAmmoMenu) this.drawAmmoMenu();
  }

  // DrawLand: blit only the on-screen part of the land texture
  drawLand() {
    const L = this.world.land, k = this.zoom / 2;
    let sx0 = Math.floor(-this.WorldDx - this.vw / 2 / k) - 1;
    let sy0 = Math.floor(-this.WorldDy + this.vh / 2 - this.vh / 2 / k) - 1;
    let sw = Math.ceil(this.vw / k) + 2, sh = Math.ceil(this.vh / k) + 2;
    if (sx0 < 0) { sw += sx0; sx0 = 0; }
    if (sy0 < 0) { sh += sy0; sy0 = 0; }
    sw = Math.min(sw, L.width - sx0);
    sh = Math.min(sh, L.height - sy0);
    if (sw <= 0 || sh <= 0) return;
    this.ctx.drawImage(L.canvas, sx0, sy0, sw, sh, this.sx(sx0), this.sy(sy0), sw * k, sh * k);
  }

  // DrawRepeated: tile horizontally, bottom-aligned to LAND_HEIGHT + offset
  drawRepeated(img, shift, offsetY) {
    if (!img) return;
    const L = this.world.land;
    const w = img.width, h = img.height;
    const sw = this.vw / this.zoom * 2 / 2;
    const y = this.ey(this.WorldDy + L.height + offsetY - h);
    const dh = h * this.zoom / 2, dw = w * this.zoom / 2;
    let i = shift % w;
    if (i > 0) i -= w;
    i -= w * ((sw / w | 0) + 1);
    for (; i <= sw; i += w) this.ctx.drawImage(img, this.ex(i), y, dw, dh);
  }

  drawWater(alpha, offsetY, extraTop = 0) {
    const L = this.world.land, ctx = this.ctx;
    const top = this.ey(offsetY + this.WorldDy + L.waterLine + extraTop);
    if (top > this.vh) return;
    const t = Math.max(top, 0);
    const grd = ctx.createLinearGradient(0, top, 0, this.vh);
    const a = alpha / 255;
    grd.addColorStop(0, `rgba(${WaterTop[0]},${WaterTop[1]},${WaterTop[2]},${a})`);
    grd.addColorStop(1, `rgba(${WaterBottom[0]},${WaterBottom[1]},${WaterBottom[2]},${a})`);
    ctx.fillStyle = grd;
    ctx.fillRect(0, t, this.vw, this.vh - t);
  }

  // DrawWaves: tiled BlueWater strip, cWaveHeight px above the waterline
  drawWaves(dir, dX, dY, oX, tnt) {
    const img = Assets.water;
    if (!img) return;
    const L = this.world.land, ctx = this.ctx;
    const sh = img.height, sw = img.width;
    const dy = -cWaveHeight + dY;
    const topy = L.waterLine + this.WorldDy + dy;
    const y = this.ey(topy);
    if (y > this.vh || y + sh * this.zoom / 2 < 0) return;
    // Tint(tnt*WaterColor/255 + 255-tnt) — pre-tinted and cached, never ctx.filter (very slow)
    const src = tnt > 0 ? waveTint(img, tnt) : img;
    const shift = ((this.world.realTicks >> 6) * dir + dX - this.WorldDx) % sw;
    const dw = sw * this.zoom / 2, dh = sh * this.zoom / 2;
    let x = -this.vw / this.zoom - sw + (shift % sw);
    for (; this.ex(x) < this.vw; x += sw) ctx.drawImage(src, this.ex(x), y, dw, dh);
  }

  // ---------------- gears ----------------
  drawGears() {
    for (const g of this.world.gears) if (!g.dead) this.drawGear(g);
  }

  drawGear(g) {
    const x = F.hwRound(g.X) + this.WorldDx;
    const y = F.hwRound(g.Y) + this.WorldDy;
    switch (g.Kind) {
      case GT.Shell:
        this.spriteRotated('bazookaShell', x, y, 0, this.dxdy2angle(g.dY, g.dX));
        break;
      case GT.Grenade:
        this.spriteRotated('bomb', x, y, 0, g.DirAngle);
        break;
      case GT.Target:
        this.ctx.save();
        this.ctx.globalAlpha = Math.min(1, g.Timer / 1000);
        this.drawSprite('target', x - 16, y - 16, 0);
        this.ctx.restore();
        break;
      case GT.Hedgehog:
        this.drawHH(g, x, y);
        break;
    }
  }

  dxdy2angle(dY, dX) { return Math.atan2(F.hwFloat2Float(dY), F.hwFloat2Float(dX)) * 180 / Math.PI; }

  // DrawHH (uGearsRender.pas)
  drawHH(g, ox, oy) {
    const w = this.world;
    const sx = ox + 1, sy = oy - 3;
    const sign = F.isNegative(g.dX) ? -1 : 1;
    if (g.drowning) { this.drawHedgehog(sx, sy, sign, 0, 4, 0); return; }

    const am = w.curAmmo;
    const aangle = g.Angle * 180 / cMaxAngle - 90;
    const hx = ox + 8 * sign, hy = oy - 2;
    let defaultPos = true;

    if ((g.State & 4) !== 0) {
      // moving: falling pose (Pos 1, Step 1)
      this.drawHedgehog(sx, sy, sign, 1, 1, 0);
      defaultPos = false;
    } else if ((w.input.left || w.input.right) && w.inputEnabled) {
      this.drawHedgehog(sx, sy, sign, 0, (w.visStepPos >> 1), 0);
      defaultPos = false;
    } else if (am !== AM.Nothing) {
      // crosshair + aiming pose + weapon in hand
      this.drawCrosshair(g, ox, oy, sign);
      if (am === AM.Bazooka) this.spriteRotated('handBazooka', hx, hy, sign, aangle);
      else if (am === AM.Grenade) this.spriteRotated('handGrenade', hx, hy, sign, aangle);
      this.drawHedgehog(sx, sy, sign, 0, 4, 0);
      defaultPos = false;
    }
    if (defaultPos) {
      const frame = ((this.world.realTicks / 128 | 0) + (g.Pos || 0)) % 19;
      this.spriteRotatedF('hhIdle', sx, sy, frame, sign, 0);
    }
    // finger pointing at the current hog
    if (w.showFinger) this.drawFinger(ox, oy);
  }

  // DrawHedgehog(X,Y,Dir,Pos,Step,Angle): frame (col=Step,row=Pos) of the 32x32 grid
  drawHedgehog(x, y, dir, pos, step, angle) {
    const img = Assets.hedgehog;
    if (!img) return;
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(this.ex(x), this.ey(y));
    ctx.scale(this.zoom / 2 * (dir < 0 ? -1 : 1), this.zoom / 2);
    if (angle) ctx.rotate(angle * Math.PI / 180);
    ctx.drawImage(img, step * 32, pos * 32, 32, 32, -16, -16, 32, 32);
    ctx.restore();
  }

  drawCrosshair(g, ox, oy, sign) {
    const phi = g.Angle * Math.PI / cMaxAngle;
    const dx = sign * Math.sin(phi), dy = -Math.cos(phi);
    const cx = F.hwRound(g.X) + dx * 80 + this.WorldDx;
    const cy = F.hwRound(g.Y) + dy * 80 + this.WorldDy;
    const img = Assets.crosshair;
    if (!img) return;
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(this.ex(cx), this.ey(cy));
    ctx.rotate(sign * (g.Angle * 180 / cMaxAngle) * Math.PI / 180);
    ctx.scale(this.zoom / 2, this.zoom / 2);
    // DrawTextureRotated(CrosshairTexture, 12, 12, ...) -> 24x24, with setTintAdd(true):
    // the clan colour is ADDED to the texture (default.fs), so the black crosshair turns red
    const t = tintAddImage(img, clanColor);
    ctx.drawImage(t, -12, -12, 24, 24);
    ctx.restore();
  }

  drawFinger(ox, oy) {
    const ty = oy - 32 - 24;
    const img = Assets.fingerBack, img2 = Assets.finger;
    if (!img) return;
    const frame = (this.world.realTicks / 32 | 0) % 16;
    const dAngle = 180; // pointing down at the hog
    this.spriteRotatedF('fingerBack', ox, ty, frame, 1, dAngle, 32, 48);
    this.spriteRotatedF('finger', ox, ty, frame, 1, dAngle, 32, 48, clanColor);
  }

  // RenderGearTimer: DrawTextureCentered(x+8, y+8, Tex) with the seconds string
  // the texture is refreshed when Timer > 500 and Timer mod 1000 = 0, so "1" stays until detonation
  renderGearTimer(g, x, y) {
    if (!g.RenderTimer || g.Timer <= 0) return;
    const s = String(Math.max(1, Math.ceil(g.Timer / 1000)));
    this.drawTag(this.ex(x + 8), this.ey(y + 8), s, '#ffffff', 10);
  }

  // DrawGearsGui: gear timers etc., drawn after the water layers
  drawGearsGui() {
    for (const g of this.world.gears)
      if (!g.dead) this.renderGearTimer(g, F.hwRound(g.X) + this.WorldDx, F.hwRound(g.Y) + this.WorldDy);
  }

  // RenderAttackBar (AttackBar = 2): sprPower dots along the aim vector
  renderAttackBar() {
    const w = this.world;
    if (!w.attacking || !w.hog) return;
    const g = w.hog;
    const sign = F.isNegative(g.dX) ? -1 : 1;
    const tdx = sign * Math.sin(g.Angle * Math.PI / cMaxAngle);
    const tdy = -Math.cos(g.Angle * Math.PI / cMaxAngle);
    const n = (g.Angle, (w.power * 24 / cPowerDivisor) | 0);
    const gx = F.hwRound(g.X) + this.WorldDx, gy = F.hwRound(g.Y) + this.WorldDy;
    for (let i = n; i >= 0; i--)
      this.drawSprite('power', gx + Math.round(tdx * (24 + i * 2)) - 16, gy + Math.round(tdy * (24 + i * 2)) - 16, i);
  }

  // ---------------- visual gears ----------------
  drawVGLayer(layer, skyOffset) {
    for (const v of this.world.vgears) {
      if (v.dead || v.layer !== layer) continue;
      const x = Math.round(v.X) + this.WorldDx;
      const y = Math.round(v.Y) + this.WorldDy + (layer === 0 || layer === 4 ? skyOffset : 0);
      const ctx = this.ctx;
      switch (v.kind) {
        case VG.Cloud:
          this.drawTextureF('clouds', v.Scale, x, y, v.Frame, 1, 256, 128);
          break;
        case VG.Flake:
          ctx.save();
          ctx.globalAlpha = v.alpha / 255;
          this.spriteRotatedF('flake', x, y, v.Frame, 1, v.Angle, 64, 64, 0, v.Scale);
          ctx.restore();
          break;
        case VG.SmokeTrace:
          if (v.State < 8) this.drawSprite('smokeTrace', x, y, v.State);
          break;
        case VG.Explosion:
          this.drawSprite('expl50', x - 32, y - 32, v.State);
          break;
        case VG.ExplPart:
          this.drawSprite('explPart', x - 16, y - 16, 7 - v.Frame);
          break;
        case VG.ExplPart2:
          this.drawSprite('explPart2', x - 16, y - 16, 7 - v.Frame);
          break;
        case VG.Fire:
          this.drawSprite('flame', x - 8, y, ((this.world.realTicks >> 6) + v.Frame) % 8);
          break;
        case VG.Splash: {
          const fr = 19 - ((v.FrameTicks / v.Timer / 37) | 0);
          this.drawTextureF('splash', v.Scale, x, y - ((80 + 8) * v.Scale) / 2, Math.max(0, Math.min(19, fr)), 1, 80, 50);
          break;
        }
        case VG.Droplet:
          this.drawSprite('droplet', x - 8, y - 8, v.Frame);
          break;
        case VG.Bubble:
          this.drawSprite('bubbles', x - 8, y - 8, v.Frame);
          break;
      }
    }
  }

  // ---------------- sprite helpers ----------------
  // DrawSprite(spr, x, y, frame): top-left anchored, frame col = frame div ny, row = frame mod ny
  drawSprite(name, x, y, frame) {
    const s = sprite(name);
    if (!s) return;
    const ny = (s.img.height / s.h) | 0 || 1;
    const col = (frame / ny) | 0, row = frame % ny;
    this.ctx.drawImage(s.img, col * s.w, row * s.h, s.w, s.h,
      this.ex(x), this.ey(y), s.w * this.zoom / 2, s.h * this.zoom / 2);
  }

  // DrawSpriteRotated -> DrawTextureRotated(tex, Width, Height, ...): Width/Height are HALF sizes,
  // so the whole texture is drawn into a (2*Width x 2*Height) quad. Dir<0 mirrors and rotates by -Angle.
  spriteRotated(name, x, y, dir, angle) {
    const s = sprite(name);
    if (!s) return;
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(this.ex(x), this.ey(y));
    ctx.scale(this.zoom / 2, this.zoom / 2);
    if (angle) ctx.rotate((dir < 0 ? -angle : angle) * Math.PI / 180);
    if (dir < 0) ctx.scale(-1, 1);
    ctx.drawImage(s.img, -s.w, -s.h, s.w * 2, s.h * 2);
    ctx.restore();
  }

  spriteRotatedF(name, x, y, frame, dir, angle, fw, fh, tint = 0, scale = 1) {
    const s = sprite(name);
    if (!s) return;
    const w = fw || s.w, h = fh || s.h;
    const ny = (s.img.height / h) | 0 || 1;
    const col = (frame / ny) | 0, row = frame % ny;
    const ctx = this.ctx;
    const img = tint ? tintImage(s.img, tint) : s.img;
    ctx.save();
    ctx.translate(this.ex(x), this.ey(y));
    ctx.scale(this.zoom / 2 * scale, this.zoom / 2 * scale);
    if (dir < 0) ctx.scale(-1, 1);
    if (angle) ctx.rotate(angle * Math.PI / 180);
    ctx.drawImage(img, col * w, row * h, w, h, -w / 2, -h / 2, w, h);
    ctx.restore();
  }

  drawTextureF(name, scale, x, y, frame, dir, fw, fh) {
    const s = sprite(name);
    if (!s) return;
    const w = fw || s.w, h = fh || s.h;
    const ny = (s.img.height / h) | 0 || 1;
    const col = (frame / ny) | 0, row = frame % ny;
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(this.ex(x), this.ey(y));
    ctx.scale(this.zoom / 2 * scale * (dir < 0 ? -1 : 1), this.zoom / 2 * scale);
    ctx.drawImage(s.img, col * w, row * h, w, h, -w / 2, -h / 2, w, h);
    ctx.restore();
  }

  // ---------------- text / HUD ----------------
  // WriteInRoundRect: 2px white border, near-black fill, 2px padding
  drawTag(cx, cy, text, color, fontPx, align = 'center') {
    const ctx = this.ctx;
    ctx.save();
    ctx.font = `bold ${fontPx}px HWFont, DejaVu Sans, sans-serif`;
    ctx.textBaseline = 'top';
    const m = ctx.measureText(text);
    const tw = Math.ceil(m.width), th = Math.ceil(fontPx * 1.22);
    const w = tw + 8, h = th + 4;
    let x = align === 'center' ? cx - w / 2 : cx;
    const y = cy - h / 2;
    ctx.fillStyle = '#ffffff';
    roundRect(ctx, x, y, w, h, 2);
    ctx.fill();
    ctx.fillStyle = 'rgb(0,0,16)';
    roundRect(ctx, x + 2, y + 2, w - 4, h - 4, 2);
    ctx.fill();
    ctx.fillStyle = color;
    ctx.fillText(text, x + 4, y + 2);
    ctx.restore();
    return { w, h };
  }

  drawCaptions() {
    const w = this.world;
    let offset = 8;
    for (const grp of ['gameState', 'ammoinfo', 'volume', 'message', 'message2', 'ammostate']) {
      const c = w.captions[grp];
      if (!c) continue;
      if (c.end <= w.realTicks) { delete w.captions[grp]; continue; }
      const r = this.drawTag(this.vw / 2, offset + 14, c.text, cssColor(c.color), 24);
      offset += r.h + 2;
    }
  }

  // Mission panel: DrawTextureCentered(0, min(vh/2 + 100, vh - 48 - h))
  drawMission() {
    const m = this.world.mission;
    if (!m || m.timer <= 0) return;
    this.drawHelpWindow(m, (w, h) => [Math.round(this.vw / 2 - w / 2), Math.round(Math.min(this.vh / 2 + 100, this.vh - 48 - h))]);
  }

  // RenderHelpWindow: icon, caption (white), sub caption (#c7c7c7), description lines
  drawHelpWindow(m, place) {
    const ctx = this.ctx;
    ctx.save();
    const F16 = 'bold 12px HWFont, DejaVu Sans, sans-serif';
    ctx.font = F16;
    const lines = m.text ? m.text.split('|') : [];
    const wa = 4 + 4, ha = 4;
    let w = 0, h = 0;
    ctx.font = F16;
    w = Math.max(w, ctx.measureText(m.caption).width + 36 + wa);
    h += 15 + ha;
    w = Math.max(w, ctx.measureText(m.sub).width + 36 + wa);
    h += 15 + ha;
    for (const l of lines) { w = Math.max(w, ctx.measureText(l).width + wa); h += 15 + ha; }
    w += wa; h += ha + 8;
    const [x, y] = place(w, h);
    ctx.fillStyle = '#ffffff';
    roundRect(ctx, x, y, w, h, 2); ctx.fill();
    ctx.fillStyle = 'rgb(0,0,16)';
    roundRect(ctx, x + 2, y + 2, w - 4, h - 4, 2); ctx.fill();
    ctx.textBaseline = 'top';
    let ty = y + ha;
    ctx.fillStyle = '#ffffff';
    ctx.fillText(m.caption, x + 36 + 4, ty); ty += 15 + ha;
    ctx.fillStyle = '#c7c7c7';
    ctx.fillText(m.sub, x + 36 + 4, ty); ty += 15 + ha;
    for (const l of lines) {
      const i = l.indexOf(':');
      if (i > 0) {
        ctx.fillStyle = '#c7c7c7';
        ctx.fillText(l.slice(0, i + 1), x + 6, ty);
        const off = ctx.measureText(l.slice(0, i + 1)).width;
        ctx.fillStyle = '#707070';
        ctx.fillText(l.slice(i + 1), x + 6 + off, ty);
      } else {
        ctx.fillStyle = '#707070';
        ctx.fillText(l, x + 6, ty);
      }
      ty += 15 + ha;
    }
    // icon
    const icon = m.icon;
    if (icon < 0) {
      const i = -icon - 1;
      this.blitSheet('ammos', ((i >> 4) * 32), ((i % 16) * 32), 32, 32, x + 6, y + 6);
    } else {
      this.blitSheet('missions', 0, icon * 32, 32, 32, x + 6, y + 6);
    }
    ctx.restore();
  }

  blitSheet(name, sx, sy, sw, sh, dx, dy) {
    const s = sprite(name);
    if (!s) return;
    this.ctx.drawImage(s.img, sx, sy, sw, sh, dx, dy, sw, sh);
  }

  // Wind bar (uWorld.pas): DrawSprite(sprWindBar, (cScreenWidth shr 1) - 180, cScreenHeight - 30).
  // HUD x is relative to the screen centre, so this is 180px from the RIGHT edge.
  drawWindBar() {
    const ctx = this.ctx;
    const bar = sprite('windBar');
    if (!bar) return;
    const offsetX = 30, offsetY = 180;
    const x = this.vw - offsetY;
    const y = this.vh - offsetX;
    ctx.drawImage(bar.img, x, y);
    const wbw = this.world.windBar.width;
    const t = (this.world.realTicks >> 6) % 9;
    if (wbw > 0) {
      const src = sprite('windR');
      if (src) ctx.drawImage(src.img, Math.max(0, 8 - t), 0, Math.min(wbw, 72), 13, x + 77, y + 2, Math.min(wbw, 72), 13);
    } else if (wbw < 0) {
      const src = sprite('windL');
      if (src) ctx.drawImage(src.img, t, 0, Math.min(-wbw, 72), 13, x + 74 + wbw, y + 2, Math.min(-wbw, 72), 13);
    }
  }

  // AmmoRect (landscape-off desktop layout, with number column). x is relative to the
  // screen centre like CursorPoint.X: AmmoRect.x := (cScreenWidth shr 1) - w - AMSlotSize
  ammoRect() {
    const w = this.world, slots = [];
    for (const k of Object.keys(w.ammo)) {
      const am = +k;
      if (w.ammo[am].count > 0 && AmmoInfo[am]) slots.push(am);
    }
    slots.sort((a, b) => AmmoInfo[a].slot - AmmoInfo[b].slot);
    const SlotsNumX = 5 + 1 + 1, SlotsNumY = slots.length + 1;
    const rw = BORDERSIZE * 2 + SlotsNumX * AMSlotSize + (SlotsNumX - 1);
    const rh = BORDERSIZE * 2 + SlotsNumY * AMSlotSize + (SlotsNumY - 1);
    return { x: (this.vw >> 1) - rw - AMSlotSize, y: this.vh - (rh + AMSlotSize), w: rw, h: rh, slots };
  }

  // ShowAmmoMenu: the slot under CursorPoint is highlighted (sprAMSlot), its name is shown in
  // the bottom row with the tooltip to the left, and a click (bSelected) picks it.
  drawAmmoMenu() {
    const w = this.world, ctx = this.ctx, cur = this.cursor;
    const r = this.ammoRect(), slots = r.slots;
    const ox = this.vw >> 1;           // centre-relative -> canvas x
    const rx = ox + r.x, ry = r.y, rw = r.w, rh = r.h;
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.9)';
    ctx.fillRect(rx + BORDERSIZE, ry + BORDERSIZE, rw - BORDERSIZE * 2, rh - BORDERSIZE * 2);
    ctx.strokeStyle = 'rgb(160,160,160)';
    ctx.lineWidth = 1;
    ctx.strokeRect(rx + 0.5, ry + 0.5, rw - 1, rh - 1);
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 12px HWFont, DejaVu Sans, sans-serif';
    let hover = null;
    slots.forEach((am, c) => {
      const y = ry + BORDERSIZE + c * (AMSlotSize + 1);
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.fillText('F' + (AmmoInfo[am].slot + 1), rx + BORDERSIZE + AMSlotSize / 2, y + AMSlotSize / 2);
      const g = 1; // one weapon per slot here, after the number column
      if (cur.y <= (this.vh - r.y) - c * (AMSlotSize + 1) && cur.y > (this.vh - r.y) - (c + 1) * (AMSlotSize + 1) &&
          cur.x > r.x + g * (AMSlotSize + 1) && cur.x <= r.x + (g + 1) * (AMSlotSize + 1)) {
        hover = am;
        this.blitSheet('amSlot', 0, 0, 32, 32, rx + BORDERSIZE + g * (AMSlotSize + 1) + AMSlotPadding, y + AMSlotPadding - 1);
      }
      this.blitSheet('ammos', ((am - 1) >> 4) * 32, ((am - 1) % 16) * 32, 32, 32, rx + BORDERSIZE + g * (AMSlotSize + 1), y);
    });
    if (hover !== null) {
      // name and count in the bottom row
      const by = ry + rh - BORDERSIZE - (AMSlotSize >> 1);
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'left';
      ctx.fillText(AmmoInfo[hover].name, rx + (AMSlotSize >> 1), by);
      const cnt = w.ammo[hover].count;
      if (cnt !== AMMO_INFINITE) { ctx.textAlign = 'right'; ctx.fillText(String(cnt), rx + rw - 20, by); }
    }
    ctx.restore();
    w.menuSel = hover;
    if (this.amSelected) {
      this.amSelected = false;
      if (hover !== null) { w.setWeapon(hover); w.showAmmoMenu = false; return; }
    }
    // weapon tooltip: ShowWeaponTooltip(AmmoRect.x - w - 3, min(AmmoRect.y + 1, H - h - 40))
    if (hover !== null) {
      const info = AmmoInfo[hover];
      this.drawHelpWindow({ caption: info.name, sub: info.caption, text: info.desc, icon: -hover },
        (pw, ph) => [rx - pw - 3, Math.min(ry + 1, this.vh - ph - 40)]);
    }
    // sprArrow at (CursorPoint.X, cScreenHeight - CursorPoint.Y)
    this.blitSheet('arrow', 0, 0, 16, 16, ox + cur.x, this.vh - cur.y);
  }

  // keyboard navigation in the menu: put the cursor on the previous/next weapon
  ammoMenuStep(dir) {
    const r = this.ammoRect(), n = r.slots.length;
    if (!n) return;
    let c = r.slots.indexOf(this.world.menuSel);
    c = c < 0 ? (dir > 0 ? 0 : n - 1) : (c + dir + n) % n;
    this.cursor.x = r.x + (AMSlotSize + 1) + (AMSlotSize >> 1);
    this.cursor.y = (this.vh - r.y) - c * (AMSlotSize + 1) - (AMSlotSize >> 1);
    this.prev.x = this.cursor.x; this.prev.y = this.cursor.y;
  }
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function cssColor(c) {
  return `rgb(${(c >> 16) & 0xFF},${(c >> 8) & 0xFF},${c & 0xFF})`;
}

const waveCache = new Map();
function waveTint(img, tnt) {
  let c = waveCache.get(tnt);
  if (c) return c;
  const r = Math.round(tnt * WaterTop[0] / 255 + 255 - tnt);
  const g = Math.round(tnt * WaterTop[1] / 255 + 255 - tnt);
  const b = Math.round(tnt * WaterTop[2] / 255 + 255 - tnt);
  c = document.createElement('canvas');
  c.width = img.width; c.height = img.height;
  const x = c.getContext('2d');
  x.drawImage(img, 0, 0);
  x.globalCompositeOperation = 'multiply';
  x.fillStyle = `rgb(${r},${g},${b})`;
  x.fillRect(0, 0, c.width, c.height);
  x.globalCompositeOperation = 'destination-in';
  x.drawImage(img, 0, 0);
  waveCache.set(tnt, c);
  return c;
}

const tintCache = new Map();
function tintImage(img, color) {
  const key = img.src + ':' + color;
  let c = tintCache.get(key);
  if (c) return c;
  c = document.createElement('canvas');
  c.width = img.width; c.height = img.height;
  const x = c.getContext('2d');
  x.drawImage(img, 0, 0);
  x.globalCompositeOperation = 'multiply';
  x.fillStyle = cssColor(color);
  x.fillRect(0, 0, c.width, c.height);
  x.globalCompositeOperation = 'destination-in';
  x.drawImage(img, 0, 0);
  tintCache.set(key, c);
  return c;
}

// setTintAdd(true) shader path: rgb = clamp(tex.rgb + tint.rgb), alpha untouched
const tintAddCache = new Map();
function tintAddImage(img, color) {
  const key = img.src + ':' + color;
  let c = tintAddCache.get(key);
  if (c) return c;
  c = document.createElement('canvas');
  c.width = img.width; c.height = img.height;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(img, 0, 0);
  const d = x.getImageData(0, 0, c.width, c.height), p = d.data;
  const r = (color >> 16) & 0xFF, g = (color >> 8) & 0xFF, b = color & 0xFF;
  for (let i = 0; i < p.length; i += 4) {
    p[i] = Math.min(255, p[i] + r);
    p[i + 1] = Math.min(255, p[i + 1] + g);
    p[i + 2] = Math.min(255, p[i + 2] + b);
  }
  x.putImageData(d, 0, 0);
  tintAddCache.set(key, c);
  return c;
}
