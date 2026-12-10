// Land: collision mask (Uint16) + pixel layer. Ports of uLand / uLandObjects / uLandGraphics / uCollisions.
import {
  lfBasic, lfObject, lfIndestructible, lfIce, lfBouncy, lfAllObjMask, lfLandMask,
  lfCurHogCrate, lfNotCurHogCrate, lfHHMask, lfNotHHObjMask, lfNotHHObjShift, lfNotHHObjSize,
} from './constants.js';

function toPowerOf2(n) { let p = 1; while (p < n) p <<= 1; return p; }

export class Land {
  // ResizeLand + edges as set by GenDrawnMap/LoadMap and InitWorldEdges (WorldEdge = weNone)
  constructor(playWidth, playHeight) {
    const W = toPowerOf2(playWidth), H = toPowerOf2(playHeight);
    this.width = W;
    this.height = H;
    this.widthMask = ~(W - 1);
    this.heightMask = ~(H - 1);
    this.playWidth = W;           // InitWorldEdges: playWidth := LAND_WIDTH
    this.playHeight = H;
    this.leftX = 0;
    this.rightX = W - 1;
    this.topY = H - playHeight;
    this.waterLine = H;           // cWaterLine := LAND_HEIGHT
    this.mask = new Uint16Array(W * H);
    this.canvas = document.createElement('canvas');
    this.canvas.width = W;
    this.canvas.height = H;
    this.ctx = this.canvas.getContext('2d');
    this.image = this.ctx.createImageData(W, H);
    this.px = new Uint32Array(this.image.data.buffer); // little-endian ABGR
    this.dirty = null;
  }

  markDirty(x, y, w, h) {
    const x1 = Math.max(0, x), y1 = Math.max(0, y);
    const x2 = Math.min(this.width, x + w), y2 = Math.min(this.height, y + h);
    if (x2 <= x1 || y2 <= y1) return;
    const d = this.dirty;
    if (!d) this.dirty = { x1, y1, x2, y2 };
    else { d.x1 = Math.min(d.x1, x1); d.y1 = Math.min(d.y1, y1); d.x2 = Math.max(d.x2, x2); d.y2 = Math.max(d.y2, y2); }
  }

  commit() {
    const d = this.dirty;
    if (!d) return;
    this.ctx.putImageData(this.image, 0, 0, d.x1, d.y1, d.x2 - d.x1, d.y2 - d.y1);
    this.dirty = null;
  }

  // LoadMap: BlitImageAndGenerateCollisionInfo + LoadMask (SetLand colour mapping)
  loadMap(map, mask) {
    const W = this.width;
    const cpX = (W - map.width) >> 1, cpY = this.height - map.height;
    const md = map.data;
    for (let y = 0; y < map.height; y++)
      for (let x = 0; x < map.width; x++) {
        const s = (y * map.width + x) * 4;
        if (md[s + 3] === 0) continue;
        const i = (cpY + y) * W + cpX + x;
        this.px[i] = (md[s + 3] << 24 | md[s + 2] << 16 | md[s + 1] << 8 | md[s]) >>> 0;
        if (this.mask[i] <= lfAllObjMask) this.mask[i] = lfObject;
      }
    if (mask) {
      const k = mask.data;
      const mx = (W - mask.width) >> 1, my = this.height - mask.height;
      for (let y = 0; y < mask.height; y++)
        for (let x = 0; x < mask.width; x++) {
          const s = (y * mask.width + x) * 4;
          const r = k[s], g = k[s + 1], b = k[s + 2], a = k[s + 3];
          const i = (my + y) * W + mx + x;
          if (a === 0) this.mask[i] = 0;
          else if (r > 0 && g > 0 && b > 0) this.mask[i] = lfObject;
          else if (r === 0 && g === 0 && b === 0) this.mask[i] = lfBasic;
          else if (r > 0 && g === 0 && b === 0) this.mask[i] = lfIndestructible;
          else if (r === 0 && g === 0 && b > 0) this.mask[i] = lfObject | lfIce;
          else if (r === 0 && g > 0 && b === 0) this.mask[i] = lfObject | lfBouncy;
        }
    }
    this.markDirty(0, 0, this.width, this.height);
  }

  // TryPlaceOnLand (uLandGraphics.pas). spr = { data: Uint32Array, iw, ih, w, h }
  tryPlaceOnLand(cpX, cpY, spr, frame, doPlace, landFlags) {
    const n = (spr.ih / spr.h) | 0;
    const row = frame % n, col = (frame / n) | 0;
    const ox = col * spr.w, oy = row * spr.h;
    const W = this.width, H = this.height;
    for (let y = 0; y < spr.h; y++)
      for (let x = 0; x < spr.w; x++) {
        const p = spr.data[(oy + y) * spr.iw + ox + x];
        if ((p >>> 24) === 0) continue;
        const gy = cpY + y, gx = cpX + x;
        if (gy <= this.topY || gy >= H || gx <= this.leftX || gx >= this.rightX || this.mask[gy * W + gx] !== 0)
          return false;
      }
    if (!doPlace) return true;
    for (let y = 0; y < spr.h; y++)
      for (let x = 0; x < spr.w; x++) {
        const p = spr.data[(oy + y) * spr.iw + ox + x];
        if ((p >>> 24) === 0) continue;
        const i = (cpY + y) * W + cpX + x;
        if ((landFlags & lfBasic) !== 0 || (((this.px[i] >>> 24) > 128) && (landFlags & (lfObject | lfIce)) === 0))
          this.mask[i] = lfBasic | landFlags;
        else if ((landFlags & lfIce) === 0) this.mask[i] = lfObject | landFlags;
        else this.mask[i] = landFlags;
        this.px[i] = p;
      }
    this.markDirty(cpX, cpY, spr.w, spr.h);
    return true;
  }

  // uCollisions.pas TestCollisionXImpl
  testCollisionX(cx, cy, radius, dir, collisionMask) {
    const x = dir < 0 ? cx - radius : cx + radius;
    if ((x & this.widthMask) === 0) {
      const minY = Math.max(cy - radius + 1, 0);
      const maxY = Math.min(cy + radius - 1, this.height - 1);
      const w = this.width;
      for (let y = minY; y <= maxY; y++) {
        const v = this.mask[y * w + x] & collisionMask;
        if (v !== 0) return v;
      }
    }
    return 0;
  }

  // uCollisions.pas TestCollisionYImpl
  testCollisionY(cx, cy, radius, dir, collisionMask) {
    const y = dir < 0 ? cy - radius : cy + radius;
    if ((y & this.heightMask) === 0) {
      const minX = Math.max(cx - radius + 1, 0);
      const maxX = Math.min(cx + radius - 1, this.width - 1);
      const base = y * this.width;
      for (let x = minX; x <= maxX; x++) {
        const v = this.mask[base + x] & collisionMask;
        if (v !== 0) return v;
      }
    }
    return 0;
  }

  // FillRoundInLandFT with the gear-collision fill types (ChangeRoundInLand)
  fillRoundFT(X, Y, radius, fill) {
    let dx = 0, dy = radius, d = 3 - 2 * radius;
    while (dx < dy) {
      this._segment(X, Y, dx, dy, fill);
      if (d < 0) d += 4 * dx + 6;
      else { d += 4 * (dx - dy) + 10; dy--; }
      dx++;
    }
    if (dx === dy) this._segment(X, Y, dx, dy, fill);
  }
  _segment(x, y, dx, dy, fill) {
    const W = this.width;
    const line = (yy, from, to) => {
      if ((yy & this.heightMask) !== 0) return;
      from = Math.max(from, 0); to = Math.min(to, W - 1);
      const b = yy * W, m = this.mask;
      for (let i = from; i <= to; i++) {
        const v = m[b + i];
        switch (fill) {
          case 'setCurrentHog': m[b + i] = v | lfCurHogCrate; break;
          case 'removeCurrentHog': m[b + i] = v & lfNotCurHogCrate; break;
          case 'addHH': if ((v & lfHHMask) < lfHHMask) m[b + i] = v + 1; break;
          case 'removeHH': if ((v & lfHHMask) > 0) m[b + i] = v - 1; break;
          case 'addNotHHObj':
            if (((v & lfNotHHObjMask) >> lfNotHHObjShift) < lfNotHHObjSize)
              m[b + i] = (v & ~lfNotHHObjMask) | ((((v & lfNotHHObjMask) >> lfNotHHObjShift) + 1) << lfNotHHObjShift);
            break;
          case 'removeNotHHObj':
            if ((v & lfNotHHObjMask) !== 0)
              m[b + i] = (v & ~lfNotHHObjMask) | ((((v & lfNotHHObjMask) >> lfNotHHObjShift) - 1) << lfNotHHObjShift);
            break;
        }
      }
    };
    line(y + dy, x - dx, x + dx);
    line(y - dy, x - dx, x + dx);
    line(y + dx, x - dy, x + dy);
    line(y - dx, x - dy, x + dy);
  }

  // DrawExplosion (only used without gfSolidLand): carve land + simple crater
  drawExplosion(X, Y, radius, borderColor) {
    const W = this.width, H = this.height;
    for (let y = Math.max(0, Y - radius - 4); y <= Math.min(H - 1, Y + radius + 4); y++)
      for (let x = Math.max(0, X - radius - 4); x <= Math.min(W - 1, X + radius + 4); x++) {
        const d2 = (x - X) * (x - X) + (y - Y) * (y - Y);
        const i = y * W + x;
        if ((this.mask[i] & lfIndestructible) !== 0) continue;
        if (d2 <= radius * radius) { this.mask[i] &= ~lfLandMask & 0xFFFF; this.px[i] = 0; }
        else if (d2 <= (radius + 4) * (radius + 4) && (this.mask[i] & lfLandMask) !== 0) this.px[i] = borderColor;
      }
    this.markDirty(X - radius - 4, Y - radius - 4, 2 * radius + 9, 2 * radius + 9);
  }
}
