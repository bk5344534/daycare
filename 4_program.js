// =========================================================================
// [4번 모듈] 주간 프로그램 관리 (Program Schedules)
// =========================================================================
// 💡 모듈 역할:
// 1. 주차 앵커(BASE_MONDAY) 기반 주간 일정 생성 및 주차 이동 기능
// 2. 그룹(A, B, C) 및 타임슬롯(오전/오후1/오후2)별 프로그램/장소/교사 배정
// 3. 주차 선택 복사 기능 (과거 3주 ~ 미래 3주)
// 4. 이용인 개인별 월간 달력 시간표 모달 렌더링
// =========================================================================

// 📌 4-1. 오프셋(offset) 기반 특정 주차의 년, 월, 주차 번호 및 날짜 배열 계산
function getWeekInfo(offset) {
  const targetMonday = new Date(BASE_MONDAY.getTime() + offset * 7 * 24 * 60 * 60 * 1000);
  const targetFriday = new Date(targetMonday.getTime() + 4 * 24 * 60 * 60 * 1000);
  
  const year = targetMonday.getFullYear();
  const month = targetMonday.getMonth() + 1;
  
  const firstDayOfMonth = new Date(year, month - 1, 1);
  const firstMonday = new Date(firstDayOfMonth);
  while (firstMonday.getDay() !== 1) {
    firstMonday.setDate(firstMonday.getDate() + 1);
  }
  
  let weekNum = 1;
  if (targetMonday >= firstMonday) {
    weekNum = Math.floor((targetMonday.getDate() - firstMonday.getDate()) / 7) + 1;
  }

  const mStr = String(month).padStart(2, '0');
  const monStr = String(targetMonday.getDate()).padStart(2, '0');
  const friStr = String(targetFriday.getDate()).padStart(2, '0');
  const friMStr = String(targetFriday.getMonth() + 1).padStart(2, '0');

  const dayDates = DAY_NAMES.map((dName, idx) => {
    const d = new Date(targetMonday.getTime() + idx * 24 * 60 * 60 * 1000);
    return `${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}`;
  });

  const dayFullDates = DAY_NAMES.map((dName, idx) => {
    const d = new Date(targetMonday.getTime() + idx * 24 * 60 * 60 * 1000);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  });

  return {
    title: `${year}년 ${month}월 ${weekNum}주차`,
    sub: `(${mStr}/${monStr} ~ ${friMStr}/${friStr})`,
    dayDates,
    dayFullDates,
    targetMonday,
    year,
    month,
    weekOfMonth: weekNum
  };
}

// 📌 4-2. 지정한 주차의 시간표 데이터가 없을 경우 기본 템플릿 구조 생성
function initScheduleForWeek(offset) {
  if (!weeklySchedules[offset]) {
    weeklySchedules[offset] = Array.from({length: 5}, (_, dayIdx) => ({
      isOffDay: false,
      slots: TIME_SLOTS.map(() => ({
        groups: [
          { id: 'A', name: '', loc: '', locType: '내부', isPaid: false, matchedStaffNames: [] },
          { id: 'B', name: '', loc: '', locType: '내부', isPaid: false, matchedStaffNames: [] },
          { id: 'C', name: '', loc: '', locType: '내부', isPaid: false, matchedStaffNames: [] }
        ]
      }))
    }));
    if (isDataLoadedFromFirebase || !isFirebaseConnected) {
      saveAll();
    }
  }
}

// 📌 4-3. 주차 변경 (지난주 / 다음주 이동)
function changeWeek(dir) {
  currentWeekOffset += dir;
  initScheduleForWeek(currentWeekOffset);
  renderProgramWeekHeader();
  renderProgramSchedule();
  renderCostSection();
}

// 📌 4-4. 요일별 탭 및 휴무 체크박스 렌더링 (상단 요일/날짜 글씨 크기 확대 적용)
function renderProgramWeekHeader() {
  const info = getWeekInfo(currentWeekOffset);
  document.getElementById('currentWeekTitle').innerText = info.title;
  document.getElementById('currentWeekSub').innerText = info.sub;

  const container = document.getElementById('dayTabsContainer');
  if (!container) return;

  initScheduleForWeek(currentWeekOffset);
  const currentWeekData = weeklySchedules[currentWeekOffset];

  container.className = "grid grid-cols-5 gap-1.5 sm:gap-2.5 bg-white p-2 sm:p-3 rounded-2xl border border-slate-200 shadow-sm";

  container.innerHTML = DAY_NAMES.map((dName, i) => {
    const isOff = currentWeekData?.[i]?.isOffDay || false;
    const isSelected = (i === currentDayIdx);

    let tabBgClass = isSelected ? 'bg-blue-600 text-white font-black shadow-md border-blue-600' : 'bg-white text-slate-800 border-slate-200 hover:border-blue-300 font-bold';

    return `
      <div class="flex flex-col items-center justify-between p-2 sm:p-3 rounded-xl border transition-all ${tabBgClass}">
        <button onclick="selectDay(${i})" class="w-full text-center focus:outline-none">
          <!-- 📌 1. 요일 글씨 크기 조절 (text-base sm:text-lg) -->
          <div class="text-base sm:text-lg font-black leading-tight">${dName}</div>
          <!-- 📌 2. 날짜 글씨 크기 조절 (text-xs sm:text-sm) -->
          <div class="text-xs sm:text-sm opacity-90 font-bold mt-0.5">${info.dayDates[i]}</div>
        </button>
        <!-- 📌 3. 휴무 체크박스 글씨 크기 조절 (text-xs sm:text-sm) -->
        <label class="flex items-center justify-center gap-1 text-xs sm:text-sm font-bold ${isSelected ? 'text-white' : 'text-rose-600'} cursor-pointer mt-1.5 w-full border-t ${isSelected ? 'border-blue-400' : 'border-slate-100'} pt-1.5" onclick="event.stopPropagation()">
          <input type="checkbox" onchange="toggleDayOff(${i}, this.checked)" ${isOff ? 'checked' : ''} class="w-4 h-4 accent-rose-600">
          <span>휴무</span>
        </label>
      </div>
    `;
  }).join('');
}

// 📌 4-5. 요일별 센터 휴무 여부 체크 처리
function toggleDayOff(dayIdx, checked) {
  initScheduleForWeek(currentWeekOffset);
  weeklySchedules[currentWeekOffset][dayIdx].isOffDay = checked;
  saveAll();
  renderProgramWeekHeader();
  renderProgramSchedule();
  renderCostSection();
}

// 📌 4-6. 특정 요일 선택
function selectDay(idx) {
  currentDayIdx = idx;
  renderProgramWeekHeader();
  renderProgramSchedule();
}

// 📌 4-7. 이용인의 이용시간 및 시작일 기준 특정 타임슬롯 출석 여부 판별
function isUserAttendingSlot(u, dayName, slotKey, currentDateStr = null) {
  if (u.status !== '이용중') return false;
  
  if (currentDateStr && u.startDate) {
    if (currentDateStr < u.startDate) return false;
  }

  if (u.hoursType === '09~15' && slotKey === '오후2') return false;
  if ((u.hoursType === '12~18' || u.hoursType === '12~17') && slotKey === '오전') return false;
  if (u.hoursType === '기타') {
    const daySlots = (u.customSchedule || {})[dayName] || [];
    if (!daySlots.includes(slotKey)) return false;
  }
  return true;
}

// 📌 4-8. 선택된 요일의 타임슬롯별 프로그램 일정 렌더링 (인원표시 6/3 간소화 및 배정완료/미배정 배지 포함)
function renderProgramSchedule() {
  renderProgramWeekHeader();
  initScheduleForWeek(currentWeekOffset);
  const container = document.getElementById('programSlotsContainer');
  container.innerHTML = '';
  const dayName = DAY_NAMES[currentDayIdx];
  const weekInfo = getWeekInfo(currentWeekOffset);
  const currentDateStr = weekInfo.dayFullDates[currentDayIdx];
  const currentYM = currentDateStr.substring(0, 7);
  const dayData = weeklySchedules[currentWeekOffset]?.[currentDayIdx];

  if (!dayData) return;

  if (dayData.isOffDay) {
    container.innerHTML = `
      <div class="bg-white rounded-3xl p-12 sm:p-16 border border-slate-200 text-center space-y-3 shadow-sm">
        <div class="w-16 h-16 bg-rose-50 text-rose-500 rounded-2xl mx-auto flex items-center justify-center text-3xl">
          <i class="fa-solid fa-calendar-minus"></i>
        </div>
        <h3 class="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">${dayName}요일 (${weekInfo.dayDates[currentDayIdx]}) 센터 휴무일</h3>
        <p class="text-sm font-bold text-slate-500">오늘은 휴무일입니다. 모든 프로그램 수업(오전, 오후1, 오후2)이 진행되지 않습니다.</p>
      </div>
    `;
    return;
  }

  TIME_SLOTS.forEach((slot, slotIdx) => {
    const slotData = dayData.slots[slotIdx];
    
    // 📌 [신규 추가] 1. 해당 시간대(슬롯) 출석 대상 이용인 및 제공인력 전체 집계 (배정완료/미배정 판정용)
    const attendingStaffSet = new Set();
    const attendingUserSet = new Set();

    staff.forEach(st => {
      const matchedUsers = getStaffMatchedUsersForMonth(st, currentYM);
      const activeAttendingUsers = matchedUsers.filter(uName => {
        const uObj = users.find(x => x.name === uName);
        return uObj ? isUserAttendingSlot(uObj, dayName, slot.key, currentDateStr) : false;
      });

      if (activeAttendingUsers.length > 0) {
        attendingStaffSet.add(st.name);
        activeAttendingUsers.forEach(uName => attendingUserSet.add(uName));
      }
    });

    const slotTotalStaffCount = attendingStaffSet.size;
    const slotTotalUserCount = attendingUserSet.size;
    const slotTotalTargetSum = slotTotalStaffCount + slotTotalUserCount;

    // 📌 [신규 추가] 2. 그룹 A, B, C에 실제로 배정된 제공인력 및 이용인 집계
    const assignedStaffSet = new Set();
    const assignedUserSet = new Set();
    let slotTotalUsers = 0;
    let slotTotalStaff = 0;

    slotData.groups.forEach(group => {
      slotTotalStaff += (group.matchedStaffNames || []).length;
      (group.matchedStaffNames || []).forEach(sName => {
        assignedStaffSet.add(sName);
        const st = staff.find(x => x.name === sName);
        const rawUsers = st ? getStaffMatchedUsersForMonth(st, currentYM) : [];
        const activeAttendingUsers = rawUsers.filter(uName => {
          const uObj = users.find(x => x.name === uName);
          return uObj ? isUserAttendingSlot(uObj, dayName, slot.key, currentDateStr) : false;
        });
        slotTotalUsers += activeAttendingUsers.length;
        activeAttendingUsers.forEach(uName => assignedUserSet.add(uName));
      });
    });

    const slotTotalSum = slotTotalUsers + slotTotalStaff;

    // 📌 [신규 추가] 3. 타임슬롯 전체 배정완료 / 미배정 상태 판정 및 배지 HTML 생성
    let isFullyAssigned = false;
    if (slotTotalTargetSum > 0) {
      const allStaffAssigned = Array.from(attendingStaffSet).every(sName => assignedStaffSet.has(sName));
      const allUsersAssigned = Array.from(attendingUserSet).every(uName => assignedUserSet.has(uName));
      isFullyAssigned = allStaffAssigned && allUsersAssigned;
    }

    let statusBadgeHtml = isFullyAssigned
      ? `<span class="bg-emerald-500 text-white text-xs sm:text-sm font-black px-2.5 py-1 rounded-full shadow-2xs flex items-center gap-1"><i class="fa-solid fa-circle-check"></i> 배정완료</span>`
      : `<span class="bg-rose-500 text-white text-xs sm:text-sm font-black px-2.5 py-1 rounded-full shadow-2xs flex items-center gap-1"><i class="fa-solid fa-circle-exclamation"></i> 미배정</span>`;

    const slotEl = document.createElement('div');
    slotEl.className = "bg-white rounded-2xl p-4 sm:p-5 border border-slate-200 shadow-sm space-y-3";

    let html = `
      <div class="text-base sm:text-lg font-black text-slate-800 flex flex-wrap items-center justify-between pb-3 border-b border-slate-100 gap-2">
        <span><i class="fa-regular fa-clock text-blue-600"></i> ${slot.name}</span>
        
        <!-- 📌 [신규 추가] 배정완료/미배정 배지 및 전체 인원 표시 영역 -->
        <div class="flex items-center gap-2">
          ${statusBadgeHtml}
          <span class="text-xs sm:text-sm font-extrabold text-blue-700 bg-blue-50 px-3 py-1.5 rounded-full border border-blue-200">
            전체: ${slotTotalUsers}/${slotTotalStaff} (${slotTotalSum}명)
          </span>
        </div>
      </div>
      <!-- 📌 모바일 가로모드/PC(sm 이상)에서 3개 카드 가로 나란히 출력되도록 sm:grid-cols-3 수정 -->
      <div class="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
    `;

    slotData.groups.forEach((group, gIdx) => {
      let assignedGroupsHtml = '';
      let groupUsersCount = 0;
      let groupStaffCount = (group.matchedStaffNames || []).length;

      (group.matchedStaffNames || []).forEach(sName => {
        const st = staff.find(x => x.name === sName);
        const rawUsers = st ? getStaffMatchedUsersForMonth(st, currentYM) : [];
        const activeAttendingUsers = rawUsers.filter(uName => {
          const uObj = users.find(x => x.name === uName);
          return uObj ? isUserAttendingSlot(uObj, dayName, slot.key, currentDateStr) : false;
        });

        groupUsersCount += activeAttendingUsers.length;

        const userText = activeAttendingUsers.length > 0 ? activeAttendingUsers.join(', ') : '없음';
        
        // 📌 [수정] 카드 안쪽 패딩(p-1.5 sm:p-2) 및 카드 간 간격(mb-1) 축소
        assignedGroupsHtml += `
          <div class="text-base bg-white p-1.5 sm:p-2 rounded-xl border border-slate-200/90 mb-1 flex items-center gap-2 shadow-2xs">
            <i class="fa-regular fa-square text-blue-500 font-bold text-xs"></i>
            <div class="flex-1 truncate">
              <!-- 📌 이용인 이름 글씨 크기 조절 (text-base sm:text-lg) -->
              <strong class="font-black text-slate-900 text-base sm:text-lg">${userText}</strong> 
              <!-- 📌 제공인력 이름 글씨 크기 조절 (text-sm sm:text-base) -->
              <span class="text-slate-500 font-medium text-sm sm:text-base">/ ${sName}</span>
            </div>
          </div>
        `;
      });

      const groupTotalSum = groupUsersCount + groupStaffCount;

      let cardBgClass = "bg-slate-50 border-slate-200";
      let locBadgeClass = "bg-slate-200 text-slate-700";
      const locType = group.locType || '내부';
      if (locType === '외부') {
        cardBgClass = "bg-emerald-50/80 border-emerald-200";
        locBadgeClass = "bg-emerald-200/80 text-emerald-800";
      } else if (locType === '협력') {
        cardBgClass = "bg-rose-50/80 border-rose-200";
        locBadgeClass = "bg-rose-200/80 text-rose-800";
      }

      const paidBadgeText = group.isPaid ? ' <span class="text-amber-600 font-extrabold text-sm ml-1">(비용발생)</span>' : '';
      
      // 📌 [수정] 프로그램 미입력 시 연한 회색(text-slate-400 font-bold) 처리
      const displayProgName = group.name 
        ? `<span class="text-slate-900">${group.name}</span>${paidBadgeText}` 
        : `<span class="text-slate-400 font-bold">(프로그램명 미입력)</span>${paidBadgeText}`;

      html += `
        <div class="${cardBgClass} border rounded-2xl p-4 sm:p-5 flex flex-col justify-between min-h-[210px] transition-all">
          <div>
            <!-- 그룹 헤더 및 인원 표시 간소화: 6/3 (9명) -->
            <div class="flex justify-between items-center mb-2.5 gap-1.5 flex-wrap">
              <div class="flex items-center gap-1.5 flex-wrap">
                <span class="bg-blue-600 text-white text-sm font-black px-2.5 py-1 rounded-lg shadow-2xs">그룹 ${group.id}</span>
                <!-- 📌 [수정] 개별 카드 인원 표시에서 '합계 ' 문구 제거 -->
                <span class="text-sm sm:text-base font-extrabold text-slate-800 bg-white/90 border border-slate-200 px-2.5 py-0.5 rounded-md">
                  ${groupUsersCount}/${groupStaffCount} (${groupTotalSum}명)
                </span>
              </div>
              <!-- 📌 수정 버튼 글씨 크기 (text-xs sm:text-sm) -->
              <button onclick="openEditGroupModal(${slotIdx}, ${gIdx})" class="px-3 py-1 bg-white border border-slate-200 text-slate-700 text-xs sm:text-sm font-bold rounded-lg shadow-2xs hover:bg-slate-100 flex-shrink-0">수정</button>
            </div>

            <!-- 📌 프로그램명 글씨 크기 조절 (text-lg sm:text-xl) 및 미입력 색상 변경 적용 -->
            <h4 class="font-black text-lg sm:text-xl mb-1.5 truncate">${displayProgName}</h4>
            
            <!-- 📌 장소 글씨 크기 조절 (text-base sm:text-lg) -->
            <div class="flex items-center gap-2 mb-3">
              <span class="text-base sm:text-lg text-slate-700 font-bold truncate"><i class="fa-solid fa-location-dot text-rose-500"></i> ${group.loc || '장소미정'}</span>
              <span class="${locBadgeClass} text-xs sm:text-sm font-extrabold px-2.5 py-0.5 rounded-md">${locType}</span>
            </div>
            
            <div>
              ${assignedGroupsHtml || '<span class="text-sm text-slate-400 font-bold block py-1">(배정 매칭그룹 없음)</span>'}
            </div>
          </div>
        </div>
      `;
    });

    html += `</div>`;
    slotEl.innerHTML = html;
    container.appendChild(slotEl);
  });
}

let editingSlotIdx = null, editingGroupIdx = null;
let tempGroupStaffNames = [];

// 📌 4-9. 특정 그룹의 프로그램 내용 및 담당 종사자 배정 수정 모달창 열기
function openEditGroupModal(slotIdx, gIdx) {
  editingSlotIdx = slotIdx;
  editingGroupIdx = gIdx;

  initScheduleForWeek(currentWeekOffset);
  const group = weeklySchedules[currentWeekOffset]?.[currentDayIdx]?.slots?.[slotIdx]?.groups?.[gIdx];

  if (!group) return alert("프로그램 정보를 찾을 수 없습니다.");

  document.getElementById('modalSlotTitle').innerText = `그룹 ${group.id} 프로그램 수정`;
  document.getElementById('modalProgName').value = group.name || '';
  document.getElementById('modalProgLoc').value = group.loc || '';
  document.getElementById('modalIsPaid').checked = !!group.isPaid;
  
  const locRadios = document.getElementsByName('modalLocType');
  locRadios.forEach(r => r.checked = (r.value === (group.locType || '내부')));

  tempGroupStaffNames = [...(group.matchedStaffNames || [])];

  renderModalMatchingGroups();
  document.getElementById('editModal').classList.remove('hidden');
}

// 📌 4-10. 그룹 프로그램 수정 모달창 닫기
function closeModal() { document.getElementById('editModal').classList.add('hidden'); }

// 📌 4-11. 그룹 수정 모달 내부 매칭 가능한 제공인력 리스트 렌더링 (타 그룹에 중복 선택된 제공인력 비활성화)
function renderModalMatchingGroups() {
  const container = document.getElementById('modalMatchingGroupsContainer');
  const dayName = DAY_NAMES[currentDayIdx];
  const slotKey = TIME_SLOTS[editingSlotIdx].key;
  const weekInfo = getWeekInfo(currentWeekOffset);
  const currentDateStr = weekInfo.dayFullDates[currentDayIdx];
  const currentYM = currentDateStr.substring(0, 7);
  const currentSlotGroups = weeklySchedules[currentWeekOffset]?.[currentDayIdx]?.slots?.[editingSlotIdx]?.groups || [];

  const takenStaffByOtherGroups = new Set();
  currentSlotGroups.forEach((g, idx) => {
    if (idx !== editingGroupIdx) {
      (g.matchedStaffNames || []).forEach(sName => takenStaffByOtherGroups.add(sName));
    }
  });

  if (staff.length === 0) {
    container.innerHTML = `<div class="text-center py-4 text-xs sm:text-sm font-bold text-slate-400">등록된 제공인력이 없습니다.</div>`;
    return;
  }

  container.innerHTML = staff.map(s => {
    const isChecked = tempGroupStaffNames.includes(s.name);
    const isDisabled = takenStaffByOtherGroups.has(s.name);

    const attendingUsers = getStaffMatchedUsersForMonth(s, currentYM).filter(uName => {
      const uObj = users.find(x => x.name === uName);
      return uObj && isUserAttendingSlot(uObj, dayName, slotKey, currentDateStr);
    });

    const usersText = attendingUsers.length > 0 ? attendingUsers.join(', ') : '없음';

    let itemBgClass = "bg-white border-slate-200 hover:border-blue-300";
    let textStyle = "text-slate-900";
    if (isDisabled) {
      itemBgClass = "bg-slate-200/60 border-slate-300 opacity-60 cursor-not-allowed";
      textStyle = "text-slate-500 line-through";
    } else if (isChecked) {
      itemBgClass = "bg-blue-50/70 border-blue-300 shadow-2xs";
    }

    return `
      <label class="flex items-center gap-3 p-3 rounded-xl border ${itemBgClass} transition-all ${isDisabled ? '' : 'cursor-pointer'}">
        <input type="checkbox" onchange="toggleModalMatchingGroup('${s.name}')" ${isChecked ? 'checked' : ''} ${isDisabled ? 'disabled' : ''} class="w-4 h-4 accent-blue-600">
        <div class="flex-1 flex items-center justify-between text-xs sm:text-sm overflow-hidden">
          <div class="truncate">
            <strong class="font-black ${textStyle}">${usersText}</strong>
            <span class="text-slate-500 font-bold"> / ${s.name}</span>
          </div>
          ${isDisabled ? '<span class="text-xs font-extrabold text-slate-500 bg-slate-300/80 px-2 py-0.5 rounded ml-2 flex-shrink-0">다른 그룹 선택됨</span>' : ''}
        </div>
      </label>
    `;
  }).join('');
}

// 📌 4-12. 모달 내 제공인력 배정 체크박스 토글
function toggleModalMatchingGroup(sName) {
  tempGroupStaffNames = tempGroupStaffNames.includes(sName) ? tempGroupStaffNames.filter(n => n !== sName) : [...tempGroupStaffNames, sName];
  renderModalMatchingGroups();
}

// 📌 4-13. 수정된 그룹 프로그램 정보 및 배정 제공인력 저장
function saveGroupModal() {
  if (editingSlotIdx === null || editingGroupIdx === null) return;

  const group = weeklySchedules[currentWeekOffset]?.[currentDayIdx]?.slots?.[editingSlotIdx]?.groups?.[editingGroupIdx];
  if (!group) return;

  group.name = document.getElementById('modalProgName').value.trim();
  group.loc = document.getElementById('modalProgLoc').value.trim();
  group.locType = document.querySelector('input[name="modalLocType"]:checked')?.value || '내부';
  group.isPaid = document.getElementById('modalIsPaid').checked;
  group.matchedStaffNames = [...tempGroupStaffNames];

  saveAll();
  closeModal();
  renderProgramSchedule();
  renderCostSection();
}

// 📌 4-14. 주차 선택 복사 모달 열기 (과거 3주 ~ 미래 3주 드롭다운 동적 생성)
function openCopyWeekModal() {
  const selectEl = document.getElementById('copySourceWeekSelect');
  if (!selectEl) return;
  selectEl.innerHTML = '';

  const offsets = [-3, -2, -1, 1, 2, 3];

  offsets.forEach(offset => {
    const targetOffset = currentWeekOffset + offset;
    const weekInfo = getWeekInfo(targetOffset);
    
    let labelPrefix = offset < 0 ? `${Math.abs(offset)}주 전` : `${offset}주 후`;
    const startFormatted = weekInfo.dayDates[0];
    const endFormatted = weekInfo.dayDates[4];

    const option = document.createElement('option');
    option.value = targetOffset;
    option.textContent = `[${labelPrefix}] ${weekInfo.year}년 ${weekInfo.month}월 ${weekInfo.weekOfMonth}주차 (${startFormatted} ~ ${endFormatted})`;
    
    if (offset === -1) option.selected = true; // 기본 1주 전 선택
    selectEl.appendChild(option);
  });

  const modal = document.getElementById('copyWeekModal');
  if (modal) modal.classList.remove('hidden');
}

// 📌 4-15. 주차 선택 복사 모달 닫기
function closeCopyWeekModal() {
  const modal = document.getElementById('copyWeekModal');
  if (modal) modal.classList.add('hidden');
}

// 📌 4-16. 선택한 주차의 시간표를 현재 주차로 복사 실행
function executeCopyWeekSchedule() {
  const selectEl = document.getElementById('copySourceWeekSelect');
  if (!selectEl) return;
  
  const sourceOffset = parseInt(selectEl.value, 10);
  if (isNaN(sourceOffset)) return alert('복사할 주차를 올바르게 선택해 주세요.');

  const sourceWeekInfo = getWeekInfo(sourceOffset);
  const currentWeekInfo = getWeekInfo(currentWeekOffset);

  const confirmMsg = `[${sourceWeekInfo.year}년 ${sourceWeekInfo.month}월 ${sourceWeekInfo.weekOfMonth}주차] 일정을\n현재 [${currentWeekInfo.year}년 ${currentWeekInfo.month}월 ${currentWeekInfo.weekOfMonth}주차]로 복사하시겠습니까?\n\n(현재 주차의 기존 일정은 덮어씌워집니다.)`;

  if (!confirm(confirmMsg)) return;

  initScheduleForWeek(sourceOffset);
  const sourceSchedule = weeklySchedules[sourceOffset];
  weeklySchedules[currentWeekOffset] = JSON.parse(JSON.stringify(sourceSchedule));

  saveAll();
  renderProgramSchedule();
  renderCostSection();
  closeCopyWeekModal();
  alert('선택한 주차의 일정이 성공적으로 복사되었습니다.');
}

// 📌 4-17. 이용인별 월간 시간표 모달 전역 상태 변수 (선택 연도/월)
let ttYear = costYear || new Date().getFullYear();
let ttMonth = costMonth || (new Date().getMonth() + 1);

// 📌 4-18. 이용인별 월간 달력형 시간표 모달창 열기 (드롭다운 이용인명(제공인력명) 표기 적용)
function openUserTimetableModal() {
  const userSelect = document.getElementById('ttUserSelect');
  if (!userSelect) return;

  if (users.length === 0) {
    alert('등록된 이용인이 없습니다.');
    return;
  }
  
  const now = new Date();
  ttYear = now.getFullYear();
  ttMonth = now.getMonth() + 1;
  
  const currentYM = `${ttYear}-${String(ttMonth).padStart(2, '0')}`;

  userSelect.innerHTML = users.map(u => {
    const matchedStaff = staff.find(s => {
      const uList = getStaffMatchedUsersForMonth(s, currentYM);
      return uList.includes(u.name);
    });
    
    const staffLabel = matchedStaff ? matchedStaff.name : '매칭없음';
    return `<option value="${u.name}">${u.name} (${staffLabel})</option>`;
  }).join('');

  document.getElementById('userTimetableModal').classList.remove('hidden');
  renderUserTimetableCalendar();
}

// 📌 4-19. 월간 시간표 달력 연월 변경 (이전달 / 다음달 버튼 클릭 시 드롭다운 텍스트도 해당 월 매칭으로 갱신)
function changeTimetableMonth(delta) {
  ttMonth += delta;
  if (ttMonth < 1) {
    ttMonth = 12;
    ttYear--;
  } else if (ttMonth > 12) {
    ttMonth = 1;
    ttYear++;
  }

  const userSelect = document.getElementById('ttUserSelect');
  if (userSelect && users.length > 0) {
    const currentSelectedUser = userSelect.value;
    const currentYM = `${ttYear}-${String(ttMonth).padStart(2, '0')}`;
    
    userSelect.innerHTML = users.map(u => {
      const matchedStaff = staff.find(s => {
        const uList = getStaffMatchedUsersForMonth(s, currentYM);
        return uList.includes(u.name);
      });
      const staffLabel = matchedStaff ? matchedStaff.name : '매칭없음';
      return `<option value="${u.name}" ${u.name === currentSelectedUser ? 'selected' : ''}>${u.name} (${staffLabel})</option>`;
    }).join('');
  }

  renderUserTimetableCalendar();
}

// 📌 4-20. 이용인별 월간 달력형 시간표 렌더링 (월~금 5일 기준, 토/일 제외 및 3개 타임슬롯 명칭 출력)
function renderUserTimetableCalendar() {
  const uName = document.getElementById('ttUserSelect')?.value;
  document.getElementById('ttMonthTitle').innerText = `${ttYear}년 ${ttMonth}월`;

  const gridContainer = document.getElementById('userTimetableCalendarGrid');
  if (!gridContainer || !uName) return;

  gridContainer.innerHTML = '';

  const firstDay = new Date(ttYear, ttMonth - 1, 1);
  const lastDay = new Date(ttYear, ttMonth, 0);
  const totalDays = lastDay.getDate();

  let firstDayOfWeek = firstDay.getDay();
  let emptyCells = 0;
  if (firstDayOfWeek >= 1 && firstDayOfWeek <= 5) {
    emptyCells = firstDayOfWeek - 1;
  } else if (firstDayOfWeek === 0) {
    emptyCells = 1;
  }

  for (let i = 0; i < emptyCells; i++) {
    const emptyDiv = document.createElement('div');
    emptyDiv.className = "bg-slate-50/50 border border-slate-100 rounded-xl p-2 min-h-[90px] sm:min-h-[110px]";
    gridContainer.appendChild(emptyDiv);
  }

  for (let day = 1; day <= totalDays; day++) {
    const curDate = new Date(ttYear, ttMonth - 1, day);
    const dayOfWeek = curDate.getDay();

    if (dayOfWeek === 0 || dayOfWeek === 6) continue;

    const dateStr = `${ttYear}-${String(ttMonth).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const dayName = DAY_NAMES[dayOfWeek - 1];

    let targetWeekKey = null;
    let targetDayIdx = -1;

    Object.keys(weeklySchedules).forEach(wKey => {
      const wInfo = getWeekInfo(Number(wKey));
      const idx = wInfo.dayFullDates.indexOf(dateStr);
      if (idx !== -1) {
        targetWeekKey = wKey;
        targetDayIdx = idx;
      }
    });

    const dayData = targetWeekKey !== null ? weeklySchedules[targetWeekKey]?.[targetDayIdx] : null;
    const isOff = dayData?.isOffDay || false;
    const slotProgNames = ['-', '-', '-'];

    if (dayData && !isOff) {
      TIME_SLOTS.forEach((slot, sIdx) => {
        const slotGroup = dayData.slots[sIdx]?.groups || [];
        for (const g of slotGroup) {
          const staffList = g.matchedStaffNames || [];
          let userMatched = false;

          for (const sName of staffList) {
            const st = staff.find(x => x.name === sName);
            const rawUsers = st ? getStaffMatchedUsersForMonth(st, `${ttYear}-${String(ttMonth).padStart(2, '0')}`) : [];
            const activeAttendingUsers = rawUsers.filter(u => {
              const uObj = users.find(x => x.name === u);
              return uObj ? isUserAttendingSlot(uObj, dayName, slot.key, dateStr) : false;
            });

            if (activeAttendingUsers.includes(uName)) {
              userMatched = true;
              break;
            }
          }

          if (userMatched) {
            slotProgNames[sIdx] = g.name || '미정';
            break;
          }
        }
      });
    }

    const dayCard = document.createElement('div');
    dayCard.className = `border rounded-xl p-2 min-h-[95px] sm:min-h-[115px] flex flex-col justify-between ${isOff ? 'bg-rose-50/60 border-rose-200' : 'bg-white border-slate-200 shadow-2xs'}`;

    if (isOff) {
      dayCard.innerHTML = `
        <div class="flex justify-between items-center mb-1">
          <span class="font-black text-xs sm:text-sm text-rose-600">${day}일</span>
          <span class="text-[10px] font-extrabold text-rose-500 bg-rose-100 px-1.5 py-0.5 rounded">휴무</span>
        </div>
        <div class="flex-1 flex items-center justify-center text-xs font-bold text-rose-400">수업 없음</div>
      `;
    } else {
      dayCard.innerHTML = `
        <div class="font-black text-xs sm:text-sm text-slate-800 mb-1 border-b border-slate-100 pb-0.5">
          ${day}일
        </div>
        <div class="space-y-1 text-[11px] sm:text-xs flex-1">
          <div class="truncate text-slate-700"><span class="font-bold text-blue-600 text-[10px]">오전</span> ${slotProgNames[0]}</div>
          <div class="truncate text-slate-700"><span class="font-bold text-emerald-600 text-[10px]">오후1</span> ${slotProgNames[1]}</div>
          <div class="truncate text-slate-700"><span class="font-bold text-amber-600 text-[10px]">오후2</span> ${slotProgNames[2]}</div>
        </div>
      `;
    }

    gridContainer.appendChild(dayCard);
  }
}

// 📌 4-21. 이용인별 월간 시간표 모달창 닫기
function closeUserTimetableModal() {
  document.getElementById('userTimetableModal').classList.add('hidden');
}
