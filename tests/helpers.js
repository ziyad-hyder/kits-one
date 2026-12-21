// Loads the browser scripts into an isolated context so they can be tested in Node.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const EXPORTS = ['Calculator', 'EseCalculator', 'Mse2Planner'];

function loadApp({ regulation = 'URR24-R25', storage = {}, elements = {} } = {}) {
    const store = new Map(Object.entries({ selectedRegulation: regulation, ...storage }));
    const localStorage = {
        getItem: k => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: k => store.delete(k)
    };
    const alerts = [];
    const ctx = {
        console, localStorage, setTimeout: () => 0, clearTimeout() {},
        alert: m => alerts.push(m), confirm: () => true,
        document: {
            getElementById: id => elements[id] || null,
            querySelector: () => null,
            querySelectorAll: () => [],
            addEventListener() {}
        }
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    // Same order as index.html
    ['data', 'data-urr26', 'gestures', 'calculator', 'ese-calculator', 'mse2-planner', 'help', 'app', 'attendance']
        .forEach(f => vm.runInContext(fs.readFileSync(path.join(ROOT, 'js', `${f}.js`), 'utf8'), ctx, { filename: `${f}.js` }));
    EXPORTS.forEach(n => vm.runInContext(`globalThis.${n} = ${n}`, ctx));
    return { app: ctx, store, alerts };
}

// Values created inside the vm have different prototypes; compare plain copies.
const plain = v => JSON.parse(JSON.stringify(v));

module.exports = { loadApp, plain };
