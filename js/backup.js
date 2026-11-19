// Independent local snapshots; no network dependency.
const DB_NAME = 'a3z-finance-backups';
const STORE = 'snapshots';
function dbOpen() {
    return new Promise((resolve, reject) => {
        if (!('indexedDB' in window)) return reject(new Error('IndexedDB nije dostupan.'));
        const request = indexedDB.open(DB_NAME, 1);
        request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id', autoIncrement: true });
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}
async function run(mode, callback) {
    const db = await dbOpen();
    try {
        return await new Promise((resolve, reject) => {
            const tx = db.transaction(STORE, mode);
            let result;
            const req = callback(tx.objectStore(STORE));
            req.onsuccess = () => { result = req.result; };
            tx.oncomplete = () => resolve(result);
            req.onerror = () => reject(req.error);
            tx.onabort = () => reject(tx.error || new Error('Backup transakcija nije uspjela.'));
        });
    } finally { db.close(); }
}
export async function createBackup(raw, reason) {
    if (typeof raw !== 'string' || !raw.trim()) throw new Error('Nema postojećih podataka za backup.');
    JSON.parse(raw);
    return run('readwrite', store => store.add({ timestamp: new Date().toISOString(), reason, raw }));
}
export async function listBackups() {
    const items = await run('readonly', store => store.getAll());
    return items.reverse();
}
export async function getBackup(id) {
    return run('readonly', store => store.get(Number(id)));
}

// Retention is independent for each type. Rotation runs only after a new copy
// has been safely persisted; opening this version never deletes old backups.
export const BACKUP_LIMITS = Object.freeze({
    'Automatski backup': 3,
    'Prije vraćanja backupa': 1,
    'Prije JSON importa': 1,
    'Prije brisanja svih podataka': 1,
    'Prije preuzimanja iz clouda': 1
});
export async function trimBackupsForReason(reason, limit = BACKUP_LIMITS[reason]) {
    if (!Number.isInteger(limit) || limit < 1) return;
    const entries = (await listBackups()).filter(item => item.reason === reason);
    for (const entry of entries.slice(limit)) {
        await run('readwrite', store => store.delete(entry.id));
    }
}
export async function trimAutomaticBackups(limit = 3) {
    return trimBackupsForReason('Automatski backup', limit);
}
