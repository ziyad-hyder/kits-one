const test = require('node:test');
const assert = require('node:assert/strict');
const { loadApp } = require('./helpers');

const { Calculator: C } = loadApp().app;

test('SGPA excludes F credits from both sides', () => {
    const r = C.calculateSGPA([
        { credits: 3, gradePoint: 9 }, { credits: 3, gradePoint: 8 }, { credits: 3, gradePoint: 0 }
    ]);
    assert.equal(r.sgpa, 8.5);
    assert.equal(r.clearedCredits, 6);
    assert.equal(r.totalRegisteredCredits, 9);
});

test('CGPA to percentage matches the example in rule 17.4a', () => {
    assert.equal(C.cgpaToPercentage(6.75), 62.5);
});

test('target planner accepts a requirement of exactly 10', () => {
    assert.equal(C.calculateTargetSGPA(5.1, 24, 7.2, 18), 10);
    assert.equal(C.calculateTargetSGPA(5.1, 24, 7.3, 18), 'Impossible (>10)');
    assert.equal(C.calculateTargetSGPA(9, 100, 5, 20), 'Already Achieved');
});

test('P is 4 under URR24-R25 and 5 under URR26', () => {
    assert.equal(loadApp({ regulation: 'URR24-R25' }).app.GRADE_POINTS.P, 4);
    assert.equal(loadApp({ regulation: 'URR26' }).app.GRADE_POINTS.P, 5);
});

test('target planner rejects out-of-range input', () => {
    const run = (cgpa, credits, target, next) => {
        const result = { classList: { add() {}, remove() {} }, innerHTML: '' };
        const { app, alerts } = loadApp({ elements: {
            'current-cgpa': { value: cgpa }, 'current-credits': { value: credits },
            'target-cgpa': { value: target }, 'next-credits': { value: next }, 'planner-result': result
        } });
        app.calculateTarget();
        return { alerts, html: result.innerHTML };
    };
    for (const bad of [['11', '60', '8', '20'], ['8', '-1', '8', '20'], ['8', '60', '12', '20'], ['8', '60', '8', '0']]) {
        const r = run(...bad);
        assert.equal(r.alerts.length, 1, bad.join());
        assert.equal(r.html, '');
    }
    assert.match(run('7.5', '60', '8', '20').html, /9\.5/);
});
