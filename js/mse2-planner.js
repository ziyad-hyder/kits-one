/**
 * KITS One - MSE-II Target Planner (URR26)
 * Calculates required MSE-II marks (out of 30) from MSE-I marks and desired
 * weighted score: weighted = 0.7 * best + 0.3 * other (max 30).
 * Covers the 30-mark MSE component only; Teacher's Assessment (10) is separate.
 */

const Mse2Planner = {
    EPS: 1e-9,

    escapeHtml(str) {
        return String(str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    },

    formatNum(n) {
        if (!Number.isFinite(n)) return '0';
        const rounded = Math.round((n + Number.EPSILON) * 100) / 100;
        const normalized = Math.abs(rounded) < 1e-9 ? 0 : rounded;
        return Number(normalized.toFixed(2)).toString();
    },

    formatExact(n) {
        if (!Number.isFinite(n)) return '0.00';
        const normalized = Math.abs(n) < 1e-9 ? 0 : n;
        return normalized.toFixed(2);
    },

    /**
     * Core MSE-II target math:
     * weighted = 0.7 * best + 0.3 * other, max 30.
     * maxPossible = 21 + 0.3 * m1; minPossible = 0.7 * m1.
     */
    computeMid2(m1, desired) {
        const EPS = this.EPS;
        const minPossible = 0.7 * m1;
        const maxPossible = 21 + 0.3 * m1;

        if (desired <= minPossible + EPS) {
            return {
                status: 'secured',
                chip: 'Target secured',
                badgeClass: 'att-badge att-badge--safe',
                required: 0,
                minPossible,
                maxPossible,
                achievedWeighted: minPossible
            };
        }

        if (desired > maxPossible + EPS) {
            return {
                status: 'impossible',
                chip: 'Not possible',
                badgeClass: 'att-badge att-badge--danger',
                required: null,
                minPossible,
                maxPossible,
                achievedWeighted: maxPossible
            };
        }

        let rawReq;
        let status;
        let chip;
        let badgeClass;

        if (desired <= m1 + EPS) {
            rawReq = (desired - 0.7 * m1) / 0.3;
            status = 'mse1-best';
            chip = 'MSE-I = 70%';
            badgeClass = 'att-badge mse2-badge--accent';
        } else {
            rawReq = (desired - 0.3 * m1) / 0.7;
            status = 'mse2-best';
            chip = 'MSE-II = 70%';
            badgeClass = 'att-badge att-badge--caution';
        }

        // Round required marks UP to the next whole mark (exams award integer marks)
        let required = Math.ceil(rawReq - EPS);
        if (required < 0) required = 0;
        if (required > 30) required = 30;

        const best = Math.max(m1, required);
        const other = Math.min(m1, required);

        return {
            status,
            chip,
            badgeClass,
            required,
            minPossible,
            maxPossible,
            achievedWeighted: 0.7 * best + 0.3 * other
        };
    },

    getCourseData() {
        return window.COURSE_DATA || (window.REGULATIONS && window.REGULATIONS[currentRegulation] ? window.REGULATIONS[currentRegulation].COURSE_DATA : {});
    },

    getTheoryCourses(branch, sem) {
        const courseData = this.getCourseData();
        if (!branch || !sem || !courseData[branch] || !courseData[branch][sem]) return null;

        const usedKeys = new Set();
        const theory = [];

        courseData[branch][sem].forEach((course, index) => {
            if (course.noMse) return;
            if (/^URR26\s+(Subject|Lab)\s+\d+/i.test(course.n || '')) return;
            if (typeof EseCalculator !== 'undefined' && EseCalculator.getSubjectCategory(course) !== 'theory') {
                return;
            }
            const rawCode = (course.code || '').replace(/[^a-zA-Z0-9_-]/g, '');
            const key = rawCode && !usedKeys.has(rawCode) ? rawCode : `${rawCode || 'sub'}_${index}`;
            usedKeys.add(key);
            theory.push({ course, key });
        });

        return theory;
    },

    render() {
        const branchEl = document.getElementById('branch-select');
        const semEl = document.getElementById('semester-select');
        const subjectsContainer = document.getElementById('mse2-subjects');
        const formContainer = document.getElementById('mse2-form-container');
        const emptyState = document.getElementById('mse2-empty-state');
        const noTheoryState = document.getElementById('mse2-no-theory');
        const resultsSection = document.getElementById('mse2-results');
        const heroCard = document.getElementById('mse2-hero-card');
        const globalError = document.getElementById('mse2-global-error');

        if (!branchEl || !semEl || !subjectsContainer) return;

        subjectsContainer.innerHTML = '';
        if (resultsSection) resultsSection.classList.add('hidden');
        if (heroCard) heroCard.classList.remove('has-result', 'has-result-teal', 'has-result-danger');
        if (globalError) {
            globalError.textContent = '';
            globalError.classList.add('hidden');
        }

        if (typeof currentRegulation !== 'undefined' && currentRegulation !== 'URR26') {
            if (formContainer) formContainer.classList.add('hidden');
            if (emptyState) emptyState.classList.add('hidden');
            if (noTheoryState) noTheoryState.classList.add('hidden');
            return;
        }

        const branch = branchEl.value;
        const sem = semEl.value;
        const theoryCourses = this.getTheoryCourses(branch, sem);

        if (!theoryCourses) {
            if (formContainer) formContainer.classList.add('hidden');
            if (noTheoryState) noTheoryState.classList.add('hidden');
            if (emptyState) emptyState.classList.remove('hidden');
            return;
        }

        if (emptyState) emptyState.classList.add('hidden');

        if (theoryCourses.length === 0) {
            if (formContainer) formContainer.classList.add('hidden');
            if (noTheoryState) noTheoryState.classList.remove('hidden');
            return;
        }

        if (noTheoryState) noTheoryState.classList.add('hidden');
        if (formContainer) formContainer.classList.remove('hidden');

        subjectsContainer.innerHTML = theoryCourses.map(({ course, key }) => this.buildSubjectCard(course, key)).join('');
        this.restoreInputs(branch, sem);
    },

    buildSubjectCard(course, key) {
        const subId = `mse2_${key}`;
        const safeName = this.escapeHtml(course.n);
        const codePart = course.code ? `${this.escapeHtml(course.code)} · ` : '';
        const subtitle = `${codePart}${course.c} ${course.c === 1 ? 'Credit' : 'Credits'} · Max 30`;

        return `
            <div class="theme-card p-4 rounded-xl border theme-border" data-mse2-key="${this.escapeHtml(key)}">
                <h4 class="text-sm font-semibold theme-text mb-0.5">${safeName}</h4>
                <p class="text-xs theme-muted mb-3">${subtitle}</p>
                <div class="grid grid-cols-2 gap-2.5">
                    <div>
                        <label for="${subId}_m1" class="block text-xs font-medium theme-muted mb-1">MSE-I marks</label>
                        <input type="number" id="${subId}_m1" name="${subId}_m1"
                            min="0" max="30" step="0.5" inputmode="decimal" placeholder="0–30"
                            oninput="Mse2Planner.onInput('${this.escapeHtml(key)}')"
                            class="theme-input w-full p-2 border theme-border rounded-lg text-base font-medium text-center focus-ring-accent outline-none transition">
                    </div>
                    <div>
                        <label for="${subId}_desired" class="block text-xs font-medium theme-muted mb-1">Desired weighted</label>
                        <input type="number" id="${subId}_desired" name="${subId}_desired"
                            min="0" max="30" step="0.5" inputmode="decimal" placeholder="0–30"
                            oninput="Mse2Planner.onInput('${this.escapeHtml(key)}')"
                            class="theme-input w-full p-2 border theme-border rounded-lg text-base font-medium text-center focus-ring-accent outline-none transition">
                    </div>
                </div>
                <p id="${subId}_error" class="hidden mt-2 text-xs font-medium text-rose-500"></p>
            </div>
        `;
    },

    onInput(key) {
        this.clearRowError(key);
        const branchEl = document.getElementById('branch-select');
        const semEl = document.getElementById('semester-select');
        const branch = branchEl ? branchEl.value : '';
        const sem = semEl ? semEl.value : '';
        const theoryCourses = this.getTheoryCourses(branch, sem);
        if (theoryCourses) {
            this.saveInputs(branch, sem, theoryCourses);
        }
    },

    clearRowError(key) {
        const subId = `mse2_${key}`;
        const m1Input = document.getElementById(`${subId}_m1`);
        const desInput = document.getElementById(`${subId}_desired`);
        const errEl = document.getElementById(`${subId}_error`);
        const globalError = document.getElementById('mse2-global-error');

        if (m1Input) m1Input.classList.remove('ums-error');
        if (desInput) desInput.classList.remove('ums-error');
        if (errEl) {
            errEl.textContent = '';
            errEl.classList.add('hidden');
        }
        if (globalError) {
            globalError.textContent = '';
            globalError.classList.add('hidden');
        }
    },

    setRowError(key, message, markM1, markDes) {
        const subId = `mse2_${key}`;
        const m1Input = document.getElementById(`${subId}_m1`);
        const desInput = document.getElementById(`${subId}_desired`);
        const errEl = document.getElementById(`${subId}_error`);

        if (m1Input) m1Input.classList.toggle('ums-error', Boolean(markM1));
        if (desInput) desInput.classList.toggle('ums-error', Boolean(markDes));
        if (errEl) {
            errEl.textContent = message;
            errEl.classList.remove('hidden');
        }
    },

    calculate() {
        const branchEl = document.getElementById('branch-select');
        const semEl = document.getElementById('semester-select');
        const globalError = document.getElementById('mse2-global-error');
        const resultsSection = document.getElementById('mse2-results');
        const resultsList = document.getElementById('mse2-results-list');
        const heroCard = document.getElementById('mse2-hero-card');
        const heroValue = document.getElementById('mse2-hero-value');
        const heroSub = document.getElementById('mse2-hero-sub');

        const branch = branchEl ? branchEl.value : '';
        const sem = semEl ? semEl.value : '';
        const theoryCourses = this.getTheoryCourses(branch, sem);

        if (globalError) {
            globalError.textContent = '';
            globalError.classList.add('hidden');
        }

        if (!theoryCourses || theoryCourses.length === 0) {
            if (globalError) {
                globalError.textContent = 'Select a Branch and Semester with theory subjects first.';
                globalError.classList.remove('hidden');
            }
            if (resultsSection) resultsSection.classList.add('hidden');
            return;
        }

        const results = [];
        let rowErrors = 0;

        theoryCourses.forEach(({ course, key }) => {
            this.clearRowError(key);
            const subId = `mse2_${key}`;
            const m1Input = document.getElementById(`${subId}_m1`);
            const desInput = document.getElementById(`${subId}_desired`);
            if (!m1Input || !desInput) return;

            const rawM1 = m1Input.value.trim();
            const rawDes = desInput.value.trim();
            const badM1 = Boolean(m1Input.validity && m1Input.validity.badInput);
            const badDes = Boolean(desInput.validity && desInput.validity.badInput);

            // Both fields empty -> skip row
            if (rawM1 === '' && rawDes === '' && !badM1 && !badDes) {
                return;
            }

            // One filled, one empty -> row error
            if ((rawM1 === '' && !badM1) || (rawDes === '' && !badDes)) {
                rowErrors++;
                this.setRowError(
                    key,
                    'Enter both MSE-I marks and Desired weighted score, or leave both blank.',
                    rawM1 === '' && !badM1,
                    rawDes === '' && !badDes
                );
                return;
            }

            const m1 = Number(rawM1);
            const desired = Number(rawDes);
            const m1Invalid = badM1 || !Number.isFinite(m1) || m1 < 0 || m1 > 30;
            const desInvalid = badDes || !Number.isFinite(desired) || desired < 0 || desired > 30;

            if (m1Invalid || desInvalid) {
                rowErrors++;
                this.setRowError(
                    key,
                    'Values must be between 0 and 30.',
                    m1Invalid,
                    desInvalid
                );
                return;
            }

            const outcome = this.computeMid2(m1, desired);
            results.push({ course, key, m1, desired, outcome });
        });

        this.saveInputs(branch, sem, theoryCourses);

        if (results.length === 0) {
            if (resultsSection) resultsSection.classList.add('hidden');
            if (heroCard) heroCard.classList.remove('has-result', 'has-result-teal', 'has-result-danger');
            if (globalError) {
                globalError.textContent = rowErrors > 0
                    ? 'Fix the highlighted subject errors above (values must be 0–30).'
                    : 'Enter MSE-I marks and Desired weighted score for at least one subject.';
                globalError.classList.remove('hidden');
            }
            return;
        }

        if (rowErrors > 0 && globalError) {
            globalError.textContent = 'Some subjects have invalid inputs above and were excluded from results.';
            globalError.classList.remove('hidden');
        }

        this.renderResults(results, { resultsSection, resultsList, heroCard, heroValue, heroSub });

        if (typeof trackEvent === 'function') {
            trackEvent('mse2_calculated', {
                branch,
                semester: sem,
                subject_count: results.length,
                regulation: typeof currentRegulation !== 'undefined' ? currentRegulation : 'URR26'
            });
        }
    },

    renderResults(results, els) {
        const { resultsSection, resultsList, heroCard, heroValue, heroSub } = els;
        if (!resultsList || !resultsSection) return;

        let securedCount = 0;
        let mse1BestCount = 0;
        let mse2BestCount = 0;
        let impossibleCount = 0;

        resultsList.innerHTML = results.map(({ course, m1, desired, outcome }) => {
            if (outcome.status === 'secured') securedCount++;
            else if (outcome.status === 'mse1-best') mse1BestCount++;
            else if (outcome.status === 'mse2-best') mse2BestCount++;
            else if (outcome.status === 'impossible') impossibleCount++;

            const isImpossible = outcome.status === 'impossible';
            const reqMain = isImpossible
                ? `<span class="text-lg font-semibold text-rose-500">Not possible</span>`
                : `<span class="text-2xl font-semibold theme-heading">${this.formatNum(outcome.required)}</span><span class="text-xs theme-muted font-medium"> / 30</span>`;

            const detailLine = isImpossible
                ? `Max achievable is <strong class="theme-text">${this.formatNum(outcome.maxPossible)}</strong> / 30 with MSE-I = ${this.formatNum(m1)}`
                : outcome.status === 'secured'
                    ? `Min weighted with 0 in MSE-II is <strong class="theme-text">${this.formatNum(outcome.minPossible)}</strong> / 30 (target ${this.formatNum(desired)})`
                    : `MSE-I: ${this.formatNum(m1)} · Target: ${this.formatNum(desired)} · Achieves ${this.formatExact(outcome.achievedWeighted)}`;

            return `
                <div class="theme-card p-4 rounded-xl border theme-border flex flex-col justify-between gap-2.5">
                    <div class="flex items-start justify-between gap-2">
                        <h4 class="text-sm font-semibold theme-text leading-snug">${this.escapeHtml(course.n)}</h4>
                        <span class="${outcome.badgeClass} whitespace-nowrap shrink-0">${outcome.chip}</span>
                    </div>
                    <div>
                        <p class="text-xs theme-muted uppercase tracking-wider mb-0.5">Required MSE-II</p>
                        <div>${reqMain}</div>
                    </div>
                    <p class="text-xs theme-muted leading-relaxed">${detailLine}</p>
                </div>
            `;
        }).join('');

        const achievableCount = results.length - impossibleCount;
        if (heroValue) {
            heroValue.textContent = `${achievableCount} / ${results.length} Achievable`;
        }
        if (heroSub) {
            const parts = [];
            if (securedCount > 0) parts.push(`${securedCount} secured`);
            if (mse1BestCount > 0) parts.push(`${mse1BestCount} MSE-I = 70%`);
            if (mse2BestCount > 0) parts.push(`${mse2BestCount} MSE-II = 70%`);
            if (impossibleCount > 0) parts.push(`${impossibleCount} not possible`);
            heroSub.textContent = parts.join(' · ');
        }
        if (heroCard) {
            heroCard.classList.toggle('has-result-teal', impossibleCount === 0);
            heroCard.classList.toggle('has-result', impossibleCount > 0 && achievableCount > 0);
            heroCard.classList.toggle('has-result-danger', achievableCount === 0);
        }

        resultsSection.classList.remove('hidden');
        resultsSection.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    },

    reset() {
        const branchEl = document.getElementById('branch-select');
        const semEl = document.getElementById('semester-select');
        const branch = branchEl ? branchEl.value : '';
        const sem = semEl ? semEl.value : '';

        const theoryCourses = this.getTheoryCourses(branch, sem);
        if (theoryCourses) {
            theoryCourses.forEach(({ key }) => {
                const subId = `mse2_${key}`;
                const m1Input = document.getElementById(`${subId}_m1`);
                const desInput = document.getElementById(`${subId}_desired`);
                if (m1Input) m1Input.value = '';
                if (desInput) desInput.value = '';
                this.clearRowError(key);
            });
        }

        const globalError = document.getElementById('mse2-global-error');
        const resultsSection = document.getElementById('mse2-results');
        const resultsList = document.getElementById('mse2-results-list');
        const heroCard = document.getElementById('mse2-hero-card');

        if (globalError) {
            globalError.textContent = '';
            globalError.classList.add('hidden');
        }
        if (resultsList) resultsList.innerHTML = '';
        if (resultsSection) resultsSection.classList.add('hidden');
        if (heroCard) heroCard.classList.remove('has-result', 'has-result-teal', 'has-result-danger');

        if (branch && sem && typeof Store !== 'undefined') {
            Store.remove(`mse2_${branch}_${sem}`);
        }
    },

    saveInputs(branch, sem, theoryCourses) {
        if (!branch || !sem || !theoryCourses || typeof Store === 'undefined') return;
        const data = {};
        theoryCourses.forEach(({ key }) => {
            const subId = `mse2_${key}`;
            const m1El = document.getElementById(`${subId}_m1`);
            const desEl = document.getElementById(`${subId}_desired`);
            if (m1El && m1El.value !== '') data[`${subId}_m1`] = m1El.value;
            if (desEl && desEl.value !== '') data[`${subId}_desired`] = desEl.value;
        });
        Store.set(`mse2_${branch}_${sem}`, JSON.stringify(data));
    },

    restoreInputs(branch, sem) {
        if (!branch || !sem || typeof Store === 'undefined') return;
        const saved = Store.get(`mse2_${branch}_${sem}`);
        if (!saved) return;
        try {
            const data = JSON.parse(saved);
            Object.entries(data).forEach(([id, value]) => {
                const el = document.getElementById(id);
                if (el) el.value = value;
            });
        } catch (e) {
            // Ignore corrupted data
        }
    }
};
