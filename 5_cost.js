// =========================================================================
// [5번 모듈] 비용 관리 & 기타 지출 (Cost & Expenses)
// =========================================================================
// 💡 모듈 역할:
// 1. 선택 연월 기준 유료 프로그램 진행 횟수 및 단가 설정 조회/상속/저장
// 2. 강사비 정액형 / 강사비+재료비형 / 인당 체험비형 방식별 월 예상 산출금 계산
// 3. 계좌이체 지출 및 카드 지출 내역 자동 분류 및 정렬
// 4. 기타 잡비/운영비/추가 지출 항목 등록, 수정, 삭제 (CRUD)
// =========================================================================

// 📌 5-1-A. 특정 연월(yyyy-mm) 기준 유료 프로그램의 단가 설정 가져오기 (해당 월 설정 없으면 가장 최근 과거 월 설정 상속)
function getPaidProgramConfigForMonth(pName, year, month) {
  const currentKey = `${pName}_${year}-${String(month).padStart(2, '0')}`;
  
  // 1. 현재 선택 연월의 설정이 바로 존재하면 반환
  if (paidProgramConfigs[currentKey]) {
    return paidProgramConfigs[currentKey];
  }

  // 2. 단일 키(기존 데이터 방식 호환)가 있으면 반환
  if (paidProgramConfigs[pName]) {
    return paidProgramConfigs[pName];
  }

  // 3. 이전 달(과거) 데이터 중 가장 최근 설정 검색
  const currentTargetStr = `${year}-${String(month).padStart(2, '0')}`;
  const pastKeys = Object.keys(paidProgramConfigs)
    .filter(k => k.startsWith(`${pName}_`))
    .map(k => k.replace(`${pName}_`, ''))
    .filter(ym => ym <= currentTargetStr)
    .sort();

  if (pastKeys.length > 0) {
    const latestPastKey = `${pName}_${pastKeys[pastKeys.length - 1]}`;
    return paidProgramConfigs[latestPastKey];
  }

  // 4. 아예 설정 이력이 없으면 기본 초기값 반환
  return { payMethod: '계좌이체', type: 'type1', teacherFee: 90000, matFee: 5000, perPersonFee: 20000, attendees: 5 };
}

// 📌 5-1-B. 특정 연월(yyyy-mm) 기준 유료 프로그램의 단가 설정 저장하기
function setPaidProgramConfigForMonth(pName, year, month, configObj) {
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

// 📌 5-2. 선택 월별 유료 프로그램 자동 집계 (계좌이체/카드 분리 및 비용방식 1->2->3 순 정렬)
function renderCostSection() {
  document.getElementById('costMonthTitle').innerText = `${costYear}년 ${costMonth}월 지출 관리`;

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

  // 📌 버그 수정: 월별 단가 헬퍼 함수(getPaidProgramConfigForMonth)를 사용하여 정렬 수행
  progNames.sort((a, b) => {
    const cfgA = getPaidProgramConfigForMonth(a, costYear, costMonth);
    const cfgB = getPaidProgramConfigForMonth(b, costYear, costMonth);
    
    // 비용 방식 비교 (type1, type2, type3)
    if (cfgA.type !== cfgB.type) {
      return (cfgA.type || 'type1').localeCompare(cfgB.type || 'type1');
    }
    // 동일한 방식일 경우 프로그램명 가나다순 정렬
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

    const rowHtml = `
      <tr class="hover:bg-slate-50 transition-colors border-b border-slate-100">
        <td class="p-3.5 sm:p-4 font-black text-slate-900 text-sm sm:text-base whitespace-nowrap">${pName}</td>
        <td class="p-3.5 sm:p-4 font-black text-blue-600 text-sm sm:text-base whitespace-nowrap">${count} 회</td>
        <td class="p-3.5 sm:p-4 font-bold text-slate-700 text-xs sm:text-sm whitespace-nowrap">${typeDesc}</td>
        <td class="p-3.5 sm:p-4 text-slate-600 text-xs sm:text-sm whitespace-nowrap">${detailDesc}</td>
        <td class="p-3.5 sm:p-4 font-black text-rose-600 text-sm sm:text-base whitespace-nowrap">₩ ${costTotal.toLocaleString()}</td>
        <td class="p-3.5 sm:p-4 text-center whitespace-nowrap">
          <button onclick="openPaidCostModal('${pName}', ${count})" class="px-3 py-1.5 bg-amber-500 hover:bg-amber-600 text-white font-bold rounded-xl text-xs sm:text-sm shadow-2xs">
            설정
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
    if (bankCount === 0) {
      bankTbody.innerHTML = `<tr><td colspan="6" class="p-5 text-center text-slate-400 font-bold text-sm">${costYear}년 ${costMonth}월 [계좌이체] 유료 프로그램이 없습니다.</td></tr>`;
    } else {
      bankTbody.innerHTML = bankHtml;
    }
  }

  if (cardTbody) {
    if (cardCount === 0) {
      cardTbody.innerHTML = `<tr><td colspan="6" class="p-5 text-center text-slate-400 font-bold text-sm">${costYear}년 ${costMonth}월 [카드 지출] 유료 프로그램이 없습니다.</td></tr>`;
    } else {
      cardTbody.innerHTML = cardHtml;
    }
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

let curConfigProgName = '', curConfigProgCount = 0;

// 📌 5-3. 프로그램 비용 설정 모달창 열기 (선택 연월 기준 단가 불러오기)
function openPaidCostModal(pName, count) {
  curConfigProgName = pName;
  curConfigProgCount = count;
  document.getElementById('paidCostProgTitle').innerText = `${pName} 비용 설정 (${costYear}년 ${costMonth}월)`;
  document.getElementById('paidCostMonthCountMsg').innerText = `월 진행 횟수: ${count}회`;

  // 📌 현재 비용 탭에서 선택된 연/월(costYear, costMonth)의 단가 설정 가져오기
  const cfg = getPaidProgramConfigForMonth(pName, costYear, costMonth);
  
  // 지급방식 라디오 선택
  const payRadios = document.getElementsByName('payMethod');
  payRadios.forEach(r => r.checked = (r.value === (cfg.payMethod || '계좌이체')));

  // 비용 계산 방식 라디오 선택
  const typeRadios = document.getElementsByName('costType');
  typeRadios.forEach(r => r.checked = (r.value === (cfg.type || 'type1')));

  renderCostInputs(cfg);
  document.getElementById('paidProgCostModal').classList.remove('hidden');
}

// 📌 5-4. 프로그램 비용 설정 모달창 닫기
function closePaidCostModal() { document.getElementById('paidProgCostModal').classList.add('hidden'); }

// 📌 5-5. 산정 방식 타입 선택에 따른 세부 금액/인원 입력 폼 렌더링
function renderCostInputs(cfgData = null) {
  const type = document.querySelector('input[name="costType"]:checked')?.value || 'type1';
  const container = document.getElementById('costInputsContainer');

  // 📌 버그 수정: 월별 단가 데이터(cfgData 또는 헬퍼 함수 조회값)를 안전하게 사용
  const existing = cfgData || getPaidProgramConfigForMonth(curConfigProgName, costYear, costMonth);

  if (type === 'type1') {
    container.innerHTML = `
      <div>
        <label class="block font-bold mb-1">회당 강사비 (원)</label>
        <input type="number" id="cfgTeacherFee" step="5000" oninput="calcPredictedCost()" value="${existing.teacherFee ?? 50000}" class="w-full p-2.5 border rounded-xl outline-none font-bold">
      </div>
    `;
  } else if (type === 'type2') {
    container.innerHTML = `
      <div class="grid grid-cols-2 gap-2">
        <div>
          <label class="block font-bold mb-1">회당 강사비 (원)</label>
          <input type="number" id="cfgTeacherFee" step="5000" oninput="calcPredictedCost()" value="${existing.teacherFee ?? 50000}" class="w-full p-2.5 border rounded-xl outline-none font-bold">
        </div>
        <div>
          <label class="block font-bold mb-1">1인당 재료비 (원)</label>
          <input type="number" id="cfgMatFee" step="5000" oninput="calcPredictedCost()" value="${existing.matFee ?? 5000}" class="w-full p-2.5 border rounded-xl outline-none font-bold">
        </div>
      </div>
      <div>
        <label class="block font-bold mb-1">참석 인원 (명)</label>
        <input type="number" id="cfgAttendees" min="1" oninput="calcPredictedCost()" value="${existing.attendees ?? 6}" class="w-full p-2.5 border rounded-xl outline-none font-bold">
      </div>
    `;
  } else if (type === 'type3') {
    container.innerHTML = `
      <div class="grid grid-cols-2 gap-2">
        <div>
          <label class="block font-bold mb-1">1인당 체험비 (원)</label>
          <input type="number" id="cfgPerPersonFee" step="5000" oninput="calcPredictedCost()" value="${existing.perPersonFee ?? 10000}" class="w-full p-2.5 border rounded-xl outline-none font-bold">
        </div>
        <div>
          <label class="block font-bold mb-1">참석 인원 (명)</label>
          <input type="number" id="cfgAttendees" min="1" oninput="calcPredictedCost()" value="${existing.attendees ?? 6}" class="w-full p-2.5 border rounded-xl outline-none font-bold">
        </div>
      </div>
    `;
  }
  calcPredictedCost();
}

// 📌 5-6. 모달 내부 예측 월 합계 금액 실시간 계산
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

// 📌 5-7. 프로그램 지출 단가 및 지급방식 설정 저장 (선택 연월 키로 독립 저장)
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
  
  // 📌 현재 연/월(costYear, costMonth) 전용 키로 단가 데이터 저장
  setPaidProgramConfigForMonth(curConfigProgName, costYear, costMonth, newConfig);
  
  saveAll();
  closePaidCostModal();
  renderCostSection();
}

// 📌 5-8. 기타 지출 신규 등록 모달 열기 (prompt 대체)
function openAddExtraCostModal() {
  document.getElementById('newExtraItem').value = '';
  document.getElementById('newExtraPrice').value = 20000;
  document.getElementById('newExtraQty').value = 1;
  document.getElementById('addExtraCostModal').classList.remove('hidden');
}

// 📌 5-8-B. 기타 지출 신규 등록 모달 닫기
function closeAddExtraCostModal() {
  document.getElementById('addExtraCostModal').classList.add('hidden');
}

// 📌 5-8-C. 기타 지출 신규 등록 저장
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

let editingExtraCostId = null;

// 📌 5-9. 기타 지출 항목 수정 모달창 열기
function openEditExtraCostModal(id) {
  editingExtraCostId = id;
  const c = extraCosts.find(x => x.id === id);
  if (!c) return;

  document.getElementById('editExtraItem').value = c.item || '';
  document.getElementById('editExtraPrice').value = c.price || 0;
  document.getElementById('editExtraQty').value = c.qty || 1;

  document.getElementById('editExtraCostModal').classList.remove('hidden');
}

// 📌 5-10. 기타 지출 수정 모달창 닫기
function closeEditExtraCostModal() {
  document.getElementById('editExtraCostModal').classList.add('hidden');
}

// 📌 5-11. 수정된 기타 지출 항목 정보 저장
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

// 📌 5-12. 기타 지출 항목 삭제 처리 (커스텀 모달 적용)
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
