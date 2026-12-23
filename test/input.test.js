import assert from 'node:assert/strict';
import { Input } from '../src/input.js';
const run = (keys, touch) => { const i = Object.assign(Object.create(Input.prototype), { k: keys, t: touch, steer: 0, gp: null }), out = {}; i.apply(out, 1 / 60, 50); return out; };
assert.deepEqual((({ throttle, boost, brake }) => ({ throttle, boost, brake }))(run({}, { boost: true })), { throttle: 1, boost: true, brake: 0 }, 'il boost da solo deve dare gas');
assert.equal(run({ boost: true }, {}).throttle, 1, 'anche da tastiera');
assert.equal(run({}, { boost: true, brake: true }).throttle, 0, 'il freno vince sul boost');
assert.equal(run({}, { gas: true }).boost, false);
assert(run({}, { left: true }).steer < 0 && run({}, { right: true }).steer > 0);
console.log('ok');
