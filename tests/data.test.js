const test = require('node:test');
const assert = require('node:assert/strict');
const { loadApp } = require('./helpers');

const { app } = loadApp();

for (const [reg, { COURSE_DATA, BRANCH_MAPPING }] of Object.entries(app.REGULATIONS)) {
    test(`${reg}: every branch has 8 semesters of valid courses`, () => {
        assert.deepEqual(Object.keys(COURSE_DATA).sort(), Object.keys(BRANCH_MAPPING).sort());
        for (const [branch, sems] of Object.entries(COURSE_DATA)) {
            assert.equal(Object.keys(sems).length, 8, branch);
            for (const [sem, courses] of Object.entries(sems)) {
                const where = `${reg} ${branch} ${sem}`;
                const names = new Set();
                courses.forEach(c => {
                    assert.ok(c.n && Number.isFinite(c.c) && c.c >= 0, `${where}: ${JSON.stringify(c)}`);
                    assert.ok([undefined, 'lab', 'theory'].includes(c.type), `${where}: ${c.n} type`);
                    assert.ok(!names.has(c.n), `${where}: duplicate ${c.n}`);
                    names.add(c.n);
                    if (c.code) assert.match(app.normalizeCode(c.code), /^U\d+[A-Z]+\d+$/, `${where}: ${c.code}`);
                });
            }
        }
    });

    test(`${reg}: no two courses in a semester share a code`, () => {
        const known = ['URR24-R25 CSM Sem 7 U24AI707']; // LLM Lab / Major Project-I: correct code still unknown
        for (const [branch, sems] of Object.entries(COURSE_DATA)) {
            for (const [sem, courses] of Object.entries(sems)) {
                const seen = new Set();
                courses.filter(c => c.code).forEach(c => {
                    const code = app.normalizeCode(c.code);
                    const id = `${reg} ${branch} ${sem} ${code}`;
                    if (!known.includes(id)) assert.ok(!seen.has(code), id);
                    seen.add(code);
                });
            }
        }
    });
}

test('major projects are left out of the MSE-II Planner', () => {
    const { app: a } = loadApp({ regulation: 'URR26' });
    for (const [branch, sems] of Object.entries(a.COURSE_DATA)) {
        for (const sem of Object.keys(sems)) {
            const names = a.Mse2Planner.getTheoryCourses(branch, sem).map(t => t.course.n);
            assert.ok(!names.some(n => /Major Project/.test(n)), `${branch} ${sem}`);
        }
    }
});

test('course lists have no holes and lab names are typed as labs', () => {
    for (const { COURSE_DATA } of Object.values(app.REGULATIONS)) {
        for (const sems of Object.values(COURSE_DATA)) {
            for (const courses of Object.values(sems)) {
                assert.equal(Object.keys(courses).length, courses.length);
                courses.filter(c => /PSD Lab/.test(c.n)).forEach(c => assert.equal(c.type, 'lab', c.code));
            }
        }
    }
});
