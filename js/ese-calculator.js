/**
 * KITS One - ESE Target Calculator
 * Calculates required ESE marks based on CIE scores and desired grades.
 * Dynamically reads subjects from COURSE_DATA.
 */

const EseCalculator = {
    // Minimum percentage of total marks required for each grade (same in all regulations)
    gradeMinPercent: { S: 90, A: 80, B: 70, C: 60, D: 50, P: 40, F: 0 },

    /**
     * Grade options for the active regulation. Grade points come from its
     * GRADE_POINTS because they differ (P = 4 in URR24-R25, P = 5 in URR26).
     */
    getGradeThresholds() {
        return Object.entries(this.gradeMinPercent).map(([grade, minPercent]) => {
            const value = window.GRADE_POINTS[grade];
            return { grade, value, label: `${value} (${grade})`, minPercent };
        });
    },

    /**
     * Regulation-specific ESE composition. Category logic itself (which
     * subjects are 'theory' vs 'lab' vs 'credit') does NOT vary by regulation
     * - only the marks totals and what makes up the CIE portion do.
     */
    eseRules: {
        'URR24-R25': {
            // Separate labs are 60 internal + 40 external = 100. The 350-mark
            // scheme in the rules is only for 4-credit lab integrated courses.
            totals: { theory: 250, lab: 100 },
            cieMax: { theory: 150, lab: 60 },
            eseMin: { theory: 40, lab: 16 }, // Pass minimum: 40% of the ESE
            eseName: { theory: 'ESE', lab: 'Lab External' },
            cieFields(category) {
                if (category === 'lab') {
                    return [{ id: 'labint', label: 'Lab Internal', max: 60 }];
                }
                return [{ id: 'cie', label: 'CIE Total', max: 150 }];
            },
            computeCIE(category, v) {
                return (category === 'lab' ? v.labint : v.cie) || 0;
            }
        },
        'URR26': {
            totals: { theory: 100, lab: 100 },
            cieMax: { theory: 40, lab: 40 }, // (0.7*30 + 0.3*30) + 10 = 40, not 30+30+10=70
            eseMin: { theory: 24, lab: 24 }, // Pass minimum: 40% of the ESE
            eseName: { theory: 'ESE', lab: 'ESE' },
            cieFields(category) {
                if (category === 'lab') {
                    return [{ id: 'cie', label: 'Lab CIE', max: 40 }];
                }
                return [
                    { id: 'mse1', label: 'MSE-I', max: 30 },
                    { id: 'mse2', label: 'MSE-II', max: 30 },
                    { id: 'ta', label: "Teacher's Assessment", max: 10 }
                ];
            },
            computeCIE(category, v) {
                if (category === 'lab') return v.cie || 0;
                const best = Math.max(v.mse1 || 0, v.mse2 || 0);
                const other = Math.min(v.mse1 || 0, v.mse2 || 0);
                return (0.7 * best) + (0.3 * other) + (v.ta || 0);
            }
        }
    },

    /**
     * Returns the active regulation's ESE rule set, falling back to
     * URR24-R25 if the current regulation has none defined.
     */
    getRules() {
        return this.eseRules[currentRegulation] || this.eseRules['URR24-R25'];
    },

    /**
     * Determines subject category for ESE calculation purposes.
     * - 'lab': type === 'lab' → marks-based, lab-specific CIE fields (regardless of credit count)
     * - 'credit': credits === 1 AND not a lab → grade-only input (no CIE marks)
     * - 'theory': everything else → marks-based
     * Same across regulations - only totals/fields differ (see eseRules).
     */
    getSubjectCategory(course) {
        if (course.c === 0) return 'skip'; // 0-credit audit courses - exclude from ESE
        if (course.type === 'lab') return 'lab';
        if (course.c === 1) return 'credit';
        return 'theory';
    },

    /**
     * Gets total marks for a subject category under the active regulation.
     */
    getTotalMarks(category) {
        return this.getRules().totals[category] || 0;
    },

    /**
     * Gets the max possible ESE marks for a category under the active
     * regulation (total minus whatever the CIE fields sum to).
     */
    getEseMax(category) {
        const rules = this.getRules();
        const total = rules.totals[category] || 0;
        const cieMax = rules.cieMax[category] || 0;
        return total - cieMax;
    },

    /**
     * Calculates minimum total marks needed for a desired grade point.
     */
    calculateRequiredMarks(totalMarks, desiredGradePoint) {
        const grade = this.getGradeThresholds().find(g => g.value === desiredGradePoint);
        if (!grade || grade.value === 0) return 9999;
        return Math.ceil((grade.minPercent * totalMarks) / 100 - 1e-9);
    },

    /**
     * Works out the ESE marks needed for a grade, including the ESE pass minimum.
     * @returns {Object} { status, need, resultText, resultColor, summary }
     */
    evaluateTarget(category, currentMarks, desiredGP) {
        if (desiredGP === 0) {
            return {
                status: 'fail',
                need: null,
                resultText: 'F Grade selected',
                resultColor: 'theme-muted',
                summary: 'F Grade selected - no ESE target.'
            };
        }

        const { grade } = this.getGradeThresholds().find(g => g.value === desiredGP);
        const eseMax = this.getEseMax(category);
        const eseMin = this.getRules().eseMin[category];
        const exam = this.getRules().eseName[category];
        const requiredTotal = this.calculateRequiredMarks(this.getTotalMarks(category), desiredGP);
        // Round up: ESE marks are whole numbers. EPS absorbs floating-point noise in the CIE.
        const targetNeed = Math.ceil(requiredTotal - currentMarks - 1e-9);

        if (targetNeed > eseMax) {
            return {
                status: 'impossible',
                need: targetNeed,
                resultText: `Needs ${targetNeed} in ${exam} (not possible)`,
                resultColor: 'text-rose-600 dark:text-rose-400',
                summary: `${grade} grade not possible (needs ${targetNeed} in ${exam}).`
            };
        }

        if (targetNeed < eseMin) {
            const reason = targetNeed <= 0
                ? `CIE already covers the ${grade} target.`
                : `The ${grade} target alone needs ${targetNeed}.`;
            return {
                status: 'minimum',
                need: eseMin,
                resultText: `Need ${eseMin} in ${exam} (pass minimum)`,
                resultColor: 'text-emerald-600 dark:text-emerald-400',
                summary: `Need <strong>${eseMin}</strong> in ${exam} (pass minimum). ${reason}`
            };
        }

        return {
            status: 'normal',
            need: targetNeed,
            resultText: `Need ${targetNeed} in ${exam}`,
            resultColor: 'text-amber-600 dark:text-amber-400',
            summary: `Need <strong>${targetNeed}</strong> in ${exam} for ${grade} grade.`
        };
    },

    /**
     * Renders the ESE subject cards based on selected branch/semester.
     */
    render() {
        const branch = document.getElementById('branch-select').value;
        const sem = document.getElementById('semester-select').value;
        const mainContainer = document.getElementById('ese-main-subjects');
        const creditContainer = document.getElementById('ese-credit-subjects');
        const formContainer = document.getElementById('ese-form-container');
        const emptyState = document.getElementById('ese-empty-state');
        const resultsSection = document.getElementById('ese-results');
        const eseHero = document.getElementById('ese-hero-card');

        if (!mainContainer || !creditContainer) return;

        mainContainer.innerHTML = '';
        creditContainer.innerHTML = '';
        if (resultsSection) resultsSection.classList.add('hidden');
        if (eseHero) eseHero.classList.remove('has-result');

        const courseData = window.COURSE_DATA || (window.REGULATIONS && window.REGULATIONS[currentRegulation] ? window.REGULATIONS[currentRegulation].COURSE_DATA : {});

        if (!branch || !sem || !courseData[branch] || !courseData[branch][sem]) {
            if (formContainer) formContainer.classList.add('hidden');
            if (emptyState) emptyState.classList.remove('hidden');
            return;
        }

        if (formContainer) formContainer.classList.remove('hidden');
        if (emptyState) emptyState.classList.add('hidden');

        const courses = courseData[branch][sem];
        let hasMain = false;
        let hasCredit = false;

        courses.forEach((course, index) => {
            const category = this.getSubjectCategory(course);
            if (category === 'skip') return;
            const subId = `ese_sub${index}`;

            if (category === 'credit') {
                hasCredit = true;
                creditContainer.innerHTML += this.buildCreditCard(course, subId);
            } else {
                hasMain = true;
                mainContainer.innerHTML += this.buildMainCard(course, subId, category);
            }
        });

        // Restore saved inputs from localStorage, then prefill untouched MSE-I from MSE-II Planner
        this.restoreInputs(branch, sem);
        this.prefillFromMse2(branch, sem);

        // Show/hide section headers
        const mainHeader = document.getElementById('ese-main-header');
        const creditHeader = document.getElementById('ese-credit-header');
        if (mainHeader) mainHeader.classList.toggle('hidden', !hasMain);
        if (creditHeader) creditHeader.classList.toggle('hidden', !hasCredit);
    },

    /**
     * Builds a card for a main subject (theory, lab, or theorylab).
     */
    buildMainCard(course, subId, category) {
        const rules = this.getRules();
        const fields = rules.cieFields(category);
        const cieMax = rules.cieMax[category] || 0;
        const eseMax = this.getEseMax(category);
        const subtitle = `${course.c} ${course.c === 1 ? 'Credit' : 'Credits'} • CIE: ${cieMax} + ${rules.eseName[category]}: ${eseMax}`;

        const fieldsHTML = `
            <div class="grid grid-cols-2 gap-2.5">
                ${fields.map(f => this.numberInput(`${subId}_${f.id}`, f.label, f.max)).join('')}
                ${this.gradeSelect(`${subId}_gp`, 'Desired Grade')}
            </div>
        `;

        return `
            <div class="theme-card p-4 rounded-xl border theme-border">
                <h4 class="text-sm font-semibold theme-text mb-0.5">${course.n}</h4>
                <p class="text-xs theme-muted mb-2.5">${subtitle}</p>
                ${fieldsHTML}
                <div id="${subId}_result" class="mt-2.5 text-center text-xs font-medium min-h-[24px]"></div>
            </div>
        `;
    },

    /**
     * Builds a card for a 1-credit subject (grade only).
     */
    buildCreditCard(course, subId) {
        return `
            <div class="theme-card p-3 rounded-xl border theme-border">
                <h4 class="text-xs font-semibold theme-text mb-0.5 truncate">${course.n}</h4>
                <p class="text-xs theme-muted mb-1.5">${course.c} Credit</p>
                ${this.gradeSelect(`${subId}_gp`, 'Expected Grade')}
            </div>
        `;
    },

    /**
     * Creates a number input field HTML.
     */
    numberInput(id, label, max) {
        return `
            <div>
                <label for="${id}" class="block text-xs font-medium theme-muted mb-1">${label} (${max})</label>
                <input type="number" id="${id}" name="${id}" value="0" min="0" max="${max}" step="any" required
                    onblur="this.value = Math.max(0, Math.min(${max}, this.value || 0))"
                    class="theme-input w-full p-1.5 border theme-border rounded-lg text-xs font-medium text-center focus-ring-accent outline-none transition">
            </div>
        `;
    },

    /**
     * Creates a grade select dropdown HTML.
     */
    gradeSelect(id, label) {
        const options = this.getGradeThresholds().map(gp =>
            `<option value="${gp.value}" ${gp.value === 10 ? 'selected' : ''}>${gp.label}</option>`
        ).join('');

        return `
            <div class="col-span-2">
                <label for="${id}" class="block text-xs font-medium theme-muted mb-1">${label}</label>
                <select id="${id}" name="${id}"
                    class="theme-input w-full p-1.5 border theme-border rounded-lg text-xs font-normal focus-ring-accent outline-none transition cursor-pointer">
                    ${options}
                </select>
            </div>
        `;
    },

    /**
     * Calculates ESE requirements and estimated SGPA.
     */
    calculate() {
        const branch = document.getElementById('branch-select').value;
        const sem = document.getElementById('semester-select').value;

        if (!branch || !sem || !COURSE_DATA[branch] || !COURSE_DATA[branch][sem]) {
            alert('Please select Branch and Semester first.');
            return;
        }

        const courses = COURSE_DATA[branch][sem];
        const grades = [];
        const summaryItems = [];

        courses.forEach((course, index) => {
            const subId = `ese_sub${index}`;
            const category = this.getSubjectCategory(course);
            if (category === 'skip') return;
            const gpSelect = document.getElementById(`${subId}_gp`);
            const desiredGP = gpSelect ? parseInt(gpSelect.value) : 10;

            const entry = { credits: course.c, gradePoint: desiredGP };
            grades.push(entry);

            if (category !== 'credit') {
                const rules = this.getRules();
                const resultEl = document.getElementById(`${subId}_result`);

                const fieldValues = {};
                rules.cieFields(category).forEach(f => {
                    const raw = parseFloat(document.getElementById(`${subId}_${f.id}`)?.value) || 0;
                    fieldValues[f.id] = Math.min(Math.max(raw, 0), f.max);
                });

                const outcome = this.evaluateTarget(category, rules.computeCIE(category, fieldValues), desiredGP);
                if (outcome.status === 'impossible') entry.gradePoint = 0; // Counts as F in the SGPA

                if (resultEl) {
                    resultEl.textContent = outcome.resultText;
                    resultEl.className = `mt-2.5 text-center text-xs font-medium min-h-[24px] ${outcome.resultColor}`;
                }
                summaryItems.push(`<span>${course.n}:</span> ${outcome.summary}`);
            }
        });

        // Estimated SGPA: same rule as the SGPA tab, F credits are excluded
        const { sgpa, clearedCredits, totalRegisteredCredits } = Calculator.calculateSGPA(grades);
        const excludedCredits = parseFloat((totalRegisteredCredits - clearedCredits).toFixed(1));

        // Update results UI
        const sgpaDisplay = document.getElementById('ese-sgpa-display');
        const sgpaNote = document.getElementById('ese-sgpa-note');
        const summaryList = document.getElementById('ese-summary');
        const resultsSection = document.getElementById('ese-results');
        const eseHero = document.getElementById('ese-hero-card');

        if (sgpaDisplay) sgpaDisplay.textContent = sgpa.toFixed(2);
        if (sgpaNote) {
            sgpaNote.textContent = excludedCredits > 0
                ? `${excludedCredits} of ${totalRegisteredCredits} credits excluded (F or not possible)`
                : '';
        }
        if (summaryList) summaryList.innerHTML = summaryItems.map(s => `<li class="theme-muted text-xs leading-relaxed">${s}</li>`).join('');
        if (eseHero) eseHero.classList.add('has-result');
        if (resultsSection) {
            resultsSection.classList.remove('hidden');
            resultsSection.scrollIntoView({ behavior: 'smooth' });
        }

        // GA4 - track ESE calculation
        trackEvent('ese_calculated', { branch, semester: sem, estimated_sgpa: sgpa.toFixed(2), regulation: currentRegulation });

        // Save inputs to localStorage
        this.saveInputs(branch, sem);
    },

    /**
     * Saves all ESE input values to localStorage.
     */
    saveInputs(branch, sem) {
        const courses = COURSE_DATA[branch]?.[sem];
        if (!courses) return;
        const data = {};
        const rules = this.getRules();
        courses.forEach((course, index) => {
            const category = this.getSubjectCategory(course);
            if (category === 'skip') return;
            const subId = `ese_sub${index}`;

            // Save grade select for all non-skip subjects
            const gpEl = document.getElementById(`${subId}_gp`);
            if (gpEl) data[`${subId}_gp`] = gpEl.value;

            if (category !== 'credit') {
                rules.cieFields(category).forEach(f => {
                    const el = document.getElementById(`${subId}_${f.id}`);
                    if (el) data[`${subId}_${f.id}`] = el.value;
                });
            }
        });
        Store.set(this.storageKey(branch, sem), JSON.stringify(data));
    },

    storageKey(branch, sem) {
        return `ese_${currentRegulation}_${branch}_${sem}`;
    },

    /**
     * Reads saved ESE inputs for the active regulation. Data saved before keys
     * were split by regulation is used only if its fields fit this regulation.
     */
    readSaved(branch, sem) {
        const parse = raw => {
            try {
                const data = JSON.parse(raw);
                return data && typeof data === 'object' ? data : null;
            } catch (e) {
                return null; // Ignore corrupted data
            }
        };

        let data = parse(Store.get(this.storageKey(branch, sem)));
        if (!data) {
            const old = parse(Store.get(`ese_${branch}_${sem}`));
            const isUrr26 = old && Object.keys(old).some(id => id.endsWith('_mse1'));
            if (old && isUrr26 === (currentRegulation === 'URR26')) data = old;
        }
        if (!data) return {};

        // URR24-R25 used to store P as 5; it is 4
        if (currentRegulation === 'URR24-R25') {
            Object.keys(data).forEach(id => {
                if (id.endsWith('_gp') && data[id] === '5') data[id] = '4';
            });
        }
        return data;
    },

    /**
     * Restores saved ESE input values from localStorage.
     */
    restoreInputs(branch, sem) {
        Object.entries(this.readSaved(branch, sem)).forEach(([id, value]) => {
            const el = document.getElementById(id);
            if (el) el.value = value;
        });
    },

    /**
     * Prefills untouched MSE-I inputs under URR26 from saved MSE-II Planner marks.
     */
    prefillFromMse2(branch, sem) {
        if (typeof currentRegulation !== 'undefined' && currentRegulation !== 'URR26') return;
        if (!branch || !sem || typeof Store === 'undefined') return;

        const savedMse2 = Store.get(`mse2_${branch}_${sem}`);
        if (!savedMse2) return;

        let mse2Data;
        try {
            mse2Data = JSON.parse(savedMse2);
        } catch (e) {
            return;
        }

        const eseData = this.readSaved(branch, sem);

        const courseData = window.COURSE_DATA || (window.REGULATIONS && window.REGULATIONS[currentRegulation] ? window.REGULATIONS[currentRegulation].COURSE_DATA : {});
        const courses = courseData[branch]?.[sem];
        if (!courses) return;

        const usedKeys = new Set();
        courses.forEach((course, index) => {
            if (this.getSubjectCategory(course) !== 'theory') return;
            const rawCode = (course.code || '').replace(/[^a-zA-Z0-9_-]/g, '');
            const key = rawCode && !usedKeys.has(rawCode) ? rawCode : `${rawCode || 'sub'}_${index}`;
            usedKeys.add(key);

            const m1Val = mse2Data[`mse2_${key}_m1`];
            if (m1Val === undefined || m1Val === '') return;

            const inputId = `ese_sub${index}_mse1`;
            const eseInput = document.getElementById(inputId);
            const existingEse = eseData[inputId];
            if (eseInput && (existingEse === undefined || existingEse === '' || existingEse === '0') && (eseInput.value === '' || eseInput.value === '0')) {
                eseInput.value = m1Val;
            }
        });
    },

    /**
     * Exports the ESE Results Summary as a PNG Image
     */
    exportToImage() {
        if (typeof html2canvas === 'undefined') {
            alert("Export failed: required library is loading or blocked by your browser. Please try again.");
            return;
        }
        
        const targetDiv = document.getElementById('ese-results');
        const exportBtn = document.getElementById('ese-export-btn');
        const originalBtnDisplay = exportBtn ? exportBtn.style.display : '';
        
        if (exportBtn) exportBtn.style.display = 'none';

        // html2canvas measures text baselines with a temporary <img>. Tailwind makes
        // images display:block, which would draw all text too low.
        const baselineFix = document.createElement('style');
        baselineFix.textContent = 'img { display: inline !important; }';
        document.head.appendChild(baselineFix);

        targetDiv.style.padding = '8px';
        targetDiv.style.background = getComputedStyle(document.body).backgroundColor;

        html2canvas(targetDiv, {
            scale: 2,
            backgroundColor: getComputedStyle(document.body).backgroundColor,
            useCORS: true
        }).then(canvas => {
            baselineFix.remove();
            targetDiv.style.padding = '';
            targetDiv.style.background = '';
            if (exportBtn) exportBtn.style.display = originalBtnDisplay;

            const base64image = canvas.toDataURL("image/png");
            const a = document.createElement("a");
            a.href = base64image;
            a.download = `KITS-One-ESE-Targets-${new Date().getTime()}.png`;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            trackEvent('export_image', { source: 'ese_planner' });
        }).catch(err => {
            console.error("Export Error:", err);
            baselineFix.remove();
            targetDiv.style.padding = '';
            targetDiv.style.background = '';
            if (exportBtn) exportBtn.style.display = originalBtnDisplay;
            alert("An error occurred while exporting the image.");
        });
    }
};