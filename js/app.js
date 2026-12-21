/**
 * KITSW Universal SGPA Calculator - App Logic
 */

// DOM Elements
const branchSelect = document.getElementById('branch-select');
const semesterSelect = document.getElementById('semester-select');
const courseContainer = document.getElementById('course-container');
const courseTableBody = document.getElementById('course-list');
const resultsSection = document.getElementById('results-section');

// TAB_ORDER is defined in gestures.js

// Safe localStorage wrapper 
const Store = {
    get(key) {
        try { return localStorage.getItem(key); } catch { return null; }
    },
    set(key, value) {
        try { localStorage.setItem(key, value); } catch { /* silent */ }
    },
    remove(key) {
        try { localStorage.removeItem(key); } catch { /* silent */ }
    }
};

// ─── GA4 event helper ────────────────────────────────────────────────────────
function trackEvent(name, params = {}) {
    try {
        if (typeof gtag === 'function') gtag('event', name, params);
    } catch (e) { /* silently no-op if gtag is blocked or throws */ }
}

// Debounce + dedup state for sgpa_calculated
let _sgpaDebounceTimer = null;
let _lastSgpaKey = null;

/**
 * Fires sgpa_calculated after a 1500ms quiet period and only when the result
 * differs from the last fired result. Guard: only called when all grades filled.
 */
function trackSgpaCalculated(branch, semester, sgpa, regulation) {
    const key = `${branch}|${semester}|${sgpa}|${regulation}`;
    clearTimeout(_sgpaDebounceTimer);
    _sgpaDebounceTimer = setTimeout(() => {
        if (key === _lastSgpaKey) return;
        _lastSgpaKey = key;
        trackEvent('sgpa_calculated', { branch, semester, sgpa, regulation });
    }, 1500);
}

// Tab Availability & Switching Logic
function isTabAvailable(tabId) {
    if (tabId === 'tab-mse2') return currentRegulation === 'URR26';
    return TAB_ORDER.includes(tabId);
}

function syncTabsToRegulation() {
    const mse2Btn = document.getElementById('tab-btn-mse2');
    const available = isTabAvailable('tab-mse2');
    if (mse2Btn) mse2Btn.classList.toggle('hidden', !available);

    const mse2Panel = document.getElementById('tab-mse2');
    const currentActive = document.querySelector('.tab-content:not(.hidden)');
    if (!available) {
        if (currentActive && currentActive.id === 'tab-mse2') {
            switchTab('tab-attend');
        } else if (mse2Panel) {
            mse2Panel.classList.add('hidden');
        }
    }
}

function switchTab(tabId) {
    if (!isTabAvailable(tabId)) {
        tabId = 'tab-attend';
    }

    const effectiveOrder = TAB_ORDER.filter(isTabAvailable);
    const currentActive = document.querySelector('.tab-content:not(.hidden)');
    const rawCurrentIndex = currentActive ? effectiveOrder.indexOf(currentActive.id) : 0;
    const currentIndex = rawCurrentIndex === -1 ? 0 : rawCurrentIndex;
    const newIndex = effectiveOrder.indexOf(tabId);

    const direction = newIndex > currentIndex ? 'right' : 'left';
    const animClass = direction === 'right' ? 'animate-slide-right' : 'animate-slide-left';

    document.querySelectorAll('.tab-content').forEach(el => {
        el.classList.add('hidden');
        el.classList.remove('animate-slide-right', 'animate-slide-left', 'animate-fade-in');
    });

    document.querySelectorAll('.tab-btn').forEach(el => {
        el.classList.remove('active');
    });

    const target = document.getElementById(tabId);
    target.classList.remove('hidden');
    void target.offsetWidth; // Force reflow
    target.classList.add(animClass);

    const activeBtn = document.querySelector(`[onclick="switchTab('${tabId}')"]`);
    if (activeBtn) {
        activeBtn.classList.add('active');
        // Keep the active tab visible. Scrolls the bar only, never the page.
        const bar = document.getElementById('tab-bar');
        const offset = activeBtn.getBoundingClientRect().left - bar.getBoundingClientRect().left;
        bar.scrollBy({ left: offset - (bar.clientWidth - activeBtn.offsetWidth) / 2, behavior: 'smooth' });
    }

    if (tabId === 'tab-ese' && typeof EseCalculator !== 'undefined' && typeof EseCalculator.prefillFromMse2 === 'function') {
        EseCalculator.prefillFromMse2(branchSelect.value, semesterSelect.value);
    }

    if (typeof HelpSystem !== 'undefined' && HelpSystem.content[tabId]) {
        setTimeout(() => HelpSystem.showIfActive(tabId), 300);
    }
}

// Regulation Management State & Logic
let currentRegulation = Store.get('selectedRegulation') || 'URR24-R25';

function populateBranches() {
    const savedBranch = Store.get(`lastBranch_${currentRegulation}`) || Store.get('lastBranch');
    const savedSem = Store.get(`lastSem_${currentRegulation}`) || Store.get('lastSem');
    const courseData = window.COURSE_DATA || (window.REGULATIONS && window.REGULATIONS[currentRegulation] ? window.REGULATIONS[currentRegulation].COURSE_DATA : {});
    const branchMapping = window.BRANCH_MAPPING || (window.REGULATIONS && window.REGULATIONS[currentRegulation] ? window.REGULATIONS[currentRegulation].BRANCH_MAPPING : {});

    branchSelect.innerHTML = '<option value="">Select Branch</option>';
    if (branchMapping) {
        Object.keys(branchMapping).forEach(code => {
            branchSelect.innerHTML += `<option value="${code}">${branchMapping[code]} (${code})</option>`;
        });
    }

    semesterSelect.innerHTML = '<option value="">Select Semester</option>';
    semesterSelect.disabled = true;

    if (savedBranch && courseData[savedBranch]) {
        branchSelect.value = savedBranch;
        semesterSelect.disabled = false;

        Object.keys(courseData[savedBranch]).forEach(sem => {
            semesterSelect.innerHTML += `<option value="${sem}">${sem}</option>`;
        });

        if (savedSem && courseData[savedBranch][savedSem]) {
            semesterSelect.value = savedSem;
            renderCourses();
        } else {
            semesterSelect.value = '';
            courseContainer.classList.add('hidden');
            resultsSection.classList.add('hidden');
        }
    } else {
        branchSelect.value = '';
        courseContainer.classList.add('hidden');
        resultsSection.classList.add('hidden');
    }

    if (typeof renderAttendanceTable === 'function') renderAttendanceTable();
    if (typeof EseCalculator !== 'undefined') EseCalculator.render();
    if (typeof Mse2Planner !== 'undefined') Mse2Planner.render();
}

// Initialization
function init() {
    // Initialize Attendance Module first so DOM elements are available
    if (typeof initAttendance === 'function') initAttendance();

    // Setup Regulation Dropdown Listener & Title
    const regSelect = document.getElementById('regulation-select');
    if (regSelect) {
        if (!window.REGULATIONS || !window.REGULATIONS[currentRegulation]) {
            currentRegulation = 'URR24-R25';
        }
        regSelect.value = currentRegulation;
        regSelect.addEventListener('change', (e) => {
            const newReg = e.target.value;
            currentRegulation = newReg;
            Store.set('selectedRegulation', newReg);
            syncTabsToRegulation();
            // GA4 - track regulation change; delay reload 150ms so the beacon
            // has time to flush before the page navigates.
            trackEvent('regulation_changed', { regulation: newReg });
            setTimeout(() => window.location.reload(), 150);
        });
    }

    syncTabsToRegulation();

    const regTitleDisplay = document.getElementById('regulation-title-display');
    if (regTitleDisplay && window.REGULATIONS && window.REGULATIONS[currentRegulation]) {
        regTitleDisplay.innerText = window.REGULATIONS[currentRegulation].title;
    }

    // Populate Branches
    populateBranches();

    const onBranchChange = () => {
        const branch = branchSelect.value;
        const courseData = window.COURSE_DATA || (window.REGULATIONS && window.REGULATIONS[currentRegulation] ? window.REGULATIONS[currentRegulation].COURSE_DATA : {});
        Store.set(`lastBranch_${currentRegulation}`, branch);
        Store.set('lastBranch', branch);
        Store.remove(`lastSem_${currentRegulation}`);
        Store.remove('lastSem');

        semesterSelect.innerHTML = '<option value="">Select Semester</option>';
        semesterSelect.disabled = !branch;

        if (branch && courseData[branch]) {
            Object.keys(courseData[branch]).forEach(sem => {
                semesterSelect.innerHTML += `<option value="${sem}">${sem}</option>`;
            });
        }
        courseContainer.classList.add('hidden');
        resultsSection.classList.add('hidden');

        if (typeof renderAttendanceTable === 'function') renderAttendanceTable();
        if (typeof EseCalculator !== 'undefined') EseCalculator.render();
        if (typeof Mse2Planner !== 'undefined') Mse2Planner.render();
    };

    branchSelect.addEventListener('change', onBranchChange);
    branchSelect.addEventListener('input', onBranchChange);

    // Render Courses on Semester Change - also persist selection
    semesterSelect.addEventListener('change', () => {
        const sem = semesterSelect.value;
        Store.set(`lastSem_${currentRegulation}`, sem);
        Store.set('lastSem', sem);
        renderCourses();
        if (typeof renderAttendanceTable === 'function') renderAttendanceTable();
        if (typeof EseCalculator !== 'undefined') EseCalculator.render();
        if (typeof Mse2Planner !== 'undefined') Mse2Planner.render();
    });

    // Initialize Gestures
    if (typeof initGestures === 'function') initGestures();

    // Initialize Help System
    if (typeof HelpSystem !== 'undefined') HelpSystem.init();

    // Theme Toggle Logic
    const themeBtn = document.getElementById('theme-toggle');
    const sunIcon  = document.getElementById('sun-icon');
    const moonIcon = document.getElementById('moon-icon');

    function toggleDarkMode() {
        const isDark = document.body.classList.toggle('dark-mode');
        Store.set('theme', isDark ? 'dark' : 'light');
        updateThemeIcons(isDark);
        // GA4 - track theme toggle
        trackEvent('theme_toggled', { theme: isDark ? 'dark' : 'light' });
    }

    function updateThemeIcons(isDark) {
        sunIcon.classList.toggle('hidden', !isDark);
        moonIcon.classList.toggle('hidden', isDark);
    }

    // The saved theme is applied by the inline script at the top of <body>
    updateThemeIcons(document.body.classList.contains('dark-mode'));

    themeBtn.addEventListener('click', toggleDarkMode);

    // Show swipe hint on mobile only
    const hint = document.getElementById('swipe-hint');
    if (hint && window.innerWidth < 768) {
        hint.classList.remove('hidden');
        setTimeout(() => hint.classList.add('hidden'), 4000);
    }
}

function renderCourses() {
    const branch = branchSelect.value;
    const sem    = semesterSelect.value;
    const courseData = window.COURSE_DATA || (window.REGULATIONS && window.REGULATIONS[currentRegulation] ? window.REGULATIONS[currentRegulation].COURSE_DATA : {});
    const gradePoints = window.GRADE_POINTS || (window.REGULATIONS && window.REGULATIONS[currentRegulation] ? window.REGULATIONS[currentRegulation].GRADE_POINTS : {});

    if (!branch || !sem || !courseData[branch] || !courseData[branch][sem]) {
        courseContainer.classList.add('hidden');
        return;
    }

    courseTableBody.innerHTML = '';
    courseData[branch][sem].forEach((course) => {
        const row = document.createElement('tr');
        row.className = "transition-colors";
        row.innerHTML = `
            <td class="p-3 text-sm font-normal theme-text">
                ${course.n}
                <div class="md:hidden text-xs theme-muted mt-0.5">Credits: ${course.c}</div>
            </td>
            <td class="p-3 text-center text-sm font-medium theme-muted hidden md:table-cell">${course.c}</td>
            <td class="p-3 max-w-[130px]">
                <select class="grade-input theme-input w-full p-2 border theme-border rounded-lg text-sm font-normal focus-ring-accent outline-none transition cursor-pointer" 
                        data-credits="${course.c}" aria-label="${course.n}: grade" onchange="calculateResults()">
                    <option value="" selected disabled>Grade</option>
                    ${Object.keys(gradePoints).filter(g => g !== 'M').map(g => `<option value="${gradePoints[g]}">${g} (${gradePoints[g]})</option>`).join('')}
                </select>
            </td>
        `;
        courseTableBody.appendChild(row);
    });

    courseContainer.classList.remove('hidden');
    resultsSection.classList.add('hidden');
    const sgpaHero = document.getElementById('sgpa-hero-card');
    if (sgpaHero) sgpaHero.classList.remove('has-result');
}

function calculateResults() {
    const inputs = document.querySelectorAll('.grade-input');
    const grades = [];

    inputs.forEach(input => {
        if (input.value) {
            grades.push({
                credits: parseFloat(input.dataset.credits),
                gradePoint: parseFloat(input.value)
            });
        }
    });

    if (grades.length === 0) return;

    const result     = Calculator.calculateSGPA(grades);
    const percentage = Calculator.cgpaToPercentage(result.sgpa);

    document.getElementById('sgpa-display').innerText       = result.sgpa.toFixed(2);
    document.getElementById('percentage-display').innerText = percentage + "%";
    document.getElementById('credits-display').innerText    = result.clearedCredits + " / " + result.totalRegisteredCredits;

    const sgpaHero = document.getElementById('sgpa-hero-card');
    if (sgpaHero) sgpaHero.classList.add('has-result');

    resultsSection.classList.remove('hidden');

    // GA4 - track SGPA calculation only when every grade is filled (no partial results)
    if (grades.length === inputs.length) {
        trackSgpaCalculated(branchSelect.value, semesterSelect.value, result.sgpa.toFixed(2), currentRegulation);
    }
}

// Converter Logic
function convertSgpaToPerc() {
    const val = parseFloat(document.getElementById('converter-input').value);
    const resEl = document.getElementById('converter-result');
    if (isNaN(val) || val < 0 || val > 10) {
        alert("Please enter a valid SGPA/CGPA (0-10)");
        return;
    }
    const perc    = Calculator.cgpaToPercentage(val);
    const usScale = (val / 10) * 4;

    resEl.classList.add('has-result');
    resEl.innerHTML = `
        <div class="grid grid-cols-2 gap-3 w-full text-center">
            <div>
                <div class="hero-result-title text-xs uppercase font-medium tracking-wider mb-1">Percentage</div>
                <div class="hero-result-value text-3xl font-semibold">${perc}%</div>
            </div>
            <div class="border-l border-black/10 dark:border-white/10 pl-3">
                <div class="hero-result-title text-xs uppercase font-medium tracking-wider mb-1">US 4.0 Scale</div>
                <div class="hero-result-value text-3xl font-semibold">${usScale.toFixed(2)}</div>
            </div>
        </div>
    `;
    // GA4 - track CGPA conversion (always converts to both scales simultaneously)
    trackEvent('cgpa_converted', { scale: 'both' });
}

// Target Planner Logic
function calculateTarget() {
    const currentCGPA    = parseFloat(document.getElementById('current-cgpa').value);
    const currentCredits = parseFloat(document.getElementById('current-credits').value);
    const targetCGPA     = parseFloat(document.getElementById('target-cgpa').value);
    const nextCredits    = parseFloat(document.getElementById('next-credits').value);

    if ([currentCGPA, currentCredits, targetCGPA, nextCredits].some(isNaN)) {
        alert("Please fill all fields correctly.");
        return;
    }
    if ([currentCGPA, targetCGPA].some(v => v < 0 || v > 10)) {
        alert("CGPA values must be between 0 and 10.");
        return;
    }
    if (currentCredits < 0) {
        alert("Current Credits cannot be negative.");
        return;
    }
    if (nextCredits <= 0) {
        alert("Next Semester Credits must be greater than 0.");
        return;
    }

    const req   = Calculator.calculateTargetSGPA(currentCGPA, currentCredits, targetCGPA, nextCredits);
    const resEl = document.getElementById('planner-result');

    if (typeof req === 'string') {
        resEl.classList.remove('has-result');
        resEl.innerHTML = `<span class="text-rose-500 font-semibold text-sm">${req}</span>`;
    } else {
        resEl.classList.add('has-result');
        resEl.innerHTML = `
             <div class="hero-result-title text-xs uppercase font-medium tracking-wider mb-1">Required SGPA</div>
             <div class="hero-result-value text-4xl font-semibold">${req}</div>
        `;
    }
    // GA4 - track Target Planner usage
    trackEvent('target_planner_used', { regulation: currentRegulation });
}

// Initialize on Load
document.addEventListener('DOMContentLoaded', init);
