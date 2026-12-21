const attendanceStoragePrefix = 'bunkBuffer_v2_';

// Debounce state for bunk_calculated GA4 event
let _bunkDebounceTimer = null;

// DOM Elements
let attTableBody, attTableContainer, attEmptyState;
let overallPctEl, overallFracEl, bufferValEl, bufferTitleEl, bufferSubEl, futureInput, futureResultEl;

function ensureAttElements() {
    if (!attTableBody) attTableBody = document.getElementById('att-table-body');
    if (!attTableContainer) attTableContainer = document.getElementById('att-table-container');
    if (!attEmptyState) attEmptyState = document.getElementById('att-empty-state');
    if (!overallPctEl) overallPctEl = document.getElementById('att-overall-pct');
    if (!overallFracEl) overallFracEl = document.getElementById('att-overall-frac');
    if (!bufferValEl) bufferValEl = document.getElementById('att-buffer-value');
    if (!bufferTitleEl) bufferTitleEl = document.getElementById('att-buffer-title');
    if (!bufferSubEl) bufferSubEl = document.getElementById('att-buffer-subtitle');
    if (!futureInput) futureInput = document.getElementById('att-future-input');
    if (!futureResultEl) futureResultEl = document.getElementById('att-future-result');
}

function initAttendance() {
    ensureAttElements();

    if (!attTableBody) return;

    // Listen for Future Planner input
    futureInput.addEventListener('input', calculateFutureBuffer);

    // Delegate input events with Sync Logic
    attTableBody.addEventListener('input', (e) => {
        if (e.target.tagName === 'INPUT') {
            const idx = e.target.dataset.idx;
            const field = e.target.dataset.field;
            const val = e.target.value;

            // Sync other inputs with same idx/field
            const related = attTableBody.querySelectorAll(`input[data-idx="${idx}"][data-field="${field}"]`);
            related.forEach(inp => {
                if (inp !== e.target) inp.value = val;
                inp.classList.remove('ums-error');
            });

            updateAttendanceCalculations();
        }
    });

    // Initial Render
    renderAttendanceTable();
}

/**
 * Generates the subject list based on Branch & Semester
 * Rules:
 * - 4 Credits -> Theory + Lab (2 rows)
 * - Exclude: Practicum, SEA/SAA, ETS, Sports, Yoga, EGCAD?, UHV?
 * - Others -> 1 row
 */
function generateSubjects(branch, sem) {
    const courseData = window.COURSE_DATA || (window.REGULATIONS && window.REGULATIONS[currentRegulation] ? window.REGULATIONS[currentRegulation].COURSE_DATA : {});
    if (!courseData[branch] || !courseData[branch][sem]) return [];

    const rawCourses = courseData[branch][sem];
    const generated = [];

    rawCourses.forEach(c => {
        const name = c.n;
        const credits = c.c;
        const code = c.code; // Added for stable UMS matching using course code
        if (name.includes("Practicum") ||
            name.includes("SEA/SAA") ||
            name.includes("ETS") ||
            // name.includes("Sports") ||
            name.includes("NSS") ||
            name.includes("NCC")) {
            return;
        }

        if (credits === 4) {
            /*
             * Extended subject object with:
             * -code: official course identifier (e.g., U24CS402)
             * -type: distinguishes theory vs lab
             * Enables robust UMS auto-fill using course code 
             * Does NOT affect UI or SGPA logic.
             */
            generated.push({
                name: `${name} Theory`,
                code: code,        // Added: stable course identifier
                type: "theory",    // Added: needed to differentiate from lab
                held: 0,
                absent: 0
            });

            generated.push({
                name: `${name} Lab`,
                code: code,        // Same course code
                type: "lab",       // Marks this row as lab
                held: 0,
                absent: 0
            });

        } else {

            /*
             * For non-4 credit subjects (single component),
             * we still attach 'code' and default 'type' as "theory".
             * This ensures uniform internal structure for matching.
             */

            generated.push({
                name: name,
                code: c.code || null,
                type: c.type || "theory", // assume theory if not specified
                held: 0,
                absent: 0
            });

        }
    });

    return generated;
}

function getStorageKey() {
    const branch = document.getElementById('branch-select').value;
    const sem = document.getElementById('semester-select').value;
    if (!branch || !sem) return null;
    const reg = (typeof currentRegulation !== 'undefined') ? currentRegulation : (Store.get('selectedRegulation') || 'URR24-R25');
    return `${attendanceStoragePrefix}${reg}_${branch}_${sem}`;
}

function getLegacyStorageKey() {
    // Before regulations were added, keys had no regulation in them
    const reg = (typeof currentRegulation !== 'undefined') ? currentRegulation : (Store.get('selectedRegulation') || 'URR24-R25');
    if (reg !== 'URR24-R25') return null;
    const branch = document.getElementById('branch-select').value;
    const sem = document.getElementById('semester-select').value;
    return `${attendanceStoragePrefix}${branch}_${sem}`;
}

/**
 * Carries saved held/absent values over to the current subject list:
 * 1. same name
 * 2. same course code and type, only if exactly one row on each side fits (renamed subject)
 * 3. anything left with values is kept as an extra row, so nothing is lost silently
 */
function mergeAttendance(saved, fresh) {
    const num = v => Math.max(0, parseInt(v) || 0);
    const rows = fresh.map(f => ({ ...f }));
    const fill = (row, old) => {
        row.held = num(old.held);
        row.absent = num(old.absent);
    };

    let left = saved.filter(s => s && typeof s === 'object' && s.name);
    const open = new Set(rows);

    rows.forEach(row => {
        const old = left.find(s => s.name === row.name);
        if (!old) return;
        fill(row, old);
        open.delete(row);
        left = left.filter(s => s !== old);
    });

    const keyOf = s => (s.code ? `${normalizeCode(s.code)}_${s.type || 'theory'}` : null);
    [...open].forEach(row => {
        const key = keyOf(row);
        if (!key) return;
        const olds = left.filter(s => keyOf(s) === key);
        const news = [...open].filter(r => keyOf(r) === key);
        if (olds.length !== 1 || news.length !== 1) return;
        fill(row, olds[0]);
        open.delete(row);
        left = left.filter(s => s !== olds[0]);
    });

    left.forEach(s => {
        if (!num(s.held) && !num(s.absent)) return;
        rows.push({
            name: s.name, code: s.code || null, type: s.type || 'theory',
            held: num(s.held), absent: num(s.absent), extra: true
        });
    });

    return rows;
}

function getAttendanceData() {
    const key = getStorageKey();
    if (!key) return null;

    const branch = document.getElementById('branch-select').value;
    const sem = document.getElementById('semester-select').value;
    const fresh = generateSubjects(branch, sem);

    const legacyKey = getLegacyStorageKey();
    const raw = Store.get(key) || (legacyKey && Store.get(legacyKey));
    if (!raw) return fresh;

    try {
        const saved = JSON.parse(raw);
        return Array.isArray(saved) ? mergeAttendance(saved, fresh) : fresh;
    } catch (e) {
        console.error("Error parsing saved data", e);
        return fresh;
    }
}

function saveAttendanceData(data) {
    const key = getStorageKey();
    if (key) {
        Store.set(key, JSON.stringify(data));
    }
}

function renderAttendanceTable() {
    ensureAttElements();
    if (!attTableContainer || !attEmptyState) return;
    const data = getAttendanceData();
    if (!data) {
        // No selection made
        attTableContainer.classList.add('hidden');
        attEmptyState.classList.remove('hidden');
        resetStats();
        return;
    }

    // Show Table Container
    attTableContainer.classList.remove('hidden');
    attEmptyState.classList.add('hidden');

    // Rows saved earlier that no longer exist in the curriculum
    const extraNote = (s, i) => s.extra ? `
        <div class="text-xs theme-muted font-normal mt-0.5">Not in current list
            <button type="button" onclick="removeExtraSubject(${i})" class="underline underline-offset-2 hover:text-red-500 ml-1">Remove</button>
        </div>` : '';

    // Render Table Rows (Desktop) & Mobile Cards
    attTableBody.innerHTML = data.map((s, i) => `
        <tr data-name="${escapeAttr(s.name)}" ${s.extra ? 'data-extra="1"' : ''} class="group border-b theme-border hover:bg-[var(--row-hover-bg)] transition-colors hidden md:table-row">
            <td class="p-3 font-medium theme-text text-sm">
                ${escapeAttr(s.name)}${extraNote(s, i)}
            </td>
            <td class="p-3 text-center">
                <input type="number" min="0" data-idx="${i}" data-code="${s.code || ''}" data-type="${s.type || ''}" data-field="held" value="${s.held}" 
                    class="w-16 p-1.5 text-center theme-input border theme-border rounded-lg font-medium focus-ring-accent outline-none transition text-sm">
            </td>
            <td class="p-3 text-center">
                <input type="number" min="0" data-idx="${i}" data-code="${s.code || ''}" data-type="${s.type || ''}" data-field="absent" value="${s.absent}" 
                    class="w-16 p-1.5 text-center theme-input border theme-border rounded-lg font-medium att-absent-input focus-ring-accent outline-none transition text-sm">
            </td>
            <td class="p-3 text-right">
                <span id="att-pct-${i}" class="font-medium theme-muted text-xs">0%</span>
                <div id="att-warn-${i}" class="hidden text-xs text-rose-500 font-medium mt-0.5">Absent &gt; Held</div>
            </td>
        </tr>

        <!-- Mobile Card View -->
        <tr class="md:hidden border-b theme-border last:border-0">
            <td colspan="4" class="p-3.5">
                <div class="flex flex-col gap-2.5">
                    <div class="flex justify-between items-start">
                        <div class="font-medium theme-text text-sm">${escapeAttr(s.name)}${extraNote(s, i)}</div>
                        <span id="att-pct-mobile-${i}" class="font-medium text-xs px-2 py-0.5 rounded theme-bg theme-muted">0%</span>
                    </div>
                    
                    <div class="grid grid-cols-2 gap-2.5">
                        <div>
                            <label class="block text-xs font-medium theme-muted uppercase mb-1">Held</label>
                            <input type="number"
                                inputmode="numeric"
                                pattern="[0-9]*"
                                min="0"
                                data-idx="${i}"
                                data-code="${s.code || ''}"
                                data-type="${s.type || ''}"
                                data-field="held"
                                value="${s.held}"
                                class="theme-input w-full p-2 text-center border theme-border rounded-lg font-medium focus-ring-accent outline-none text-base">
                        </div>
                        <div>
                            <label class="block text-xs font-medium theme-muted uppercase mb-1">Absent</label>
                            <input type="number"
                                inputmode="numeric"
                                pattern="[0-9]*"
                                min="0"
                                data-idx="${i}"
                                data-code="${s.code || ''}"
                                data-type="${s.type || ''}"
                                data-field="absent"
                                value="${s.absent}"
                                class="w-full p-2 text-center theme-input border theme-border rounded-lg font-medium att-absent-input focus-ring-accent outline-none text-base">
                        </div>
                    </div>
                </div>
            </td>
        </tr>
    `).join('');

    updateAttendanceCalculations(data);
}

function escapeAttr(str) {
    return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function removeExtraSubject(index) {
    const data = getCurrentTableData();
    if (!data[index] || !confirm(`Remove "${data[index].name}" and its attendance?`)) return;
    data.splice(index, 1);
    saveAttendanceData(data);
    renderAttendanceTable();
}

/** Classes that can be skipped from now on while staying at or above 75%. Negative if already below. */
function bunksAvailable(held, absent) {
    // A skipped class adds to both held and absent: (absent + n) / (held + n) <= 0.25
    return Math.floor((held - 4 * absent) / 3);
}

/** Classes to attend in a row to get back to 75%. */
function classesNeeded(held, absent) {
    return Math.max(0, 4 * absent - held);
}

/** Outlook after `extra` more classes are held: how many of them can be skipped, or how many more are needed. */
function futureBuffer(held, absent, extra) {
    const newHeld = held + extra;
    const spare = Math.floor(0.25 * newHeld - absent);
    return {
        bunks: Math.max(0, Math.min(spare, extra)),
        needed: classesNeeded(newHeld, absent)
    };
}

function getCurrentTableData() {
    // Only select desktop rows (with class 'group') to avoid duplication
    const rows = attTableBody.querySelectorAll('tr.group');
    const newData = [];
    rows.forEach((row) => {
        const heldInput = row.querySelector('input[data-field="held"]');
        const absentInput = row.querySelector('input[data-field="absent"]');

        newData.push({
            name: row.dataset.name,
            code: heldInput.dataset.code || null,
            type: heldInput.dataset.type || 'theory',
            held: parseInt(heldInput.value) || 0,
            absent: parseInt(absentInput.value) || 0
        });
    });
    return newData;
}

function updateAttendanceCalculations(providedData = null) {
    const data = providedData || getCurrentTableData();
    let totalHeld = 0;
    let totalAbsent = 0;

    // Update row percentages
    data.forEach((s, i) => {
        // Clamp negatives and invalid values
        s.held = Math.max(0, s.held || 0);
        s.absent = Math.max(0, s.absent || 0);

        totalHeld += s.held;
        totalAbsent += s.absent;

        const isInvalid = s.absent > s.held;
        const isEmpty = s.held === 0 && !isInvalid;
        const pct = s.held > 0 ? ((s.held - s.absent) / s.held) * 100 : 0;
        const label = isInvalid ? 'Invalid' : isEmpty ? '-' : pct.toFixed(1) + '%';
        const badge = isEmpty ? 'font-medium theme-muted text-xs px-1.5'
            : isInvalid ? 'att-badge att-badge--warn'
            : pct >= 75 ? 'att-badge att-badge--safe'
            : pct >= 65 ? 'att-badge att-badge--caution'
            : 'att-badge att-badge--danger';

        // Desktop Badge
        const pctEl = document.getElementById(`att-pct-${i}`);
        const warnEl = document.getElementById(`att-warn-${i}`);
        if (pctEl) {
            pctEl.textContent = label;
            pctEl.className = badge;
        }
        if (warnEl) warnEl.classList.toggle('hidden', !isInvalid);

        // Mobile Badge
        const mobPctEl = document.getElementById(`att-pct-mobile-${i}`);
        if (mobPctEl) {
            mobPctEl.textContent = label;
            mobPctEl.className = `${badge} shrink-0`;
        }
    });

    if (!providedData) {
        saveAttendanceData(data);
    }

    // Overall Stats
    const attHeroCard = document.getElementById('att-hero-card');
    const totalAttended = Math.max(0, totalHeld - totalAbsent);
    const overallPct = totalHeld > 0 ? (totalAttended / totalHeld) * 100 : 0;
    overallPctEl.textContent = overallPct.toFixed(2) + '%';
    overallFracEl.textContent = `${totalAttended} / ${totalHeld} Classes`;

    // Only apply coral hero state when totalHeld > 0 (real result exists)
    if (attHeroCard) {
        if (totalHeld > 0) {
            attHeroCard.classList.add('has-result');
        } else {
            attHeroCard.classList.remove('has-result');
        }
    }

    // Buffer Calculation (75% Rule) - stays neutral
    const buffer = bunksAvailable(totalHeld, totalAbsent);

    if (totalHeld === 0) {
        resetBufferCard();
    } else if (buffer >= 0) {
        // Safe
        bufferValEl.textContent = buffer;
        bufferValEl.className = "text-4xl md:text-5xl font-semibold text-emerald-600 dark:text-emerald-400";
        bufferTitleEl.textContent = "Bunks Available";
        bufferTitleEl.className = "text-xs font-medium text-emerald-600 dark:text-emerald-400 uppercase tracking-wider mb-1";
        bufferSubEl.textContent = "to stay above 75%";
    } else {
        // Danger
        bufferValEl.textContent = classesNeeded(totalHeld, totalAbsent);
        bufferValEl.className = "text-4xl md:text-5xl font-semibold text-rose-600 dark:text-rose-400";
        bufferTitleEl.textContent = "Classes Needed";
        bufferTitleEl.className = "text-xs font-medium text-rose-600 dark:text-rose-400 uppercase tracking-wider mb-1";
        bufferSubEl.textContent = "to recover to 75%";
    }

    // GA4 - track bunk buffer calculation, debounced so rapid typing doesn't spam
    clearTimeout(_bunkDebounceTimer);
    _bunkDebounceTimer = setTimeout(() => {
        if (totalHeld > 0) {
            trackEvent('bunk_calculated', {
                attendance_pct: Math.round(overallPct * 10) / 10,
                bunks_available: buffer,
                regulation: (typeof currentRegulation !== 'undefined') ? currentRegulation : (Store.get('selectedRegulation') || 'URR24-R25')
            });
        }
    }, 1500);

    calculateFutureBuffer();
}

function resetBufferCard() {
    bufferValEl.textContent = "-";
    bufferValEl.className = "text-4xl md:text-5xl font-semibold theme-heading";
    bufferTitleEl.textContent = "Buffer Status";
    bufferTitleEl.className = "theme-muted text-xs font-medium uppercase tracking-wider mb-1";
    bufferSubEl.textContent = "Calculated";
}

function resetStats() {
    overallPctEl.textContent = "0.00%";
    overallFracEl.textContent = "0 / 0 Classes";
    resetBufferCard();
    futureResultEl.textContent = "...";
    futureResultEl.className = "text-xs font-medium theme-muted";
    const attHeroCard = document.getElementById('att-hero-card');
    if (attHeroCard) attHeroCard.classList.remove('has-result');
}

function calculateFutureBuffer() {
    const extraClasses = Math.max(0, parseInt(futureInput.value) || 0);

    // If table is hidden/empty, don't calc
    if (attTableContainer.classList.contains('hidden')) {
        futureResultEl.textContent = "...";
        return;
    }

    const data = getCurrentTableData();
    const curHeld = data.reduce((a, b) => a + b.held, 0);
    const curAbsent = data.reduce((a, b) => a + b.absent, 0);
    const { bunks, needed } = futureBuffer(curHeld, curAbsent, extraClasses);

    if (extraClasses > 0) {
        if (needed === 0) {
            futureResultEl.textContent = `${bunks} ${bunks === 1 ? 'Bunk' : 'Bunks'}`;
            futureResultEl.className = "text-xs font-medium text-emerald-600 dark:text-emerald-400";
        } else {
            futureResultEl.textContent = `${needed} ${needed === 1 ? 'Class' : 'Classes'} Still Needed`;
            futureResultEl.className = "text-xs font-medium text-rose-600 dark:text-rose-400";
        }
    } else {
        futureResultEl.textContent = "...";
        futureResultEl.className = "text-xs font-medium theme-muted";
    }
}

function resetAttendanceData() {
    if (confirm("Reset attendance data for this semester? This cannot be undone.")) {
        const key = getStorageKey();
        if (key) {
            Store.remove(key);
            // Also clear the old key, otherwise its data would come straight back
            const legacyKey = getLegacyStorageKey();
            if (legacyKey) Store.remove(legacyKey);
        }
        renderAttendanceTable();
    }
}

/**
 * Reduces a course code to its base: U24CS301-R25, U24PY102C and U24OE501YYX
 * become U24CS301, U24PY102 and U24OE501. UMS and the curriculum use different suffixes.
 */
function normalizeCode(code) {
    const match = String(code || '').toUpperCase().match(/U\d+[A-Z]+\d+/);
    return match ? match[0] : '';
}

/** Parses pasted UMS text into { "<code>_<type>": { code, type, held, absent } }. */
function parseUmsText(text) {
    const parsed = {};
    text.split("\n").map(line => line.trim()).filter(line => /^\d+/.test(line)).forEach(line => {
        const code = normalizeCode(line);
        if (!code) return;

        // Last three columns: held, absent, percentage
        const [held, absent] = line.split(/\s+/).slice(-3).map(v => parseInt(v));
        if (!Number.isFinite(held) || !Number.isFinite(absent)) return;

        const type = line.toLowerCase().includes("lab") ? "lab" : "theory";
        const key = `${code}_${type}`;
        if (!parsed[key]) parsed[key] = { code, type, held: 0, absent: 0 };
        parsed[key].held += held;
        parsed[key].absent += absent;
    });
    return parsed;
}

/** Finds the pasted values for each subject row; null where nothing matches. */
function matchUms(parsed, rows) {
    return rows.map(row => {
        const code = normalizeCode(row.code);
        if (!code) return null;

        let hit = parsed[`${code}_${row.type}`];
        if (!hit) {
            // UMS may not say "lab" for lab-type subjects (and vice versa).
            // Safe to match on code alone when there is only one candidate on each side.
            const sameCode = Object.values(parsed).filter(p => p.code === code);
            const isOnlyRow = rows.filter(r => normalizeCode(r.code) === code).length === 1;
            if (sameCode.length === 1 && isOnlyRow) hit = sameCode[0];
        }
        return hit ? { held: hit.held, absent: hit.absent } : null;
    });
}

/**
 * Attendance Modal - reuses help-modal overlay
 */
function showAttendanceModal(title, bodyHTML, type = 'success') {
    const overlay = document.getElementById('help-modal-overlay');
    const modal = document.getElementById('help-modal');
    if (!overlay || !modal) { alert(bodyHTML); return; }

    const icon = { success: '✓', warning: '!', error: '✕' }[type] || '';

    modal.innerHTML = `
        <div class="help-modal-header">
            ${icon ? `<span class="help-step-icon">${icon}</span>` : ''}
            <h3 class="help-modal-title">${title}</h3>
            <button id="att-modal-close" class="help-close-btn" aria-label="Close">
                <svg class="w-4 h-4" aria-hidden="true" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"/>
                </svg>
            </button>
        </div>
        <div class="help-modal-body">
            ${bodyHTML}
        </div>
        <div class="help-modal-footer">
            <span></span>
            <button id="att-modal-ok" class="btn-primary py-2 px-6 text-sm">Got it</button>
        </div>
    `;

    overlay.classList.remove('hidden');
    requestAnimationFrame(() => overlay.classList.add('help-visible'));

    const closeModal = () => {
        overlay.classList.remove('help-visible');
        setTimeout(() => overlay.classList.add('hidden'), 150);
    };

    document.getElementById('att-modal-close').addEventListener('click', closeModal);
    document.getElementById('att-modal-ok').addEventListener('click', closeModal);
    overlay.addEventListener('click', (e) => { if (e.target === overlay) closeModal(); }, { once: true });

    const escHandler = (e) => { if (e.key === 'Escape') { closeModal(); document.removeEventListener('keydown', escHandler); } };
    document.addEventListener('keydown', escHandler);
}

function parseUmsAttendance() {

    const textArea = document.getElementById("ums-paste");

    if (!textArea || !textArea.value.trim()) {
        showAttendanceModal(
            'No Data Pasted',
            `<div class="help-step">
                <div class="help-step-content">
                    <p>Paste your UMS attendance data in the text box first.</p>
                    <ul class="help-sub-items" style="margin-top:0.5rem">
                        <li>Open KITS UMS → Attendance Report</li>
                        <li>Select All → Copy → Paste here</li>
                    </ul>
                </div>
            </div>`,
            'warning'
        );
        return;
    }

    if (!getStorageKey()) {
        showAttendanceModal(
            'Select Branch & Semester',
            `<div class="help-step"><div class="help-step-content">
                <p>Choose your Branch and Semester above first, then tap Auto Fill again.</p>
            </div></div>`,
            'warning'
        );
        return;
    }

    const parsedMap = parseUmsText(textArea.value);

    if (Object.keys(parsedMap).length === 0) {
        showAttendanceModal(
            'No Attendance Found',
            `<div class="help-step"><div class="help-step-content">
                <p>The pasted text has no attendance rows we can read. Your saved attendance was not changed.</p>
                <p class="help-step-tip">Copy the whole Attendance Report page from UMS and paste it again.</p>
            </div></div>`,
            'warning'
        );
        return;
    }

    // Extra rows are old subjects, so UMS data never goes into them
    const allRows = [...attTableBody.querySelectorAll('tr.group')];
    const rows = allRows.filter(row => !row.dataset.extra);
    const matches = matchUms(parsedMap, rows.map(row => {
        const { code, type } = row.querySelector('input[data-field="held"]').dataset;
        return { code, type };
    }));
    const unmatched = [];

    // Nothing fits this list (e.g. wrong semester selected): don't wipe what is there
    if (!matches.some(Boolean)) {
        showAttendanceModal(
            'No Subjects Matched',
            `<div class="help-step"><div class="help-step-content">
                <p>None of the pasted subjects belong to the selected Branch and Semester. Your saved attendance was not changed.</p>
                <p class="help-step-tip">Check the Branch, Semester and Regulation, then try again.</p>
            </div></div>`,
            'warning'
        );
        return;
    }

    // Clean slate: a new paste replaces everything from the last visit, including old extra rows
    allRows.filter(row => row.dataset.extra).forEach(row => {
        const { idx } = row.querySelector('input').dataset;
        attTableBody.querySelectorAll(`input[data-idx="${idx}"][data-field="held"]`)
            .forEach(input => input.closest('tr').remove());
    });

    rows.forEach((row, i) => {
        const { idx, code } = row.querySelector('input[data-field="held"]').dataset;
        const match = matches[i];

        // Desktop and mobile inputs share the same idx. Unmatched rows are cleared.
        attTableBody.querySelectorAll(`input[data-idx="${idx}"]`).forEach(input => {
            input.value = match ? match[input.dataset.field] : 0;
            input.classList.toggle('ums-error', !match);
        });

        if (!match) unmatched.push({ name: row.dataset.name, code });
    });

    updateAttendanceCalculations();
    saveAttendanceData(getCurrentTableData()); // Fix: persist autofilled data to localStorage

    // GA4 - track UMS autofill usage
    trackEvent('ums_autofill_used', {
        matched: Object.keys(parsedMap).length,
        unmatched: unmatched.length,
        regulation: (typeof currentRegulation !== 'undefined') ? currentRegulation : (Store.get('selectedRegulation') || 'URR24-R25'),
        branch: document.getElementById('branch-select')?.value || '',
        semester: document.getElementById('semester-select')?.value || ''
    });

    if (unmatched.length > 0) {
        const listHTML = unmatched.map(u =>
            `<li style="color:#ef4444; font-weight:600">• ${escapeAttr(u.name)}${u.code ? ` <span style="opacity:0.6; font-weight:400">(${escapeAttr(u.code)})</span>` : ''}</li>`
        ).join('');

        showAttendanceModal(
            'Some Subjects Not Matched',
            `<div class="help-step">
            <div class="help-step-content">
                <p>The following subjects could not be auto-filled:</p>
                <ul style="list-style:none; padding:0; margin:0.75rem 0 0; display:flex; flex-direction:column; gap:0.25rem">
                    ${listHTML}
                </ul>
            </div>
        </div>
        <div class="help-tip-box">
            <span><strong>Tip:</strong> These subjects were reset to 0. Enter the fields outlined in red manually.</span>
        </div>`,
            'error'
        );
    } else {
        showAttendanceModal(
            'Auto-Fill Complete',
            `<div class="help-step">
            <span class="help-step-icon" style="background:#059669">✓</span>
            <div class="help-step-content">
                <p>All subjects matched and filled successfully!</p>
                <p class="help-step-tip">Your attendance data has been saved automatically.</p>
            </div>
        </div>`,
            'success'
        );
    }
}
