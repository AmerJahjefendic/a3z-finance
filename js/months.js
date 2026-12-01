import { data } from "./main.js";
import { exportMonthlyExcel } from "./storage.js";
import { summarizePeriod } from "./periodFinance.js";

function formatDateForDisplay(value) {
    if (!value) return "-";
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value));
    return match ? `${match[3]}.${match[2]}.${match[1]}` : String(value);
}

const formatKM = value => `${new Intl.NumberFormat("bs-BA", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value)} KM`;

const monthsFilterState = {
    year: String(new Date().getFullYear()),
    month: String(new Date().getMonth() + 1).padStart(2, "0")
};

function renderMonthButtons() {
    const months = [
        ["01", "Jan"],
        ["02", "Feb"],
        ["03", "Mar"],
        ["04", "Apr"],
        ["05", "Maj"],
        ["06", "Jun"],
        ["07", "Jul"],
        ["08", "Avg"],
        ["09", "Sep"],
        ["10", "Okt"],
        ["11", "Nov"],
        ["12", "Dec"]
    ];

    return months.map(([monthValue, monthLabel]) => {
        const isActive = monthsFilterState.month === monthValue;
        return `<button type="button" class="calendar-month-btn${isActive ? " active" : ""}" data-month="${monthValue}">${monthLabel}</button>`;
    }).join("");
}

function getMonthLabel(monthKey) {
    const labels = {
        "01": "Januar",
        "02": "Februar",
        "03": "Mart",
        "04": "April",
        "05": "Maj",
        "06": "Juni",
        "07": "Juli",
        "08": "August",
        "09": "Septembar",
        "10": "Oktobar",
        "11": "Novembar",
        "12": "Decembar"
    };
    return labels[monthKey] || monthKey;
}

export function renderMonthsPage() {
    const root = document.getElementById("months");
    const projectMap = new Map(data.projects.map(p => [p.id, p.name]));
    const projectPriceMap = new Map(data.projects.map(p => [p.id, Number(p.totalPrice || 0)]));

    if (!/^\d{4}$/.test(monthsFilterState.year)) {
        monthsFilterState.year = String(new Date().getFullYear());
    }

    if (!/^\d{2}$/.test(monthsFilterState.month)) {
        monthsFilterState.month = String(new Date().getMonth() + 1).padStart(2, "0");
    }

    root.innerHTML = `
        <div class="card">
            <h2 id="monthsTitle">Pregled projekata po kalendaru</h2>

            <div class="calendar-filter-shell">
                <div class="calendar-year-row">
                    <button id="monthsPrevYearBtn" type="button" class="calendar-nav-btn" aria-label="Prethodna godina">‹</button>
                    <button id="monthsYearToggleBtn" type="button" class="calendar-year-btn" data-year="${monthsFilterState.year}" aria-label="Prikaz cijele godine">${monthsFilterState.year}.</button>
                    <button id="monthsNextYearBtn" type="button" class="calendar-nav-btn" aria-label="Sljedeća godina">›</button>
                </div>
                <div id="monthsMonthGrid" class="calendar-month-grid">${renderMonthButtons()}</div>
            </div>

            <p id="monthsPeriodLabel" class="shopping-subtitle" style="margin:0 0 12px 0;"></p>

            <button id="exportMonthExcel" style="margin-top:8px;">Export Excel za period</button>

            <div id="monthSummary" class="period-finance-summary"></div>

            <div id="mTable" style="margin-top:20px;"></div>
        </div>
    `;

    const monthsPrevYearBtn = document.getElementById("monthsPrevYearBtn");
    const monthsNextYearBtn = document.getElementById("monthsNextYearBtn");
    const monthsYearToggleBtn = document.getElementById("monthsYearToggleBtn");
    const monthsMonthGrid = document.getElementById("monthsMonthGrid");

    monthsPrevYearBtn?.addEventListener("click", () => {
        monthsFilterState.year = String(Number(monthsFilterState.year) - 1);
        if (monthsYearToggleBtn) {
            monthsYearToggleBtn.dataset.year = monthsFilterState.year;
            monthsYearToggleBtn.textContent = `${monthsFilterState.year}.`;
        }
        loadPeriodTable();
    });

    monthsNextYearBtn?.addEventListener("click", () => {
        monthsFilterState.year = String(Number(monthsFilterState.year) + 1);
        if (monthsYearToggleBtn) {
            monthsYearToggleBtn.dataset.year = monthsFilterState.year;
            monthsYearToggleBtn.textContent = `${monthsFilterState.year}.`;
        }
        loadPeriodTable();
    });

    monthsYearToggleBtn?.addEventListener("click", () => {
        monthsFilterState.month = "all";
        monthsYearToggleBtn.classList.add("active");
        monthsMonthGrid?.querySelectorAll(".calendar-month-btn").forEach(btn => btn.classList.remove("active"));
        loadPeriodTable();
    });

    monthsMonthGrid?.addEventListener("click", (e) => {
        const monthBtn = e.target.closest(".calendar-month-btn[data-month]");
        if (!monthBtn) return;

        monthsFilterState.month = monthBtn.dataset.month;
        monthsMonthGrid.querySelectorAll(".calendar-month-btn").forEach(btn => btn.classList.remove("active"));
        monthBtn.classList.add("active");
        monthsYearToggleBtn?.classList.remove("active");
        loadPeriodTable();
    });

    document.getElementById("exportMonthExcel").onclick = () => {
        const period = monthsFilterState.month === "all"
            ? monthsFilterState.year
            : `${monthsFilterState.year}-${monthsFilterState.month}`;
        exportMonthlyExcel(period, null);
    };

    loadPeriodTable();

    function loadPeriodTable() {
        const selectedYear = monthsFilterState.year;
        const selectedMonth = monthsFilterState.month;
        const table = document.getElementById("mTable");
        const summary = document.getElementById("monthSummary");
        const periodLabel = document.getElementById("monthsPeriodLabel");

        table.innerHTML = "";

        const period = selectedMonth === "all" ? selectedYear : `${selectedYear}-${selectedMonth}`;
        const { byProject, income: totalIncome, projectExpense: projectExpenseTotal,
            companyExpense: companyExpenseTotal, companyIncome: companyIncomeTotal,
            expense: totalExpense, net: periodNet } =
            summarizePeriod(data.transactions, data.projects, period);

        periodLabel.textContent = selectedMonth === "all"
            ? `Prikaz perioda: cijela ${selectedYear}. godina`
            : `Prikaz perioda: ${getMonthLabel(selectedMonth)} ${selectedYear}.`;

        summary.innerHTML = `
            <div class="period-finance-count">Projekata s transakcijama: <strong>${byProject.size}</strong></div>
            <div class="period-finance-grid">
                <div class="period-finance-stat"><span>Ukupni prihodi</span>&nbsp;<strong>${formatKM(totalIncome)}</strong></div>
                <div class="period-finance-stat"><span>Troškovi projekata</span>&nbsp;<strong>${formatKM(projectExpenseTotal)}</strong></div>
                <div class="period-finance-stat"><span>Troškovi firme</span>&nbsp;<strong>${formatKM(companyExpenseTotal)}</strong></div>
                <div class="period-finance-stat"><span>Ukupni rashodi</span>&nbsp;<strong>${formatKM(totalExpense)}</strong></div>
                <div class="period-finance-stat period-finance-net"><span>Saldo perioda</span>&nbsp;<strong>${formatKM(periodNet)}</strong></div>
            </div>
        `;

        const tableEl = document.createElement("table");
        tableEl.className = "transactionsTable";

        const thead = document.createElement("thead");
        const headRow = document.createElement("tr");
        ["Datum preuzimanja", "Projekat", "Ugovorena cijena", "Prihod u periodu", "Rashod u periodu", "Saldo u periodu"].forEach(label => {
            const th = document.createElement("th");
            th.textContent = label;
            headRow.appendChild(th);
        });
        thead.appendChild(headRow);

        const tbody = document.createElement("tbody");
        [...byProject.entries()]
            .sort((a, b) => {
                const nameA = projectMap.get(a[0]) || "-";
                const nameB = projectMap.get(b[0]) || "-";
                return nameA.localeCompare(nameB);
            })
            .forEach(([projectId, sums]) => {
                const tr = document.createElement("tr");
                const profit = sums.income - sums.expense;

                const cells = [
                    formatDateForDisplay(data.projects.find(p => p.id === projectId)?.takeoverDate),
                    projectMap.get(projectId) || "-",
                    `${formatKM(Number(projectPriceMap.get(projectId) || 0))}`,
                    sums.income > 0 ? `${formatKM(sums.income)}` : "-",
                    sums.expense > 0 ? `${formatKM(sums.expense)}` : "-",
                    `${formatKM(profit)}`
                ];

                cells.forEach(value => {
                    const td = document.createElement("td");
                    td.textContent = value;
                    tr.appendChild(td);
                });

                tbody.appendChild(tr);
            });

        if (companyExpenseTotal !== 0 || companyIncomeTotal !== 0 || byProject.size === 0) {
            const companyRow = document.createElement("tr");
            const companyProfit = companyIncomeTotal - companyExpenseTotal;
            const companyCells = [
                "-",
                "Troškovi firme",
                "-",
                companyIncomeTotal !== 0 ? `${formatKM(companyIncomeTotal)}` : "-",
                companyExpenseTotal > 0 ? `${formatKM(companyExpenseTotal)}` : "-",
                `${formatKM(companyProfit)}`
            ];

            companyCells.forEach(value => {
                const td = document.createElement("td");
                td.textContent = value;
                companyRow.appendChild(td);
            });

            tbody.appendChild(companyRow);
        }

        if (tbody.children.length === 0) {
            table.innerHTML = `<div class="shopping-empty">Nema podataka za odabrani period.</div>`;
            return;
        }

        tableEl.append(thead, tbody);
        table.appendChild(tableEl);
    }
}
