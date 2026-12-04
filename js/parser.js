/**
 * WB Finance Analytics - File Parser & Excel Data Processor
 */

let isSidebarDrawerMode = false;

function enableDrawerSidebar() {
  const aside = document.getElementById('sidebarContainer');
  const headerClose = document.getElementById('sidebarHeaderClose');
  const toggleBtn = document.getElementById('btnToggleSidebar');

  if (!aside) return;
  isSidebarDrawerMode = true;

  aside.className = "fixed inset-y-0 left-0 z-50 w-80 sm:w-96 bg-white border-r border-slate-200 shadow-2xl p-6 space-y-6 overflow-y-auto custom-scrollbar transition-transform duration-300 transform -translate-x-full";
  
  closeSidebarDrawer();

  if (headerClose) {
    headerClose.classList.remove('hidden');
    headerClose.classList.add('flex');
  }
  if (toggleBtn) {
    toggleBtn.classList.remove('hidden');
  }

  if (window.lucide) lucide.createIcons();
}

function toggleSidebarDrawer() {
  const aside = document.getElementById('sidebarContainer');
  const backdrop = document.getElementById('sidebarBackdrop');
  if (!aside) return;

  if (aside.classList.contains('-translate-x-full')) {
    aside.classList.remove('-translate-x-full');
    aside.classList.add('translate-x-0');
    if (backdrop) backdrop.classList.remove('hidden');
  } else {
    closeSidebarDrawer();
  }
}

function closeSidebarDrawer() {
  const aside = document.getElementById('sidebarContainer');
  const backdrop = document.getElementById('sidebarBackdrop');
  if (aside && isSidebarDrawerMode) {
    aside.classList.remove('translate-x-0');
    aside.classList.add('-translate-x-full');
  }
  if (backdrop) backdrop.classList.add('hidden');
}

function showError(error) {
  const loadingState = document.getElementById('loadingState');
  if (loadingState) loadingState.classList.add('hidden');
  
  const welcomeState = document.getElementById('welcomeState');
  if (welcomeState && !isSidebarDrawerMode) welcomeState.classList.remove('hidden');
  
  const banner = document.getElementById('errorBanner');
  if (banner) {
    setText('errorMessage', "Ошибка: " + error.message);
    banner.classList.remove('hidden');
  }
  if (isSidebarDrawerMode) {
    toggleSidebarDrawer();
  }
  if (window.lucide) lucide.createIcons();
}

function handleFile(file) {
  const errBanner = document.getElementById('errorBanner');
  if (errBanner) errBanner.classList.add('hidden');
  
  const welcomeState = document.getElementById('welcomeState');
  if (welcomeState) welcomeState.classList.add('hidden');
  
  const dashboardState = document.getElementById('dashboardState');
  if (dashboardState) dashboardState.classList.add('hidden');

  const fileNameEl = document.getElementById('fileName');
  if (fileNameEl) {
    fileNameEl.classList.remove('hidden');
    const span = fileNameEl.querySelector('span');
    if (span) span.innerText = file.name;
  }

  if (file.name.toLowerCase().endsWith('.zip')) {
    const loadingState = document.getElementById('loadingState');
    if (loadingState) loadingState.classList.add('hidden');
    if (welcomeState) welcomeState.classList.remove('hidden');
    if (typeof openMergerModal === 'function') openMergerModal();
    if (typeof addFilesToMerger === 'function') addFilesToMerger([file]);
    return;
  }

  const loadingState = document.getElementById('loadingState');
  if (loadingState) loadingState.classList.remove('hidden');

  const reader = new FileReader();
  if (file.name.toLowerCase().endsWith('.csv')) {
    reader.onload = function(e) {
      try {
        const text = decodeText(e.target.result);
        const rows = parseCSV(text);
        lastLoadedRows = rows;
        processRows(rows, true);
      } catch (error) {
        showError(error);
      }
    };
    reader.readAsArrayBuffer(file);
  } else {
    reader.onload = function(e) {
      try {
        const workbook = XLSX.read(e.target.result, { type: 'array' });
        if (!workbook || !workbook.SheetNames || workbook.SheetNames.length === 0) {
          throw new Error("Загруженный файл пуст или имеет неверный формат.");
        }
        const firstSheetName = workbook.SheetNames[0];
        const worksheet = workbook.Sheets[firstSheetName];
        if (!worksheet) {
          throw new Error("Рабочий лист пуст.");
        }
        let rows = XLSX.utils.sheet_to_json(worksheet, { header: 1, defval: null });
        lastLoadedRows = rows;
        processRows(rows, true);
      } catch (error) {
        showError(error);
      }
    };
    reader.readAsArrayBuffer(file);
  }
}

// Последние 6 месяцев отчета отдельными пунктами в списке периодов ('2026-11' - «Ноябрь 2026»)
function updatePeriodMonthOptions(fileMonths) {
  const select = document.getElementById('selectPeriodPreset');
  const group = document.getElementById('periodMonthOptions');
  if (!select || !group) return;

  const selected = select.value;
  group.innerHTML = [...fileMonths].sort().reverse().slice(0, 6).map(key => {
    const [year, month] = key.split('-').map(Number);
    const name = new Date(year, month - 1, 1).toLocaleDateString('ru-RU', { month: 'long' });
    return `<option value="month:${key}">${name[0].toUpperCase()}${name.slice(1)} ${year}</option>`;
  }).join('');

  // Выбранного месяца нет в новом отчете - показываем весь отчет
  select.value = selected;
  if (select.value !== selected) select.value = 'all';
}

function processRows(rows, skipAutoDetect) {
  if (!rows || rows.length === 0) {
    showError(new Error("Файл не содержит строк данных."));
    return;
  }

  COL_MAP = {
    C:  letterToIdx('C'),   // 2 - Категория / Предмет
    D:  letterToIdx('D'),   // 3 - Артикул WB
    F:  letterToIdx('F'),   // 5 - Артикул продавца
    G:  letterToIdx('G'),   // 6 - Название товара
    K:  letterToIdx('K'),   // 10 - Обоснование для оплаты
    L:  letterToIdx('L'),   // 11 - Дата заказа покупателем
    M:  letterToIdx('M'),   // 12 - Дата операции
    O:  letterToIdx('O'),   // 14 - Розничная цена (для расчета налога)
    P:  letterToIdx('P'),   // 15 - Цена для клиента / Вайлдберриз реализовал Товар (Пр)   // 14 - Розничная цена (для расчета налога)
    T:  letterToIdx('T'),   // 19 - Цена розничная с учетом скидки (сумма выкупа)
    W:  letterToIdx('W'),   // 22 - СПП, %
    X:  letterToIdx('X'),   // 23 - Комиссия WB, % (кВВ)
    AC: letterToIdx('AC'),  // 28 - Эквайринг (руб.)
    AH: letterToIdx('AH'),  // 33 - К перечислению за товар
    AK: letterToIdx('AK'),  // 36 - Логистика
    AO: letterToIdx('AO'),  // 40 - Штрафы
    AP: letterToIdx('AP'),  // 41 - Конструктор тарифов
    AQ: letterToIdx('AQ'),  // 42 - Виды логистики / пояснения удержаний
    BH: letterToIdx('BH'),  // 59 - Хранение
    BI: letterToIdx('BI'),  // 60 - Прочие удержания
    BJ: letterToIdx('BJ')   // 61 - Приемка
  };

  const dataStartIdx = 0;
  
  let localMinDate = null;
  let localMaxDate = null;
  const fileMonths = new Set();

  for (let i = dataStartIdx; i < rows.length; i++) {
    const row = rows[i];
    if (!row || !Array.isArray(row) || row.length < 3) continue;
    const dVal = parseDate(row[COL_MAP.M]);
    if (dVal) {
      if (!localMinDate || dVal < localMinDate) localMinDate = dVal;
      if (!localMaxDate || dVal > localMaxDate) localMaxDate = dVal;
      fileMonths.add(toLocalInputDate(dVal).slice(0, 7));
    }
  }

  minFileDate = localMinDate;
  maxFileDate = localMaxDate;

  let filterStart = null;
  let filterEnd = null;

  if (minFileDate && maxFileDate) {
    const presetSelect = document.getElementById('selectPeriodPreset');
    const fromInput = document.getElementById('inputDateFrom');
    const toInput = document.getElementById('inputDateTo');
    const minKey = toLocalInputDate(minFileDate);
    const maxKey = toLocalInputDate(maxFileDate);

    updatePeriodMonthOptions(fileMonths);

    // В календаре доступны только дни отчета
    [fromInput, toInput].forEach(input => {
      if (!input) return;
      input.min = minKey;
      input.max = maxKey;
    });

    // Свой период остался от другого отчета и с датами нового не пересекается - показываем весь отчет
    if (presetSelect?.value === 'custom' && fromInput && toInput && (fromInput.value > maxKey || toInput.value < minKey)) {
      presetSelect.value = 'all';
    }
    const preset = presetSelect?.value || 'all';

    if (preset === 'all') {
      filterStart = new Date(minFileDate.getFullYear(), minFileDate.getMonth(), minFileDate.getDate(), 0, 0, 0, 0);
      filterEnd = new Date(maxFileDate.getFullYear(), maxFileDate.getMonth(), maxFileDate.getDate(), 23, 59, 59, 999);
      if (fromInput) fromInput.value = toLocalInputDate(minFileDate);
      if (toInput) toInput.value = toLocalInputDate(maxFileDate);
    } else if (preset === 'last30') {
      filterEnd = new Date(maxFileDate.getFullYear(), maxFileDate.getMonth(), maxFileDate.getDate(), 23, 59, 59, 999);
      const startCand = new Date(maxFileDate.getTime() - 29 * 24 * 60 * 60 * 1000);
      filterStart = new Date(startCand.getFullYear(), startCand.getMonth(), startCand.getDate(), 0, 0, 0, 0);
      if (fromInput) fromInput.value = toLocalInputDate(filterStart);
      if (toInput) toInput.value = toLocalInputDate(filterEnd);
    } else if (preset === 'prev30') {
      const pivotEnd = new Date(maxFileDate.getTime() - 30 * 24 * 60 * 60 * 1000);
      filterEnd = new Date(pivotEnd.getFullYear(), pivotEnd.getMonth(), pivotEnd.getDate(), 23, 59, 59, 999);
      const startCand = new Date(pivotEnd.getTime() - 29 * 24 * 60 * 60 * 1000);
      filterStart = new Date(startCand.getFullYear(), startCand.getMonth(), startCand.getDate(), 0, 0, 0, 0);
      if (fromInput) fromInput.value = toLocalInputDate(filterStart);
      if (toInput) toInput.value = toLocalInputDate(filterEnd);
    } else if (preset.startsWith('month:')) {
      const [year, month] = preset.slice(6).split('-').map(Number);
      const monthStart = new Date(year, month - 1, 1);
      const monthEnd = new Date(year, month, 0, 23, 59, 59, 999);
      filterStart = monthStart;
      filterEnd = monthEnd;
      if (fromInput) fromInput.value = toLocalInputDate(monthStart < minFileDate ? minFileDate : monthStart);
      if (toInput) toInput.value = toLocalInputDate(monthEnd > maxFileDate ? maxFileDate : monthEnd);
    } else if (preset === 'custom' && fromInput && toInput && fromInput.value && toInput.value) {
      const pStart = parseDate(fromInput.value);
      const pEnd = parseDate(toInput.value);
      if (pStart) filterStart = new Date(pStart.getFullYear(), pStart.getMonth(), pStart.getDate(), 0, 0, 0, 0);
      if (pEnd) filterEnd = new Date(pEnd.getFullYear(), pEnd.getMonth(), pEnd.getDate(), 23, 59, 59, 999);
    } else {
      filterStart = new Date(minFileDate.getFullYear(), minFileDate.getMonth(), minFileDate.getDate(), 0, 0, 0, 0);
      filterEnd = new Date(maxFileDate.getFullYear(), maxFileDate.getMonth(), maxFileDate.getDate(), 23, 59, 59, 999);
      if (fromInput && !fromInput.value) fromInput.value = toLocalInputDate(minFileDate);
      if (toInput && !toInput.value) toInput.value = toLocalInputDate(maxFileDate);
    }
  }

  globalStats = {
    turnover: 0,
    salesCount: 0,
    returnsCount: 0,
    returnsSum: 0,
    returnsList: [],
    categorySpp: {},
    commissionSum: 0,
    acquiringSum: 0,
    logisticsSum: 0,
    storageSum: 0,
    payoutSum: 0,
    salesPayoutSum: 0,
    returnsPayoutSum: 0,
    finesSum: 0,
    tariffDesignerSum: 0,
    deductionsSum: 0,
    deductionsList: [],
    acceptanceSum: 0,
    taxSum: 0,
    sppAvg: 0,
    logisticsBreakdown: {},
    payoutBreakdown: {},
    dailyTimeline: {},
    products: {}
  };

  let salesRetailSum = 0;
  let returnsRetailSum = 0;
  let salesAcquiringSum = 0;
  let returnsAcquiringSum = 0;
  let sppTotalSum = 0;
  let sppValidCount = 0;
  let validDataRowCount = 0;
  const latestSupplierSku = {};

  for (let i = dataStartIdx; i < rows.length; i++) {
    const row = rows[i];
    if (!row || !Array.isArray(row) || row.length < 3) continue;

    const dVal = parseDate(row[COL_MAP.M]);
    const skuVal = String(row[COL_MAP.D] !== undefined && row[COL_MAP.D] !== null ? row[COL_MAP.D] : '').trim();
    const supplierSkuVal = String(row[COL_MAP.F] !== undefined && row[COL_MAP.F] !== null ? row[COL_MAP.F] : '').trim();

    // Артикул продавца могли переименовать: запоминаем самый поздний по дате операции (по всему файлу, без учета периода)
    if (skuVal && supplierSkuVal) {
      const time = dVal ? dVal.getTime() : 0;
      const latest = latestSupplierSku[skuVal];
      if (!latest || time >= latest.time) latestSupplierSku[skuVal] = { value: supplierSkuVal, time };
    }

    if (filterStart && filterEnd) {
      if (dVal) {
        if (dVal < filterStart || dVal > filterEnd) {
          continue;
        }
      }
    }

    const categoryVal = String(row[COL_MAP.C] !== undefined && row[COL_MAP.C] !== null ? row[COL_MAP.C] : '').trim();
    const nameVal = String(row[COL_MAP.G] !== undefined && row[COL_MAP.G] !== null ? row[COL_MAP.G] : '').trim();
    const rawReasonK = String(row[COL_MAP.K] !== undefined && row[COL_MAP.K] !== null ? row[COL_MAP.K] : '').trim() || 'Не указано';
    const reasonVal = rawReasonK.toLowerCase();
    const rowT = parseNum(row[COL_MAP.T]);
    const rowW = parseNum(row[COL_MAP.W]);
    const rowX = parseNum(row[COL_MAP.X]);
    const rowAC = parseNum(row[COL_MAP.AC]);
    const rowAH = parseNum(row[COL_MAP.AH]);
    const rowAK = parseNum(row[COL_MAP.AK]);
    const rowAQ = String(row[COL_MAP.AQ] !== undefined && row[COL_MAP.AQ] !== null ? row[COL_MAP.AQ] : '').trim();
    const rowBH = parseNum(row[COL_MAP.BH]);
    const rowAO = parseNum(row[COL_MAP.AO]);
    const rowAP = parseNum(row[COL_MAP.AP]);
    const rowBI = parseNum(row[COL_MAP.BI]);
    const rowBJ = parseNum(row[COL_MAP.BJ]);
    const rowO = parseNum(row[COL_MAP.O]);
    const rowP = parseNum(row[COL_MAP.P]);

    if (!skuVal && rowAK === 0 && rowBH === 0 && rowT === 0 && rowAO === 0 && rowAP === 0 && rowBI === 0 && rowBJ === 0) continue;
    
    if (skuVal.toLowerCase() === 'итого' || skuVal.toLowerCase() === 'всего' || skuVal.toLowerCase() === 'согласовано') {
      continue;
    }

    validDataRowCount++;

    const dayKey = dVal ? toLocalInputDate(dVal) : '';
    if (dayKey) {
      if (!globalStats.dailyTimeline) globalStats.dailyTimeline = {};
      if (!globalStats.dailyTimeline[dayKey]) {
        globalStats.dailyTimeline[dayKey] = {
          date: dVal,
          dateKey: dayKey,
          dateFormatted: formatDate(dVal),
          salesTurnover: 0,
          returnsTurnover: 0,
          turnover: 0,
          salesPayout: 0,
          returnsPayout: 0,
          payout: 0,
          commission: 0,
          acquiring: 0,
          fees: 0,
          logistics: 0,
          storage: 0,
          fines: 0,
          tariffDesigner: 0,
          deductions: 0,
          acceptance: 0,
          wbExpenses: 0,
          salesRetailSum: 0,
          returnsRetailSum: 0,
          tax: 0,
          skuSoldQty: {},
          cogs: 0,
          netProfit: 0
        };
      }
    }
    const dayItem = dayKey ? globalStats.dailyTimeline[dayKey] : null;

    if (rowW !== 0) {
      let sppVal = rowW;
      if (Math.abs(sppVal) > 0 && Math.abs(sppVal) <= 1) {
        sppVal = sppVal * 100;
      }
      sppTotalSum += Math.abs(sppVal);
      sppValidCount++;

      const catName = categoryVal || 'Без категории';
      if (!globalStats.categorySpp[catName]) {
        globalStats.categorySpp[catName] = { totalSpp: 0, count: 0 };
      }
      globalStats.categorySpp[catName].totalSpp += Math.abs(sppVal);
      globalStats.categorySpp[catName].count += 1;
    }

    globalStats.storageSum += rowBH;
    globalStats.finesSum += Math.abs(rowAO);
    globalStats.tariffDesignerSum += Math.abs(rowAP);
    globalStats.acceptanceSum += Math.abs(rowBJ);

    if (dayItem) {
      dayItem.storage += rowBH;
      dayItem.fines += Math.abs(rowAO);
      dayItem.tariffDesigner += Math.abs(rowAP);
      dayItem.acceptance += Math.abs(rowBJ);
    }

    if (rowBI !== 0) {
      globalStats.deductionsSum += rowBI;
      globalStats.deductionsList.push({
        rawDate: dVal,
        date: dVal ? formatDate(dVal) : (row[COL_MAP.M] ? String(row[COL_MAP.M]).trim() : '—'),
        sku: skuVal || '—',
        reason: rowAQ || 'Удержание / Взыскание',
        amount: rowBI
      });
      if (dayItem) dayItem.deductions += rowBI;
    }

    if (rowAK !== 0) {
      globalStats.logisticsSum += rowAK;
      if (dayItem) dayItem.logistics += rowAK;

      const logType = rowAQ || 'Не указан / Прочее';
      if (!globalStats.logisticsBreakdown[logType]) {
        globalStats.logisticsBreakdown[logType] = { sum: 0, count: 0 };
      }
      globalStats.logisticsBreakdown[logType].sum += rowAK;
      globalStats.logisticsBreakdown[logType].count += 1;

      if (skuVal) {
        if (!globalStats.products[skuVal]) {
          globalStats.products[skuVal] = {
            sku: skuVal,
            supplierSku: supplierSkuVal || '—',
            category: categoryVal || '—',
            name: nameVal || 'Без названия',
            soldQty: 0,
            returnedQty: 0,
            salesTurnover: 0,
            returnsTurnover: 0,
            salesRetailSum: 0,
            returnsRetailSum: 0,
            salesPayout: 0,
            returnsPayout: 0,
            commission: 0,
            salesCommission: 0,
            returnsCommission: 0,
            acquiring: 0,
            salesAcquiring: 0,
            returnsAcquiring: 0,
            logistics: 0,
            turnover: 0,
            payout: 0,
            salesTaxSum: 0
          };

        }
        const prodLog = globalStats.products[skuVal];
        prodLog.logistics += rowAK;
        if (!prodLog.logisticsByType) prodLog.logisticsByType = {};
        if (!prodLog.logisticsByType[logType]) prodLog.logisticsByType[logType] = { sum: 0, count: 0 };
        prodLog.logisticsByType[logType].sum += rowAK;
        prodLog.logisticsByType[logType].count += 1;
      }
    }

    const isVoluntaryCompensation = reasonVal.includes('добровольная компенсация при возврате');
    let isSale = reasonVal.includes('продажа') || reasonVal.includes('реализация') || isVoluntaryCompensation;
    let isReturn = reasonVal.includes('возврат') && !isVoluntaryCompensation;

    if (rowT === 0 && rowAH === 0) {
      isSale = false;
      isReturn = false;
    }

    if (!skuVal) {
      isSale = false;
      isReturn = false;
    }

    if (skuVal && (isSale || isReturn)) {
      if (!globalStats.products[skuVal]) {
        globalStats.products[skuVal] = {
          sku: skuVal,
          supplierSku: supplierSkuVal || '—',
          category: categoryVal || '—',
          name: nameVal || 'Без названия',
          soldQty: 0,
          returnedQty: 0,
          salesTurnover: 0,
          returnsTurnover: 0,
          salesRetailSum: 0,
          returnsRetailSum: 0,
          salesPayout: 0,
          returnsPayout: 0,
          commission: 0,
          salesCommission: 0,
          returnsCommission: 0,
          acquiring: 0,
          salesAcquiring: 0,
          returnsAcquiring: 0,
          logistics: 0,
          turnover: 0,
          payout: 0,
          salesTaxSum: 0
        };
      }
      if (categoryVal && (!globalStats.products[skuVal].category || globalStats.products[skuVal].category === '—')) {
        globalStats.products[skuVal].category = categoryVal;
      }
      if (nameVal && globalStats.products[skuVal].name === 'Без названия') {
        globalStats.products[skuVal].name = nameVal;
      }
    }

    // Accumulate daily timeline for product modal chart
    if (skuVal && dayKey && globalStats.products[skuVal]) {
      const prodTimeline = globalStats.products[skuVal];
      if (!prodTimeline.dailyTimeline) prodTimeline.dailyTimeline = {};
      if (!prodTimeline.dailyTimeline[dayKey]) {
        prodTimeline.dailyTimeline[dayKey] = {
          date: dVal,
          dateKey: dayKey,
          dateFormatted: formatDate(dVal),
          soldQty: 0,
          returnedQty: 0,
          turnoverT: 0,
          retailSumO: 0,
          pricePSum: 0,
          pricePCount: 0,
          payableAH: 0,
          logisticsAK: 0,
          sppSum: 0,
          sppCount: 0,
          commission: 0,
          salesCommission: 0,
          commPctSum: 0,
          commPctCount: 0,
          salesCommPctSum: 0,
          salesCommPctCount: 0,
          salesTurnoverT: 0,
          salesRetailSumO: 0,
          salesPricePSum: 0,
          salesPricePCount: 0,
          salesPayableAH: 0,
          salesSppSum: 0,
          salesSppCount: 0
        };
      }
      const pDay = prodTimeline.dailyTimeline[dayKey];

      if (rowX !== 0) {
        let dayCommPct = rowX;
        if (Math.abs(dayCommPct) > 0 && Math.abs(dayCommPct) <= 1) dayCommPct = dayCommPct * 100;
        pDay.commPctSum += Math.abs(dayCommPct);
        pDay.commPctCount += 1;
        if (isSale) {
          pDay.salesCommPctSum += Math.abs(dayCommPct);
          pDay.salesCommPctCount += 1;
        }
      }

      let daySppVal = 0;
      if (rowW !== 0) {
        daySppVal = rowW;
        if (Math.abs(daySppVal) > 0 && Math.abs(daySppVal) <= 1) daySppVal = daySppVal * 100;
        pDay.sppSum += Math.abs(daySppVal);
        pDay.sppCount += 1;
      }

      if (rowAK !== 0) {
        pDay.logisticsAK += rowAK;
      }

      if (isSale) {
        if (!isVoluntaryCompensation) {
          pDay.soldQty += 1;
        }
        pDay.turnoverT += rowT;
        pDay.retailSumO += Math.abs(rowO);
        pDay.payableAH += rowAH;
        if (rowP !== 0) {
          pDay.pricePSum += Math.abs(rowP);
          pDay.pricePCount += 1;
        }

        // Sales-only mirrors for the "Учитывать возвраты" toggle
        pDay.salesTurnoverT += rowT;
        pDay.salesRetailSumO += Math.abs(rowO);
        pDay.salesPayableAH += rowAH;
        if (rowP !== 0) {
          pDay.salesPricePSum += Math.abs(rowP);
          pDay.salesPricePCount += 1;
        }
        if (rowW !== 0) {
          pDay.salesSppSum += Math.abs(daySppVal);
          pDay.salesSppCount += 1;
        }
      } else if (isReturn) {
        pDay.returnedQty += 1;
        pDay.turnoverT -= Math.abs(rowT);
        pDay.retailSumO -= Math.abs(rowO);
        pDay.payableAH -= Math.abs(rowAH);
        if (rowP !== 0) {
          pDay.pricePSum += Math.abs(rowP);
          pDay.pricePCount += 1;
        }
      }
    }


    let commPercent = rowX;
    if (Math.abs(commPercent) > 1) {
      commPercent = commPercent / 100;
    }
    const rowCommission = Math.abs(rowT) * commPercent;
    const acquiringVal = Math.abs(rowAC);

    if (isSale) {
      if (!isVoluntaryCompensation) {
        globalStats.salesCount++;
      }
      globalStats.turnover += rowT;
      globalStats.commissionSum += rowCommission;
      salesAcquiringSum += acquiringVal;
      salesRetailSum += Math.abs(rowO);
      globalStats.salesPayoutSum += rowAH;

      if (dayItem) {
        dayItem.salesTurnover += rowT;
        dayItem.commission += rowCommission;
        dayItem.acquiring += acquiringVal;
        dayItem.salesRetailSum += Math.abs(rowO);
        dayItem.salesPayout += rowAH;
        if (skuVal && !isVoluntaryCompensation) {
          dayItem.skuSoldQty[skuVal] = (dayItem.skuSoldQty[skuVal] || 0) + 1;
        }
      }

      const prod = globalStats.products[skuVal];
      if (!isVoluntaryCompensation) {
        prod.soldQty++;
        // Неделя заказа штуки - к ней привязывается реклама (ad_cohorts.js)
        const orderWeekKey = typeof getOrderWeekKeyForRow === 'function' ? getOrderWeekKeyForRow(row) : '';
        if (orderWeekKey) {
          if (!prod.orderWeekQty) prod.orderWeekQty = {};
          prod.orderWeekQty[orderWeekKey] = (prod.orderWeekQty[orderWeekKey] || 0) + 1;
          const pDayOrder = (dayKey && prod.dailyTimeline) ? prod.dailyTimeline[dayKey] : null;
          if (pDayOrder) {
            if (!pDayOrder.orderWeekQty) pDayOrder.orderWeekQty = {};
            pDayOrder.orderWeekQty[orderWeekKey] = (pDayOrder.orderWeekQty[orderWeekKey] || 0) + 1;
          }
        }
      }
      prod.salesTurnover += rowT;
      prod.salesPayout += rowAH;
      prod.commission += rowCommission;
      prod.salesCommission = (prod.salesCommission || 0) + rowCommission;

      const pDaySale = (dayKey && prod.dailyTimeline) ? prod.dailyTimeline[dayKey] : null;
      if (pDaySale) {
        pDaySale.commission += rowCommission;
        pDaySale.salesCommission += rowCommission;
      }
      prod.acquiring += acquiringVal;
      prod.salesAcquiring = (prod.salesAcquiring || 0) + acquiringVal;
      prod.salesRetailSum += Math.abs(rowO);

    } else if (isReturn) {
      globalStats.returnsCount++;
      globalStats.returnsSum += Math.abs(rowT);
      globalStats.commissionSum -= rowCommission;
      returnsAcquiringSum += acquiringVal;
      returnsRetailSum += Math.abs(rowO);
      globalStats.returnsPayoutSum += Math.abs(rowAH);

      if (dayItem) {
        dayItem.returnsTurnover += Math.abs(rowT);
        dayItem.commission -= rowCommission;
        dayItem.acquiring -= acquiringVal;
        dayItem.returnsRetailSum += Math.abs(rowO);
        dayItem.returnsPayout += Math.abs(rowAH);
        if (skuVal) {
          dayItem.skuSoldQty[skuVal] = (dayItem.skuSoldQty[skuVal] || 0) - 1;
        }
      }

      globalStats.returnsList.push({
        date: dVal ? formatDate(dVal) : (row[COL_MAP.M] ? String(row[COL_MAP.M]).trim() : '—'),
        sku: skuVal || '—',
        supplierSku: supplierSkuVal || '—',
        category: categoryVal || '—',
        name: nameVal || 'Без названия',
        amount: Math.abs(rowT)
      });

      const prod = globalStats.products[skuVal];
      prod.returnedQty++;
      prod.returnsTurnover += Math.abs(rowT);
      prod.returnsPayout += Math.abs(rowAH);
      prod.commission -= rowCommission;
      prod.returnsCommission = (prod.returnsCommission || 0) + rowCommission;

      const pDayReturn = (dayKey && prod.dailyTimeline) ? prod.dailyTimeline[dayKey] : null;
      if (pDayReturn) {
        pDayReturn.commission -= rowCommission;
      }
      prod.acquiring -= acquiringVal;
      prod.returnsAcquiring = (prod.returnsAcquiring || 0) + acquiringVal;
      prod.returnsRetailSum += Math.abs(rowO);

    } else {
      globalStats.salesPayoutSum += rowAH;
      if (dayItem) dayItem.salesPayout += rowAH;
    }

    if (rowAH !== 0 || isSale || isReturn) {
      const netRowAH = isReturn ? -Math.abs(rowAH) : rowAH;
      if (!globalStats.payoutBreakdown[rawReasonK]) {
        globalStats.payoutBreakdown[rawReasonK] = {
          reason: rawReasonK,
          sum: 0,
          count: 0
        };
      }
      globalStats.payoutBreakdown[rawReasonK].sum += netRowAH;
      globalStats.payoutBreakdown[rawReasonK].count += 1;
    }
  }

  if (validDataRowCount === 0) {
    showError(new Error("Не удалось считать полезные данные отчета за выбранный период."));
    return;
  }

  globalStats.payoutSum = globalStats.salesPayoutSum - globalStats.returnsPayoutSum;
  globalStats.acquiringSum = salesAcquiringSum - returnsAcquiringSum;
  globalStats.salesRetailSum = salesRetailSum;
  globalStats.returnsRetailSum = returnsRetailSum;
  
  const taxRateVal = parseNum(document.getElementById('inputTaxRate')?.value);
  const taxRatePercent = isNaN(taxRateVal) || taxRateVal < 0 ? 6 : taxRateVal;
  globalStats.taxRatePercent = taxRatePercent;

  globalStats.sppAvg = sppValidCount > 0 ? (sppTotalSum / sppValidCount) : 0;

  const netRetailSum = salesRetailSum - returnsRetailSum;
  globalStats.taxSum = netRetailSum * (taxRatePercent / 100);

  for (const dayKey in globalStats.dailyTimeline) {
    const day = globalStats.dailyTimeline[dayKey];
    day.turnover = day.salesTurnover - day.returnsTurnover;
    day.fees = day.commission + day.acquiring;
    day.payout = day.salesPayout - day.returnsPayout;
    day.wbExpenses = day.storage + day.fines + day.tariffDesigner + day.acceptance;
    day.tax = Math.max(0, (day.salesRetailSum - day.returnsRetailSum)) * (taxRatePercent / 100);
  }

  for (const sku in globalStats.products) {
    const prod = globalStats.products[sku];
    if (latestSupplierSku[sku]) prod.supplierSku = latestSupplierSku[sku].value;
    prod.turnover = prod.salesTurnover - prod.returnsTurnover;
    prod.payout = prod.salesPayout - prod.returnsPayout;
    const prodNetRetail = (prod.salesRetailSum || 0) - (prod.returnsRetailSum || 0);
    prod.taxSum = prodNetRetail * (taxRatePercent / 100);
    prod.salesTaxSum = (prod.salesRetailSum || 0) * (taxRatePercent / 100);
  }

  globalStats.returnsList.forEach(item => {
    if (latestSupplierSku[item.sku]) item.supplierSku = latestSupplierSku[item.sku].value;
  });

  // Реклама из API: каждой выкупленной штуке - реклама недели ее заказа (по всем строкам файла)
  if (typeof computeAdCohorts === 'function') {
    computeAdCohorts(rows);
    allocateAdSpendToProducts();
  }

  productsList = Object.values(globalStats.products);
  // Новый отчет - новый набор артикулов, выбор сбрасывается
  if (typeof rebuildSkuFilterOptions === 'function') rebuildSkuFilterOptions();
  if (typeof updateCategoryFilterDropdown === 'function') updateCategoryFilterDropdown();
  if (typeof updateCogsCategoryFilterDropdown === 'function') updateCogsCategoryFilterDropdown();
  if (typeof renderCogsTable === 'function') renderCogsTable();
  if (typeof applyProductFilters === 'function') applyProductFilters();

  if (typeof updateFinancials === 'function') updateFinancials();
  if (typeof renderLogisticsBreakdown === 'function') renderLogisticsBreakdown();
  if (typeof renderLogisticsSkuTable === 'function') renderLogisticsSkuTable();
  if (typeof sortProducts === 'function') sortProducts(currentSortField, true); 

  enableDrawerSidebar();

  const loadingState = document.getElementById('loadingState');
  if (loadingState) loadingState.classList.add('hidden');
  
  const dashboardState = document.getElementById('dashboardState');
  if (dashboardState) dashboardState.classList.remove('hidden');

  if (window.lucide) lucide.createIcons();
}
