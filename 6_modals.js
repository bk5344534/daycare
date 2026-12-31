// =========================================================================
// [6번 모듈] 개별 주간 일정 & [7번 모듈] 월별 매칭 관리 모달
// =========================================================================
// 💡 모듈 역할:
// 1. [SECTION 1] 특정 이용인 또는 제공인력의 주간(월~금) 개인 참여 일정 추출 및 모달 표시
// 2. [SECTION 2] 월별 종사자 - 이용인 매칭 관리 모달 UI 렌더링 및 저장 (휴원/종료/미래 시작 제외)
// 3. [SECTION 2] 이전 달 매칭 정보 복사 기능 (활성 대상만 안전 복사)
// =========================================================================


// =========================================================================
// [SECTION 1] 이용인 / 제공인력 개별 주간 일정 모달 (6-1 ~ 6-3) ⭐
// =========================================================================

let scheduleViewMode = 'user'; // 'user' | 'staff'

// 📌 6-1. 개별 주간 일정 조회 모달창 열기 (해당 월 활성 이용인 & 근무 중 제공인력만 표시)
function openUserScheduleModal() {
  const weekInfo = getWeekInfo(currentWeekOffset);
  const currentDateStr = weekInfo.dayFullDates[currentDayIdx];
  const currentYM = currentDateStr.substring(0, 7);
  const [y, m] = currentYM.split('-').map(Number);

  const monthFirstDate = new Date(y, m - 1, 1);
  const monthLastDate = new Date(y, m, 0, 23, 59, 59);
  const monthFirstStr = `${currentYM}-01`;

  const userSelect = document.getElementById('scheduleUserSelect');
  const staffSelect = document.getElementById('scheduleStaffSelect');
  if (!userSelect) return;

  scheduleViewMode = 'user';

  // 1. 해당 월에 실제 이용 중인 이용인만 필터링 + 가나다순 정렬 (이름만 표시)
  const activeUsersInMonth = users.filter(u => {
    if (u.status === '종료' && !u.endDate) return false;

    const uStart = u.startDate || u.uStartDate;
    if (uStart && new Date(uStart) > monthLastDate) return false;

    const uEnd = u.endDate || u.uEndDate;
    if (uEnd && new Date(uEnd) < monthFirstDate) return false;

    const lStart = u.leaveStart || u.leaveInfo?.start;
    const lEnd = u.leaveEnd || u.leaveInfo?.end;
    if (lStart && lEnd) {
      const leaveStartDate = new Date(lStart);
      const leaveEndDate = new Date(lEnd);
      leaveEndDate.setHours(23, 59, 59);
      if (monthFirstDate <= leaveStartDate && monthLastDate >= leaveEndDate) return false;
    } else if (u.status === '휴원' && !lStart) {
      return false;
    }

    return true;
  }).sort((a, b) => (a.name || '').localeCompare(b.name || '', 'ko-KR'));

  userSelect.innerHTML = `<option value="">-- 이용인 선택 --</option>` + activeUsersInMonth.map(u => {
    return `<option value="${u.name}">${u.name}</option>`;
  }).join('');

  if (activeUsersInMonth.length > 0) {
    userSelect.selectedIndex = 1;
  }

  // 2. 해당 월에 근무 중인 제공인력 필터링 + 가나다순 정렬
  if (staffSelect) {
    const activeStaffInMonth = staff.filter(s => {
      if (s.role === '전담인력') return false;
      if (!s.resignDate) return true;
      return s.resignDate >= monthFirstStr;
    }).sort((a, b) => (a.name || '').localeCompare(b.name || '', 'ko-KR'));

    staffSelect.innerHTML = `<option value="">-- 제공인력 선택 --</option>` + activeStaffInMonth.map(s => {
      return `<option value="${s.name}">${s.name}</option>`;
    }).join('');
    staffSelect.value = '';
  }

  renderIndividualSchedule();
  document.getElementById('userScheduleModal').classList.remove('hidden');
}

// 📌 6-1-B. 이용인 선택 드롭다운 변경 핸들러
function onScheduleUserChange() {
  const userSelect = document.getElementById('scheduleUserSelect');
  const staffSelect = document.getElementById('scheduleStaffSelect');
  if (userSelect && userSelect.value) {
    scheduleViewMode = 'user';
    if (staffSelect) staffSelect.value = '';
  }
  renderIndividualSchedule();
}

// 📌 6-1-C. 제공인력 선택 드롭다운 변경 핸들러
function onScheduleStaffChange() {
  const userSelect = document.getElementById('scheduleUserSelect');
  const staffSelect = document.getElementById('scheduleStaffSelect');
  if (staffSelect && staffSelect.value) {
    scheduleViewMode = 'staff';
    if (userSelect) userSelect.value = '';
  }
  renderIndividualSchedule();
}

// 📌 6-2. 개별 주간 일정 조회 모달창 닫기
function closeUserScheduleModal() {
  document.getElementById('userScheduleModal').classList.add('hidden');
}

// 📌 6-3. 선택된 이용인 또는 제공인력의 주간(월~금) 프로그램 참여 일정 렌더링
function renderIndividualSchedule() {
  const userName = document.getElementById('scheduleUserSelect')?.value || '';
  const staffName = document.getElementById('scheduleStaffSelect')?.value || '';
  const container = document.getElementById('userWeeklyScheduleContent');
  if (!container) return;

  const targetName = scheduleViewMode === 'staff' ? staffName : userName;
  if (!targetName) {
    container.innerHTML = `<div class="p-8 text-center text-sm font-bold text-slate-400">상단에서 이용인 또는 제공인력을 선택해 주세요.</div>`;
    return;
  }

  const uObj = scheduleViewMode === 'user' ? users.find(x => x.name === userName) : null;
  const sObj = scheduleViewMode === 'staff' ? staff.find(x => x.name === staffName) : null;

  let html = '';
  const weekInfo = getWeekInfo(currentWeekOffset);
  if (typeof initScheduleForWeek === 'function') initScheduleForWeek(currentWeekOffset);

  DAY_NAMES.forEach((dName, dayIdx) => {
    const dayData = weeklySchedules[currentWeekOffset]?.[dayIdx];
    const currentDateStr = weekInfo.dayFullDates[dayIdx];
    const currentYM = currentDateStr.substring(0, 7);

    if (!dayData) return;
    
    // 1. 센터 휴무일 판별
    if (dayData.isOffDay) {
      html += `
        <div class="bg-rose-50 p-3 rounded-xl border border-rose-200">
          <h4 class="text-xs sm:text-sm font-black text-rose-600">${dName}요일 (${weekInfo.dayDates[dayIdx]}) - [${dayData.offNote || '센터 휴무일'}]</h4>
        </div>
      `;
      return;
    }

    // 2. 이용인 또는 제공인력의 비근무/미이용 상태 판별
    if (scheduleViewMode === 'user' && uObj) {
      let isUserEnded = false;
      let isUserOnLeave = false;
      if ((uObj.startDate && currentDateStr < uObj.startDate) || (uObj.endDate && currentDateStr > uObj.endDate)) {
        isUserEnded = true;
      }
      const lStart = uObj.leaveStart || uObj.leaveInfo?.start;
      const lEnd = uObj.leaveEnd || uObj.leaveInfo?.end;
      if (lStart && lEnd && currentDateStr >= lStart && currentDateStr <= lEnd) {
        isUserOnLeave = true;
      } else if (uObj.status === '휴원' && !lStart) {
        isUserOnLeave = true;
      }

      if (isUserEnded) {
        html += `
          <div class="bg-slate-100 p-3 rounded-xl border border-slate-200">
            <h4 class="text-xs sm:text-sm font-black text-slate-500">${dName}요일 (${weekInfo.dayDates[dayIdx]}) - [이용 기간 외]</h4>
          </div>
        `;
        return;
      }

      if (isUserOnLeave) {
        html += `
          <div class="bg-amber-50 p-3 rounded-xl border border-amber-200">
            <h4 class="text-xs sm:text-sm font-black text-amber-700">${dName}요일 (${weekInfo.dayDates[dayIdx]}) - [휴원 기간]</h4>
          </div>
        `;
        return;
      }
    } else if (scheduleViewMode === 'staff' && sObj) {
      if (sObj.resignDate && currentDateStr >= sObj.resignDate) {
        html += `
          <div class="bg-slate-100 p-3 rounded-xl border border-slate-200">
            <h4 class="text-xs sm:text-sm font-black text-slate-500">${dName}요일 (${weekInfo.dayDates[dayIdx]}) - [퇴사 이후]</h4>
          </div>
        `;
        return;
      }

      if (typeof isStaffOnVacationOnDate === 'function' && isStaffOnVacationOnDate(staffName, currentDateStr)) {
        html += `
          <div class="bg-amber-50 p-3 rounded-xl border border-amber-200">
            <h4 class="text-xs sm:text-sm font-black text-amber-700">${dName}요일 (${weekInfo.dayDates[dayIdx]}) - [종사자 휴가]</h4>
          </div>
        `;
        return;
      }
    }

    // 3. 정상 참여 일정 추출
    html += `<div class="bg-slate-50 p-3 rounded-xl border border-slate-200">
      <h4 class="text-xs sm:text-sm font-black text-blue-600 mb-1.5">${dName}요일 (${weekInfo.dayDates[dayIdx]})</h4>`;
    
    let hasSlotItem = false;

    dayData.slots.forEach((slot, sIdx) => {
      const slotDef = TIME_SLOTS[sIdx];
      if (!slotDef) return;
      if (scheduleViewMode === 'user') {
        if (slotDef.isSub && typeof getSubSlotUserAssignment === 'function') {
          const subAssign = getSubSlotUserAssignment(dayData, sIdx, uObj, userName, dName, currentDateStr);
          if (subAssign && subAssign.name) {
            hasSlotItem = true;
            html += `<div class="flex justify-between items-center text-xs sm:text-sm bg-white p-2.5 rounded-lg mb-1 border border-slate-100">
              <span><strong>${slotDef.name}:</strong> ${subAssign.name}</span>
              <span class="text-slate-400 text-xs">${subAssign.locType || ''}</span>
            </div>`;
          }
          return;
        }
        const group = slot.groups.find(g => {
          const isMatchedByStaff = (g.matchedStaffNames || []).some(sName => {
            const st = staff.find(x => x.name === sName);
            if (!st || (st.resignDate && st.resignDate <= currentDateStr)) return false;

            const isSeparated = (g.separatedStaffNames || []).includes(sName);
            if (isSeparated) return (g.customUserNames || []).includes(userName);

            const matched = getStaffMatchedUsersForMonth(st, currentYM);
            return matched.includes(userName) && uObj && isUserAttendingSlot(uObj, dName, slotDef.key, currentDateStr);
          });

          const isCustomMatched = (g.customUserNames || []).includes(userName) && uObj && isUserAttendingSlot(uObj, dName, slotDef.key, currentDateStr);
          return isMatchedByStaff || isCustomMatched;
        });

        if (group) {
          hasSlotItem = true;
          html += `<div class="flex justify-between items-center text-xs sm:text-sm bg-white p-2.5 rounded-lg mb-1 border border-slate-100">
            <span><strong>${slotDef.name}:</strong> ${group.name || '미정'} (그룹${group.id})</span>
            <span class="text-slate-400 text-xs">${(group.matchedStaffNames || []).join(', ')}</span>
          </div>`;
        }
      } else if (scheduleViewMode === 'staff') {
        if (slotDef.isSub) return;
        const group = slot.groups.find(g => (g.matchedStaffNames || []).includes(staffName));
        if (group) {
          hasSlotItem = true;
          // 해당 그룹에서 담당하는 이용인 목록 산출
          const isSeparated = (group.separatedStaffNames || []).includes(staffName);
          const rawUsers = sObj ? getStaffMatchedUsersForMonth(sObj, currentYM) : [];
          const activeAttendingUsers = rawUsers.filter(uName => {
            const xObj = users.find(x => x.name === uName);
            if (!xObj || !isUserAttendingSlot(xObj, dName, slotDef.key, currentDateStr)) return false;
            if (isSeparated) return (group.customUserNames || []).includes(uName);
            return true;
          });
          const userLabel = activeAttendingUsers.length > 0 ? activeAttendingUsers.join(', ') : '담당 이용인 없음';

          html += `<div class="flex justify-between items-center text-xs sm:text-sm bg-white p-2.5 rounded-lg mb-1 border border-slate-100">
            <span><strong>${slotDef.name}:</strong> ${group.name || '미정'} (그룹${group.id})</span>
            <span class="text-emerald-700 font-bold text-xs">${userLabel}</span>
          </div>`;
        }
      }
    });

    if (!hasSlotItem) {
      html += `<div class="text-xs text-slate-400 font-bold py-1">배정된 프로그램이 없습니다.</div>`;
    }

    html += `</div>`;
  });

  container.innerHTML = html;
}


// =========================================================================
// [SECTION 2] 월별 매칭 통합 관리 모달 (7-1 ~ 7-8)
// =========================================================================

let matchYear = _now.getFullYear();
let matchMonth = _now.getMonth() + 1;
let tempMonthlyMatchState = {};

// 📌 7-1. 월별 매칭 관리 모달창 열기
function openMonthlyMatchModal() {
  matchYear = _now.getFullYear();
  matchMonth = _now.getMonth() + 1;
  initTempMonthlyMatchState();
  renderMonthlyMatchUI();
  document.getElementById('monthlyMatchModal').classList.remove('hidden');
}

// 📌 7-2. 월별 매칭 관리 모달창 닫기
function closeMonthlyMatchModal() {
  document.getElementById('monthlyMatchModal').classList.add('hidden');
}

// 📌 7-3. 임시 매칭 상태 객체 초기화
function initTempMonthlyMatchState() {
  const ymKey = `${matchYear}-${String(matchMonth).padStart(2, '0')}`;
  tempMonthlyMatchState = {};
  staff.forEach(s => {
    tempMonthlyMatchState[s.id] = [...getStaffMatchedUsersForMonth(s, ymKey)];
  });
}

// 📌 7-4. 매칭 모달 연월 변경 (이전달 / 다음달)
function changeMatchMonth(dir) {
  matchMonth += dir;
  if (matchMonth < 1) { matchMonth = 12; matchYear -= 1; }
  if (matchMonth > 12) { matchMonth = 1; matchYear += 1; }
  initTempMonthlyMatchState();
  renderMonthlyMatchUI();
}

// 📌 7-5. 이전 달의 매칭 정보를 현재 선택된 달로 복사 (퇴사자 및 종료/휴원/미래 시작 이용인 자동 필터링)
function copyPreviousMonthMatches() {
  let prevY = matchYear;
  let prevM = matchMonth - 1;
  if (prevM < 1) { prevM = 12; prevY -= 1; }
  const prevYMKey = `${prevY}-${String(prevM).padStart(2, '0')}`;
  const currentYMKey = `${matchYear}-${String(matchMonth).padStart(2, '0')}`;
  const monthFirstDate = new Date(matchYear, matchMonth - 1, 1);
  const monthLastDate = new Date(matchYear, matchMonth, 0, 23, 59, 59);

  if (confirm(`'${prevYMKey}'의 매칭 정보를 '${currentYMKey}'으로 복사해 오시겠습니까?\n(퇴사한 종사자 및 휴원/종료/미래 시작 이용인은 자동으로 제외됩니다.)`)) {
    staff.forEach(s => {
      if (s.resignDate && new Date(s.resignDate) < monthFirstDate) {
        tempMonthlyMatchState[s.id] = [];
        return;
      }

      const prevMatches = getStaffMatchedUsersForMonth(s, prevYMKey);
      
      const validMatches = prevMatches.filter(uName => {
        const uObj = users.find(u => u.name === uName);
        if (!uObj) return false;
        
        const uStart = uObj.startDate || uObj.uStartDate;
        if (uStart && new Date(uStart) > monthLastDate) return false;
        
        if (uObj.endDate && new Date(uObj.endDate) < monthFirstDate) return false;
        if (uObj.status === '휴원') return false;
        return true;
      });

      tempMonthlyMatchState[s.id] = [...validMatches];
    });
    renderMonthlyMatchUI();
  }
}

// 📌 7-6. 월별 매칭 모달 UI 렌더링 (이용 시작 연월에 맞춘 이용자만 표시, 미래 시작일/종료/휴원 완벽 제외)
function renderMonthlyMatchUI() {
  const currentYMKey = `${matchYear}-${String(matchMonth).padStart(2, '0')}`;
  const [y, m] = currentYMKey.split('-').map(Number);
  const monthFirstDate = new Date(y, m - 1, 1);
  const monthLastDate = new Date(y, m, 0, 23, 59, 59);

  document.getElementById('matchMonthTitle').innerText = `${matchYear}년 ${matchMonth}월 매칭`;
  const container = document.getElementById('monthlyMatchStaffContainer');

  // 해당 월 1일 기준 퇴사하지 않은 제공인력만 렌더링 (전담인력 제외)
  const activeStaffForMonth = staff.filter(s => {
    if (s.role === '전담인력') return false;
    if (!s.resignDate) return true;
    return new Date(s.resignDate) >= monthFirstDate;
  });

  if (activeStaffForMonth.length === 0) {
    container.innerHTML = `<div class="p-6 text-center text-slate-400 font-bold">해당 월에 근무 중인 제공인력이 없습니다.</div>`;
    return;
  }

  // 지정 연월 기준 실제 이용 대상자만 필터링
  const activeUsersForMonth = users.filter(u => {
    const uStart = u.startDate || u.uStartDate;
    if (uStart && new Date(uStart) > monthLastDate) return false;

    const uEnd = u.endDate || u.uEndDate;
    if (uEnd && new Date(uEnd) < monthFirstDate) return false;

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

  // 현재 매칭 모달 내에서 타 종사자에게 이미 배정된 이용자 수집 (중복 매칭 방지용)
  const takenUsersMap = {};
  Object.keys(tempMonthlyMatchState).forEach(sId => {
    (tempMonthlyMatchState[sId] || []).forEach(uName => {
      takenUsersMap[uName] = sId;
    });
  });

  container.innerHTML = activeStaffForMonth.map(s => {
    const assignedUsers = tempMonthlyMatchState[s.id] || [];
    const count = assignedUsers.length;

    let badgeClass = "bg-blue-100 text-blue-800";
    if (count === 1) badgeClass = "bg-rose-100 text-rose-800 font-black";
    else if (count === 2) badgeClass = "bg-blue-100 text-blue-800 font-bold";
    else if (count === 3) badgeClass = "bg-amber-100 text-amber-800 font-bold";
    else if (count === 0) badgeClass = "bg-slate-100 text-slate-500 font-medium";

    const userChipsHtml = activeUsersForMonth.map(u => {
      const isSel = assignedUsers.includes(u.name);
      const takenByOther = takenUsersMap[u.name] && takenUsersMap[u.name] !== s.id;

      let btnStyle = "bg-white text-slate-900 border-slate-300 font-black hover:border-blue-400";

      if (takenByOther) {
        btnStyle = "bg-slate-100 text-slate-400 border-slate-200 font-bold opacity-60 cursor-not-allowed";
      } else if (isSel) {
        btnStyle = "bg-blue-600 text-white border-blue-600 shadow-2xs font-black";
      }

      return `
        <button onclick="${takenByOther ? '' : `toggleMonthlyMatchUser('${s.id}', '${u.name}')`}" 
                ${takenByOther ? 'disabled' : ''} 
                class="px-3 py-1 rounded-full text-xs border transition-all ${btnStyle}">
          ${u.name} 
        </button>
      `;
    }).join('');

    return `
      <div class="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-2xs space-y-2">
        <div class="flex justify-between items-center">
          <h4 class="font-black text-sm text-slate-900">${s.name} 선생님</h4>
          <span class="${badgeClass} text-xs px-2.5 py-0.5 rounded-full">${count === 0 ? '미배정' : `${count}인그룹`}</span>
        </div>
        <div class="flex flex-wrap gap-1.5 bg-slate-50 p-2.5 rounded-xl border border-slate-100">
          ${userChipsHtml || '<span class="text-xs text-slate-400 font-bold py-1">선택 가능한 이용인이 없습니다.</span>'}
        </div>
      </div>
    `;
  }).join('');
}

// 📌 7-7. 종사자의 매칭 이용인 토글 (최대 3명 제한)
function toggleMonthlyMatchUser(staffId, userName) {
  const current = tempMonthlyMatchState[staffId] || [];
  if (current.includes(userName)) {
    tempMonthlyMatchState[staffId] = current.filter(u => u !== userName);
  } else {
    if (current.length >= 3) {
      alert('종사자 1인당 담당 이용인은 최대 3명까지 지정 가능합니다.');
      return;
    }
    tempMonthlyMatchState[staffId] = [...current, userName];
  }
  renderMonthlyMatchUI();
}

// 📌 7-8. 설정된 월별 매칭 정보 저장
function saveMonthlyMatchModal() {
  const ymKey = `${matchYear}-${String(matchMonth).padStart(2, '0')}`;
  
  staff.forEach(s => {
    if (!s.monthlyMatches) s.monthlyMatches = {};
    s.monthlyMatches[ymKey] = tempMonthlyMatchState[s.id] || [];
    
    const currentYM = `${_now.getFullYear()}-${String(_now.getMonth() + 1).padStart(2, '0')}`;
    if (ymKey === currentYM) {
      s.matchedUsers = [...s.monthlyMatches[ymKey]];
    }
  });

  saveAll();
  closeMonthlyMatchModal();
  renderStaffList();
  renderUsersList();
  renderProgramSchedule();
  if (typeof renderAttendanceSection === 'function') renderAttendanceSection();
  if (typeof renderObservationSection === 'function') renderObservationSection();
  alert(`${matchYear}년 ${matchMonth}월 매칭 정보가 성공적으로 저장되었습니다.`);
}
