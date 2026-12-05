// =========================================================================
// [5번 모듈] 비용 관리 & 기타 지출 (Cost & Expenses)
// =========================================================================
// 💡 모듈 역할:
// 1. 유료 프로그램 마스터 목록 관리 (프로그램명 오타 방지 및 등록/수정/삭제)
// 2. 비용 계산 방식(1.강사비 정액형 / 2.강사비+재료비형 / 3.인당 체험비형) 및 단가 설정
// 3. 선택 연월 기준 유료 프로그램 진행 횟수 및 단가 설정 조회/상속/저장 (과거 단가 보존)
// 4. 월별 단가 변경 이력 추적 및 조회 (History 타임라인)
// 5. 계좌이체 지출 및 카드 지출 내역 자동 분류 및 정렬
// 6. 기타 잡비/운영비/추가 지출 항목 등록, 수정, 삭제 (CRUD)
// =========================================================================

// 📌 5-0. 전역 데이터 초기화 (유료 프로그램 마스터 목록 및 선택 변수)
if (typeof paidProgramMasterList === 'undefined') {
  var paidProgramMasterList = [
    { id: 'pp_1', name: '캘리그라피', defaultPayMethod: '계좌이체', defaultType: 'type2', defaultTeacherFee: 80000, defaultMatFee: 5000, defaultPerPersonFee: 0, defaultAttendees: 6 },
    { id: 'pp_2', name: '원예치료', defaultPayMethod: '카드', defaultType: 'type1', defaultTeacherFee: 90000, defaultMatFee: 0, defaultPerPersonFee: 0, defaultAttendees: 0 }
  ];
}

let currentProgramHistoryTarget = null; // 📌 단가 이력 조회 대상 프로그램명
let editingMasterProgId = null;         // 📌 마스터 수정 중인 프로그램 ID
let curConfigProgName = '';             // 📌 단가 설정 변경 중인 프로그램명
let curConfigProgCount = 0;             // 📌 단가 설정 변경 중인 월 진행 횟수
let editingExtraCostId = null;          // 📌 수정 중인 기타 지출 항목 ID

// 📌 5-1-A. 특정 연월(yyyy-mm) 기준 유료 프로그램의 단가 설정 가져오기 (없을 경우 과거 데이터 상속)
function getPaidProgramConfigForMonth(pName, year, month) {
  const currentKey = `${pName}_${year}-${String(month).padStart(2, '0')}`;
  
  // 1. 현재 선택 연월의 설정이 바로 존재하면 반환
  if (typeof paidProgramConfigs !== 'undefined' && paidProgramConfigs[currentKey]) {
    return paidProgramConfigs[currentKey];
  }

  // 2. 단일 키(기존 데이터 호환)가 있으면 반환
  if (typeof paidProgramConfigs !== 'undefined' && paidProgramConfigs[pName]) {
    return paidProgramConfigs[pName];
  }

  // 3. 이전 달(과거) 데이터 중 가장 최근 설정 검색 (자동 상속)
  const currentTargetStr = `${year}-${String(month).padStart(2, '0')}`;
  if (typeof paidProgramConfigs !== 'undefined' && paidProgramConfigs) {
    const pastKeys = Object.keys(paidProgramConfigs)
      .filter(k => k.startsWith(`${pName}_`))
      .map(k => k.replace(`${pName}_`, ''))
      .filter(ym => ym <= currentTargetStr)
      .sort();

    if (pastKeys.length > 0) {
      const latestPastKey = `${pName}_${pastKeys[pastKeys.length - 1]}`;
      return { ...paidProgramConfigs[latestPastKey] };
    }
  }

  // 4. 설정 이력이 없을 경우 마스터 기본값 반환
  const master = paidProgramMasterList.find(p => p.name === pName);
  if (master) {
    return {
      payMethod: master.defaultPayMethod || '계좌이체',
      type: master.defaultType || 'type1',
      teacherFee: master.defaultTeacherFee || 0,
      matFee: master.defaultMatFee || 0,
      perPersonFee: master.defaultPerPersonFee || 0,
      attendees: master.defaultAttendees || 0
    };
  }

  return { payMethod: '계좌이체', type: 'type1', teacherFee: 90000, matFee: 5000, perPersonFee: 20000, attendees: 6 };
}

// 📌 5-1-B. 특정 연월(yyyy-mm) 기준 유료 프로그램의 단가 설정 저장하기
function setPaidProgramConfigForMonth(pName, year, month, configObj) {
  if (typeof paidProgramConfigs === 'undefined') paidProgramConfigs = {};
  const key = `${pName}_${year}-${String(month).padStart(2, '0')}`;
  paidProgramConfigs[key] = configObj;
}

// 📌 5-1-C. 비용 관리 월 이동 컨트롤러 (이전달 / 다음달)
function changeCostMonth(delta) {
  costMonth += delta;
  if (costMonth < 1) {
    costMonth = 12;
    costYear--;
  } else if (costMonth > 12) {
    costMonth = 1;
    costYear++;
  }
  renderCostSection();
}

// 📌 5-2. 선택 월별 유료 프로그램 및 기타 지출 자동 집계 렌더링 (단가 변경 버튼 제거 -> 단가 이력으로 교체)
function renderCostSection() {
  const titleEl = document.getElementById('costMonthTitle');
  if (titleEl) titleEl.innerText = `${costYear}년 ${costMonth}월 지출 관리`;

  const paidProgCounts = {};

  Object.keys(weeklySchedules).forEach(wKey => {
    const weekInfo = getWeekInfo(Number(wKey));
    const week = weeklySchedules[wKey];

    week.forEach((day, dayIdx) => {
      if (day.isOffDay) return;

      const dateStr = weekInfo.dayFullDates[dayIdx];
      const dObj = new Date(dateStr);
      
      if (dObj.getFullYear() === costYear && (dObj.getMonth() + 1) === costMonth) {
        day.slots.forEach(slot => {
          slot.groups.forEach(g => {
            if (g.isPaid && g.name) {
              paidProgCounts[g.name] = (paidProgCounts[g.name] || 0) + 1;
            }
          });
        });
      }
    });
  });

  const progNames = Object.keys(paidProgCounts);

  progNames.sort((a, b) => {
    const cfgA = getPaidProgramConfigForMonth(a, costYear, costMonth);
    const cfgB = getPaidProgramConfigForMonth(b, costYear, costMonth);
    
    if (cfgA.type !== cfgB.type) {
      return (cfgA.type || 'type1').localeCompare(cfgB.type || 'type1');
    }
    return a.localeCompare(b, 'ko');
  });

  let bankHtml = '';
  let cardHtml = '';
  let bankCount = 0;
  let cardCount = 0;
  let paidTotalSum = 0;

  progNames.forEach(pName => {
    const count = paidProgCounts[pName];
    const cfg = getPaidProgramConfigForMonth(pName, costYear, costMonth);
    const payMethod = cfg.payMethod || '계좌이체';

    let costTotal = 0;
    let typeDesc = '1. 강사비 정액형';
    let detailDesc = `회당 강사비 ${(cfg.teacherFee || 0).toLocaleString()}원`;

    if (cfg.type === 'type1') {
      costTotal = (cfg.teacherFee || 0) * count;
    } else if (cfg.type === 'type2') {
      typeDesc = '2. 강사비+재료비형';
      detailDesc = `강사비 ${(cfg.teacherFee || 0).toLocaleString()}원 / 재료비 ${(cfg.matFee || 0).toLocaleString()}원 (${cfg.attendees || 0}명)`;
      costTotal = ((cfg.teacherFee || 0) + ((cfg.matFee || 0) * (cfg.attendees || 0))) * count;
    } else if (cfg.type === 'type3') {
      typeDesc = '3. 인당 체험비형';
      detailDesc = `1인당 체험비 ${(cfg.perPersonFee || 0).toLocaleString()}원 (${cfg.attendees || 0}명)`;
      costTotal = ((cfg.perPersonFee || 0) * (cfg.attendees || 0)) * count;
    }

    paidTotalSum += costTotal;

    // 📌 단가 변경 버튼 삭제 후 '📜 단가 이력' 버튼으로 변경
    const rowHtml = `
      <tr class="hover:bg-slate-50 transition-colors border-b border-slate-100">
        <td class="p-3.5 sm:p-4 font-black text-slate-900 text-sm sm:text-base whitespace-nowrap">${pName}</td>
        <td class="p-3.5 sm:p-4 font-black text-blue-600 text-sm sm:text-base whitespace-nowrap">${count} 회</td>
        <td class="p-3.5 sm:p-4 font-bold text-slate-700 text-xs sm:text-sm whitespace-nowrap">${typeDesc}</td>
        <td class="p-3.5 sm:p-4 text-slate-600 text-xs sm:text-sm whitespace-nowrap">${detailDesc}</td>
        <td class="p-3.5 sm:p-4 font-black text-rose-600 text-sm sm:text-base whitespace-nowrap">₩ ${costTotal.toLocaleString()}</td>
        <td class="p-3.5 sm:p-4 text-center whitespace-nowrap">
          <button onclick="openPaidProgramHistoryModal('${pName}')" class="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl text-xs sm:text-sm border border-slate-200 shadow-2xs">
            📜 단가 이력
          </button>
        </td>
      </tr>
    `;

    if (payMethod === '카드') {
      cardHtml += rowHtml;
      cardCount++;
    } else {
      bankHtml += rowHtml;
      bankCount++;
    }
  });

  const bankTbody = document.getElementById('paidBankTableBody');
  const cardTbody = document.getElementById('paidCardTableBody');

  if (bankTbody) {
    bankTbody.innerHTML = bankCount === 0 
      ? `<tr><td colspan="6" class="p-5 text-center text-slate-400 font-bold text-sm">${costYear}년 ${costMonth}월 [계좌이체] 유료 프로그램이 없습니다.</td></tr>` 
      : bankHtml;
  }

  if (cardTbody) {
    cardTbody.innerHTML = cardCount === 0 
      ? `<tr><td colspan="6" class="p-5 text-center text-slate-400 font-bold text-sm">${costYear}년 ${costMonth}월 [카드 지출] 유료 프로그램이 없습니다.</td></tr>` 
      : cardHtml;
  }

  const currentMonthExtraCosts = extraCosts.filter(c => {
    if (!c.date) return true;
    const [y, m] = c.date.split('-').map(Number);
    return y === costYear && m === costMonth;
  });

  const extraTbody = document.getElementById('extraCostTableBody');
  let extraTotalSum = 0;

  if (extraTbody) {
    if (currentMonthExtraCosts.length === 0) {
      extraTbody.innerHTML = `<tr><td colspan="5" class="p-5 text-center text-slate-400 font-bold text-sm">${costYear}년 ${costMonth}월 기타 추가 지출 내역이 없습니다.</td></tr>`;
    } else {
      extraTbody.innerHTML = currentMonthExtraCosts.map(c => {
        const sum = (c.price || 0) * (c.qty || 0);
        extraTotalSum += sum;
        return `
          <tr class="hover:bg-slate-50 transition-colors border-b border-slate-100">
            <td class="p-3.5 sm:p-4 text-slate-900 font-black text-sm sm:text-base whitespace-nowrap">${c.item}</td>
            <td class="p-3.5 sm:p-4 font-bold text-xs sm:text-sm whitespace-nowrap">₩ ${(c.price || 0).toLocaleString()}</td>
            <td class="p-3.5 sm:p-4 font-bold text-xs sm:text-sm whitespace-nowrap">${c.qty}</td>
            <td class="p-3.5 sm:p-4 font-black text-rose-600 text-sm sm:text-base whitespace-nowrap">₩ ${sum.toLocaleString()}</td>
            <td class="p-3.5 sm:p-4 text-center whitespace-nowrap">
              <button onclick="openEditExtraCostModal('${c.id}')" class="px-3 py-1.5 bg-blue-50 border border-blue-200 text-blue-700 hover:bg-blue-100 font-bold rounded-xl text-xs sm:text-sm">
                수정
              </button>
            </td>
          </tr>
        `;
      }).join('');
    }
  }

  const totalSumEl = document.getElementById('costTotalSum');
  if (totalSumEl) {
    totalSumEl.innerText = `${(paidTotalSum + extraTotalSum).toLocaleString()} 원`;
  }
}

// 📌 5-3. 월별 특정 프로그램 지출 단가 수정 모달창 열기
function openPaidCostModal(pName, count) {
  curConfigProgName = pName;
  curConfigProgCount = count;
  document.getElementById('paidCostProgTitle').innerText = `${pName} 비용 설정 (${costYear}년 ${costMonth}월)`;
  document.getElementById('paidCostMonthCountMsg').innerText = `월 진행 횟수: ${count}회`;

  const cfg = getPaidProgramConfigForMonth(pName, costYear, costMonth);
  
  const payRadios = document.getElementsByName('payMethod');
  payRadios.forEach(r => r.checked = (r.value === (cfg.payMethod || '계좌이체')));

  const typeRadios = document.getElementsByName('costType');
  typeRadios.forEach(r => r.checked = (r.value === (cfg.type || 'type1')));

  renderCostInputs(cfg);
  document.getElementById('paidProgCostModal').classList.remove('hidden');
}

// 📌 5-4. 프로그램 지출 단가 수정 모달창 닫기
function closePaidCostModal() { document.getElementById('paidProgCostModal').classList.add('hidden'); }

// 📌 5-5. 산정 방식 타입 선택에 따른 모달 내부 입력 폼 동적 렌더링
function renderCostInputs(cfgData = null) {
  const type = document.querySelector('input[name="costType"]:checked')?.value || 'type1';
  const container = document.getElementById('costInputsContainer');
  const existing = cfgData || getPaidProgramConfigForMonth(curConfigProgName, costYear, costMonth);

  if (type === 'type1') {
    container.innerHTML = `
      <div>
        <label class="block font-bold mb-1 text-xs text-slate-700">회당 강사비 (원)</label>
        <input type="number" id="cfgTeacherFee" step="5000" oninput="calcPredictedCost()" value="${existing.teacherFee ?? 50000}" class="w-full p-2.5 border border-slate-200 rounded-xl outline-none font-bold text-sm focus:border-blue-500">
      </div>
    `;
  } else if (type === 'type2') {
    container.innerHTML = `
      <div class="grid grid-cols-2 gap-2 mb-2">
        <div>
          <label class="block font-bold mb-1 text-xs text-slate-700">회당 강사비 (원)</label>
          <input type="number" id="cfgTeacherFee" step="5000" oninput="calcPredictedCost()" value="${existing.teacherFee ?? 50000}" class="w-full p-2.5 border border-slate-200 rounded-xl outline-none font-bold text-sm focus:border-blue-500">
        </div>
        <div>
          <label class="block font-bold mb-1 text-xs text-slate-700">1인당 재료비 (원)</label>
          <input type="number" id="cfgMatFee" step="1000" oninput="calcPredictedCost()" value="${existing.matFee ?? 5000}" class="w-full p-2.5 border border-slate-200 rounded-xl outline-none font-bold text-sm focus:border-blue-500">
        </div>
      </div>
      <div>
        <label class="block font-bold mb-1 text-xs text-slate-700">참석 인원 (명)</label>
        <input type="number" id="cfgAttendees" min="1" oninput="calcPredictedCost()" value="${existing.attendees ?? 6}" class="w-full p-2.5 border border-slate-200 rounded-xl outline-none font-bold text-sm focus:border-blue-500">
      </div>
    `;
  } else if (type === 'type3') {
    container.innerHTML = `
      <div class="grid grid-cols-2 gap-2">
        <div>
          <label class="block font-bold mb-1 text-xs text-slate-700">1인당 체험비 (원)</label>
          <input type="number" id="cfgPerPersonFee" step="1000" oninput="calcPredictedCost()" value="${existing.perPersonFee ?? 20000}" class="w-full p-2.5 border border-slate-200 rounded-xl outline-none font-bold text-sm focus:border-blue-500">
        </div>
        <div>
          <label class="block font-bold mb-1 text-xs text-slate-700">참석 인원 (명)</label>
          <input type="number" id="cfgAttendees" min="1" oninput="calcPredictedCost()" value="${existing.attendees ?? 6}" class="w-full p-2.5 border border-slate-200 rounded-xl outline-none font-bold text-sm focus:border-blue-500">
        </div>
      </div>
    `;
  }
  calcPredictedCost();
}

// 📌 5-6. 모달 내부 예측 월 합계 금액 실시간 산출
function calcPredictedCost() {
  const type = document.querySelector('input[name="costType"]:checked')?.value || 'type1';
  let total = 0;

  if (type === 'type1') {
    const fee = Number(document.getElementById('cfgTeacherFee')?.value || 0);
    total = fee * curConfigProgCount;
  } else if (type === 'type2') {
    const tFee = Number(document.getElementById('cfgTeacherFee')?.value || 0);
    const mFee = Number(document.getElementById('cfgMatFee')?.value || 0);
    const att = Number(document.getElementById('cfgAttendees')?.value || 0);
    total = (tFee + (mFee * att)) * curConfigProgCount;
  } else if (type === 'type3') {
    const pFee = Number(document.getElementById('cfgPerPersonFee')?.value || 0);
    const att = Number(document.getElementById('cfgAttendees')?.value || 0);
    total = (pFee * att) * curConfigProgCount;
  }
  document.getElementById('predictedMonthlyCost').innerText = `${total.toLocaleString()} 원`;
}

// 📌 5-7. 프로그램 지출 단가 및 지급방식 설정 저장 (해당 선택 연월 전용 키로 독립 저장)
function savePaidCostModal() {
  const payMethod = document.querySelector('input[name="payMethod"]:checked')?.value || '계좌이체';
  const type = document.querySelector('input[name="costType"]:checked')?.value || 'type1';

  const newConfig = {
    payMethod,
    type,
    teacherFee: Number(document.getElementById('cfgTeacherFee')?.value || 0),
    matFee: Number(document.getElementById('cfgMatFee')?.value || 0),
    perPersonFee: Number(document.getElementById('cfgPerPersonFee')?.value || 0),
    attendees: Number(document.getElementById('cfgAttendees')?.value || 0)
  };
  
  setPaidProgramConfigForMonth(curConfigProgName, costYear, costMonth, newConfig);
  
  saveAll();
  closePaidCostModal();
  renderCostSection();
}

// 📌 5-8. 기타 지출 신규 등록 모달 열기
function openAddExtraCostModal() {
  document.getElementById('newExtraItem').value = '';
  document.getElementById('newExtraPrice').value = 20000;
  document.getElementById('newExtraQty').value = 1;
  document.getElementById('addExtraCostModal').classList.remove('hidden');
}

// 📌 5-9. 기타 지출 신규 등록 모달 닫기
function closeAddExtraCostModal() { document.getElementById('addExtraCostModal').classList.add('hidden'); }

// 📌 5-10. 기타 지출 신규 등록 저장
function saveAddExtraCostModal() {
  const item = document.getElementById('newExtraItem').value.trim();
  const price = Number(document.getElementById('newExtraPrice').value || 0);
  const qty = Number(document.getElementById('newExtraQty').value || 1);

  if (!item) return alert('지출 항목명을 입력하세요.');

  const dateStr = `${costYear}-${String(costMonth).padStart(2, '0')}-01`;

  extraCosts.push({ 
    id: `c_${Date.now()}`, 
    date: dateStr, 
    item, 
    price, 
    qty 
  });
  
  saveAll();
  closeAddExtraCostModal();
  renderCostSection();
}

// 📌 5-11. 기타 지출 항목 수정 모달창 열기
function openEditExtraCostModal(id) {
  editingExtraCostId = id;
  const c = extraCosts.find(x => x.id === id);
  if (!c) return;

  document.getElementById('editExtraItem').value = c.item || '';
  document.getElementById('editExtraPrice').value = c.price || 0;
  document.getElementById('editExtraQty').value = c.qty || 1;

  document.getElementById('editExtraCostModal').classList.remove('hidden');
}

// 📌 5-12. 기타 지출 수정 모달창 닫기
function closeEditExtraCostModal() { document.getElementById('editExtraCostModal').classList.add('hidden'); }

// 📌 5-13. 수정된 기타 지출 항목 정보 저장
function saveEditExtraCostModal() {
  if (!editingExtraCostId) return;
  const c = extraCosts.find(x => x.id === editingExtraCostId);
  if (!c) return;

  const item = document.getElementById('editExtraItem').value.trim();
  const price = Number(document.getElementById('editExtraPrice').value || 0);
  const qty = Number(document.getElementById('editExtraQty').value || 1);

  if (!item) return alert('항목명을 입력하세요.');

  c.item = item;
  c.price = price;
  c.qty = qty;
  
  if (!c.date) {
    c.date = `${costYear}-${String(costMonth).padStart(2, '0')}-01`;
  }

  saveAll();
  closeEditExtraCostModal();
  renderCostSection();
}

// 📌 5-14. 기타 지출 항목 삭제 처리
async function deleteExtraCostFromModal() {
  if (!editingExtraCostId) return;
  const isOk = await showCustomConfirm('해당 지출 내역을 삭제하시겠습니까?');
  if (isOk) {
    extraCosts = extraCosts.filter(c => c.id !== editingExtraCostId);
    saveAll();
    closeEditExtraCostModal();
    renderCostSection();
  }
}

// =========================================================================
// 📌 [마스터 관리 & 이력 확장] 5-15 ~ 5-18. 유료 프로그램 마스터 및 단가 이력
// =========================================================================

// 📌 5-15-A. 유료 프로그램 마스터 통합 관리 모달창 열기
function openPaidProgramMasterModal() {
  renderPaidProgramMasterList();
  const modal = document.getElementById('paidProgramMasterModal');
  if (modal) modal.classList.remove('hidden');
}

// 📌 5-15-B. 유료 프로그램 마스터 통합 관리 모달창 닫기
function closePaidProgramMasterModal() {
  const modal = document.getElementById('paidProgramMasterModal');
  if (modal) modal.classList.add('hidden');
}

// 📌 5-15-C. 마스터 프로그램 목록 카드 렌더링 (지급방식 -> 비용구분 -> 프로그램명 정렬 적용)
function renderPaidProgramMasterList() {
  const container = document.getElementById('paidProgramMasterContainer');
  if (!container) return;

  if (paidProgramMasterList.length === 0) {
    container.innerHTML = `<div class="p-8 text-center text-slate-400 font-bold">등록된 유료 프로그램이 없습니다. 신규 프로그램을 등록해 보세요.</div>`;
    return;
  }

  // 📌 다중 정렬 (1. 계좌이체/카드 -> 2. 비용구분 type1/type2/type3 -> 3. 프로그램명 가나다순)
  const sortedMasterList = [...paidProgramMasterList].sort((a, b) => {
    // 1순위: 지급 방식 (계좌이체 -> 카드)
    const payA = a.defaultPayMethod || '계좌이체';
    const payB = b.defaultPayMethod || '계좌이체';
    if (payA !== payB) {
      if (payA === '계좌이체') return -1;
      if (payB === '계좌이체') return 1;
    }

    // 2순위: 비용 구분 (type1 -> type2 -> type3)
    const typeA = a.defaultType || 'type1';
    const typeB = b.defaultType || 'type1';
    if (typeA !== typeB) {
      return typeA.localeCompare(typeB);
    }

    // 3순위: 프로그램 명 (가나다 오름차순)
    return (a.name || '').localeCompare(b.name || '', 'ko');
  });

  container.innerHTML = sortedMasterList.map(p => {
    const costType = p.defaultType || 'type1';
    let typeBadge = '<span class="px-2 py-0.5 bg-slate-100 text-slate-700 text-xs font-bold rounded">1.강사비 정액형</span>';
    let feeDetailText = `기본 강사비: ₩ ${(p.defaultTeacherFee || 0).toLocaleString()}원`;

    if (costType === 'type2') {
      typeBadge = '<span class="px-2 py-0.5 bg-emerald-100 text-emerald-800 text-xs font-bold rounded">2.강사비+재료비형</span>';
      feeDetailText = `강사비: ₩ ${(p.defaultTeacherFee || 0).toLocaleString()}원 / 인당 재료비: ₩ ${(p.defaultMatFee || 0).toLocaleString()}원`;
    } else if (costType === 'type3') {
      typeBadge = '<span class="px-2 py-0.5 bg-amber-100 text-amber-800 text-xs font-bold rounded">3.인당 체험비형</span>';
      feeDetailText = `1인당 체험비: ₩ ${(p.defaultPerPersonFee || 0).toLocaleString()}원`;
    }

    return `
      <div class="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs flex flex-col sm:flex-row justify-between sm:items-center gap-3">
        <div>
          <div class="flex items-center gap-2 flex-wrap">
            <h4 class="font-black text-slate-900 text-base sm:text-lg">${p.name}</h4>
            <span class="px-2.5 py-0.5 rounded-full text-xs font-bold ${p.defaultPayMethod === '카드' ? 'bg-purple-100 text-purple-800' : 'bg-blue-100 text-blue-800'}">
              ${p.defaultPayMethod || '계좌이체'}
            </span>
            ${typeBadge}
          </div>
          <p class="text-xs sm:text-sm text-slate-500 mt-1 font-bold">
            ${feeDetailText}
          </p>
        </div>
        <div class="flex items-center gap-2">
          <button onclick="openPaidProgramHistoryModal('${p.name}')" class="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-black text-xs sm:text-sm rounded-xl border border-slate-200">
            📜 이력
          </button>
          <button onclick="openEditMasterProgModal('${p.id}')" class="px-3 py-1.5 bg-blue-50 border border-blue-200 text-blue-700 hover:bg-blue-100 font-bold rounded-xl text-xs sm:text-sm">
            수정
          </button>
          <button onclick="deletePaidProgramMaster('${p.id}')" class="px-3 py-1.5 bg-rose-50 border border-rose-200 text-rose-700 hover:bg-rose-100 font-bold rounded-xl text-xs sm:text-sm">
            삭제
          </button>
        </div>
      </div>
    `;
  }).join('');
}

// 📌 5-16-A. 마스터 프로그램 신규 등록/수정 모달창 열기
function openEditMasterProgModal(id = null) {
  editingMasterProgId = id;
  const p = paidProgramMasterList.find(x => x.id === id) || { 
    name: '', 
    defaultPayMethod: '계좌이체', 
    defaultType: 'type1',
    defaultTeacherFee: 80000, 
    defaultMatFee: 5000,
    defaultPerPersonFee: 20000,
    defaultAttendees: 6
  };

  const titleEl = document.getElementById('masterProgTitle');
  if (titleEl) titleEl.innerText = id ? '유료 프로그램 정보 수정' : '신규 유료 프로그램 등록';

  document.getElementById('masterProgName').value = p.name || '';
  document.getElementById('masterPayMethod').value = p.defaultPayMethod || '계좌이체';
  
  const radios = document.getElementsByName('masterCostTypeRadio');
  radios.forEach(r => r.checked = (r.value === (p.defaultType || 'type1')));

  renderMasterCostInputs(p);

  document.getElementById('editMasterProgModal').classList.remove('hidden');
}

// 📌 5-16-B. 마스터 모달 내 비용 방식 라디오 선택에 따른 세부 단가 입력 폼 동적 렌더링
function renderMasterCostInputs(pObj = null) {
  const container = document.getElementById('masterCostInputsContainer');
  if (!container) return;

  const costType = document.querySelector('input[name="masterCostTypeRadio"]:checked')?.value || 'type1';
  const tFee = pObj?.defaultTeacherFee ?? 80000;
  const mFee = pObj?.defaultMatFee ?? 5000;
  const pFee = pObj?.defaultPerPersonFee ?? 20000;

  if (costType === 'type1') {
    container.innerHTML = `
      <div>
        <label class="block text-xs font-bold text-slate-700 mb-1">회당 기본 강사비 (원)</label>
        <input type="number" id="masterTeacherFee" value="${tFee}" step="5000" class="w-full p-2.5 border border-slate-200 rounded-xl font-bold text-sm outline-none bg-white focus:border-blue-500">
      </div>
    `;
  } else if (costType === 'type2') {
    container.innerHTML = `
      <div class="grid grid-cols-2 gap-2">
        <div>
          <label class="block text-xs font-bold text-slate-700 mb-1">회당 기본 강사비 (원)</label>
          <input type="number" id="masterTeacherFee" value="${tFee}" step="5000" class="w-full p-2.5 border border-slate-200 rounded-xl font-bold text-sm outline-none bg-white focus:border-blue-500">
        </div>
        <div>
          <label class="block text-xs font-bold text-slate-700 mb-1">인당 기본 재료비 (원)</label>
          <input type="number" id="masterMatFee" value="${mFee}" step="1000" class="w-full p-2.5 border border-slate-200 rounded-xl font-bold text-sm outline-none bg-white focus:border-blue-500">
        </div>
      </div>
    `;
  } else if (costType === 'type3') {
    container.innerHTML = `
      <div>
        <label class="block text-xs font-bold text-slate-700 mb-1">인당 기본 체험비 (원)</label>
        <input type="number" id="masterPerPersonFee" value="${pFee}" step="1000" class="w-full p-2.5 border border-slate-200 rounded-xl font-bold text-sm outline-none bg-white focus:border-blue-500">
      </div>
    `;
  }
}

// 📌 5-16-C. 마스터 프로그램 등록/수정 모달 닫기
function closeEditMasterProgModal() {
  document.getElementById('editMasterProgModal').classList.add('hidden');
}

// 📌 5-16-D. 마스터 프로그램 저장 (3가지 비용 방식 단가 포함)
function saveMasterProgModal() {
  const name = document.getElementById('masterProgName').value.trim();
  if (!name) return alert('프로그램 이름을 입력하세요.');

  const defaultPayMethod = document.getElementById('masterPayMethod').value;
  const defaultType = document.querySelector('input[name="masterCostTypeRadio"]:checked')?.value || 'type1';

  const defaultTeacherFee = Number(document.getElementById('masterTeacherFee')?.value || 0);
  const defaultMatFee = Number(document.getElementById('masterMatFee')?.value || 0);
  const defaultPerPersonFee = Number(document.getElementById('masterPerPersonFee')?.value || 0);

  if (editingMasterProgId) {
    const target = paidProgramMasterList.find(x => x.id === editingMasterProgId);
    if (target) {
      target.name = name;
      target.defaultPayMethod = defaultPayMethod;
      target.defaultType = defaultType;
      target.defaultTeacherFee = defaultTeacherFee;
      target.defaultMatFee = defaultMatFee;
      target.defaultPerPersonFee = defaultPerPersonFee;
    }
  } else {
    paidProgramMasterList.push({
      id: `pp_${Date.now()}`,
      name,
      defaultPayMethod,
      defaultType,
      defaultTeacherFee,
      defaultMatFee,
      defaultPerPersonFee,
      defaultAttendees: 6
    });
  }

  saveAll();
  closeEditMasterProgModal();
  renderPaidProgramMasterList();
  renderCostSection();
}

// 📌 5-17. 마스터 프로그램 삭제
async function deletePaidProgramMaster(id) {
  const p = paidProgramMasterList.find(x => x.id === id);
  if (!p) return;

  const isOk = await showCustomConfirm(`'${p.name}' 유료 프로그램을 마스터 목록에서 삭제하시겠습니까?`);
  if (isOk) {
    paidProgramMasterList = paidProgramMasterList.filter(x => x.id !== id);
    saveAll();
    renderPaidProgramMasterList();
    renderCostSection();
  }
}

// 📌 5-18-A. 특정 유료 프로그램의 월별 단가 변경 이력(History) 타임라인 모달 열기
function openPaidProgramHistoryModal(pName) {
  currentProgramHistoryTarget = pName;
  const titleEl = document.getElementById('historyProgTitle');
  if (titleEl) titleEl.innerText = `'${pName}' 월별 단가 변경 이력`;
  
  const historyContainer = document.getElementById('paidProgHistoryTimeline');
  if (!historyContainer) return;

  const historyKeys = Object.keys(paidProgramConfigs || {})
    .filter(k => k.startsWith(`${pName}_`))
    .sort()
    .reverse();

  if (historyKeys.length === 0) {
    historyContainer.innerHTML = `<div class="p-6 text-center text-slate-400 font-bold">등록된 월별 단가 변경 이력이 없습니다. (기본 마스터 설정값 적용 중)</div>`;
  } else {
    historyContainer.innerHTML = historyKeys.map(k => {
      const ym = k.replace(`${pName}_`, '');
      const cfg = paidProgramConfigs[k];

      let typeDesc = '강사비 정액형';
      let amountDesc = `회당 강사비 ₩ ${(cfg.teacherFee || 0).toLocaleString()}원`;

      if (cfg.type === 'type2') {
        typeDesc = '강사비 + 재료비형';
        amountDesc = `강사비 ₩ ${(cfg.teacherFee || 0).toLocaleString()}원 / 재료비 ₩ ${(cfg.matFee || 0).toLocaleString()}원 (${cfg.attendees || 0}명)`;
      } else if (cfg.type === 'type3') {
        typeDesc = '인당 체험비형';
        amountDesc = `1인당 체험비 ₩ ${(cfg.perPersonFee || 0).toLocaleString()}원 (${cfg.attendees || 0}명)`;
      }

      return `
        <div class="p-3.5 bg-slate-50 rounded-xl border border-slate-200 flex justify-between items-center">
          <div>
            <div class="flex items-center gap-2 flex-wrap">
              <span class="font-black text-blue-600 text-sm sm:text-base">${ym}</span>
              <span class="text-xs font-bold px-2 py-0.5 rounded bg-slate-200 text-slate-700">${cfg.payMethod || '계좌이체'}</span>
              <span class="text-xs font-bold px-2 py-0.5 rounded bg-emerald-100 text-emerald-800">${typeDesc}</span>
            </div>
            <p class="text-xs sm:text-sm text-slate-600 font-bold mt-1">${amountDesc}</p>
          </div>
        </div>
      `;
    }).join('');
  }

  document.getElementById('paidProgHistoryModal').classList.remove('hidden');
}

// 📌 5-18-B. 월별 단가 변경 이력 모달 닫기
function closePaidProgramHistoryModal() {
  document.getElementById('paidProgHistoryModal').classList.add('hidden');
}
