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

let currentProgramHistoryTarget = null; // 📌 단가 이력 조회 대상 프로그램명
let editingMasterProgId = null;         // 📌 마스터 수정 중인 프로그램 ID
let editingExtraCostId = null;          // 📌 수정 중인 기타 지출 항목 ID
let masterProgFilter = 'all';           // 📌 마스터 관리 상태 필터 ('all', 'active', 'ended')

// 📌 5-0-A. 특정 연월(yyyy-mm) 기준 유료 프로그램의 상태(이용중/종료) 가져오기
function getPaidProgramStatusForMonth(pName, year, month) {
  const targetYM = `${year}-${String(month).padStart(2, '0')}`;
  
  if (typeof paidProgramConfigs === 'undefined' || !paidProgramConfigs) {
    return '이용중';
  }

  const pastKeys = Object.keys(paidProgramConfigs)
    .filter(k => k.startsWith(`${pName}_`))
    .map(k => k.replace(`${pName}_`, ''))
    .filter(ym => ym <= targetYM)
    .sort();

  if (pastKeys.length > 0) {
    const latestPastKey = `${pName}_${pastKeys[pastKeys.length - 1]}`;
    return paidProgramConfigs[latestPastKey]?.status || '이용중';
  }

  return '이용중';
}

// 📌 5-1-A. 특정 연월(yyyy-mm) 기준 유료 프로그램의 단가 설정 가져오기 (없을 경우 과거 데이터 상속)
function getPaidProgramConfigForMonth(pName, year, month) {
  const targetYM = `${year}-${String(month).padStart(2, '0')}`;
  
  if (typeof paidProgramConfigs === 'undefined' || !paidProgramConfigs) {
    paidProgramConfigs = {};
  }

  // 1. 현재 선택 연월 키(pName_yyyy-mm)가 정확히 존재하면 반환
  const directKey = `${pName}_${targetYM}`;
  if (paidProgramConfigs[directKey]) {
    return { ...paidProgramConfigs[directKey] };
  }

  // 2. 이력 키 중 (pName_yyyy-mm) 형태에서 targetYM 이하인 가장 최근 과거 설정 자동 상속
  const pastKeys = Object.keys(paidProgramConfigs)
    .filter(k => k.startsWith(`${pName}_`))
    .map(k => k.replace(`${pName}_`, ''))
    .filter(ym => ym <= targetYM)
    .sort();

  if (pastKeys.length > 0) {
    const latestPastKey = `${pName}_${pastKeys[pastKeys.length - 1]}`;
    return { ...paidProgramConfigs[latestPastKey] };
  }

  // 3. 단일 키(구버전 데이터 호환)가 있을 경우 반환
  if (paidProgramConfigs[pName]) {
    return { ...paidProgramConfigs[pName] };
  }

  // 4. 이력이 전혀 없는 신규 프로그램일 경우 마스터 기본 설정값 반환
  const master = (typeof paidProgramMasterList !== 'undefined') 
    ? paidProgramMasterList.find(p => p.name === pName) 
    : null;

  if (master) {
    return {
      status: '이용중',
      payMethod: master.defaultPayMethod || '계좌이체',
      type: master.defaultType || 'type1',
      teacherFee: master.defaultTeacherFee ?? 90000,
      matFee: master.defaultMatFee ?? 0,
      perPersonFee: master.defaultPerPersonFee ?? 0,
      attendees: master.defaultAttendees ?? 6
    };
  }

  return { status: '이용중', payMethod: '계좌이체', type: 'type1', teacherFee: 90000, matFee: 0, perPersonFee: 0, attendees: 6 };
}

// 📌 5-1-B. 특정 연월(yyyy-mm) 기준 유료 프로그램의 단가 설정 저장하기
function setPaidProgramConfigForMonth(pName, year, month, configObj) {
  if (typeof paidProgramConfigs === 'undefined' || !paidProgramConfigs) {
    paidProgramConfigs = {};
  }
  
  let targetYM = '';
  if (typeof year === 'string' && year.includes('-')) {
    targetYM = year;
    configObj = month;
  } else {
    targetYM = `${year}-${String(month).padStart(2, '0')}`;
  }

  const key = `${pName}_${targetYM}`;
  paidProgramConfigs[key] = {
    ...configObj,
    startYM: targetYM
  };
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

// 📌 5-2. 선택 월별 유료 프로그램 및 기타 지출 자동 집계 렌더링 (모바일 카드형 & PC 테이블 반응형 적용)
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
              // 📌 해당 연월 기준 '이용중' 상태인 경우에만 횟수 카운트
              const progStatus = getPaidProgramStatusForMonth(g.name, costYear, costMonth);
              if (progStatus === '이용중') {
                paidProgCounts[g.name] = (paidProgCounts[g.name] || 0) + 1;
              }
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

  let bankRowHtml = '';
  let bankCardHtml = '';
  let cardRowHtml = '';
  let cardCardHtml = '';

  let bankCount = 0;
  let cardCount = 0;
  let paidTotalSum = 0;

  progNames.forEach(pName => {
    const count = paidProgCounts[pName];
    const cfg = getPaidProgramConfigForMonth(pName, costYear, costMonth);
    const payMethod = cfg.payMethod || '계좌이체';
    const attendees = cfg.attendees ?? 6;

    let costTotal = 0;
    let typeDesc = '1. 강사비 정액형';
    let detailDesc = `회당 강사비 ${(cfg.teacherFee || 0).toLocaleString()}원`;
    let attendeesInputHtml = `<span class="text-slate-400 font-bold">-</span>`;

    if (cfg.type === 'type1') {
      costTotal = (cfg.teacherFee || 0) * count;
    } else if (cfg.type === 'type2') {
      typeDesc = '2. 강사비+재료비형';
      detailDesc = `강사비 ${(cfg.teacherFee || 0).toLocaleString()}원 / 재료비 ${(cfg.matFee || 0).toLocaleString()}원`;
      costTotal = ((cfg.teacherFee || 0) + ((cfg.matFee || 0) * attendees)) * count;
      
      attendeesInputHtml = `
        <div class="flex items-center justify-center gap-1">
          <input type="number" min="1" value="${attendees}" 
                 onchange="updatePaidProgramAttendees('${pName}', this.value)"
                 class="w-16 p-1.5 text-center font-black text-blue-700 bg-white border border-slate-300 rounded-lg outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-200">
          <span class="text-xs font-bold text-slate-500">명</span>
        </div>
      `;
    } else if (cfg.type === 'type3') {
      typeDesc = '3. 인당 체험비형';
      detailDesc = `1인당 체험비 ${(cfg.perPersonFee || 0).toLocaleString()}원`;
      costTotal = ((cfg.perPersonFee || 0) * attendees) * count;

      attendeesInputHtml = `
        <div class="flex items-center justify-center gap-1">
          <input type="number" min="1" value="${attendees}" 
                 onchange="updatePaidProgramAttendees('${pName}', this.value)"
                 class="w-16 p-1.5 text-center font-black text-amber-700 bg-white border border-amber-300 rounded-lg outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-200">
          <span class="text-xs font-bold text-slate-500">명</span>
        </div>
      `;
    }

    paidTotalSum += costTotal;

    // 📌 1. PC/태블릿 전용 테이블 Row HTML
    const rowHtml = `
      <tr class="hover:bg-slate-50 transition-colors border-b border-slate-100">
        <td class="p-3.5 sm:p-4 font-black text-slate-900 text-sm sm:text-base whitespace-nowrap">${pName}</td>
        <td class="p-3.5 sm:p-4 font-black text-blue-600 text-sm sm:text-base whitespace-nowrap">${count} 회</td>
        <td class="p-3.5 sm:p-4 font-bold text-slate-700 text-xs sm:text-sm whitespace-nowrap">${typeDesc}</td>
        <td class="p-3.5 sm:p-4 text-slate-600 text-xs sm:text-sm whitespace-nowrap">${detailDesc}</td>
        <td class="p-3.5 sm:p-4 text-center whitespace-nowrap">${attendeesInputHtml}</td>
        <td class="p-3.5 sm:p-4 font-black text-rose-600 text-sm sm:text-base whitespace-nowrap">₩ ${costTotal.toLocaleString()}</td>
        <td class="p-3.5 sm:p-4 text-center whitespace-nowrap">
          <button onclick="openPaidProgramHistoryModal('${pName}')" class="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl text-xs sm:text-sm border border-slate-200 shadow-2xs">
            📜 단가 이력
          </button>
        </td>
      </tr>
    `;

    // 📌 2. 모바일 전용 카드 HTML
    const cardHtml = `
      <div class="bg-white p-4 rounded-2xl border border-slate-200 space-y-3 shadow-2xs">
        <div class="flex justify-between items-start border-b border-slate-100 pb-2.5">
          <div>
            <div class="flex items-center gap-1.5 mb-1">
              <span class="px-2 py-0.5 text-[10px] font-black rounded ${payMethod === '카드' ? 'bg-purple-100 text-purple-800' : 'bg-blue-100 text-blue-800'}">${payMethod}</span>
              <span class="px-2 py-0.5 text-[10px] font-bold bg-slate-100 text-slate-700 rounded">${typeDesc}</span>
            </div>
            <h4 class="font-black text-slate-900 text-base">${pName}</h4>
          </div>
          <button onclick="openPaidProgramHistoryModal('${pName}')" class="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl text-xs border border-slate-200 shrink-0">
            📜 단가 이력
          </button>
        </div>

        <div class="space-y-1.5 text-xs text-slate-600 font-bold">
          <div class="flex justify-between">
            <span>월 진행 횟수:</span>
            <span class="text-blue-600 font-black">${count}회</span>
          </div>
          <div class="flex justify-between items-center">
            <span>인원 설정:</span>
            <div>${attendeesInputHtml}</div>
          </div>
          <div class="flex justify-between">
            <span>단가 상세:</span>
            <span class="text-slate-800 font-semibold">${detailDesc}</span>
          </div>
        </div>

        <div class="flex justify-between items-center pt-2.5 border-t border-slate-100">
          <span class="text-xs font-black text-slate-500">월 예상 금액</span>
          <span class="text-base font-black text-rose-600">₩ ${costTotal.toLocaleString()}</span>
        </div>
      </div>
    `;

    if (payMethod === '카드') {
      cardRowHtml += rowHtml;
      cardCardHtml += cardHtml;
      cardCount++;
    } else {
      bankRowHtml += rowHtml;
      bankCardHtml += cardHtml;
      bankCount++;
    }
  });

  const bankTbody = document.getElementById('paidBankTableBody');
  const cardTbody = document.getElementById('paidCardTableBody');

// 📌 계좌이체 집계 렌더링 (모바일 100% 카드 + PC 테이블)
  if (bankTbody) {
    if (bankCount === 0) {
      bankTbody.innerHTML = `<tr><td colspan="7" class="p-5 text-center text-slate-400 font-bold text-sm">${costYear}년 ${costMonth}월 [계좌이체] 유료 프로그램이 없습니다.</td></tr>`;
    } else {
      bankTbody.innerHTML = `
        <!-- 모바일 전용 뷰: 7개 셀을 합치고(colspan=7) 100% 너비 카드로 출력 -->
        <tr class="block sm:hidden border-none">
          <td colspan="7" class="p-0 border-none bg-transparent w-full">
            <div class="space-y-3 p-1 w-full">
              ${bankCardHtml}
            </div>
          </td>
        </tr>
        <!-- PC 전용 뷰: 기존 표 행 출력 -->
        <tr class="hidden sm:table-row-group border-none">
          <td colspan="7" class="p-0 border-none">
            <div class="overflow-x-auto swiper-no-swiping">
              <table class="w-full text-left text-sm sm:text-base border-collapse min-w-[650px]">
                <thead>
                  <tr class="bg-slate-50 text-slate-700 font-bold border-b border-slate-200">
                    <th class="p-3.5">프로그램명</th>
                    <th class="p-3.5">월 진행 횟수</th>
                    <th class="p-3.5">비용 방식</th>
                    <th class="p-3.5">단가 설정 상세</th>
                    <th class="p-3.5 text-center">인원</th>
                    <th class="p-3.5">월 총 금액</th>
                    <th class="p-3.5 text-center">단가 변경</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-slate-100">${bankRowHtml}</tbody>
              </table>
            </div>
          </td>
        </tr>
      `;
    }
  }

  // 📌 카드 지출 집계 렌더링 (모바일 100% 카드 + PC 테이블)
  if (cardTbody) {
    if (cardCount === 0) {
      cardTbody.innerHTML = `<tr><td colspan="7" class="p-5 text-center text-slate-400 font-bold text-sm">${costYear}년 ${costMonth}월 [카드 지출] 유료 프로그램이 없습니다.</td></tr>`;
    } else {
      cardTbody.innerHTML = `
        <!-- 모바일 전용 뷰: 7개 셀을 합치고(colspan=7) 100% 너비 카드로 출력 -->
        <tr class="block sm:hidden border-none">
          <td colspan="7" class="p-0 border-none bg-transparent w-full">
            <div class="space-y-3 p-1 w-full">
              ${cardCardHtml}
            </div>
          </td>
        </tr>
        <!-- PC 전용 뷰: 기존 표 행 출력 -->
        <tr class="hidden sm:table-row-group border-none">
          <td colspan="7" class="p-0 border-none">
            <div class="overflow-x-auto swiper-no-swiping">
              <table class="w-full text-left text-sm sm:text-base border-collapse min-w-[650px]">
                <thead>
                  <tr class="bg-slate-50 text-slate-700 font-bold border-b border-slate-200">
                    <th class="p-3.5">프로그램명</th>
                    <th class="p-3.5">월 진행 횟수</th>
                    <th class="p-3.5">비용 방식</th>
                    <th class="p-3.5">단가 설정 상세</th>
                    <th class="p-3.5 text-center">인원</th>
                    <th class="p-3.5">월 총 금액</th>
                    <th class="p-3.5 text-center">단가 변경</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-slate-100">${cardRowHtml}</tbody>
              </table>
            </div>
          </td>
        </tr>
      `;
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
      let extraRowHtml = '';
      let extraCardHtml = '';

      currentMonthExtraCosts.forEach(c => {
        const sum = (c.price || 0) * (c.qty || 0);
        extraTotalSum += sum;

        extraRowHtml += `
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

        extraCardHtml += `
          <!-- 📌 w-full 클래스를 추가하여 모바일 화면에서 카드가 가로 100% 차도록 수정 -->
          <div class="w-full bg-white p-4 rounded-2xl border border-slate-200 space-y-2.5 shadow-2xs">
            <div class="flex justify-between items-center border-b border-slate-100 pb-2">
              <h4 class="font-black text-slate-900 text-base">${c.item}</h4>
              <button onclick="openEditExtraCostModal('${c.id}')" class="px-3 py-1 bg-blue-50 border border-blue-200 text-blue-700 font-bold text-xs rounded-lg">
                수정
              </button>
            </div>
            <div class="flex justify-between text-xs text-slate-600 font-bold">
              <span>단가: ₩ ${(c.price || 0).toLocaleString()}</span>
              <span>수량: ${c.qty}</span>
            </div>
            <div class="flex justify-between items-center pt-2 border-t border-slate-100">
              <span class="text-xs font-black text-slate-500">총 금액</span>
              <span class="text-base font-black text-rose-600">₩ ${sum.toLocaleString()}</span>
            </div>
          </div>
        `;
      });

      // 📌 extraTbody(tbody 태그) 내부를 tr/td(colspan=5)로 감싸서 모바일 카드가 꽉 차도록 수정
      extraTbody.innerHTML = `
        <!-- 모바일 전용 뷰: 5개 셀을 합치고(colspan=5) 100% 너비 카드로 출력 -->
        <tr class="block sm:hidden border-none">
          <td colspan="5" class="p-0 border-none bg-transparent w-full">
            <div class="space-y-3 p-1 w-full">
              ${extraCardHtml}
            </div>
          </td>
        </tr>
        <!-- PC 전용 뷰: 기존 표 구조 출력 -->
        <tr class="hidden sm:table-row-group border-none">
          <td colspan="5" class="p-0 border-none">
            <div class="overflow-x-auto swiper-no-swiping">
              <table class="w-full text-left text-sm sm:text-base border-collapse min-w-[550px]">
                <thead>
                  <tr class="bg-slate-50 text-slate-700 font-bold border-b border-slate-200">
                    <th class="p-3.5">항목/내역</th>
                    <th class="p-3.5">단가</th>
                    <th class="p-3.5">수량/인원</th>
                    <th class="p-3.5">총 금액</th>
                    <th class="p-3.5 text-center">수정</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-slate-100">${extraRowHtml}</tbody>
              </table>
            </div>
          </td>
        </tr>
      `;

  const totalSumEl = document.getElementById('costTotalSum');
  if (totalSumEl) {
    totalSumEl.innerText = `${(paidTotalSum + extraTotalSum).toLocaleString()} 원`;
  }
}

// 📌 5-2-B. 테이블에서 인원 변경 시 해당 연월 설정에 즉시 저장 및 지출 재계산
function updatePaidProgramAttendees(pName, val) {
  const newNum = Math.max(1, parseInt(val, 10) || 1);
  const cfg = getPaidProgramConfigForMonth(pName, costYear, costMonth);
  cfg.attendees = newNum;
  
  setPaidProgramConfigForMonth(pName, costYear, costMonth, cfg);
  saveAll();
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
  masterProgFilter = 'all';
  updateMasterFilterBtnUI();
  renderPaidProgramMasterList();
  const modal = document.getElementById('paidProgramMasterModal');
  if (modal) modal.classList.remove('hidden');
}

// 📌 5-15-B. 유료 프로그램 마스터 통합 관리 모달창 닫기
function closePaidProgramMasterModal() {
  const modal = document.getElementById('paidProgramMasterModal');
  if (modal) modal.classList.add('hidden');
}

// 📌 5-15-B-2. 마스터 프로그램 상태 필터 설정 (전체/이용중/종료)
function setMasterProgFilter(filterType) {
  masterProgFilter = filterType;
  updateMasterFilterBtnUI();
  renderPaidProgramMasterList();
}

function updateMasterFilterBtnUI() {
  ['All', 'Active', 'Ended'].forEach(type => {
    const btn = document.getElementById(`btnMasterFilter${type}`);
    if (btn) {
      if (type.toLowerCase() === masterProgFilter) {
        btn.className = "px-3.5 py-1.5 rounded-lg bg-white shadow-2xs text-blue-700 font-black";
      } else {
        btn.className = "px-3.5 py-1.5 rounded-lg text-slate-600 hover:text-slate-900 font-bold";
      }
    }
  });
}

// 📌 5-15-C. 마스터 프로그램 목록 카드 렌더링 (상태 필터링 및 종료 태그 적용)
function renderPaidProgramMasterList() {
  const container = document.getElementById('paidProgramMasterContainer');
  if (!container) return;

  if (paidProgramMasterList.length === 0) {
    container.innerHTML = `<div class="p-8 text-center text-slate-400 font-bold text-xs sm:text-sm">등록된 유료 프로그램이 없습니다. 신규 프로그램을 등록해 보세요.</div>`;
    return;
  }

  const filteredList = paidProgramMasterList.filter(p => {
    const st = getPaidProgramStatusForMonth(p.name, costYear, costMonth);
    if (masterProgFilter === 'active') return st === '이용중';
    if (masterProgFilter === 'ended') return st === '종료';
    return true;
  });

  if (filteredList.length === 0) {
    container.innerHTML = `<div class="p-8 text-center text-slate-400 font-bold text-xs sm:text-sm">해당 조건의 유료 프로그램이 없습니다.</div>`;
    return;
  }

  const sortedMasterList = [...filteredList].sort((a, b) => {
    const payA = a.defaultPayMethod || '계좌이체';
    const payB = b.defaultPayMethod || '계좌이체';
    if (payA !== payB) {
      if (payA === '계좌이체') return -1;
      if (payB === '계좌이체') return 1;
    }

    const typeA = a.defaultType || 'type1';
    const typeB = b.defaultType || 'type1';
    if (typeA !== typeB) {
      return typeA.localeCompare(typeB);
    }

    return (a.name || '').localeCompare(b.name || '', 'ko');
  });

  container.innerHTML = sortedMasterList.map(p => {
    const currentStatus = getPaidProgramStatusForMonth(p.name, costYear, costMonth);
    const isEnded = currentStatus === '종료';

    const cfg = getPaidProgramConfigForMonth(p.name, costYear, costMonth);
    const costType = cfg.type || 'type1';
    let typeBadge = '<span class="px-2 py-0.5 bg-slate-100 text-slate-700 text-[11px] font-bold rounded shrink-0">1.강사비 정액형</span>';
    let feeDetailText = `기본 강사비: ₩ ${(cfg.teacherFee || 0).toLocaleString()}원`;

    if (costType === 'type2') {
      typeBadge = '<span class="px-2 py-0.5 bg-emerald-100 text-emerald-800 text-[11px] font-bold rounded shrink-0">2.강사비+재료비형</span>';
      feeDetailText = `강사비: ₩ ${(cfg.teacherFee || 0).toLocaleString()}원 / 인당 재료비: ₩ ${(cfg.matFee || 0).toLocaleString()}원`;
    } else if (costType === 'type3') {
      typeBadge = '<span class="px-2 py-0.5 bg-amber-100 text-amber-800 text-[11px] font-bold rounded shrink-0">3.인당 체험비형</span>';
      feeDetailText = `1인당 체험비: ₩ ${(cfg.perPersonFee || 0).toLocaleString()}원`;
    }

    const statusBadge = isEnded 
      ? `<span class="px-2 py-0.5 rounded-full text-[11px] font-black bg-rose-100 text-rose-700 shrink-0">종료</span>`
      : `<span class="px-2 py-0.5 rounded-full text-[11px] font-black bg-emerald-100 text-emerald-700 shrink-0">이용중</span>`;

    return `
      <div class="bg-white p-3 rounded-2xl border ${isEnded ? 'border-rose-200 bg-rose-50/30' : 'border-slate-200'} shadow-2xs flex flex-col gap-2">
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-2 truncate">
            <h4 class="font-black text-slate-900 text-sm sm:text-base truncate">${p.name}</h4>
            ${statusBadge}
          </div>
          <div class="flex items-center gap-1 shrink-0">
            <span class="px-2 py-0.5 rounded-full text-[11px] font-bold ${cfg.payMethod === '카드' ? 'bg-purple-100 text-purple-800' : 'bg-blue-100 text-blue-800'}">
              ${cfg.payMethod || '계좌이체'}
            </span>
            ${typeBadge}
          </div>
        </div>
        
        <div class="flex items-center justify-between gap-2 pt-1 border-t border-slate-100">
          <p class="text-xs text-slate-500 font-bold leading-tight flex-1">
            ${isEnded ? '<span class="text-rose-600 font-bold">[종료 처리됨]</span>' : feeDetailText}
          </p>
          <div class="flex items-center gap-1 shrink-0">
            <button onclick="openPaidProgramHistoryModal('${p.name}')" class="px-2 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-lg border border-slate-200">
              📜 이력
            </button>
            <button onclick="openEditMasterProgModal('${p.id}')" class="px-2 py-1 bg-blue-50 border border-blue-200 text-blue-700 hover:bg-blue-100 font-bold text-xs rounded-lg">
              수정
            </button>
            <button onclick="deletePaidProgramMaster('${p.id}')" class="px-2 py-1 bg-rose-50 border border-rose-200 text-rose-700 hover:bg-rose-100 font-bold text-xs rounded-lg">
              삭제
            </button>
          </div>
        </div>
      </div>
    `;
  }).join('');
}

// 📌 5-16-A. 마스터 프로그램 신규 등록/수정 모달창 열기 (제목 변경 및 수정 시 프로그램명 은닉)
function openEditMasterProgModal(id = null) {
  editingMasterProgId = id;
  const nowYM = `${costYear || new Date().getFullYear()}-${String(costMonth || (new Date().getMonth() + 1)).padStart(2, '0')}`;
  
  const titleEl = document.getElementById('masterProgTitle');
  const nameBox = document.getElementById('masterProgNameBox');
  const statusSelect = document.getElementById('masterProgStatus');

  if (id) {
    const p = paidProgramMasterList.find(x => x.id === id);
    if (!p) return;

    if (titleEl) titleEl.innerText = `'${p.name}' 프로그램 정보수정`;
    if (nameBox) nameBox.classList.add('hidden');
    document.getElementById('masterProgName').value = p.name || '';

    const curStatus = getPaidProgramStatusForMonth(p.name, costYear, costMonth);
    if (statusSelect) statusSelect.value = curStatus;

    const cfg = getPaidProgramConfigForMonth(p.name, costYear, costMonth);
    document.getElementById('masterPayMethod').value = cfg.payMethod || '계좌이체';
    const radios = document.getElementsByName('masterCostTypeRadio');
    radios.forEach(r => r.checked = (r.value === (cfg.type || 'type1')));

    renderMasterCostInputsUI(cfg);
  } else {
    if (titleEl) titleEl.innerText = '신규 유료 프로그램 등록';
    if (nameBox) nameBox.classList.remove('hidden');
    document.getElementById('masterProgName').value = '';
    if (statusSelect) statusSelect.value = '이용중';

    renderMasterCostInputsUI({ defaultTeacherFee: 90000, defaultMatFee: 5000, defaultPerPersonFee: 20000 });
  }

  const startYMInput = document.getElementById('masterStartYM');
  if (startYMInput) startYMInput.value = nowYM;

  toggleMasterStatusUI();
  document.getElementById('editMasterProgModal').classList.remove('hidden');
}

// 📌 5-16-A-2. 마스터 모달 내 상태 변경(이용중/종료)에 따른 UI 동적 전환
function toggleMasterStatusUI() {
  const status = document.getElementById('masterProgStatus')?.value;
  const detailGroup = document.getElementById('masterCostDetailGroup');
  if (detailGroup) {
    if (status === '종료') {
      detailGroup.classList.add('hidden');
    } else {
      detailGroup.classList.remove('hidden');
    }
  }
}

// 📌 5-16-B. 마스터 모달 내 비용 방식 라디오 선택에 따른 세부 단가 입력 폼 동적 렌더링
function renderMasterCostInputsUI(pObj = null) {
  const container = document.getElementById('masterCostInputsContainer');
  if (!container) return;

  const costType = document.querySelector('input[name="masterCostTypeRadio"]:checked')?.value || 'type1';
  const tFee = pObj?.teacherFee ?? pObj?.defaultTeacherFee ?? 90000;
  const mFee = pObj?.matFee ?? pObj?.defaultMatFee ?? 5000;
  const pFee = pObj?.perPersonFee ?? pObj?.defaultPerPersonFee ?? 20000;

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

// 📌 5-16-D. 마스터 프로그램 및 연월별 단가/상태 이력 동시 저장 (종료/재시작 연동)
function saveMasterProgModal() {
  const name = document.getElementById('masterProgName').value.trim();
  const startYM = document.getElementById('masterStartYM')?.value;
  const status = document.getElementById('masterProgStatus')?.value || '이용중';

  if (!name) return alert('프로그램 이름을 입력하세요.');
  if (!startYM) return alert('적용 시작 연월을 선택하세요.');

  let configObj = { status, startYM };

  if (status === '이용중') {
    const defaultPayMethod = document.getElementById('masterPayMethod').value;
    const defaultType = document.querySelector('input[name="masterCostTypeRadio"]:checked')?.value || 'type1';
    const defaultTeacherFee = Number(document.getElementById('masterTeacherFee')?.value || 0);
    const defaultMatFee = Number(document.getElementById('masterMatFee')?.value || 0);
    const defaultPerPersonFee = Number(document.getElementById('masterPerPersonFee')?.value || 0);

    configObj = {
      status: '이용중',
      payMethod: defaultPayMethod,
      type: defaultType,
      teacherFee: defaultTeacherFee,
      matFee: defaultMatFee,
      perPersonFee: defaultPerPersonFee,
      attendees: 6,
      startYM
    };
  }

  if (editingMasterProgId) {
    const target = paidProgramMasterList.find(x => x.id === editingMasterProgId);
    if (target) {
      target.startYM = startYM;
      if (status === '이용중') {
        target.defaultPayMethod = configObj.payMethod;
        target.defaultType = configObj.type;
        target.defaultTeacherFee = configObj.teacherFee;
        target.defaultMatFee = configObj.matFee;
        target.defaultPerPersonFee = configObj.perPersonFee;
      }
    }
  } else {
    paidProgramMasterList.push({
      id: `pp_${Date.now()}`,
      name,
      startYM
    });
  }

  // 📌 지정된 startYM(연월) 키로 지출 및 상태 이력 객체에 세팅 저장
  setPaidProgramConfigForMonth(name, startYM, configObj);

  saveAll();
  closeEditMasterProgModal();
  renderPaidProgramMasterList();
  renderCostSection();
  if (typeof renderProgramSchedule === 'function') renderProgramSchedule();
}

// 📌 5-17. 마스터 프로그램 삭제 (연관 이력 데이터 함께 삭제)
async function deletePaidProgramMaster(id) {
  const p = paidProgramMasterList.find(x => x.id === id);
  if (!p) return;

  const isOk = await showCustomConfirm(`'${p.name}' 유료 프로그램을 마스터 목록에서 삭제하시겠습니까?\n(등록된 단가 변경 이력도 함께 삭제됩니다.)`);
  if (isOk) {
    // 1. 마스터 목록에서 제거
    paidProgramMasterList = paidProgramMasterList.filter(x => x.id !== id);

    // 2. 해당 프로그램 관련 이력 키 삭제
    if (paidProgramConfigs) {
      Object.keys(paidProgramConfigs).forEach(k => {
        if (k.startsWith(`${p.name}_`)) {
          delete paidProgramConfigs[k];
        }
      });
    }

    saveAll();
    renderPaidProgramMasterList();
    renderCostSection();
  }
}

// 📌 5-18-A. 특정 유료 프로그램의 월별 단가 변경 이력(History) 타임라인 모달 열기 (종료/재시작 표기)
function openPaidProgramHistoryModal(pName) {
  currentProgramHistoryTarget = pName;
  const titleEl = document.getElementById('historyProgTitle');
  if (titleEl) titleEl.innerText = `'${pName}' 월별 이력 관리`;
  
  const historyContainer = document.getElementById('paidProgHistoryTimeline');
  if (!historyContainer) return;

  const historyKeys = Object.keys(paidProgramConfigs || {})
    .filter(k => k.startsWith(`${pName}_`))
    .sort()
    .reverse();

  if (historyKeys.length === 0) {
    historyContainer.innerHTML = `<div class="p-6 text-center text-slate-400 font-bold">등록된 월별 이력이 없습니다. (기본 마스터 설정값 적용 중)</div>`;
  } else {
    historyContainer.innerHTML = historyKeys.map(k => {
      const ym = k.replace(`${pName}_`, '');
      const cfg = paidProgramConfigs[k];

      if (cfg.status === '종료') {
        return `
          <div class="p-3.5 bg-rose-50/70 rounded-xl border border-rose-200 flex justify-between items-center gap-2">
            <div>
              <div class="flex items-center gap-2">
                <span class="font-black text-rose-600 text-sm sm:text-base">${ym}</span>
                <span class="text-xs font-black px-2 py-0.5 rounded bg-rose-200 text-rose-800">종료</span>
              </div>
              <p class="text-xs text-rose-700 font-bold mt-1">해당 월부터 유료 프로그램 이용 종료됨</p>
            </div>
            <button onclick="deletePaidProgramHistoryKey('${k}')" title="이력 삭제" class="w-8 h-8 rounded-lg bg-white hover:bg-rose-100 border border-rose-200 text-rose-600 font-black flex items-center justify-center shrink-0 transition-colors">
              ✕
            </button>
          </div>
        `;
      }

      let typeDesc = '강사비 정액형';
      let amountDesc = `회당 강사비 ₩ ${(cfg.teacherFee || 0).toLocaleString()}원`;

      if (cfg.type === 'type2') {
        typeDesc = '강사비 + 재료비형';
        amountDesc = `강사비 ₩ ${(cfg.teacherFee || 0).toLocaleString()}원 / 재료비 ₩ ${(cfg.matFee || 0).toLocaleString()}원`;
      } else if (cfg.type === 'type3') {
        typeDesc = '인당 체험비형';
        amountDesc = `1인당 체험비 ₩ ${(cfg.perPersonFee || 0).toLocaleString()}원`;
      }

      return `
        <div class="p-3.5 bg-slate-50 rounded-xl border border-slate-200 flex justify-between items-center gap-2">
          <div>
            <div class="flex items-center gap-2 flex-wrap">
              <span class="font-black text-blue-600 text-sm sm:text-base">${ym}</span>
              <span class="text-xs font-black px-2 py-0.5 rounded bg-emerald-100 text-emerald-800">이용중</span>
              <span class="text-xs font-bold px-2 py-0.5 rounded bg-slate-200 text-slate-700">${cfg.payMethod || '계좌이체'}</span>
              <span class="text-xs font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-700">${typeDesc}</span>
            </div>
            <p class="text-xs sm:text-sm text-slate-600 font-bold mt-1">${amountDesc}</p>
          </div>
          <button onclick="deletePaidProgramHistoryKey('${k}')" title="이력 삭제" class="w-8 h-8 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-600 font-black flex items-center justify-center shrink-0 transition-colors">
            ✕
          </button>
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

// 📌 5-18-C. 특정 월별 단가 이력 삭제 (삭제 시 그 이전 달 단가 자동 상속)
async function deletePaidProgramHistoryKey(key) {
  const isOk = await showCustomConfirm('해당 연월의 단가 이력을 삭제하시겠습니까?\n삭제 시 이전 달의 단가가 자동으로 적용되어 계산됩니다.');
  if (isOk) {
    if (paidProgramConfigs && paidProgramConfigs[key]) {
      delete paidProgramConfigs[key];
      saveAll();
      
      // 모달 내부 목록 및 배경 비용 집계 즉시 갱신
      if (currentProgramHistoryTarget) {
        openPaidProgramHistoryModal(currentProgramHistoryTarget);
      }
      renderCostSection();
      renderPaidProgramMasterList();
    }
  }
}
