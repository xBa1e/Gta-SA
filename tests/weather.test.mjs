import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WeatherCycle } from '../src/world/WeatherCycle.ts';

function advance(w, seconds, hz = 60) {
  for (let i = 0; i < seconds * hz; i++) w.step(1 / hz);
}

test('auto: clouds build first, rain fills puddles, then the road dries gradually', () => {
  for (const hz of [20, 60, 120]) {
    const w = new WeatherCycle();
    advance(w, 55, hz);
    assert(w.cloud > .8 && w.rain === 0 && w.wetness === 0);
    advance(w, 15, hz);
    assert(w.rain > .68 && w.wetness > .95 && w.strikes > 0);
    advance(w, 46, hz);
    assert(w.rain < .01 && w.wetness > .8);
    advance(w, 90, hz);
    assert.equal(w.wetness, 0);
    advance(w, 75, hz);
    assert(w.rain > .68 && w.wetness > .95);
  }
});

test('a flash is followed by one delayed thunder event, including with reduced motion', () => {
  for (const enabled of [true,false]) {
    const w = new WeatherCycle();
    w.flashesEnabled = enabled;
    w.select('storm');
    let first = -1, thunder = -1, count = 0, peak = 0;
    for (let i = 0; i < 480; i++) {
      w.step(1 / 60);
      if (first < 0 && w.strikes) first = i;
      peak = Math.max(peak, w.flash);
      if (w.thunder) { thunder = i; count++; }
    }
    assert(first > 0 && thunder - first >= 51 && thunder - first <= 136);
    assert.equal(count, 1);
    assert.equal(peak, enabled ? 1 : 0);
  }
});

test('switching to after-rain cancels lightning, preserves puddles and returns to clear', () => {
  const w = new WeatherCycle();
  w.select('storm');
  advance(w, 3.5);
  assert(w.flash > 0);
  w.select('after');
  assert(w.wetness === 1 && w.flash === 0);
  advance(w, 4);
  assert(!w.thunder && w.rain < .01 && w.wetness > .9);
  advance(w, 86);
  assert.equal(w.mode, 'clear');
  w.select('after');
  assert.equal(w.wetness, 1);
  w.select('clear');
  advance(w, 3);
  assert(w.wetness < .01 && w.cloud < .01);
});
