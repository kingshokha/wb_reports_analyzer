/**
 * WB Finance Analytics - Individual SKU Timeline Modal & Multi-Metric Chart
 */

let skuTimelineChart = null;
let currentTimelineSku = null;

// Respects the "Учитывать возвраты" toggle from the SKU tab
function timelineIncludesReturns() {
  return typeof skuIncludeReturns === 'undefined' ? true : !!skuIncludeReturns;
}

function getTimelineTaxRate() {
  const pct = globalStats && !isNaN(globalStats.taxRatePercent) ? globalStats.taxRatePercent : 6;
  return pct / 100;
}

// Per-day metrics, either net of returns or sales-only
function getTimelineDayValues(day) {
  const withReturns = timelineIncludesReturns();
  const sppSum = withReturns ? (day.sppSum || 0) : (day.salesSppSum || 0);
  const sppCount = withReturns ? (day.sppCount || 0) : (day.salesSppCount || 0);
  const pricePSum = withReturns ? (day.pricePSum || 0) : (day.salesPricePSum || 0);
  const pricePCount = withReturns ? (day.pricePCount || 0) : (day.salesPricePCount || 0);
  const commPctSum = withReturns ? (day.commPctSum || 0) : (day.salesCommPctSum || 0);
  const commPctCount = withReturns ? (day.commPctCount || 0) : (day.salesCommPctCount || 0);
  return {
    turnoverT: withReturns ? (day.turnoverT || 0) : (day.salesTurnoverT || 0),
    retailSumO: withReturns ? (day.retailSumO || 0) : (day.salesRetailSumO || 0),
    pricePSum: pricePSum,
    pricePCount: pricePCount,
    // средняя цена для клиента за день, а не сумма цен по строкам отчета
    pricePAvg: pricePCount > 0 ? (pricePSum / pricePCount) : 0,
    payableAH: withReturns ? (day.payableAH || 0) : (day.salesPayableAH || 0),
    logisticsAK: day.logisticsAK || 0,
    adSpend: day.adSpend || 0,
    commission: withReturns ? (day.commission || 0) : (day.salesCommission || 0),
    // средняя ставка комиссии WB (кВВ, столбец X) за день
    commPercent: commPctCount > 0 ? (commPctSum / commPctCount) : 0,
    soldQty: day.soldQty || 0,
    returnedQty: day.returnedQty || 0,
    sppPercent: sppCount > 0 ? (sppSum / sppCount) : 0
  };
}

// Комиссия WB за день, делённая на проданные за этот день штуки
function getTimelineDayCommissionPerUnit(day) {
  const v = getTimelineDayValues(day);
  if (v.soldQty <= 0) return 0;
  return v.commission / v.soldQty;
}

function getTimelineDayProfit(day, unitCogsVal, unitFfVal) {
  const v = getTimelineDayValues(day);
  const dayCogs = v.soldQty * (unitCogsVal + unitFfVal);
  const dayTax = v.retailSumO * getTimelineTaxRate();
  return v.payableAH - v.logisticsAK - dayCogs - dayTax - v.adSpend;
}

// Прибыль за день, делённая на проданные за этот день штуки
function getTimelineDayProfitPerUnit(day, unitCogsVal, unitFfVal) {
  const soldQty = day.soldQty || 0;
  if (soldQty <= 0) return 0;
  return getTimelineDayProfit(day, unitCogsVal, unitFfVal) / soldQty;
}

function openProductTimelineModal(sku) {
  if (!sku) return;
  currentTimelineSku = String(sku).trim();

  let prod = null;
  if (globalStats && globalStats.products) {
    prod = globalStats.products[currentTimelineSku] || globalStats.products[sku];
  }
  if (!prod && Array.isArray(productsList)) {
    prod = productsList.find(p => String(p.sku).trim() === currentTimelineSku || p.sku === sku);
  }

  if (!prod) {
    console.warn("Product not found for SKU:", sku);
    return;
  }

  // Set modal header info
  const titleEl = document.getElementById('skuModalTitle');
  const badgeEl = document.getElementById('skuModalBadge');
  const subEl = document.getElementById('skuModalSubtitle');

  if (titleEl) titleEl.innerText = prod.name || 'Без названия';
  if (badgeEl) badgeEl.innerText = `SKU WB: ${prod.sku}`;
  if (subEl) {
    const suppText = prod.supplierSku && prod.supplierSku !== '—' ? ` | Арт. продавца: ${prod.supplierSku}` : '';
    const catText = prod.category && prod.category !== '—' ? ` | Категория: ${prod.category}` : '';
    subEl.innerText = `Детализация по дням${suppText}${catText}`;
  }

  // Populate KPI summary cards
  renderSkuModalKpis(prod);

  // Show modal & lock scroll
  const modal = document.getElementById('modalProductTimeline');
  if (modal) {
    modal.classList.remove('hidden');
    lockBodyScroll();
  }

  // Draw chart
  updateSkuTimelineChart();

  if (window.lucide) lucide.createIcons();
}

function closeProductTimelineModal() {
  const modal = document.getElementById('modalProductTimeline');
  if (modal) {
    modal.classList.add('hidden');
    unlockBodyScroll();
  }
  currentTimelineSku = null;
}

function toggleAllSkuTimelineMetrics(selectAll) {
  const chkIds = ['chkSkuT', 'chkSkuAvgT', 'chkSkuP', 'chkSkuW', 'chkSkuAH', 'chkSkuAK', 'chkSkuAd', 'chkSkuSold', 'chkSkuReturned', 'chkSkuProfit', 'chkSkuAvgProfit', 'chkSkuAvgCommission', 'chkSkuAvgCommissionPct'];
  chkIds.forEach(id => {
    const chk = document.getElementById(id);
    if (chk) chk.checked = selectAll;
  });
  updateSkuTimelineChart();
}

function renderSkuModalKpis(prod, customDaysCount = null) {
  const container = document.getElementById('skuModalKpiCards');
  const avgContainer = document.getElementById('skuModalAvgCards');
  if (!container && !avgContainer) return;

  const unitCogs = skuCogsMap[prod.sku] || 0;
  const unitFf = skuFfMap[prod.sku] || 0;
  const totalCogs = prod.soldQty * (unitCogs + unitFf);
  const adSpend = getProductAdSpend ? getProductAdSpend(prod) : (prod.adSpend || 0);

  // "Учитывать возвраты": either net of returns or sales-only
  const withReturns = timelineIncludesReturns();
  const periodTurnover = withReturns ? (prod.turnover || 0) : (prod.salesTurnover || 0);
  const periodPayout = withReturns ? (prod.payout || 0) : (prod.salesPayout || 0);

  // Period totals
  if (container) {
    container.innerHTML = `
      <div class="bg-purple-50/70 p-2.5 rounded-2xl border border-purple-100 space-y-0.5">
        <div class="text-[10px] text-purple-700 font-semibold uppercase tracking-wider">Выкупы (T)</div>
        <div class="text-xs sm:text-sm font-black text-purple-900">${formatCurrency(periodTurnover)}</div>
      </div>
      <div class="bg-indigo-50/70 p-2.5 rounded-2xl border border-indigo-100 space-y-0.5">
        <div class="text-[10px] text-indigo-700 font-semibold uppercase tracking-wider">Продано</div>
        <div class="text-xs sm:text-sm font-black text-indigo-900">${prod.soldQty} шт</div>
      </div>
      <div class="bg-rose-50/70 p-2.5 rounded-2xl border border-rose-100 space-y-0.5">
        <div class="text-[10px] text-rose-700 font-semibold uppercase tracking-wider">Возвраты</div>
        <div class="text-xs sm:text-sm font-black text-rose-900">${prod.returnedQty} шт</div>
      </div>
      <div class="bg-amber-50/70 p-2.5 rounded-2xl border border-amber-100 space-y-0.5">
        <div class="text-[10px] text-amber-700 font-semibold uppercase tracking-wider">К перечислению (AH)</div>
        <div class="text-xs sm:text-sm font-black text-amber-900">${formatCurrency(periodPayout)}</div>
      </div>
      <div class="bg-rose-50/70 p-2.5 rounded-2xl border border-rose-100 space-y-0.5">
        <div class="text-[10px] text-rose-700 font-semibold uppercase tracking-wider">Логистика (AK)</div>
        <div class="text-xs font-black text-rose-900">${formatCurrency(prod.logistics || 0)}</div>
      </div>
      <div class="bg-emerald-50/70 p-2.5 rounded-2xl border border-emerald-100 space-y-0.5">
        <div class="text-[10px] text-emerald-700 font-semibold uppercase tracking-wider">Реклама API</div>
        <div class="text-xs sm:text-sm font-black text-emerald-900">${formatCurrency(adSpend)}</div>
      </div>
    `;
  }

  // Calculate Averages for the period
  let daysCount = 0;
  let sppSumTotal = 0;
  let sppCountTotal = 0;

  if (prod.dailyTimeline) {
    const dates = Object.keys(prod.dailyTimeline);
    daysCount = customDaysCount !== null ? customDaysCount : dates.length;
    dates.forEach(dKey => {
      const day = prod.dailyTimeline[dKey];
      const daySppSum = withReturns ? (day.sppSum || 0) : (day.salesSppSum || 0);
      const daySppCount = withReturns ? (day.sppCount || 0) : (day.salesSppCount || 0);
      if (daySppCount > 0) {
        sppSumTotal += daySppSum;
        sppCountTotal += daySppCount;
      }
    });
  }

  let totalPSum = 0;
  let totalPCount = 0;
  if (prod.dailyTimeline) {
    Object.values(prod.dailyTimeline).forEach(d => {
      const dayPSum = withReturns ? (d.pricePSum || 0) : (d.salesPricePSum || 0);
      const dayPCount = withReturns ? (d.pricePCount || 0) : (d.salesPricePCount || 0);
      if (dayPCount > 0) {
        totalPSum += dayPSum;
        totalPCount += dayPCount;
      }
    });
  }

  const avgSppPercent = sppCountTotal > 0 ? (sppSumTotal / sppCountTotal) : 0;
  const avgPayableAHPerUnit = prod.soldQty > 0 ? (periodPayout / prod.soldQty) : 0;
  const avgLogisticsPerUnit = prod.soldQty > 0 ? ((prod.logistics || 0) / prod.soldQty) : 0;
  const avgSalesPerDay = daysCount > 0 ? (prod.soldQty / daysCount) : 0;
  const avgReturnsPerDay = daysCount > 0 ? (prod.returnedQty / daysCount) : 0;
  const avgTurnoverPerUnit = prod.soldQty > 0 ? (periodTurnover / prod.soldQty) : 0;

  const periodCommission = withReturns ? (prod.commission || 0) : (prod.salesCommission || 0);
  const avgCommissionPerUnit = prod.soldQty > 0 ? (periodCommission / prod.soldQty) : 0;

  const totalTax = withReturns ? (prod.taxSum || 0) : (prod.salesTaxSum || 0);
  const totalNetProfit = periodPayout - (prod.logistics || 0) - totalCogs - totalTax - adSpend;
  const avgProfitPerUnit = prod.soldQty > 0 ? (totalNetProfit / prod.soldQty) : 0;
  const avgProfitPerDay = daysCount > 0 ? (totalNetProfit / daysCount) : 0;
  const profitColorClass = totalNetProfit >= 0 ? 'text-emerald-700' : 'text-rose-600';

  if (avgContainer) {
    avgContainer.innerHTML = `
      <div class="bg-white p-2.5 rounded-2xl border border-purple-200/80 space-y-0.5 shadow-2xs">
        <div class="text-[10px] text-purple-700 font-bold uppercase tracking-wider">Ср. цена выкупа (T)</div>
        <div class="text-xs font-extrabold text-purple-900">${formatCurrency(avgTurnoverPerUnit)} / шт</div>
      </div>

      <div class="bg-white p-2.5 rounded-2xl border border-blue-200/80 space-y-0.5 shadow-2xs">
        <div class="text-[10px] text-blue-700 font-bold uppercase tracking-wider">Ср. цена (P)</div>
        <div class="text-xs font-extrabold text-blue-900">${formatCurrency(prod.soldQty > 0 ? (totalPSum / prod.soldQty) : (totalPCount > 0 ? totalPSum / totalPCount : 0))} / шт</div>
      </div>

      <div class="bg-white p-2.5 rounded-2xl border border-emerald-200/80 space-y-0.5 shadow-2xs">
        <div class="text-[10px] text-emerald-700 font-bold uppercase tracking-wider">Ср. прибыль / день</div>
        <div class="text-xs font-extrabold ${profitColorClass}">${formatCurrency(avgProfitPerDay)}</div>
      </div>

      <div class="bg-white p-2.5 rounded-2xl border border-emerald-200/80 space-y-0.5 shadow-2xs">
        <div class="text-[10px] text-emerald-700 font-bold uppercase tracking-wider">Ср. прибыль / шт</div>
        <div class="text-xs font-extrabold ${profitColorClass}">${formatCurrency(avgProfitPerUnit)} / шт</div>
      </div>

      <div class="bg-white p-2.5 rounded-2xl border border-emerald-200/80 space-y-0.5 shadow-2xs">
        <div class="text-[10px] text-emerald-700 font-bold uppercase tracking-wider">Ср. СПП % (W)</div>
        <div class="text-xs font-extrabold text-emerald-900">${avgSppPercent.toFixed(1)}%</div>
      </div>

      <div class="bg-white p-2.5 rounded-2xl border border-amber-200/80 space-y-0.5 shadow-2xs">
        <div class="text-[10px] text-amber-700 font-bold uppercase tracking-wider">Ср. Выплата (AH)</div>
        <div class="text-xs font-extrabold text-amber-900">${formatCurrency(avgPayableAHPerUnit)} / шт</div>
      </div>

      <div class="bg-white p-2.5 rounded-2xl border border-pink-200/80 space-y-0.5 shadow-2xs" title="Комиссия WB (кВВ) за период, делённая на проданные штуки. Эквайринг не входит.">
        <div class="text-[10px] text-pink-700 font-bold uppercase tracking-wider">Ср. комиссия</div>
        <div class="text-xs font-extrabold text-pink-900">${formatCurrency(avgCommissionPerUnit)} / шт</div>
      </div>

      <div class="bg-white p-2.5 rounded-2xl border border-rose-200/80 space-y-0.5 shadow-2xs">
        <div class="text-[10px] text-rose-700 font-bold uppercase tracking-wider">Ср. Логистика (AK)</div>
        <div class="text-xs font-extrabold text-rose-900">${formatCurrency(avgLogisticsPerUnit)} / ед</div>
      </div>

      <div class="bg-white p-2.5 rounded-2xl border border-indigo-200/80 space-y-0.5 shadow-2xs">
        <div class="text-[10px] text-indigo-700 font-bold uppercase tracking-wider">Продаж в день</div>
        <div class="text-xs font-extrabold text-indigo-900">${avgSalesPerDay.toFixed(1)} шт/день</div>
      </div>

      <div class="bg-white p-2.5 rounded-2xl border border-rose-200/80 space-y-0.5 shadow-2xs">
        <div class="text-[10px] text-rose-600 font-bold uppercase tracking-wider">Возвратов в день</div>
        <div class="text-xs font-extrabold text-rose-800">${avgReturnsPerDay.toFixed(1)} шт/день</div>
      </div>
    `;
  }
}


function updateSkuTimelineChart() {
  if (!currentTimelineSku) return;

  let prod = null;
  if (globalStats && globalStats.products) {
    prod = globalStats.products[currentTimelineSku];
  }

  const canvas = document.getElementById('chartSkuTimeline');
  if (!canvas) return;

  if (skuTimelineChart) {
    skuTimelineChart.destroy();
    skuTimelineChart = null;
  }

  if (!prod) return;

  const allReportDates = Object.keys(globalStats.dailyTimeline || {}).sort();
  const baseDates = allReportDates.length > 0 ? allReportDates : Object.keys(prod.dailyTimeline || {}).sort();

  // Active checkbox states
  const showT = document.getElementById('chkSkuT')?.checked || false;
  const showAvgT = document.getElementById('chkSkuAvgT')?.checked || false;
  const showP = document.getElementById('chkSkuP')?.checked || false;
  const showW = document.getElementById('chkSkuW')?.checked || false;
  const showAH = document.getElementById('chkSkuAH')?.checked || false;
  const showAK = document.getElementById('chkSkuAK')?.checked || false;
  const showAd = document.getElementById('chkSkuAd')?.checked || false;
  const showSold = document.getElementById('chkSkuSold')?.checked || false;
  const showReturned = document.getElementById('chkSkuReturned')?.checked || false;
  const showProfit = document.getElementById('chkSkuProfit')?.checked || false;
  const showAvgProfit = document.getElementById('chkSkuAvgProfit')?.checked || false;
  const showAvgCommission = document.getElementById('chkSkuAvgCommission')?.checked || false;
  const showAvgCommissionPct = document.getElementById('chkSkuAvgCommissionPct')?.checked || false;

  const unitCogsVal = typeof getProductUnitCogs === 'function' ? getProductUnitCogs(prod.sku, prod.supplierSku) : (skuCogsMap[prod.sku] || 0);
  const unitFfVal = typeof getProductUnitFf === 'function' ? getProductUnitFf(prod.sku, prod.supplierSku) : (skuFfMap[prod.sku] || 0);

  const hideZeros = document.getElementById('chkSkuHideZeroDays')?.checked || false;

  let sortedDates = baseDates;
  if (hideZeros) {
    sortedDates = baseDates.filter(dKey => {
      const day = prod.dailyTimeline ? prod.dailyTimeline[dKey] : null;
      if (!day) return false;

      let hasActiveMetric = false;
      const v = getTimelineDayValues(day);

      if (showT && Math.abs(v.turnoverT) > 0) hasActiveMetric = true;
      if (showAvgT && v.soldQty > 0 && Math.abs(v.turnoverT) > 0) hasActiveMetric = true;
      if (showP && Math.abs(v.pricePAvg) > 0) hasActiveMetric = true;
      if (showW && Math.abs(v.sppPercent) > 0) hasActiveMetric = true;
      if (showAH && Math.abs(v.payableAH) > 0) hasActiveMetric = true;
      if (showAK && Math.abs(v.logisticsAK) > 0) hasActiveMetric = true;
      if (showAd && v.adSpend > 0) hasActiveMetric = true;
      if (showSold && v.soldQty > 0) hasActiveMetric = true;
      if (showReturned && v.returnedQty > 0) hasActiveMetric = true;

      if (showProfit && Math.abs(getTimelineDayProfit(day, unitCogsVal, unitFfVal)) > 0) {
        hasActiveMetric = true;
      }

      if (showAvgProfit && Math.abs(getTimelineDayProfitPerUnit(day, unitCogsVal, unitFfVal)) > 0) {
        hasActiveMetric = true;
      }

      if (showAvgCommission && Math.abs(getTimelineDayCommissionPerUnit(day)) > 0) {
        hasActiveMetric = true;
      }

      if (showAvgCommissionPct && Math.abs(v.commPercent) > 0) hasActiveMetric = true;

      return hasActiveMetric;
    });
  }

  // Render KPIs using active days count
  renderSkuModalKpis(prod, sortedDates.length);

  if (sortedDates.length === 0) return;

  const labels = sortedDates.map(dKey => {
    if (prod.dailyTimeline && prod.dailyTimeline[dKey] && prod.dailyTimeline[dKey].dateFormatted) {
      return prod.dailyTimeline[dKey].dateFormatted;
    }
    if (globalStats.dailyTimeline && globalStats.dailyTimeline[dKey] && globalStats.dailyTimeline[dKey].dateFormatted) {
      return globalStats.dailyTimeline[dKey].dateFormatted;
    }
    const parsed = parseDate(dKey);
    return parsed ? formatDate(parsed) : dKey;
  });

  // Extract metric arrays
  const dataT = [];          // T: Выкуп ₽ (Left Y)
  const dataAvgT = [];       // Ср. цена выкупа T ₽ (Left Y)
  const dataP = [];          // P: Ср. цена для клиента ₽ (Left Y)
  const dataW = [];          // W: СПП % (Right Y1)
  const dataAH = [];         // AH: К перечислению ₽ (Left Y)
  const dataAK = [];         // AK: Логистика ₽ (Right Y1)
  const dataAd = [];         // Реклама API ₽ (Right Y1)
  const dataSold = [];       // Продажи шт (Right Y1)
  const dataReturned = [];   // Возвраты шт (Right Y1)
  const dataProfit = [];     // Чистая прибыль ₽ (Left Y)
  const dataAvgProfit = [];  // Ср. прибыль ₽/шт (Left Y)
  const dataAvgComm = [];    // Ср. комиссия ₽/шт (Left Y)
  const dataAvgCommPct = []; // Ср. комиссия % (Right Y1)

  sortedDates.forEach(dKey => {
    const day = (prod.dailyTimeline && prod.dailyTimeline[dKey]) ? prod.dailyTimeline[dKey] : {};
    const v = getTimelineDayValues(day);

    dataT.push(v.turnoverT);

    const dayAvgT = v.soldQty > 0 ? (v.turnoverT / v.soldQty) : 0;
    dataAvgT.push(Math.round(dayAvgT * 100) / 100);

    // Средняя цена для клиента (столбец P) за этот день
    dataP.push(Math.round(v.pricePAvg * 100) / 100);

    // Calculate SPP W
    dataW.push(Math.round(v.sppPercent * 10) / 10);

    dataAH.push(v.payableAH);
    dataAK.push(v.logisticsAK);
    dataAd.push(Math.round(v.adSpend * 100) / 100);
    dataSold.push(v.soldQty);
    dataReturned.push(v.returnedQty);

    dataProfit.push(Math.round(getTimelineDayProfit(day, unitCogsVal, unitFfVal) * 100) / 100);
    dataAvgProfit.push(Math.round(getTimelineDayProfitPerUnit(day, unitCogsVal, unitFfVal) * 100) / 100);
    dataAvgComm.push(Math.round(getTimelineDayCommissionPerUnit(day) * 100) / 100);
    dataAvgCommPct.push(Math.round(v.commPercent * 10) / 10);
  });

  const datasets = [];



  if (showT) {
    datasets.push({
      label: 'Выкупы T (₽)',
      data: dataT,
      borderColor: '#9333ea', // purple-600
      backgroundColor: '#9333ea',
      yAxisID: 'y',
      tension: 0.25,
      borderWidth: 2.5,
      borderDash: [],
      pointStyle: 'circle',
      pointRadius: 4,
      pointHoverRadius: 6
    });
  }

  if (showAvgT) {
    datasets.push({
      label: 'Ср. цена выкупа T (₽)',
      data: dataAvgT,
      borderColor: '#7c3aed', // violet-600
      backgroundColor: '#7c3aed',
      yAxisID: 'y',
      tension: 0.25,
      borderWidth: 2.5,
      borderDash: [],
      pointStyle: 'circle',
      pointRadius: 4,
      pointHoverRadius: 6
    });
  }

  if (showP) {
    datasets.push({
      label: 'Ср. цена для клиента P (₽)',
      data: dataP,
      borderColor: '#2563eb', // blue-600
      backgroundColor: '#2563eb',
      yAxisID: 'y',
      tension: 0.25,
      borderWidth: 2.5,
      borderDash: [],
      pointStyle: 'circle',
      pointRadius: 4,
      pointHoverRadius: 6
    });
  }

  if (showAH) {
    datasets.push({
      label: 'К перечислению AH (₽)',
      data: dataAH,
      borderColor: '#d97706', // amber-600
      backgroundColor: '#d97706',
      yAxisID: 'y',
      tension: 0.25,
      borderWidth: 2.5,
      borderDash: [],
      pointStyle: 'circle',
      pointRadius: 4,
      pointHoverRadius: 6
    });
  }

  if (showW) {
    datasets.push({
      label: 'СПП W (%)',
      data: dataW,
      borderColor: '#059669', // emerald-600
      backgroundColor: '#059669',
      yAxisID: 'y1',
      tension: 0.25,
      borderWidth: 2,
      borderDash: [],
      pointStyle: 'circle',
      pointRadius: 4,
      pointHoverRadius: 6
    });
  }

  if (showAK) {
    datasets.push({
      label: 'Логистика AK (₽)',
      data: dataAK,
      borderColor: '#dc2626', // rose-600
      backgroundColor: '#dc2626',
      yAxisID: 'y1',
      tension: 0.25,
      borderWidth: 2,
      borderDash: [],
      pointStyle: 'circle',
      pointRadius: 4,
      pointHoverRadius: 6
    });
  }

  if (showAd) {
    datasets.push({
      label: 'Реклама API (₽)',
      data: dataAd,
      borderColor: '#0891b2', // cyan-600
      backgroundColor: '#0891b2',
      yAxisID: 'y1',
      tension: 0.25,
      borderWidth: 2,
      borderDash: [],
      pointStyle: 'circle',
      pointRadius: 4,
      pointHoverRadius: 6
    });
  }

  if (showSold) {
    datasets.push({
      label: 'Продано (шт)',
      data: dataSold,
      borderColor: '#4f46e5', // indigo-600
      backgroundColor: '#4f46e5',
      yAxisID: 'y1',
      tension: 0.25,
      borderWidth: 2,
      borderDash: [],
      pointStyle: 'circle',
      pointRadius: 4,
      pointHoverRadius: 6
    });
  }

  if (showReturned) {
    datasets.push({
      label: 'Возвраты (шт)',
      data: dataReturned,
      borderColor: '#f43f5e', // rose-500
      backgroundColor: '#f43f5e',
      yAxisID: 'y1',
      tension: 0.25,
      borderWidth: 2,
      borderDash: [],
      pointStyle: 'circle',
      pointRadius: 4,
      pointHoverRadius: 6
    });
  }

  if (showProfit) {
    datasets.push({
      label: 'Чистая прибыль (₽)',
      data: dataProfit,
      borderColor: '#059669', // emerald-600
      backgroundColor: '#059669',
      yAxisID: 'y',
      tension: 0.25,
      borderWidth: 2.5,
      borderDash: [],
      pointStyle: 'circle',
      pointRadius: 4,
      pointHoverRadius: 6
    });
  }

  if (showAvgProfit) {
    datasets.push({
      label: 'Ср. прибыль / шт (₽)',
      data: dataAvgProfit,
      borderColor: '#0d9488', // teal-600
      backgroundColor: '#0d9488',
      yAxisID: 'y',
      tension: 0.25,
      borderWidth: 2.5,
      borderDash: [],
      pointStyle: 'circle',
      pointRadius: 4,
      pointHoverRadius: 6
    });
  }

  if (showAvgCommission) {
    datasets.push({
      label: 'Ср. комиссия / шт (₽)',
      data: dataAvgComm,
      borderColor: '#db2777', // pink-600
      backgroundColor: '#db2777',
      yAxisID: 'y',
      tension: 0.25,
      borderWidth: 2.5,
      borderDash: [],
      pointStyle: 'circle',
      pointRadius: 4,
      pointHoverRadius: 6
    });
  }

  if (showAvgCommissionPct) {
    datasets.push({
      label: 'Ср. комиссия (%)',
      data: dataAvgCommPct,
      borderColor: '#a21caf', // fuchsia-700
      backgroundColor: '#a21caf',
      yAxisID: 'y1',
      tension: 0.25,
      borderWidth: 2,
      borderDash: [],
      pointStyle: 'circle',
      pointRadius: 4,
      pointHoverRadius: 6
    });
  }

  const verticalHoverLinePlugin = {
    id: 'verticalHoverLine',
    afterDraw: (chart) => {
      if (chart.tooltip?._active && chart.tooltip._active.length) {
        const activePoint = chart.tooltip._active[0];
        const ctx = chart.ctx;
        const x = activePoint.element.x;
        const topY = chart.scales.y.top;
        const bottomY = chart.scales.y.bottom;

        ctx.save();
        ctx.beginPath();
        ctx.setLineDash([4, 4]);
        ctx.moveTo(x, topY);
        ctx.lineTo(x, bottomY);
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = 'rgba(147, 51, 234, 0.65)'; // purple dashed line
        ctx.stroke();
        ctx.restore();
      }
    }
  };

  // Collect all data values for left and right axes to synchronize zero lines
  const leftValues = [];
  const rightValues = [];

  datasets.forEach(ds => {
    if (ds.yAxisID === 'y1') {
      ds.data.forEach(v => {
        if (typeof v === 'number' && !isNaN(v)) rightValues.push(v);
      });
    } else {
      ds.data.forEach(v => {
        if (typeof v === 'number' && !isNaN(v)) leftValues.push(v);
      });
    }
  });

  const minL = leftValues.length > 0 ? Math.min(0, ...leftValues) : 0;
  const maxL = leftValues.length > 0 ? Math.max(1, ...leftValues) : 1;

  const minR = rightValues.length > 0 ? Math.min(0, ...rightValues) : 0;
  const maxR = rightValues.length > 0 ? Math.max(1, ...rightValues) : 1;

  let finalMinL = 0;
  let finalMaxL = maxL * 1.1;
  let finalMinR = 0;
  let finalMaxR = maxR * 1.1;

  // Zero-synchronization (Option A)
  if (minL < 0 || minR < 0) {
    const ratioL = Math.abs(minL) / (maxL || 1);
    const ratioR = Math.abs(minR) / (maxR || 1);
    const targetRatio = Math.max(ratioL, ratioR);

    finalMinL = -targetRatio * maxL * 1.05;
    finalMaxL = maxL * 1.05;

    finalMinR = -targetRatio * maxR * 1.05;
    finalMaxR = maxR * 1.05;
  }

  const ctx = canvas.getContext('2d');
  skuTimelineChart = new Chart(ctx, {
    type: 'line',
    data: {
      labels: labels,
      datasets: datasets
    },
    plugins: [verticalHoverLinePlugin],
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: false, // Instantaneous display
      interaction: {
        mode: 'index',
        intersect: false
      },
      plugins: {
        legend: {
          display: false
        },
        tooltip: {
          padding: 10,
          backgroundColor: 'rgba(15, 23, 42, 0.9)',
          titleFont: { size: 12, weight: 'bold' },
          bodyFont: { size: 11 },
          callbacks: {
            label: function(context) {
              let label = context.dataset.label || '';
              if (label) label += ': ';
              if (context.parsed.y !== null) {
                if (label.includes('(шт)')) {
                  label += context.parsed.y + ' шт';
                } else if (label.includes('(%)')) {
                  label += context.parsed.y + '%';
                } else {
                  label += formatCurrency(context.parsed.y);
                }
              }
              return label;
            }
          }
        }
      },
      scales: {
        x: {
          grid: { display: false },
          ticks: { font: { size: 10 } }
        },
        y: {
          type: 'linear',
          display: true,
          position: 'left',
          min: finalMinL,
          max: finalMaxL,
          title: {
            display: true,
            text: 'Суммы (Выкуп, Цена, Выплата, Прибыль) ₽',
            color: '#64748b',
            font: { size: 10, weight: 'bold' }
          },
          grid: { color: 'rgba(226, 232, 240, 0.6)' },
          ticks: {
            font: { size: 10 },
            callback: function(value) {
              return formatCurrency(value);
            }
          }
        },
        y1: {
          type: 'linear',
          display: true,
          position: 'right',
          min: finalMinR,
          max: finalMaxR,
          title: {
            display: true,
            text: 'Мелкие суммы / Штуки / %',
            color: '#64748b',
            font: { size: 10, weight: 'bold' }
          },
          grid: { drawOnChartArea: false },
          ticks: { font: { size: 10 } }
        }
      }
    }
  });
}
