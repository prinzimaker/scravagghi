import { test } from 'node:test';
import assert from 'node:assert/strict';
import { apexToShot, shotApex, TOUCH } from '../src/input/TouchControls.js';
import { WeaponDefinitions, WeaponType } from '../src/weapons/WeaponSystem.js';

const poop = WeaponDefinitions[WeaponType.POOP_BALL];
const bazooka = WeaponDefinitions[WeaponType.BAZOOKA];

test('touch: il vertice scelto col dito è il vertice del tiro', () => {
  for (const [dx, up] of [[150, 120], [-200, 80], [40, 250], [0, 100]]) {
    const { angle, power } = apexToShot(dx, up, poop);
    assert.ok(power > 0 && power <= 1);
    const apex = shotApex(500, 300, angle, power, poop);
    assert.ok(Math.abs(apex.x - (500 + dx)) < 1e-6, `x per ${dx},${up}`);
    assert.ok(Math.abs(apex.y - (300 - up)) < 1e-6, `y per ${dx},${up}`);
  }
});

test('touch: a destra mira a destra, a sinistra mira a sinistra', () => {
  assert.ok(apexToShot(100, 100, poop).angle < 90);
  assert.ok(apexToShot(-100, 100, poop).angle > 90);
});

test('touch: vertice troppo lontano = potenza massima, angolo nei limiti', () => {
  const far = apexToShot(2000, 50, poop);
  assert.equal(far.power, 1);
  assert.ok(far.angle >= 5 && far.angle <= 175);
});

test('touch: bazooka segue solo la direzione del dito', () => {
  const shot = apexToShot(100, 100, bazooka);
  assert.ok(Math.abs(shot.angle - 45) < 1e-9);
  assert.equal(shot.power, 1);
});

test('touch: soglie dei gesti approvate', () => {
  assert.ok(TOUCH.startMove >= 15 && TOUCH.startMove <= 20); // zona morta 15-20 px
  assert.ok(TOUCH.tapMs <= 200);                              // tocco veloce = salto
});
