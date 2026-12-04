// =========================================================================
// [3번 모듈] 제공인력 & 휴가 관리 (Staff & Vacation)
// =========================================================================
// 💡 모듈 역할:
// 1. 제공인력(사회복지사/교사) 정보 등록, 수정, 삭제
// 2. 입사일 기준 법정 연차 계산 및 만료일 산정
// 3. 연차 및 휴가 사용 신청/취소 및 월간 휴가 달력 그리무 UI 렌더링
// 4. 종사자별 담당 이용인 매칭 토글 기능 (1인당 최대 3명)
// =========================================================================

// 📌 3-1. 입사일부터 현재까지 발생한 누적 법정 연차 총합 계산 (이월/누적 방식)
function calcTotalEarnedLeave(hireDateStr) {
  if (!hireDateStr) return 15;
  
  const parts = hireDateStr.split('-');
  if (parts.length !== 3) return 15;
  
  const hireYear = parseInt(parts[0], 10);
  const hireMonth = parseInt(parts[1], 10) - 1;
  const hireDay = parseInt(parts[2], 10);

  const hireDate = new Date(hireYear, hireMonth, hireDay);
  const today = new Date();
  
  if (today < hireDate) return 0;

  // 1년 차 월차 발생 계산 (입사 후 11개월 동안 매월 1일마다 1개씩 생성, 최대 11개)
  let totalEarned = 0;
  for (let m = 1; m <= 11; m++) {
    const mCheck = new Date(hireYear, hireMonth + m, hireDay);
    if (today >= mCheck) {
      totalEarned += 1;
    }
  }

  // 2년 차 이상 매 입사일마다 연차 발생 (15개 ~ 최대 25개)
  let checkYear = hireYear + 1;
  while (true) {
    const anniversary = new Date(checkYear, hireMonth, hireDay);
    if (today < anniversary) break;
    
    const diffYears = checkYear - hireYear; // 근속 연수 (1년 차 완료 후 2년 차 시작 시 = 1)
    
    let annualGrant = 15;
    if (diffYears >= 3) {
      annualGrant = Math.min(25, 15 + Math.floor((diffYears - 1) / 2));
    }
    
    totalEarned += annualGrant;
    checkYear++;
  }

  return totalEarned;
}

// 📌 3-2. 종사자 목록 및 연차 현황 렌더링 (밀려쓰기/당겨쓰기 누적 적용)
function renderStaffList() {
  const container = document.getElementById('staffListContainer');
  if (!container) return;

  if (staff.length === 0) {
    container.innerHTML = `<div class="p-8 text-center text-slate-400 font-bold text-sm">등록된 제공인력이 없습니다.</div>`;
    return;
  }

  container.innerHTML = staff.map(s => {
    // 1. 입사일부터 현재까지의 총 발생 연차 누적
    const totalEarned = calcTotalEarnedLeave(s.hireDate);

    // 2. 해당 종사자가 사용한 전체 연차 누적 (연도 제한 없이 전체 집계)
    const totalUsed = vacationLogs
      .filter(v => v.staffName === s.name)
      .reduce((sum, v) => sum + (v.type === '반차' ? 0.5 : 1), 0);

    // 3. 잔여 연차 (밀려쓴 연차 포함 이월 / 당겨쓴 연차는 마이너스로 지속 반영)
    const remain = totalEarned - totalUsed;

    // 만료일 표시: 다음 연차 발생일 전일로 안내
    let expireText = '이월 적용 중';
    if (s.hireDate) {
      const parts = s.hireDate.split('-');
      const hM = parseInt(parts[1], 10);
      const hD = parseInt(parts[2], 10);
      const tY = _now.getFullYear();
      const nextH = new Date(tY, hM - 1, hD);
      const targetY = (_now >= nextH) ? tY + 1 : tY;
      const expD = new Date(targetY, hM - 1, hD - 1);
      expireText = `${expD.getFullYear()}-${String(expD.getMonth()+1).padStart(2,'0')}-${String(expD.getDate()).padStart(2,'0')}`;
    }

    return `
      <div class="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200 shadow-xs flex flex-col justify-between space-y-3">
        <div class="flex justify-between items-start">
          <div>
            <span class="text-xs font-black text-blue-600 bg-blue-50 px-2 py-0.5 rounded-md border border-blue-100">${s.role || '제공인력'}</span>
            <h4 class="text-base sm:text-lg font-black text-slate-900 mt-1">${s.name}</h4>
            <p class="text-xs font-bold text-slate-400">입사일: ${s.hireDate || '미입력'}</p>
          </div>
          <div class="flex gap-1">
            <button onclick="openVacationModal('${s.name}')" class="px-2.5 py-1 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 font-bold text-xs rounded-lg border border-emerald-200">
              + 휴가등록
            </button>
            <button onclick="openVacationHistoryModal('${s.name}')" class="px-2.5 py-1 bg-slate-100 text-slate-700 hover:bg-slate-200 font-bold text-xs rounded-lg border border-slate-200">
              내역
            </button>
          </div>
        </div>

        <!-- 📌 연차 통계 카드 (누적 발생 / 누적 사용 / 잔여 연차) -->
        <div class="grid grid-cols-3 gap-2 bg-slate-50 p-2.5 rounded-xl border border-slate-100 text-center">
          <div>
            <span class="block text-[11px] font-bold text-slate-400">총 발생</span>
            <strong class="text-xs sm:text-sm font-black text-slate-700">${totalEarned}개</strong>
          </div>
          <div>
            <span class="block text-[11px] font-bold text-slate-400">총 사용</span>
            <strong class="text-xs sm:text-sm font-black text-slate-700">${totalUsed}개</strong>
          </div>
          <div>
            <span class="block text-[11px] font-bold text-slate-400">잔여 연차</span>
            <strong class="text-xs sm:text-sm font-black ${remain < 0 ? 'text-rose-600' : 'text-emerald-600'}">${remain}개</strong>
          </div>
        </div>
      </div>
    `;
  }).join('');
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

// 📌 3-3. 제공인력 목록 및 연차 현황 카드 그리드 UI 렌더링 (글씨 크기 한 단계 확대 적용)
function renderStaffList() {
  const grid = document.getElementById('staffListGrid');
  document.getElementById('staffTotalCount').innerText = staff.length;
  const currentYM = `${_now.getFullYear()}-${String(_now.getMonth() + 1).padStart(2, '0')}`;

  if (staff.length === 0) {
    grid.innerHTML = `<div class="col-span-full p-8 text-center bg-white rounded-2xl border border-slate-200 text-slate-400 font-bold text-base sm:text-lg">등록된 제공인력이 없습니다.</div>`;
    return;
  }

  grid.innerHTML = staff.map(s => {
    const stats = calcLeaveStats(s.hireDate);
    const usedCount = vacationLogs.filter(v => v.staffName === s.name && v.type === '연차').length;
    const remain = stats.total - usedCount;
    const monthMatched = getStaffMatchedUsersForMonth(s, currentYM);

    return `
      <div class="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm space-y-2.5 relative">
        <div class="flex justify-between items-center mb-1">
          <!-- 📌 1. 종사자 이름 글씨 크기 조절 (text-lg sm:text-xl) -->
          <h4 class="font-black text-lg sm:text-xl text-slate-900">${s.name}</h4>
          <!-- 📌 2. 수정 버튼 글씨 크기 조절 (text-xs sm:text-sm) -->
          <button onclick="editStaff('${s.id}')" class="px-3.5 py-1.5 border border-slate-200 text-slate-700 text-xs sm:text-sm font-bold rounded-xl hover:bg-slate-50 shadow-2xs">수정</button>
        </div>
        <!-- 📌 3. 연락처 글씨 크기 조절 (text-sm sm:text-base) -->
        <p class="text-sm sm:text-base text-slate-600"><i class="fa-solid fa-phone text-blue-500"></i> ${s.phone}</p>
        <!-- 📌 4. 입사일 글씨 크기 조절 (text-sm sm:text-base) -->
        <p class="text-sm sm:text-base text-slate-600"><i class="fa-regular fa-calendar text-blue-500"></i> 입사: ${s.hireDate || '미설정'}</p>
        <!-- 📌 5. 담당 이용인 목록 글씨 크기 조절 (text-sm sm:text-base) -->
        <p class="text-sm sm:text-base text-slate-600"><i class="fa-solid fa-users text-blue-500"></i> 이번달(${currentYM}) 담당: <strong class="font-black text-slate-900">${monthMatched.join(', ') || '없음'}</strong></p>
        
        <!-- 📌 6. 연차 현황 박스 내 글씨 크기 조절 (text-sm sm:text-base & text-xs sm:text-sm) -->
        <div class="p-3.5 bg-emerald-50/70 border border-emerald-100 rounded-xl text-sm sm:text-base">
          <div class="flex justify-between font-extrabold text-emerald-900">
            <span>총 ${stats.total}일 | 사용 ${usedCount}일</span>
            <span class="${remain < 0 ? 'text-rose-600 font-black' : 'text-emerald-700'}">잔여 ${remain}일</span>
          </div>
          <span class="text-xs sm:text-sm text-slate-500 block mt-1 font-bold">기한: ${stats.expire} 까지</span>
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
  document.getElementById('staffModalTitle').innerText = id ? '종사자 정보 수정' : '종사자 신규 등록';
  document.getElementById('sName').value = s.name;
  document.getElementById('sPhone').value = s.phone;
  document.getElementById('sHireDate').value = s.hireDate;
  tempStaffMatchedUsers = [...getStaffMatchedUsersForMonth(s, currentYM)];

  const deleteBtn = document.getElementById('btnDeleteStaff');
  if (id) deleteBtn.classList.remove('hidden');
  else deleteBtn.classList.add('hidden');

  renderStaffUserChips();
  document.getElementById('staffModal').classList.remove('hidden');
}

// 📌 3-5. 종사자 모달창 닫기
function closeStaffModal() { document.getElementById('staffModal').classList.add('hidden'); }

// 📌 3-6. 종사자 모달 내부 매칭 이용인 선택 칩 버튼들 렌더링
function renderStaffUserChips() {
  const container = document.getElementById('staffUserMatchContainer');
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
    if (!target.monthlyMatches) target.monthlyMatches = {};
    target.monthlyMatches[currentYM] = [...tempStaffMatchedUsers];
    Object.assign(target, { name, phone, hireDate, matchedUsers: tempStaffMatchedUsers });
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

// 📌 3-9. 종사자 정보 및 연차 내역 삭제
function deleteStaffModal() {
  if (!editingStaffId) return;
  const targetStaff = staff.find(x => x.id === editingStaffId);
  if (!targetStaff) return;

  if (confirm(`'${targetStaff.name}' 종사자 정보 및 연차 기록을 정말 삭제하시겠습니까?`)) {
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

// 📌 3-10. 종사자 수정 호출 래퍼 함수
function editStaff(id) { openStaffModal(id); }

let curVacStaffName = '';

// 📌 3-11. 휴가 등록 모달창 열기 (오늘 날짜 YYYY-MM-DD 포맷 자동 입력)
function openVacationModal(sName) {
  curVacStaffName = sName;
  document.getElementById('vacTargetStaffName').innerText = `${sName} 선생님 휴가 등록`;
  
  // 오늘 날짜(YYYY-MM-DD) 계산하여 기본값 세팅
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

  // YYYY-MM-DD 형식 변환 및 검증
  const formattedDate = formatDateString(dateInput);

  const type = document.querySelector('input[name="vacType"]:checked').value;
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

// 📌 3-14. 휴가 사용 상세 내역 모달창 열기
function openVacationHistoryModal(sName) {
  curVacStaffName = sName;
  const s = staff.find(x => x.name === sName);
  if (!s) return;
  const stats = calcLeaveStats(s.hireDate);
  const logs = vacationLogs.filter(v => v.staffName === sName);
  const used = logs.filter(v => v.type === '연차').length;

  document.getElementById('vacHistorySummary').innerText = `${sName} 선생님 | 총 ${stats.total}일 / 사용 ${used}일 / 잔여 ${stats.total - used}일`;
  
  const tbody = document.getElementById('vacHistoryTableBody');
  tbody.innerHTML = logs.map(v => `
    <tr>
      <td class="p-2 font-bold text-xs">${v.date}</td>
      <td class="p-2"><span class="${v.type === '연차' ? 'bg-emerald-100 text-emerald-800' : 'bg-blue-100 text-blue-800'} px-2 py-0.5 rounded font-black text-xs">${v.type}</span></td>
      <td class="p-2 text-xs text-slate-500">${v.note || '-'}</td>
      <td class="p-2 text-center"><button onclick="cancelVacation('${v.id}')" class="text-rose-600 hover:text-rose-800 font-bold text-xs">취소</button>
      </td>
    </tr>
  `).join('');

  document.getElementById('vacationHistoryModal').classList.remove('hidden');
}

// 📌 3-15. 휴가 내역 모달창 닫기
function closeVacationHistoryModal() { document.getElementById('vacationHistoryModal').classList.add('hidden'); }

// 📌 3-16. 휴가 내역 취소 및 삭제 (커스텀 모달 적용)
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

// 📌 3-18. 연차 및 휴가 달력 그리드 UI 렌더링 (토/일 제외 월~금 5일 및 풀네임 전체 표기)
function renderVacationCalendar() {
  document.getElementById('calMonthTitle').innerText = `${calYear}년 ${calMonth}월`;
  const container = document.getElementById('staffVacationCalendar');
  if (!container) return;

  // 📌 1. 헤더를 월~금 5일 그리드로 변경
  container.className = "grid grid-cols-5 gap-1.5 text-center text-xs";
  
  let html = ['월', '화', '수', '목', '금'].map(d => `<div class="font-black text-slate-400 py-1 text-xs sm:text-sm">${d}</div>`).join('');
  
  const firstDay = new Date(calYear, calMonth - 1, 1);
  const lastDay = new Date(calYear, calMonth, 0);
  const totalDays = lastDay.getDate();

  // 1일의 요일 구하기 (0: 일, 1: 월, 2: 화, 3: 수, 4: 목, 5: 금, 6: 토)
  let firstDayOfWeek = firstDay.getDay();

  // 월~금 기준 이전 달 빈 칸 개수 계산 (월요일=0, 화요일=1, ..., 금요일=4)
  let emptyCells = 0;
  if (firstDayOfWeek >= 1 && firstDayOfWeek <= 5) {
    emptyCells = firstDayOfWeek - 1;
  } else if (firstDayOfWeek === 0) {
    emptyCells = 1;
  }

  // 📌 2. 월 시작 전 빈 칸 채우기
  for (let i = 0; i < emptyCells; i++) {
    html += `<div class="min-h-[56px] bg-slate-50/50 border border-slate-100 rounded-xl p-1.5"></div>`;
  }

  // 📌 3. 1일부터 말일까지 순회 (토/일요일 제외)
  for (let day = 1; day <= totalDays; day++) {
    const curDate = new Date(calYear, calMonth - 1, day);
    const dayOfWeek = curDate.getDay();

    // 토요일(6), 일요일(0) 제외
    if (dayOfWeek === 0 || dayOfWeek === 6) continue;

    const dateStr = `${calYear}-${String(calMonth).padStart(2,'0')}-${String(day).padStart(2,'0')}`;
    const dayVacs = vacationLogs.filter(v => v.date === dateStr);
    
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
