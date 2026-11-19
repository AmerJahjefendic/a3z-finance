import { listBackups } from "./backup.js";
import { exportJSON, importJSON, restoreBackup, resetAllData } from "./storage.js";

function backupSummary(raw) {
    const d = JSON.parse(raw);
    if (!d || !Array.isArray(d.projects) || !Array.isArray(d.transactions)) throw new Error('Neispravna kopija');
    const projects = d.projects.filter(p => !p.system);
    const money = value => Number.isFinite(Number(value)) ? Number(value) : 0;
    return {
        projects,
        transactions: d.transactions,
        shopping: Array.isArray(d.shoppingList) ? d.shoppingList : [],
        total: projects.reduce((sum, p) => sum + money(p.totalPrice), 0)
    };
}
const fmt = amount => new Intl.NumberFormat('bs-BA', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(amount) + ' KM';

export function renderImportExportPage() {
    const root = document.getElementById('importExport');
    root.innerHTML = `
        <div class="card">
            <h2>Import / Export podataka</h2>
            <button id="btnExportJson">Export JSON</button>
            <hr>
            <label>Uvezi JSON:</label>
            <input type="file" id="jsonFile" accept=".json">
            <button id="btnImportJson">Import JSON</button>
            <hr>
            <h3>Lokalne sigurnosne kopije</h3>
            <p>Automatski backup svakih 30 minuta uz izmjene: najviše 3 kopije. Prije vraćanja, JSON importa i brisanja: po 1 zaštitna kopija.</p>
            <button id="btnListBackups">Prikaži backupe</button>
            <div id="backupList"></div>
            <hr>
            <h3>Test alati (privremeno)</h3>
            <button id="btnResetAllData" class="delBtn">Obriši sve podatke</button>
        </div>`;

    document.getElementById('btnExportJson').onclick = () => exportJSON();
    document.getElementById('btnImportJson').onclick = () => {
        const file = document.getElementById('jsonFile').files[0];
        if (!file) return alert('Odaberi JSON fajl.');
        importJSON(file);
    };

    async function showBackups() {
        const listRoot = document.getElementById('backupList');
        listRoot.textContent = 'Učitavanje...';
        try {
            const items = await listBackups();
            listRoot.replaceChildren();
            if (!items.length) { listRoot.textContent = 'Nema sačuvanih backupa.'; return; }
            for (const item of items) {
                const card = document.createElement('div');
                card.style.cssText = 'border:1px solid #d0d5dd;border-radius:8px;padding:12px;margin:12px 0;';
                const title = document.createElement('strong');
                title.textContent = `${new Date(item.timestamp).toLocaleString('bs-BA')} — ${item.reason}`;
                card.append(title);
                let summary;
                try { summary = backupSummary(item.raw); }
                catch (err) {
                    const error = document.createElement('p');
                    error.textContent = `Kopija se ne može pregledati: ${err.message}`;
                    card.append(error);
                    listRoot.append(card);
                    continue;
                }
                const brief = document.createElement('p');
                brief.textContent = `Projekti: ${summary.projects.length} | Transakcije: ${summary.transactions.length} | Lista kupovine: ${summary.shopping.length} | Vrijednost projekata: ${fmt(summary.total)}`;
                card.append(brief);
                const preview = document.createElement('button');
                preview.textContent = 'Pregledaj sadržaj';
                const details = document.createElement('div');
                details.hidden = true;
                const names = document.createElement('p');
                names.textContent = 'Projekti: ' + (summary.projects.map(p => `${p.name} (${fmt(Number(p.totalPrice) || 0)})`).join('; ') || 'Nema projekata');
                details.append(names);
                const recent = document.createElement('p');
                recent.textContent = 'Transakcije: ' + (summary.transactions.slice(-10).map(t => `${t.date || ''} ${t.type || ''} ${fmt(Number(t.amount) || 0)}`).join('; ') || 'Nema transakcija');
                details.append(recent);
                preview.onclick = () => { details.hidden = !details.hidden; preview.textContent = details.hidden ? 'Pregledaj sadržaj' : 'Sakrij sadržaj'; };
                const restore = document.createElement('button');
                restore.textContent = 'Vrati ovaj backup';
                restore.onclick = async () => { await restoreBackup(item.id); await showBackups(); };
                card.append(preview, details, restore);
                listRoot.append(card);
            }
        } catch (err) { listRoot.textContent = `Greška pri čitanju backupa: ${err.message}`; }
    }
    document.getElementById('btnListBackups').onclick = showBackups;
    document.getElementById('btnResetAllData').onclick = resetAllData;
}
