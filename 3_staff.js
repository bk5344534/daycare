// =========================================================================
// [3번 모듈] 제공인력 & 휴가 관리 (Staff & Vacation)
// =========================================================================
// 💡 모듈 역할:
// 1. 제공인력(사회복지사/교사) 정보 등록, 수정, 삭제 및 퇴사(resignDate) 관리
// 2. 입사일/퇴사일 기준 법정 연차 및 근무 상태 필터링 (근무중/퇴사/전체)
// 3. 연차 및 휴가 사용 신청/취소 및 월간 휴가 달력 그리드 UI 렌더링
// 4. 📌 프로그램 탭 연동 센터 휴무일(크리스마스 등) 연차 달력 빨간색 동적 표시
// 5. 종사자 카드별 이번달 담당 이용인 현황 렌더링 (매칭 등록은 [월별 매칭 관리]에서 전담)
// =========================================================================

let staffFilter = 'working'; // 📌 종사자 필터 상태: 'working' (근무중 기본), 'resigned' (퇴사), 'all' (전체)

// 📌 3-1. 입사일부터 현재(또는 퇴사일)까지의 법정 연차 산정 헬퍼 함수
function calcCurrentCycleLeaveStats(hireDateStr, resignDateStr = null) {
  if (!hireDateStr) return { cycleTotal: 15, cycleStart: new Date(), cycleEnd: new Date(), expireStr: '미설정' };
  
  const parts = hireDateStr.split('-');
  if (parts.length !== 3) return { cycleTotal: 15, cycleStart: new Date(), cycleEnd: new Date(), expireStr: '미설정' };

  const hY = parseInt(parts[0], 10);
  const hM = parseInt(parts[1], 10) - 1;
  const hD = parseInt(parts[2], 10);
  if (isNaN(hY) || isNaN(hM) || isNaN(hD)) return { cycleTotal: 15, cycleStart: new Date(), cycleEnd: new Date(), expireStr: '미설정' };

  const refDate = resignDateStr ? new Date(resignDateStr) : new Date();
  refDate.setHours(0,0,0,0);

  let currentCycleYear = refDate.getFullYear();
  let thisYearAnniv = new Date(currentCycleYear, hM, hD);
  
  if (refDate < thisYearAnniv) {
    currentCycleYear -= 1;
  }
  
  const cycleStart = new Date(currentCycleYear, hM, hD);
  const cycleEnd = new Date(currentCycleYear + 1, hM, hD - 1);

  const diffYears = currentCycleYear - hY;
  let cycleTotal = 15;
  if (diffYears < 1) {
    cycleTotal = 11;
  } else if (diffYears >= 3) {
    cycleTotal = Math.min(25, 15 + Math.floor((diffYears - 1) / 2));
  }

  const expY = cycleEnd.getFullYear();
  const expM = String(cycleEnd.getMonth() + 1).padStart(2, '0');
  const expD = String(cycleEnd.getDate()).padStart(2, '0');
  const expireStr = resignDateStr ? `퇴사일: ${resignDateStr}` : `사용기한 : ~${expY}-${expM}-${expD}까지`;

  return { cycleTotal, cycleStart, cycleEnd, expireStr, hireYear: hY, hireMonth: hM, hireDay: hD };
}

// 📌 3-1. (하위 호환 유지) 누적 총 발생 연차 계산 함수
function calcTotalEarnedLeave(hireDateStr, initialAdjustDays = 0) {
  const stats = calcCurrentCycleLeaveStats(hireDateStr);
  return stats.cycleTotal;
}

// 📌 3-1-B. 기존 통계 호환용 헬퍼 함수
function calcLeaveStats(hireDateStr) {
  const stats = calcCurrentCycleLeaveStats(hireDateStr);
  return { total: stats.cycleTotal, expire: stats.expireStr };
}

// 📌 3-2. 특정 종사자의 특정 월(yyyy-mm) 매칭 목록 조회 (이용 시작일, 종료일, 휴원 기간 범위 검증 반영)
function getStaffMatchedUsersForMonth(staffObj, yearMonthStr) {
  if (!staffObj) return [];

  const [y, m] = yearMonthStr.split('-').map(Number);
  const monthFirstDate = new Date(y, m - 1, 1);
  const monthLastDate = new Date(y, m, 0, 23, 59, 59);

  if (staffObj.resignDate) {
    const resignDate = new Date(staffObj.resignDate);
    if (resignDate < monthFirstDate) {
      return [];
    }
  }

  let matched = [];
  if (staffObj.monthlyMatches && staffObj.monthlyMatches[yearMonthStr]) {
    matched = staffObj.monthlyMatches[yearMonthStr];
  } else if (staffObj.monthlyMatches && Object.keys(staffObj.monthlyMatches).length > 0) {
    const keys = Object.keys(staffObj.monthlyMatches).sort();
    const pastKeys = keys.filter(k => k <= yearMonthStr);
    if (pastKeys.length > 0) matched = staffObj.monthlyMatches[pastKeys[pastKeys.length - 1]];
  } else {
    matched = staffObj.matchedUsers || [];
  }

  return matched.filter(uName => {
    const uObj = users.find(u => u.name === uName);
    if (!uObj) return false;

    // 이용 시작일 검증
    const userStartDateStr = uObj.startDate || uObj.uStartDate;
    if (userStartDateStr && new Date(userStartDateStr) > monthLastDate) return false;

    // 이용 종료일 검증
    const userEndDateStr = uObj.endDate || uObj.uEndDate;
    if (userEndDateStr && new Date(userEndDateStr) < monthFirstDate) return false;
    
    // 💡 휴원 기간 검증
    const lStart = uObj.leaveStart || uObj.leaveInfo?.start;
    const lEnd = uObj.leaveEnd || uObj.leaveInfo?.end;
    if (lStart && lEnd) {
      const leaveStartDate = new Date(lStart);
      const leaveEndDate = new Date(lEnd);
      leaveEndDate.setHours(23, 59, 59);
      if (monthFirstDate <= leaveEndDate && monthLastDate >= leaveStartDate) return false;
    } else if (uObj.status === '휴원' && !lStart) {
      return false;
    }

    return true;
  });
}

// 📌 3-2-B. 종사자 상태 필터 변경 (근무중 / 퇴사 / 전체)
function setStaffFilter(filter) {
  staffFilter = filter;
  const btnWorking = document.getElementById('btnStaffFilterWorking');
  const btnResigned = document.getElementById('btnStaffFilterResigned');
  const btnAll = document.getElementById('btnStaffFilterAll');

  if (btnWorking) btnWorking.className = filter === 'working' ? 'px-4 py-2 rounded-lg bg-white shadow-2xs text-blue-700 font-black text-xs sm:text-sm' : 'px-4 py-2 rounded-lg text-slate-500 hover:text-slate-800 font-bold text-xs sm:text-sm';
  if (btnResigned) btnResigned.className = filter === 'resigned' ? 'px-4 py-2 rounded-lg bg-white shadow-2xs text-rose-700 font-black text-xs sm:text-sm' : 'px-4 py-2 rounded-lg text-slate-500 hover:text-slate-800 font-bold text-xs sm:text-sm';
  if (btnAll) btnAll.className = filter === 'all' ? 'px-4 py-2 rounded-lg bg-white shadow-2xs text-blue-700 font-black text-xs sm:text-sm' : 'px-4 py-2 rounded-lg text-slate-500 hover:text-slate-800 font-bold text-xs sm:text-sm';

  renderStaffList();
}

// 📌 3-3. 제공인력 목록 및 연차 현황 카드 그리드 UI 렌더링
function renderStaffList() {
  const grid = document.getElementById('staffListGrid');
  if (!grid) return;

  const countTotalEl = document.getElementById('staffTotalCount');
  if (countTotalEl) countTotalEl.innerText = staff.length;
  const providerCount = staff.filter(s => s.role !== '전담인력').length;
  const dedicatedCount = staff.filter(s => s.role === '전담인력').length;
  const countProviderEl = document.getElementById('staffProviderCount');
  const countDedicatedEl = document.getElementById('staffDedicatedCount');
  if (countProviderEl) countProviderEl.innerText = providerCount;
  if (countDedicatedEl) countDedicatedEl.innerText = dedicatedCount;
  const currentYM = `${_now.getFullYear()}-${String(_now.getMonth() + 1).padStart(2, '0')}`;

  if (typeof applyStaffLeaveAdjustments === 'function') {
    applyStaffLeaveAdjustments();
  }

  const _td = new Date();
  const todayStr = `${_td.getFullYear()}-${String(_td.getMonth() + 1).padStart(2, '0')}-${String(_td.getDate()).padStart(2, '0')}`;
  let filteredStaff = staff;
  if (staffFilter === 'working') {
    filteredStaff = staff.filter(s => !s.resignDate || s.resignDate > todayStr);
  } else if (staffFilter === 'resigned') {
    filteredStaff = staff.filter(s => s.resignDate && s.resignDate <= todayStr);
  }

  if (filteredStaff.length === 0) {
    grid.innerHTML = `<div class="col-span-full p-8 text-center bg-white rounded-2xl border border-slate-200 text-slate-400 font-bold text-base sm:text-lg">해당하는 제공인력이 없습니다.</div>`;
    return;
  }

  grid.innerHTML = filteredStaff.map(s => {
    const isResigned = s.resignDate && s.resignDate <= todayStr;
    const isDedicated = s.role === '전담인력';
    const cycleInfo = calcCurrentCycleLeaveStats(s.hireDate, s.resignDate);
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
    const monthMatched = getStaffMatchedUsersForMonth(s, currentYM);

    return `
      <div class="bg-white rounded-2xl p-5 border ${isResigned ? 'border-rose-200 bg-rose-50/20' : 'border-slate-200'} shadow-sm space-y-2.5 relative">
        <div class="flex justify-between items-center mb-1">
          <div class="flex items-center gap-2">
            <h4 class="font-black text-lg sm:text-xl text-slate-900">${s.name}</h4>
            ${isDedicated ? `<span class="bg-indigo-100 text-indigo-800 font-bold text-xs px-2.5 py-0.5 rounded-full border border-indigo-200">전담인력</span>` : ''}
            ${isResigned ? `<span class="bg-rose-100 text-rose-700 font-black text-xs px-2.5 py-0.5 rounded-full border border-rose-200">퇴사 (${s.resignDate})</span>` : `<span class="bg-emerald-100 text-emerald-800 font-bold text-xs px-2.5 py-0.5 rounded-full">재직중</span>`}
          </div>
          <button onclick="editStaff('${s.id}')" class="px-3.5 py-1.5 border border-slate-200 text-slate-700 text-sm sm:text-base font-bold rounded-xl hover:bg-slate-50 shadow-2xs">수정</button>
        </div>
        <p class="text-base text-slate-600"><i class="fa-solid fa-id-card text-blue-500"></i> ID: ${s.paymentId || '미등록'}</p>
        <p class="text-base text-slate-600"><i class="fa-solid fa-phone text-blue-500"></i> ${s.phone || '미등록'}</p>
        <p class="text-base text-slate-600">
          <i class="fa-regular fa-calendar text-blue-500"></i> 입사: ${s.hireDate || '미설정'} ${s.resignDate ? ` | 퇴사: ${s.resignDate}` : ''}
        </p>
        ${isDedicated ? '' : `<p class="text-sm sm:text-base text-slate-600"><i class="fa-solid fa-users text-blue-500"></i> 이번달(${currentYM}) 담당: <strong class="font-black ${monthMatched.length > 0 ? 'text-slate-900' : 'text-rose-600'}">${monthMatched.join(', ') || '없음'}</strong></p>`}
        
        <div class="p-3.5 ${isResigned ? 'bg-slate-100/80 border-slate-200' : 'bg-emerald-50/70 border-emerald-100'} border rounded-xl text-base">
          <div class="flex justify-between font-extrabold ${isResigned ? 'text-slate-700' : 'text-emerald-900'}">
            <span>총 ${cycleTotal}일 | 사용 ${currentCycleUsed}일</span>
            <span class="${remain < 0 ? 'text-rose-600 font-black' : (isResigned ? 'text-slate-700' : 'text-emerald-700')}">잔여 ${remain}일</span>
          </div>
          <span class="text-base text-slate-500 block mt-1 font-bold">${cycleInfo.expireStr}</span>
        </div>

        <div class="flex gap-2 pt-1">
          <button onclick="openVacationModal('${s.name}')" class="flex-1 py-2.5 ${isResigned ? 'bg-slate-400' : 'bg-emerald-600 hover:bg-emerald-700'} text-white font-black text-xs sm:text-sm rounded-xl shadow-xs">+ 휴가 등록</button>
          <button onclick="openVacationHistoryModal('${s.name}')" class="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-black text-xs sm:text-sm rounded-xl border border-slate-200">📋 사용 내역</button>
        </div>
      </div>
    `;
  }).join('');
}

let editingStaffId = null;

// 📌 3-4. 종사자 등록 및 수정 모달창 열기 (이용인 매칭 UI 제외, 인적사항만 작성)
function openStaffModal(id = null) {
  editingStaffId = id;
  const s = staff.find(x => x.id === id) || { name: '', role: '제공인력', paymentId: '', phone: '', hireDate: '2025-03-01', resignDate: '' };
  
  const titleEl = document.getElementById('staffModalTitle');
  if (titleEl) titleEl.innerText = id ? '종사자 정보 수정' : '종사자 신규 등록';
  
  const roleEl = document.getElementById('sRole');
  if (roleEl) roleEl.value = s.role === '전담인력' ? '전담인력' : '제공인력';
  document.getElementById('sName').value = s.name;
  document.getElementById('sPaymentId').value = s.paymentId || '';
  document.getElementById('sPhone').value = s.phone || '';
  document.getElementById('sHireDate').value = s.hireDate || '';
  document.getElementById('sResignDate').value = s.resignDate || '';

  const deleteBtn = document.getElementById('btnDeleteStaff');
  if (deleteBtn) {
    if (id) deleteBtn.classList.remove('hidden');
    else deleteBtn.classList.add('hidden');
  }

  document.getElementById('staffModal').classList.remove('hidden');
}

// 📌 3-5. 종사자 모달창 닫기
function closeStaffModal() { document.getElementById('staffModal').classList.add('hidden'); }

// 📌 3-8. 종사자 신규 등록 및 수정 정보 저장
function saveStaffModal() {
  const role = (document.getElementById('sRole')?.value === '전담인력') ? '전담인력' : '제공인력';
  const name = document.getElementById('sName').value.trim();
  if (!name) return alert('이름을 입력하세요.');
  const paymentId = (document.getElementById('sPaymentId')?.value || '').trim();
  if (paymentId && !/^\d{8}$/.test(paymentId)) return alert('결제ID는 숫자 8자리로 입력하세요.');
  const phone = document.getElementById('sPhone').value;
  const hireDate = formatDateString(document.getElementById('sHireDate').value.trim());
  const resignDate = formatDateString(document.getElementById('sResignDate').value.trim());

  if (editingStaffId) {
    const target = staff.find(x => x.id === editingStaffId);
    if (target) {
      Object.assign(target, { role, name, paymentId, phone, hireDate, resignDate });
    }
  } else {
    const newStaff = { 
      id: `s_${Date.now()}`, 
      role,
      name, 
      paymentId,
      phone, 
      hireDate, 
      resignDate,
      matchedUsers: [],
      monthlyMatches: {}
    };
    staff.push(newStaff);
  }
  saveAll();
  closeStaffModal();
  renderStaffList();
  renderUsersList();
  renderProgramSchedule();
  if (typeof renderAttendanceSection === 'function') renderAttendanceSection();
  if (typeof renderObservationSection === 'function') renderObservationSection();
}

// 📌 3-9. 종사자 정보 및 연차 내역 삭제
async function deleteStaffModal() {
  if (!editingStaffId) return;
  const targetStaff = staff.find(x => x.id === editingStaffId);
  if (!targetStaff) return;

  const confirmMsg = `'${targetStaff.name}' 종사자 정보 및 과거 기록을 정말 완전히 삭제하시겠습니까?\n(과거 매칭 이력을 유지하려면 삭제 대신 '퇴사일'을 입력하세요.)`;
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
    if (typeof renderAttendanceSection === 'function') renderAttendanceSection();
    if (typeof renderObservationSection === 'function') renderObservationSection();
  }
}

// 📌 3-10. 종사자 수정 호출 래퍼 함수
function editStaff(id) { openStaffModal(id); }

let curVacStaffName = '';

// 📌 3-11. 휴가 등록 모달창 열기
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
function closeVacationModal() { document.getElementById('vacationRegisterModal').classList.add('hidden'); }

// 📌 3-13. 휴가 신규 등록 내역 저장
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
  if (typeof renderProgramSchedule === 'function') renderProgramSchedule();
  if (typeof renderAttendanceSection === 'function') renderAttendanceSection();
  if (typeof renderObservationSection === 'function') renderObservationSection();
}

// 📌 3-14. 휴가 사용 상세 내역 모달창 열기
function openVacationHistoryModal(sName) {
  curVacStaffName = sName;
  const s = staff.find(x => x.name === sName);
  if (!s) return;

  const cycleInfo = calcCurrentCycleLeaveStats(s.hireDate, s.resignDate);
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

// 📌 3-16. 휴가 내역 취소 및 삭제
async function cancelVacation(vId) {
  const isOk = await showCustomConfirm('해당 휴가 등록을 취소하시겠습니까?');
  if (isOk) {
    vacationLogs = vacationLogs.filter(v => v.id !== vId);
    saveAll();
    openVacationHistoryModal(curVacStaffName);
    renderStaffList();
    renderVacationCalendar();
    if (typeof renderProgramSchedule === 'function') renderProgramSchedule();
    if (typeof renderAttendanceSection === 'function') renderAttendanceSection();
    if (typeof renderObservationSection === 'function') renderObservationSection();
  }
}

// 📌 3-17. 연차 달력 월 변경 (이전달 / 다음달)
function changeCalMonth(dir) {
  calMonth += dir;
  if (calMonth < 1) { calMonth = 12; calYear -= 1; }
  if (calMonth > 12) { calMonth = 1; calYear += 1; }
  renderVacationCalendar();
}

// 📌 3-17-B. 특정 날짜(YYYY-MM-DD)의 프로그램 탭 휴일 등록 정보 조회 헬퍼 함수
function getHolidayInfoOnDate(targetDateStr) {
  if (typeof weeklySchedules === 'undefined' || !weeklySchedules) return { isOff: false, note: '' };

  for (const wKey in weeklySchedules) {
    if (typeof getWeekInfo === 'function') {
      const wInfo = getWeekInfo(Number(wKey));
      const idx = wInfo.dayFullDates.indexOf(targetDateStr);
      if (idx !== -1) {
        const dayData = weeklySchedules[wKey]?.[idx];
        if (dayData && dayData.isOffDay) {
          return { isOff: true, note: dayData.offNote || '휴무' };
        }
      }
    }
  }
  return { isOff: false, note: '' };
}

// 📌 3-18. 연차 및 휴가 달력 그리드 UI 렌더링 (테두리 복구 + 프로그램 탭 센터 휴무일 빨간색 동적 표시)
function renderVacationCalendar() {
  const titleEl = document.getElementById('calMonthTitle');
  if (titleEl) titleEl.innerText = `${calYear}년 ${calMonth}월`;
  const container = document.getElementById('staffVacationCalendar');
  if (!container) return;

  container.className = "grid grid-cols-5 gap-1.5 text-center text-xs";
  let html = ['월', '화', '수', '목', '금'].map(d => `<div class="font-black text-slate-400 py-1 text-xs sm:text-sm">${d}</div>`).join('');
  
  const firstDay = new Date(calYear, calMonth - 1, 1);
  const lastDay = new Date(calYear, calMonth, 0);
  const totalDays = lastDay.getDate();

  const firstDayOfWeek = firstDay.getDay();
  let emptyCells = 0;
  if (firstDayOfWeek >= 2 && firstDayOfWeek <= 5) {
    emptyCells = firstDayOfWeek - 1;
  }

  for (let i = 0; i < emptyCells; i++) {
    html += `<div class="min-h-[56px] bg-slate-50/50 border border-slate-100 rounded-xl p-1.5"></div>`;
  }

  let workingDaysCount = 0;

  for (let day = 1; day <= totalDays; day++) {
    const curDate = new Date(calYear, calMonth - 1, day);
    const dayOfWeek = curDate.getDay();

    if (dayOfWeek === 0 || dayOfWeek === 6) continue;

    const dateStr = `${calYear}-${String(calMonth).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const dayVacs = (vacationLogs || []).filter(v => v.date === dateStr);
    
    // 💡 프로그램 탭 센터 휴무일 정보 연동
    const holidayInfo = getHolidayInfoOnDate(dateStr);
    const isHoliday = holidayInfo.isOff;
    const holidayNote = holidayInfo.note;

    if (!isHoliday) workingDaysCount++;

    const dateNumClass = isHoliday ? "text-rose-600 font-black" : "text-slate-500 font-black";
    // ⭐ border 클래스 추가하여 달력 칸 박스 테두리 복구
    const bgClass = isHoliday 
      ? "bg-rose-50/60 border border-rose-200 shadow-2xs" 
      : "bg-white border border-slate-200/80 shadow-2xs";

    html += `
      <div class="min-h-[56px] ${bgClass} rounded-xl p-1 sm:p-1.5 flex flex-col justify-between">
        <div class="flex items-center justify-between">
          <span class="text-xs sm:text-sm ${dateNumClass}">${day}일</span>
          ${isHoliday ? `<span class="text-[10px] font-black text-rose-600 bg-rose-100 px-1.5 py-0.5 rounded truncate max-w-[60px]" title="${holidayNote}">${holidayNote}</span>` : ''}
        </div>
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

  const workingDaysEl = document.getElementById('calWorkingDays');
  if (workingDaysEl) workingDaysEl.innerText = `이달의 근무일수 : ${workingDaysCount}일`;
}

// 📌 3-19. 월별 매칭 모달 내 퇴사자 및 종료/휴원 범위/미래 시작 이용인 자동 제외 렌더링 헬퍼
function renderMonthlyMatchStaffList(yearMonthStr) {
  const container = document.getElementById('monthlyMatchStaffContainer');
  if (!container) return;

  const [y, m] = yearMonthStr.split('-').map(Number);
  const monthFirstDate = new Date(y, m - 1, 1);
  const monthLastDate = new Date(y, m, 0, 23, 59, 59);

  // 1. 해당 월 1일 기준으로 퇴사하지 않은 제공인력만 표시 (전담인력 제외)
  const activeStaffForMonth = staff.filter(s => {
    if (s.role === '전담인력') return false;
    if (!s.resignDate) return true;
    return new Date(s.resignDate) >= monthFirstDate;
  });

  // 2. 해당 월 기준으로 실제 이용 중인 이용인만 칩 버튼으로 노출
  const activeUsersForMonth = users.filter(u => {
    // 이용 시작일 검증
    const userStartDateStr = u.startDate || u.uStartDate;
    if (userStartDateStr && new Date(userStartDateStr) > monthLastDate) {
      return false;
    }

    // 이용 종료일 검증
    const userEndDateStr = u.endDate || u.uEndDate;
    if (userEndDateStr && new Date(userEndDateStr) < monthFirstDate) {
      return false;
    }

    // 💡 휴원 기간 검증
    const lStart = u.leaveStart || u.leaveInfo?.start;
    const lEnd = u.leaveEnd || u.leaveInfo?.end;
    if (lStart && lEnd) {
      const leaveStartDate = new Date(lStart);
      const leaveEndDate = new Date(lEnd);
      leaveEndDate.setHours(23, 59, 59);
      if (monthFirstDate <= leaveEndDate && monthLastDate >= leaveStartDate) {
        return false;
      }
    } else if (u.status === '휴원' && !lStart) {
      return false;
    }

    return true;
  });

  if (activeStaffForMonth.length === 0) {
    container.innerHTML = `<div class="p-6 text-center text-slate-400 font-bold">해당 월에 근무 중인 제공인력이 없습니다.</div>`;
    return;
  }

  container.innerHTML = activeStaffForMonth.map(s => {
    const matched = getStaffMatchedUsersForMonth(s, yearMonthStr);
    return `
      <div class="p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-2">
        <div class="flex justify-between items-center">
          <strong class="text-base font-black text-slate-900">${s.name} 선생님</strong>
          <span class="text-xs font-bold text-blue-600 bg-blue-50 px-2.5 py-1 rounded-lg border border-blue-100">담당 ${matched.length}/3명</span>
        </div>
        <div class="flex flex-wrap gap-2 pt-1">
          ${activeUsersForMonth.map(u => {
            const isSel = matched.includes(u.name);
            return `
              <button onclick="toggleMonthlyStaffMatch('${s.id}', '${u.name}', '${yearMonthStr}')" class="px-3 py-1.5 rounded-xl text-xs font-bold border ${isSel ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-slate-700 border-slate-200'}">
                ${isSel ? '✓ ' : ''}${u.name}
              </button>
            `;
          }).join('')}
        </div>
      </div>
    `;
  }).join('');
}
