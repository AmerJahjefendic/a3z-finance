// Jedinstven izbor transakcija za prikaz i Excel izvoz.
export function transactionsForPeriod(transactions, period, projectId = null) {
    if (!/^\d{4}(?:-(?:0[1-9]|1[0-2]))?$/.test(period)) {
        throw new Error('Neispravan finansijski period.');
    }
    return transactions.filter(t => !t.deleted &&
        typeof t.date === 'string' &&
        (period.length === 4 ? t.date.slice(0, 4) === period : t.date.slice(0, 7) === period) &&
        (projectId === null || t.projectId === projectId));
}

export function summarizePeriod(transactions, projects, period) {
    const selected = transactionsForPeriod(transactions, period);
    const byProject = new Map();
    let companyExpense = 0;
    let companyIncome = 0;
    let income = 0;
    let projectExpense = 0;
    for (const t of selected) {
        const amount = Number(t.amount) || 0;
        if (t.projectId === 'company-overhead') {
            if (t.type === 'Trosak') companyExpense += amount;
            else if (t.type === 'Prihod') { companyIncome += amount; income += amount; }
            continue;
        }
        if (!t.projectId) continue;
        if (!byProject.has(t.projectId)) byProject.set(t.projectId, { income: 0, expense: 0 });
        const sums = byProject.get(t.projectId);
        if (t.type === 'Prihod') { sums.income += amount; income += amount; }
        if (t.type === 'Trosak') { sums.expense += amount; projectExpense += amount; }
    }
    return { selected, byProject, income, projectExpense, companyExpense, companyIncome,
        expense: projectExpense + companyExpense,
        net: income - projectExpense - companyExpense };
}
