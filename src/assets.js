// Asset loading. `w`/`h` are the sprite's LOGICAL frame size from uVariables.pas
// (SpritesData[].Width/Height), which is what the engine draws with — not the image size.
const TABLE = {
  bazookaShell: ['BazookaShell.png', 16, 16],
  bomb:         ['Bomb.png', 8, 8],
  crosshair:    ['Crosshair.png', 32, 32],
  target:       ['Target.png', 32, 32],
  power:        ['Power.png', 32, 32],
  expl50:       ['Expl50.png', 64, 64],
  explPart:     ['ExplPart.png', 32, 32],
  explPart2:    ['ExplPart2.png', 32, 32],
  flame:        ['Flame.png', 16, 16],
  smokeTrace:   ['SmokeTrace.png', 32, 32],
  bubbles:      ['Bubbles.png', 16, 16],
  splash:       ['Splash.png', 80, 50],
  droplet:      ['Droplet.png', 16, 16],
  hedgehog:     ['Hedgehog.png', 32, 32],
  hhIdle:       ['HHIdle.png', 32, 32],
  handBazooka:  ['HandBazooka.png', 32, 32],
  handGrenade:  ['HandGrenade.png', 64, 64],
  clouds:       ['Clouds.png', 256, 128],
  flake:        ['Flake.png', 64, 64],
  sky:          ['Sky.png', 1024, 512],
  horizont:     ['horizont.png', 1024, 256],
  water:        ['BlueWater.png', 128, 48],
  windBar:      ['WindBar.png', 151, 17],
  windL:        ['WindL.png', 80, 13],
  windR:        ['WindR.png', 80, 13],
  ammos:        ['Ammos.png', 32, 32],
  missions:     ['missions.png', 32, 32],
  finger:       ['Finger.png', 32, 48],
  fingerBack:   ['FingerBack.png', 32, 48],
  girder:       ['amGirder.png', 160, 160],
  arrow:        ['Arrow.png', 16, 16],
  amSlot:       ['Slot.png', 32, 32],
};

export const Assets = {};
const sprites = {};

export function sprite(name) { return sprites[name]; }

function loadImage(src) {
  return new Promise((res) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = () => res(null);
    img.src = src;
  });
}

export async function loadAssets() {
  await Promise.all(Object.entries(TABLE).map(async ([name, [file, w, h]]) => {
    const img = await loadImage('assets/' + file);
    if (!img) return;
    Assets[name] = img;
    sprites[name] = { img, w, h };
  }));
  try {
    const font = new FontFace('HWFont', 'url(assets/DejaVuSans-Bold.ttf)');
    await font.load();
    document.fonts.add(font);
  } catch (e) { /* fall back to a system font */ }
}

// Read an image into {data: Uint32Array, width, height} for land blitting
export function imageToPixels(img) {
  const c = document.createElement('canvas');
  c.width = img.width; c.height = img.height;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(img, 0, 0);
  const d = x.getImageData(0, 0, img.width, img.height);
  return { data: d.data, u32: new Uint32Array(d.data.buffer), width: img.width, height: img.height };
}

export async function loadMapImages(name) {
  const [map, mask] = await Promise.all([
    loadImage(`assets/${name}/map.png`),
    loadImage(`assets/${name}/mask.png`),
  ]);
  return {
    map: map ? imageToPixels(map) : null,
    mask: mask ? imageToPixels(mask) : null,
  };
}
