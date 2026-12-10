// Keyboard/mouse input, using the Hedgewars default binds.
import { AM, AmmoInfo } from './engine.js';

export function attachInput(world, canvas, renderer) {
  const k = world.input;

  // chAmmoMenu: not while charging a shot
  function setMenu(open) {
    if (open && world.attacking) return;
    world.showAmmoMenu = open;
  }
  // bSelected: ShowAmmoMenu picks the weapon under the cursor on the next frame
  function selectHovered() { renderer.amSelected = true; }
  const cycleMenu = (dir) => renderer.ammoMenuStep(dir);

  function onKey(e, down) {
    if (!world.inputEnabled && down) return;
    switch (e.code) {
      case 'ArrowUp':
        if (world.showAmmoMenu) { if (down) cycleMenu(-1); }
        else k.up = down;
        break;
      case 'ArrowDown':
        if (world.showAmmoMenu) { if (down) cycleMenu(1); }
        else k.down = down;
        break;
      case 'ArrowLeft': k.left = down; break;
      case 'ArrowRight': k.right = down; break;
      case 'ShiftLeft': case 'ShiftRight': k.precise = down; break;
      case 'Space':
        if (world.showAmmoMenu) { if (down) selectHovered(); }
        else k.attack = down;
        break;
      case 'Enter': case 'NumpadEnter':
        if (world.showAmmoMenu && down) selectHovered();
        break;
      case 'Tab': if (down) setMenu(!world.showAmmoMenu); break;
      case 'Escape': if (down) setMenu(false); break;
      case 'Digit1': case 'Digit2': case 'Digit3': case 'Digit4': case 'Digit5':
        if (down) world.setTimer(+e.code.slice(5));
        break;
      case 'F1': case 'F2': case 'F3': case 'F4': case 'F5':
      case 'F6': case 'F7': case 'F8': case 'F9':
        if (down) world.selectSlot(+e.code.slice(1) - 1);
        break;
      default: return;
    }
    if (down) world.anyInput();
    e.preventDefault();
  }

  window.addEventListener('keydown', e => onKey(e, true));
  window.addEventListener('keyup', e => onKey(e, false));
  window.addEventListener('blur', () => { k.left = k.right = k.up = k.down = k.attack = k.precise = false; });

  // Mouse (default binds): mousel = /put (selects in the ammo menu), mouser = ammomenu,
  // wheelup/wheeldown = zoomin/zoomout, mousem = zoomreset. Mouse motion is relative
  // (SDL_SetRelativeMouseMode): the pointer is locked to the canvas on the first click
  // and the game draws its own cursor.
  const locked = () => document.pointerLockElement === canvas;
  function lock() {
    if (!locked() && canvas.requestPointerLock) {
      try { const p = canvas.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch (e) { /* ignore */ }
    }
  }
  canvas.style.cursor = 'none';
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('mousemove', (e) => {
    renderer.cursorDelta.x += e.movementX || 0;
    renderer.cursorDelta.y += e.movementY || 0;
  });
  canvas.addEventListener('mousedown', (e) => {
    e.preventDefault();
    canvas.focus();
    lock();
    if (e.button === 0) {
      if (world.showAmmoMenu) selectHovered();
    } else if (e.button === 1) {
      renderer.zoomReset(k.precise);
    } else if (e.button === 2) {
      if (world.inputEnabled) { setMenu(!world.showAmmoMenu); world.anyInput(); }
    }
  });
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (e.deltaY < 0) renderer.zoomIn(k.precise);
    else if (e.deltaY > 0) renderer.zoomOut(k.precise);
  }, { passive: false });
  canvas.setAttribute('tabindex', '0');
  canvas.focus();
}
