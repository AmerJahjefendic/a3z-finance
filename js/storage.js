import { transactionsForPeriod } from "./periodFinance.js";
import { data, DEFAULT_PROJECT_ID, OVERHEAD_PROJECT_ID } from "./main.js";
import { createId, normalizeMoney } from "./utils.js";
import { createBackup, getBackup, trimAutomaticBackups, trimBackupsForReason } from "./backup.js";

const STORAGE_KEY = "A3Z_finance";
const AUTO_BACKUP_INTERVAL_MS = 30 * 60 * 1000;
let storageLocked = false;
let automaticBackupPending = false;
let automaticBackupTimer = null;
let lastBackedUpContent = null;
export function isStorageLocked() { return storageLocked; }

const UNSAVED_EXPORT_KEY = "A3Z_finance_unsaved_export";
let hasUnsavedExportChanges = localStorage.getItem(UNSAVED_EXPORT_KEY) === "1";

function notifyUnsavedExportChanged() {
    window.dispatchEvent(new CustomEvent("a3z:unsavedExportChanged", {
        detail: { hasUnsavedExportChanges }
    }));
}

export function setUnsavedExportChanges(nextValue) {
    hasUnsavedExportChanges = Boolean(nextValue);

    if (hasUnsavedExportChanges) {
        localStorage.setItem(UNSAVED_EXPORT_KEY, "1");
    } else {
        localStorage.removeItem(UNSAVED_EXPORT_KEY);
    }

    notifyUnsavedExportChanged();
}

export function getUnsavedExportChanges() {
    return hasUnsavedExportChanges;
}

function normalizeTransaction(item) {
    if (!item || typeof item !== "object") return null;

    const amount = Number(item.amount);
    if (!Number.isFinite(amount) || amount <= 0) return null;

    const date = typeof item.date === "string" ? item.date.slice(0, 10) : "";
    const type = item.type === "Trosak" ? "Trosak" : "Prihod";

    const tx = {
        id: item.id ?? createId(),
        projectId: item.projectId,
        date,
        type,
        desc: typeof item.desc === "string" ? item.desc.trim() : "",
        amount,
        cat: type === "Trosak"
            ? (typeof item.cat === "string" && item.cat.trim() ? item.cat : "Ostalo")
            : "-",
        who: "Firma",
        deleted: Boolean(item.deleted)
    };

    if (typeof item.source === "string") tx.source = item.source;

    if (item.edited) tx.edited = true;
    if (Array.isArray(item.correctionHistory)) {
        tx.correctionHistory = item.correctionHistory.filter(h => h && typeof h === 'object' &&
            typeof h.id === 'string' && typeof h.at === 'string' &&
            h.previous && typeof h.previous === 'object' &&
            Number.isFinite(Number(h.previous.amount)) && Number(h.previous.amount) > 0)
            .map(h => ({id:h.id,at:h.at,previous:{
                projectId:h.previous.projectId,date:h.previous.date,type:h.previous.type,
                desc:h.previous.desc,amount:Number(h.previous.amount),cat:h.previous.cat,
                who:h.previous.who,deleted:Boolean(h.previous.deleted)
            }}));
        if (tx.correctionHistory.length) tx.edited = true;
    }
    if (item.editedFrom != null) tx.editedFrom = item.editedFrom;

    return tx;
}

function normalizeShoppingItem(item) {
    if (!item || typeof item !== "object") return null;

    const name = typeof item.name === "string" ? item.name.trim() : "";
    if (!name) return null;

    return {
        id: item.id ?? createId(),
        projectId: item.projectId,
        name,
        quantity: typeof item.quantity === "string" ? item.quantity.trim() : "",
        dimensions: typeof item.dimensions === "string" ? item.dimensions.trim() : "",
        note: typeof item.note === "string" ? item.note.trim() : "",
        status: item.status === "purchased" ? "purchased" : "planned",
        createdAt: item.createdAt || new Date().toISOString(),
        purchasedAt: typeof item.purchasedAt === "string" ? item.purchasedAt : null,
        convertedExpenseId: item.convertedExpenseId ?? null,
        unitPrice: typeof item.unitPrice === "number" && Number.isFinite(item.unitPrice) && item.unitPrice >= 0 ? item.unitPrice : null
    };
}

function normalizeProject(item) {
    if (!item || typeof item !== "object") return null;

    const name = typeof item.name === "string" ? item.name.trim() : "";
    if (!name) return null;

    const fallbackDate = item.createdAt ? String(item.createdAt).slice(0, 10) : new Date().toISOString().slice(0, 10);

    return {
        id: item.id ?? createId(),
        name,
        takeoverDate: typeof item.takeoverDate === "string" && item.takeoverDate
            ? item.takeoverDate.slice(0, 10)
            : fallbackDate,
        totalPrice: Math.max(0, normalizeMoney(item.totalPrice)),
        advance: Math.max(0, normalizeMoney(item.advance)),
        // Preserve the agreed production deadline through JSON import and Cloud restore.
        // null means no deadline (including legacy projects).
        productionDays: item.productionDays != null && item.productionDays !== "" &&
            Number.isSafeInteger(Number(item.productionDays)) && Number(item.productionDays) > 0
            ? Number(item.productionDays) : null,
        archived: Boolean(item.archived),
        completedAt: typeof item.completedAt === "string" && /^\d{4}-\d{2}-\d{2}$/.test(item.completedAt) ? item.completedAt : null,
        system: Boolean(item.system),
        createdAt: item.createdAt || new Date().toISOString()
    };
}

function ensureSystemProjects(projects) {
    const normalized = [...projects];

    if (!normalized.some(p => p.id === DEFAULT_PROJECT_ID)) {
        normalized.push({
            id: DEFAULT_PROJECT_ID,
            name: "Opšti projekat",
            takeoverDate: new Date().toISOString().slice(0, 10),
            totalPrice: 0,
            advance: 0,
            archived: false,
            system: false,
            createdAt: new Date().toISOString()
        });
    }

    if (!normalized.some(p => p.id === OVERHEAD_PROJECT_ID)) {
        normalized.push({
            id: OVERHEAD_PROJECT_ID,
            name: "Fiksni troškovi firme",
            takeoverDate: new Date().toISOString().slice(0, 10),
            totalPrice: 0,
            advance: 0,
            archived: false,
            system: true,
            createdAt: new Date().toISOString()
        });
    }

    return normalized.map(p => ({
        ...p,
        system: p.id === OVERHEAD_PROJECT_ID ? true : Boolean(p.system)
    }));
}

function parseFinanceData(rawText) {
    const parsed = JSON.parse(rawText);
    if (!parsed || typeof parsed !== "object") {
        throw new Error("Neispravan format JSON podataka.");
    }

    const rawProjects = Array.isArray(parsed.projects) ? parsed.projects : [];
    let projects = rawProjects
        .map(normalizeProject)
        .filter(Boolean);

    if (projects.length === 0) {
        projects = [{
            id: DEFAULT_PROJECT_ID,
            name: "Opšti projekat",
            totalPrice: 0,
            advance: 0,
            archived: false,
            system: false,
            createdAt: new Date().toISOString()
        }];
    }

    projects = ensureSystemProjects(projects);

    const projectIds = new Set(projects.map(p => p.id));
    const fallbackProject = projects.find(p => !p.archived && !p.system)
        || projects.find(p => !p.archived)
        || projects[0];
    const fallbackProjectId = fallbackProject.id;

    const rawTransactions = Array.isArray(parsed.transactions) ? parsed.transactions : [];
    const transactions = rawTransactions
        .map(normalizeTransaction)
        .filter(Boolean)
        .map(t => ({
            ...t,
            projectId: projectIds.has(t.projectId) ? t.projectId : fallbackProjectId
        }));

    const rawShoppingList = Array.isArray(parsed.shoppingList) ? parsed.shoppingList : [];
    const shoppingList = rawShoppingList
        .map(normalizeShoppingItem)
        .filter(Boolean)
        .map(item => ({
            ...item,
            projectId: projectIds.has(item.projectId) ? item.projectId : fallbackProjectId
        }))
        .filter(item => item.projectId !== OVERHEAD_PROJECT_ID);

    const parsedActiveProject = projects.find(
        p => p.id === parsed.activeProjectId && !p.archived && !p.system
    );
    const activeProjectId = parsedActiveProject ? parsedActiveProject.id : fallbackProjectId;

    return { projects, activeProjectId, transactions, shoppingList };
}

// Reject impossible calendar dates instead of silently normalizing them.
function isValidCalendarDate(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const [year, month, day] = value.split('-').map(Number);
    if (year < 1 || month < 1 || month > 12 || day < 1) return false;
    const daysInMonth = [31, (year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)) ? 29 : 28,
        31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    return day <= daysInMonth[month - 1];
}

// Validate before normalization, which can otherwise discard malformed financial records.
function validateImport(raw) {
    const input = JSON.parse(raw);
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('JSON mora biti objekat.');
    for (const key of ['projects', 'transactions']) {
        if (!Array.isArray(input[key])) throw new Error(`Nedostaje lista ${key}.`);
    }
    if (input.shoppingList !== undefined && !Array.isArray(input.shoppingList)) throw new Error('Neispravna lista kupovine.');
    const checkIds = (items, kind) => {
        const ids = new Set();
        items.forEach((item, i) => {
            if (!item || typeof item !== 'object' || Array.isArray(item) ||
                !['string', 'number'].includes(typeof item.id) || String(item.id).trim() === '') {
                throw new Error(`${kind} ${i + 1}: nedostaje ID.`);
            }
            const id = String(item.id);
            if (ids.has(id)) throw new Error(`${kind}: dupli ID ${id}.`);
            ids.add(id);
        });
    };
    checkIds(input.projects, 'Projekat');
    checkIds(input.transactions, 'Transakcija');
    checkIds(input.shoppingList || [], 'Stavka kupovine');
    const ids = new Set(input.projects.map(p => String(p.id)));
    input.projects.forEach((p, i) => {
        if (typeof p.name !== 'string' || !p.name.trim()) throw new Error(`Projekat ${i + 1}: neispravan naziv.`);
        for (const key of ['totalPrice', 'advance']) {
            // Empty/missing values remain compatible with older backups, but
            // malformed non-empty amounts must never be silently turned into 0.
            if (p[key] != null && p[key] !== '' &&
                (typeof p[key] === 'boolean' || !Number.isFinite(Number(p[key])) || Number(p[key]) < 0)) {
                throw new Error(`Projekat ${i + 1}: neispravan iznos (${key}).`);
            }
        }
        for (const key of ['takeoverDate', 'completedAt']) {
            if (p[key] != null && p[key] !== '' && !isValidCalendarDate(p[key])) {
                throw new Error(`Projekat ${i + 1}: neispravan datum (${key}).`);
            }
        }
        if (p.productionDays != null && p.productionDays !== '' &&
            (!Number.isSafeInteger(Number(p.productionDays)) || Number(p.productionDays) <= 0)) {
            throw new Error(`Projekat ${i + 1}: neispravan rok izrade.`);
        }
    });
    input.transactions.forEach((t, i) => {
        if (!ids.has(String(t.projectId))) throw new Error(`Transakcija ${i + 1}: nepoznat projekat.`);
        if (!Number.isFinite(Number(t.amount)) || Number(t.amount) <= 0 ||
            !['Prihod', 'Trosak'].includes(t.type) ||
            !isValidCalendarDate(t.date)) {
            throw new Error(`Transakcija ${i + 1}: neispravan iznos, tip ili datum.`);
        }
    });
    (input.shoppingList || []).forEach((item, i) => {
        if (!ids.has(String(item.projectId)) || typeof item.name !== 'string' || !item.name.trim()) {
            throw new Error(`Stavka kupovine ${i + 1}: neispravni podaci.`);
        }
        if (item.unitPrice != null &&
            (typeof item.unitPrice !== 'number' || !Number.isFinite(item.unitPrice) || item.unitPrice < 0)) {
            throw new Error(`Stavka kupovine ${i + 1}: neispravna cijena po komadu.`);
        }
        if (item.status != null && !['planned', 'purchased'].includes(item.status)) {
            throw new Error(`Stavka kupovine ${i + 1}: neispravan status.`);
        }
        if (item.convertedExpenseId != null &&
            !input.transactions.some(t => String(t.id) === String(item.convertedExpenseId) &&
                String(t.projectId) === String(item.projectId) && t.type === 'Trosak')) {
            throw new Error(`Stavka kupovine ${i + 1}: povezani trosak ne postoji u istom projektu.`);
        }
    });
    return parseFinanceData(raw);
}

export function initStorage() {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (!saved) return;
    try {
        Object.assign(data, validateImport(saved));
    } catch (err) {
        storageLocked = true;
        console.error('Lokalni podaci nisu sigurno učitani:', err);
        alert('ZAŠTITA PODATAKA: Spremanje je blokirano zbog neispravnih lokalnih podataka. Ne brišite podatke preglednika.\n\n' + err.message);
    }
}

// One periodic scheduler; changes are saved locally immediately, snapshots every 30 minutes.
// A snapshot is made only when the persisted state differs from the last snapshot/baseline.
export function startAutomaticBackupTimer() {
    if (automaticBackupTimer !== null || storageLocked) return;
    lastBackedUpContent = localStorage.getItem(STORAGE_KEY);

    automaticBackupTimer = window.setInterval(async () => {
        if (storageLocked || automaticBackupPending) return;
        const current = localStorage.getItem(STORAGE_KEY);
        if (!current || current === lastBackedUpContent) return;

        automaticBackupPending = true;
        try {
            validateImport(current);
            await createBackup(current, 'Automatski backup');
            // Once persisted, do not duplicate this snapshot if rotation fails.
            lastBackedUpContent = current;
            await trimAutomaticBackups(3);
            console.info('A3Z: Automatski backup sačuvan.');
        } catch (err) {
            console.error('A3Z: Automatski backup nije uspio:', err);
            alert('Automatski backup nije uspio. Napravite ručni JSON izvoz. ' + err.message);
        } finally {
            automaticBackupPending = false;
        }
    }, AUTO_BACKUP_INTERVAL_MS);
}

export function saveToLocal() {
    if (storageLocked) throw new Error('Spremanje je blokirano zbog neispravnih lokalnih podataka.');
    const next = JSON.stringify(data);
    try {
        localStorage.setItem(STORAGE_KEY, next);
        setUnsavedExportChanges(true);
    } catch (err) {
        alert('KRITIČNO: Lokalno spremanje nije uspjelo. Nemojte zatvarati aplikaciju. ' + err.message);
        throw err;
    }
}

async function replaceSafely(next, reason) {
    const previous = localStorage.getItem(STORAGE_KEY);
    if (previous) await createBackup(previous, reason);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    Object.assign(data, next);
    storageLocked = false;
    setUnsavedExportChanges(true);
    window.dispatchEvent(new CustomEvent('a3z:dataImported'));
    // Rotation must not make a successful replacement appear to have failed.
    if (previous) trimBackupsForReason(reason).catch(err => console.warn('Rotacija backupa nije uspjela:', err));
}

// =====================
//  FILE SYSTEM ACCESS API
// =====================
let fileHandle = null;

// RESET HANDLE (korisnik može izabrati novi folder)
export function resetFileHandle() {
    fileHandle = null;
}

// =====================
// EXPORT JSON (SAVE AS)
// =====================
export async function exportJSON(jsonData = data) {
    // Snapshot is captured before the asynchronous file picker opens. Edits made
    // while the dialog is open must remain marked as not yet exported.
    const snapshot = JSON.stringify(jsonData, null, 2);
    const markExportedIfCurrent = () => {
        if (JSON.stringify(data, null, 2) === snapshot) setUnsavedExportChanges(false);
    };
    try {
        if (!window.showSaveFilePicker) {
            const blob = new Blob([snapshot], { type: "application/json" });
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = "A3Z_finance.json";
            document.body.appendChild(a);
            a.click();
            a.remove();
            // A browser download cannot be verified as persisted on disk.
            // Keep the reminder active instead of incorrectly marking it saved.
            setTimeout(() => URL.revokeObjectURL(url), 60000);
            return;
        }
        if (!fileHandle) {
            fileHandle = await window.showSaveFilePicker({
                suggestedName: "A3Z_finance.json",
                types: [{
                    description: "JSON File",
                    accept: { "application/json": [".json"] }
                }]
            });
        }
        const writable = await fileHandle.createWritable();
        await writable.write(snapshot);
        await writable.close();
        markExportedIfCurrent();
        alert("JSON uspješno sačuvan!");
    } catch (err) {
        if (err?.name === 'AbortError') return; // User cancelled the file picker.
        console.error(err);
        alert("Greška pri snimanju JSON fajla: " + (err?.message || 'Nepoznata greška'));
    }
}

// =====================
// IMPORT / RESTORE / RESET
// =====================
export async function importJSON(file) {
    try {
        const next = validateImport(await file.text());
        const current = localStorage.getItem(STORAGE_KEY);
        if (current && JSON.stringify(next) === JSON.stringify(data)) {
            alert('Podaci su već isti kao lokalni.');
            return;
        }
        if (!confirm(`Uvoz zamjenjuje SVE lokalne podatke.\nLokalno: ${data.projects.length} projekata, ${data.transactions.length} transakcija.\nDatoteka: ${next.projects.length} projekata, ${next.transactions.length} transakcija.\n\nPrije zamjene čuva se lokalni backup. Nastaviti?`)) return;
        await replaceSafely(next, 'Prije JSON importa');
        alert('JSON učitan. Prethodno stanje je sačuvano u lokalnom backupu.');
    } catch (err) {
        console.error(err);
        alert('Import nije izvršen: ' + err.message);
    }
}

export async function restoreBackup(id) {
    try {
        const snapshot = await getBackup(id);
        if (!snapshot) throw new Error('Backup nije pronađen.');
        const next = validateImport(snapshot.raw);
        const names = next.projects.filter(p => !p.system).map(p => p.name).slice(0, 12).join(', ');
        const description = `${new Date(snapshot.timestamp).toLocaleString()} — ${snapshot.reason}\nProjekti: ${next.projects.length}, transakcije: ${next.transactions.length}\n${names}`;
        if (!confirm(`VRATITI OVU KOPIJU?\n\n${description}\n\nSvi trenutni lokalni podaci bit će zamijenjeni. Prije zamjene pravimo zaštitni backup. Nastaviti?`)) return;
        await replaceSafely(next, 'Prije vraćanja backupa');
        alert('Backup je vraćen.');
    } catch (err) {
        console.error(err);
        alert('Oporavak nije izvršen: ' + err.message);
    }
}

export async function resetAllData() {
    if (storageLocked) { alert('Brisanje je blokirano zbog neispravnih podataka.'); return; }
    if (!confirm('Obrisati SVE lokalne podatke? Prije brisanja pravi se backup.')) return;
    try {
        const previous = localStorage.getItem(STORAGE_KEY);
        if (previous) await createBackup(previous, 'Prije brisanja svih podataka');
        localStorage.removeItem(STORAGE_KEY);
        if (previous) await trimBackupsForReason('Prije brisanja svih podataka').catch(err => console.warn('Rotacija backupa nije uspjela:', err));
        setUnsavedExportChanges(true);
        location.reload();
    } catch (err) { alert('Brisanje zaustavljeno: ' + err.message); }
}

// =====================
// EXPORT EXCEL — cijeli sistem
// =====================
export function exportExcel() {
    const projectMap = new Map(data.projects.map(p => [p.id, p.name]));
    const rows = [
        ["Projekat", "Datum", "Opis", "Kategorija", "Iznos", "Tip", "Obrisano"]
    ];

    data.transactions.forEach(t => {
        rows.push([
            projectMap.get(t.projectId) || "-",
            t.date,
            t.desc,
            t.cat,
            t.amount,
            t.type,
            t.deleted ? "DA" : "NE"
        ]);
    });

    const ws = XLSX.utils.aoa_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Transakcije");

    XLSX.writeFile(wb, "A3Z_finansije.xlsx");
}

// =====================
// EXPORT EXCEL — pojedinačni mjesec
// =====================
export function exportMonthlyExcel(period, projectId = null) {
    // xlsx-js-style se ucitava lokalno iz vendor/ (radi i offline).
    if (!window.XLSX || !window.XLSX.utils) {
        alert('Excel biblioteka nije dostupna. Provjeri vendor/xlsx.bundle.js.');
        return;
    }
    const selected = transactionsForPeriod(data.transactions, period, projectId);
    const projectMap = new Map(data.projects.map(p => [p.id, p.name]));
    const wb = XLSX.utils.book_new();
    const NAVY = '1E3656', BLUE = '3265C9', LIGHT = 'EAF1FB';
    const GREEN = '16734B', RED = 'B8323B', WHITE = 'FFFFFF';
    const moneyFmt = '#,##0.00 "KM"';
    const income = list => list.filter(t => t.type === 'Prihod').reduce((s, t) => s + (Number(t.amount) || 0), 0);
    const expense = list => list.filter(t => t.type === 'Trosak').reduce((s, t) => s + (Number(t.amount) || 0), 0);
    const style = (bg, fg = NAVY, bold = false, size = 11) => ({
        fill: { fgColor: { rgb: bg } },
        font: { name: 'Aptos', sz: size, bold, color: { rgb: fg } },
        alignment: { vertical: 'center', wrapText: false },
        border: { bottom: { style: 'hair', color: { rgb: 'D9E3F0' } } }
    });
    const addSheet = (name, rows, widths, options = {}) => {
        const ws = XLSX.utils.aoa_to_sheet(rows);
        const headerRow = options.headerRow ?? 0;
        const totalRows = new Set(options.totalRows || []);
        const moneyCols = new Set(options.moneyCols || []);
        ws['!cols'] = widths.map(wch => ({ wch }));
        ws['!rows'] = rows.map((_, r) => ({ hpt: r === 0 && options.overview ? 32 : r === headerRow ? 27 : 22 }));
        if (options.filter && rows.length > headerRow + 1) {
            const last = options.filterEndRow ?? rows.length - 1;
            ws['!autofilter'] = { ref: `A${headerRow + 1}:${XLSX.utils.encode_col(widths.length - 1)}${last + 1}` };
        }
        for (let r = 0; r < rows.length; r++) {
            for (let c = 0; c < widths.length; c++) {
                const cell = ws[XLSX.utils.encode_cell({ r, c })];
                if (!cell) continue;
                const isHeader = r === headerRow || (options.overview && r === 0);
                const isTotal = totalRows.has(r);
                const bg = isHeader ? NAVY : isTotal ? LIGHT : r % 2 ? 'F3F7FC' : WHITE;
                let fg = isHeader ? WHITE : NAVY;
                if (!isHeader && cell.t === 'n' && moneyCols.has(c)) {
                    cell.z = moneyFmt;
                    fg = cell.v < 0 ? RED : GREEN;
                }
                if (!isHeader && options.typeCol !== undefined && c === options.typeCol) {
                    fg = cell.v === 'Prihod' ? GREEN : cell.v === 'Trosak' ? RED : NAVY;
                }
                cell.s = style(bg, fg, isHeader || isTotal || (options.overview && c === 0), isHeader ? 12 : 11);
                if (cell.t === 'n') cell.s.alignment = { horizontal: 'right', vertical: 'center' };
            }
        }
        XLSX.utils.book_append_sheet(wb, ws, name);
    };
    const overview = [['A3Z FINANCE — FINANSIJSKI IZVJEŠTAJ'], ['Period', period], ['Broj transakcija', selected.length],
        ['Prihodi (KM)', income(selected)], ['Rashodi (KM)', expense(selected)], ['Saldo (KM)', income(selected) - expense(selected)],
        [], ['Mjesec', 'Prihodi (KM)', 'Rashodi (KM)', 'Saldo (KM)', 'Transakcija']];
    const months = period.length === 4 ? Array.from({ length: 12 }, (_, i) => `${period}-${String(i + 1).padStart(2, '0')}`) : [period];
    for (const month of months) {
        const list = selected.filter(t => t.date.slice(0, 7) === month);
        overview.push([month, income(list), expense(list), income(list) - expense(list), list.length]);
    }
    addSheet('Pregled', overview, [37, 22, 22, 22, 18], { overview: true, headerRow: 7, moneyCols: [1,2,3], totalRows: [3,4,5] });
    // Broj transakcija prikazujemo kao cijeli broj, bez valute
    const pregledSheet = wb.Sheets['Pregled'];
    pregledSheet['B3'].z = '0';
    const headers = ['Projekat', 'Datum', 'Opis', 'Kategorija', 'Iznos (KM)', 'Tip'];
    const sorted = [...selected].sort((a, b) => String(a.date).localeCompare(String(b.date)));
    const txRows = list => list.map(t => [projectMap.get(t.projectId) || (t.projectId === 'company-overhead' ? 'Fiksni troškovi firme' : '-'),
        t.date, t.desc || '', t.cat || '', Number(t.amount) || 0, t.type]);
    const widths = [37, 16, 47, 28, 20, 16];
    addSheet('Transakcije', [headers, ...txRows(sorted)], widths, { filter: true, moneyCols: [4], typeCol: 5 });
    const grouped = new Map();
    for (const t of selected) {
        const id = String(t.projectId || 'bez-projekta');
        if (!grouped.has(id)) grouped.set(id, []);
        grouped.get(id).push(t);
    }
    const used = new Set(['Pregled', 'Transakcije']);
    for (const [id, list] of [...grouped].sort((a, b) => (projectMap.get(a[0]) || a[0]).localeCompare(projectMap.get(b[0]) || b[0]))) {
        const title = id === 'company-overhead' ? 'Fiksni troškovi firme' : projectMap.get(id) || 'Nepoznat projekat';
        let sheetName = title.replace(/[\\/?*\[\]:]/g, ' ').trim().slice(0, 31) || 'Projekat';
        const base = sheetName; let suffix = 2;
        while (used.has(sheetName)) { const ending = ` (${suffix++})`; sheetName = base.slice(0, 31 - ending.length) + ending; }
        used.add(sheetName);
        const projectRows = [headers, ...txRows([...list].sort((a, b) => String(a.date).localeCompare(String(b.date))))];
        const end = projectRows.length - 1;
        projectRows.push(['UKUPNO', '', '', 'Prihodi', income(list), '']);
        projectRows.push(['', '', '', 'Rashodi', expense(list), '']);
        projectRows.push(['', '', '', 'Saldo', income(list) - expense(list), '']);
        addSheet(sheetName, projectRows, widths, { filter: true, filterEndRow: end, moneyCols: [4], typeCol: 5,
            totalRows: [end + 1, end + 2, end + 3] });
    }
    XLSX.writeFile(wb, `A3Z_finansije_${period}.xlsx`);
}

// Cloud download: ista stroga provjera kao kod JSON importa, bez tihog odbacivanja zapisa.
export function validateCloudPayload(payload) {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload) ||
        !Array.isArray(payload.projects) || !Array.isArray(payload.transactions) ||
        !Array.isArray(payload.shoppingList)) throw new Error('Neispravan format cloud podataka.');
    return validateImport(JSON.stringify(payload));
}

export async function replaceLocalFromCloud(payload) {
    if (storageLocked) throw new Error('Lokalno spremanje je blokirano.');
    const next = validateCloudPayload(payload);
    // replaceSafely prvo čuva lokalno stanje u IndexedDB; ako ne uspije, nema zamjene.
    await replaceSafely(next, 'Prije preuzimanja iz clouda');
}
