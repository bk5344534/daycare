// =========================================================================
// [3번 모듈] 제공인력 & 휴가 관리 (Staff & Vacation)
// =========================================================================
// 💡 모듈 역할:
// 1. 제공인력(사회복지사/교사) 정보 등록, 수정, 삭제
// 2. 입사일 기준 법정 연차 계산 및 만료일 산정
// 3. 연차 및 휴가 사용 신청/취소 및 월간 휴가 달력 그리드 UI 렌더링
// 4. 종사자별 담당 이용인 매칭 토글 기능 (1인당 최대 3명)
// =========================================================================

// 📌 3-1. 입사일부터 현재까지의 법정 누적 총 발생 연차 안전 계산 (밀려쓰기/당겨쓰기 기준)
// 💡 [추가 주석] 이번 텀(현재 근속 연도)의 법정 부여 연차 및 시작일/만료일 산정 헬퍼 함수
function calcCurrentCycleLeaveStats(hireDateStr) {
  if (!hireDateStr) return { cycleTotal: 15, cycleStart: new Date(), cycleEnd: new Date(), expireStr: '미설정' };
  
  const parts = hireDateStr.split('-');
  if (parts.length !== 3) return { cycleTotal: 15, cycleStart: new Date(), cycleEnd: new Date(), expireStr: '미설정' };

  const hY = parseInt(parts[0], 10);
  const hM = parseInt(parts[1], 10) - 1;
  const hD = parseInt(parts[2], 10);
  if (isNaN(hY) || isNaN(hM) || isNaN(hD)) return { cycleTotal: 15, cycleStart: new Date(), cycleEnd: new Date(), expireStr: '미설정' };

  const today = new Date();
  today.setHours(0,0,0,0);

  // 💡 [추가 주석] 오늘 날짜 기준 이번 텀의 시작일(cycleStart) 및 만료일(cycleEnd: 다음 입사일 전일) 계산
  let currentCycleYear = today.getFullYear();
  let thisYearAnniv = new Date(currentCycleYear, hM, hD);
  
  if (today < thisYearAnniv) {
    currentCycleYear -= 1; // 올해 입사일 전이면 이번 텀 시작은 작년 입사일
  }
  
  const cycleStart = new Date(currentCycleYear, hM, hD);
  const cycleEnd = new Date(currentCycleYear + 1, hM, hD - 1);

  // 💡 [추가 주석] 이번 텀 1년 동안 발생하는 단년도 연차 수 (1년 미만 11일, 1~3년 15일, 3~5년 16일 ...)
  const diffYears = currentCycleYear - hY;
  let cycleTotal = 15;
  if (diffYears < 1) {
    cycleTotal = 11;
  } else if (diffYears >= 3) {
    cycleTotal = Math.min(25, 15 + Math.floor((diffYears - 1) / 2));
  }

  // 💡 [추가 주석] 만료일 표시 (올해 입사일 지났으면 내년 입사일 전일, 안 지났으면 올해 입사일 전일)
  const expY = cycleEnd.getFullYear();
  const expM = String(cycleEnd.getMonth() + 1).padStart(2, '0');
  const expD = String(cycleEnd.getDate()).padStart(2, '0');
  const expireStr = `${expY}-${expM}-${expD}`;

  return { cycleTotal, cycleStart, cycleEnd, expireStr, hireYear: hY, hireMonth: hM, hireDay: hD };
}

// 📌 3-1. (하위 호환 유지) 누적 총 발생 연차 계산 함수
function calcTotalEarnedLeave(hireDateStr, initialAdjustDays = 0) {
  const stats = calcCurrentCycleLeaveStats(hireDateStr);
  return stats.cycleTotal;
}

// 📌 3-1-B. 기존 통계 호환용 헬퍼 함수 (기존 구조 호환 보장)
function calcLeaveStats(hireDateStr) {
  const stats = calcCurrentCycleLeaveStats(hireDateStr);
  return { total: stats.cycleTotal, expire: stats.expireStr };
}

// 📌 3-2. 특정 종사자의 특정 월(yyyy-mm) 매칭 목록 조회 (하위 호환 및 최근월 Fallback 처리)
function getStaffMatchedUsersForMonth(staffObj, yearMonthStr) {
  if (!staffObj) return [];
  if (staffObj.monthlyMatches && staffObj.monthlyMatches[yearMonthStr]) {
    return staffObj.monthlyMatches[yearMonthStr];
  }
  // 해당 월 설정이 없는 경우 가장 최근 설정 또는 기존 matchedUsers 반환
  if (staffObj.monthlyMatches && Object.keys(staffObj.monthlyMatches).length > 0) {
    const keys = Object.keys(staffObj.monthlyMatches).sort();
    const pastKeys = keys.filter(k => k <= yearMonthStr);
    if (pastKeys.length > 0) return staffObj.monthlyMatches[pastKeys[pastKeys.length - 1]];
  }
  return staffObj.matchedUsers || [];
}

// 📌 3-3. 제공인력 목록 및 연차 현황 카드 그리드 UI 렌더링 (글씨 크기 한 단계 확대 적용 & 보정 연차 연동)
function renderStaffList() {
  const grid = document.getElementById('staffListGrid');
  if (!grid) return;
  const countTotalEl = document.getElementById('staffTotalCount');
  if (countTotalEl) countTotalEl.innerText = staff.length;
  const currentYM = `${_now.getFullYear()}-${String(_now.getMonth() + 1).padStart(2, '0')}`;

  // 📌 렌더링 전 보정치 최신화
  if (typeof applyStaffLeaveAdjustments === 'function') {
    applyStaffLeaveAdjustments();
  }

  if (staff.length === 0) {
    grid.innerHTML = `<div class="col-span-full p-8 text-center bg-white rounded-2xl border border-slate-200 text-slate-400 font-bold text-base sm:text-lg">등록된 제공인력이 없습니다.</div>`;
    return;
  }

  grid.innerHTML = staff.map(s => {
    const cycleInfo = calcCurrentCycleLeaveStats(s.hireDate);
    const adjustDays = Number(s.initialAdjustDays || 0);

    // 💡 이번 텀 단년도 발생 연차수
    const cycleTotal = cycleInfo.cycleTotal;

    // 💡 이번 텀 주기 시작일(cycleStart) 이후 사용한 연차 수 집계 (반차 0.5 반영)
    const currentCycleUsed = (vacationLogs || [])
      .filter(v => {
        if (v.staffName !== s.name) return false;
        const vDate = new Date(v.date);
        return vDate >= cycleInfo.cycleStart && vDate <= cycleInfo.cycleEnd;
      })
      .reduce((sum, v) => sum + (v.type === '반차' ? 0.5 : 1), 0);

    // 💡 잔여 연차 계산 (직전까지 누적 발생 + 보정치 - 직전까지 사용 + 현 텀 발생 - 현 텀 사용)
    let priorEarnedTotal = 0;
    if (s.hireDate) {
      const hY = cycleInfo.hireYear;
      const curCycleY = cycleInfo.cycleStart.getFullYear();
      if (curCycleY > hY) {
        priorEarnedTotal += 11; // 1년 차 11일
        for (let y = hY + 1; y < curCycleY; y++) {
          const dy = y - hY;
          let grant = 15;
          if (dy >= 3) grant = Math.min(25, 15 + Math.floor((dy - 1) / 2));
          priorEarnedTotal += grant;
        }
      }
    }

    const priorUsedTotal = (vacationLogs || [])
      .filter(v => {
        if (v.staffName !== s.name) return false;
        const vDate = new Date(v.date);
        return vDate < cycleInfo.cycleStart;
      })
      .reduce((sum, v) => sum + (v.type === '반차' ? 0.5 : 1), 0);

    const baseCarryOver = (priorEarnedTotal + adjustDays) - priorUsedTotal;
    const remain = baseCarryOver + cycleTotal - currentCycleUsed;

    const monthMatched = getStaffMatchedUsersForMonth(s, currentYM);

    return `
      <div class="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm space-y-2.5 relative">
        <div class="flex justify-between items-center mb-1">
          <!-- 📌 1. 종사자 이름 글씨 크기 조절 (text-lg sm:text-xl) -->
          <h4 class="font-black text-lg sm:text-xl text-slate-900">${s.name}</h4>
          <!-- 📌 2. 수정 버튼 글씨 크기 조절 (text-xs sm:text-sm) -->
          <button onclick="editStaff('${s.id}')" class="px-3.5 py-1.5 border border-slate-200 text-slate-700 text-sm sm:text-base font-bold rounded-xl hover:bg-slate-50 shadow-2xs">수정</button>
        </div>
        <!-- 📌 3. 연락처 글씨 크기 조절 (text-sm sm:text-base) -->
        <p class="text-base sm:text-base text-slate-600"><i class="fa-solid fa-phone text-blue-500"></i> ${s.phone || '미등록'}</p>
        <!-- 📌 4. 입사일 글씨 크기 조절 (text-sm sm:text-base) -->
        <p class="text-base sm:text-base text-slate-600">
          <i class="fa-regular fa-calendar text-blue-500"></i> 입사: ${s.hireDate || '미설정'}
        </p>
        <!-- 📌 5. 담당 이용인 목록 글씨 크기 조절 (text-sm sm:text-base) -->
        <p class="text-sm sm:text-base text-slate-600"><i class="fa-solid fa-users text-blue-500"></i> 이번달(${currentYM}) 담당: <strong class="font-black text-slate-900">${monthMatched.join(', ') || '없음'}</strong></p>
        
        <!-- 📌 6. 연차 현황 박스 내 글씨 크기 조절 (text-sm sm:text-base & text-xs sm:text-sm) -->
        <div class="p-3.5 bg-emerald-50/70 border border-emerald-100 rounded-xl text-base sm:text-base">
          <div class="flex justify-between font-extrabold text-emerald-900">
            <span>총 ${cycleTotal}일 | 사용 ${currentCycleUsed}일</span>
            <span class="${remain < 0 ? 'text-rose-600 font-black' : 'text-emerald-700'}">잔여 ${remain}일</span>
          </div>
          <span class="text-base sm:text-base text-slate-500 block mt-1 font-bold">사용기한: ${cycleInfo.expireStr} 까지</span>
        </div>

        <!-- 📌 7. 하단 휴가 등록 / 내역 버튼 글씨 크기 조절 (text-xs sm:text-sm) -->
        <div class="flex gap-2 pt-1">
          <button onclick="openVacationModal('${s.name}')" class="flex-1 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs sm:text-sm rounded-xl shadow-xs">+ 휴가 등록</button>
          <button onclick="openVacationHistoryModal('${s.name}')" class="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-black text-xs sm:text-sm rounded-xl border border-slate-200">📋 사용 내역</button>
        </div>
      </div>
    `;
  }).join('');
}

let editingStaffId = null;
let tempStaffMatchedUsers = [];

// 📌 3-4. 종사자 등록 및 수정 모달창 열기
function openStaffModal(id = null) {
  editingStaffId = id;
  const currentYM = `${_now.getFullYear()}-${String(_now.getMonth() + 1).padStart(2, '0')}`;
  const s = staff.find(x => x.id === id) || { name: '', phone: '', hireDate: '2025-03-01', matchedUsers: [] };
  
  const titleEl = document.getElementById('staffModalTitle');
  if (titleEl) titleEl.innerText = id ? '종사자 정보 수정' : '종사자 신규 등록';
  
  document.getElementById('sName').value = s.name;
  document.getElementById('sPhone').value = s.phone || '';
  document.getElementById('sHireDate').value = s.hireDate || '';
  tempStaffMatchedUsers = [...getStaffMatchedUsersForMonth(s, currentYM)];

  // 📌 수정 모드일 때만 삭제 버튼 표시
  const deleteBtn = document.getElementById('btnDeleteStaff');
  if (deleteBtn) {
    if (id) deleteBtn.classList.remove('hidden');
    else deleteBtn.classList.add('hidden');
  }

  renderStaffUserChips();
  document.getElementById('staffModal').classList.remove('hidden');
}

// 📌 3-5. 종사자 모달창 닫기
function closeStaffModal() { document.getElementById('staffModal').classList.add('hidden'); }

// 📌 3-6. 종사자 모달 내부 매칭 이용인 선택 칩 버튼들 렌더링
function renderStaffUserChips() {
  const container = document.getElementById('staffUserMatchContainer');
  if (!container) return;
  container.innerHTML = users.map(u => {
    const sel = tempStaffMatchedUsers.includes(u.name);
    return `<button onclick="toggleStaffUserMatch('${u.name}')" class="px-3 py-1.5 rounded-full text-xs font-bold border ${sel ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-slate-700 border-slate-200'}">${sel ? '✓ ' : ''}${u.name}</button>`;
  }).join('');
}

// 📌 3-7. 종사자 담당 이용인 매칭 토글 (최대 3명 제약 검증)
function toggleStaffUserMatch(uName) {
  if (tempStaffMatchedUsers.includes(uName)) {
    tempStaffMatchedUsers = tempStaffMatchedUsers.filter(n => n !== uName);
  } else {
    if (tempStaffMatchedUsers.length >= 3) {
      alert('종사자 1인당 담당 이용인은 최대 3명까지만 매칭 가능합니다.');
      return;
    }
    tempStaffMatchedUsers.push(uName);
  }
  renderStaffUserChips();
}

// 📌 3-8. 종사자 신규 등록 및 수정 정보 저장
function saveStaffModal() {
  const name = document.getElementById('sName').value.trim();
  if (!name) return alert('이름을 입력하세요.');
  const phone = document.getElementById('sPhone').value;
  const hireDate = document.getElementById('sHireDate').value.trim();
  const currentYM = `${_now.getFullYear()}-${String(_now.getMonth() + 1).padStart(2, '0')}`;

  if (editingStaffId) {
    const target = staff.find(x => x.id === editingStaffId);
    if (target) {
      if (!target.monthlyMatches) target.monthlyMatches = {};
      target.monthlyMatches[currentYM] = [...tempStaffMatchedUsers];
      Object.assign(target, { name, phone, hireDate, matchedUsers: tempStaffMatchedUsers });
    }
  } else {
    const newStaff = { 
      id: `s_${Date.now()}`, 
      name, 
      phone, 
      hireDate, 
      matchedUsers: tempStaffMatchedUsers,
      monthlyMatches: { [currentYM]: [...tempStaffMatchedUsers] }
    };
    staff.push(newStaff);
  }
  saveAll();
  closeStaffModal();
  renderStaffList();
  renderUsersList();
  renderProgramSchedule();
}

// 📌 3-9. 종사자 정보 및 연차 내역 삭제 (showCustomConfirm 비동기 연동 적용)
async function deleteStaffModal() {
  if (!editingStaffId) return;
  const targetStaff = staff.find(x => x.id === editingStaffId);
  if (!targetStaff) return;

  const confirmMsg = `'${targetStaff.name}' 종사자 정보 및 연차 기록을 정말 삭제하시겠습니까?`;
  const isOk = await showCustomConfirm(confirmMsg);

  if (isOk) {
    const targetName = targetStaff.name;
    staff = staff.filter(x => x.id !== editingStaffId);
    vacationLogs = vacationLogs.filter(v => v.staffName !== targetName);

    saveAll();
    closeStaffModal();
    renderStaffList();
    renderUsersList();
    renderVacationCalendar();
    renderProgramSchedule();
  }
}

// 📌 3-10. 종사자 수정 호출 래퍼 함수 (openStaffModal 연결)
function editStaff(id) { 
  openStaffModal(id); 
}

let curVacStaffName = '';

// 📌 3-11. 휴가 등록 모달창 열기 (오늘 날짜 YYYY-MM-DD 포맷 자동 입력)
function openVacationModal(sName) {
  curVacStaffName = sName;
  const targetTitle = document.getElementById('vacTargetStaffName');
  if (targetTitle) targetTitle.innerText = `${sName} 선생님 휴가 등록`;
  
  const today = new Date();
  const year = today.getFullYear();
  const month = String(today.getMonth() + 1).padStart(2, '0');
  const day = String(today.getDate()).padStart(2, '0');
  const todayStr = `${year}-${month}-${day}`;

  document.getElementById('vacDate').value = todayStr;
  document.getElementById('vacNote').value = '';
  document.getElementById('vacationRegisterModal').classList.remove('hidden');
}

// 📌 3-12. 휴가 등록 모달창 닫기
function closeVacationModal() { 
  document.getElementById('vacationRegisterModal').classList.add('hidden'); 
}

// 📌 3-13. 휴가 신규 등록 내역 저장 (날짜 입력값 포맷 검증)
function saveVacationModal() {
  const dateInput = document.getElementById('vacDate').value.trim();
  if (!dateInput) return alert('날짜를 입력하거나 선택하세요.');

  const formattedDate = formatDateString(dateInput);
  const type = document.querySelector('input[name="vacType"]:checked')?.value || '연차';
  const note = document.getElementById('vacNote').value.trim();

  vacationLogs.push({ 
    id: `v_${Date.now()}`, 
    staffName: curVacStaffName, 
    date: formattedDate, 
    type, 
    note 
  });
  
  saveAll();
  closeVacationModal();
  renderStaffList();
  renderVacationCalendar();
}

// 📌 3-14. 휴가 사용 상세 내역 모달창 열기 (현 텀 발생 연차 및 이월 잔여 연차 연동)
function openVacationHistoryModal(sName) {
  curVacStaffName = sName;
  const s = staff.find(x => x.name === sName);
  if (!s) return;

  const cycleInfo = calcCurrentCycleLeaveStats(s.hireDate);
  const adjustDays = Number(s.initialAdjustDays || 0);
  const cycleTotal = cycleInfo.cycleTotal;

  const currentCycleUsed = (vacationLogs || [])
    .filter(v => {
      if (v.staffName !== s.name) return false;
      const vDate = new Date(v.date);
      return vDate >= cycleInfo.cycleStart && vDate <= cycleInfo.cycleEnd;
    })
    .reduce((sum, v) => sum + (v.type === '반차' ? 0.5 : 1), 0);

  let priorEarnedTotal = 0;
  if (s.hireDate) {
    const hY = cycleInfo.hireYear;
    const curCycleY = cycleInfo.cycleStart.getFullYear();
    if (curCycleY > hY) {
      priorEarnedTotal += 11;
      for (let y = hY + 1; y < curCycleY; y++) {
        const dy = y - hY;
        let grant = 15;
        if (dy >= 3) grant = Math.min(25, 15 + Math.floor((dy - 1) / 2));
        priorEarnedTotal += grant;
      }
    }
  }

  const priorUsedTotal = (vacationLogs || [])
    .filter(v => {
      if (v.staffName !== s.name) return false;
      const vDate = new Date(v.date);
      return vDate < cycleInfo.cycleStart;
    })
    .reduce((sum, v) => sum + (v.type === '반차' ? 0.5 : 1), 0);

  const baseCarryOver = (priorEarnedTotal + adjustDays) - priorUsedTotal;
  const remain = baseCarryOver + cycleTotal - currentCycleUsed;

  const logs = vacationLogs.filter(v => v.staffName === sName);
  const summaryEl = document.getElementById('vacHistorySummary');
  if (summaryEl) {
    summaryEl.innerText = `${sName} 선생님 | 이번 텀 총 ${cycleTotal}일 / 사용 ${currentCycleUsed}일 / 최종 잔여 ${remain}일`;
  }
  
  const tbody = document.getElementById('vacHistoryTableBody');
  if (tbody) {
    tbody.innerHTML = logs.map(v => `
      <tr>
        <td class="p-3 font-bold text-xs sm:text-sm text-slate-800">${v.date}</td>
        <td class="p-3"><span class="${v.type === '연차' ? 'bg-emerald-100 text-emerald-800' : 'bg-blue-100 text-blue-800'} px-2.5 py-1 rounded-lg font-black text-xs sm:text-sm">${v.type}</span></td>
        <td class="p-3 text-xs sm:text-sm text-slate-600">${v.note || '-'}</td>
        <td class="p-3 text-center">
          <button onclick="cancelVacation('${v.id}')" class="text-rose-600 hover:text-rose-800 font-bold text-xs sm:text-sm border border-rose-200 bg-rose-50 px-2 py-1 rounded-lg">취소</button>
        </td>
      </tr>
    `).join('');
  }

  document.getElementById('vacationHistoryModal').classList.remove('hidden');
}

// 📌 3-15. 휴가 내역 모달창 닫기
function closeVacationHistoryModal() { document.getElementById('vacationHistoryModal').classList.add('hidden'); }

// 📌 3-16. 휴가 내역 취소 및 삭제 (커스텀 모달 비동기 적용)
async function cancelVacation(vId) {
  const isOk = await showCustomConfirm('해당 휴가 등록을 취소하시겠습니까?');
  if (isOk) {
    vacationLogs = vacationLogs.filter(v => v.id !== vId);
    saveAll();
    openVacationHistoryModal(curVacStaffName);
    renderStaffList();
    renderVacationCalendar();
  }
}

// 📌 3-17. 연차 달력 월 변경 (이전달 / 다음달)
function changeCalMonth(dir) {
  calMonth += dir;
  if (calMonth < 1) { calMonth = 12; calYear -= 1; }
  if (calMonth > 12) { calMonth = 1; calYear += 1; }
  renderVacationCalendar();
}

// 📌 3-18. 연차 및 휴가 달력 그리드 UI 렌더링 (2026년 11월 요일 오차 정밀 보정 및 월~금 5일 그리드)
function renderVacationCalendar() {
  const titleEl = document.getElementById('calMonthTitle');
  if (titleEl) titleEl.innerText = `${calYear}년 ${calMonth}월`;
  const container = document.getElementById('staffVacationCalendar');
  if (!container) return;

  container.className = "grid grid-cols-5 gap-1.5 text-center text-xs";
  
  let html = ['월', '화', '수', '목', '금'].map(d => `<div class="font-black text-slate-400 py-1 text-xs sm:text-sm">${d}</div>`).join('');
  
  // 💡 자바스크립트 Date 월 인덱스는 (calMonth - 1)
  const firstDay = new Date(calYear, calMonth - 1, 1);
  const lastDay = new Date(calYear, calMonth, 0);
  const totalDays = lastDay.getDate();

  // 1일의 요일 산정 (0: 일요일, 1: 월요일, 2: 화요일, ..., 6: 토요일)
  const firstDayOfWeek = firstDay.getDay();

  // 💡 월~금 기준 첫째 주 월요일 전까지의 빈 칸 개수 계산
  // 1일이 일요일(0)인 경우 빈 칸 0개(월요일인 2일이 첫 번째 칸에 배치됨)
  // 1일이 월요일(1)인 경우 빈 칸 0개
  // 1일이 화(2)~금(5)인 경우 (firstDayOfWeek - 1)개
  let emptyCells = 0;
  if (firstDayOfWeek >= 2 && firstDayOfWeek <= 5) {
    emptyCells = firstDayOfWeek - 1;
  }

  // 월 시작 전 빈 칸 채우기
  for (let i = 0; i < emptyCells; i++) {
    html += `<div class="min-h-[56px] bg-slate-50/50 border border-slate-100 rounded-xl p-1.5"></div>`;
  }

  // 1일부터 말일까지 순회 (토/일요일 제외)
  for (let day = 1; day <= totalDays; day++) {
    const curDate = new Date(calYear, calMonth - 1, day);
    const dayOfWeek = curDate.getDay();

    // 토요일(6), 일요일(0)은 달력에 그리지 않음
    if (dayOfWeek === 0 || dayOfWeek === 6) continue;

    const dateStr = `${calYear}-${String(calMonth).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const dayVacs = (vacationLogs || []).filter(v => v.date === dateStr);
    
    html += `
      <div class="min-h-[56px] bg-white border border-slate-200/80 rounded-xl p-1 sm:p-1.5 flex flex-col justify-between shadow-2xs">
        <span class="font-black text-xs sm:text-sm text-slate-500 text-left">${day}</span>
        <div class="space-y-1 w-full mt-1">
          ${dayVacs.map(v => `
            <span onclick="openVacationHistoryModal('${v.staffName}')" class="${v.type === '연차' ? 'bg-emerald-500 text-white' : 'bg-blue-500 text-white'} text-xs font-black block rounded-lg px-1.5 py-0.5 whitespace-nowrap cursor-pointer text-center shadow-2xs" title="${v.staffName} (${v.type})">
              ${v.staffName}
            </span>
          `).join('')}
        </div>
      </div>
    `;
  }

  container.innerHTML = html;
}
