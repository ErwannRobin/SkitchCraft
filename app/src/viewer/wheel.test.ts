import { describe, expect, it } from 'vitest';
import { displayedRotation, isMouseWheel, notchZoomFactor, pinchWheelFactor, SIZE_STEP_PX, sizeWheelSteps, snapQuarterTurns, wheelAction } from './wheel';

const px = (deltaY: number, extra: Partial<{ deltaX: number; wheelDeltaY: number; deltaMode: number }> = {}) => ({ deltaMode: 0, deltaX: 0, deltaY, ...extra });

describe('mouse wheel detection', () => {
  it('line and page deltas are a mouse', () => {
    expect(isMouseWheel(px(3, { deltaMode: 1 }))).toBe(true);
    expect(isMouseWheel(px(1, { deltaMode: 2 }))).toBe(true);
  });
  it('whole-number deltas of 50+ px with no horizontal component are a mouse', () => {
    expect(isMouseWheel(px(100))).toBe(true);
    expect(isMouseWheel(px(-53))).toBe(true);
    expect(isMouseWheel(px(100, { deltaX: 4 }))).toBe(false);
    expect(isMouseWheel(px(49))).toBe(false);
  });
  it('wheelDeltaY in multiples of 120 is a mouse', () => {
    expect(isMouseWheel(px(7, { wheelDeltaY: -240 }))).toBe(true);
    expect(isMouseWheel(px(7, { wheelDeltaY: -21 }))).toBe(false);
  });
  it('small or fractional pixel deltas are a trackpad', () => {
    expect(isMouseWheel(px(3.5))).toBe(false);
    expect(isMouseWheel(px(12, { deltaX: 6 }))).toBe(false);
    expect(isMouseWheel(px(80.25))).toBe(false);
  });
  it('the wheel mode overrides the detection', () => {
    expect(wheelAction(px(3.5), 'auto')).toBe('pan');
    expect(wheelAction(px(100), 'auto')).toBe('zoom');
    expect(wheelAction(px(3.5), 'zoom')).toBe('zoom');
    expect(wheelAction(px(100), 'pan')).toBe('pan');
  });
});

describe('zoom factors', () => {
  it('one notch zooms by 1.2, scrolling up zooms in', () => {
    expect(notchZoomFactor(px(100))).toBeCloseTo(1 / 1.2);
    expect(notchZoomFactor(px(-100))).toBeCloseTo(1.2);
    expect(notchZoomFactor(px(-3, { deltaMode: 1 }))).toBeCloseTo(1.2);
  });
  it('a burst is capped at three notches', () => {
    expect(notchZoomFactor(px(-5000))).toBeCloseTo(1.2 ** 3);
  });
  it('pinch via ctrl+wheel zooms in on negative deltas and is clamped', () => {
    expect(pinchWheelFactor(px(-10))).toBeGreaterThan(1);
    expect(pinchWheelFactor(px(1000))).toBeCloseTo(Math.exp(-0.6));
  });
});

describe('view rotation gesture', () => {
  it('has a +-10 degree dead zone and continues smoothly past it', () => {
    expect(displayedRotation(8)).toBe(0); expect(displayedRotation(-10)).toBe(0);
    expect(displayedRotation(25)).toBe(15); expect(displayedRotation(-25)).toBe(-15);
  });
  it('snaps to the nearest clockwise quarter turn on release', () => {
    expect(snapQuarterTurns(9)).toBe(0);
    expect(snapQuarterTurns(30)).toBe(0);
    expect(snapQuarterTurns(50)).toBe(1);
    expect(snapQuarterTurns(-50)).toBe(3);
    expect(snapQuarterTurns(170)).toBe(2);
    expect(snapQuarterTurns(-200)).toBe(2);
    expect(snapQuarterTurns(-100)).toBe(3);
  });
});

describe('rotation snapping', () => {
  it('snaps a released gesture to multiples of 30° and 45°', async () => {
    const { snapAngle } = await import('./wheel');
    expect(snapAngle(8)).toBe(0);
    expect(snapAngle(28)).toBe(30);
    expect(snapAngle(41)).toBe(45);
    expect(snapAngle(57)).toBe(60);
    expect(snapAngle(-84)).toBe(-90);
    expect(snapAngle(140)).toBe(135);
    expect(snapAngle(-178)).toBe(180);
    expect(snapAngle(372)).toBe(0);
  });
  it('sticks to a snap angle while rotating, continuous elsewhere', async () => {
    const { magnetRotation } = await import('./wheel');
    expect(magnetRotation(5)).toBe(0);
    expect(magnetRotation(43)).toBe(45);
    expect(magnetRotation(37.5)).toBe(37.5);
    expect(magnetRotation(-62)).toBe(-60);
  });
});

describe('Shift + wheel size steps', () => {
  it('a mouse notch is one step, scroll up = bigger', () => {
    expect(sizeWheelSteps(px(-100), 0)).toEqual({ steps: 1, acc: 0 });
    expect(sizeWheelSteps(px(300), 0)).toEqual({ steps: -1, acc: 0 });
    expect(sizeWheelSteps(px(1, { deltaMode: 1 }), 0)).toEqual({ steps: -1, acc: 0 });
  });
  it('reads the horizontal axis that macOS turns a Shift + mouse wheel into', () => {
    expect(sizeWheelSteps({ deltaMode: 0, deltaX: -100, deltaY: 0 }, 0).steps).toBe(1);
    expect(sizeWheelSteps({ deltaMode: 0, deltaX: 4.5, deltaY: 0 }, 0)).toEqual({ steps: 0, acc: 4.5 });
  });
  it('a trackpad steps once per SIZE_STEP_PX, carrying the rest over', () => {
    let acc = 0, steps = 0;
    for (let i = 0; i < 10; i++) { const r = sizeWheelSteps(px(-15.5), acc); acc = r.acc; steps += r.steps; }
    expect(steps).toBe(Math.trunc(155 / SIZE_STEP_PX));
    expect(acc).toBeCloseTo(-(155 % SIZE_STEP_PX));
  });
  it('a trackpad scroll the other way starts over', () => {
    expect(sizeWheelSteps(px(10.5), -50)).toEqual({ steps: 0, acc: 10.5 });
  });
  it('no movement changes nothing', () => {
    expect(sizeWheelSteps(px(0), 12)).toEqual({ steps: 0, acc: 12 });
  });
});
