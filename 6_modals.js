// =========================================================================
// [6번 모듈] 개별 주간 일정 & [7번 모듈] 월별 매칭 관리 모달
// =========================================================================
// 💡 모듈 역할:
// 1. 특정 이용자의 주간(월~금) 개인 참여 일정 추출 및 모달 표시 (휴원/종료 상태 연동)
// 2. 월별 종사자 - 이용인 매칭 관리 모달 UI 렌더링 및 저장 (퇴사자/휴원자 자동 제외 및 타 종사자 중복 선택 차단)
// 3. 이전 달 매칭 정보 복사 기능 (활성 대상만 안전 복사)
// =========================================================================

// =========================================================================
// [6번 모듈] 이용자별 개별 주간 일정 모달 (Individual User Schedule)
// =========================================================================

// 📌 6-1. 특정 이용자별 개별 주간 일정 조회 모달창 열기 (상태 태그 표기 추가)
function openUserScheduleModal() {
  const weekInfo = getWeekInfo(currentWeekOffset);
  const currentYM = weekInfo.dayFullDates[currentDayIdx].substring(0, 7);
  const select = document.getElementById('scheduleUserSelect');
  if (!select) return;

  select.innerHTML = users.map(u => {
    const statusTag = u.status === '이용중' ? '' : ` [${u.status}]`;
    return `<option value="${u.name}">${u.name}${statusTag} (${getUserRatioText(u.name, currentYM)})</option>`;
  }).join('');
  
  renderIndividualSchedule();
  document.getElementById('userScheduleModal').classList.remove('hidden');
}

// 📌 6-2. 이용자별 개별 일정 조회 모달창 닫기
function closeUserScheduleModal() { document.getElementById('userScheduleModal').classList.add('hidden'); }

// 📌 6-3. 선택된 이용자의 주간(월~금) 프로그램 참여 일정 추출 및 렌더링 (휴원/종료일 판별 포함)
function renderIndividualSchedule() {
  const userName = document.getElementById('scheduleUserSelect')?.value;
  const container = document.getElementById('userWeeklyScheduleContent');
  if (!container || !userName) return;

  const uObj = users.find(x => x.name === userName);
  let html = '';
  const weekInfo = getWeekInfo(currentWeekOffset);

  DAY_NAMES.forEach((dName, dayIdx) => {
    const dayData = weeklySchedules[currentWeekOffset]?.[dayIdx];
    const currentDateStr = weekInfo.dayFullDates[dayIdx];
    const currentYM = currentDateStr.substring(0, 7);

    if (!dayData) return;
    
    // 1. 휴무일 판별
    if (dayData.isOffDay) {
      html += `
        <div class="bg-rose-50 p-3 rounded-xl border border-rose-200">
          <h4 class="text-xs sm:text-sm font-black text-rose-600">${dName}요일 (${weekInfo.dayDates[dayIdx]}) - [센터 휴무일]</h4>
        </div>
      `;
      return;
    }

    // 2. 이용자 상태 (종료일 지남 / 휴원 기간) 판별
    let isUserEnded = false;
    let isUserOnLeave = false;
    if (uObj) {
      if (uObj.endDate && currentDateStr > uObj.endDate) isUserEnded = true;
      if (uObj.status === '휴원') isUserOnLeave = true;
      if (uObj.leaveInfo?.start && uObj.leaveInfo?.end) {
        if (currentDateStr >= uObj.leaveInfo.start && currentDateStr <= uObj.leaveInfo.end) {
          isUserOnLeave = true;
        }
      }
    }

    if (isUserEnded) {
      html += `
        <div class="bg-slate-100 p-3 rounded-xl border border-slate-200">
          <h4 class="text-xs sm:text-sm font-black text-slate-500">${dName}요일 (${weekInfo.dayDates[dayIdx]}) - [이용 종료]</h4>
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

    // 3. 정상 참여 일정 추출
    html += `<div class="bg-slate-50 p-3 rounded-xl border border-slate-200">
      <h4 class="text-xs sm:text-sm font-black text-blue-600 mb-1.5">${dName}요일 (${weekInfo.dayDates[dayIdx]})</h4>`;
    
    dayData.slots.forEach((slot, sIdx) => {
      const group = slot.groups.find(g => {
        return (g.matchedStaffNames || []).some(sName => {
          const st = staff.find(x => x.name === sName);
          // 퇴사 교사 제외
          if (st && st.resignDate && st.resignDate <= currentDateStr) return false;

          const matched = st ? getStaffMatchedUsersForMonth(st, currentYM) : [];
          return st && matched.includes(userName) && uObj && isUserAttendingSlot(uObj, dName, slot.key, currentDateStr);
        });
      });

      if (group) {
        html += `<div class="flex justify-between items-center text-xs sm:text-sm bg-white p-2.5 rounded-lg mb-1 border border-slate-100">
          <span><strong>${TIME_SLOTS[sIdx].name}:</strong> ${group.name || '미정'} (그룹${group.id})</span>
          <span class="text-slate-400 text-xs">${(group.matchedStaffNames||[]).join(', ')}</span>
        </div>`;
      }
    });
    html += `</div>`;
  });
  container.innerHTML = html;
}

// =========================================================================
// [7번 모듈] 월별 매칭 통합 관리 모달 (Monthly Matching Management)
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

// 📌 7-5. 이전 달의 매칭 정보를 현재 선택된 달로 복사 (퇴사자 및 종료/휴원 이용인 자동 필터링)
function copyPreviousMonthMatches() {
  let prevY = matchYear;
  let prevM = matchMonth - 1;
  if (prevM < 1) { prevM = 12; prevY -= 1; }
  const prevYMKey = `${prevY}-${String(prevM).padStart(2, '0')}`;
  const currentYMKey = `${matchYear}-${String(matchMonth).padStart(2, '0')}`;
  const monthFirstDate = new Date(matchYear, matchMonth - 1, 1);

  if (confirm(`'${prevYMKey}'의 매칭 정보를 '${currentYMKey}'으로 복사해 오시겠습니까?\n(퇴사한 종사자 및 휴원/종료 이용인은 자동으로 제외됩니다.)`)) {
    staff.forEach(s => {
      // 지정 월 기준 이미 퇴사한 경우 빈 배열
      if (s.resignDate && new Date(s.resignDate) < monthFirstDate) {
        tempMonthlyMatchState[s.id] = [];
        return;
      }

      const prevMatches = getStaffMatchedUsersForMonth(s, prevYMKey);
      
      // 복사 시점 지정 월 1일 기준 이용중인 이용자만 복사
      const validMatches = prevMatches.filter(uName => {
        const uObj = users.find(u => u.name === uName);
        if (!uObj) return false;
        if (uObj.endDate && new Date(uObj.endDate) < monthFirstDate) return false;
        if (uObj.status === '휴원') return false;
        return true;
      });

      tempMonthlyMatchState[s.id] = [...validMatches];
    });
    renderMonthlyMatchUI();
  }
}

// 📌 7-6. 월별 매칭 모달 UI 렌더링 (퇴사자 제외, 휴원/종료 및 다른 선생님 선택 중복 방지)
function renderMonthlyMatchUI() {
  const currentYMKey = `${matchYear}-${String(matchMonth).padStart(2, '0')}`;
  const [y, m] = currentYMKey.split('-').map(Number);
  const monthFirstDate = new Date(y, m - 1, 1);

  document.getElementById('matchMonthTitle').innerText = `${matchYear}년 ${matchMonth}월 매칭`;
  const container = document.getElementById('monthlyMatchStaffContainer');

  // 해당 월 1일 기준 퇴사하지 않은 종사자만 렌더링
  const activeStaffForMonth = staff.filter(s => {
    if (!s.resignDate) return true;
    return new Date(s.resignDate) >= monthFirstDate;
  });

  if (activeStaffForMonth.length === 0) {
    container.innerHTML = `<div class="p-6 text-center text-slate-400 font-bold">해당 월에 근무 중인 제공인력이 없습니다.</div>`;
    return;
  }

  // 📌 현재 선택 중인 연월에서 이미 타 종사자에게 배정된 이용자 수집 (중복 매칭 방지)
  const takenUsersMap = {}; // key: uName, value: staffId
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

    const userChipsHtml = users.map(u => {
      const isSel = assignedUsers.includes(u.name);
      
      // 이용자 해당 월 상태 판별
      const isEnded = u.endDate && new Date(u.endDate) < monthFirstDate;
      const isOnLeave = u.status === '휴원';
      
      // 타 선생님에게 이미 매칭되어 있는지 여부
      const takenByOther = takenUsersMap[u.name] && takenUsersMap[u.name] !== s.id;
      
      const isDisabled = isEnded || isOnLeave || takenByOther;

      let btnStyle = "bg-white text-slate-700 border-slate-200 hover:border-blue-300";
      let statusTag = "";

      if (isEnded) {
        btnStyle = "bg-slate-100 text-slate-400 border-slate-200 opacity-60 cursor-not-allowed";
        statusTag = " [종료]";
      } else if (isOnLeave) {
        btnStyle = "bg-slate-100 text-slate-400 border-slate-200 opacity-60 cursor-not-allowed";
        statusTag = " [휴원]";
      } else if (takenByOther) {
        btnStyle = "bg-slate-200 text-slate-400 border-slate-200 opacity-60 cursor-not-allowed";
        statusTag = " [선택됨]";
      } else if (isSel) {
        btnStyle = "bg-blue-600 text-white border-blue-600 shadow-2xs";
      }

      return `
        <button onclick="${isDisabled ? '' : `toggleMonthlyMatchUser('${s.id}', '${u.name}')`}" 
                ${isDisabled ? 'disabled' : ''} 
                class="px-2.5 py-1 rounded-full text-xs font-bold border transition-all ${btnStyle}">
          ${isSel ? '✓ ' : ''}${u.name}${statusTag}
        </button>
      `;
    }).join('');

    return `
      <div class="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-2xs space-y-2">
        <div class="flex justify-between items-center">
          <h4 class="font-black text-sm text-slate-900">${s.name} 선생님</h4>
          <span class="${badgeClass} text-xs px-2.5 py-0.5 rounded-full">${count === 0 ? '미배정' : `${count}인그룹`}</span>
        </div>
        <div class="flex flex-wrap gap-1 bg-slate-50 p-2 rounded-xl border border-slate-100">
          ${userChipsHtml}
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
    
    // 현재 선택 월이 이번달인 경우 기존 matchedUsers 호환 필드도 동시 업데이트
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
  alert(`${matchYear}년 ${matchMonth}월 매칭 정보가 성공적으로 저장되었습니다.`);
}
