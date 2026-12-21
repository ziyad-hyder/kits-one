const test = require('node:test');
const assert = require('node:assert/strict');
const { loadApp, plain } = require('./helpers');

const r24 = loadApp({ regulation: 'URR24-R25' }).app.EseCalculator;
const r26 = loadApp({ regulation: 'URR26' }).app.EseCalculator;

test('grade options use the active regulation grade points', () => {
    const p = e => e.getGradeThresholds().find(g => g.label.includes('(P)')).value;
    assert.equal(p(r24), 4);
    assert.equal(p(r26), 5);
    assert.equal(r24.calculateRequiredMarks(250, 4), 100);
    assert.equal(r26.calculateRequiredMarks(100, 5), 40);
});

test('required totals are exact for every grade and total', () => {
    for (const total of [100, 250, 350]) {
        for (const [gp, pct] of [[10, 90], [9, 80], [8, 70], [7, 60], [6, 50]]) {
            assert.equal(r24.calculateRequiredMarks(total, gp), pct * total / 100);
        }
    }
});

test('ESE pass minimum applies in both regulations', () => {
    const a = r24.evaluateTarget('theory', 120, 6);
    assert.equal(a.need, 40);
    assert.equal(a.resultText, 'Need 40 in ESE (pass minimum)');
    const b = r26.evaluateTarget('theory', 40, 5);
    assert.equal(b.need, 24);
    assert.match(b.summary, /CIE already covers the P target/);
});

test('ESE result wording above the minimum, at the limit and beyond it', () => {
    assert.equal(r24.evaluateTarget('theory', 113, 8).resultText, 'Need 62 in ESE');
    assert.equal(r24.evaluateTarget('theory', 125, 10).resultText, 'Need 100 in ESE');
    const bad = r24.evaluateTarget('theory', 113, 10);
    assert.equal(bad.resultText, 'Needs 112 in ESE (not possible)');
    assert.equal(bad.status, 'impossible');
    assert.equal(r24.evaluateTarget('theory', 113, 0).status, 'fail');
    // Decimal CIE rounds the need up
    assert.equal(r26.evaluateTarget('theory', 30.3, 8).need, 40);
});

test('separate labs: 60 internal + 40 external in URR24-R25, 40 + 60 in URR26', () => {
    assert.equal(r24.getTotalMarks('lab'), 100);
    assert.equal(r24.getEseMax('lab'), 40);
    assert.deepEqual(plain(r24.getRules().cieFields('lab').map(f => f.id)), ['labint']);
    assert.equal(r24.getRules().computeCIE('lab', { labint: 50 }), 50);
    assert.equal(r24.evaluateTarget('lab', 55, 10).resultText, 'Need 35 in Lab External');
    assert.equal(r24.evaluateTarget('lab', 45, 10).resultText, 'Needs 45 in Lab External (not possible)');
    assert.equal(r24.evaluateTarget('lab', 50, 6).resultText, 'Need 16 in Lab External (pass minimum)');
    assert.equal(r26.getTotalMarks('lab'), 100);
    assert.equal(r26.evaluateTarget('lab', 30, 8).resultText, 'Need 40 in ESE');
});

const saved = o => JSON.stringify(o);

test('old saved ESE data loads only in the regulation it fits', () => {
    const old24 = { 'ese_CSE_Sem 1': saved({ ese_sub0_gp: '5', ese_sub0_cie: '120' }) };
    const old26 = { 'ese_CSE_Sem 1': saved({ ese_sub0_gp: '5', ese_sub0_mse1: '20' }) };
    const read = (regulation, storage) =>
        plain(loadApp({ regulation, storage }).app.EseCalculator.readSaved('CSE', 'Sem 1'));
    assert.deepEqual(read('URR24-R25', old24), { ese_sub0_gp: '4', ese_sub0_cie: '120' });
    assert.deepEqual(read('URR26', old24), {});
    assert.deepEqual(read('URR26', old26), { ese_sub0_gp: '5', ese_sub0_mse1: '20' });
    assert.deepEqual(read('URR24-R25', old26), {});
    assert.deepEqual(read('URR24-R25', { 'ese_CSE_Sem 1': '{broken' }), {});
});

test('new ESE data is separate per regulation and wins over old data', () => {
    const storage = {
        'ese_CSE_Sem 1': saved({ ese_sub0_cie: '1' }),
        'ese_URR24-R25_CSE_Sem 1': saved({ ese_sub0_cie: '2' }),
        'ese_URR26_CSE_Sem 1': saved({ ese_sub0_mse1: '3' })
    };
    assert.equal(loadApp({ storage }).app.EseCalculator.readSaved('CSE', 'Sem 1').ese_sub0_cie, '2');
    assert.equal(loadApp({ regulation: 'URR26', storage }).app.EseCalculator.readSaved('CSE', 'Sem 1').ese_sub0_mse1, '3');
});
