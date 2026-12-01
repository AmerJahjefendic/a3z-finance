// Faza 2.2: pure, read-only three-way comparison. No storage or network writes.
const collections = ['projects', 'transactions', 'shoppingList'];
const stable = value => JSON.stringify(sortValue(value));
function sortValue(value) {
  if (Array.isArray(value)) return value.map(sortValue);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(k => [k, sortValue(value[k])]));
  return value;
}
const equal = (a,b) => stable(a) === stable(b);
function index(items, collection) {
  if (!Array.isArray(items)) throw new Error(`Neispravna kolekcija: ${collection}`);
  const map = new Map();
  for (const item of items) {
    if (!item || !['string','number'].includes(typeof item.id) || String(item.id).trim() === '') throw new Error(`Nedostaje ID: ${collection}`);
    const id = String(item.id);
    if (map.has(id)) throw new Error(`Dupli ID: ${collection}/${id}`);
    map.set(id,item);
  }
  return map;
}
function compareRecord(base, local, cloud) {
  if (equal(local,cloud)) return {value:local};
  if (equal(local,base)) return {value:cloud};
  if (equal(cloud,base)) return {value:local};
  if (!base || !local || !cloud) return {conflict:true}; // delete-vs-edit or independent additions with same ID
  // Soft deletion is a semantic operation, not an independent field edit.
  // If one device deletes a record while another edits any other field,
  // merging field-by-field would silently discard the edited financial value.
  const localDeleted = base.deleted !== true && local.deleted === true;
  const cloudDeleted = base.deleted !== true && cloud.deleted === true;
  if (localDeleted !== cloudDeleted) {
    const other = localDeleted ? cloud : local;
    if (!equal(other, base)) return {conflict:true,field:'deleted'};
  }
  // Do not resurrect a deleted record through a concurrent edit either.
  const localRestored = base.deleted === true && local.deleted !== true;
  const cloudRestored = base.deleted === true && cloud.deleted !== true;
  if (localRestored !== cloudRestored) {
    const other = localRestored ? cloud : local;
    if (!equal(other, base)) return {conflict:true,field:'deleted'};
  }
  const merged = {...base};
  const fields = new Set([...Object.keys(base),...Object.keys(local),...Object.keys(cloud)]);
  for (const field of fields) {
    const b=base[field], l=local[field], c=cloud[field];
    if (equal(l,c)) { if (l===undefined) delete merged[field]; else merged[field]=l; }
    else if (equal(l,b)) { if (c===undefined) delete merged[field]; else merged[field]=c; }
    else if (equal(c,b)) { if (l===undefined) delete merged[field]; else merged[field]=l; }
    else return {conflict:true,field};
  }
  return {value:merged};
}
export function previewThreeWayMerge(base, local, cloud) {
  if (![base,local,cloud].every(v=>v && typeof v==='object' && !Array.isArray(v))) throw new Error('Neispravno stanje baze.');
  const merged = {}, conflicts=[];
  for (const collection of collections) {
    const b=index(base[collection],collection), l=index(local[collection],collection), c=index(cloud[collection],collection);
    const ids=new Set([...b.keys(),...l.keys(),...c.keys()]);
    const result=[];
    for (const id of ids) {
      const decision=compareRecord(b.get(id),l.get(id),c.get(id));
      if (decision.conflict) conflicts.push({collection,id,field:decision.field||null,base:b.get(id)??null,local:l.get(id)??null,cloud:c.get(id)??null});
      else if (decision.value !== undefined) result.push(decision.value);
    }
    merged[collection]=result;
  }
  const active=compareRecord({value:base.activeProjectId},{value:local.activeProjectId},{value:cloud.activeProjectId});
  if (active.conflict) conflicts.push({collection:'activeProjectId',id:'activeProjectId',field:'value',base:base.activeProjectId,local:local.activeProjectId,cloud:cloud.activeProjectId});
  else merged.activeProjectId=active.value.value;
  // Never propose an automatic write when records reference missing projects.
  const projectIds=new Set(merged.projects.map(p=>String(p.id)));
  for (const collection of ['transactions','shoppingList']) for (const item of merged[collection]) {
    if (!projectIds.has(String(item.projectId))) conflicts.push({collection,id:String(item.id),field:'projectId',reason:'missing-project'});
  }
  if (merged.activeProjectId != null && !projectIds.has(String(merged.activeProjectId))) conflicts.push({collection:'activeProjectId',id:'activeProjectId',reason:'missing-project'});
  // Shopping purchases and their expenses form one financial operation.
  // Do not silently accept a merged state that could count two active expenses.
  const txById=new Map(merged.transactions.map(t=>[String(t.id),t]));
  const referenced=new Map();
  for (const item of merged.shoppingList) {
    if (item.convertedExpenseId == null) continue;
    const expenseId=String(item.convertedExpenseId);
    const tx=txById.get(expenseId);
    if (referenced.has(expenseId)) conflicts.push({collection:'shoppingList',id:String(item.id),field:'convertedExpenseId',reason:'duplicate-expense-link'});
    referenced.set(expenseId,item.id);
    if (!tx || tx.deleted || tx.source!=='shopping-list' || tx.type!=='Trosak' || String(tx.projectId)!==String(item.projectId) || item.status!=='purchased')
      conflicts.push({collection:'shoppingList',id:String(item.id),field:'convertedExpenseId',reason:'invalid-expense-link'});
  }
  // A purchase edited independently on both devices may generate different transaction IDs.
  // Such divergent bookkeeping must be resolved together, not field-by-field.
  const bItems=index(base.shoppingList,'shoppingList');
  const lItems=index(local.shoppingList,'shoppingList');
  const cItems=index(cloud.shoppingList,'shoppingList');
  for (const id of new Set([...lItems.keys(),...cItems.keys()])) {
    const b=bItems.get(id), l=lItems.get(id), c=cItems.get(id);
    if (!l || !c || !b) continue;
    const bLink=b.convertedExpenseId??null, lLink=l.convertedExpenseId??null, cLink=c.convertedExpenseId??null;
    if (lLink!==bLink && cLink!==bLink && lLink!==cLink)
      conflicts.push({collection:'shoppingList',id,field:'convertedExpenseId',reason:'concurrent-expense-replacement'});
  }
  // Even without a shopping item link, two active descendants of the same
  // shopping expense represent an ambiguous financial replacement.
  for (const tx of merged.transactions) {
    if (tx.deleted || tx.source!=='shopping-list' || tx.editedFrom==null) continue;
    const siblings=merged.transactions.filter(other=>!other.deleted && other.source==='shopping-list' && String(other.editedFrom??'')===String(tx.editedFrom));
    if (siblings.length>1) conflicts.push({collection:'transactions',id:String(tx.id),field:'editedFrom',reason:'parallel-expense-replacements'});
  }
  return {canAutoMerge:conflicts.length===0,merged:conflicts.length===0?merged:null,conflicts};
}

// 2.6E.3: resolve only explicitly chosen conflicting records; reuse the same
// three-way safety validation for all other changes.
export function resolveThreeWayMerge(base,local,cloud,choices) {
  const provisional = structuredClone(local);
  const conflicts = previewThreeWayMerge(base,local,cloud).conflicts;
  if (!conflicts.length) return previewThreeWayMerge(base,local,cloud).merged;
  // Resolve each conflicting record by making the chosen version identical
  // on both branches; all unrelated changes retain normal three-way merging.
  const l=structuredClone(local), c=structuredClone(cloud);
  for (const conflict of conflicts) {
    if (!collections.includes(conflict.collection)) throw new Error('Ovaj konflikt zahtijeva ručnu provjeru cijele baze.');
    const key=`${conflict.collection}/${conflict.id}`, choice=choices[key];
    if (!['local','cloud'].includes(choice)) throw new Error('Nedostaje izbor za '+key);
    const chosen=choice==='local'?conflict.local:conflict.cloud;
    for (const branch of [l,c]) {
      const list=branch[conflict.collection];
      const index=list.findIndex(x=>String(x.id)===String(conflict.id));
      if (index>=0) list.splice(index,1);
      if (chosen) list.push(structuredClone(chosen));
    }
  }
  const result=previewThreeWayMerge(base,l,c);
  if (!result.canAutoMerge) throw new Error('Preostali konflikti ili neispravne veze. Ništa nije promijenjeno.');
  return result.merged;
}
