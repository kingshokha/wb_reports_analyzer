
// Реклама из API, отнесенная на выкупы артикула по неделям заказа (ad_cohorts.js)
function getProductAdSpend(p) {
  if (!p) return 0;
  return p.adSpend || 0;
}

/**
 * WB Finance Analytics - Products by SKU Tab Logic
 */

let skuIncludeReturns = true;
try {
  const savedReturnsSetting = localStorage.getItem('wb_sku_include_returns');
  if (savedReturnsSetting !== null) {
    skuIncludeReturns = savedReturnsSetting === 'true';
  }
} catch (e) {}

function toggleIncludeReturns(checked) {
  skuIncludeReturns = !!checked;
  try {
    localStorage.setItem('wb_sku_include_returns', String(skuIncludeReturns));
  } catch (e) {}
  sortProducts(currentSortField, true);
  // Keep the open SKU timeline modal in sync with the setting
  if (typeof currentTimelineSku !== 'undefined' && currentTimelineSku && typeof updateSkuTimelineChart === 'function') {
    updateSkuTimelineChart();
  }
}

function getSkuProfit(p, includeReturns = true) {
  if (!p) return 0;
  const turnover = includeReturns ? p.turnover : (p.salesTurnover || 0);
  const commAcq = includeReturns 
    ? (p.commission + p.acquiring)
    : ((p.salesCommission || 0) + (p.salesAcquiring || 0));
  const itemLogistics = p.logistics || 0;
  const unitCogs = skuCogsMap[p.sku] || 0;
  const unitFf = skuFfMap[p.sku] || 0;
  const totalCogs = p.soldQty * (unitCogs + unitFf);
  const itemAdSpend = getProductAdSpend(p);
  const itemTax = includeReturns ? (p.taxSum || 0) : (p.salesTaxSum || 0);
  return turnover - commAcq - itemLogistics - totalCogs - itemTax - itemAdSpend;
}

// Товары без продаж уходят в конец при сортировке по убыванию
function getSkuProfitPerUnit(p, includeReturns = true) {
  if (!p || !(p.soldQty > 0)) return -Number.MAX_SAFE_INTEGER;
  return getSkuProfit(p, includeReturns) / p.soldQty;
}

function formatProfitPerUnitCell(profit, soldQty) {
  if (!(soldQty > 0)) return `<span class="text-slate-300 font-normal">—</span>`;
  const perUnit = profit / soldQty;
  const cls = perUnit >= 0 ? 'text-emerald-600' : 'text-rose-600';
  return `<span class="${cls}">${formatCurrency(perUnit)}</span>`;
}

let skuTableColumns = {
  sku: true,
  supplierSku: true,
  category: true,
  name: true,
  sold: true,
  returned: true,
  turnover: true,
  comm_acq: true,
  logistics: true,
  cogs: true,
  ad_spend: true,
  tax: true,
  profit_unit: true,
  payout: true
};

const LOCAL_STORAGE_SKU_COLUMNS_KEY = 'wb_analytics_sku_columns';

try {
  const savedColumns = JSON.parse(localStorage.getItem(LOCAL_STORAGE_SKU_COLUMNS_KEY)) || {};
  for (const col in skuTableColumns) {
    if (typeof savedColumns[col] === 'boolean') skuTableColumns[col] = savedColumns[col];
  }
} catch (e) {
  console.error("Ошибка чтения выбора столбцов из localStorage:", e);
}

function saveSkuColumns() {
  try {
    localStorage.setItem(LOCAL_STORAGE_SKU_COLUMNS_KEY, JSON.stringify(skuTableColumns));
  } catch (e) {
    console.error("Ошибка сохранения выбора столбцов в localStorage:", e);
  }
}

// Галочки в окне «Настройка столбцов» по текущему выбору
function syncSkuColumnCheckboxes() {
  for (const col in skuTableColumns) {
    const chk = document.getElementById(`col_chk_${col}`);
    if (chk) chk.checked = skuTableColumns[col];
  }
  const chkAll = document.getElementById('col_chk_all');
  if (chkAll) chkAll.checked = Object.values(skuTableColumns).every(Boolean);
}

let activeCategories = new Set();
let availableCategories = [];

/* ---------- Фильтр по артикулам (поиск + множественный выбор) ---------- */

let activeSkus = new Set();        // пусто = показываем все артикулы
let skuFilterOptions = [];         // варианты строятся один раз на загрузку отчета

function normalizeFilterText(val) {
  return String(val === undefined || val === null ? '' : val).trim();
}

function escapeFilterHtml(val) {
  return String(val === undefined || val === null ? '' : val)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeFilterAttr(val) {
  return escapeFilterHtml(val).replace(/"/g, '&quot;');
}

// Варианты собираем один раз после разбора отчета, а не на каждый ввод символа
function rebuildSkuFilterOptions() {
  activeSkus.clear();

  skuFilterOptions = (productsList || []).map(function (p) {
    const sku = normalizeFilterText(p.sku);
    const supplierSku = normalizeFilterText(p.supplierSku);
    const name = normalizeFilterText(p.name);
    const hasSupplier = supplierSku && supplierSku !== '—';
    const hasName = name && name !== 'Без названия';

    const title = hasSupplier ? supplierSku : (hasName ? name : 'Без артикула');

    return {
      sku: sku,
      title: title,
      // сортируем по арт. продавца, при его отсутствии - по названию, безымянные в конец
      sortKey: hasSupplier ? supplierSku : (hasName ? name : '\uffff'),
      // предрассчитанная строка поиска: ввод символа не пересобирает данные
      search: [sku, hasSupplier ? supplierSku : '', hasName ? name : ''].join(' ').toLowerCase()
    };
  });

  skuFilterOptions.sort(function (a, b) {
    const byTitle = a.sortKey.localeCompare(b.sortKey, 'ru', { numeric: true, sensitivity: 'base' });
    return byTitle !== 0 ? byTitle : a.sku.localeCompare(b.sku, undefined, { numeric: true });
  });

  const searchInput = document.getElementById('skuFilterSearch');
  if (searchInput) searchInput.value = '';

  renderSkuFilterList();
  updateSkuFilterBadge();
}

function toggleSkuFilterDropdown(e) {
  if (e) e.stopPropagation();
  const catDd = document.getElementById('categoryFilterDropdown');
  if (catDd) catDd.classList.add('hidden');
  const colDd = document.getElementById('columnFilterDropdown');
  if (colDd) colDd.classList.add('hidden');

  const dd = document.getElementById('skuFilterDropdown');
  if (!dd) return;
  const isHidden = dd.classList.toggle('hidden');

  const btn = document.getElementById('btnSkuFilter');
  if (btn) btn.setAttribute('aria-expanded', String(!isHidden));

  if (!isHidden) {
    const searchInput = document.getElementById('skuFilterSearch');
    if (searchInput) searchInput.focus();
  }
}

function closeSkuFilterDropdown() {
  const dd = document.getElementById('skuFilterDropdown');
  if (dd) dd.classList.add('hidden');
  const btn = document.getElementById('btnSkuFilter');
  if (btn) btn.setAttribute('aria-expanded', 'false');
}

function onSkuFilterSearch() {
  renderSkuFilterList();
}

function renderSkuFilterList() {
  const listEl = document.getElementById('skuFilterList');
  if (!listEl) return;

  if (skuFilterOptions.length === 0) {
    listEl.innerHTML = '<div class="text-slate-400 py-3 text-center text-xs">Загрузите отчёт</div>';
    return;
  }

  const query = (document.getElementById('skuFilterSearch')?.value || '').toLowerCase().trim();
  // поиск только сужает видимый список, отметки при этом не снимаются
  const visible = query ? skuFilterOptions.filter(function (o) { return o.search.includes(query); }) : skuFilterOptions;

  if (visible.length === 0) {
    listEl.innerHTML = '<div class="text-slate-400 py-3 text-center text-xs">Ничего не найдено</div>';
    return;
  }

  listEl.innerHTML = visible.map(function (o) {
    const isChecked = activeSkus.has(o.sku);
    const fullTitle = escapeFilterAttr(o.title + ' · ' + o.sku);
    const safeSku = escapeFilterAttr(o.sku);
    return '' +
      '<label data-sku-option="' + safeSku + '" title="' + fullTitle + '"' +
      ' class="flex items-start gap-2 py-1.5 px-1.5 rounded-lg cursor-pointer transition-colors ' +
      (isChecked ? 'bg-purple-50' : 'hover:bg-slate-50') + '">' +
        '<input type="checkbox" ' + (isChecked ? 'checked' : '') + ' value="' + safeSku + '"' +
        ' onchange="toggleSkuSelection(this.value)"' +
        ' class="sku-filter-chk mt-0.5 rounded text-purple-600 focus:ring-purple-500 shrink-0">' +
        '<span class="min-w-0">' +
          '<span class="block font-bold text-slate-800 truncate">' + escapeFilterHtml(o.title) + '</span>' +
          '<span class="block text-[10px] text-slate-400 truncate">' + escapeFilterHtml(o.sku) + '</span>' +
        '</span>' +
      '</label>';
  }).join('');
}

function toggleSkuSelection(sku) {
  const key = normalizeFilterText(sku);
  if (activeSkus.has(key)) {
    activeSkus.delete(key);
  } else {
    activeSkus.add(key);
  }

  // подсвечиваем только эту строку: перерисовка списка убрала бы элемент из DOM прямо под кликом
  const safeKey = (window.CSS && CSS.escape) ? CSS.escape(key) : key;
  const labelEl = document.querySelector('#skuFilterList [data-sku-option="' + safeKey + '"]');
  if (labelEl) {
    labelEl.classList.toggle('bg-purple-50', activeSkus.has(key));
    labelEl.classList.toggle('hover:bg-slate-50', !activeSkus.has(key));
  }

  updateSkuFilterBadge();
  applyProductFilters();
}

function resetSkuFilter(e) {
  if (e) e.stopPropagation();
  if (activeSkus.size === 0) return;
  activeSkus.clear();
  renderSkuFilterList();
  updateSkuFilterBadge();
  applyProductFilters();
}

function updateSkuFilterBadge() {
  const count = activeSkus.size;

  const label = document.getElementById('skuFilterBtnLabel');
  if (label) label.textContent = count > 0 ? 'Артикулы (' + count + ')' : 'Артикулы';

  const btn = document.getElementById('btnSkuFilter');
  if (btn) {
    btn.setAttribute('aria-label', count > 0 ? 'Фильтр по артикулам, выбрано: ' + count : 'Фильтр по артикулам');
    btn.classList.toggle('border-purple-300', count > 0);
    btn.classList.toggle('bg-purple-50/70', count > 0);
  }

  const summary = document.getElementById('skuFilterSummary');
  if (summary) summary.textContent = count > 0 ? 'Выбрано: ' + count : 'Все артикулы';

  const resetBtn = document.getElementById('btnSkuFilterReset');
  if (resetBtn) resetBtn.disabled = count === 0;
}

function toggleCategoryFilterDropdown(e) {
  if (e) e.stopPropagation();
  const colDd = document.getElementById('columnFilterDropdown');
  if (colDd) colDd.classList.add('hidden');

  const dd = document.getElementById('categoryFilterDropdown');
  if (dd) dd.classList.toggle('hidden');
}

function updateCategoryFilterDropdown() {
  const listEl = document.getElementById('categoryFilterList');
  if (!listEl) return;

  const cats = Array.from(new Set(productsList.map(p => p.category || '—'))).sort();
  availableCategories = cats;

  if (activeCategories.size === 0 && cats.length > 0) {
    activeCategories = new Set(cats);
  } else {
    cats.forEach(c => activeCategories.add(c));
  }

  if (cats.length === 0) {
    listEl.innerHTML = `<div class="text-slate-400 py-2 text-center text-xs">Категории не найдены</div>`;
    return;
  }

  listEl.innerHTML = cats.map(cat => {
    const isChecked = activeCategories.has(cat);
    const safeCat = cat.replace(/'/g, "\\'");
    return `
      <label class="flex items-center gap-2 py-1 px-1.5 hover:bg-purple-50 rounded cursor-pointer text-xs">
        <input type="checkbox" ${isChecked ? 'checked' : ''} onchange="toggleCategory('${safeCat}')" class="cat-item-chk rounded text-purple-600 focus:ring-purple-500">
        <span class="truncate" title="${cat}">${cat}</span>
      </label>
    `;
  }).join('');

  updateCategoryFilterBadge();
}

function toggleCategory(catName) {
  if (activeCategories.has(catName)) {
    activeCategories.delete(catName);
  } else {
    activeCategories.add(catName);
  }
  updateCategoryFilterBadge();
  applyProductFilters();
}

function toggleAllCategories(selectAll) {
  if (selectAll) {
    activeCategories = new Set(availableCategories);
  } else {
    activeCategories.clear();
  }
  const chks = document.querySelectorAll('.cat-item-chk');
  chks.forEach(chk => chk.checked = selectAll);

  updateCategoryFilterBadge();
  applyProductFilters();
}

function updateCategoryFilterBadge() {
  const chkAll = document.getElementById('cat_chk_all');
  if (chkAll) {
    chkAll.checked = availableCategories.length > 0 && availableCategories.every(c => activeCategories.has(c));
  }

  const badge = document.getElementById('categoryFilterBadge');
  if (!badge) return;

  if (availableCategories.length > 0 && activeCategories.size < availableCategories.length) {
    badge.innerText = `${activeCategories.size}/${availableCategories.length}`;
    badge.classList.remove('hidden');
  } else {
    badge.classList.add('hidden');
  }
}

function applyProductFilters() {
  const query = (document.getElementById('productSearch')?.value || '').toLowerCase().trim();
  filteredProducts = productsList.filter(p => {
    // Фильтр по артикулам: пусто - все товары, иначе только отмеченные
    if (activeSkus.size > 0 && !activeSkus.has(normalizeFilterText(p.sku))) {
      return false;
    }
    const cat = p.category || '—';
    if (activeCategories.size > 0 && !activeCategories.has(cat)) {
      return false;
    }
    if (activeCategories.size === 0) {
      return false;
    }
    if (!query) return true;
    return p.sku.toLowerCase().includes(query) || 
      (p.supplierSku && p.supplierSku.toLowerCase().includes(query)) ||
      (p.category && p.category.toLowerCase().includes(query)) ||
      p.name.toLowerCase().includes(query);
  });
  // sortProducts сохраняет текущую сортировку, сбрасывает страницу и перерисовывает таблицу с итогами
  sortProducts(currentSortField, true);
}

function toggleColumnFilterDropdown(e) {
  if (e) e.stopPropagation();
  const catDd = document.getElementById('categoryFilterDropdown');
  if (catDd) catDd.classList.add('hidden');
  if (typeof closeSkuFilterDropdown === 'function') closeSkuFilterDropdown();

  const dd = document.getElementById('columnFilterDropdown');
  if (dd) dd.classList.toggle('hidden');
}

function toggleAllSkuColumns(selectAll) {
  for (const col in skuTableColumns) {
    skuTableColumns[col] = selectAll;
  }
  syncSkuColumnCheckboxes();
  saveSkuColumns();
  renderProductTableHeaders();
  renderProductTable();
}

function toggleSkuColumn(colName) {
  if (skuTableColumns.hasOwnProperty(colName)) {
    skuTableColumns[colName] = !skuTableColumns[colName];
    syncSkuColumnCheckboxes();
    saveSkuColumns();

    renderProductTableHeaders();
    renderProductTable();
  }
}

function renderProductTableHeaders() {
  const tr = document.getElementById('productTableHeaderRow');
  if (!tr) return;
  tr.innerHTML = '';

  const thChart = document.createElement('th');
  thChart.className = 'py-4 pl-5 pr-1 w-8';
  thChart.title = 'График динамики товара';
  thChart.dataset.col = 'chart';
  tr.appendChild(thChart);

  const cols = [
    { id: 'sku', title: 'Артикул WB (D)', field: 'sku' },
    { id: 'supplierSku', title: 'Арт. продавца (F)', field: 'supplierSku' },
    { id: 'category', title: 'Категория (C)', field: 'category' },
    { id: 'name', title: 'Название (G)', field: 'name' },
    { id: 'sold', title: 'Продано (шт)', field: 'sold', alignRight: true },
    { id: 'returned', title: 'Возвраты', field: 'returned', alignRight: true },
    { id: 'turnover', title: 'Сумма выкупа (T)', field: 'turnover', alignRight: true },
    { id: 'comm_acq', title: 'Комиссия и Эквайринг', field: 'comm_acq', alignRight: true },
    { id: 'logistics', title: 'Логистика (AK)', field: 'logistics', alignRight: true },
    { id: 'cogs', title: 'Себестоимость', field: 'cogs', alignRight: true },
    { id: 'ad_spend', title: 'Реклама (₽)', field: 'ad_spend', alignRight: true },
    { id: 'tax', title: 'Налог (₽)', field: 'tax', alignRight: true },
    { id: 'profit_unit', title: 'Прибыль / шт', field: 'profit_unit', alignRight: true, tooltip: 'Чистая прибыль, деленная на количество проданных штук' },
    { id: 'payout', title: 'Чистая прибыль', field: 'payout', alignRight: true, tooltip: 'С учетом всех расходов, себестоимости и рекламы' }
  ];

  cols.forEach(col => {
    if (!skuTableColumns[col.id]) return;
    const th = document.createElement('th');
    let alignClass = col.alignRight ? 'text-right' : '';
    th.className = `py-4 px-5 cursor-pointer hover:text-purple-600 transition-colors ${alignClass}`;
    th.dataset.col = col.id;
    if (col.tooltip) {
      th.title = col.tooltip;
    }
    th.onclick = () => sortProducts(col.field);
    
    let arrow = '⇅';
    if (currentSortField === col.field) {
      arrow = currentSortDirection === 'asc' ? '▲' : '▼';
    }

    const tooltipHtml = col.tooltip 
      ? `<span class="relative group inline-flex items-center ml-1 cursor-default" title="${col.tooltip}">
           <span class="w-3.5 h-3.5 rounded-full bg-slate-200 text-slate-500 inline-flex items-center justify-center text-[9px] font-bold leading-none select-none hover:bg-purple-100 hover:text-purple-700 transition-colors">i</span>
         </span>`
      : '';
    
    th.innerHTML = `${col.title}${tooltipHtml} <span id="sort_icon_${col.field}">${arrow}</span>`;
    tr.appendChild(th);
  });
}

function sortProducts(field, preventToggle = false) {
  if (!preventToggle) {
    if (currentSortField === field) {
      currentSortDirection = currentSortDirection === 'asc' ? 'desc' : 'asc';
    } else {
      currentSortField = field;
      currentSortDirection = (field === 'name' || field === 'sku' || field === 'supplierSku' || field === 'category') ? 'asc' : 'desc';
    }
  }

  renderProductTableHeaders();

  filteredProducts.sort((a, b) => {
    let valA = 0, valB = 0;
    if (field === 'sku') {
      return currentSortDirection === 'asc' 
        ? a.sku.localeCompare(b.sku, undefined, { numeric: true }) 
        : b.sku.localeCompare(a.sku, undefined, { numeric: true });
    }
    else if (field === 'supplierSku') {
      return currentSortDirection === 'asc' 
        ? (a.supplierSku || '').localeCompare(b.supplierSku || '', undefined, { numeric: true }) 
        : (b.supplierSku || '').localeCompare(a.supplierSku || '', undefined, { numeric: true });
    }
    else if (field === 'category') {
      return currentSortDirection === 'asc' 
        ? (a.category || '').localeCompare(b.category || '') 
        : (b.category || '').localeCompare(a.category || '');
    }
    else if (field === 'name') {
      return currentSortDirection === 'asc' 
        ? a.name.localeCompare(b.name) 
        : b.name.localeCompare(a.name);
    }
    else if (field === 'sold') { valA = a.soldQty; valB = b.soldQty; }
    else if (field === 'returned') { valA = a.returnedQty; valB = b.returnedQty; }
    else if (field === 'turnover') { 
      valA = skuIncludeReturns ? a.turnover : (a.salesTurnover || 0); 
      valB = skuIncludeReturns ? b.turnover : (b.salesTurnover || 0); 
    }
    else if (field === 'comm_acq') { 
      valA = skuIncludeReturns ? (a.commission + a.acquiring) : ((a.salesCommission || 0) + (a.salesAcquiring || 0)); 
      valB = skuIncludeReturns ? (b.commission + b.acquiring) : ((b.salesCommission || 0) + (b.salesAcquiring || 0)); 
    }
    else if (field === 'logistics') { valA = a.logistics || 0; valB = b.logistics || 0; }
    else if (field === 'cogs') {
      valA = a.soldQty * ((skuCogsMap[a.sku] || 0) + (skuFfMap[a.sku] || 0));
      valB = b.soldQty * ((skuCogsMap[b.sku] || 0) + (skuFfMap[b.sku] || 0));
    }
    else if (field === 'ad_spend') {
      valA = getProductAdSpend(a);
      valB = getProductAdSpend(b);
    }
    else if (field === 'tax') { 
      valA = skuIncludeReturns ? (a.taxSum || 0) : (a.salesTaxSum || 0); 
      valB = skuIncludeReturns ? (b.taxSum || 0) : (b.salesTaxSum || 0); 
    }
    else if (field === 'payout') {
      valA = getSkuProfit(a, skuIncludeReturns);
      valB = getSkuProfit(b, skuIncludeReturns);
    }
    else if (field === 'profit_unit') {
      valA = getSkuProfitPerUnit(a, skuIncludeReturns);
      valB = getSkuProfitPerUnit(b, skuIncludeReturns);
    }

    return currentSortDirection === 'asc' ? valA - valB : valB - valA;
  });

  currentPage = 1;
  renderProductTable();
}

function renderProductTable() {
  renderProductTableHeaders();

  const chkReturns = document.getElementById('chkIncludeReturns');
  if (chkReturns && chkReturns.checked !== skuIncludeReturns) {
    chkReturns.checked = skuIncludeReturns;
  }

  const tbody = document.getElementById('productTableBody');
  if (!tbody) return;
  tbody.innerHTML = '';

  const activeColCount = Object.values(skuTableColumns).filter(Boolean).length;

  if (filteredProducts.length > 0) {
    let totalSoldQty = 0;
    let totalReturnedQty = 0;
    let totalTurnover = 0;
    let totalCommAcq = 0;
    let totalLogisticsSum = 0;
    let totalCogsSum = 0;
    let totalAdSpendSum = 0;
    let totalTaxSum = 0;
    let totalProfit = 0;

    filteredProducts.forEach(p => {
      totalSoldQty += p.soldQty;
      totalReturnedQty += p.returnedQty;
      const itemTurnover = skuIncludeReturns ? p.turnover : (p.salesTurnover || 0);
      totalTurnover += itemTurnover;
      const commAcq = skuIncludeReturns 
        ? (p.commission + p.acquiring)
        : ((p.salesCommission || 0) + (p.salesAcquiring || 0));
      totalCommAcq += commAcq;
      const itemLogistics = (p.logistics || 0);
      totalLogisticsSum += itemLogistics;
      const unitCogs = skuCogsMap[p.sku] || 0;
      const unitFf = skuFfMap[p.sku] || 0;
      const itemCogs = p.soldQty * (unitCogs + unitFf);
      totalCogsSum += itemCogs;
      const itemAdSpend = getProductAdSpend(p);
      p.adSpend = itemAdSpend;
      totalAdSpendSum += itemAdSpend;
      const itemTax = skuIncludeReturns ? (p.taxSum || 0) : (p.salesTaxSum || 0);
      totalTaxSum += itemTax;
      const itemProfit = itemTurnover - commAcq - itemLogistics - itemCogs - itemTax - itemAdSpend;
      p.profit = itemProfit;
      totalProfit += itemProfit;
    });

    const summaryTr = document.createElement('tr');
    summaryTr.className = "bg-purple-50/90 border-b-2 border-purple-200 text-purple-950 font-bold text-xs shadow-sm select-none";
    
    let summaryCellsHTML = '';

    let labelColSpan = 0;
    if (skuTableColumns.sku) labelColSpan++;
    if (skuTableColumns.supplierSku) labelColSpan++;
    if (skuTableColumns.category) labelColSpan++;
    if (skuTableColumns.name) labelColSpan++;
    if (labelColSpan === 0) labelColSpan = 1;

    summaryCellsHTML += `<td class="py-3.5 pl-5 pr-1"></td>`;

    summaryCellsHTML += `
      <td class="py-3.5 px-5 uppercase tracking-wider font-extrabold text-[11px] text-purple-900" colspan="${labelColSpan}">
        <div class="flex items-center gap-1.5">
          <i data-lucide="sigma" class="w-4 h-4 text-purple-700"></i>
          ИТОГО СУММЫ (Товаров: ${filteredProducts.length}):
        </div>
      </td>
    `;

    if (skuTableColumns.sold) {
      summaryCellsHTML += `<td class="py-3.5 px-5 text-right text-emerald-700 font-extrabold">${totalSoldQty} шт</td>`;
    }
    if (skuTableColumns.returned) {
      summaryCellsHTML += `<td class="py-3.5 px-5 text-right text-rose-600 font-extrabold">${totalReturnedQty} шт</td>`;
    }
    if (skuTableColumns.turnover) {
      summaryCellsHTML += `<td class="py-3.5 px-5 text-right text-purple-950 font-extrabold">${formatCurrency(totalTurnover)}</td>`;
    }
    if (skuTableColumns.comm_acq) {
      summaryCellsHTML += `<td class="py-3.5 px-5 text-right text-purple-950 font-extrabold">${formatCurrency(totalCommAcq)}</td>`;
    }
    if (skuTableColumns.logistics) {
      summaryCellsHTML += `<td class="py-3.5 px-5 text-right text-purple-950 font-extrabold">${formatCurrency(totalLogisticsSum)}</td>`;
    }
    if (skuTableColumns.cogs) {
      summaryCellsHTML += `<td class="py-3.5 px-5 text-right text-purple-950 font-extrabold">${formatCurrency(totalCogsSum)}</td>`;
    }
    if (skuTableColumns.ad_spend) {
      summaryCellsHTML += `<td class="py-3.5 px-5 text-right text-purple-950 font-extrabold">${formatCurrency(totalAdSpendSum)}</td>`;
    }
    if (skuTableColumns.tax) {
      summaryCellsHTML += `<td class="py-3.5 px-5 text-right text-amber-800 font-extrabold">${formatCurrency(totalTaxSum)}</td>`;
    }
    if (skuTableColumns.profit_unit) {
      summaryCellsHTML += `<td class="py-3.5 px-5 text-right font-extrabold">${formatProfitPerUnitCell(totalProfit, totalSoldQty)}</td>`;
    }
    if (skuTableColumns.payout) {
      const profitColorClass = totalProfit >= 0 ? 'text-emerald-700' : 'text-rose-600';
      summaryCellsHTML += `<td class="py-3.5 px-5 text-right ${profitColorClass} font-extrabold">${formatCurrency(totalProfit)}</td>`;
    }

    summaryTr.innerHTML = summaryCellsHTML;
    tbody.appendChild(summaryTr);
  }

  const startIndex = (currentPage - 1) * itemsPerPage;
  const endIndex = Math.min(startIndex + itemsPerPage, filteredProducts.length);
  const paginatedList = filteredProducts.slice(startIndex, endIndex);

  paginatedList.forEach(p => {
    const itemTurnover = skuIncludeReturns ? p.turnover : (p.salesTurnover || 0);
    const commAcqSum = skuIncludeReturns 
      ? (p.commission + p.acquiring)
      : ((p.salesCommission || 0) + (p.salesAcquiring || 0));
    const itemLogistics = p.logistics || 0;
    const unitCogs = skuCogsMap[p.sku] || 0;
    const unitFf = skuFfMap[p.sku] || 0;
    const totalUnit = unitCogs + unitFf;
    const totalCogs = p.soldQty * totalUnit;
    const itemAdSpend = getProductAdSpend(p);
    const itemTax = skuIncludeReturns ? (p.taxSum || 0) : (p.salesTaxSum || 0);
    const itemProfit = p.profit !== undefined ? p.profit : (itemTurnover - commAcqSum - itemLogistics - totalCogs - itemTax - itemAdSpend);
    
    const cogsLabel = totalUnit > 0 
      ? `<span class="font-semibold text-slate-800">${formatCurrency(totalCogs)}</span>`
      : `<span class="text-slate-400 font-normal">Не указана</span>`;

    const adSpendLabel = itemAdSpend > 0
      ? `<span class="font-semibold text-rose-600">${formatCurrency(itemAdSpend)}</span>`
      : `<span class="text-slate-400 font-normal">0.00 ₽</span>`;

    const tr = document.createElement('tr');
    tr.className = "hover:bg-purple-50/50 transition-colors text-slate-700 text-xs group";

    let rowCellsHTML = `
      <td class="py-3 pl-5 pr-1 align-middle">
        <button type="button"
                class="w-6 h-6 inline-flex items-center justify-center rounded-md border border-slate-200 text-slate-400 bg-white hover:border-purple-300 hover:text-purple-600 hover:bg-purple-50 transition-colors"
                title="Открыть график динамики цен и продаж товара"
                onclick="event.stopPropagation(); openProductTimelineModal('${p.sku}')">
          <i data-lucide="square-arrow-up-right" class="w-3.5 h-3.5"></i>
        </button>
      </td>
    `;
    if (skuTableColumns.sku) {
      rowCellsHTML += `<td class="py-3 px-5 font-mono text-xs font-semibold text-slate-600">${p.sku}</td>`;
    }
    if (skuTableColumns.supplierSku) {
      rowCellsHTML += `<td class="py-3 px-5 font-mono text-xs text-slate-500">${p.supplierSku || '—'}</td>`;
    }
    if (skuTableColumns.category) {
      rowCellsHTML += `<td class="py-3 px-5 font-medium text-slate-600">${p.category || '—'}</td>`;
    }
    if (skuTableColumns.name) {
      rowCellsHTML += `<td class="py-3 px-5 max-w-xs truncate font-medium text-slate-800" title="${p.name}">${p.name}</td>`;
    }
    if (skuTableColumns.sold) {
      rowCellsHTML += `<td class="py-3 px-5 text-right font-semibold text-emerald-600">${p.soldQty} шт</td>`;
    }
    if (skuTableColumns.returned) {
      rowCellsHTML += `<td class="py-3 px-5 text-right font-semibold text-rose-500">${p.returnedQty} шт</td>`;
    }
    if (skuTableColumns.turnover) {
      rowCellsHTML += `<td class="py-3 px-5 text-right font-semibold">${formatCurrency(itemTurnover)}</td>`;
    }
    if (skuTableColumns.comm_acq) {
      rowCellsHTML += `<td class="py-3 px-5 text-right text-slate-600 font-medium">${formatCurrency(commAcqSum)}</td>`;
    }
    if (skuTableColumns.logistics) {
      rowCellsHTML += `<td class="py-3 px-5 text-right text-slate-600 font-medium">${formatCurrency(p.logistics || 0)}</td>`;
    }
    if (skuTableColumns.cogs) {
      rowCellsHTML += `<td class="py-3 px-5 text-right">${cogsLabel}</td>`;
    }
    if (skuTableColumns.ad_spend) {
      rowCellsHTML += `<td class="py-3 px-5 text-right">${adSpendLabel}</td>`;
    }
    if (skuTableColumns.tax) {
      rowCellsHTML += `<td class="py-3 px-5 text-right font-medium text-amber-800">${formatCurrency(itemTax)}</td>`;
    }
    if (skuTableColumns.profit_unit) {
      rowCellsHTML += `<td class="py-3 px-5 text-right font-semibold">${formatProfitPerUnitCell(itemProfit, p.soldQty)}</td>`;
    }
    if (skuTableColumns.payout) {
      const profitCellClass = itemProfit >= 0 ? 'text-emerald-600 font-bold' : 'text-rose-600 font-bold';
      rowCellsHTML += `<td class="py-3 px-5 text-right ${profitCellClass}">${formatCurrency(itemProfit)}</td>`;
    }

    tr.innerHTML = rowCellsHTML;
    tbody.appendChild(tr);
  });

  if (filteredProducts.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="${(activeColCount || 8) + 1}" class="py-12 text-center text-slate-400">Товары с реальным финансовым оборотом не найдены</td>
      </tr>
    `;
    setText('tablePaginationInfo', "Показано 0-0 из 0 товаров");
  } else {
    setText('tablePaginationInfo', `Показано ${startIndex + 1}-${endIndex} из ${filteredProducts.length} товаров`);
  }

  const prevBtn = document.getElementById('btnPrevPage');
  if (prevBtn) prevBtn.disabled = currentPage === 1;

  const nextBtn = document.getElementById('btnNextPage');
  if (nextBtn) nextBtn.disabled = endIndex >= filteredProducts.length;
  if (window.lucide) lucide.createIcons();
}

function exportSKUTableCSV() {
  if (productsList.length === 0) return;
  
  let csvContent = "\uFEFF"; 
  csvContent += "Артикул WB (D);Артикул продавца (F);Категория (C);Название (G);Продано (шт);Возвраты (шт);Сумма выкупа (T);Комиссия и Эквайринг;Логистика (AK);Себестоимость;Реклама (₽);Налог (₽);Прибыль / шт;Чистая прибыль\r\n";
  
  productsList.forEach(p => {
    const itemTurnover = skuIncludeReturns ? p.turnover : (p.salesTurnover || 0);
    const commAcqSum = skuIncludeReturns 
      ? (p.commission + p.acquiring)
      : ((p.salesCommission || 0) + (p.salesAcquiring || 0));
    const itemLogistics = p.logistics || 0;
    const unitCogs = skuCogsMap[p.sku] || 0;
    const unitFf = skuFfMap[p.sku] || 0;
    const totalCogs = p.soldQty * (unitCogs + unitFf);
    const itemAdSpend = getProductAdSpend(p);
    const taxVal = skuIncludeReturns ? (p.taxSum || 0) : (p.salesTaxSum || 0);
    const itemProfit = p.profit !== undefined ? p.profit : (itemTurnover - commAcqSum - itemLogistics - totalCogs - taxVal - itemAdSpend);

    const row = [
      `"${p.sku.replace(/"/g, '""')}"`,
      `"${(p.supplierSku || '—').replace(/"/g, '""')}"`,
      `"${(p.category || '—').replace(/"/g, '""')}"`,
      `"${p.name.replace(/"/g, '""')}"`,
      p.soldQty,
      p.returnedQty,
      itemTurnover.toFixed(2),
      commAcqSum.toFixed(2),
      (p.logistics || 0).toFixed(2),
      totalCogs.toFixed(2),
      itemAdSpend.toFixed(2),
      taxVal.toFixed(2),
      p.soldQty > 0 ? (itemProfit / p.soldQty).toFixed(2) : '',
      itemProfit.toFixed(2)
    ];
    csvContent += row.join(";") + "\r\n";
  });

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.setAttribute("href", url);
  link.setAttribute("download", `Анализ_SKU_WB_${new Date().toISOString().slice(0,10)}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
