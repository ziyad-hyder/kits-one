const test = require('node:test');
const assert = require('node:assert/strict');
const { loadApp, plain } = require('./helpers');

const { app } = loadApp();
const row = (name, code, type = 'theory', held = 0, absent = 0) => ({ name, code, type, held, absent });

test('bunks available is exact and never breaks 75%', () => {
    assert.equal(app.bunksAvailable(100, 18), 9);
    assert.equal(app.bunksAvailable(100, 25), 0);
    for (let h = 1; h <= 120; h++) {
        for (let a = 0; a * 4 <= h; a++) {
            const n = app.bunksAvailable(h, a);
            assert.ok(4 * (a + n) <= h + n && 4 * (a + n + 1) > h + n + 1, `${h}/${a}`);
        }
    }
});

test('future planner', () => {
    assert.deepEqual(plain(app.futureBuffer(100, 30, 5)), { bunks: 0, needed: 15 });
    assert.deepEqual(plain(app.futureBuffer(40, 10, 8)), { bunks: 2, needed: 0 });
    // Cannot skip more classes than are being held
    assert.deepEqual(plain(app.futureBuffer(100, 0, 2)), { bunks: 2, needed: 0 });
});

test('normalizeCode reduces every known suffix to the base code', () => {
    for (const [code, base] of [
        ['U24CS301-R25', 'U24CS301'], ['U24AI407_R25', 'U24AI407'], ['U24PY102C', 'U24PY102'],
        ['U24OE501YYX', 'U24OE501'], ['U24OE501-A-SE', 'U24OE501'], ['U24VA306A-R25', 'U24VA306']
    ]) assert.equal(app.normalizeCode(code), base);
    assert.equal(app.normalizeCode(''), '');
    assert.equal(app.normalizeCode(null), '');
});

test('merge: same name keeps values and takes the current code', () => {
    const out = plain(app.mergeAttendance([{ name: 'ML', held: 20, absent: 3 }], [row('ML', 'U24CS502')]));
    assert.deepEqual(out, [row('ML', 'U24CS502', 'theory', 20, 3)]);
});

test('merge: renamed course with a saved code keeps its values', () => {
    const out = plain(app.mergeAttendance([row('OOPJ', 'U24CS305-R25', 'theory', 30, 4)], [row('Java', 'U24CS305')]));
    assert.deepEqual(out, [row('Java', 'U24CS305', 'theory', 30, 4)]);
});

test('merge: renamed course without a saved code stays as an extra row', () => {
    const out = plain(app.mergeAttendance([{ name: 'OOPJ', held: 30, absent: 4 }], [row('Java', 'U24CS305')]));
    assert.equal(out.length, 2);
    assert.equal(out[0].held, 0);
    assert.deepEqual([out[1].name, out[1].held, out[1].absent, out[1].extra], ['OOPJ', 30, 4, true]);
});

test('merge: ambiguous codes are never guessed', () => {
    const out = plain(app.mergeAttendance([row('Old', 'U24AI707', 'lab', 9, 1)],
        [row('A', 'U24AI707', 'lab'), row('B', 'U24AI707', 'lab')]));
    assert.deepEqual(out.map(r => r.held), [0, 0, 9]);
});

test('merge: removed and added courses', () => {
    const out = plain(app.mergeAttendance(
        [{ name: 'Gone', held: 5, absent: 0 }, { name: 'Empty', held: 0, absent: 0 }],
        [row('New', 'U24CS999')]));
    assert.deepEqual(out.map(r => r.name), ['New', 'Gone']);
});

const selects = { 'branch-select': { value: 'CSE' }, 'semester-select': { value: 'Sem 1' } };
const OLD = 'bunkBuffer_v2_CSE_Sem 1';
const NEW = 'bunkBuffer_v2_URR24-R25_CSE_Sem 1';

test('old un-namespaced attendance loads and is left in place', () => {
    const { app: a, store } = loadApp({ elements: selects, storage: { [OLD]: JSON.stringify([{ name: 'DCODE', held: 12, absent: 2 }]) } });
    assert.equal(a.getAttendanceData().find(r => r.name === 'DCODE').held, 12);
    assert.ok(store.has(OLD));
});

test('reset clears both the current and the old key', () => {
    const { app: a, store } = loadApp({ elements: selects, storage: { [OLD]: '[]', [NEW]: '[]' } });
    a.resetAttendanceData();
    assert.ok(!store.has(OLD) && !store.has(NEW));
});

test('corrupted or malformed attendance falls back to a fresh list', () => {
    for (const bad of ['{oops', '{"a":1}', 'null', '[null, 3]']) {
        const { app: a } = loadApp({ elements: selects, storage: { [NEW]: bad } });
        const data = a.getAttendanceData();
        assert.ok(data.length > 5 && data.every(r => r.held === 0), bad);
    }
});

test('UMS: R25 codes, repeated rows and theory/lab split', () => {
    const p = app.parseUmsText([
        'S.No Code Subject Held Absent %',
        '1 U24CS301 Software Engineering 30 4 86.67',
        '2 U24CS301 Software Engineering 10 1 90.00',
        '3 U24EE105C BEE 20 2 90.00',
        '4 U24EE105C BEE Lab 8 1 87.50'
    ].join('\n'));
    const m = plain(app.matchUms(p, [row('SE', 'U24CS301-R25'), row('BEE Theory', 'U24EE105C'), row('BEE Lab', 'U24EE105C', 'lab')]));
    assert.deepEqual(m, [{ held: 40, absent: 5 }, { held: 20, absent: 2 }, { held: 8, absent: 1 }]);
});

test('UMS: a lab-typed subject matches a line that does not say lab', () => {
    const p = app.parseUmsText('1 U24VA206 Sports and Yoga 14 2 85.71');
    assert.equal(app.matchUms(p, [row('Sports & Yoga', 'U24VA206', 'lab')])[0].held, 14);
    // Never guess when the course has both theory and lab rows
    const both = app.matchUms(p, [row('X Theory', 'U24VA206'), row('X Lab', 'U24VA206', 'lab')]);
    assert.equal(both[0].held, 14);
    assert.equal(both[1], null);
});

test('UMS: junk and incomplete lines are ignored', () => {
    assert.equal(Object.keys(app.parseUmsText('hello\n12 random words\n3 U24CS301 Name - - -')).length, 0);
});

test('projects are one attendance row, and saved split rows are carried over', () => {
    const fresh = plain(app.generateSubjects('CSE', 'Sem 7')).filter(r => /Project/.test(r.name));
    assert.deepEqual(fresh.map(r => r.name), ['Major Project-I']);
    const old = [row('Major Project-I Theory', 'U24CS709', 'theory', 10, 1), row('Major Project-I Lab', 'U24CS709', 'lab', 6, 2)];
    const out = plain(app.mergeAttendance(old, fresh));
    assert.deepEqual(out.map(r => [r.name, r.held, r.absent]), [['Major Project-I', 10, 1], ['Major Project-I Lab', 6, 2]]);
});
