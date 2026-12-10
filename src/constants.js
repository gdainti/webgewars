// Constants, exact values from Hedgewars uFloat.pas / uVariables.pas / uConsts.pas
import { fromRaw, int2hw, hwNew, mul_int } from './fixed.js';

// hwFloat literals (QWordValue = value * 2^32)
export const _0      = int2hw(0);
export const _1      = int2hw(1);
export const _3      = int2hw(3);
export const _1000   = int2hw(1000);
export const _0_005  = fromRaw(false, 21474836);
export const _0_02   = fromRaw(false, 85899345);
export const _0_1    = fromRaw(false, 429496730);
export const _0_2    = fromRaw(false, 858993459);
export const _0_25   = fromRaw(false, 1073741824);
export const _0_3    = fromRaw(false, 1288490189);
export const _0_35   = fromRaw(false, 1503238553);
export const _0_8    = fromRaw(false, 3435973837);
export const _0_87   = fromRaw(false, 3736621547);
export const _0_9    = fromRaw(false, 3865470566);
export const _0_995  = fromRaw(false, 4273492459);
export const _0_999  = fromRaw(false, 4290672328);
export const _0_001  = fromRaw(false, 4294967);
export const _0_03   = fromRaw(false, 128849018);
export const _1_5    = fromRaw(false, (4294967296 * 3) / 2);
export const _1_9    = fromRaw(false, 8160437862);

export const cMaxWindSpeed = hwNew(1, 4000);           // 0.00025
export const cGravity      = mul_int(cMaxWindSpeed, 2); // 0.0005
export const cGravityf     = 0.00025 * 2;
export const cElastic      = _0_9;
export const cHHKick       = fromRaw(false, 42949673);   // _0_01
export const cDrownSpeed   = hwNew(6, 100);
export const cDrownSpeedf  = 0.06;

export const cMaxPower     = 1500;
export const cPowerDivisor = 1500;
export const cMaxAngle     = 2048;
export const cHHRadius     = 9;
export const cHHStepTicks  = 29;
export const cWaveHeight   = 32;
export const cCloudOffset  = 1184;
export const cVisibleWater = 128;
export const cCamLimitX    = 1920;
export const cCamLimitY    = 2048;
export const cGearScrEdgesDist = 240;
export const cExplFrameTicks = 110;
export const cDefaultZoomLevel = 2.0;
export const cCursorEdgesDist = 100; // uWorld.pas
export const cMaxZoomLevel = 1.0;  // most zoomed out
export const cMinZoomLevel = 3.0;  // most zoomed in
export const cZoomDelta    = 0.25;
export const cZoomDeltaSmall = 0.125;
export const AMMO_INFINITE = 100;

// land flags (uConsts.pas)
export const lfBasic          = 0x8000;
export const lfIndestructible = 0x4000;
export const lfObject         = 0x2000;
export const lfIce            = 0x0800;
export const lfBouncy         = 0x0400;
export const lfLandMask       = 0xFF00;
export const lfCurHogCrate    = 0x0080;
export const lfNotCurHogCrate = 0xFF7F;
export const lfHHMask         = 0x000F;
export const lfNotHHObjMask   = 0x0070;
export const lfNotHHObjShift  = 4;
export const lfNotHHObjSize   = lfNotHHObjMask >> lfNotHHObjShift;
export const lfAllObjMask     = 0x00FF;
export const lfAll            = 0xFFFF;

// gear state bits (uConsts.pas)
export const gstDrowning    = 0x00000001;
export const gstMoving      = 0x00000004;
export const gstCollision   = 0x00000020;
export const gstWinner      = 0x00010000;
export const gstSubmersible = 0x00400000;
export const gstNoGravity   = 0x01000000;
export const gstTmpFlag     = 0x00000800;

// explosion mask bits
export const EXPLAutoSound = 0x02;
export const EXPLNoGfx     = 0x40;

// game flags
export const gfSolidLand   = 0x00000004;
export const gfArtillery   = 0x00000080;
export const gfInfAttack   = 0x00010000;
export const gfDisableWind = 0x00800000;

// bounciness (uConsts.pas)
export const bouncinessLevels = [350, 700, 1000, 2000, 4000];
export const defaultBounciness = 1000;

// clan colour of AddMissionTeam(-1) = ClanColorArray[0]
export const clanColor = 0xff0204;
