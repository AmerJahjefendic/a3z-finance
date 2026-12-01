import { recalc } from "./calc.js";
import { renderTransactionForm, renderTransactionList } from "./ui.js";
import { data, getActiveProject, setActiveProject } from "./main.js";
import { saveToLocal } from "./storage.js";
import { createId, normalizeMoney } from "./utils.js";
import { preventWheelValueChange, syncExpenseInputGroup } from "./formHelpers.js";
import {
    getSelectedExpenseCategory,
    isAutoDescriptionCategory,
    UTILITIES_CATEGORY
} from "./expenseCategories.js";

// Escape untrusted values before inserting them into HTML templates.
// This changes presentation only; stored values remain untouched.
function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, char => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[char]);
}

function todayValue() {
    return new Date().toISOString().slice(0, 10);
}

function resetHomeCompanyExpenseForm() {
    const dateEl = document.getElementById("homeCompanyExpenseDate");
    const categoryEl = document.getElementById("homeCompanyExpenseCategory");
    const utilityEl = document.getElementById("homeCompanyExpenseUtilitySubcategory");
    const descriptionEl = document.getElementById("homeCompanyExpenseDescription");
    const amountEl = document.getElementById("homeCompanyExpenseAmount");

    if (dateEl) dateEl.value = todayValue();
    if (categoryEl) categoryEl.value = "Materijal";
    if (utilityEl) utilityEl.value = "Struja";
    if (descriptionEl) descriptionEl.value = "";
    if (amountEl) amountEl.value = "";

    syncExpenseInputGroup({
        categoryInputId: "homeCompanyExpenseCategory",
        utilityBlockId: "homeCompanyExpenseUtilityBlock",
        utilityInputId: "homeCompanyExpenseUtilitySubcategory",
        descriptionInputId: "homeCompanyExpenseDescription"
    });
}

function saveHomeCompanyExpense() {
    const dateEl = document.getElementById("homeCompanyExpenseDate");
    const categoryEl = document.getElementById("homeCompanyExpenseCategory");
    const utilityEl = document.getElementById("homeCompanyExpenseUtilitySubcategory");
    const descriptionEl = document.getElementById("homeCompanyExpenseDescription");
    const amountEl = document.getElementById("homeCompanyExpenseAmount");

    [dateEl, categoryEl, utilityEl, descriptionEl, amountEl].forEach(el => el?.classList.remove("invalid"));

    const date = dateEl?.value || "";
    const category = getSelectedExpenseCategory(categoryEl?.value, utilityEl?.value);
    const amount = normalizeMoney(amountEl?.value || 0);
    const description = isAutoDescriptionCategory(category)
        ? category
        : descriptionEl?.value.trim() || "";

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
        alert("Unesite ispravne podatke troška firme.");
        return;
    }

    data.transactions.push({
        id: createId(),
        projectId: "company-overhead",
        date,
        type: "Trosak",
        desc: description,
        amount,
        cat: category,
        who: "Firma",
        deleted: false
    });

    saveToLocal();
    renderHome();
    window.dispatchEvent(new CustomEvent("a3z:dataImported"));
}

function setTransactionPopupTab(tabName) {
    const transactionButton = document.getElementById("transactionPopupTabTransaction");
    const companyButton = document.getElementById("transactionPopupTabCompany");
    const transactionPanel = document.getElementById("transactionPopupTransactionPanel");
    const companyPanel = document.getElementById("transactionPopupCompanyPanel");

    if (!transactionButton || !companyButton || !transactionPanel || !companyPanel) return;

    const showCompany = tabName === "company";

    transactionButton.classList.toggle("active", !showCompany);
    companyButton.classList.toggle("active", showCompany);
    transactionButton.setAttribute("aria-selected", String(!showCompany));
    companyButton.setAttribute("aria-selected", String(showCompany));
    transactionPanel.style.display = showCompany ? "none" : "block";
    companyPanel.style.display = showCompany ? "block" : "none";

    if (showCompany) {
        resetHomeCompanyExpenseForm();
        document.getElementById("homeCompanyExpenseDate")?.focus();
    }
}

window.a3zSetTransactionPopupTab = setTransactionPopupTab;

// Jedinična cijena je opciona. Količina je slobodan tekst (npr. "4 ploče").
function shoppingQuantityNumber(value) {
    if (!String(value || "").trim()) return 1;
    const match = String(value).trim().match(/^(\d+(?:[.,]\d+)?)(?=\s|[a-zA-ZčćžšđČĆŽŠĐ]|$)/);
    if (!match) return null;
    const n = Number(match[1].replace(",", "."));
    return Number.isFinite(n) && n > 0 ? n : null;
}

function shoppingUnitPrice(value) {
    const raw = String(value ?? "").trim();
    if (!raw) return null;
    if (!/^\d+(?:[.,]\d{1,2})?$/.test(raw)) return NaN;
    const n = Number(raw.replace(",", "."));
    return Number.isFinite(n) && n >= 0 ? n : NaN;
}

function syncShoppingExpense(item) {
    const existing = item.convertedExpenseId
        ? data.transactions.find(tx => String(tx.id) === String(item.convertedExpenseId) && !tx.deleted)
        : null;
    const shouldHaveExpense = item.status === "purchased" && item.unitPrice != null;
    let amount = null;
    if (shouldHaveExpense) {
        const qty = shoppingQuantityNumber(item.quantity);
        if (qty == null) {
            alert("Za automatski trošak količina mora početi brojem (npr. 4 ploče). Ispravite količinu ili ostavite cijenu praznu.");
            return false;
        }
        amount = normalizeMoney(qty * item.unitPrice);
    }

    // Isti princip historije kao kod ručnog uređivanja transakcija:
    // stara verzija ostaje arhivirana, a nova dobija novi ID.
    if (!shouldHaveExpense || amount <= 0) {
        if (existing && existing.source === "shopping-list") {
            existing.deleted = true;
            existing.edited = true;
        }
        item.convertedExpenseId = null;
        return true;
    }

    const next = {
        projectId: item.projectId,
        type: "Trosak",
        cat: "Materijal",
        who: "Firma",
        deleted: false,
        source: "shopping-list",
        date: (item.purchasedAt || new Date().toISOString()).slice(0, 10),
        desc: `${item.name} (${item.quantity || "1 kom"} × ${item.unitPrice.toFixed(2)} KM)`,
        amount
    };
    if (existing && existing.source === "shopping-list" &&
        existing.projectId === next.projectId && existing.date === next.date &&
        existing.desc === next.desc && Number(existing.amount) === next.amount &&
        existing.cat === next.cat && existing.who === next.who) return true;

    if (existing && existing.source === "shopping-list") {
        existing.deleted = true;
        existing.edited = true;
    }
    const expense = { ...next, id: createId() };
    if (existing && existing.source === "shopping-list") expense.editedFrom = existing.id;
    data.transactions.push(expense);
    item.convertedExpenseId = expense.id;
    return true;
}

function getActiveProjectShoppingItems() {
    return (data.shoppingList || [])
        .filter(item => item.projectId === data.activeProjectId)
        .sort((a, b) => {
            if (a.status !== b.status) return a.status === "planned" ? -1 : 1;
            return String(b.createdAt || "").localeCompare(String(a.createdAt || ""));
        });
}

function getShoppingSummary(items) {
    const total = items.length;
    const purchased = items.filter(item => item.status === "purchased").length;
    const planned = total - purchased;

    return { total, purchased, planned };
}

function resetShoppingItemForm() {
    const idEl = document.getElementById("shoppingItemId");
    const nameEl = document.getElementById("shoppingItemName");
    const quantityEl = document.getElementById("shoppingItemQuantity");
    const dimensionsEl = document.getElementById("shoppingItemDimensions");
    const noteEl = document.getElementById("shoppingItemNote");
    const priceEl = document.getElementById("shoppingItemUnitPrice");
    const submitEl = document.getElementById("saveShoppingItemBtn");
    const titleEl = document.getElementById("shoppingFormTitle");

    if (idEl) idEl.value = "";
    if (nameEl) nameEl.value = "";
    if (quantityEl) quantityEl.value = "";
    if (dimensionsEl) dimensionsEl.value = "";
    if (noteEl) noteEl.value = "";
    if (priceEl) priceEl.value = "";
    if (submitEl) submitEl.textContent = "Dodaj stavku";
    if (titleEl) titleEl.textContent = "Dodaj stavku";
}

function fillShoppingItemForm(item) {
    const idEl = document.getElementById("shoppingItemId");
    const nameEl = document.getElementById("shoppingItemName");
    const quantityEl = document.getElementById("shoppingItemQuantity");
    const dimensionsEl = document.getElementById("shoppingItemDimensions");
    const noteEl = document.getElementById("shoppingItemNote");
    const priceEl = document.getElementById("shoppingItemUnitPrice");
    const submitEl = document.getElementById("saveShoppingItemBtn");
    const titleEl = document.getElementById("shoppingFormTitle");

    if (idEl) idEl.value = item.id;
    if (nameEl) nameEl.value = item.name || "";
    if (quantityEl) quantityEl.value = item.quantity || "";
    if (dimensionsEl) dimensionsEl.value = item.dimensions || "";
    if (noteEl) noteEl.value = item.note || "";
    if (priceEl) priceEl.value = item.unitPrice == null ? "" : item.unitPrice;
    if (submitEl) submitEl.textContent = "Spremi stavku";
    if (titleEl) titleEl.textContent = "Uredi stavku";
}

function renderShoppingListSection() {
    const activeProject = getActiveProject();
    const deadlineEl = document.getElementById('homeDeadlineStatus');
    if (deadlineEl && activeProject) {
        const start = activeProject.takeoverDate;
        const duration = activeProject.productionDays;
        if (/^\d{4}-\d{2}-\d{2}$/.test(start || '') && duration !== null && duration !== undefined && duration !== '' && Number.isInteger(Number(duration)) && Number(duration)>=0) {
            const due = new Date(`${start}T12:00:00`); due.setDate(due.getDate()+Number(duration));
            const today = new Date(); today.setHours(12,0,0,0);
            const left = Math.round((due-today)/86400000);
            const end = `${String(due.getDate()).padStart(2,'0')}.${String(due.getMonth()+1).padStart(2,'0')}.${due.getFullYear()}.`;
            deadlineEl.textContent = `${left<0?'🔴 Kasni '+(-left)+' dana':left<=7?'🟡 Još '+left+' dana':'🟢 Još '+left+' dana'} · Planirani završetak: ${end}`;
        }
    }
    const root = document.getElementById("shoppingListSection");
    if (!root) return;

    if (!activeProject) {
        root.innerHTML = "";
        return;
    }

    const items = getActiveProjectShoppingItems();
    const summary = getShoppingSummary(items);

    root.innerHTML = `
        <div class="card shopping-card-shell">
            <div class="shopping-header">
                <div>
                    <h2>Lista za kupovinu</h2>
                    <p class="shopping-subtitle">Plan kupovine za projekat ${escapeHtml(activeProject.name)}</p>
                </div>
                <div class="shopping-header-actions">
                    <button id="openShoppingListBtn" type="button" class="secondaryBtn shopping-toggle-btn">Prikaži listu</button>
                    <button id="openShoppingFormBtn" type="button" class="shopping-toggle-btn">Dodaj stavku</button>
                </div>
            </div>

            <div class="home-shopping-inline" aria-label="Sažetak liste za kupovinu">
                <span>Ukupno: <strong>${summary.total}</strong></span>
                <span>Kupljeno: <strong>${summary.purchased}</strong></span>
                <span>Preostalo: <strong>${summary.planned}</strong></span>
            </div>
        </div>

        <div id="shoppingListPopup" class="shopping-popup-backdrop" style="display:none;">
            <div class="shopping-popup-card" role="dialog" aria-modal="true" aria-label="Lista za kupovinu">
                <div class="shopping-popup-head">
                    <h3>Lista za kupovinu</h3>
                    <button id="closeShoppingListPopupBtn" type="button" class="shopping-close-btn" aria-label="Zatvori listu">×</button>
                </div>

                <div class="shopping-toolbar">
                    <select id="shoppingFilterInput">
                        <option value="all">Sve stavke</option>
                        <option value="planned">Planirano</option>
                        <option value="purchased">Kupljeno</option>
                    </select>
                </div>

                <div id="shoppingListItems" class="shopping-items"></div>
            </div>
        </div>

        <div id="shoppingPurchasePopup" class="shopping-popup-backdrop" style="display:none;">
            <div class="shopping-popup-card" role="dialog" aria-modal="true" aria-label="Potvrda kupovine">
                <div class="shopping-popup-head"><h3>Označi kao kupljeno</h3>
                    <button type="button" id="closeShoppingPurchaseBtn" class="shopping-close-btn" aria-label="Zatvori">×</button></div>
                <p id="shoppingPurchaseItemLabel"></p>
                <label for="shoppingPurchasePrice">Cijena po komadu (KM) — opciono</label>
                <input type="text" inputmode="decimal" id="shoppingPurchasePrice" placeholder="Može ostati prazno">
                <p id="shoppingPurchaseTotal" aria-live="polite"></p>
                <div class="shopping-form-actions">
                    <button type="button" id="confirmShoppingPurchaseBtn">Potvrdi kupovinu</button>
                    <button type="button" id="cancelShoppingPurchaseBtn" class="secondaryBtn">Odustani</button>
                </div>
            </div>
        </div>
        <div id="shoppingFormPopup" class="shopping-popup-backdrop" style="display:none;">
            <div class="shopping-popup-card" role="dialog" aria-modal="true" aria-label="Dodaj stavku za kupovinu">
                <div class="shopping-popup-head">
                    <h3 id="shoppingFormTitle">Dodaj stavku</h3>
                    <button id="closeShoppingFormPopupBtn" type="button" class="shopping-close-btn" aria-label="Zatvori formu">×</button>
                </div>

                <div class="shopping-form-grid">
                    <input type="hidden" id="shoppingItemId">

                    <div>
                        <label>Stavka</label>
                        <input type="text" id="shoppingItemName" placeholder="npr. Iverica bijela">
                    </div>

                    <div>
                        <label>Količina</label>
                        <input type="text" id="shoppingItemQuantity" placeholder="npr. 4 ploče / 12m2">
                    </div>

                    <div>
                        <label>Cijena po komadu (KM) — opciono</label>
                        <input type="text" inputmode="decimal" id="shoppingItemUnitPrice" placeholder="npr. 1,80">
                    </div>

                    <div>
                        <label>Dimenzije</label>
                        <input type="text" id="shoppingItemDimensions" placeholder="npr. 2800x2070x18 mm">
                    </div>

                    <div class="shopping-note-block">
                        <label>Napomena</label>
                        <input type="text" id="shoppingItemNote" placeholder="Dobavljač, dimenzije, boja...">
                    </div>
                </div>

                <div class="shopping-form-actions">
                    <button id="saveShoppingItemBtn" type="button">Dodaj stavku</button>
                    <button id="cancelShoppingItemEditBtn" type="button" class="secondaryBtn">Odustani</button>
                </div>
            </div>
        </div>
    `;

    const openListBtn = document.getElementById("openShoppingListBtn");
    const openFormBtn = document.getElementById("openShoppingFormBtn");
    const closeListBtn = document.getElementById("closeShoppingListPopupBtn");
    const closeFormBtn = document.getElementById("closeShoppingFormPopupBtn");
    const listPopup = document.getElementById("shoppingListPopup");
    const formPopup = document.getElementById("shoppingFormPopup");
    const filterEl = document.getElementById("shoppingFilterInput");
    const purchasePopup = document.getElementById("shoppingPurchasePopup");
    const purchasePrice = document.getElementById("shoppingPurchasePrice");
    let pendingPurchaseId = null;
    function closePurchasePopup() {
        pendingPurchaseId = null;
        if (purchasePopup) purchasePopup.style.display = "none";
    }
    function openPurchasePopup(item) {
        pendingPurchaseId = item.id;
        document.getElementById("shoppingPurchaseItemLabel").textContent = `${item.name} — ${item.quantity || "1 kom"}`;
        purchasePrice.value = item.unitPrice == null ? "" : String(item.unitPrice).replace(".", ",");
        purchasePrice.classList.remove("invalid");
        purchasePopup.style.display = "flex";
        updatePurchaseTotal();
        purchasePrice.focus();
    }
    function updatePurchaseTotal() {
        const item = (data.shoppingList || []).find(x => String(x.id) === String(pendingPurchaseId));
        const price = shoppingUnitPrice(purchasePrice.value);
        const qty = item ? shoppingQuantityNumber(item.quantity) : null;
        const label = document.getElementById("shoppingPurchaseTotal");
        label.textContent = price == null ? "Bez cijene: trošak se neće knjižiti." :
            Number.isNaN(price) ? "Unesite ispravnu cijenu." :
            qty == null ? "Za obračun količina mora počinjati brojem." :
            `Ukupan trošak: ${normalizeMoney(price * qty).toFixed(2)} KM`;
    }
    purchasePrice?.addEventListener("input", updatePurchaseTotal);
    document.getElementById("closeShoppingPurchaseBtn")?.addEventListener("click", closePurchasePopup);
    document.getElementById("cancelShoppingPurchaseBtn")?.addEventListener("click", closePurchasePopup);
    purchasePopup?.addEventListener("click", e => { if (e.target === purchasePopup) closePurchasePopup(); });
    document.getElementById("confirmShoppingPurchaseBtn")?.addEventListener("click", () => {
        const item = (data.shoppingList || []).find(x => String(x.id) === String(pendingPurchaseId));
        if (!item) return closePurchasePopup();
        const price = shoppingUnitPrice(purchasePrice.value);
        if (Number.isNaN(price) || (price != null && shoppingQuantityNumber(item.quantity) == null)) {
            purchasePrice.classList.add("invalid");
            alert("Provjeri cijenu i količinu. Cijenu možeš ostaviti praznu.");
            return;
        }
        item.unitPrice = price;
        item.status = "purchased";
        item.purchasedAt = new Date().toISOString();
        if (!syncShoppingExpense(item)) return;
        saveToLocal();
        closePurchasePopup();
        renderShoppingItems();
        renderShoppingSummary();
        refreshShoppingFinancialOverview();
    });

    function openListPopup() {
        if (!listPopup) return;
        listPopup.style.display = "flex";
        renderShoppingItems();
    }

    function closeListPopup() {
        if (!listPopup) return;
        listPopup.style.display = "none";
    }

    function openFormPopup() {
        if (!formPopup) return;
        formPopup.style.display = "flex";
    }

    function closeFormPopup() {
        if (!formPopup) return;
        formPopup.style.display = "none";
        resetShoppingItemForm();
    }

    function refreshShoppingFinancialOverview() {
        // Osvježi finansijski pregled bez ponovnog renderovanja Home ekrana:
        // otvorena lista, filter i pozicija korisnika ostaju sačuvani.
        renderTransactionList();
        recalc();
    }

    function renderShoppingSummary() {
        const summary = getShoppingSummary(getActiveProjectShoppingItems());
        const values = root.querySelectorAll(".home-shopping-inline strong");
        [summary.total, summary.purchased, summary.planned].forEach((value, i) => {
            if (values[i]) values[i].textContent = value;
        });
    }

    function renderShoppingItems() {
        const itemsRoot = document.getElementById("shoppingListItems");
        if (!itemsRoot) return;

        const filterValue = filterEl?.value || "all";
        const visibleItems = getActiveProjectShoppingItems().filter(item => filterValue === "all" || item.status === filterValue);

        if (visibleItems.length === 0) {
            itemsRoot.innerHTML = `<div class="shopping-empty">Nema stavki za odabrani filter.</div>`;
            return;
        }

        itemsRoot.innerHTML = visibleItems.map(item => {
            return `
                <div class="shopping-item ${item.status === "purchased" ? "is-purchased" : ""}" data-item-id="${escapeHtml(item.id)}">
                    <div class="shopping-item-top">
                        <div>
                            <h3>${escapeHtml(item.name)}</h3>
                            <div class="shopping-meta">${item.quantity ? `Količina: ${escapeHtml(item.quantity)}` : "Bez količine"}</div>
                        </div>
                        <span class="shopping-status ${item.status === "purchased" ? "purchased" : "planned"}">${item.status === "purchased" ? "Kupljeno" : "Planirano"}</span>
                    </div>

                    <div class="shopping-item-body">
                        <div class="shopping-meta-row"><span>Napomena</span><strong>${escapeHtml(item.note || "-")}</strong></div>
                        <div class="shopping-meta-row"><span>Dimenzije</span><strong>${escapeHtml(item.dimensions || "-")}</strong></div>
                        <div class="shopping-meta-row"><span>Cijena/kom</span><strong>${item.unitPrice == null ? "Bez cijene" : item.unitPrice.toFixed(2) + " KM"}</strong></div>
                    </div>

                    <div class="shopping-item-actions">
                        <button type="button" class="smallBtn editBtn" data-action="edit">Uredi</button>
                        <button type="button" class="smallBtn" data-action="toggle-status">${item.status === "purchased" ? "Vrati" : "Kupljeno"}</button>
                        <button type="button" class="smallBtn delBtn" data-action="delete">Obriši</button>
                    </div>
                </div>
            `;
        }).join("");
    }

    // Povezane transakcije uređuju se kroz izvornu stavku liste, nikad kroz
    // arhiviranje i kreiranje nove transakcije (što bi prekinulo vezu).
    window.a3zFindShoppingItemForExpense = (expenseId) => {
        const tx = data.transactions.find(t => String(t.id) === String(expenseId) && !t.deleted);
        if (!tx) return null;
        return (data.shoppingList || []).find(item =>
            String(item.convertedExpenseId) === String(expenseId) &&
            item.projectId === tx.projectId
        ) || null;
    };
    window.addEventListener("a3z:editShoppingExpense", (event) => {
        const item = (data.shoppingList || []).find(entry =>
            String(entry.id) === String(event.detail?.itemId) &&
            entry.projectId === data.activeProjectId
        );
        if (!item) return;
        const transactionPopup = document.getElementById("transactionFormPopup");
        if (transactionPopup) transactionPopup.style.display = "none";
        // Filter može sakriti kupljenu stavku, pa ga prebacujemo na sve.
        if (filterEl) filterEl.value = "all";
        openListPopup();
        fillShoppingItemForm(item);
        openFormPopup();
    });

    openListBtn?.addEventListener("click", openListPopup);
    openFormBtn?.addEventListener("click", () => {
        resetShoppingItemForm();
        openFormPopup();
    });
    closeListBtn?.addEventListener("click", closeListPopup);
    closeFormBtn?.addEventListener("click", closeFormPopup);

    listPopup?.addEventListener("click", (e) => {
        if (e.target === listPopup) closeListPopup();
    });

    formPopup?.addEventListener("click", (e) => {
        if (e.target === formPopup) closeFormPopup();
    });

    filterEl?.addEventListener("change", renderShoppingItems);

    document.getElementById("saveShoppingItemBtn")?.addEventListener("click", () => {
        const idEl = document.getElementById("shoppingItemId");
        const nameEl = document.getElementById("shoppingItemName");
        const quantityEl = document.getElementById("shoppingItemQuantity");
        const dimensionsEl = document.getElementById("shoppingItemDimensions");
        const noteEl = document.getElementById("shoppingItemNote");
        const priceEl = document.getElementById("shoppingItemUnitPrice");

        const id = idEl.value;
        const name = nameEl.value.trim();
        const quantity = quantityEl.value.trim();
        const dimensions = dimensionsEl.value.trim();
        const note = noteEl.value.trim();
        const unitPrice = shoppingUnitPrice(priceEl.value);

        [nameEl, quantityEl, dimensionsEl, noteEl].forEach(el => el.classList.remove("invalid"));

        let isValid = true;
        if (!name) {
            nameEl.classList.add("invalid");
            isValid = false;
        }
        if (Number.isNaN(unitPrice)) {
            priceEl.classList.add("invalid");
            isValid = false;
        }
        if (!isValid) {
            alert("Unesite ispravne podatke stavke za kupovinu (cijena može ostati prazna).");
            return;
        }

        const existingItem = (data.shoppingList || []).find(item => String(item.id) === String(id));
        if (existingItem) {
            existingItem.name = name;
            existingItem.quantity = quantity;
            existingItem.dimensions = dimensions;
            if (existingItem.status === "purchased" && unitPrice != null && shoppingQuantityNumber(quantity) == null) {
                alert("Količina mora početi brojem za automatski obračun troška."); return;
            }
            existingItem.note = note;
            existingItem.unitPrice = unitPrice;
            syncShoppingExpense(existingItem);
        } else {
            data.shoppingList.push({
                id: createId(),
                projectId: data.activeProjectId,
                name,
                quantity,
                dimensions,
                note,
                unitPrice,
                status: "planned",
                createdAt: new Date().toISOString(),
                purchasedAt: null,
                convertedExpenseId: null
            });
        }

        saveToLocal();
        closeFormPopup();
        // Sačuvaj otvorenu listu i aktivni filter.
        renderShoppingItems();
        renderShoppingSummary();
        refreshShoppingFinancialOverview();
    });

    document.getElementById("cancelShoppingItemEditBtn")?.addEventListener("click", closeFormPopup);

    document.getElementById("shoppingListItems")?.addEventListener("click", (e) => {
        const button = e.target.closest("button[data-action]");
        const itemEl = e.target.closest(".shopping-item[data-item-id]");
        if (!button || !itemEl) return;

        const item = (data.shoppingList || []).find(entry => String(entry.id) === itemEl.dataset.itemId);
        if (!item) return;

        const action = button.dataset.action;

        if (action === "edit") {
            fillShoppingItemForm(item);
            openFormPopup();
            return;
        }

        if (action === "toggle-status") {
            const wasPurchased = item.status === "purchased";
            if (!wasPurchased) {
                openPurchasePopup(item);
                return;
            }
            item.status = "planned";
            item.purchasedAt = null;
            syncShoppingExpense(item);
            saveToLocal();
            renderShoppingItems();
            renderShoppingSummary();
        refreshShoppingFinancialOverview();
            return;
        }

        if (action === "delete") {
            if (item.convertedExpenseId && !confirm("Stavka je već knjižena kao trošak. Brisanje stavke NE briše trošak. Nastaviti?")) return;
            data.shoppingList = (data.shoppingList || []).filter(entry => String(entry.id) !== String(item.id));
            saveToLocal();
            renderShoppingItems();
            renderShoppingSummary();
        refreshShoppingFinancialOverview();
        }
    });

    renderShoppingItems();
}

export function renderHome() {
    const root = document.getElementById("home");
    const now = new Date();
    const monthLabel = `${String(now.getMonth() + 1).padStart(2, "0")}.${now.getFullYear()}`;

    root.innerHTML = `
        <h2 class="home-main-title">Finansijski pregled</h2>

        <div class="card home-month-card">
            <h2>Poslovanje tekućeg mjeseca (${monthLabel})</h2>

            <div class="dashboard-grid home-month-grid">
                <div class="card summary-card income-bg">
                    <h3>Prihod</h3>
                    <p>Ukupno:</p>
                    <h1 id="totalIncome">0 KM</h1>
                </div>

                <div class="card summary-card expense-bg">
                    <h3>Projektni trošak</h3>
                    <p>Ukupno:</p>
                    <h1 id="projectExpense">0 KM</h1>
                </div>

                <div class="card summary-card expense-bg">
                    <h3>Opšti trošak firme</h3>
                    <p>Ukupno:</p>
                    <h1 id="overheadExpense">0 KM</h1>
                </div>

                <div class="card summary-card profit-bg">
                    <h3>Neto Profit</h3>
                    <p>Razlika:</p>
                    <h1 id="netProfit">0 KM</h1>
                </div>
            </div>
        </div>

        <div class="card home-active-card">
            <label for="projectSelect">Aktivni projekat</label>
            <div class="home-project-controls">
                <select id="projectSelect"></select>
                <button id="openTransactionPopupBtn" type="button" class="shopping-toggle-btn">+ Dodaj transakciju</button>
            </div>
        </div>

        <div class="card home-project-summary">
            <h2>Sažetak aktivnog projekta <span id="activeProjectName" class="home-project-name">-</span></h2>
            <div class="home-project-stats">
                <div class="home-stat"><span>Vrijednost projekta</span><strong><span id="projectTotalPrice">0</span> KM</strong></div>
                <div class="home-stat"><span>Predujam (avans)</span><strong><span id="projectAdvance">0</span> KM</strong></div>
                <div class="home-stat"><span>Primljeno od kupca</span><strong><span id="projectIncomeAmount">0</span> KM</strong></div>
                <div class="home-stat"><span>Troškovi</span><strong><span id="projectExpenseAmount">0</span> KM</strong></div>
                <div class="home-stat"><span>Trenutna zarada</span><strong><span id="projectProfitAmount">0</span> KM</strong></div>
                <div class="home-stat"><span>Preostalo za naplatu</span><strong><span id="projectRemaining">0</span> KM</strong></div>
            </div>
            <div class="home-project-meta">Datum početka: <strong id="projectTakeoverDate">-</strong> <span class="home-deadline-placeholder">Rok izrade: <strong id="homeDeadlineStatus">Nije definisan</strong></span></div>
        </div>

        <div id="shoppingListSection"></div>

        <div id="transactionFormPopup" class="shopping-popup-backdrop" style="display:none;">
            <div class="shopping-popup-card" role="dialog" aria-modal="true" aria-label="Dodaj transakciju">
                <div class="shopping-popup-head">
                    <div>
                        <h3>Dodaj transakciju</h3>
                        <div class="popup-tabs" role="tablist" aria-label="Vrsta unosa">
                            <button id="transactionPopupTabTransaction" type="button" class="popup-tab active" role="tab" aria-selected="true">Transakcija</button>
                            <button id="transactionPopupTabCompany" type="button" class="popup-tab" role="tab" aria-selected="false">Firma</button>
                        </div>
                    </div>
                    <button id="closeTransactionPopupBtn" type="button" class="shopping-close-btn" aria-label="Zatvori">×</button>
                </div>

                <div id="transactionPopupTransactionPanel">
                    <div id="transactionForm"></div>
                </div>

                <div id="transactionPopupCompanyPanel" style="display:none;">
                    <div class="card transaction-company-card">
                        <h2>Brzi unos troška firme</h2>

                        <label>Datum</label>
                        <input type="text" id="homeCompanyExpenseDate">

                        <label>Kategorija</label>
                        <select id="homeCompanyExpenseCategory">
                            <option value="Materijal">Materijal</option>
                            <option value="Alat">Alat</option>
                            <option value="Prevoz">Prevoz</option>
                            <option value="Kirija">Kirija</option>
                            <option value="Režije">Režije</option>
                            <option value="Ostalo">Ostalo</option>
                        </select>

                        <div id="homeCompanyExpenseUtilityBlock" style="display:none;">
                            <label>Podkategorija režija</label>
                            <select id="homeCompanyExpenseUtilitySubcategory">
                                <option value="Struja">Struja</option>
                                <option value="Voda">Voda</option>
                            </select>
                        </div>

                        <label>Opis</label>
                        <input type="text" id="homeCompanyExpenseDescription" placeholder="Opis troška">

                        <label>Iznos (KM)</label>
                        <input type="number" id="homeCompanyExpenseAmount" min="0" step="0.01" placeholder="0.00">

                        <div class="shopping-form-actions">
                            <button id="saveHomeCompanyExpenseBtn" type="button">Spremi trošak firme</button>
                            <button id="resetHomeCompanyExpenseBtn" type="button" class="secondaryBtn">Očisti</button>
                        </div>
                    </div>
                </div>
            </div>
        </div>

        <div class="card">
            <h2>Transakcije aktivnog projekta</h2>
            <table class="transactionsTable">
                <thead>
                    <tr>
                        <th>Datum</th>
                        <th>Opis</th>
                        <th>Kategorija</th>
                        <th>Iznos</th>
                        <th>Tip</th>
                        <th>Akcije</th>
                    </tr>
                </thead>
                <tbody id="transactionList"></tbody>
            </table>
        </div>
    `;

    const projectSelect = document.getElementById("projectSelect");
    const activeProjects = data.projects.filter(project => !project.archived && !project.system);
    activeProjects.forEach(project => {
        const opt = document.createElement("option");
        opt.value = project.id;
        opt.textContent = project.name;
        if (project.id === data.activeProjectId) opt.selected = true;
        projectSelect.appendChild(opt);
    });

    if (activeProjects.length === 0) {
        const opt = document.createElement("option");
        opt.value = "";
        opt.textContent = "Nema aktivnih projekata";
        projectSelect.appendChild(opt);
        projectSelect.disabled = true;
    }

    const activeProject = getActiveProject();
    const activeProjectNameEl = document.getElementById("activeProjectName");
    if (activeProjectNameEl) {
        activeProjectNameEl.textContent = activeProject ? activeProject.name : "-";
    }

    projectSelect.addEventListener("change", () => {
        setActiveProject(projectSelect.value);
        saveToLocal();
        renderHome();
    });

    const transactionPopup = document.getElementById("transactionFormPopup");
    const openTransactionPopupBtn = document.getElementById("openTransactionPopupBtn");
    const closeTransactionPopupBtn = document.getElementById("closeTransactionPopupBtn");
    const transactionPopupTabTransaction = document.getElementById("transactionPopupTabTransaction");
    const transactionPopupTabCompany = document.getElementById("transactionPopupTabCompany");

    function openTransactionPopup() {
        if (transactionPopup) transactionPopup.style.display = "flex";
        setTransactionPopupTab("transaction");
    }

    function closeTransactionPopup() {
        if (transactionPopup) transactionPopup.style.display = "none";
    }

    openTransactionPopupBtn?.addEventListener("click", openTransactionPopup);
    closeTransactionPopupBtn?.addEventListener("click", closeTransactionPopup);
    transactionPopupTabTransaction?.addEventListener("click", () => setTransactionPopupTab("transaction"));
    transactionPopupTabCompany?.addEventListener("click", () => setTransactionPopupTab("company"));

    document.getElementById("homeCompanyExpenseCategory")?.addEventListener("change", () => {
        syncExpenseInputGroup({
            categoryInputId: "homeCompanyExpenseCategory",
            utilityBlockId: "homeCompanyExpenseUtilityBlock",
            utilityInputId: "homeCompanyExpenseUtilitySubcategory",
            descriptionInputId: "homeCompanyExpenseDescription"
        });
    });
    document.getElementById("homeCompanyExpenseUtilitySubcategory")?.addEventListener("change", () => {
        syncExpenseInputGroup({
            categoryInputId: "homeCompanyExpenseCategory",
            utilityBlockId: "homeCompanyExpenseUtilityBlock",
            utilityInputId: "homeCompanyExpenseUtilitySubcategory",
            descriptionInputId: "homeCompanyExpenseDescription"
        });
    });
    document.getElementById("saveHomeCompanyExpenseBtn")?.addEventListener("click", saveHomeCompanyExpense);
    document.getElementById("resetHomeCompanyExpenseBtn")?.addEventListener("click", resetHomeCompanyExpenseForm);

    transactionPopup?.addEventListener("click", (e) => {
        if (e.target === transactionPopup) closeTransactionPopup();
    });

    renderTransactionForm();
    resetHomeCompanyExpenseForm();
    renderShoppingListSection();
    renderTransactionList();
    recalc();
}