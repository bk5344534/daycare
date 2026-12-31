// =========================================================================
// [4번 모듈] 주간 프로그램 관리 (Program Schedules)
// =========================================================================
// 💡 모듈 구획 안내:
// [SECTION 1] 전역 상태 변수 및 헬퍼 함수 (4-0 ~ 4-1)
// [SECTION 2] 주차/요일 탭 컨트롤러 & 데이터 초기화 (4-2 ~ 4-6)
// [SECTION 3] 메인 타임슬롯 & 그룹 일정 카드 렌더링 (4-7 ~ 4-8) ⭐ [자주 수정]
// [SECTION 4] 그룹 프로그램 수정 모달 & 팀 분리/배정 컨트롤러 (4-9 ~ 4-15) ⭐ [자주 수정]
// [SECTION 5] 주차 복사 & 이용인별 월간 시간표 모달 (4-16 ~ 4-23)
// [SECTION 6] 5일 휴일 관리 달력 모달 (4-24 ~ 4-30)
// =========================================================================


// =========================================================================
// [SECTION 1] 전역 상태 변수 및 헬퍼 함수 (4-0 ~ 4-1)
// =========================================================================

// 📌 모달 임시 편집용 전역 상태 변수
let editingSlotIdx = null, editingGroupIdx = null;
let tempGroupStaffNames = [];       // 선택된 제공인력 목록
let tempGroupUserNames = [];        // 개별/분리 선택된 이용인 목록
let tempSeparatedStaffNames = [];   // 분리 처리된 제공인력 목록
let programEditMode = 'actual';     // 'actual'(실제/일정 편집) | 'plan'(확정 계획 보기/수정)

// 📌 빈 슬롯 생성 헬퍼 (그룹 A~D)
function createEmptyProgramSlot() {
  return {
    groups: ['A', 'B', 'C', 'D'].map(id => ({
      id, name: '', loc: '', locType: '내부', isPaid: false,
      matchedStaffNames: [], customUserNames: [], separatedStaffNames: []
    }))
  };
}

// 📌 프로그램명 입력 시 '(협)' 포함 여부로 장소구분 자동 체크
function onModalProgNameInput(val) {
  if (typeof val === 'string' && val.includes('(협)')) {
    const coopRadio = document.querySelector('input[name="modalLocType"][value="협력"]');
    if (coopRadio) coopRadio.checked = true;
  }
}

// 📌 편집 모드 전환 ('actual' | 'plan')
function setProgramEditMode(mode) {
  programEditMode = mode;
  renderProgramSchedule();
}

// 📌 현재 표시 주간 기준의 대표 연월(YYYY-MM) 반환
function getCurrentProgramMonthYM() {
  const weekInfo = getWeekInfo(currentWeekOffset);
  const refDate = weekInfo.dayFullDates[currentDayIdx] || weekInfo.dayFullDates[0];
  return refDate ? refDate.substring(0, 7) : `${_now.getFullYear()}-${String(_now.getMonth() + 1).padStart(2, '0')}`;
}

// 📌 특정 날짜의 확정 계획 스냅샷 조회 (없으면 null)
function getLockedPlanDay(dateStr) {
  if (!dateStr) return null;
  const ym = dateStr.substring(0, 7);
  return activityPlans?.[ym]?.dates?.[dateStr] || null;
}

// 📌 매월 1일~말일 평일 중 미배정 이용인/제공인력이 남아있는 슬롯 검증
function findUnassignedSlotsInMonth(ym) {
  const [y, m] = ym.split('-').map(Number);
  const lastDay = new Date(y, m, 0).getDate();
  const issues = [];

  for (let d = 1; d <= lastDay; d++) {
    const dt = new Date(y, m - 1, d);
    const dow = dt.getDay();
    if (dow === 0 || dow === 6) continue;

    const dateStr = `${ym}-${String(d).padStart(2, '0')}`;
    const dayName = DAY_NAMES[dow - 1];
    const offset = calcHolidayWeekOffset(dateStr);
    const dayIdx = dow - 1;
    initScheduleForWeek(offset);
    const dayData = weeklySchedules[offset]?.[dayIdx];
    if (!dayData || dayData.isOffDay) continue;

    const activeUsersToday = getActiveUsersOnDate(dateStr);

    TIME_SLOTS.forEach((slot, slotIdx) => {
      if (slot.key === '점심') return; // 전원 자동 '점심식사, 휴식'
      const slotData = dayData.slots?.[slotIdx];
      if (!slotData) return;

      if (slot.key === '등원' || slot.key === '하원') {
        const attendingUsersToday = activeUsersToday.filter(u => isUserAttendingSlot(u, dayName, slot.key, dateStr));
        if (attendingUsersToday.length === 0) return;

        const assignedUserSet = new Set();
        if (slot.key === '등원') {
          attendingUsersToday.forEach(u => {
            if (isUserTransportEnabled(u)) assignedUserSet.add(u.name);
          });
        }
        (slotData.groups || []).forEach((g, gIdx) => {
          if (slot.key === '등원' && gIdx === 0) return;
          (g.customUserNames || []).forEach(uName => {
            if (attendingUsersToday.some(u => u.name === uName)) assignedUserSet.add(uName);
          });
        });

        const missingUsers = attendingUsersToday
          .filter(u => !assignedUserSet.has(u.name))
          .map(u => u.name);
        if (missingUsers.length > 0) {
          issues.push(`${m}/${String(d).padStart(2, '0')}(${dayName}) ${slot.shortName}: ${missingUsers.join(', ')}`);
        }
        return;
      }

      // 메인 프로그램 슬롯 (오전 / 오후1 / 오후2)
      const attendingUserSet = new Set();
      staff.forEach(st => {
        if (st.role === '전담인력') return;
        if (st.resignDate && st.resignDate <= dateStr) return;
        if (isStaffOnVacationOnDate(st.name, dateStr)) return;
        getStaffMatchedUsersForMonth(st, ym).forEach(uName => {
          const uObj = users.find(x => x.name === uName);
          if (uObj && isUserAttendingSlot(uObj, dayName, slot.key, dateStr)) {
            attendingUserSet.add(uName);
          }
        });
      });
      if (attendingUserSet.size === 0) return;

      const assignedUserSet = new Set();
      (slotData.groups || []).forEach(group => {
        (group.matchedStaffNames || []).forEach(sName => {
          const isSeparated = (group.separatedStaffNames || []).includes(sName);
          const st = staff.find(x => x.name === sName);
          const rawUsers = st ? getStaffMatchedUsersForMonth(st, ym) : [];
          rawUsers.forEach(uName => {
            const uObj = users.find(x => x.name === uName);
            if (!uObj || !isUserAttendingSlot(uObj, dayName, slot.key, dateStr)) return;
            if (isSeparated && !(group.customUserNames || []).includes(uName)) return;
            assignedUserSet.add(uName);
          });
        });
        (group.customUserNames || []).forEach(uName => {
          const uObj = users.find(x => x.name === uName);
          if (uObj && isUserAttendingSlot(uObj, dayName, slot.key, dateStr)) {
            assignedUserSet.add(uName);
          }
        });
      });

      const missingUsers = Array.from(attendingUserSet).filter(uName => !assignedUserSet.has(uName));
      if (missingUsers.length > 0) {
        issues.push(`${m}/${String(d).padStart(2, '0')}(${dayName}) ${slot.shortName}: ${missingUsers.join(', ')}`);
      }
    });
  }

  return issues;
}

// 📌 확정 계획 관리 팝업 닫기
function closePlanConfirmActionModal() {
  document.getElementById('planConfirmActionModal')?.classList.add('hidden');
}

// 📌 현재 일정 스냅샷을 activityPlans[ym]에 저장하는 공용 실행 함수
function saveMonthlyPlanSnapshot(ym) {
  const [y, m] = ym.split('-').map(Number);

  // 1일~말일 모든 이용인 배정 완료 여부 검증
  const unassignedIssues = findUnassignedSlotsInMonth(ym);
  if (unassignedIssues.length > 0) {
    const preview = unassignedIssues.slice(0, 10).map(s => `• ${s}`).join('\n');
    const more = unassignedIssues.length > 10 ? `\n...외 ${unassignedIssues.length - 10}건` : '';
    alert(`${y}년 ${m}월 실제 일정에 미배정된 이용인이 있어 계획 확정을 실행할 수 없습니다.\n\n[미배정 내역 - 총 ${unassignedIssues.length}건]\n${preview}${more}\n\n1일부터 말일까지 모든 이용인 배정을 완료한 후 다시 시도해 주세요.`);
    return false;
  }

  if (!activityPlans || typeof activityPlans !== 'object') activityPlans = {};
  const existing = activityPlans?.[ym];
  const lastDay = new Date(y, m, 0).getDate();
  const datesSnapshot = {};

  for (let d = 1; d <= lastDay; d++) {
    const dt = new Date(y, m - 1, d);
    const dow = dt.getDay();
    if (dow === 0 || dow === 6) continue;
    const dateStr = `${ym}-${String(d).padStart(2, '0')}`;
    const offset = calcHolidayWeekOffset(dateStr);
    const dayIdx = dow - 1;
    initScheduleForWeek(offset);
    const dayData = weeklySchedules[offset]?.[dayIdx];
    if (dayData) {
      datesSnapshot[dateStr] = JSON.parse(JSON.stringify(dayData));
    }
  }

  const nowDate = new Date();
  const lockedAt = `${nowDate.getFullYear()}-${String(nowDate.getMonth() + 1).padStart(2, '0')}-${String(nowDate.getDate()).padStart(2, '0')} ${String(nowDate.getHours()).padStart(2, '0')}:${String(nowDate.getMinutes()).padStart(2, '0')}`;

  activityPlans[ym] = {
    lockedAt,
    dates: datesSnapshot,
    reductionReasons: existing?.reductionReasons || {}
  };

  saveAll();
  renderProgramSchedule();
  return true;
}

// 📌 덮어쓰기(재확정) 실행
function executeOverwriteMonthlyPlan() {
  const ym = getCurrentProgramMonthYM();
  const [y, m] = ym.split('-').map(Number);
  closePlanConfirmActionModal();
  if (saveMonthlyPlanSnapshot(ym)) {
    alert(`${y}년 ${m}월 활동계획이 현재 일정으로 다시 확정되었습니다.`);
  }
}

// 📌 확정 취소 실행 (확정 계획 + 해당 월 실제 일정의 변경사유 모두 삭제)
async function executeCancelMonthlyPlan() {
  const ym = getCurrentProgramMonthYM();
  const [y, m] = ym.split('-').map(Number);
  const ok = typeof showCustomConfirm === 'function'
    ? await showCustomConfirm(`${y}년 ${m}월 계획 확정을 취소하시겠습니까?\n\n취소하면 계획서·기록지의 계획 내용과 실제 일정에 입력된 변경사유가 모두 삭제됩니다.`)
    : confirm(`${y}년 ${m}월 계획 확정을 취소하시겠습니까?\n\n취소하면 계획서·기록지의 계획 내용과 실제 일정에 입력된 변경사유가 모두 삭제됩니다.`);
  if (!ok) return;

  closePlanConfirmActionModal();

  // 1. 확정 계획 삭제
  if (activityPlans && activityPlans[ym]) {
    delete activityPlans[ym];
  }

  // 2. 해당 월 실제 일정의 모든 changeReason 삭제
  const lastDay = new Date(y, m, 0).getDate();
  for (let d = 1; d <= lastDay; d++) {
    const dt = new Date(y, m - 1, d);
    const dow = dt.getDay();
    if (dow === 0 || dow === 6) continue;
    const dateStr = `${ym}-${String(d).padStart(2, '0')}`;
    const offset = calcHolidayWeekOffset(dateStr);
    const dayData = weeklySchedules[offset]?.[dow - 1];
    if (dayData?.slots) {
      dayData.slots.forEach(slot => {
        (slot.groups || []).forEach(g => {
          if (g.changeReason) delete g.changeReason;
        });
      });
    }
  }

  programEditMode = 'actual';
  saveAll();
  renderProgramSchedule();
  alert(`${y}년 ${m}월 계획 확정이 취소되고 변경사유가 초기화되었습니다.`);
}

// 📌 월초(또는 수시) 현재 주간일정(weeklySchedules)을 해당 월 '확정 계획(activityPlans[ym])'으로 스냅샷 저장
async function confirmMonthlyActivityPlan() {
  const ym = getCurrentProgramMonthYM();
  const [y, m] = ym.split('-').map(Number);
  const existing = activityPlans?.[ym];

  // 이미 확정된 달이면 [덮어쓰기 / 확정 취소 / 닫기] 팝업 표시
  if (existing && existing.dates) {
    const modal = document.getElementById('planConfirmActionModal');
    if (modal) {
      const titleEl = document.getElementById('planConfirmActionTitle');
      const subEl = document.getElementById('planConfirmActionSub');
      if (titleEl) titleEl.innerText = `${y}년 ${m}월 확정 계획 관리`;
      if (subEl) subEl.innerText = `확정 일시: ${existing.lockedAt || '-'}\n원하시는 작업을 선택해 주세요.`;
      modal.classList.remove('hidden');
      return;
    }
  }

  // 미확정 상태면 배정 검증 후 신규 확정
  const unassignedIssues = findUnassignedSlotsInMonth(ym);
  if (unassignedIssues.length > 0) {
    const preview = unassignedIssues.slice(0, 10).map(s => `• ${s}`).join('\n');
    const more = unassignedIssues.length > 10 ? `\n...외 ${unassignedIssues.length - 10}건` : '';
    alert(`${y}년 ${m}월 실제 일정에 미배정된 이용인이 있어 계획 확정을 실행할 수 없습니다.\n\n[미배정 내역 - 총 ${unassignedIssues.length}건]\n${preview}${more}\n\n1일부터 말일까지 모든 이용인 배정을 완료한 후 다시 시도해 주세요.`);
    return;
  }

  const msg = `${y}년 ${m}월의 현재 주간 프로그램 일정을 '월간 확정 계획'으로 저장하시겠습니까?\n\n확정 후에는 실제 일정 변경 시 계획과 실제가 자동으로 구분되어 활동기록지에 표시됩니다.`;
  const ok = typeof showCustomConfirm === 'function' ? await showCustomConfirm(msg) : confirm(msg);
  if (!ok) return;

  if (saveMonthlyPlanSnapshot(ym)) {
    alert(`${y}년 ${m}월 활동계획이 확정 저장되었습니다.`);
  }
}

// 📌 프로그램 탭 상단 계획 확정 상태 배지 & 모드 버튼 동기화
function updateProgramPlanToolbarUI() {
  const ym = getCurrentProgramMonthYM();
  const [, m] = ym.split('-').map(Number);
  const planObj = activityPlans?.[ym];

  const badgeEl = document.getElementById('progPlanStatusBadge');
  if (badgeEl) {
    if (planObj && planObj.dates) {
      badgeEl.className = 'text-[11px] sm:text-xs font-black px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200 whitespace-nowrap';
      badgeEl.innerHTML = `<i class="fa-solid fa-lock"></i> ${m}월 계획 확정됨`;
      badgeEl.title = `확정 일시: ${planObj.lockedAt || '-'}`;
    } else {
      badgeEl.className = 'text-[11px] sm:text-xs font-bold px-2.5 py-1 rounded-full bg-amber-50 text-amber-700 border border-amber-200 whitespace-nowrap';
      badgeEl.innerHTML = `<i class="fa-regular fa-clock"></i> ${m}월 계획 미확정`;
      badgeEl.title = '계획 확정 버튼을 눌러 월간 계획을 저장할 수 있습니다.';
    }
  }

  const btnActual = document.getElementById('progModeActualBtn');
  const btnPlan = document.getElementById('progModePlanBtn');
  if (btnActual && btnPlan) {
    btnActual.className = programEditMode === 'actual'
      ? 'px-3 py-1 rounded-lg text-xs font-black bg-blue-600 text-white shadow-2xs whitespace-nowrap'
      : 'px-3 py-1 rounded-lg text-xs font-bold text-slate-600 hover:text-blue-700 whitespace-nowrap';
    btnPlan.className = programEditMode === 'plan'
      ? 'px-3 py-1 rounded-lg text-xs font-black bg-indigo-600 text-white shadow-2xs whitespace-nowrap'
      : 'px-3 py-1 rounded-lg text-xs font-bold text-slate-600 hover:text-indigo-700 whitespace-nowrap';
  }
}

// 📌 현재 편집 모드('actual' | 'plan')에 맞는 특정 날짜 dayData 객체 반환
function getEditableDayData(dateStr, offset, dayIdx) {
  if (programEditMode === 'plan') {
    const planDay = getLockedPlanDay(dateStr);
    if (planDay) {
      // 기존 3슬롯 스냅샷일 경우 6슬롯으로 안전 마이그레이션
      if (planDay.slots && planDay.slots.length === 3) {
        const [oldAm, oldPm1, oldPm2] = planDay.slots;
        planDay.slots = [
          createEmptyProgramSlot(), oldAm, createEmptyProgramSlot(),
          oldPm1, oldPm2, createEmptyProgramSlot()
        ];
      }
      return planDay;
    }
    return null;
  }
  return weeklySchedules[offset]?.[dayIdx] || null;
}

// 📌 특정 날짜에 이용 중인 송영 여부 확인 헬퍼
function isUserTransportEnabled(u) {
  return !!(u && u.transport !== '미이용');
}

// 📌 특정 날짜에 활성 이용 중인 전체 이용인 목록 (종료·휴원·미시작 제외, 시간유형 무관)
function getActiveUsersOnDate(dateStr) {
  return (users || []).filter(u => {
    if (!u || u.status === '종료') return false;
    if (dateStr) {
      if (u.startDate && dateStr < u.startDate) return false;
      if (u.endDate && dateStr > u.endDate) return false;
      const lStart = u.leaveStart || u.leaveInfo?.start;
      const lEnd = u.leaveEnd || u.leaveInfo?.end;
      if (lStart && lEnd && dateStr >= lStart && dateStr <= lEnd) return false;
      if (u.status === '휴원' && !lStart) return false;
    }
    return true;
  }).sort((a, b) => (a.name || '').localeCompare(b.name || '', 'ko-KR'));
}

// 📌 점심시간(12~13) 전원 일괄 내부/외부 전환 또는 개별 이용인 이동
async function setLunchLocType(slotIdx, locType) {
  const weekInfo = getWeekInfo(currentWeekOffset);
  const currentDateStr = weekInfo.dayFullDates[currentDayIdx];
  const dayName = DAY_NAMES[currentDayIdx];
  const dayData = getEditableDayData(currentDateStr, currentWeekOffset, currentDayIdx);
  if (!dayData?.slots?.[slotIdx]?.groups) return;

  if (programEditMode === 'plan') {
    const ok = typeof showCustomConfirm === 'function'
      ? await showCustomConfirm('확정계획을 수정하시겠습니까?')
      : confirm('확정계획을 수정하시겠습니까?');
    if (!ok) return;
  }

  const slot = dayData.slots[slotIdx];
  if (!slot.groups[0]) slot.groups[0] = { id: 'A', name: '점심식사, 휴식', loc: '', locType: '내부', isPaid: false, matchedStaffNames: [], customUserNames: [], separatedStaffNames: [] };
  if (!slot.groups[1]) slot.groups[1] = { id: 'B', name: '점심식사, 휴식', loc: '', locType: '외부', isPaid: false, matchedStaffNames: [], customUserNames: [], separatedStaffNames: [] };

  slot.groups[0].name = '점심식사, 휴식';
  slot.groups[0].locType = '내부';
  slot.groups[1].name = '점심식사, 휴식';
  slot.groups[1].locType = '외부';

  if (locType === '외부') {
    const lunchUsers = getActiveUsersOnDate(currentDateStr)
      .filter(u => isUserAttendingSlot(u, dayName, '점심', currentDateStr))
      .map(u => u.name);
    slot.groups[1].customUserNames = lunchUsers;
  } else {
    slot.groups[1].customUserNames = [];
  }

  saveAll();
  renderProgramSchedule();
}

// 📌 점심시간(12~13) 특정 이용인을 내부 <-> 외부로 1클릭 이동
async function toggleLunchUserExternal(slotIdx, uName) {
  const weekInfo = getWeekInfo(currentWeekOffset);
  const currentDateStr = weekInfo.dayFullDates[currentDayIdx];
  const dayName = DAY_NAMES[currentDayIdx];
  const dayData = getEditableDayData(currentDateStr, currentWeekOffset, currentDayIdx);
  if (!dayData?.slots?.[slotIdx]?.groups) return;

  if (programEditMode === 'plan') {
    const ok = typeof showCustomConfirm === 'function'
      ? await showCustomConfirm('확정계획을 수정하시겠습니까?')
      : confirm('확정계획을 수정하시겠습니까?');
    if (!ok) return;
  }

  const slot = dayData.slots[slotIdx];
  if (!slot.groups[0]) slot.groups[0] = { id: 'A', name: '점심식사, 휴식', loc: '', locType: '내부', isPaid: false, matchedStaffNames: [], customUserNames: [], separatedStaffNames: [] };
  if (!slot.groups[1]) slot.groups[1] = { id: 'B', name: '점심식사, 휴식', loc: '', locType: '외부', isPaid: false, matchedStaffNames: [], customUserNames: [], separatedStaffNames: [] };

  // 기존 전체 외부 레거시 데이터 호환: groups[0].locType === '외부'이면 먼저 외부 목록으로 펼침
  if (slot.groups[0].locType === '외부' && !(slot.groups[1].customUserNames || []).length) {
    const lunchUsers = getActiveUsersOnDate(currentDateStr)
      .filter(u => isUserAttendingSlot(u, dayName, '점심', currentDateStr))
      .map(u => u.name);
    slot.groups[1].customUserNames = lunchUsers;
    slot.groups[0].locType = '내부';
  }

  slot.groups[0].name = '점심식사, 휴식';
  slot.groups[0].locType = '내부';
  slot.groups[1].name = '점심식사, 휴식';
  slot.groups[1].locType = '외부';

  const extList = [...(slot.groups[1].customUserNames || [])];
  const idx = extList.indexOf(uName);
  if (idx !== -1) extList.splice(idx, 1);
  else extList.push(uName);
  slot.groups[1].customUserNames = extList;

  saveAll();
  renderProgramSchedule();
}

// 📌 비프로그램(등원/점심/하원) 슬롯의 이용인별 배정 결과 조회 (시간표/활동기록지 공용)
function getSubSlotUserAssignment(dayData, slotIdx, uObj, uName, dayName, dateStr) {
  const slot = TIME_SLOTS[slotIdx];
  if (!slot || !slot.isSub || !dayData || dayData.isOffDay) return null;

  const effectiveSlots = (dayData.slots && dayData.slots.length === 3)
    ? [createEmptyProgramSlot(), dayData.slots[0], createEmptyProgramSlot(), dayData.slots[1], dayData.slots[2], createEmptyProgramSlot()]
    : (dayData.slots || []);
  const groups = effectiveSlots[slotIdx]?.groups || [];
  const attending = uObj ? isUserAttendingSlot(uObj, dayName, slot.key, dateStr) : false;

  if (slot.key === '점심') {
    if (!attending) return null;
    const extList = groups[1]?.customUserNames || [];
    if (extList.includes(uName)) {
      return { name: '점심식사, 휴식', locType: '외부', isSub: true };
    }
    if (extList.length === 0 && groups[0]?.locType === '외부') {
      return { name: '점심식사, 휴식', locType: '외부', isSub: true };
    }
    return { name: '점심식사, 휴식', locType: '내부', isSub: true };
  }

  if (slot.key === '등원') {
    // 1) B/C/D 그룹에 명시적으로 이동된 이용인을 우선 적용 (송영 이용자도 해당 날짜에는 다른 프로그램으로 이동 가능)
    for (let gIdx = 1; gIdx < groups.length; gIdx++) {
      const g = groups[gIdx];
      if ((g.customUserNames || []).includes(uName)) {
        return { name: (g.name || '').trim(), locType: g.locType || '내부', isSub: true };
      }
    }
    // 2) 그 외 기본값: 송영 이용 체크된 당일 이용인은 그룹 A(송영) 자동 배치
    if (attending && isUserTransportEnabled(uObj)) {
      return { name: '송영', locType: '송영', isSub: true };
    }
    return null;
  }

  if (slot.key === '하원') {
    if (!attending) return null;
    for (let gIdx = 0; gIdx < groups.length; gIdx++) {
      const g = groups[gIdx];
      if ((g.customUserNames || []).includes(uName)) {
        return { name: (g.name || '').trim(), locType: g.locType || '내부', isSub: true };
      }
    }
    return null;
  }

  return null;
}

// 📌 특정 그룹이 확정 계획 그룹과 다른지 비교 (계획변경 배지용)
function isGroupDifferentFromPlan(actualGroup, planGroup) {
  if (!actualGroup || !planGroup) return false;
  const aName = (actualGroup.name || '').trim();
  const pName = (planGroup.name || '').trim();
  const aLoc = (actualGroup.locType || '내부');
  const pLoc = (planGroup.locType || '내부');
  return aName !== pName || aLoc !== pLoc;
}

// 📌 4-0. 특정 날짜(YYYY-MM-DD)에 특정 제공인력이 휴가 중인지 감지하는 헬퍼 함수
function isStaffOnVacationOnDate(staffName, targetDateStr) {
  if (!vacationLogs || vacationLogs.length === 0 || !staffName || !targetDateStr) return false;

  return vacationLogs.some(log => {
    if (log.staffName !== staffName) return false;
    const start = log.startDate || log.date;
    const end = log.endDate || log.date || log.startDate;
    return targetDateStr >= start && targetDateStr <= end;
  });
}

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


// =========================================================================
// [SECTION 2] 주차/요일 탭 컨트롤러 & 데이터 초기화 (4-2 ~ 4-6)
// =========================================================================

// 📌 4-2. 지정한 주차의 시간표 데이터가 없을 경우 기본 템플릿 구조 생성 (6슬롯 & 그룹 D 포함, 기존 3슬롯 자동 마이그레이션)
function initScheduleForWeek(offset) {
  if (!weeklySchedules[offset]) {
    weeklySchedules[offset] = Array.from({length: 5}, () => ({
      isOffDay: false,
      offNote: '',
      slots: TIME_SLOTS.map(() => createEmptyProgramSlot())
    }));
    if (isDataLoadedFromFirebase || !isFirebaseConnected) {
      saveAll();
    }
  } else {
    weeklySchedules[offset].forEach(day => {
      if (!day.slots) {
        day.slots = TIME_SLOTS.map(() => createEmptyProgramSlot());
      } else if (day.slots.length === 3) {
        // 기존 3슬롯 [오전, 오후1, 오후2] -> 6슬롯 [09~10, 오전, 12~13, 오후1, 오후2, 17~18] 안전 변환
        const [oldAm, oldPm1, oldPm2] = day.slots;
        day.slots = [
          createEmptyProgramSlot(),
          oldAm,
          createEmptyProgramSlot(),
          oldPm1,
          oldPm2,
          createEmptyProgramSlot()
        ];
      }
      day.slots.forEach(slot => {
        if (slot.groups && slot.groups.length === 3) {
          slot.groups.push({ id: 'D', name: '', loc: '', locType: '내부', isPaid: false, matchedStaffNames: [], customUserNames: [], separatedStaffNames: [] });
        }
      });
    });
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

// 📌 4-4. 요일별 탭 렌더링 (등록된 휴무/공휴일 사유 배지 표시)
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
    const offNote = currentWeekData?.[i]?.offNote || '휴무';
    const isSelected = (i === currentDayIdx);

    let tabBgClass = isSelected 
      ? (isOff ? 'bg-rose-600 text-white font-black shadow-md border-rose-600' : 'bg-blue-600 text-white font-black shadow-md border-blue-600')
      : (isOff ? 'bg-rose-50 text-rose-700 border-rose-200 font-bold' : 'bg-white text-slate-800 border-slate-200 hover:border-blue-300 font-bold');

    return `
      <button onclick="selectDay(${i})" class="flex flex-col items-center justify-between p-1 sm:p-2 rounded-xl border transition-all ${tabBgClass} focus:outline-none">
        <div class="text-base sm:text-lg font-black leading-tight">${dName}</div>
        <div class="text-xs sm:text-sm opacity-90 font-bold mt-0.5">${info.dayDates[i]}</div>
        ${isOff ? `<div class="mt-1.5 text-[11px] sm:text-xs font-black px-2 py-0.5 rounded-full ${isSelected ? 'bg-white/20 text-white' : 'bg-rose-100 text-rose-700'} truncate max-w-full">${offNote}</div>` : ''}
      </button>
    `;
  }).join('');
}

// 📌 4-5. 요일별 센터 휴무 여부 체크 처리 (휴일 달력 모달 연동 호환 유지)
function toggleDayOff(dayIdx, checked) {
  initScheduleForWeek(currentWeekOffset);
  weeklySchedules[currentWeekOffset][dayIdx].isOffDay = checked;
  if (!checked) weeklySchedules[currentWeekOffset][dayIdx].offNote = '';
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


// =========================================================================
// [SECTION 3] 메인 타임슬롯 & 그룹 일정 카드 렌더링 (4-7 ~ 4-8) ⭐
// =========================================================================

// 📌 4-7. 이용인의 이용시간, 시작일, 종료일, 휴원 기간 범위 기준 특정 타임슬롯 출석 여부 판별
function isUserAttendingSlot(u, dayName, slotKey, currentDateStr = null) {
  if (!u || u.status === '종료') return false;

  if (currentDateStr) {
    if (u.startDate && currentDateStr < u.startDate) return false;
    if (u.endDate && currentDateStr > u.endDate) return false;

    const lStart = u.leaveStart || u.leaveInfo?.start;
    const lEnd = u.leaveEnd || u.leaveInfo?.end;

    if (lStart && lEnd) {
      if (currentDateStr >= lStart && currentDateStr <= lEnd) {
        return false;
      }
    } else if (u.status === '휴원' && !lStart) {
      return false;
    }
  }

  // 기타(요일별 맞춤) 이용인이 해당 요일에 출석 슬롯이 전혀 없으면(미이용 요일) 점심 포함 전 시간대 제외
  if (u.hoursType === '기타') {
    const daySlots = (u.customSchedule || {})[dayName] || [];
    if (daySlots.length === 0) return false;
  }

  // 점심식사는 시간유형과 무관하게 당일 이용 중인 모든 이용인 포함
  if (slotKey === '점심') return true;

  if (u.hoursType === '09~17') {
    if (slotKey === '하원') {
      // 출결관리 기준시간 설정에서 해당 월·요일 기준시간이 8시간 초과(8.5h, 9h 등)로 설정된 경우 17~18시 개방
      if (currentDateStr && typeof getUserMonthlyStdHoursInfo === 'function') {
        const ym = currentDateStr.substring(0, 7);
        const stdInfo = getUserMonthlyStdHoursInfo(u, ym);
        const dayStd = Number(stdInfo?.dailyMap?.[dayName] ?? stdInfo?.baseDaily ?? 8);
        return dayStd > 8;
      }
      return false;
    }
  } else if (u.hoursType === '09~15') {
    if (slotKey === '오후2' || slotKey === '하원') {
      // 9~15 이용자도 기준시간이 6시간 초과(7h, 8h 등)로 늘어나면 뒤 시간대 개방
      if (currentDateStr && typeof getUserMonthlyStdHoursInfo === 'function') {
        const ym = currentDateStr.substring(0, 7);
        const stdInfo = getUserMonthlyStdHoursInfo(u, ym);
        const dayStd = Number(stdInfo?.dailyMap?.[dayName] ?? stdInfo?.baseDaily ?? 6);
        if (slotKey === '오후2') return dayStd > 6;
        if (slotKey === '하원') return dayStd > 8;
      }
      return false;
    }
  } else if (u.hoursType === '12~18' || u.hoursType === '12~17') {
    if (slotKey === '등원' || slotKey === '오전') return false;
  } else if (u.hoursType === '기타') {
    const daySlots = (u.customSchedule || {})[dayName] || [];
    if (slotKey === '등원') {
      if (!daySlots.includes('등원') && !daySlots.includes('오전')) return false;
    } else if (slotKey === '점심') {
      if (!daySlots.includes('점심') && !(daySlots.includes('오전') && daySlots.includes('오후1'))) return false;
    } else if (slotKey === '하원') {
      if (!daySlots.includes('하원')) return false;
    } else if (!daySlots.includes(slotKey)) {
      return false;
    }
  }
  return true;
}

// 📌 활동기록지 검증 바에서 해당 날짜의 프로그램 탭(실제 일정)으로 즉시 이동
function jumpToProgramDate(dateStr) {
  if (!dateStr) return;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  const dow = dt.getDay();
  if (dow === 0 || dow === 6) return;

  if (typeof closeActivityRecordModal === 'function') closeActivityRecordModal();
  programEditMode = 'actual';
  currentWeekOffset = calcHolidayWeekOffset(dateStr);
  currentDayIdx = dow - 1;
  initScheduleForWeek(currentWeekOffset);
  if (typeof switchMainTab === 'function') switchMainTab('program');
  renderProgramSchedule();
}

// 📌 4-8. 선택된 요일의 타임슬롯별 프로그램 일정 렌더링 (분리/개별 배정 및 중복 표기 방어 완벽 반영)
function renderProgramSchedule() {
  renderProgramWeekHeader();
  updateProgramPlanToolbarUI();
  initScheduleForWeek(currentWeekOffset);
  const container = document.getElementById('programSlotsContainer');
  if (!container) return;
  container.innerHTML = '';
  const dayName = DAY_NAMES[currentDayIdx];
  const weekInfo = getWeekInfo(currentWeekOffset);
  const currentDateStr = weekInfo.dayFullDates[currentDayIdx];
  const currentYM = currentDateStr.substring(0, 7);

  if (programEditMode === 'plan' && !getLockedPlanDay(currentDateStr)) {
    container.innerHTML = `
      <div class="bg-indigo-50/60 rounded-3xl p-10 sm:p-14 border border-indigo-200 text-center space-y-3 shadow-sm">
        <div class="w-14 h-14 bg-indigo-100 text-indigo-600 rounded-2xl mx-auto flex items-center justify-center text-2xl">
          <i class="fa-solid fa-clipboard-list"></i>
        </div>
        <h3 class="text-lg sm:text-xl font-black text-indigo-900">${currentYM} 월간 확정 계획이 아직 저장되지 않았습니다.</h3>
        <p class="text-xs sm:text-sm font-bold text-indigo-700/80">상단의 <strong>[계획 확정]</strong> 버튼을 누르면 현재 일정이 해당 월의 공식 활동계획으로 저장됩니다.</p>
        <div class="flex items-center justify-center gap-2 pt-2">
          <button onclick="confirmMonthlyActivityPlan()" class="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs sm:text-sm font-black rounded-xl shadow-md">
            <i class="fa-solid fa-lock"></i> 지금 계획 확정하기
          </button>
          <button onclick="setProgramEditMode('actual')" class="px-4 py-2.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-xs sm:text-sm font-bold rounded-xl">
            실제 일정 보기로 돌아가기
          </button>
        </div>
      </div>
    `;
    return;
  }

  const dayData = getEditableDayData(currentDateStr, currentWeekOffset, currentDayIdx);
  const planDaySnapshot = programEditMode === 'actual' ? getLockedPlanDay(currentDateStr) : null;

  if (!dayData) return;

  if (dayData.isOffDay) {
    const offTitle = dayData.offNote ? `${dayData.offNote} (센터 휴무일)` : '센터 휴무일';
    container.innerHTML = `
      <div class="bg-white rounded-3xl p-12 sm:p-16 border border-rose-100 text-center space-y-3 shadow-sm">
        <div class="w-16 h-16 bg-rose-50 text-rose-500 rounded-2xl mx-auto flex items-center justify-center text-3xl shadow-2xs">
          <i class="fa-solid fa-calendar-minus"></i>
        </div>
        <h3 class="text-xl sm:text-2xl font-black text-rose-600 tracking-tight">${dayName}요일 (${weekInfo.dayDates[currentDayIdx]}) - ${offTitle}</h3>
        <p class="text-sm font-bold text-slate-500">오늘은 휴무일로 지정되어 모든 프로그램 수업(오전, 오후1, 오후2)이 진행되지 않습니다.</p>
        <button onclick="openHolidayManageModal()" class="mt-2 px-4 py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs sm:text-sm font-black rounded-xl border border-rose-200">
          📅 휴일 설정 변경
        </button>
      </div>
    `;
    return;
  }

  TIME_SLOTS.forEach((slot, slotIdx) => {
    const slotData = dayData.slots[slotIdx];
    const isSubSlot = !!slot.isSub;

    // -----------------------------------------------------------------
    // [비프로그램 특화 1] 12:00 ~ 13:00 (점심/휴식) — 내부 / 외부 2슬롯 (기본값 전원 내부, 이름 클릭으로 이동)
    // -----------------------------------------------------------------
    if (slot.key === '점심') {
      const lunchUsers = getActiveUsersOnDate(currentDateStr).filter(u => isUserAttendingSlot(u, dayName, '점심', currentDateStr));
      const rawExt = slotData.groups[1]?.customUserNames || [];
      const isLegacyAllExt = rawExt.length === 0 && slotData.groups[0]?.locType === '외부';
      const extSet = new Set(isLegacyAllExt ? lunchUsers.map(u => u.name) : rawExt);

      const internalUsers = lunchUsers.filter(u => !extSet.has(u.name));
      const externalUsers = lunchUsers.filter(u => extSet.has(u.name));

      const slotEl = document.createElement('div');
      slotEl.className = "bg-slate-50/90 rounded-2xl p-3.5 sm:p-4 border border-dashed border-slate-300 shadow-2xs space-y-2.5";
      slotEl.innerHTML = `
        <div class="text-sm sm:text-base text-slate-700 pb-2 font-black flex flex-wrap items-center justify-between border-b border-slate-200/70 gap-2">
          <span class="flex items-center gap-1.5 flex-wrap">
            <i class="fa-solid fa-utensils text-slate-400"></i>
            ${slot.name}
            <span class="bg-slate-200 text-slate-600 text-[10px] sm:text-xs font-bold px-2 py-0.5 rounded-full">이름 클릭으로 내부/외부 이동</span>
            ${programEditMode === 'plan' ? `<span class="bg-indigo-600 text-white text-[10px] sm:text-xs font-black px-2 py-0.5 rounded-full">확정계획 수정</span>` : ''}
          </span>
          <div class="flex items-center gap-1.5">
            <button type="button" onclick="setLunchLocType(${slotIdx}, '내부')" class="px-2.5 py-1 rounded-lg border text-xs font-bold bg-white hover:bg-blue-50 text-blue-700 border-blue-200">전원 내부</button>
            <button type="button" onclick="setLunchLocType(${slotIdx}, '외부')" class="px-2.5 py-1 rounded-lg border text-xs font-bold bg-white hover:bg-emerald-50 text-emerald-700 border-emerald-200">전원 외부</button>
            <span class="text-xs sm:text-sm font-extrabold text-slate-600 bg-white border border-slate-300 px-3 py-1 rounded-full">
              전체: ${lunchUsers.length}명
            </span>
          </div>
        </div>
        <div class="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          <!-- 내부 슬롯 -->
          <div class="bg-white/95 border border-slate-200 rounded-xl p-3 space-y-2">
            <div class="flex items-center justify-between">
              <span class="font-black text-slate-900 text-sm flex items-center gap-1.5">
                <span class="bg-slate-600 text-white text-[11px] px-2 py-0.5 rounded-md">내부</span>
                점심식사, 휴식
              </span>
              <span class="text-xs font-extrabold text-slate-600 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded-md">${internalUsers.length}명</span>
            </div>
            <div class="flex flex-wrap gap-1.5">
              ${internalUsers.length > 0
                ? internalUsers.map(u => `<button type="button" onclick="toggleLunchUserExternal(${slotIdx}, '${u.name}')" title="클릭하여 외부로 이동" class="text-xs font-black bg-slate-100 hover:bg-emerald-100 hover:text-emerald-900 hover:border-emerald-300 text-slate-800 border border-slate-200 px-2.5 py-1 rounded-lg transition-all">${u.name} <span class="text-[10px] text-slate-400">→</span></button>`).join('')
                : '<span class="text-xs font-bold text-slate-400 py-0.5">(내부 식사 이용인 없음)</span>'}
            </div>
          </div>
          <!-- 외부 슬롯 -->
          <div class="bg-emerald-50/70 border border-emerald-300 rounded-xl p-3 space-y-2">
            <div class="flex items-center justify-between">
              <span class="font-black text-emerald-950 text-sm flex items-center gap-1.5">
                <span class="bg-emerald-600 text-white text-[11px] px-2 py-0.5 rounded-md">외부</span>
                점심식사, 휴식
              </span>
              <span class="text-xs font-extrabold text-emerald-900 bg-white/90 border border-emerald-200 px-2 py-0.5 rounded-md">${externalUsers.length}명</span>
            </div>
            <div class="flex flex-wrap gap-1.5">
              ${externalUsers.length > 0
                ? externalUsers.map(u => `<button type="button" onclick="toggleLunchUserExternal(${slotIdx}, '${u.name}')" title="클릭하여 내부로 이동" class="text-xs font-black bg-white hover:bg-slate-100 text-emerald-900 border border-emerald-300 px-2.5 py-1 rounded-lg transition-all"><span class="text-[10px] text-emerald-500">←</span> ${u.name}</button>`).join('')
                : '<span class="text-xs font-bold text-emerald-700/60 py-0.5">(외부 식사 이용인 없음 — 왼쪽 이름 클릭 시 이동)</span>'}
            </div>
          </div>
        </div>
      `;
      container.appendChild(slotEl);
      return;
    }

    // -----------------------------------------------------------------
    // [비프로그램 특화 2] 09:00 ~ 10:00 (등원/준비) & 17:00 ~ 18:00 (마무리/하원)
    //   - 제공인력 매칭 없이 이용인만 개별 배치
    //   - 09~10 그룹A는 무조건 '송영' 고정 (송영 이용 체크한 이용인 전원 자동 배치)
    // -----------------------------------------------------------------
    if (slot.key === '등원' || slot.key === '하원') {
      const activeUsersToday = getActiveUsersOnDate(currentDateStr);
      const attendingUsersToday = activeUsersToday.filter(u => isUserAttendingSlot(u, dayName, slot.key, currentDateStr));
      const transportUsersToday = slot.key === '등원'
        ? attendingUsersToday.filter(u => isUserTransportEnabled(u))
        : [];
      const transportUserNameSet = new Set(transportUsersToday.map(u => u.name));

      // B/C/D 그룹에 명시적으로 이동된 이용인 집합 (송영 기본 이용인도 이동 가능)
      const movedOutOfTransportSet = new Set();
      if (slot.key === '등원') {
        slotData.groups.forEach((g, idx) => {
          if (idx === 0) return;
          (g.customUserNames || []).forEach(uName => movedOutOfTransportSet.add(uName));
        });
      }

      const assignedUserSet = new Set();
      if (slot.key === '등원') {
        transportUsersToday.forEach(u => {
          if (!movedOutOfTransportSet.has(u.name)) assignedUserSet.add(u.name);
        });
      }
      slotData.groups.forEach((group, gIdx) => {
        if (slot.key === '등원' && gIdx === 0) return;
        (group.customUserNames || []).forEach(uName => {
          if (attendingUsersToday.some(u => u.name === uName)) assignedUserSet.add(uName);
        });
      });

      const isFullyAssigned = attendingUsersToday.length > 0 && attendingUsersToday.every(u => assignedUserSet.has(u.name));
      const statusBadgeHtml = isFullyAssigned
        ? `<span class="bg-emerald-500 text-white text-xs sm:text-sm font-black px-2.5 py-1 rounded-full shadow-2xs flex items-center gap-1"><i class="fa-solid fa-circle-check"></i> 배정완료</span>`
        : `<span class="bg-slate-400 text-white text-xs sm:text-sm font-black px-2.5 py-1 rounded-full shadow-2xs flex items-center gap-1">배정 ${assignedUserSet.size}/${attendingUsersToday.length}명</span>`;

      const slotEl = document.createElement('div');
      slotEl.className = "bg-slate-50/90 rounded-2xl p-3.5 sm:p-4 border border-dashed border-slate-300 shadow-2xs space-y-2.5";

      let html = `
        <div class="text-sm sm:text-base text-slate-700 pb-2 font-black flex flex-wrap items-center justify-between border-b border-slate-200/70 gap-2">
          <span class="flex items-center gap-1.5 flex-wrap">
            <i class="fa-regular fa-clock text-slate-400"></i>
            ${slot.name}
            <span class="bg-slate-200 text-slate-600 text-[10px] sm:text-xs font-bold px-2 py-0.5 rounded-full">비프로그램 · 이용인 개별배정</span>
            ${programEditMode === 'plan' ? `<span class="bg-indigo-600 text-white text-[10px] sm:text-xs font-black px-2 py-0.5 rounded-full">확정계획 수정</span>` : ''}
          </span>
          <div class="flex items-center gap-2">
            ${statusBadgeHtml}
            <span class="text-xs sm:text-sm font-extrabold text-slate-600 bg-white border border-slate-300 px-3 py-1 rounded-full">
              전체: ${assignedUserSet.size}명
            </span>
          </div>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
      `;

      slotData.groups.forEach((group, gIdx) => {
        const isFixedTransport = (slot.key === '등원' && gIdx === 0);
        const locType = group.locType || '내부';
        let cardBgClass = "bg-white/90 border-slate-200";
        let locBadgeClass = "bg-slate-200 text-slate-700";
        if (isFixedTransport) {
          cardBgClass = "bg-sky-50/80 border-sky-300";
          locBadgeClass = "bg-sky-200/80 text-sky-900";
        } else if (locType === '외부') {
          cardBgClass = "bg-emerald-50/80 border-emerald-300";
          locBadgeClass = "bg-emerald-200/80 text-emerald-900";
        } else if (locType === '협력') {
          cardBgClass = "bg-rose-50/80 border-rose-300";
          locBadgeClass = "bg-rose-200/80 text-rose-900";
        }

        const displayUsers = isFixedTransport
          ? transportUsersToday.filter(u => !movedOutOfTransportSet.has(u.name)).map(u => u.name)
          : (group.customUserNames || []).filter(uName => attendingUsersToday.some(u => u.name === uName));

        const displayTitle = isFixedTransport
          ? `<span class="text-sky-900"><i class="fa-solid fa-van-shuttle text-sky-600 mr-1"></i>송영</span>`
          : (group.name ? `<span class="text-slate-900">${group.name}</span>` : `<span class="text-slate-400 font-bold">(프로그램명 미입력)</span>`);

        const badgesHtml = displayUsers.length > 0
          ? `<div class="flex flex-wrap gap-1.5 mt-1">${displayUsers.map(uName => `<span class="text-xs font-black px-2 py-0.5 rounded-lg border ${isFixedTransport ? 'bg-white border-sky-200 text-sky-900' : 'bg-white border-slate-200 text-slate-800'}">${uName}</span>`).join('')}</div>`
          : `<span class="text-xs text-slate-400 font-bold block py-1">${isFixedTransport ? '(송영 이용인 없음)' : '(배정 이용인 없음)'}</span>`;

        html += `
          <div class="${cardBgClass} border rounded-2xl p-3 sm:p-4 flex flex-col justify-between min-h-[140px] transition-all">
            <div>
              <div class="flex justify-between items-center mb-2 gap-1.5 flex-wrap">
                <div class="flex items-center gap-1.5 flex-wrap">
                  <span class="${isFixedTransport ? 'bg-sky-600' : 'bg-slate-500'} text-white text-xs font-black px-2.5 py-0.5 rounded-lg shadow-2xs">그룹 ${group.id}${isFixedTransport ? ' (고정)' : ''}</span>
                  <span class="text-xs font-extrabold text-slate-800 bg-white/90 border border-slate-200 px-2 py-0.5 rounded-md">${displayUsers.length}명</span>
                </div>
                <button onclick="openEditGroupModal(${slotIdx}, ${gIdx})" class="px-3 py-1 bg-white border border-slate-200 text-slate-700 text-xs font-bold rounded-lg shadow-2xs hover:bg-slate-100 flex-shrink-0">수정</button>
              </div>
              <h4 class="font-black text-base sm:text-lg mb-1.5 truncate">${displayTitle}</h4>
              <div class="flex items-center gap-2 mb-2">
                <span class="text-xs sm:text-sm text-slate-600 font-bold truncate"><i class="fa-solid fa-location-dot text-rose-400"></i> ${isFixedTransport ? (group.loc || '차량/등원') : (group.loc || '장소미정')}</span>
                ${isFixedTransport ? '' : `<span class="${locBadgeClass} text-[11px] font-extrabold px-2 py-0.5 rounded-md">${locType}</span>`}
              </div>
              ${badgesHtml}
            </div>
          </div>
        `;
      });

      html += `</div>`;
      slotEl.innerHTML = html;
      container.appendChild(slotEl);
      return;
    }

    const attendingStaffSet = new Set();
    const attendingUserSet = new Set();

    staff.forEach(st => {
      if (st.resignDate && st.resignDate <= currentDateStr) return;
      if (isStaffOnVacationOnDate(st.name, currentDateStr)) return;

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

    const assignedStaffSet = new Set();
    const assignedUserSet = new Set();
    let slotTotalUsers = 0;
    let slotTotalStaff = 0;

    slotData.groups.forEach(group => {
      const activeGroupStaff = (group.matchedStaffNames || []).filter(sName => !isStaffOnVacationOnDate(sName, currentDateStr));
      slotTotalStaff += activeGroupStaff.length;

      (group.matchedStaffNames || []).forEach(sName => {
        const isOnVacation = isStaffOnVacationOnDate(sName, currentDateStr);
        if (!isOnVacation) assignedStaffSet.add(sName);

        const isSeparated = (group.separatedStaffNames || []).includes(sName);
        const st = staff.find(x => x.name === sName);
        const rawUsers = st ? getStaffMatchedUsersForMonth(st, currentYM) : [];
        
        const activeAttendingUsers = rawUsers.filter(uName => {
          const uObj = users.find(x => x.name === uName);
          if (!uObj || !isUserAttendingSlot(uObj, dayName, slot.key, currentDateStr)) return false;
          if (isSeparated) {
            return (group.customUserNames || []).includes(uName);
          }
          return true;
        });

        slotTotalUsers += activeAttendingUsers.length;
        activeAttendingUsers.forEach(uName => assignedUserSet.add(uName));
      });

      (group.customUserNames || []).forEach(uName => {
        if (!assignedUserSet.has(uName)) {
          const uObj = users.find(x => x.name === uName);
          if (uObj && isUserAttendingSlot(uObj, dayName, slot.key, currentDateStr)) {
            assignedUserSet.add(uName);
            slotTotalUsers++;
          }
        }
      });
    });

    const slotTotalSum = slotTotalUsers + slotTotalStaff;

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
    slotEl.className = isSubSlot
      ? "bg-slate-50/90 rounded-2xl p-3.5 sm:p-4 border border-dashed border-slate-300 shadow-2xs space-y-2.5"
      : (programEditMode === 'plan'
          ? "bg-indigo-50/20 rounded-2xl p-4 sm:p-5 border-2 border-indigo-200 shadow-sm space-y-3"
          : "bg-white rounded-2xl p-4 sm:p-5 border border-slate-200 shadow-sm space-y-3");

    const modeBadgeHtml = programEditMode === 'plan'
      ? `<span class="bg-indigo-600 text-white text-[10px] sm:text-xs font-black px-2 py-0.5 rounded-full">확정계획 수정</span>`
      : '';
    const subBadgeHtml = isSubSlot
      ? `<span class="bg-slate-200 text-slate-600 text-[10px] sm:text-xs font-bold px-2 py-0.5 rounded-full">비프로그램</span>`
      : '';

    let html = `
      <div class="${isSubSlot ? 'text-sm sm:text-base text-slate-600 pb-2' : 'text-base sm:text-lg text-slate-800 pb-3'} font-black flex flex-wrap items-center justify-between border-b border-slate-200/70 gap-2">
        <span class="flex items-center gap-1.5 flex-wrap">
          <i class="fa-regular fa-clock ${isSubSlot ? 'text-slate-400' : (programEditMode === 'plan' ? 'text-indigo-600' : 'text-blue-600')}"></i>
          ${slot.name}
          ${subBadgeHtml}
          ${modeBadgeHtml}
        </span>
        
        <div class="flex items-center gap-2">
          ${statusBadgeHtml}
          <span class="text-xs sm:text-sm font-extrabold ${isSubSlot ? 'text-slate-600 bg-white border-slate-300' : 'text-blue-700 bg-blue-50 border-blue-200'} px-3 py-1 rounded-full border">
            전체: ${slotTotalUsers}/${slotTotalStaff} (${slotTotalSum}명)
          </span>
        </div>
      </div>
      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
    `;

    slotData.groups.forEach((group, gIdx) => {
      let assignedGroupsHtml = '';
      let groupUsersCount = 0;
      const groupDisplayedUsersSet = new Set();

      const activeGroupStaffCount = (group.matchedStaffNames || []).filter(sName => !isStaffOnVacationOnDate(sName, currentDateStr)).length;

      // 1. 제공인력 중심 묶음 배정 이용인 렌더링
      (group.matchedStaffNames || []).forEach(sName => {
        const isSeparated = (group.separatedStaffNames || []).includes(sName);
        const st = staff.find(x => x.name === sName);
        const rawUsers = st ? getStaffMatchedUsersForMonth(st, currentYM) : [];
        
        const activeAttendingUsers = rawUsers.filter(uName => {
          const uObj = users.find(x => x.name === uName);
          if (!uObj || !isUserAttendingSlot(uObj, dayName, slot.key, currentDateStr)) return false;
          if (isSeparated) {
            return (group.customUserNames || []).includes(uName);
          }
          return true;
        });

        activeAttendingUsers.forEach(uName => groupDisplayedUsersSet.add(uName));

        groupUsersCount += activeAttendingUsers.length;
        const userText = activeAttendingUsers.length > 0 ? activeAttendingUsers.join(', ') : '없음';
        const isOnVacation = isStaffOnVacationOnDate(sName, currentDateStr);

        const staffDisplay = isOnVacation
          ? `<span class="text-slate-400 font-normal line-through me-1">/ ${sName}</span><span class="bg-rose-500 text-white font-black text-xs px-2 py-0.5 rounded-md shadow-2xs">휴</span>`
          : `<span class="text-slate-500 font-normal text-sm sm:text-base">/ ${sName}</span>`;

        assignedGroupsHtml += `
          <div class="text-base bg-white p-1.5 sm:p-2 rounded-xl border border-slate-200/90 mb-1 flex items-center gap-2 shadow-2xs">
            <i class="fa-regular fa-square text-blue-500 font-bold text-xs"></i>
            <div class="flex-1 truncate">
              <strong class="font-black text-slate-900 text-base sm:text-lg">${userText}</strong> 
              ${staffDisplay}
            </div>
          </div>
        `;
      });

      // 2. 다른 그룹에서 이탈하거나 추가이용으로 개별 배정된 이용인 렌더링
      const standaloneUsers = (group.customUserNames || []).filter(uName => {
        if (groupDisplayedUsersSet.has(uName)) return false;

        const uObj = users.find(x => x.name === uName);
        if (!uObj || uObj.status === '종료') return false;
        
        return !(group.matchedStaffNames || []).some(sName => {
          const isSeparated = (group.separatedStaffNames || []).includes(sName);
          const st = staff.find(x => x.name === sName);
          const raw = st ? getStaffMatchedUsersForMonth(st, currentYM) : [];
          return raw.includes(uName) && (!isSeparated || (group.customUserNames || []).includes(uName));
        });
      });

      if (standaloneUsers.length > 0) {
        groupUsersCount += standaloneUsers.length;
        standaloneUsers.forEach(uName => {
          const uObj = users.find(x => x.name === uName);
          const isExtra = uObj && !isUserAttendingSlot(uObj, dayName, slot.key, currentDateStr);
          assignedGroupsHtml += `
            <div class="text-base bg-white p-1.5 sm:p-2 rounded-xl border ${isExtra ? 'border-indigo-300' : 'border-amber-200/90'} mb-1 flex items-center gap-2 shadow-2xs">
              <i class="fa-regular fa-square-check ${isExtra ? 'text-indigo-600' : 'text-amber-500'} font-bold text-xs"></i>
              <div class="flex-1 truncate">
                <strong class="font-black text-slate-900 text-base sm:text-lg">${uName}</strong> 
                <span class="${isExtra ? 'text-indigo-600' : 'text-amber-600'} font-bold text-xs sm:text-sm ml-1">${isExtra ? '(추가이용)' : '(개별배정)'}</span>
              </div>
            </div>
          `;
        });
      }

      const groupTotalSum = groupUsersCount + activeGroupStaffCount;

      let cardBgClass = "bg-slate-50 border-slate-200";
      let locBadgeClass = "bg-slate-200 text-slate-700";
      const locType = group.locType || '내부';
      if (locType === '외부') {
        cardBgClass = "bg-emerald-50/80 border-emerald-300";
        locBadgeClass = "bg-emerald-200/80 text-emerald-900";
      } else if (locType === '협력') {
        cardBgClass = "bg-rose-50/80 border-rose-300";
        locBadgeClass = "bg-rose-200/80 text-rose-900";
      }

      const paidBadgeText = group.isPaid ? ' <span class="text-amber-600 font-extrabold text-xs sm:text-sm ml-1">(비용발생)</span>' : '';
      
      const displayProgName = group.name 
        ? `<span class="text-slate-900">${group.name}</span>${paidBadgeText}` 
        : `<span class="text-slate-400 font-bold">(프로그램명 미입력)</span>${paidBadgeText}`;

      const planGroup = planDaySnapshot?.slots?.[slotIdx]?.groups?.[gIdx] || null;
      const changedFromPlan = planDaySnapshot && isGroupDifferentFromPlan(group, planGroup);
      const changedBadgeHtml = changedFromPlan
        ? `<span class="bg-amber-500 text-white text-[10px] font-black px-2 py-0.5 rounded-full shadow-2xs" title="확정계획: ${planGroup?.name || '미입력'} (${planGroup?.locType || '내부'})${group.changeReason ? ` / 사유: ${group.changeReason}` : ''}">계획변경</span>`
        : '';

      const groupLabelBg = isSubSlot ? 'bg-slate-500' : (programEditMode === 'plan' ? 'bg-indigo-600' : 'bg-blue-600');
      const cardMinH = isSubSlot ? 'min-h-[150px]' : 'min-h-[210px]';
      const effectiveCardBg = (isSubSlot && locType === '내부')
        ? 'bg-white/90 border-slate-200'
        : cardBgClass;

      html += `
        <div class="${effectiveCardBg} border rounded-2xl ${isSubSlot ? 'p-3 sm:p-4' : 'p-4 sm:p-5'} flex flex-col justify-between ${cardMinH} transition-all">
          <div>
            <div class="flex justify-between items-center mb-2 gap-1.5 flex-wrap">
              <div class="flex items-center gap-1.5 flex-wrap">
                <span class="${groupLabelBg} text-white ${isSubSlot ? 'text-xs' : 'text-sm'} font-black px-2.5 py-0.5 rounded-lg shadow-2xs">그룹 ${group.id}</span>
                <span class="text-xs sm:text-sm font-extrabold text-slate-800 bg-white/90 border border-slate-200 px-2 py-0.5 rounded-md">
                  ${groupUsersCount}/${activeGroupStaffCount} (${groupTotalSum}명)
                </span>
                ${changedBadgeHtml}
              </div>
              <button onclick="openEditGroupModal(${slotIdx}, ${gIdx})" class="px-3 py-1 bg-white border border-slate-200 text-slate-700 text-xs sm:text-sm font-bold rounded-lg shadow-2xs hover:bg-slate-100 flex-shrink-0">수정</button>
            </div>

            <h4 class="font-black ${isSubSlot ? 'text-base sm:text-lg' : 'text-lg sm:text-xl'} mb-1.5 truncate">${displayProgName}</h4>
            
            <div class="flex items-center gap-2 mb-2.5">
              <span class="${isSubSlot ? 'text-sm sm:text-base' : 'text-base sm:text-lg'} text-slate-700 font-bold truncate"><i class="fa-solid fa-location-dot text-rose-500"></i> ${group.loc || '장소미정'}</span>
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


// =========================================================================
// [SECTION 4] 그룹 프로그램 수정 모달 & 팀 분리/배정 컨트롤러 (4-9 ~ 4-15) ⭐
// =========================================================================

// 📌 4-9. 특정 그룹의 프로그램 내용 및 담당 종사자 배정 수정 모달창 열기
function openEditGroupModal(slotIdx, gIdx) {
  editingSlotIdx = slotIdx;
  editingGroupIdx = gIdx;

  initScheduleForWeek(currentWeekOffset);
  const weekInfo = getWeekInfo(currentWeekOffset);
  const currentDateStr = weekInfo.dayFullDates[currentDayIdx];
  const dayData = getEditableDayData(currentDateStr, currentWeekOffset, currentDayIdx);
  const group = dayData?.slots?.[slotIdx]?.groups?.[gIdx];

  if (!group) return alert("프로그램 정보를 찾을 수 없습니다.");

  const modeLabel = programEditMode === 'plan' ? ' [확정계획 수정]' : '';
  const slotObj = TIME_SLOTS[slotIdx];
  const isFixedTransport = (slotObj.key === '등원' && gIdx === 0);
  document.getElementById('modalSlotTitle').innerText = `${slotObj.shortName} 그룹 ${group.id} ${isFixedTransport ? '송영 설정 (고정)' : '프로그램 수정'}${modeLabel}`;
  
  const isPaid = !isFixedTransport && !!group.isPaid;
  const radios = document.getElementsByName('modalIsPaidRadio');
  radios.forEach(r => {
    r.checked = isPaid ? (r.value === 'paid') : (r.value === 'free');
    r.disabled = isFixedTransport;
  });

  toggleModalProgInputType();

  const progNameInp = document.getElementById('modalProgName');
  if (isPaid) {
    renderPaidProgramMasterSelectOptions(group.name || '');
    if (progNameInp) progNameInp.readOnly = false;
  } else if (progNameInp) {
    progNameInp.value = isFixedTransport ? '송영' : (group.name || '');
    progNameInp.readOnly = isFixedTransport;
  }

  document.getElementById('modalProgLoc').value = group.loc || '';
  
  const locTypeBox = document.getElementById('modalLocTypeBox');
  if (locTypeBox) {
    if (isFixedTransport) locTypeBox.classList.add('hidden');
    else locTypeBox.classList.remove('hidden');
  }

  const locRadios = document.getElementsByName('modalLocType');
  locRadios.forEach(r => r.checked = (r.value === (group.locType || '내부')));

  tempGroupStaffNames = [...(group.matchedStaffNames || [])];
  tempGroupUserNames = [...(group.customUserNames || [])];
  tempSeparatedStaffNames = [...(group.separatedStaffNames || [])];

  renderModalMatchingGroups();
  document.getElementById('editModal').classList.remove('hidden');
}

// 📌 4-10. 무료/유료 라디오 선택에 따른 프로그램명 입력창 UI 전환
function toggleModalProgInputType() {
  const isPaid = document.querySelector('input[name="modalIsPaidRadio"]:checked')?.value === 'paid';
  const freeBox = document.getElementById('modalProgFreeBox');
  const paidBox = document.getElementById('modalProgPaidBox');

  if (isPaid) {
    if (freeBox) freeBox.classList.add('hidden');
    if (paidBox) paidBox.classList.remove('hidden');
    const currentSelectedVal = document.getElementById('modalProgSelect')?.value || '';
    renderPaidProgramMasterSelectOptions(currentSelectedVal);
  } else {
    if (paidBox) paidBox.classList.add('hidden');
    if (freeBox) freeBox.classList.remove('hidden');
  }
}

// 📌 4-11. 유료 프로그램 선택 드롭다운 (해당 월 '이용중' 프로그램만 필터링 노출 - 가나다순 정렬)
function renderPaidProgramMasterSelectOptions(selectedName = '') {
  const selectEl = document.getElementById('modalProgSelect');
  if (!selectEl) return;

  if (typeof paidProgramMasterList === 'undefined' || paidProgramMasterList.length === 0) {
    selectEl.innerHTML = `<option value="">등록된 유료 프로그램이 없습니다.</option>`;
    return;
  }

  const weekInfo = getWeekInfo(currentWeekOffset);
  const currentDateStr = weekInfo.dayFullDates[currentDayIdx];
  const currentYM = currentDateStr.substring(0, 7);
  const [y, m] = currentYM.split('-').map(Number);

  const activeMasterList = paidProgramMasterList.filter(p => {
    if (typeof getPaidProgramStatusForMonth === 'function') {
      return getPaidProgramStatusForMonth(p.name, y, m) === '이용중';
    }
    return true;
  });

  if (activeMasterList.length === 0) {
    selectEl.innerHTML = `<option value="">(${y}년 ${m}월 이용 중인 유료 프로그램 없음)</option>`;
    return;
  }

  const sortedMasterList = [...activeMasterList].sort((a, b) => {
    return (a.name || '').localeCompare(b.name || '', 'ko-KR');
  });

  selectEl.innerHTML = '<option value="">-- 유료프로그램 선택 --</option>' + sortedMasterList.map(p => {
    const isSel = p.name === selectedName ? 'selected' : '';
    return `<option value="${p.name}" ${isSel}>${p.name}</option>`;
  }).join('');
}

// 📌 4-12. 그룹 프로그램 수정 모달창 닫기
function closeModal() { document.getElementById('editModal').classList.add('hidden'); }

// 📌 4-13. 그룹 수정 모달 내부 매칭 그룹 렌더링
function renderModalMatchingGroups() {
  const container = document.getElementById('modalMatchingGroupsContainer');
  const dayName = DAY_NAMES[currentDayIdx];
  const slotObj = TIME_SLOTS[editingSlotIdx];
  const slotKey = slotObj.key;
  const weekInfo = getWeekInfo(currentWeekOffset);
  const currentDateStr = weekInfo.dayFullDates[currentDayIdx];
  const currentYM = currentDateStr.substring(0, 7);
  const dayData = getEditableDayData(currentDateStr, currentWeekOffset, currentDayIdx);
  const currentSlotGroups = dayData?.slots?.[editingSlotIdx]?.groups || [];

  // 비프로그램(등원/하원): 제공인력 매칭 없이 이용인만 개별 선택
  if (slotKey === '등원' || slotKey === '하원') {
    const activeUsersToday = getActiveUsersOnDate(currentDateStr);
    const attendingUsersToday = activeUsersToday.filter(u => isUserAttendingSlot(u, dayName, slotKey, currentDateStr));
    const transportUsers = slotKey === '등원' ? attendingUsersToday.filter(u => isUserTransportEnabled(u)) : [];
    const transportSet = new Set(transportUsers.map(u => u.name));

    if (slotKey === '등원' && editingGroupIdx === 0) {
      const movedOutSet = new Set();
      currentSlotGroups.forEach((g, idx) => {
        if (idx === 0) return;
        (g.customUserNames || []).forEach(uName => movedOutSet.add(uName));
      });
      const currentTransportUsers = transportUsers.filter(u => !movedOutSet.has(u.name));
      const movedOutUsers = transportUsers.filter(u => movedOutSet.has(u.name));

      container.innerHTML = `
        <div class="p-3 bg-sky-50 border border-sky-200 rounded-xl space-y-2">
          <div class="text-xs font-black text-sky-900">
            <i class="fa-solid fa-van-shuttle text-sky-600"></i> 09~10시 그룹 A는 기본 '송영' 그룹입니다.
          </div>
          <p class="text-[11px] font-bold text-sky-700">송영 이용 체크된 당일 이용인이 기본 배치되며, 다른 그룹(B~D)에서 체크하면 해당 날짜만 그 그룹으로 이동됩니다.</p>
          <div class="flex flex-wrap gap-1.5 pt-1">
            ${currentTransportUsers.length > 0
              ? currentTransportUsers.map(u => `<span class="px-2.5 py-1 bg-white border border-sky-200 rounded-lg text-xs font-black text-sky-900">${u.name}</span>`).join('')
              : '<span class="text-xs font-bold text-slate-400">당일 송영 이용인이 없습니다.</span>'}
          </div>
          ${movedOutUsers.length > 0 ? `<div class="text-[11px] font-bold text-amber-700 pt-1">타 그룹 이동: ${movedOutUsers.map(u => u.name).join(', ')}</div>` : ''}
        </div>
      `;
      return;
    }

    const takenByOtherGroup = {};
    currentSlotGroups.forEach((g, idx) => {
      if (idx === editingGroupIdx) return;
      if (slotKey === '등원' && idx === 0) return;
      (g.customUserNames || []).forEach(uName => { takenByOtherGroup[uName] = `그룹 ${g.id}`; });
    });

    const targetUsers = attendingUsersToday;
    if (targetUsers.length === 0) {
      container.innerHTML = `<div class="text-center py-4 text-xs sm:text-sm font-bold text-slate-400">배치 가능한 이용인이 없습니다.${slotKey === '하원' ? '<br><span class="text-[11px] font-normal">(12~18시 이용인 또는 해당 월 기준시간이 8시간 초과인 이용인만 표시됩니다)</span>' : ''}</div>`;
      return;
    }

    container.innerHTML = `
      ${slotKey === '하원' ? `<div class="text-[11px] font-black text-slate-500 mb-2">12~18시 이용인 및 해당 월 기준시간이 8시간 초과(예외 등록)인 이용인만 표시됩니다.</div>` : ''}
      <div class="grid grid-cols-2 sm:grid-cols-3 gap-2">
        ${targetUsers.map(u => {
          const otherGrp = takenByOtherGroup[u.name] || '';
          const isDisabled = !!otherGrp;
          const isChecked = tempGroupUserNames.includes(u.name);
          let extraTag = '';
          if (slotKey === '하원' && u.hoursType === '09~17' && typeof getUserMonthlyStdHoursInfo === 'function') {
            const stdInfo = getUserMonthlyStdHoursInfo(u, currentYM);
            const dayStd = Number(stdInfo?.dailyMap?.[dayName] ?? stdInfo?.baseDaily ?? 8);
            if (dayStd > 8) extraTag = ` (${dayStd}h)`;
          } else if (slotKey === '등원' && transportSet.has(u.name) && !otherGrp) {
            extraTag = ' (송영)';
          }
          const hint = otherGrp ? `(${otherGrp})` : extraTag;
          return `
            <label class="flex items-center gap-2 p-2 rounded-xl border text-xs sm:text-sm font-bold ${isDisabled ? 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed' : (isChecked ? 'bg-blue-50 border-blue-300 text-slate-900 cursor-pointer' : 'bg-white border-slate-200 text-slate-800 cursor-pointer hover:border-blue-300')}">
              <input type="checkbox" onchange="toggleModalIndividualUser('${u.name}')" ${isChecked ? 'checked' : ''} ${isDisabled ? 'disabled' : ''} class="w-4 h-4 accent-blue-600">
              <span class="truncate font-black">${u.name}</span>
              ${hint ? `<span class="text-[10px] font-bold ${extraTag === ' (송영)' ? 'text-sky-600' : ''} shrink-0">${hint}</span>` : ''}
            </label>
          `;
        }).join('')}
      </div>
    `;
    return;
  }

  const takenStaffByOtherGroups = new Set();
  const takenUsersByOtherGroups = new Set();

  currentSlotGroups.forEach((g, idx) => {
    if (idx !== editingGroupIdx) {
      (g.matchedStaffNames || []).forEach(sName => takenStaffByOtherGroups.add(sName));
      (g.customUserNames || []).forEach(uName => takenUsersByOtherGroups.add(uName));
    }
  });

  const activeStaff = staff.filter(s => s.role !== '전담인력' && (!s.resignDate || s.resignDate > currentDateStr));

  if (activeStaff.length === 0) {
    container.innerHTML = `<div class="text-center py-4 text-xs sm:text-sm font-bold text-slate-400">등록된 제공인력이 없습니다.</div>`;
    return;
  }

  let html = activeStaff.map(s => {
    const isSeparated = tempSeparatedStaffNames.includes(s.name);
    const isChecked = tempGroupStaffNames.includes(s.name);
    const isDisabled = takenStaffByOtherGroups.has(s.name);
    const isOnLeave = isStaffOnVacationOnDate(s.name, currentDateStr);

    const attendingUsers = getStaffMatchedUsersForMonth(s, currentYM).filter(uName => {
      const uObj = users.find(x => x.name === uName);
      return uObj && isUserAttendingSlot(uObj, dayName, slotKey, currentDateStr);
    });

    const usersText = attendingUsers.length > 0 ? attendingUsers.join(', ') : '없음';

    if (isSeparated) {
      return `
        <div class="p-3 rounded-xl border border-amber-300 bg-amber-50/40 space-y-2.5 transition-all">
          <div class="flex items-center justify-between border-b border-amber-200/60 pb-1.5">
            <span class="text-xs font-black text-amber-700 bg-amber-100 px-2 py-0.5 rounded-md flex items-center gap-1">
              <i class="fa-solid fa-arrows-split-up-and-left"></i> 팀 분리됨 (${s.name} 팀)
            </span>
            <button type="button" onclick="toggleTeamSeparation('${s.name}')" class="text-xs font-bold text-slate-600 hover:text-slate-900 bg-white border border-slate-200 px-2.5 py-0.5 rounded-lg shadow-2xs">
              <i class="fa-solid fa-link"></i> 다시 합치기
            </button>
          </div>

          <div class="pl-1 space-y-2">
            <label class="flex items-center gap-2 cursor-pointer text-xs sm:text-sm font-bold">
              <input type="checkbox" onchange="toggleModalMatchingGroup('${s.name}')" ${isChecked ? 'checked' : ''} ${isDisabled ? 'disabled' : ''} class="w-4 h-4 accent-blue-600">
              <span class="${isOnLeave ? 'text-slate-400 line-through font-normal' : 'text-slate-700 font-bold'}">[제공인력] ${s.name}</span>
              ${isOnLeave ? '<span class="text-[10px] font-black text-white bg-rose-500 px-1.5 py-0.2 rounded">휴</span>' : ''}
            </label>

            ${attendingUsers.map(uName => {
              const isUserChecked = tempGroupUserNames.includes(uName);
              const isUserDisabled = takenUsersByOtherGroups.has(uName);
              return `
                <label class="flex items-center gap-2 ${isUserDisabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'} text-xs sm:text-sm pl-4">
                  <input type="checkbox" onchange="toggleModalIndividualUser('${uName}')" ${isUserChecked ? 'checked' : ''} ${isUserDisabled ? 'disabled' : ''} class="w-3.5 h-3.5 accent-emerald-600">
                  <span class="text-slate-900 font-black">[이용인] ${uName}</span>
                  ${isUserDisabled ? '<span class="text-[10px] text-slate-400 font-bold">(다른 그룹 선택됨)</span>' : ''}
                </label>
              `;
            }).join('')}
          </div>
        </div>
      `;
    }

    let itemBgClass = "bg-white border-slate-200 hover:border-blue-300";
    if (isDisabled) {
      itemBgClass = "bg-slate-200/60 border-slate-300 opacity-60 cursor-not-allowed";
    } else if (isOnLeave) {
      itemBgClass = isChecked ? "bg-rose-50/70 border-rose-300" : "bg-slate-50 border-slate-200";
    } else if (isChecked) {
      itemBgClass = "bg-blue-50/70 border-blue-300 shadow-2xs";
    }

    return `
      <div class="flex items-center justify-between p-3 rounded-xl border ${itemBgClass} transition-all gap-2">
        <label class="flex items-center gap-3 flex-1 ${isDisabled ? '' : 'cursor-pointer'} overflow-hidden">
          <input type="checkbox" onchange="toggleModalMatchingGroup('${s.name}')" ${isChecked ? 'checked' : ''} ${isDisabled ? 'disabled' : ''} class="w-4 h-4 accent-blue-600 flex-shrink-0">
          <div class="flex-1 flex items-center justify-between text-xs sm:text-sm overflow-hidden">
            <div class="truncate">
              <strong class="font-black text-slate-900 text-base sm:text-lg">${usersText}</strong>
              <span class="${isOnLeave ? 'text-slate-400 line-through font-normal' : 'text-slate-500 font-bold'}"> / ${s.name}</span>
            </div>
            ${isOnLeave ? '<span class="text-xs font-black text-white bg-rose-500 px-2 py-0.5 rounded shadow-2xs ml-1 flex-shrink-0">휴</span>' : ''}
          </div>
        </label>
        
        <button type="button" onclick="toggleTeamSeparation('${s.name}')" ${isDisabled ? 'disabled' : ''} class="px-2.5 py-1 bg-white border border-slate-200 hover:bg-slate-100 text-slate-600 text-xs font-bold rounded-lg shadow-2xs flex-shrink-0">
          <i class="fa-solid fa-scissors text-amber-500"></i> 분리
        </button>
      </div>
    `;
  }).join('');

  const unassignedSeparatedUsers = [];
  currentSlotGroups.forEach((g, gIdx) => {
    if (gIdx !== editingGroupIdx) {
      (g.separatedStaffNames || []).forEach(sName => {
        const st = staff.find(x => x.name === sName);
        const matchedUsers = st ? getStaffMatchedUsersForMonth(st, currentYM) : [];
        matchedUsers.forEach(uName => {
          const uObj = users.find(x => x.name === uName);
          if (uObj && isUserAttendingSlot(uObj, dayName, slotKey, currentDateStr)) {
            if (!(g.customUserNames || []).includes(uName) && !takenUsersByOtherGroups.has(uName)) {
              if (!unassignedSeparatedUsers.includes(uName)) unassignedSeparatedUsers.push(uName);
            }
          }
        });
      });
    }
  });

  if (unassignedSeparatedUsers.length > 0) {
    html += `
      <div class="mt-3 p-3 bg-amber-50/60 rounded-xl border border-amber-200 space-y-2">
        <div class="text-xs font-black text-amber-800 border-b border-amber-200 pb-1">
          <i class="fa-solid fa-user-plus text-amber-600"></i> 타 팀 분리된 이탈 이용인 (개별 배정 선택)
        </div>
        <div class="grid grid-cols-2 gap-2">
          ${unassignedSeparatedUsers.map(uName => {
            const isUserChecked = tempGroupUserNames.includes(uName);
            return `
              <label class="flex items-center gap-2 cursor-pointer text-xs sm:text-sm bg-white p-2 rounded-lg border border-amber-200">
                <input type="checkbox" onchange="toggleModalIndividualUser('${uName}')" ${isUserChecked ? 'checked' : ''} class="w-3.5 h-3.5 accent-amber-600">
                <span class="text-slate-900 font-black">${uName}</span>
              </label>
            `;
          }).join('')}
        </div>
      </div>
    `;
  }

  // 추가이용 개별 배정 (기본 시간유형 외의 이용인도 실제 일정에서 선택 가능 — 예: 오명준 월/수/금 4h→8h)
  if (programEditMode === 'actual') {
    const extraCandidateUsers = getActiveUsersOnDate(currentDateStr).filter(u => {
      if (isUserAttendingSlot(u, dayName, slotKey, currentDateStr)) return false;
      if (takenUsersByOtherGroups.has(u.name)) return false;
      return true;
    });
    if (extraCandidateUsers.length > 0) {
      html += `
        <div class="mt-3 p-3 bg-indigo-50/60 rounded-xl border border-indigo-200 space-y-2">
          <div class="text-xs font-black text-indigo-900 border-b border-indigo-200 pb-1">
            <i class="fa-solid fa-clock-rotate-left text-indigo-600"></i> 추가이용 이용인 배정 (기본 시간표 외 참여)
          </div>
          <div class="grid grid-cols-2 sm:grid-cols-3 gap-2">
            ${extraCandidateUsers.map(u => {
              const isUserChecked = tempGroupUserNames.includes(u.name);
              return `
                <label class="flex items-center gap-2 cursor-pointer text-xs sm:text-sm bg-white p-2 rounded-lg border ${isUserChecked ? 'border-indigo-400 bg-indigo-50/50' : 'border-indigo-200'}">
                  <input type="checkbox" onchange="toggleModalIndividualUser('${u.name}')" ${isUserChecked ? 'checked' : ''} class="w-3.5 h-3.5 accent-indigo-600">
                  <span class="text-slate-900 font-black truncate">${u.name}</span>
                </label>
              `;
            }).join('')}
          </div>
        </div>
      `;
    }
  }

  container.innerHTML = html;
}

// 📌 4-14. 팀 분리 / 다시 합치기 토글
function toggleTeamSeparation(sName) {
  const dayName = DAY_NAMES[currentDayIdx];
  const slotKey = TIME_SLOTS[editingSlotIdx].key;
  const weekInfo = getWeekInfo(currentWeekOffset);
  const currentDateStr = weekInfo.dayFullDates[currentDayIdx];
  const currentYM = currentDateStr.substring(0, 7);

  const st = staff.find(x => x.name === sName);
  const matchedUsers = st ? getStaffMatchedUsersForMonth(st, currentYM).filter(uName => {
    const uObj = users.find(x => x.name === uName);
    return uObj && isUserAttendingSlot(uObj, dayName, slotKey, currentDateStr);
  }) : [];

  if (tempSeparatedStaffNames.includes(sName)) {
    tempSeparatedStaffNames = tempSeparatedStaffNames.filter(n => n !== sName);
    tempGroupUserNames = tempGroupUserNames.filter(u => !matchedUsers.includes(u));

    const currentSlotGroups = weeklySchedules[currentWeekOffset]?.[currentDayIdx]?.slots?.[editingSlotIdx]?.groups || [];
    currentSlotGroups.forEach(g => {
      if (g.customUserNames && g.customUserNames.length > 0) {
        g.customUserNames = g.customUserNames.filter(u => !matchedUsers.includes(u));
      }
    });

  } else {
    tempSeparatedStaffNames.push(sName);
    if (tempGroupStaffNames.includes(sName)) {
      matchedUsers.forEach(u => {
        if (!tempGroupUserNames.includes(u)) tempGroupUserNames.push(u);
      });
    }
  }
  renderModalMatchingGroups();
}

// 📌 모달 내 제공인력 배정 체크박스 토글
function toggleModalMatchingGroup(sName) {
  if (tempGroupStaffNames.includes(sName)) {
    tempGroupStaffNames = tempGroupStaffNames.filter(n => n !== sName);
  } else {
    tempGroupStaffNames.push(sName);
  }
  renderModalMatchingGroups();
}

// 📌 개별 이용인 체크박스 토글
function toggleModalIndividualUser(uName) {
  if (tempGroupUserNames.includes(uName)) {
    tempGroupUserNames = tempGroupUserNames.filter(n => n !== uName);
  } else {
    tempGroupUserNames.push(uName);
  }
}

// 📌 실제 일정 변경 사유 입력 모달 헬퍼
let progChangeReasonResolve = null;

function applyProgChangeReasonPreset(text) {
  const inp = document.getElementById('progChangeReasonInput');
  if (!inp) return;
  inp.value = text;
  inp.focus();
}

function promptProgramChangeReason(summaryText, defaultReason = '') {
  return new Promise((resolve) => {
    const modal = document.getElementById('programChangeReasonModal');
    const sumEl = document.getElementById('progChangeReasonSummary');
    const inp = document.getElementById('progChangeReasonInput');
    if (!modal || !inp) {
      const r = prompt(`일정을 변경하시겠습니까?\n${summaryText}\n\n변경 사유:`, defaultReason);
      resolve(r === null ? { ok: false, reason: '' } : { ok: true, reason: r.trim() });
      return;
    }
    progChangeReasonResolve = resolve;
    if (sumEl) sumEl.innerText = summaryText;
    inp.value = defaultReason || '';
    modal.classList.remove('hidden');
    setTimeout(() => inp.focus(), 50);
  });
}

function closeProgramChangeReasonModal(confirmed) {
  const modal = document.getElementById('programChangeReasonModal');
  const inp = document.getElementById('progChangeReasonInput');
  if (modal) modal.classList.add('hidden');
  if (progChangeReasonResolve) {
    const reason = (inp?.value || '').trim();
    const res = progChangeReasonResolve;
    progChangeReasonResolve = null;
    res({ ok: !!confirmed, reason });
  }
}

// 📌 4-15. 수정된 그룹 프로그램 정보 및 배정 데이터 저장
async function saveGroupModal() {
  if (editingSlotIdx === null || editingGroupIdx === null) return;

  if (programEditMode === 'plan') {
    const ok = typeof showCustomConfirm === 'function'
      ? await showCustomConfirm('확정계획을 수정하시겠습니까?')
      : confirm('확정계획을 수정하시겠습니까?');
    if (!ok) return;
  }

  const weekInfo = getWeekInfo(currentWeekOffset);
  const currentDateStr = weekInfo.dayFullDates[currentDayIdx];
  const currentYM = currentDateStr.substring(0, 7);
  const dayData = getEditableDayData(currentDateStr, currentWeekOffset, currentDayIdx);
  const group = dayData?.slots?.[editingSlotIdx]?.groups?.[editingGroupIdx];
  if (!group) return;

  const slotObj = TIME_SLOTS[editingSlotIdx];
  const isFixedTransport = (slotObj.key === '등원' && editingGroupIdx === 0);

  const isPaid = !isFixedTransport && document.querySelector('input[name="modalIsPaidRadio"]:checked')?.value === 'paid';
  const nextName = isFixedTransport
    ? '송영'
    : (isPaid ? (document.getElementById('modalProgSelect')?.value || '') : document.getElementById('modalProgName').value.trim());
  const nextLoc = document.getElementById('modalProgLoc').value.trim();
  const nextLocType = isFixedTransport ? '송영' : (document.querySelector('input[name="modalLocType"]:checked')?.value || '내부');

  // 확정 계획이 있는 상태에서 실제 일정을 변경할 때 확인 및 변경 사유 입력
  let nextChangeReason = group.changeReason || '';
  if (programEditMode === 'actual' && !isFixedTransport) {
    const planDay = getLockedPlanDay(currentDateStr);
    const planGroup = planDay?.slots?.[editingSlotIdx]?.groups?.[editingGroupIdx] || null;
    if (planGroup) {
      const pName = (planGroup.name || '').trim();
      const pLoc = planGroup.locType || '내부';
      if (nextName !== pName || nextLocType !== pLoc) {
        const summary = `${currentDateStr.slice(5)} ${slotObj.shortName} 그룹 ${group.id}: ${pName || '미입력'}(${pLoc}) → ${nextName || '미입력'}(${nextLocType})`;
        const result = await promptProgramChangeReason(summary, nextChangeReason);
        if (!result.ok) return;
        nextChangeReason = result.reason;
      } else {
        nextChangeReason = '';
      }
    }
  }

  group.name = nextName;
  group.isPaid = isPaid;
  group.loc = nextLoc;
  group.locType = nextLocType;
  if (nextChangeReason) group.changeReason = nextChangeReason;
  else delete group.changeReason;

  if (slotObj.key === '등원' || slotObj.key === '하원') {
    group.matchedStaffNames = [];
    group.separatedStaffNames = [];
    group.customUserNames = isFixedTransport ? [] : [...tempGroupUserNames];
    saveAll();
    closeModal();
    renderProgramSchedule();
    renderCostSection();
    return;
  }
  
  group.matchedStaffNames = [...tempGroupStaffNames];
  group.separatedStaffNames = [...tempSeparatedStaffNames];

  const cleanCustomUsers = tempGroupUserNames.filter(uName => {
    const isCoveredByNormalTeam = tempGroupStaffNames.some(sName => {
      if (tempSeparatedStaffNames.includes(sName)) return false;
      const st = staff.find(x => x.name === sName);
      const raw = st ? getStaffMatchedUsersForMonth(st, currentYM) : [];
      return raw.includes(uName);
    });
    return !isCoveredByNormalTeam;
  });

  group.customUserNames = cleanCustomUsers;

  saveAll();
  closeModal();
  renderProgramSchedule();
  renderCostSection();
}


// =========================================================================
// [SECTION 5] 주차 복사 & 이용인/제공인력 월간 시간표 모달 (4-16 ~ 4-23)
// =========================================================================

// 📌 4-16. 주차 선택 복사 모달 열기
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
    
    if (offset === -1) option.selected = true;
    selectEl.appendChild(option);
  });

  const modal = document.getElementById('copyWeekModal');
  if (modal) modal.classList.remove('hidden');
}

// 📌 4-17. 주차 선택 복사 모달 닫기
function closeCopyWeekModal() {
  const modal = document.getElementById('copyWeekModal');
  if (modal) modal.classList.add('hidden');
}

// 📌 4-18. 선택한 주차의 시간표를 현재 주차로 복사 실행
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

// 📌 4-19. 월간 시간표 모달 전역 상태 변수
let ttYear = costYear || new Date().getFullYear();
let ttMonth = costMonth || (new Date().getMonth() + 1);
let ttMode = 'user'; // 'user' | 'staff'

// 📌 4-19-B. 해당 연/월에 이용 중인 이용인 & 근무 중인 제공인력 드롭다운 옵션 갱신 헬퍼
function populateTimetableSelectOptions(preserveUser = '', preserveStaff = '') {
  const userSelect = document.getElementById('ttUserSelect');
  const staffSelect = document.getElementById('ttStaffSelect');
  if (!userSelect) return;

  const monthFirstDate = new Date(ttYear, ttMonth - 1, 1);
  const monthLastDate = new Date(ttYear, ttMonth, 0, 23, 59, 59);
  const monthFirstStr = `${ttYear}-${String(ttMonth).padStart(2, '0')}-01`;

  // 1. 해당 월에 실제 이용 중인 이용인만 필터링 (시작일, 종료일, 휴원 기간 반영)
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
  });

  // 가나다순 정렬 후 이용인 이름만 표시 (제공인력 괄호 제거)
  const sortedUsers = [...activeUsersInMonth].sort((a, b) => (a.name || '').localeCompare(b.name || '', 'ko-KR'));

  userSelect.innerHTML = `<option value="">-- 이용인 선택 --</option>` + sortedUsers.map(u => {
    return `<option value="${u.name}">${u.name}</option>`;
  }).join('');

  // 2. 해당 월에 근무 중인 제공인력 필터링
  if (staffSelect) {
    const activeStaffInMonth = staff.filter(s => {
      if (s.role === '전담인력') return false;
      if (!s.resignDate) return true;
      return s.resignDate >= monthFirstStr;
    });

    const sortedStaff = [...activeStaffInMonth].sort((a, b) => (a.name || '').localeCompare(b.name || '', 'ko-KR'));

    staffSelect.innerHTML = `<option value="">-- 제공인력 선택 --</option>` + sortedStaff.map(s => {
      return `<option value="${s.name}">${s.name}</option>`;
    }).join('');
  }

  // 기존 선택 상태 복원 또는 첫 번째 이용인 자동 선택
  if (ttMode === 'staff' && staffSelect) {
    if (preserveStaff && Array.from(staffSelect.options).some(o => o.value === preserveStaff)) {
      staffSelect.value = preserveStaff;
    } else if (staffSelect.options.length > 1) {
      staffSelect.selectedIndex = 1;
    }
    userSelect.value = '';
  } else {
    ttMode = 'user';
    if (preserveUser && Array.from(userSelect.options).some(o => o.value === preserveUser)) {
      userSelect.value = preserveUser;
    } else if (userSelect.options.length > 1) {
      userSelect.selectedIndex = 1;
    }
    if (staffSelect) staffSelect.value = '';
  }
}

// 📌 4-19-C. 이용인 드롭다운 변경 핸들러
function onTimetableUserChange() {
  const userSelect = document.getElementById('ttUserSelect');
  const staffSelect = document.getElementById('ttStaffSelect');
  if (userSelect && userSelect.value) {
    ttMode = 'user';
    if (staffSelect) staffSelect.value = '';
  }
  renderUserTimetableCalendar();
}

// 📌 4-19-D. 제공인력 드롭다운 변경 핸들러
function onTimetableStaffChange() {
  const userSelect = document.getElementById('ttUserSelect');
  const staffSelect = document.getElementById('ttStaffSelect');
  if (staffSelect && staffSelect.value) {
    ttMode = 'staff';
    if (userSelect) userSelect.value = '';
  }
  renderUserTimetableCalendar();
}

// 📌 4-20. 이용인/제공인력 월간 달력형 시간표 모달창 열기
function openUserTimetableModal() {
  const userSelect = document.getElementById('ttUserSelect');
  if (!userSelect) return;

  if (users.length === 0 && staff.length === 0) {
    alert('등록된 이용인 및 제공인력이 없습니다.');
    return;
  }
  
  const now = new Date();
  ttYear = now.getFullYear();
  ttMonth = now.getMonth() + 1;
  ttMode = 'user';

  populateTimetableSelectOptions();

  document.getElementById('userTimetableModal').classList.remove('hidden');
  renderUserTimetableCalendar();
}

// 📌 4-21. 월간 시간표 달력 연월 변경
function changeTimetableMonth(delta) {
  ttMonth += delta;
  if (ttMonth < 1) {
    ttMonth = 12;
    ttYear--;
  } else if (ttMonth > 12) {
    ttMonth = 1;
    ttYear++;
  }

  const prevUser = document.getElementById('ttUserSelect')?.value || '';
  const prevStaff = document.getElementById('ttStaffSelect')?.value || '';

  populateTimetableSelectOptions(prevUser, prevStaff);
  renderUserTimetableCalendar();
}

// 📌 4-22. 이용인 또는 제공인력 기준 월간 달력형 시간표 렌더링
function renderUserTimetableCalendar() {
  const uName = document.getElementById('ttUserSelect')?.value || '';
  const sName = document.getElementById('ttStaffSelect')?.value || '';
  document.getElementById('ttMonthTitle').innerText = `${ttYear}년 ${ttMonth}월`;

  const gridContainer = document.getElementById('userTimetableCalendarGrid');
  if (!gridContainer) return;

  gridContainer.innerHTML = '';

  const targetName = ttMode === 'staff' ? sName : uName;
  if (!targetName) {
    gridContainer.innerHTML = `<div class="col-span-5 py-12 text-center text-sm font-bold text-slate-400">상단에서 이용인 또는 제공인력을 선택해 주세요.</div>`;
    return;
  }

  const uObj = ttMode === 'user' ? users.find(x => x.name === uName) : null;
  const sObj = ttMode === 'staff' ? staff.find(x => x.name === sName) : null;

  const firstDay = new Date(ttYear, ttMonth - 1, 1);
  const lastDay = new Date(ttYear, ttMonth, 0);
  const totalDays = lastDay.getDate();

  let firstDayOfWeek = firstDay.getDay();
  let emptyCells = 0;
  if (firstDayOfWeek >= 2 && firstDayOfWeek <= 5) {
    emptyCells = firstDayOfWeek - 1;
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
    const offNote = dayData?.offNote || '';

    // 이용인/제공인력별 상태 검증
    let isEndedOrResigned = false;
    let isOnLeaveOrVacation = false;
    let leaveBadgeLabel = '';
    let leaveBodyText = '';

    if (ttMode === 'user' && uObj) {
      if ((uObj.startDate && dateStr < uObj.startDate) || (uObj.endDate && dateStr > uObj.endDate)) {
        isEndedOrResigned = true;
      }
      const lStart = uObj.leaveStart || uObj.leaveInfo?.start;
      const lEnd = uObj.leaveEnd || uObj.leaveInfo?.end;
      if (lStart && lEnd && dateStr >= lStart && dateStr <= lEnd) {
        isOnLeaveOrVacation = true;
        leaveBadgeLabel = '휴원';
        leaveBodyText = '휴원 기간';
      } else if (uObj.status === '휴원' && !lStart) {
        isOnLeaveOrVacation = true;
        leaveBadgeLabel = '휴원';
        leaveBodyText = '휴원 기간';
      }
    } else if (ttMode === 'staff' && sObj) {
      if (sObj.resignDate && dateStr >= sObj.resignDate) {
        isEndedOrResigned = true;
      }
      if (isStaffOnVacationOnDate(sName, dateStr)) {
        isOnLeaveOrVacation = true;
        const vacLog = (vacationLogs || []).find(v => v.staffName === sName && (v.date === dateStr || (v.startDate && dateStr >= v.startDate && dateStr <= (v.endDate || v.startDate))));
        leaveBadgeLabel = vacLog?.type || '휴가';
        leaveBodyText = vacLog?.note ? `휴가 (${vacLog.note})` : '종사자 휴가';
      }
    }

    const slotProgNames = TIME_SLOTS.map(() => '');

    if (dayData && !isOff && !isEndedOrResigned && !isOnLeaveOrVacation) {
      const effectiveSlots = (dayData.slots && dayData.slots.length === 3)
        ? [createEmptyProgramSlot(), dayData.slots[0], createEmptyProgramSlot(), dayData.slots[1], dayData.slots[2], createEmptyProgramSlot()]
        : (dayData.slots || []);
      TIME_SLOTS.forEach((slot, sIdx) => {
        if (ttMode === 'user' && slot.isSub) {
          const subAssign = getSubSlotUserAssignment(dayData, sIdx, uObj, uName, dayName, dateStr);
          if (subAssign && subAssign.name) {
            slotProgNames[sIdx] = subAssign.name;
          }
          return;
        }
        const slotGroup = effectiveSlots[sIdx]?.groups || [];
        for (const g of slotGroup) {
          let matched = false;

          if (ttMode === 'user') {
            for (const stName of (g.matchedStaffNames || [])) {
              const isSeparated = (g.separatedStaffNames || []).includes(stName);
              if (isSeparated) continue;

              const st = staff.find(x => x.name === stName);
              const rawUsers = st ? getStaffMatchedUsersForMonth(st, `${ttYear}-${String(ttMonth).padStart(2, '0')}`) : [];
              const activeAttendingUsers = rawUsers.filter(u => {
                const xObj = users.find(x => x.name === u);
                return xObj ? isUserAttendingSlot(xObj, dayName, slot.key, dateStr) : false;
              });

              if (activeAttendingUsers.includes(uName)) {
                matched = true;
                break;
              }
            }

            if (!matched && (g.customUserNames || []).includes(uName)) {
              matched = true;
            }
          } else if (ttMode === 'staff') {
            if ((g.matchedStaffNames || []).includes(sName)) {
              matched = true;
            }
          }

          if (matched) {
            slotProgNames[sIdx] = g.name || '미정';
            break;
          }
        }
      });
    }

    const dayCard = document.createElement('div');
    
    if (isOff) {
      dayCard.className = "border rounded-xl p-2 min-h-[95px] sm:min-h-[115px] flex flex-col justify-between bg-rose-50/60 border-rose-200 shadow-2xs";
      dayCard.innerHTML = `
        <div class="flex justify-between items-center mb-1">
          <span class="font-black text-xs sm:text-sm text-rose-600">${day}일</span>
          <span class="text-[10px] font-extrabold text-rose-500 bg-rose-100 px-1.5 py-0.5 rounded truncate max-w-[60px]">${offNote || '휴무'}</span>
        </div>
        <div class="flex-1 flex items-center justify-center text-xs font-bold text-rose-400">수업 없음</div>
      `;
    } else if (isEndedOrResigned) {
      dayCard.className = "border rounded-xl p-2 min-h-[95px] sm:min-h-[115px] flex flex-col justify-between bg-slate-100/70 border-slate-200 shadow-2xs";
      dayCard.innerHTML = `
        <div class="flex justify-between items-center mb-1">
          <span class="font-black text-xs sm:text-sm text-slate-500">${day}일</span>
          <span class="text-[10px] font-extrabold text-rose-600 bg-rose-100 px-1.5 py-0.5 rounded truncate">${ttMode === 'staff' ? '퇴사' : '미이용'}</span>
        </div>
        <div class="flex-1 flex items-center justify-center text-xs font-bold text-slate-400">${ttMode === 'staff' ? '퇴사 이후' : '이용 기간 외'}</div>
      `;
    } else if (isOnLeaveOrVacation) {
      dayCard.className = "border rounded-xl p-2 min-h-[95px] sm:min-h-[115px] flex flex-col justify-between bg-amber-50/60 border-amber-200 shadow-2xs";
      dayCard.innerHTML = `
        <div class="flex justify-between items-center mb-1">
          <span class="font-black text-xs sm:text-sm text-amber-700">${day}일</span>
          <span class="text-[10px] font-extrabold text-amber-700 bg-amber-100 px-1.5 py-0.5 rounded truncate">${leaveBadgeLabel}</span>
        </div>
        <div class="flex-1 flex items-center justify-center text-xs font-bold text-amber-600">${leaveBodyText}</div>
      `;
    } else {
      dayCard.className = "border rounded-xl p-2 min-h-[115px] sm:min-h-[135px] flex flex-col justify-between bg-white border-slate-200 shadow-2xs";
      const rowsHtml = TIME_SLOTS.map((slot, sIdx) => {
        const pName = slotProgNames[sIdx];
        if (slot.isSub && !pName) return '';
        const colorClass = slot.isSub
          ? 'text-slate-400'
          : (slot.key === '오전' ? 'text-blue-600' : (slot.key === '오후1' ? 'text-emerald-600' : 'text-amber-600'));
        return `<div class="truncate ${slot.isSub ? 'text-slate-500' : 'text-slate-800'}"><span class="font-bold ${colorClass} text-[10px]">${slot.shortName}</span> ${pName || '-'}</div>`;
      }).join('');
      dayCard.innerHTML = `
        <div class="font-black text-xs sm:text-sm text-slate-800 mb-1 border-b border-slate-100 pb-0.5">
          ${day}일
        </div>
        <div class="space-y-0.5 text-[11px] flex-1">
          ${rowsHtml}
        </div>
      `;
    }

    gridContainer.appendChild(dayCard);
  }
}

// 📌 4-23. 월간 시간표 모달창 닫기
function closeUserTimetableModal() {
  document.getElementById('userTimetableModal').classList.add('hidden');
}


// =========================================================================
// [SECTION 6] 5일 휴일 관리 달력 모달 (4-24 ~ 4-30)
// =========================================================================

// 📌 4-24. 휴일 달력 모달 전역 상태 변수
let holYear = _now.getFullYear();
let holMonth = _now.getMonth() + 1;

// 📌 날짜 문자열('YYYY-MM-DD')로부터 정확한 주차 오프셋(weekOffset) 계산 헬퍼
function calcHolidayWeekOffset(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const targetDate = new Date(y, m - 1, d);
  const dayOfWeek = targetDate.getDay(); // 1(월) ~ 5(금)
  const diffToMon = (dayOfWeek === 0 ? -6 : 1 - dayOfWeek);

  const targetMonday = new Date(y, m - 1, d + diffToMon);
  targetMonday.setHours(0, 0, 0, 0);

  const anchorMon = new Date(BASE_MONDAY);
  anchorMon.setHours(0, 0, 0, 0);

  return Math.round((targetMonday - anchorMon) / (7 * 24 * 60 * 60 * 1000));
}

// 📌 4-25. 휴일 관리 모달창 열기
function openHolidayManageModal(targetYear = null, targetMonth = null) {
  if (targetYear && targetMonth) {
    holYear = targetYear;
    holMonth = targetMonth;
  } else {
    const weekInfo = getWeekInfo(currentWeekOffset);
    const currentRefDate = weekInfo.dayFullDates[currentDayIdx];
    if (currentRefDate) {
      const [y, m] = currentRefDate.split('-').map(Number);
      holYear = y;
      holMonth = m;
    } else {
      holYear = _now.getFullYear();
      holMonth = _now.getMonth() + 1;
    }
  }
  renderHolidayCalendar();
  document.getElementById('holidayManageModal').classList.remove('hidden');
}

// 📌 4-26. 휴일 관리 모달창 닫기
function closeHolidayManageModal() {
  document.getElementById('holidayManageModal').classList.add('hidden');
}

// 📌 4-27. 휴일 달력 월 변경
function changeHolidayMonth(dir) {
  holMonth += dir;
  if (holMonth < 1) { holMonth = 12; holYear--; }
  else if (holMonth > 12) { holMonth = 1; holYear++; }
  renderHolidayCalendar();
}

// 📌 4-28. 월~금 5일 휴일 관리 달력 렌더링
function renderHolidayCalendar() {
  document.getElementById('holidayMonthTitle').innerText = `${holYear}년 ${holMonth}월`;
  const container = document.getElementById('holidayCalendarGrid');
  if (!container) return;

  container.innerHTML = '';

  const firstDay = new Date(holYear, holMonth - 1, 1);
  const lastDay = new Date(holYear, holMonth, 0);
  const totalDays = lastDay.getDate();

  let firstDayOfWeek = firstDay.getDay();
  let emptyCells = 0;
  if (firstDayOfWeek >= 2 && firstDayOfWeek <= 5) {
    emptyCells = firstDayOfWeek - 1;
  }

  for (let i = 0; i < emptyCells; i++) {
    const emptyDiv = document.createElement('div');
    emptyDiv.className = "bg-slate-50/50 border border-slate-100 rounded-lg sm:rounded-xl p-1 sm:p-2 min-h-[60px] sm:min-h-[85px]";
    container.appendChild(emptyDiv);
  }

  for (let day = 1; day <= totalDays; day++) {
    const curDate = new Date(holYear, holMonth - 1, day);
    const dayOfWeek = curDate.getDay();

    if (dayOfWeek === 0 || dayOfWeek === 6) continue;

    const dateStr = `${holYear}-${String(holMonth).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const offset = calcHolidayWeekOffset(dateStr);
    const dayIdx = dayOfWeek - 1;

    let isOff = false;
    let offNote = '';

    const dayData = weeklySchedules[offset]?.[dayIdx];
    if (dayData) {
      isOff = !!dayData.isOffDay;
      offNote = dayData.offNote || '';
    }

    const card = document.createElement('div');
    card.className = `border rounded-lg sm:rounded-xl p-1 sm:p-2 min-h-[65px] sm:min-h-[85px] flex flex-col justify-between transition-all ${
      isOff ? 'bg-rose-50/90 border-rose-300 shadow-2xs' : 'bg-white border-slate-200'
    }`;

    card.innerHTML = `
      <div class="flex justify-between items-center gap-0.5">
        <span class="font-black text-[11px] sm:text-xs ${isOff ? 'text-rose-700' : 'text-slate-800'}">${day}일</span>
        <label class="flex items-center gap-0.5 sm:gap-1 cursor-pointer text-[10px] sm:text-[11px] font-bold ${isOff ? 'text-rose-600' : 'text-slate-400'}">
          <input type="checkbox" ${isOff ? 'checked' : ''} onchange="toggleHolidayDate('${dateStr}', this.checked)" class="w-3 h-3 sm:w-3.5 sm:h-3.5 accent-rose-600">
          <span class="hidden xs:inline">휴무</span>
        </label>
      </div>
      <div class="mt-0.5 sm:mt-1">
        ${isOff ? `
          <input type="text" value="${offNote.replace(/"/g, '&quot;')}" placeholder="휴일명" 
                 onchange="updateHolidayNote('${dateStr}', this.value)"
                 class="w-full text-[10px] sm:text-xs p-0.5 sm:p-1 border border-rose-200 rounded-md sm:rounded-lg bg-white font-bold text-rose-800 outline-none focus:ring-1 focus:ring-rose-400">
        ` : `<span class="text-[9px] sm:text-[11px] text-slate-300 font-bold block text-center py-0.5">정상</span>`}
      </div>
    `;

    container.appendChild(card);
  }
}

// 📌 4-29. 특정 날짜의 휴무 체크 여부 토글 및 주차 데이터 자동 초기화/동기화
function toggleHolidayDate(dateStr, checked) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dayOfWeek = new Date(y, m - 1, d).getDay();
  if (dayOfWeek === 0 || dayOfWeek === 6) return;

  const offset = calcHolidayWeekOffset(dateStr);
  const dayIdx = dayOfWeek - 1;

  // 해당 주차 데이터가 아직 생성되지 않았으면 즉시 초기화
  initScheduleForWeek(offset);

  if (weeklySchedules[offset]?.[dayIdx]) {
    weeklySchedules[offset][dayIdx].isOffDay = checked;
    if (!checked) weeklySchedules[offset][dayIdx].offNote = '';
    saveAll();
    renderHolidayCalendar();
    renderProgramSchedule();
    renderCostSection();
    if (typeof renderVacationCalendar === 'function') renderVacationCalendar();
    if (typeof renderAttendanceSection === 'function') renderAttendanceSection();
  }
}

// 📌 4-30. 특정 날짜의 휴일 사유 텍스트 업데이트 및 저장
function updateHolidayNote(dateStr, noteText) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dayOfWeek = new Date(y, m - 1, d).getDay();
  if (dayOfWeek === 0 || dayOfWeek === 6) return;

  const offset = calcHolidayWeekOffset(dateStr);
  const dayIdx = dayOfWeek - 1;

  initScheduleForWeek(offset);

  if (weeklySchedules[offset]?.[dayIdx]) {
    weeklySchedules[offset][dayIdx].offNote = noteText.trim();
    saveAll();
    renderProgramSchedule();
    if (typeof renderVacationCalendar === 'function') renderVacationCalendar();
  }
}


