import { activateTab, addProject, data, OVERHEAD_PROJECT_ID, setActiveProject } from "./main.js";
import { saveToLocal } from "./storage.js";
import { createId, normalizeMoney } from "./utils.js";
import { preventWheelValueChange, syncExpenseInputGroup } from "./formHelpers.js";
import {
    getSelectedExpenseCategory,
    isAutoDescriptionCategory,
    parseExpenseCategory,
    UTILITIES_CATEGORY
} from "./expenseCategories.js";

function formatDate(dateStr) {
    if (!dateStr) return "-";
    const [year, month, day] = String(dateStr).slice(0, 10).split("-");
    if (!year || !month || !day) return String(dateStr);
    return `${day}.${month}.${year}`;
}

function getCompanyExpenses() {
    return data.transactions
        .filter(t => !t.deleted && t.projectId === OVERHEAD_PROJECT_ID && t.type === "Trosak")
        .sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
}

function getCurrentMonthKey() {
    const now = new Date();
    const month = String(now.getMonth() + 1).padStart(2, "0");
    return `${now.getFullYear()}-${month}`;
}

function getProjectStats(projectId) {
    let income = 0;
    let expense = 0;

    data.transactions
        .filter(t => !t.deleted && t.projectId === projectId)
        .forEach(t => {
            if (t.type === "Prihod") income += Number(t.amount || 0);
            if (t.type === "Trosak") expense += Number(t.amount || 0);
        });

    return {
        income,
        expense,
        profit: income - expense
    };
}

function getShoppingListStats(projectId) {
    const items = (data.shoppingList || []).filter(item => item.projectId === projectId);
    const total = items.length;
    const purchased = items.filter(item => item.status === "purchased").length;

    return {
        total,
        purchased
    };
}

function syncAdvanceTransaction(project) {
    const nextAdvance = Number(project.advance || 0);
    const advanceTx = data.transactions.find(
        t => t.projectId === project.id
            && t.type === "Prihod"
            && !t.deleted
            && (t.source === "advance" || String(t.desc || "").startsWith("Predujam - "))
    );

    if (nextAdvance <= 0) {
        if (advanceTx) advanceTx.deleted = true;
        return;
    }

    if (advanceTx) {
        advanceTx.amount = nextAdvance;
        advanceTx.desc = `Predujam - ${project.name}`;
        return;
    }

    data.transactions.push({
        id: createId(),
        projectId: project.id,
        date: new Date().toISOString().slice(0, 10),
        type: "Prihod",
        desc: `Predujam - ${project.name}`,
        amount: nextAdvance,
        cat: "-",
        who: "Firma",
        source: "advance",
        deleted: false
    });
}

function escapeAttributeValue(value) {
    return String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/"/g, "&quot;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");
}


function deadlineDate(start, days) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(start || '') || !Number.isInteger(Number(days)) || Number(days) < 0 || days === '' || days == null) return null;
    const d = new Date(`${start}T12:00:00`);
    if (Number.isNaN(d.getTime())) return null;
    d.setDate(d.getDate() + Number(days));
    return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}
function deadlineInfo(project) {
    const end = deadlineDate(project.takeoverDate, project.productionDays);
    if (!end) return {end:null, label:'Nije definisan'};
    const today = new Date(); today.setHours(12,0,0,0);
    const due = new Date(`${end}T12:00:00`);
    const days = Math.round((due-today)/86400000);
    return {end, days, label:days<0 ? `🔴 Kasni ${-days} dana` : days<=7 ? `🟡 Još ${days} dana` : `🟢 Još ${days} dana`};
}

export function renderProjectsPage() {
    const root = document.getElementById("projects");

    const previouslyFocused = document.activeElement;
    const focusedFilterId = previouslyFocused && root.contains(previouslyFocused)
        ? previouslyFocused.id
        : "";
    const focusedSelectionStart = typeof previouslyFocused?.selectionStart === "number"
        ? previouslyFocused.selectionStart
        : null;
    const focusedSelectionEnd = typeof previouslyFocused?.selectionEnd === "number"
        ? previouslyFocused.selectionEnd
        : null;

    const projectsSearchValue = document.getElementById("projectsSearchInput")?.value.trim() || "";
    const projectsStatusValue = document.getElementById("projectsStatusFilter")?.value || "all";
    const companyExpenseSearchValue = document.getElementById("companyExpenseSearchInput")?.value.trim() || "";
    const companyExpenseScopeValue = document.getElementById("companyExpenseScopeFilter")?.value || "all";
    const archivedProjectsContainerState = document.getElementById("archivedProjectsContainer")?.style.display || "none";
    const companyExpensesArchiveContainerState = document.getElementById("companyExpensesArchiveContainer")?.style.display || "none";

    root.innerHTML = `
        <div class="card">
            <div class="projects-heading-row"><h2>Aktivni projekti</h2><button id="toggleNewProjectBtn" type="button">+ Novi projekat</button></div>
            <div id="newProjectPanel" class="a3z-project-modal-backdrop" hidden>
                <section class="a3z-project-modal" role="dialog" aria-modal="true" aria-labelledby="newProjectTitle">
                    <header class="a3z-project-modal-header">
                        <h3 id="newProjectTitle">Novi projekat</h3>
                        <button id="closeNewProjectBtn" type="button" class="a3z-project-modal-close" aria-label="Zatvori">×</button>
                    </header>
                    <div class="a3z-project-modal-body">
                        <div class="a3z-project-field">
                            <label for="projectNameInput">Naziv projekta / kupca</label>
                            <input type="text" id="projectNameInput" placeholder="npr. Kuhinja – Porodica Hodžić">
                        </div>
                        <div class="a3z-project-field-grid">
                            <div class="a3z-project-field">
                                <label for="projectTakeoverDateInput">Datum početka</label>
                                <input type="text" id="projectTakeoverDateInput">
                            </div>
                            <div class="a3z-project-field">
                                <label for="projectTotalInput">Ukupna cijena (KM)</label>
                                <input type="number" id="projectTotalInput" min="0" step="0.01" placeholder="0.00">
                            </div>
                        </div>
                        <div class="a3z-project-field-grid">
                            <div class="a3z-project-field"><label for="projectProductionDaysInput">Rok izrade (kalendarskih dana)</label><input type="number" id="projectProductionDaysInput" min="0" step="1" placeholder="npr. 30"></div>
                            <div class="a3z-project-field"><label for="projectPlannedEnd">Planirani završetak</label><input type="text" id="projectPlannedEnd" readonly placeholder="Unesite rok"></div>
                        </div>
                        <div class="a3z-project-field">
                            <label for="projectAdvanceInput">Predujam (KM)</label>
                            <input type="number" id="projectAdvanceInput" min="0" step="0.01" placeholder="0.00">
                        </div>
                    </div>
                    <footer class="a3z-project-modal-actions">
                        <button id="cancelNewProjectBtn" type="button" class="a3z-project-cancel">Odustani</button>
                        <button id="saveProjectBtn" type="button">Kreiraj projekat</button>
                    </footer>
                </section>
            </div>
            <div class="filter-bar">
                <div class="filter-field">
                    <label>Pretraga projekta</label>
                    <input type="search" id="projectsSearchInput" placeholder="Naziv projekta ili kupca" value="${escapeAttributeValue(projectsSearchValue)}">
                </div>
                <div class="filter-field">
                    <label>Status</label>
                    <select id="projectsStatusFilter">
                        <option value="all"${projectsStatusValue === "all" ? " selected" : ""}>Svi projekti</option>
                        <option value="active"${projectsStatusValue === "active" ? " selected" : ""}>Aktivni</option>
                        <option value="archived"${projectsStatusValue === "archived" ? " selected" : ""}>Završeni</option>
                    </select>
                </div>
            </div>
            <table class="transactionsTable a3z-projects-table a3z-active-projects-table">
                <thead>
                    <tr>
                        <th>Naziv</th>
                        <th>Datum preuzimanja</th>
                        <th>Ukupna cijena (KM)</th>
                        <th>Predujam (KM)</th>
                        <th>Prihod (KM)</th>
                        <th>Trošak (KM)</th>
                        <th>Neto (KM)</th>
                        <th>Kupovina</th>
                        <th>Rok izrade</th>
                        <th>Akcije</th>
                    </tr>
                </thead>
                <tbody id="projectsListActive"></tbody>
            </table>
        </div>

        <div class="card">
            <button id="toggleArchivedProjects" type="button" style="margin-bottom: 12px;">+ Prikaži završene projekte</button>
            <div id="archivedProjectsContainer" style="display:${archivedProjectsContainerState};">
                <h2>Završeni projekti</h2>
                <table class="transactionsTable a3z-projects-table a3z-completed-projects-table">
                    <thead>
                        <tr>
                            <th>Naziv</th>
                            <th>Datum preuzimanja</th>
                            <th>Vrijednost</th>
                            <th>Prihod</th>
                            <th>Trošak</th>
                            <th>Neto</th>
                            <th>Datum završetka</th>
                            <th>Akcija</th>
                        </tr>
                    </thead>
                    <tbody id="projectsListArchived"></tbody>
                </table>
            </div>
        </div>
        <div id="completedProjectDetailsBackdrop" class="a3z-project-modal-backdrop" hidden>
            <section class="a3z-project-modal" role="dialog" aria-modal="true" aria-label="Pregled završenog projekta">
                <header class="a3z-project-modal-header"><h3>Detalji projekta</h3><button id="closeCompletedDetails" class="a3z-project-modal-close" type="button" aria-label="Zatvori">×</button></header>
                <div class="a3z-project-modal-body" id="completedProjectDetails" style="max-height:65vh;overflow:auto"></div>
            </section>
        </div>

        <div class="card">
            <h2>Troškovi firme (tekući mjesec)</h2>
            <div class="quick-expense-shell">
                <div class="quick-expense-head">
                    <div>
                        <h3>Brzi unos troška firme</h3>
                        <p>Dodaj novi trošak bez otvaranja edit popupa.</p>
                    </div>
                </div>

                <div class="quick-expense-grid">
                    <div>
                        <label>Datum</label>
                        <input type="text" id="quickCompanyExpenseDate">
                    </div>

                    <div>
                        <label>Kategorija</label>
                        <select id="quickCompanyExpenseCategory">
                            <option value="Materijal">Materijal</option>
                            <option value="Alat">Alat</option>
                            <option value="Prevoz">Prevoz</option>
                            <option value="Kirija">Kirija</option>
                            <option value="Režije">Režije</option>
                            <option value="Ostalo">Ostalo</option>
                        </select>
                    </div>

                    <div id="quickCompanyExpenseUtilityBlock" style="display:none;">
                        <label>Podkategorija režija</label>
                        <select id="quickCompanyExpenseUtilitySubcategory">
                            <option value="Struja">Struja</option>
                            <option value="Voda">Voda</option>
                        </select>
                    </div>

                    <div>
                        <label>Opis</label>
                        <input type="text" id="quickCompanyExpenseDescription" placeholder="Opis troška">
                    </div>

                    <div>
                        <label>Iznos (KM)</label>
                        <input type="number" id="quickCompanyExpenseAmount" min="0" step="0.01" placeholder="0.00">
                    </div>
                </div>

                <div class="quick-expense-actions">
                    <button id="saveQuickCompanyExpenseBtn" type="button">Brzo dodaj trošak</button>
                    <button id="resetQuickCompanyExpenseBtn" type="button" class="secondaryBtn">Očisti</button>
                </div>
            </div>

            <div class="filter-bar">
                <div class="filter-field">
                    <label>Pretraga troška</label>
                    <input type="search" id="companyExpenseSearchInput" placeholder="Datum, kategorija ili opis" value="${escapeAttributeValue(companyExpenseSearchValue)}">
                </div>
                <div class="filter-field">
                    <label>Prikaz</label>
                    <select id="companyExpenseScopeFilter">
                        <option value="all"${companyExpenseScopeValue === "all" ? " selected" : ""}>Tekući mjesec i arhiva</option>
                        <option value="current"${companyExpenseScopeValue === "current" ? " selected" : ""}>Samo tekući mjesec</option>
                        <option value="archive"${companyExpenseScopeValue === "archive" ? " selected" : ""}>Samo arhiva</option>
                    </select>
                </div>
            </div>
            <table class="transactionsTable">
                <thead>
                    <tr>
                        <th>Datum</th>
                        <th>Kategorija</th>
                        <th>Opis</th>
                        <th>Iznos</th>
                        <th>Akcije</th>
                    </tr>
                </thead>
                <tbody id="companyExpensesList"></tbody>
            </table>
        </div>

        <div class="card">
            <button id="toggleCompanyExpensesArchive" type="button" style="margin-bottom: 12px;">+ Prikaži arhivu troškova firme</button>
            <div id="companyExpensesArchiveContainer" style="display:${companyExpensesArchiveContainerState};">
                <h2>Arhiva troškova firme</h2>
                <table class="transactionsTable">
                    <thead>
                        <tr>
                            <th>Datum</th>
                            <th>Kategorija</th>
                            <th>Opis</th>
                            <th>Iznos</th>
                            <th>Akcije</th>
                        </tr>
                    </thead>
                    <tbody id="companyExpensesArchiveList"></tbody>
                </table>
            </div>
        </div>

        <div id="editProjectPopup" class="shopping-popup-backdrop" style="display:none;">
            <div class="shopping-popup-card" role="dialog" aria-modal="true" aria-label="Uredi projekat">
                <div class="shopping-popup-head">
                    <h3>Uredi projekat</h3>
                    <button id="closeEditProjectPopupBtn" type="button" class="shopping-close-btn" aria-label="Zatvori">×</button>
                </div>

                <input type="hidden" id="editProjectId">

                <label>Ime projekta / kupca</label>
                <input type="text" id="editProjectName" placeholder="Odaberi projekat iz tabele">

                <label>Datum početka</label><input type="text" id="editProjectStart">
                <label>Rok izrade (kalendarskih dana)</label><input type="number" id="editProjectProductionDays" min="0" step="1" placeholder="Nije definisan">
                <div id="editProjectPlannedEnd" style="margin:6px 0 12px;color:#64748b"></div>
                <label>Ukupna cijena projekta (KM)</label>
                <input type="number" id="editProjectTotal" min="0" step="0.01">

                <label>Predujam (KM)</label>
                <input type="number" id="editProjectAdvance" min="0" step="0.01">

                <div class="shopping-form-actions">
                    <button id="saveProjectChangesBtn" type="button">Spremi izmjene</button>
                    <button id="cancelEditProjectPopupBtn" type="button" class="secondaryBtn">Odustani</button>
                </div>
            </div>
        </div>

        <div id="editCompanyExpensePopup" class="shopping-popup-backdrop" style="display:none;">
            <div class="shopping-popup-card" role="dialog" aria-modal="true" aria-label="Uredi trošak firme">
                <div class="shopping-popup-head">
                    <h3>Uredi trošak firme</h3>
                    <button id="closeEditCompanyExpensePopupBtn" type="button" class="shopping-close-btn" aria-label="Zatvori">×</button>
                </div>

                <input type="hidden" id="editCompanyExpenseId">

                <label>Datum</label>
                <input type="text" id="editCompanyExpenseDate">

                <label>Kategorija</label>
                <select id="editCompanyExpenseCategory">
                    <option value="Materijal">Materijal</option>
                    <option value="Alat">Alat</option>
                    <option value="Prevoz">Prevoz</option>
                    <option value="Kirija">Kirija</option>
                    <option value="Režije">Režije</option>
                    <option value="Ostalo">Ostalo</option>
                </select>

                <div id="editCompanyExpenseUtilityBlock" style="display:none;">
                    <label>Podkategorija režija</label>
                    <select id="editCompanyExpenseUtilitySubcategory">
                        <option value="Struja">Struja</option>
                        <option value="Voda">Voda</option>
                    </select>
                </div>

                <label>Opis</label>
                <input type="text" id="editCompanyExpenseDescription" placeholder="Odaberi trošak iz tabele">

                <label>Iznos (KM)</label>
                <input type="number" id="editCompanyExpenseAmount" min="0" step="0.01">

                <div class="shopping-form-actions">
                    <button id="saveCompanyExpenseChangesBtn" type="button">Spremi izmjene troška</button>
                    <button id="cancelEditCompanyExpensePopupBtn" type="button" class="secondaryBtn">Odustani</button>
                </div>
            </div>
        </div>
    `;

    const listActive = document.getElementById("projectsListActive");
    const listArchived = document.getElementById("projectsListArchived");
    const companyExpensesList = document.getElementById("companyExpensesList");
    const companyExpensesArchiveList = document.getElementById("companyExpensesArchiveList");
    const editProjectPopup = document.getElementById("editProjectPopup");
    const editCompanyExpensePopup = document.getElementById("editCompanyExpensePopup");
    const quickCompanyExpenseDateEl = document.getElementById("quickCompanyExpenseDate");
    const quickCompanyExpenseCategoryEl = document.getElementById("quickCompanyExpenseCategory");
    const quickCompanyExpenseUtilitySubcategoryEl = document.getElementById("quickCompanyExpenseUtilitySubcategory");
    const quickCompanyExpenseDescriptionEl = document.getElementById("quickCompanyExpenseDescription");
    const quickCompanyExpenseAmountEl = document.getElementById("quickCompanyExpenseAmount");
    listActive.innerHTML = "";
    listArchived.innerHTML = "";
    companyExpensesList.innerHTML = "";
    companyExpensesArchiveList.innerHTML = "";

    function openEditProjectPopup() {
        if (editProjectPopup) editProjectPopup.style.display = "flex";
    }

    function closeEditProjectPopup() {
        if (editProjectPopup) editProjectPopup.style.display = "none";
    }

    function openEditCompanyExpensePopup() {
        if (editCompanyExpensePopup) editCompanyExpensePopup.style.display = "flex";
    }

    function closeEditCompanyExpensePopup() {
        if (editCompanyExpensePopup) editCompanyExpensePopup.style.display = "none";
    }

    if (quickCompanyExpenseDateEl && !quickCompanyExpenseDateEl.value) {
        quickCompanyExpenseDateEl.value = new Date().toISOString().slice(0, 10);
    }

    const allProjects = data.projects
        .filter(project => !project.system)
        .sort((a, b) => String(b.takeoverDate || "").localeCompare(String(a.takeoverDate || "")));

    const activeProjects = allProjects.filter(project => {
        const matchesStatus = projectsStatusValue === "all" || projectsStatusValue === "active";
        const matchesSearch = !projectsSearchValue || [
            project.name,
            project.takeoverDate,
            project.totalPrice,
            project.advance
        ].join(" ").toLowerCase().includes(projectsSearchValue.toLowerCase());
        return !project.archived && matchesStatus && matchesSearch;
    });

    // Projekti s prekoračenim i najbližim rokovima prikazuju se prvi.
    // Projekti bez roka ostaju na kraju; izvorni podaci se ne mijenjaju.
    activeProjects.sort((a, b) => {
        const aDeadline = deadlineInfo(a);
        const bDeadline = deadlineInfo(b);
        const aEnd = aDeadline.end || '9999-12-31';
        const bEnd = bDeadline.end || '9999-12-31';
        return aEnd.localeCompare(bEnd) || String(b.takeoverDate || '').localeCompare(String(a.takeoverDate || ''));
    });

    const archivedProjects = allProjects.filter(project => {
        const matchesStatus = projectsStatusValue === "all" || projectsStatusValue === "archived";
        const matchesSearch = !projectsSearchValue || [
            project.name,
            project.takeoverDate,
            project.totalPrice,
            project.advance
        ].join(" ").toLowerCase().includes(projectsSearchValue.toLowerCase());
        return project.archived && matchesStatus && matchesSearch;
    });

    const matchesCompanyExpenseSearch = (expense) => {
        if (!companyExpenseSearchValue) return true;
        return [expense.date, expense.cat, expense.desc, expense.amount]
            .join(" ")
            .toLowerCase()
            .includes(companyExpenseSearchValue.toLowerCase());
    };

    // Funkcija za renderiranje redova projekta
    function renderProjectRow(project, listContainer) {
        const stats = getProjectStats(project.id);
        const shoppingStats = getShoppingListStats(project.id);
        const tr = document.createElement("tr");

        // Formatiranje je samo za prikaz; izvorni finansijski iznosi ostaju nepromijenjeni.
        const displayAmount = (value) => {
            const amount = Number(value || 0);
            return new Intl.NumberFormat('bs-BA', {
                minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
                maximumFractionDigits: 2
            }).format(amount);
        };

        const deadline = deadlineInfo(project);
        const cells = project.archived ? [
            project.name, formatDate(project.takeoverDate),
            `${Number(project.totalPrice || 0).toFixed(2)} KM`,
            `${stats.income.toFixed(2)} KM`, `${stats.expense.toFixed(2)} KM`,
            `${stats.profit.toFixed(2)} KM`, project.completedAt ? formatDate(project.completedAt) : 'Nije evidentiran'
        ] : [
            project.name, formatDate(project.takeoverDate),
            displayAmount(project.totalPrice),
            displayAmount(project.advance),
            displayAmount(stats.income), displayAmount(stats.expense),
            displayAmount(stats.profit),
            shoppingStats.total > 0 ? `${shoppingStats.purchased}/${shoppingStats.total}` : '-',
            deadline.label + (deadline.end ? ` · ${formatDate(deadline.end)}` : '')
        ];
        const columnLabels = project.archived
            ? ['Projekat', 'Datum preuzimanja', 'Vrijednost', 'Prihod', 'Trošak', 'Neto', 'Datum završetka']
            : ['Projekat', 'Datum preuzimanja', 'Vrijednost (KM)', 'Predujam (KM)', 'Prihod (KM)', 'Trošak (KM)', 'Neto (KM)', 'Kupovina', 'Rok izrade'];
        cells.forEach((value, index) => {
            const td = document.createElement('td');
            td.dataset.label = columnLabels[index];
            if (project.archived && index === 0) {
                const link = document.createElement('button');
                link.type = 'button'; link.className = 'a3z-project-detail-link';
                link.textContent = value;
                link.addEventListener('click', () => {
                    const detail = document.getElementById('completedProjectDetails');
                    const lines = [
                        ['Projekat', project.name], ['Datum preuzimanja', formatDate(project.takeoverDate)],
                        ['Dogovoreni rok', deadline.end ? `${project.productionDays} dana` : 'Nije definisan'],
                        ['Planirani završetak', deadline.end ? formatDate(deadline.end) : 'Nije definisan'],
                        ['Stvarni završetak', project.completedAt ? formatDate(project.completedAt) : 'Nije evidentiran'],
                        ['Vrijednost', `${Number(project.totalPrice||0).toFixed(2)} KM`],
                        ['Predujam', `${Number(project.advance||0).toFixed(2)} KM`],
                        ['Primljeno', `${stats.income.toFixed(2)} KM`], ['Troškovi', `${stats.expense.toFixed(2)} KM`],
                        ['Neto', `${stats.profit.toFixed(2)} KM`]
                    ];
                    if (deadline.end && project.completedAt) lines.push(['Rok', project.completedAt <= deadline.end ? 'Završen na vrijeme' : 'Završen sa zakašnjenjem']);
                    detail.replaceChildren();
                    const title = document.createElement('h3'); title.textContent = 'Pregled završenog projekta'; detail.append(title);
                    for (const [label,value] of lines) { const row=document.createElement('p'); const b=document.createElement('strong'); b.textContent=label+': '; row.append(b,document.createTextNode(value)); detail.append(row); }
                    const txTitle=document.createElement('h4'); txTitle.textContent='Evidentirane transakcije'; detail.append(txTitle);
                    const transactions=data.transactions.filter(t=>String(t.projectId)===String(project.id) && !t.deleted);
                    if (!transactions.length) {const empty=document.createElement('p');empty.textContent='Nema transakcija.';detail.append(empty);}
                    transactions.forEach(t=>{const row=document.createElement('p');row.textContent=`${formatDate(t.date)} · ${t.desc||t.cat||t.type||''} · ${Number(t.amount||0).toFixed(2)} KM`;detail.append(row);});
                    document.getElementById('completedProjectDetailsBackdrop').hidden=false;
                });
                td.append(link);
            } else td.textContent = value;
            tr.appendChild(td);
        });

        const actionsTd = document.createElement("td");
        actionsTd.dataset.label = 'Akcije';
        const actionsGroup = document.createElement('div');
        actionsGroup.className = 'a3z-project-actions';

        const openBtn = document.createElement("button");
        openBtn.className = "smallBtn";
        openBtn.type = "button";
        openBtn.textContent = "Otvori";
        openBtn.addEventListener("click", () => {
            if (project.archived) {
                alert("Završeni projekat prvo ponovo aktivirajte.");
                return;
            }
            setActiveProject(project.id);
            saveToLocal();
            activateTab("home");
        });

        const editBtn = document.createElement("button");
        editBtn.className = "smallBtn editBtn";
        editBtn.type = "button";
        editBtn.textContent = "Uredi";
        editBtn.addEventListener("click", () => {
            document.getElementById("editProjectId").value = project.id;
            document.getElementById("editProjectName").value = project.name;
            document.getElementById('editProjectStart').value = project.takeoverDate || '';
            document.getElementById('editProjectProductionDays').value = project.productionDays ?? '';
            updateEditDeadline();
            document.getElementById("editProjectTotal").value = Number(project.totalPrice || 0);
            document.getElementById("editProjectAdvance").value = Number(project.advance || 0);
            openEditProjectPopup();
        });

        const archiveBtn = document.createElement("button");
        archiveBtn.className = "smallBtn delBtn";
        archiveBtn.type = "button";
        archiveBtn.textContent = project.archived ? "Ponovo aktiviraj" : "Završi projekat";
        archiveBtn.addEventListener("click", () => {
            if (!project.archived) {
                if (!window.confirm(`Završiti projekat „${project.name}“? Finansijski podaci ostaju sačuvani.`)) return;
                project.archived = true;
                // Lokalni kalendarski datum, nezavisan od UTC vremenske zone.
                const now = new Date();
                project.completedAt = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
                if (data.activeProjectId === project.id) {
                    const fallback = data.projects.find(p => !p.archived && !p.system && p.id !== project.id);
                    data.activeProjectId = fallback ? fallback.id : null;
                }
            } else {
                if (!window.confirm(`Ponovo aktivirati projekat „${project.name}“? Datum završetka bit će uklonjen.`)) return;
                project.archived = false;
                project.completedAt = null;
                if (!data.activeProjectId || !data.projects.some(p => p.id === data.activeProjectId && !p.archived && !p.system)) {
                    setActiveProject(project.id);
                }
            }

            saveToLocal();
            renderProjectsPage();
        });

        const deleteBtn = document.createElement("button");
        deleteBtn.className = "smallBtn delBtn";
        deleteBtn.type = "button";
        deleteBtn.textContent = "Obriši";
        deleteBtn.title = "Dozvoljeno samo za projekte bez transakcija i stavki kupovine";
        deleteBtn.addEventListener("click", () => {
            // Provjera se radi nad AKTUELNIM podacima, ne nad ranije prikazanim redom.
            const current = data.projects.find(p => String(p.id) === String(project.id));
            if (!current || current.system || String(current.id) === String(OVERHEAD_PROJECT_ID)) {
                alert("Ovaj projekat nije moguće obrisati.");
                return;
            }
            // Čak i obrisane transakcije su istorijski finansijski zapisi.
            if (data.transactions.some(t => String(t.projectId) === String(current.id))) {
                alert("Projekat ima evidentirane transakcije i ne može se obrisati.");
                return;
            }
            if ((data.shoppingList || []).some(item => String(item.projectId) === String(current.id))) {
                alert("Projekat ima stavke liste kupovine. Prvo ih uklonite.");
                return;
            }
            if (!window.confirm(`Trajno obrisati projekat „${current.name}“? Ova radnja se sinhronizuje s cloudom i ne može se poništiti bez backupa.`)) return;
            const oldProjects = data.projects;
            const oldActiveId = data.activeProjectId;
            data.projects = data.projects.filter(p => String(p.id) !== String(current.id));
            if (String(data.activeProjectId) === String(current.id)) {
                const fallback = data.projects.find(p => !p.archived && !p.system);
                data.activeProjectId = fallback ? fallback.id : null;
            }
            try {
                saveToLocal();
            } catch (error) {
                data.projects = oldProjects;
                data.activeProjectId = oldActiveId;
                return;
            }
            renderProjectsPage();
        });

        if (!project.archived) actionsGroup.append(openBtn, editBtn);
        actionsGroup.append(archiveBtn);
        const canDeleteProject = !project.system
            && String(project.id) !== String(OVERHEAD_PROJECT_ID)
            && !(data.transactions || []).some(t => String(t.projectId) === String(project.id))
            && !(data.shoppingList || []).some(item => String(item.projectId) === String(project.id));
        if (canDeleteProject) actionsGroup.append(deleteBtn);
        actionsTd.append(actionsGroup);
        tr.appendChild(actionsTd);
        listContainer.appendChild(tr);
    }

    // Renderuj aktivne projekte
    activeProjects.forEach(project => {
        renderProjectRow(project, listActive);
    });

    // Renderuj arhivirane projekte
    archivedProjects.forEach(project => {
        renderProjectRow(project, listArchived);
    });
    if (!archivedProjects.length) {
        const row = document.createElement('tr');
        const cell = document.createElement('td');
        cell.colSpan = 8;
        cell.textContent = 'Nema završenih projekata za odabrani filter.';
        row.appendChild(cell);
        listArchived.appendChild(row);
    }

    const currentMonthKey = getCurrentMonthKey();
    const companyExpenses = getCompanyExpenses().filter(matchesCompanyExpenseSearch);
    const currentMonthCompanyExpenses = companyExpenses.filter(expense => String(expense.date || "").slice(0, 7) === currentMonthKey);
    const archivedCompanyExpenses = companyExpenses.filter(expense => String(expense.date || "").slice(0, 7) !== currentMonthKey);
    const showCurrentCompanyExpenses = companyExpenseScopeValue !== "archive";
    const showArchivedCompanyExpenses = companyExpenseScopeValue !== "current";
    const currentMonthLabel = currentMonthKey.slice(5, 7) + "." + currentMonthKey.slice(0, 4);

    function renderCompanyExpenseRow(expense, listContainer) {
        const tr = document.createElement("tr");

        [
            formatDate(expense.date),
            expense.cat || "-",
            expense.desc || "-",
            `${Number(expense.amount || 0).toFixed(2)} KM`
        ].forEach(value => {
            const td = document.createElement("td");
            td.textContent = value;
            tr.appendChild(td);
        });

        const actionsTd = document.createElement("td");

        const editBtn = document.createElement("button");
        editBtn.className = "smallBtn editBtn";
        editBtn.type = "button";
        editBtn.textContent = "Uredi";
        editBtn.addEventListener("click", () => {
            const parsedCategory = parseExpenseCategory(expense.cat, "Materijal");
            document.getElementById("editCompanyExpenseId").value = expense.id;
            document.getElementById("editCompanyExpenseDate").value = String(expense.date || "").slice(0, 10);
            document.getElementById("editCompanyExpenseCategory").value = parsedCategory.main;
            document.getElementById("editCompanyExpenseUtilitySubcategory").value = parsedCategory.sub;
            document.getElementById("editCompanyExpenseDescription").value = expense.desc || "";
            document.getElementById("editCompanyExpenseAmount").value = Number(expense.amount || 0);
            syncExpenseInputGroup({
                categoryInputId: "editCompanyExpenseCategory",
                utilityBlockId: "editCompanyExpenseUtilityBlock",
                utilityInputId: "editCompanyExpenseUtilitySubcategory",
                descriptionInputId: "editCompanyExpenseDescription"
            });
            openEditCompanyExpensePopup();
        });

        const deleteBtn = document.createElement("button");
        deleteBtn.className = "smallBtn delBtn";
        deleteBtn.type = "button";
        deleteBtn.textContent = "Obriši";
        deleteBtn.addEventListener("click", () => {
            expense.deleted = true;
            saveToLocal();
            renderProjectsPage();
            window.dispatchEvent(new CustomEvent("a3z:dataImported"));
        });

        actionsTd.append(editBtn, deleteBtn);
        tr.appendChild(actionsTd);
        listContainer.appendChild(tr);
    }

    if (!showCurrentCompanyExpenses) {
        companyExpensesList.innerHTML = `<tr><td colspan="5" class="table-empty">Tekući mjesec je sakriven filterom.</td></tr>`;
    } else if (currentMonthCompanyExpenses.length === 0) {
        companyExpensesList.innerHTML = `<tr><td colspan="5" class="table-empty">Nema troškova firme za ${currentMonthLabel}.</td></tr>`;
    } else {
        currentMonthCompanyExpenses.forEach(expense => {
            renderCompanyExpenseRow(expense, companyExpensesList);
        });
    }

    if (!showArchivedCompanyExpenses) {
        companyExpensesArchiveList.innerHTML = `<tr><td colspan="5" class="table-empty">Arhiva je sakrivena filterom.</td></tr>`;
    } else if (archivedCompanyExpenses.length === 0) {
        companyExpensesArchiveList.innerHTML = `<tr><td colspan="5" class="table-empty">Nema arhiviranih troškova firme.</td></tr>`;
    } else {
        archivedCompanyExpenses.forEach(expense => {
            renderCompanyExpenseRow(expense, companyExpensesArchiveList);
        });
    }

    const detailsBackdrop = document.getElementById('completedProjectDetailsBackdrop');
    document.getElementById('closeCompletedDetails')?.addEventListener('click',()=>{detailsBackdrop.hidden=true;});
    detailsBackdrop?.addEventListener('click',e=>{if(e.target===detailsBackdrop) detailsBackdrop.hidden=true;});
    // Toggle za završene projekte
    const toggleBtn = document.getElementById("toggleArchivedProjects");
    const archivedContainer = document.getElementById("archivedProjectsContainer");
    const toggleCompanyArchiveBtn = document.getElementById("toggleCompanyExpensesArchive");
    const companyArchiveContainer = document.getElementById("companyExpensesArchiveContainer");

    const completedCount = archivedProjects.length;
    const updateCompletedControls = () => {
        const expanded = archivedContainer.style.display !== "none";
        toggleBtn.textContent = `${expanded ? '− Sakrij' : '+ Prikaži'} završene projekte (${completedCount})`;
        toggleBtn.setAttribute('aria-expanded', String(expanded));
    };
    const toggleCompleted = () => {
        const isHidden = archivedContainer.style.display === "none";
        archivedContainer.style.display = isHidden ? "block" : "none";
        updateCompletedControls();
        if (isHidden && window.matchMedia('(max-width: 768px)').matches) {
            archivedContainer.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
    };
    // Kontrole ostaju dostupne i kada filter trenutno nema završenih projekata.
    toggleBtn.addEventListener("click", toggleCompleted);
    updateCompletedControls();

    if (archivedCompanyExpenses.length === 0) {
        toggleCompanyArchiveBtn.style.display = "none";
    }

    toggleCompanyArchiveBtn?.addEventListener("click", () => {
        const isHidden = companyArchiveContainer.style.display === "none";
        companyArchiveContainer.style.display = isHidden ? "block" : "none";
        toggleCompanyArchiveBtn.textContent = isHidden
            ? "- Sakrij arhivu troškova firme"
            : "+ Prikaži arhivu troškova firme";
    });

    const editProjectTotalEl = document.getElementById("editProjectTotal");
    const editProjectAdvanceEl = document.getElementById("editProjectAdvance");
    const editCompanyExpenseAmountEl = document.getElementById("editCompanyExpenseAmount");
    preventWheelValueChange(editProjectTotalEl);
    preventWheelValueChange(editProjectAdvanceEl);
    preventWheelValueChange(editCompanyExpenseAmountEl);

    document.getElementById("closeEditProjectPopupBtn")?.addEventListener("click", closeEditProjectPopup);
    document.getElementById("cancelEditProjectPopupBtn")?.addEventListener("click", closeEditProjectPopup);
    document.getElementById("closeEditCompanyExpensePopupBtn")?.addEventListener("click", closeEditCompanyExpensePopup);
    document.getElementById("cancelEditCompanyExpensePopupBtn")?.addEventListener("click", closeEditCompanyExpensePopup);

    editProjectPopup?.addEventListener("click", (e) => {
        if (e.target === editProjectPopup) closeEditProjectPopup();
    });

    editCompanyExpensePopup?.addEventListener("click", (e) => {
        if (e.target === editCompanyExpensePopup) closeEditCompanyExpensePopup();
    });

    document.getElementById("editCompanyExpenseCategory").addEventListener("change", () => {
        syncExpenseInputGroup({
            categoryInputId: "editCompanyExpenseCategory",
            utilityBlockId: "editCompanyExpenseUtilityBlock",
            utilityInputId: "editCompanyExpenseUtilitySubcategory",
            descriptionInputId: "editCompanyExpenseDescription"
        });
    });
    document.getElementById("editCompanyExpenseUtilitySubcategory").addEventListener("change", () => {
        syncExpenseInputGroup({
            categoryInputId: "editCompanyExpenseCategory",
            utilityBlockId: "editCompanyExpenseUtilityBlock",
            utilityInputId: "editCompanyExpenseUtilitySubcategory",
            descriptionInputId: "editCompanyExpenseDescription"
        });
    });
    syncExpenseInputGroup({
        categoryInputId: "editCompanyExpenseCategory",
        utilityBlockId: "editCompanyExpenseUtilityBlock",
        utilityInputId: "editCompanyExpenseUtilitySubcategory",
        descriptionInputId: "editCompanyExpenseDescription"
    });

    document.getElementById("quickCompanyExpenseCategory")?.addEventListener("change", () => {
        syncExpenseInputGroup({
            categoryInputId: "quickCompanyExpenseCategory",
            utilityBlockId: "quickCompanyExpenseUtilityBlock",
            utilityInputId: "quickCompanyExpenseUtilitySubcategory",
            descriptionInputId: "quickCompanyExpenseDescription"
        });
    });
    document.getElementById("quickCompanyExpenseUtilitySubcategory")?.addEventListener("change", () => {
        syncExpenseInputGroup({
            categoryInputId: "quickCompanyExpenseCategory",
            utilityBlockId: "quickCompanyExpenseUtilityBlock",
            utilityInputId: "quickCompanyExpenseUtilitySubcategory",
            descriptionInputId: "quickCompanyExpenseDescription"
        });
    });
    syncExpenseInputGroup({
        categoryInputId: "quickCompanyExpenseCategory",
        utilityBlockId: "quickCompanyExpenseUtilityBlock",
        utilityInputId: "quickCompanyExpenseUtilitySubcategory",
        descriptionInputId: "quickCompanyExpenseDescription"
    });

    function updateEditDeadline() {
        const date = deadlineDate(document.getElementById('editProjectStart')?.value, document.getElementById('editProjectProductionDays')?.value);
        document.getElementById('editProjectPlannedEnd').textContent = 'Planirani završetak: ' + (date ? formatDate(date) : 'Nije definisan');
    }
    document.getElementById('editProjectStart')?.addEventListener('input',updateEditDeadline);
    document.getElementById('editProjectProductionDays')?.addEventListener('input',updateEditDeadline);
    document.getElementById("saveProjectChangesBtn").addEventListener("click", () => {
        const id = document.getElementById("editProjectId").value;
        const nameEl = document.getElementById("editProjectName");
        const totalEl = editProjectTotalEl;
        const advanceEl = editProjectAdvanceEl;

        [nameEl, totalEl, advanceEl].forEach(el => el.classList.remove("invalid"));

        const project = data.projects.find(p => p.id === id);
        if (!project) {
            alert("Prvo kliknite Uredi na projektu koji želite izmijeniti.");
            return;
        }

        const name = nameEl.value.trim();
        const total = normalizeMoney(totalEl.value || 0);
        const advance = normalizeMoney(advanceEl.value || 0);

        let isValid = true;
        if (!name) {
            nameEl.classList.add("invalid");
            isValid = false;
        }
        if (!Number.isFinite(total) || total < 0) {
            totalEl.classList.add("invalid");
            isValid = false;
        }
        if (!Number.isFinite(advance) || advance < 0) {
            advanceEl.classList.add("invalid");
            isValid = false;
        }

        if (!isValid) {
            alert("Unesite ispravne podatke projekta.");
            return;
        }

        const newStart = document.getElementById('editProjectStart').value;
        const daysValue = document.getElementById('editProjectProductionDays').value;
        if (!newStart || (daysValue !== '' && (!/^\d+$/.test(daysValue) || Number(daysValue) > 36500))) {
            alert('Unesite ispravan datum početka i rok izrade.'); return;
        }
        project.takeoverDate = newStart;
        project.productionDays = daysValue === '' ? null : Number(daysValue);
        project.name = name;
        project.totalPrice = total;
        project.advance = advance;

        syncAdvanceTransaction(project);

        closeEditProjectPopup();
        saveToLocal();
        renderProjectsPage();
        window.dispatchEvent(new CustomEvent("a3z:dataImported"));
    });

    document.getElementById("saveCompanyExpenseChangesBtn").addEventListener("click", () => {
        const id = document.getElementById("editCompanyExpenseId").value;
        const dateEl = document.getElementById("editCompanyExpenseDate");
        const categoryEl = document.getElementById("editCompanyExpenseCategory");
        const utilityEl = document.getElementById("editCompanyExpenseUtilitySubcategory");
        const descriptionEl = document.getElementById("editCompanyExpenseDescription");
        const amountEl = editCompanyExpenseAmountEl;

        [dateEl, categoryEl, utilityEl, descriptionEl, amountEl].forEach(el => el?.classList.remove("invalid"));

        const expense = data.transactions.find(t => String(t.id) === String(id) && !t.deleted && t.projectId === OVERHEAD_PROJECT_ID);
        if (!expense) {
            alert("Prvo kliknite Uredi na trošku firme koji želite izmijeniti.");
            return;
        }

        const date = dateEl.value;
        const category = getSelectedExpenseCategory(categoryEl.value, utilityEl.value);
        const amount = normalizeMoney(amountEl.value || 0);
        const description = isAutoDescriptionCategory(category)
            ? category
            : descriptionEl.value.trim();

        let isValid = true;
        if (!date) {
            dateEl.classList.add("invalid");
            isValid = false;
        }
        if (!categoryEl.value) {
            categoryEl.classList.add("invalid");
            isValid = false;
        }
        if (categoryEl.value === UTILITIES_CATEGORY && !utilityEl.value) {
            utilityEl.classList.add("invalid");
            isValid = false;
        }
        if (!description) {
            descriptionEl.classList.add("invalid");
            isValid = false;
        }
        if (!Number.isFinite(amount) || amount <= 0) {
            amountEl.classList.add("invalid");
            isValid = false;
        }

        if (!isValid) {
            alert("Unesite ispravne podatke troška firme.");
            return;
        }

        expense.date = date;
        expense.cat = category;
        expense.desc = description;
        expense.amount = amount;

        closeEditCompanyExpensePopup();
        saveToLocal();
        renderProjectsPage();
        window.dispatchEvent(new CustomEvent("a3z:dataImported"));
    });

    document.getElementById("saveQuickCompanyExpenseBtn")?.addEventListener("click", () => {
        const dateEl = quickCompanyExpenseDateEl;
        const categoryEl = quickCompanyExpenseCategoryEl;
        const utilityEl = quickCompanyExpenseUtilitySubcategoryEl;
        const descriptionEl = quickCompanyExpenseDescriptionEl;
        const amountEl = quickCompanyExpenseAmountEl;

        [dateEl, categoryEl, utilityEl, descriptionEl, amountEl].forEach(el => el?.classList.remove("invalid"));

        const date = dateEl?.value || "";
        const category = getSelectedExpenseCategory(categoryEl?.value, utilityEl?.value);
        const amount = normalizeMoney(amountEl?.value || 0);
        const description = isAutoDescriptionCategory(category)
            ? category
            : descriptionEl.value.trim();

        let isValid = true;
        if (!date) {
            dateEl?.classList.add("invalid");
            isValid = false;
        }
        if (!categoryEl?.value) {
            categoryEl?.classList.add("invalid");
            isValid = false;
        }
        if (categoryEl?.value === UTILITIES_CATEGORY && !utilityEl?.value) {
            utilityEl?.classList.add("invalid");
            isValid = false;
        }
        if (!description) {
            descriptionEl?.classList.add("invalid");
            isValid = false;
        }
        if (!Number.isFinite(amount) || amount <= 0) {
            amountEl?.classList.add("invalid");
            isValid = false;
        }

        if (!isValid) {
            alert("Unesite ispravne podatke za brzi unos troška firme.");
            return;
        }

        data.transactions.push({
            id: createId(),
            projectId: OVERHEAD_PROJECT_ID,
            date,
            type: "Trosak",
            desc: description,
            amount,
            cat: category,
            who: "Firma",
            deleted: false
        });

        saveToLocal();
        renderProjectsPage();
        window.dispatchEvent(new CustomEvent("a3z:dataImported"));
    });

    document.getElementById("resetQuickCompanyExpenseBtn")?.addEventListener("click", () => {
        if (quickCompanyExpenseDateEl) quickCompanyExpenseDateEl.value = new Date().toISOString().slice(0, 10);
        if (quickCompanyExpenseCategoryEl) quickCompanyExpenseCategoryEl.value = "Materijal";
        if (quickCompanyExpenseUtilitySubcategoryEl) quickCompanyExpenseUtilitySubcategoryEl.value = "Struja";
        if (quickCompanyExpenseDescriptionEl) quickCompanyExpenseDescriptionEl.value = "";
        if (quickCompanyExpenseAmountEl) quickCompanyExpenseAmountEl.value = "";
        syncExpenseInputGroup({
            categoryInputId: "quickCompanyExpenseCategory",
            utilityBlockId: "quickCompanyExpenseUtilityBlock",
            utilityInputId: "quickCompanyExpenseUtilitySubcategory",
            descriptionInputId: "quickCompanyExpenseDescription"
        });
        quickCompanyExpenseDateEl?.focus();
    });

    const newProjectPanel = document.getElementById("newProjectPanel");
    const projectTakeoverDateInput = document.getElementById("projectTakeoverDateInput");
    if (projectTakeoverDateInput) projectTakeoverDateInput.value = new Date().toISOString().slice(0, 10);
    preventWheelValueChange(document.getElementById("projectTotalInput"));
    preventWheelValueChange(document.getElementById("projectAdvanceInput"));
    const daysInput = document.getElementById('projectProductionDaysInput');
    const updateNewDeadline = () => {
        const due = deadlineDate(projectTakeoverDateInput.value, daysInput.value);
        document.getElementById('projectPlannedEnd').value = due ? formatDate(due) : '';
    };
    projectTakeoverDateInput?.addEventListener('input',updateNewDeadline);
    daysInput?.addEventListener('input',updateNewDeadline);
    const openNewProject = () => {
        newProjectPanel.hidden = false;
        document.getElementById("projectNameInput")?.focus();
    };
    const closeNewProject = () => {
        newProjectPanel.hidden = true;
        document.getElementById("toggleNewProjectBtn")?.focus();
    };
    document.getElementById("toggleNewProjectBtn")?.addEventListener("click", openNewProject);
    document.getElementById("closeNewProjectBtn")?.addEventListener("click", closeNewProject);
    document.getElementById("cancelNewProjectBtn")?.addEventListener("click", closeNewProject);
    newProjectPanel?.addEventListener("click", event => {
        if (event.target === newProjectPanel) closeNewProject();
    });
    newProjectPanel?.addEventListener("keydown", event => {
        if (event.key === "Escape") { event.preventDefault(); closeNewProject(); }
        if (event.key === "Tab") {
            const controls = [...newProjectPanel.querySelectorAll('button, input')].filter(el => !el.disabled);
            const first = controls[0], last = controls[controls.length - 1];
            if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
            else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
        }
    });
    document.getElementById("saveProjectBtn")?.addEventListener("click", () => {
        const nameInput = document.getElementById("projectNameInput");
        const takeoverDateInput = document.getElementById("projectTakeoverDateInput");
        const totalInput = document.getElementById("projectTotalInput");
        const advanceInput = document.getElementById("projectAdvanceInput");
        const name = nameInput.value.trim();
        const takeoverDate = takeoverDateInput.value;
        const totalPrice = normalizeMoney(totalInput.value || 0);
        const advance = normalizeMoney(advanceInput.value || 0);
        [nameInput, takeoverDateInput, totalInput, advanceInput].forEach(el => el.classList.remove("invalid"));
        let valid = true;
        if (!name) { nameInput.classList.add("invalid"); valid = false; }
        if (!takeoverDate) { takeoverDateInput.classList.add("invalid"); valid = false; }
        if (!Number.isFinite(totalPrice) || totalPrice < 0) { totalInput.classList.add("invalid"); valid = false; }
        if (!Number.isFinite(advance) || advance < 0) { advanceInput.classList.add("invalid"); valid = false; }
        if (!valid) { alert("Unesite ispravne podatke projekta."); return; }
        const daysValue = daysInput.value;
        if (daysValue !== '' && (!/^\d+$/.test(daysValue) || Number(daysValue)>36500)) {
            daysInput.classList.add('invalid'); alert('Unesite ispravan broj kalendarskih dana.'); return;
        }
        const project = addProject({ name, totalPrice, advance, takeoverDate });
        project.productionDays = daysValue === '' ? null : Number(daysValue);
        if (advance > 0) {
            data.transactions.push({
                id: Date.now(), projectId: project.id, date: new Date().toISOString().slice(0, 10),
                type: "Prihod", desc: `Predujam - ${project.name}`, amount: advance,
                cat: "-", who: "Firma", source: "advance", deleted: false
            });
        }
        saveToLocal();
        renderProjectsPage();
    });

    document.getElementById("projectsSearchInput")?.addEventListener("input", () => renderProjectsPage());
    document.getElementById("projectsStatusFilter")?.addEventListener("change", () => renderProjectsPage());
    document.getElementById("companyExpenseSearchInput")?.addEventListener("input", () => renderProjectsPage());
    document.getElementById("companyExpenseScopeFilter")?.addEventListener("change", () => renderProjectsPage());

    if (focusedFilterId) {
        const nextFocused = document.getElementById(focusedFilterId);
        if (nextFocused) {
            nextFocused.focus();
            if (typeof nextFocused.setSelectionRange === "function" && focusedSelectionStart !== null && focusedSelectionEnd !== null) {
                nextFocused.setSelectionRange(focusedSelectionStart, focusedSelectionEnd);
            }
        }
    }
}
