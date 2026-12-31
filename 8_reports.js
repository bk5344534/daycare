// =========================================================================
// [8번 모듈] 활동계획서 및 활동기록지 출력 (Monthly Plan & Record Print)
// =========================================================================
// 💡 모듈 역할:
// 1. 월별 이용인별 [활동계획서 및 활동기록지 (서식)] 미리보기 & A4 인쇄
// 2. 월별 이용인별 [주간활동서비스 활동계획서 (달력)] 미리보기 & A4 인쇄
// 3. 확정 계획(activityPlans) vs 실제 일정(weeklySchedules) 비교 및 특이사항 자동 반영
//    - 제공인력 연차 / 대체인력(OOO) 근무 자동 기재
//    - 바우처관리 → 제공인력별 보기에서 입력한 결석/조퇴/지각 사유(attendanceNotes) 연동
//    - 계획과 실제 프로그램명/장소구분 차이 자동 감지
// =========================================================================

let rptYear = _now.getFullYear();
let rptMonth = _now.getMonth() + 1;
let rptWeekOffset = typeof currentWeekOffset !== 'undefined' ? currentWeekOffset : 0;
let rptView = 'record'; // 'record'(활동기록지 서식) | 'plan'(활동계획서 달력) | 'obs'(관찰/상담일지) | 'weekly'(주간일정표)
let rptUserName = '';

// 📌 특정 날짜/이용인 기준, 지정 dayData(계획 또는 실제)에서 6개 슬롯별 배정 프로그램 추출
function getUserSlotsFromDayData(dayData, dateStr, dayName, uName, ym, allowExtraOverride = false) {
  const result = TIME_SLOTS.map(() => null);
  if (!dayData || dayData.isOffDay) return result;

  const effectiveSlots = (dayData.slots && dayData.slots.length === 3)
    ? [createEmptyProgramSlot(), dayData.slots[0], createEmptyProgramSlot(), dayData.slots[1], dayData.slots[2], createEmptyProgramSlot()]
    : (dayData.slots || []);

  const uObj = (users || []).find(x => x.name === uName);
  let hasExtraAssigned = false;

  TIME_SLOTS.forEach((slot, sIdx) => {
    if (slot.isSub && typeof getSubSlotUserAssignment === 'function') {
      const subAssign = getSubSlotUserAssignment(dayData, sIdx, uObj, uName, dayName, dateStr);
      if (subAssign) {
        result[sIdx] = {
          start: slot.start,
          end: slot.end,
          hours: slot.hours,
          name: subAssign.name,
          locType: subAssign.locType || '내부',
          isSub: true
        };
      }
      return;
    }

    const groups = effectiveSlots[sIdx]?.groups || [];
    const attending = uObj && typeof isUserAttendingSlot === 'function'
      ? isUserAttendingSlot(uObj, dayName, slot.key, dateStr)
      : true;

    for (const g of groups) {
      let matched = false;
      if (attending) {
        for (const stName of (g.matchedStaffNames || [])) {
          if ((g.separatedStaffNames || []).includes(stName)) continue;
          const st = (staff || []).find(x => x.name === stName);
          const rawUsers = st && typeof getStaffMatchedUsersForMonth === 'function'
            ? getStaffMatchedUsersForMonth(st, ym)
            : [];
          if (rawUsers.includes(uName)) {
            matched = true;
            break;
          }
        }
      }
      if (!matched && (g.customUserNames || []).includes(uName)) {
        if (attending || allowExtraOverride) {
          matched = true;
          if (!attending) hasExtraAssigned = true;
        }
      }
      if (matched) {
        result[sIdx] = {
          start: slot.start,
          end: slot.end,
          hours: slot.hours,
          name: (g.name || '').trim(),
          locType: g.locType || '내부',
          isSub: !!slot.isSub,
          changeReason: g.changeReason || ''
        };
        break;
      }
    }
  });

  // 기준시간 예외에 따른 계획/실제 슬롯 시간 자동 맞춤 (단, 실제 일정에 추가이용 배정이 있으면 절단하지 않고 그대로 유지)
  if (!hasExtraAssigned && uObj && typeof getUserMonthlyStdHoursInfo === 'function') {
    const stdInfo = getUserMonthlyStdHoursInfo(uObj, ym);
    const defaultStd = (uObj.hoursType === '09~17') ? 8 : 6;
    const stdHours = Number(stdInfo?.dailyMap?.[dayName] ?? stdInfo?.baseDaily ?? defaultStd);

    if ((uObj.hoursType === '12~18' || uObj.hoursType === '12~17') && stdHours > 0 && stdHours < 6) {
      // 12~18 이용인: 기준시간 6시간 미만 -> 종료시각(18:00) 기준으로 뒤에서부터 맞춤 (예: 5.5h -> 12:30~18:00)
      let remainMin = Math.round(stdHours * 60);
      for (let i = result.length - 1; i >= 0; i--) {
        const item = result[i];
        if (!item) continue;
        if (remainMin <= 0) { result[i] = null; continue; }
        const sMin = parseTimeStrToMinutes(item.start);
        const eMin = parseTimeStrToMinutes(item.end);
        if (sMin === null || eMin === null || eMin <= sMin) continue;
        const dur = eMin - sMin;
        if (dur <= remainMin) {
          remainMin -= dur;
        } else {
          result[i] = {
            ...item,
            start: formatMinutesToTimeStr(eMin - remainMin),
            end: formatMinutesToTimeStr(eMin),
            hours: Math.round((remainMin / 60) * 2) / 2
          };
          remainMin = 0;
        }
      }
    } else if ((uObj.hoursType === '09~17' || uObj.hoursType === '09~15') && stdHours > 0) {
      // 09~17(기본 8h) / 09~15(기본 6h) 이용인: 시작시각(09:00) 기준으로 앞에서부터 맞춤 (예: 9h -> 9~18, 8.5h -> 9~17:30, 7h -> 9~16)
      let remainMin = Math.round(stdHours * 60);
      for (let i = 0; i < result.length; i++) {
        const item = result[i];
        if (!item) continue;
        if (remainMin <= 0) { result[i] = null; continue; }
        const sMin = parseTimeStrToMinutes(item.start);
        const eMin = parseTimeStrToMinutes(item.end);
        if (sMin === null || eMin === null || eMin <= sMin) continue;
        const dur = eMin - sMin;
        if (dur <= remainMin) {
          remainMin -= dur;
        } else {
          result[i] = {
            ...item,
            start: formatMinutesToTimeStr(sMin),
            end: formatMinutesToTimeStr(sMin + remainMin),
            hours: Math.round((remainMin / 60) * 2) / 2
          };
          remainMin = 0;
        }
      }
    }
  }

  return result;
}

// 📌 특정 날짜의 실제 주간일정(weeklySchedules) dayData 조회
function getActualDayDataByDate(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  const dow = dt.getDay();
  if (dow === 0 || dow === 6) return null;
  const offset = calcHolidayWeekOffset(dateStr);
  if (typeof initScheduleForWeek === 'function' && weeklySchedules[offset]) {
    initScheduleForWeek(offset);
  }
  return weeklySchedules[offset]?.[dow - 1] || null;
}

// 📌 활동계획서 및 활동기록지 모달 열기
function openActivityRecordModal(preferredView = 'record', preferredUser = '', preferredYear = null, preferredMonth = null) {
  rptView = preferredView || 'record';
  rptYear = preferredYear || ttYear || attYear || _now.getFullYear();
  rptMonth = preferredMonth || ttMonth || attMonth || (_now.getMonth() + 1);
  rptWeekOffset = typeof currentWeekOffset !== 'undefined' ? currentWeekOffset : 0;
  rptUserName = preferredUser || document.getElementById('ttUserSelect')?.value || '';

  populateReportUserSelect(rptUserName);
  updateReportViewToggleUI();
  renderActivityReportContent();

  document.getElementById('activityRecordModal')?.classList.remove('hidden');
}

function closeActivityRecordModal() {
  document.getElementById('activityRecordModal')?.classList.add('hidden');
}

function setReportViewMode(mode) {
  rptView = mode;
  updateReportViewToggleUI();
  renderActivityReportContent();
}

function updateReportViewToggleUI() {
  const btnRec = document.getElementById('rptViewBtn-record');
  const btnPlan = document.getElementById('rptViewBtn-plan');
  const btnObs = document.getElementById('rptViewBtn-obs');
  const btnWeekly = document.getElementById('rptViewBtn-weekly');
  const userSel = document.getElementById('rptUserSelect');
  const redBar = document.getElementById('rptReductionBar');

  if (btnRec) {
    btnRec.className = rptView === 'record'
      ? 'px-3 py-1 rounded-lg text-xs sm:text-sm font-black bg-blue-600 text-white shadow-2xs whitespace-nowrap'
      : 'px-3 py-1 rounded-lg text-xs sm:text-sm font-bold text-slate-600 hover:text-blue-700 whitespace-nowrap';
  }
  if (btnPlan) {
    btnPlan.className = rptView === 'plan'
      ? 'px-3 py-1 rounded-lg text-xs sm:text-sm font-black bg-indigo-600 text-white shadow-2xs whitespace-nowrap'
      : 'px-3 py-1 rounded-lg text-xs sm:text-sm font-bold text-slate-600 hover:text-indigo-700 whitespace-nowrap';
  }
  if (btnObs) {
    btnObs.className = rptView === 'obs'
      ? 'px-3 py-1 rounded-lg text-xs sm:text-sm font-black bg-emerald-600 text-white shadow-2xs whitespace-nowrap'
      : 'px-3 py-1 rounded-lg text-xs sm:text-sm font-bold text-slate-600 hover:text-emerald-700 whitespace-nowrap';
  }
  if (btnWeekly) {
    btnWeekly.className = rptView === 'weekly'
      ? 'px-3 py-1 rounded-lg text-xs sm:text-sm font-black bg-amber-600 text-white shadow-2xs whitespace-nowrap'
      : 'px-3 py-1 rounded-lg text-xs sm:text-sm font-bold text-slate-600 hover:text-amber-700 whitespace-nowrap';
  }
  if (userSel) {
    if (rptView === 'weekly') userSel.classList.add('hidden');
    else userSel.classList.remove('hidden');
  }
  if (redBar) {
    if (rptView === 'weekly') redBar.classList.add('hidden');
    else redBar.classList.remove('hidden');
  }
}

function changeReportMonth(delta) {
  if (rptView === 'weekly') {
    rptWeekOffset += delta;
    renderActivityReportContent();
    return;
  }
  rptMonth += delta;
  if (rptMonth < 1) { rptMonth = 12; rptYear--; }
  else if (rptMonth > 12) { rptMonth = 1; rptYear++; }
  const prev = document.getElementById('rptUserSelect')?.value || rptUserName;
  populateReportUserSelect(prev);
  renderActivityReportContent();
}

function onReportUserChange() {
  rptUserName = document.getElementById('rptUserSelect')?.value || '';
  renderActivityReportContent();
}

function populateReportUserSelect(preserveName = '') {
  const sel = document.getElementById('rptUserSelect');
  if (!sel) return;
  const monthFirstDate = new Date(rptYear, rptMonth - 1, 1);
  const monthLastDate = new Date(rptYear, rptMonth, 0, 23, 59, 59);

  const activeUsers = (users || []).filter(u => {
    if (u.status === '종료' && !u.endDate) return false;
    if (u.startDate && new Date(u.startDate) > monthLastDate) return false;
    if (u.endDate && new Date(u.endDate) < monthFirstDate) return false;
    const lStart = u.leaveStart || u.leaveInfo?.start;
    const lEnd = u.leaveEnd || u.leaveInfo?.end;
    if (lStart && lEnd) {
      if (new Date(lStart) <= monthFirstDate && new Date(lEnd) >= monthLastDate) return false;
    } else if (u.status === '휴원' && !lStart) {
      return false;
    }
    return true;
  }).sort((a, b) => (a.name || '').localeCompare(b.name || '', 'ko-KR'));

  sel.innerHTML = `<option value="">-- 이용인 선택 --</option>` +
    activeUsers.map(u => `<option value="${u.name}">${u.name}</option>`).join('');

  if (preserveName && activeUsers.some(u => u.name === preserveName)) {
    sel.value = preserveName;
    rptUserName = preserveName;
  } else if (activeUsers.length > 0) {
    sel.value = activeUsers[0].name;
    rptUserName = activeUsers[0].name;
  } else {
    rptUserName = '';
  }
}

function saveReportReductionReason() {
  const inp = document.getElementById('rptReductionReasonInput');
  if (!inp || !rptUserName) return;
  const ym = `${rptYear}-${String(rptMonth).padStart(2, '0')}`;
  if (!activityPlans || typeof activityPlans !== 'object') activityPlans = {};
  if (!activityPlans[ym]) activityPlans[ym] = { lockedAt: '', dates: null, reductionReasons: {} };
  if (!activityPlans[ym].reductionReasons) activityPlans[ym].reductionReasons = {};

  const val = inp.value.trim();
  if (!val) delete activityPlans[ym].reductionReasons[rptUserName];
  else activityPlans[ym].reductionReasons[rptUserName] = val;

  saveAll();
  renderActivityReportContent();
}

let lastRenderedReportData = null;

function printActivityReport() {
  const area = document.getElementById('activityReportPrintArea');
  if (!area) return;

  if (rptView === 'weekly') {
    window.print();
    return;
  }

  if (rptView === 'record') {
    if (!lastRenderedReportData?.hasLockedPlan) {
      alert('이달의 계획이 확정되지 않았습니다.\n프로그램 탭에서 [계획 확정]을 먼저 진행해 주세요.');
      return;
    }
    const mismatches = lastRenderedReportData?.mismatchDays || [];
    if (mismatches.length > 0) {
      const preview = mismatches.slice(0, 10).map(m =>
        `• ${m.shortDate}(${m.dayLabel}) 기록지 ${fmtShortHours(m.sheetH)}h ≠ 바우처 ${fmtShortHours(m.voucherH)}h`
      ).join('\n');
      const more = mismatches.length > 10 ? `\n...외 ${mismatches.length - 10}건` : '';
      alert(`프로그램 시간과 바우처 결제시간이 일치하지 않아 인쇄할 수 없습니다.\n\n[불일치 내역 - 총 ${mismatches.length}건]\n${preview}${more}\n\n불일치 항목(송영·추가이용·지각/조퇴·결석 등)을 모두 해결한 뒤 다시 인쇄해 주세요.`);
      return;
    }
  } else if (!lastRenderedReportData?.hasLockedPlan) {
    alert('이달의 계획이 확정되지 않았습니다.\n프로그램 탭에서 [계획 확정]을 먼저 진행해 주세요.');
    return;
  }

  window.print();
}

// 📌 시각 문자열('9:00', '14:30') <-> 분 변환 헬퍼
function parseTimeStrToMinutes(str) {
  if (!str) return null;
  const m = String(str).trim().match(/(\d{1,2}):(\d{2})/);
  if (!m) return null;
  return parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
}

function formatMinutesToTimeStr(mins) {
  const h = Math.floor(mins / 60);
  const m = Math.round(mins % 60);
  return `${h}:${String(m).padStart(2, '0')}`;
}

function fmtShortHours(val) {
  const r = Math.round(Number(val || 0) * 100) / 100;
  return Number.isInteger(r) ? String(r) : String(r);
}

// 📌 바우처 승인 시작/종료 시각 패턴으로 지각('late') / 조퇴('early') 1차 자동 판별
function guessLateOrEarlyFromVouchers(planStartMin, planEndMin, voucherRecords, hoursType = '', expectedHours = null) {
  let pStart = planStartMin;
  let pEnd = planEndMin;
  const expMin = (expectedHours !== null && expectedHours !== undefined && Number(expectedHours) > 0)
    ? Math.round(Number(expectedHours) * 60)
    : null;

  if (pStart === null || pEnd === null) {
    if (hoursType === '12~18' || hoursType === '12~17') {
      pEnd = 18 * 60;
      pStart = (expMin && expMin < 6 * 60) ? (pEnd - expMin) : 12 * 60;
    } else if (hoursType === '09~15') {
      pStart = 9 * 60;
      pEnd = expMin ? (pStart + expMin) : 15 * 60;
    } else {
      pStart = 9 * 60;
      pEnd = expMin ? (pStart + expMin) : 17 * 60;
    }
  }
  const nonRec = (voucherRecords || []).filter(r => !r.isCancel && r.cat !== '인정');
  const hasTransportTag = nonRec.some(r => r.cat === '송영' && Number(r.hours || 0) > 0);
  const timeSrc = nonRec.filter(r => r.cat === '정상' && r.startTime && r.endTime);
  const list = timeSrc.length > 0 ? timeSrc : nonRec.filter(r => r.startTime && r.endTime);
  if (list.length === 0) return 'early';

  let aStart = null, aEnd = null;
  list.forEach(r => {
    const s = parseTimeStrToMinutes(r.startTime);
    const e = parseTimeStrToMinutes(r.endTime);
    if (s !== null && (aStart === null || s < aStart)) aStart = s;
    if (e !== null && (aEnd === null || e > aEnd)) aEnd = e;
  });
  if (aStart === null || aEnd === null) return 'early';

  // 송영서비스(1h) 태그가 함께 있는 날은 센터 차량 운행 패턴상 정상 태그가 약 +20분 시작 ~ -40분 종료로 찍히는 점 보정
  const baseStart = (hasTransportTag && timeSrc.length > 0) ? (pStart + 20) : pStart;
  const baseEnd = (hasTransportTag && timeSrc.length > 0) ? (pEnd - 40) : pEnd;

  const lateDiff = Math.max(0, aStart - baseStart);
  const earlyDiff = Math.max(0, baseEnd - aEnd);
  return (lateDiff > earlyDiff && lateDiff >= 20) ? 'late' : 'early';
}

// 📌 월간 활동기록지(서식) / 활동계획서(달력) 통합 데이터 빌드
function buildUserMonthlyReportData(year, month, uName) {
  const ym = `${year}-${String(month).padStart(2, '0')}`;
  const lastDay = new Date(year, month, 0).getDate();
  const uObj = (users || []).find(u => u.name === uName) || null;
  const vType = typeof getUserBaseVoucherType === 'function' ? getUserBaseVoucherType(uObj) : (uObj?.voucherType || '기본형');
  const limit = vType === '확장형' ? 176 : 132;

  const assignedStaffObj = (staff || []).find(s =>
    s.role !== '전담인력' &&
    typeof getStaffMatchedUsersForMonth === 'function' &&
    getStaffMatchedUsersForMonth(s, ym).includes(uName)
  );
  const assignedStaffName = assignedStaffObj?.name || '';

  const planObj = activityPlans?.[ym] || null;
  const hasLockedPlan = !!(planObj && planObj.dates);
  const reductionReason = planObj?.reductionReasons?.[uName] || '';

  // 해당 월 전체 바우처 승인 내역의 최종 집계일 계산 (결석 판정 기준)
  const monthAllVouchers = Array.isArray(attendanceRecords?.[ym])
    ? attendanceRecords[ym].filter(r => !r.isCancel)
    : [];
  let maxUploadedDate = '';
  monthAllVouchers.forEach(r => {
    if (r.date && r.date > maxUploadedDate) maxUploadedDate = r.date;
  });

  // 바우처 승인 데이터 인덱싱
  const voucherRecords = monthAllVouchers.filter(r => r.userName === uName);
  const voucherByDate = {};
  const subStaffSet = new Set();
  voucherRecords.forEach(r => {
    if (!voucherByDate[r.date]) voucherByDate[r.date] = [];
    voucherByDate[r.date].push(r);
    if (r.cat !== '인정' && assignedStaffName && r.staffName && r.staffName !== assignedStaffName) {
      subStaffSet.add(r.staffName);
    }
  });

  const dayLabels = ['일', '월', '화', '수', '목', '금', '토'];
  let firstUseDateStr = '';
  let totalPlanHours = 0;
  let totalInternal = 0;
  let totalExternal = 0;
  let totalCoop = 0;
  let totalTransport = 0;
  const days = [];

  for (let d = 1; d <= lastDay; d++) {
    const dt = new Date(year, month - 1, d);
    const dow = dt.getDay();
    const isWeekend = (dow === 0 || dow === 6);
    const dateStr = `${ym}-${String(d).padStart(2, '0')}`;
    const dayLabel = dayLabels[dow];
    const dayName = isWeekend ? '' : DAY_NAMES[dow - 1];

    const actualDay = isWeekend ? null : getActualDayDataByDate(dateStr);
    // 확정된 계획이 없으면 계획을 비워둠 (미확정 상태에서 계획서·기록지에 실제 일정이 계획으로 들어가지 않도록)
    const planDay = isWeekend ? null : (hasLockedPlan ? (planObj.dates[dateStr] || null) : null);
    const isOff = !!(actualDay?.isOffDay || planDay?.isOffDay);
    const offNote = actualDay?.offNote || planDay?.offNote || '';

    const planSlots = (!isWeekend && !isOff) ? getUserSlotsFromDayData(planDay, dateStr, dayName, uName, ym, false) : [];
    const actualSlots = (!isWeekend && !isOff) ? getUserSlotsFromDayData(actualDay, dateStr, dayName, uName, ym, true) : [];

    // 일별 바우처 집계 및 대체인력 감지
    const dayVouchers = voucherByDate[dateStr] || [];
    const nonRecognizedVouchers = dayVouchers.filter(r => r.cat !== '인정');
    const voucherTransport = dayVouchers.filter(r => r.cat === '송영').reduce((s, r) => s + Number(r.hours || 0), 0);
    const voucherActualTotal = Math.round(nonRecognizedVouchers.reduce((s, r) => s + Number(r.hours || 0), 0) * 100) / 100;
    const daySubStaffs = [...new Set(nonRecognizedVouchers.filter(r => assignedStaffName && r.staffName && r.staffName !== assignedStaffName).map(r => r.staffName))];
    const providerOnVac = !isWeekend && assignedStaffName && typeof isStaffOnVacationOnDate === 'function'
      ? isStaffOnVacationOnDate(assignedStaffName, dateStr)
      : false;

    const noteSaved = (typeof attendanceNotes !== 'undefined' && attendanceNotes?.[`${dateStr}__${uName}`]?.reason) || '';
    const notesParts = [];
    if (isOff) notesParts.push(offNote || '센터 휴무');

    // 계획 시간 계산 (당일 이용 예정 여부 및 지각/조퇴/결석 판별)
    let dayPlannedHours = 0;
    let planStartMin = null;
    let planEndMin = null;
    if (!isWeekend && !isOff) {
      TIME_SLOTS.forEach((slot, sIdx) => {
        const p = planSlots[sIdx];
        if (p && p.name) {
          dayPlannedHours += p.hours;
          const sMin = parseTimeStrToMinutes(p.start);
          const eMin = parseTimeStrToMinutes(p.end);
          if (sMin !== null && (planStartMin === null || sMin < planStartMin)) planStartMin = sMin;
          if (eMin !== null && (planEndMin === null || eMin > planEndMin)) planEndMin = eMin;
        }
      });
    }

    const hasVoucherUpToDay = !!maxUploadedDate && dateStr <= maxUploadedDate;
    const isAbsentDay = !isWeekend && !isOff && dayPlannedHours > 0 && hasVoucherUpToDay && voucherActualTotal <= 0;
    const isShortDay = !isWeekend && !isOff && dayPlannedHours > 0 && voucherActualTotal > 0 && (voucherActualTotal + 0.001 < dayPlannedHours);
    const isExtraDay = !isWeekend && !isOff && dayPlannedHours > 0 && voucherActualTotal > dayPlannedHours + 0.001;
    // 바우처 데이터가 있는 날짜까지만 활동기록/활동시간 표시 (미업로드 미래 날짜는 공란)
    const showActualForDay = !isWeekend && !isOff && (hasVoucherUpToDay || voucherActualTotal > 0);

    // 30분(0.5시간) 단위 반올림 및 지각/조퇴/추가이용 구분 (수동 선택 우선, 미선택 시 바우처 승인시각으로 1차 자동 판별)
    const savedNoteObj = (typeof attendanceNotes !== 'undefined' && attendanceNotes?.[`${dateStr}__${uName}`]) || null;
    const shortType = (savedNoteObj?.type === 'late' || savedNoteObj?.type === 'early')
      ? savedNoteObj.type
      : guessLateOrEarlyFromVouchers(planStartMin, planEndMin, dayVouchers, uObj?.hoursType || '', dayPlannedHours);
    const usedHoursHalf = Math.round(voucherActualTotal * 2) / 2;
    const diffHoursHalf = Math.round(Math.max(0, dayPlannedHours - usedHoursHalf) * 2) / 2;
    const extraHoursHalf = Math.round(Math.max(0, usedHoursHalf - dayPlannedHours) * 2) / 2;
    const shortTagLabel = isShortDay
      ? `${fmtShortHours(diffHoursHalf)}시간${shortType === 'late' ? '지각' : '조퇴'}`
      : '';

    if (isAbsentDay) {
      notesParts.push(noteSaved ? `결석(${noteSaved})` : '결석');
    } else if (isShortDay) {
      notesParts.push(noteSaved ? `${shortTagLabel}(${noteSaved})` : shortTagLabel);
    } else if (isExtraDay) {
      notesParts.push(noteSaved ? `${fmtShortHours(extraHoursHalf)}시간 추가이용(${noteSaved})` : `${fmtShortHours(extraHoursHalf)}시간 추가이용`);
    } else if (noteSaved) {
      notesParts.push(noteSaved);
    }

    if (providerOnVac && daySubStaffs.length > 0) {
      notesParts.push(`제공인력연차 / 대체인력(${daySubStaffs.join(', ')})근무`);
    } else if (daySubStaffs.length > 0) {
      notesParts.push(`대체인력(${daySubStaffs.join(', ')})근무`);
    } else if (providerOnVac) {
      notesParts.push('제공인력 연차');
    }

    let dayInternal = 0, dayExternal = 0, dayCoop = 0, slotTransport = 0;
    const rows = [];

    if (!isWeekend && !isOff) {
      TIME_SLOTS.forEach((slot, sIdx) => {
        const p = planSlots[sIdx];
        const a = actualSlots[sIdx];
        if (!p && !a) return;

        if (p && p.name) {
          totalPlanHours += p.hours;
          if (!firstUseDateStr) firstUseDateStr = `${year}년 ${month}월 ${d}일`;
        }

        rows.push({
          plan: p,
          actual: (isAbsentDay || !showActualForDay) ? null : a
        });
      });

      // 지각/조퇴일: 바우처 승인시각 대신 지각(뒤에서 N시간 유지) / 조퇴(앞에서 N시간 유지) 기준으로 30분 단위 절단
      if (isShortDay) {
        let remainMin = Math.round(usedHoursHalf * 60);
        if (shortType === 'late') {
          // 지각: 앞에서부터 빠지고 뒤에서 usedHoursHalf만큼 이용 (예: 9~17 중 3h 이용 -> 14:00~17:00)
          for (let i = rows.length - 1; i >= 0; i--) {
            const base = rows[i].actual || (rows[i].plan ? { ...rows[i].plan } : null);
            if (!base || !base.name || remainMin <= 0) {
              rows[i].actual = null;
              continue;
            }
            const sMin = parseTimeStrToMinutes(base.start);
            const eMin = parseTimeStrToMinutes(base.end);
            if (sMin === null || eMin === null || eMin <= sMin) {
              rows[i].actual = null;
              continue;
            }
            const dur = eMin - sMin;
            if (dur <= remainMin) {
              rows[i].actual = { ...base, hours: Math.round((dur / 60) * 2) / 2 };
              remainMin -= dur;
            } else {
              rows[i].actual = {
                ...base,
                start: formatMinutesToTimeStr(eMin - remainMin),
                end: formatMinutesToTimeStr(eMin),
                hours: Math.round((remainMin / 60) * 2) / 2
              };
              remainMin = 0;
            }
          }
        } else {
          // 조퇴: 뒤에서부터 빠지고 앞에서 usedHoursHalf만큼 이용 (예: 9~17 중 3h 이용 -> 9:00~12:00)
          for (let i = 0; i < rows.length; i++) {
            const base = rows[i].actual || (rows[i].plan ? { ...rows[i].plan } : null);
            if (!base || !base.name || remainMin <= 0) {
              rows[i].actual = null;
              continue;
            }
            const sMin = parseTimeStrToMinutes(base.start);
            const eMin = parseTimeStrToMinutes(base.end);
            if (sMin === null || eMin === null || eMin <= sMin) {
              rows[i].actual = null;
              continue;
            }
            const dur = eMin - sMin;
            if (dur <= remainMin) {
              rows[i].actual = { ...base, hours: Math.round((dur / 60) * 2) / 2 };
              remainMin -= dur;
            } else {
              rows[i].actual = {
                ...base,
                start: formatMinutesToTimeStr(sMin),
                end: formatMinutesToTimeStr(sMin + remainMin),
                hours: Math.round((remainMin / 60) * 2) / 2
              };
              remainMin = 0;
            }
          }
        }
      }

      // 일별 내부/외부/협력/송영 시간 집계 및 프로그램 변경 특이사항 기재
      rows.forEach((row) => {
        const p = row.plan;
        const a = row.actual;
        const effectiveActual = (!showActualForDay || isAbsentDay) ? null : (isShortDay ? a : (a || (p ? { ...p } : null)));
        if (effectiveActual && effectiveActual.name) {
          if (effectiveActual.locType === '송영') slotTransport += effectiveActual.hours;
          else if (effectiveActual.locType === '외부') dayExternal += effectiveActual.hours;
          else if (effectiveActual.locType === '협력') dayCoop += effectiveActual.hours;
          else dayInternal += effectiveActual.hours;
        }
        if (showActualForDay && !isAbsentDay && hasLockedPlan && p && a && (p.name !== a.name || p.locType !== a.locType)) {
          const reasonSuffix = a.changeReason ? `, ${a.changeReason}` : '';
          if (p.name === a.name && p.locType !== a.locType) {
            notesParts.push(`변경(${p.name || '미입력'}: ${p.locType}→${a.locType}${reasonSuffix})`);
          } else {
            notesParts.push(`변경(${p.name || '미입력'}→${a.name || '미입력'}${reasonSuffix})`);
          }
        }
      });
    }

    // 바우처 데이터가 있는 날까지만 송영시간 반영 (미업로드 날짜는 0, 결석일 0, 지각/조퇴일 절단값)
    const dayTransport = (!showActualForDay || isAbsentDay) ? 0 : (isShortDay ? slotTransport : (dayVouchers.length > 0 ? voucherTransport : slotTransport));

    totalInternal += dayInternal;
    totalExternal += dayExternal;
    totalCoop += dayCoop;
    totalTransport += dayTransport;

    const providerDisplay = isWeekend || isOff
      ? ''
      : (daySubStaffs.length > 0 ? daySubStaffs.join(', ') : assignedStaffName);

    // 일자별 기록지 합계 vs 바우처 실제 결제시간(정상+송영) 저장
    const dayTotal = Math.round((dayInternal + dayExternal + dayCoop + dayTransport) * 100) / 100;

    days.push({
      day: d,
      dateStr,
      shortDate: `${month}/${d}`,
      dayLabel,
      isWeekend,
      isOff,
      isAbsentDay,
      showActualForDay,
      providerOnVac,
      providerDisplay,
      rows,
      noteText: notesParts.join(' / '),
      dayInternal,
      dayExternal,
      dayCoop,
      dayTransport,
      dayTotal,
      voucherActualTotal
    });
  }

  // 월간 대조 검증 요약 (최종 업로드일 이전 또는 바우처 결제 내역이 존재하는 일자 기준)
  let verifiedSheetTotal = 0;
  let verifiedVoucherTotal = 0;
  const mismatchDays = [];
  days.forEach(d => {
    const shouldCompare = (!!maxUploadedDate && d.dateStr <= maxUploadedDate) || d.voucherActualTotal > 0;
    if (!shouldCompare) return;
    verifiedSheetTotal += d.dayTotal;
    verifiedVoucherTotal += d.voucherActualTotal;
    if (Math.abs(d.dayTotal - d.voucherActualTotal) > 0.01) {
      mismatchDays.push({
        dateStr: d.dateStr,
        shortDate: d.shortDate,
        dayLabel: d.dayLabel,
        sheetH: d.dayTotal,
        voucherH: d.voucherActualTotal
      });
    }
  });
  verifiedSheetTotal = Math.round(verifiedSheetTotal * 100) / 100;
  verifiedVoucherTotal = Math.round(verifiedVoucherTotal * 100) / 100;

  const grandTotal = totalInternal + totalExternal + totalCoop + totalTransport;
  return {
    year, month, ym, lastDay, uName, vType, limit,
    assignedStaffName,
    subStaffList: Array.from(subStaffSet),
    hasLockedPlan,
    lockedAt: planObj?.lockedAt || '',
    reductionReason,
    firstUseDateStr: firstUseDateStr || `${year}년 ${month}월 1일`,
    totalPlanHours,
    totalInternal,
    totalExternal,
    totalCoop,
    totalTransport,
    grandTotal,
    maxUploadedDate,
    verifiedSheetTotal,
    verifiedVoucherTotal,
    mismatchDays,
    pctInternal: limit > 0 ? ((totalInternal / limit) * 100).toFixed(1) : '0.0',
    pctExternal: limit > 0 ? ((totalExternal / limit) * 100).toFixed(1) : '0.0',
    pctCoop: limit > 0 ? ((totalCoop / limit) * 100).toFixed(1) : '0.0',
    pctTransport: limit > 0 ? ((totalTransport / limit) * 100).toFixed(1) : '0.0',
    pctGrand: limit > 0 ? ((grandTotal / limit) * 100).toFixed(1) : '0.0',
    days
  };
}

// 📌 미리보기 영역 렌더링
function renderActivityReportContent() {
  const titleEl = document.getElementById('rptMonthTitle');
  const container = document.getElementById('activityReportPrintArea');
  if (!container) return;

  // 주간일정표 뷰 (계획 확정 여부·이용인 선택과 무관하게 주간 프로그램 출력)
  if (rptView === 'weekly') {
    const wInfo = getWeekInfo(rptWeekOffset);
    if (titleEl) titleEl.innerText = `${wInfo.year}년 ${wInfo.month}월 ${wInfo.weekOfMonth}주차`;
    const verifyBar = document.getElementById('rptVerifyBar');
    if (verifyBar) {
      verifyBar.className = 'no-print hidden';
      verifyBar.innerHTML = '';
    }
    container.innerHTML = renderWeeklySchedulePrintHTML(rptWeekOffset);
    return;
  }

  if (titleEl) titleEl.innerText = `${rptYear}년 ${rptMonth}월`;

  if (!rptUserName) {
    container.innerHTML = `<div class="py-16 text-center text-slate-400 font-bold text-sm">상단에서 출력할 이용인을 선택해 주세요.</div>`;
    return;
  }

  const data = buildUserMonthlyReportData(rptYear, rptMonth, rptUserName);
  lastRenderedReportData = data;

  const badgeEl = document.getElementById('rptPlanStatusBadge');
  if (badgeEl) {
    if (data.hasLockedPlan) {
      badgeEl.className = 'text-[11px] font-black px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200 whitespace-nowrap';
      badgeEl.innerHTML = `<i class="fa-solid fa-lock"></i> 확정계획 기반 (${data.lockedAt.slice(0, 10)})`;
    } else {
      badgeEl.className = 'text-[11px] font-bold px-2.5 py-1 rounded-full bg-amber-50 text-amber-700 border border-amber-200 whitespace-nowrap';
      badgeEl.innerHTML = `<i class="fa-regular fa-clock"></i> 계획 미확정 (현재 일정 기준)`;
    }
  }

  const redInp = document.getElementById('rptReductionReasonInput');
  if (redInp) redInp.value = data.reductionReason || '';

  // 기록지 시간 vs 바우처 결제시간(정상+송영) 자동 대조 검증 바 렌더링 (활동기록지 + 계획 확정 시에만 표시)
  const verifyBar = document.getElementById('rptVerifyBar');
  if (verifyBar) {
    if (rptView !== 'record' || !data.hasLockedPlan) {
      verifyBar.className = 'no-print hidden';
      verifyBar.innerHTML = '';
    } else if (!data.maxUploadedDate) {
      verifyBar.className = 'no-print mt-2 px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-slate-600 text-xs font-bold shrink-0';
      verifyBar.innerHTML = `<i class="fa-regular fa-clock mr-1"></i> ${data.month}월 바우처 승인 데이터가 아직 업로드되지 않았습니다. (프로그램 예정 시간 기준 표시 중)`;
    } else if (data.mismatchDays.length === 0) {
      verifyBar.className = 'no-print mt-2 px-3 py-2 rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-800 text-xs font-black shrink-0';
      verifyBar.innerHTML = `<i class="fa-solid fa-circle-check text-emerald-600 mr-1"></i> 바우처 결제시간(정상+송영)과 일치 — 집계 기준(${data.maxUploadedDate.slice(5)}까지): 기록지 ${fmtShortHours(data.verifiedSheetTotal)}h = 바우처 ${fmtShortHours(data.verifiedVoucherTotal)}h`;
    } else {
      verifyBar.className = 'no-print mt-2 px-3 py-2 rounded-xl border border-rose-200 bg-rose-50 text-rose-800 text-xs font-bold shrink-0 space-y-1';
      const detail = data.mismatchDays.map(m => {
        const extraBtn = m.voucherH > m.sheetH
          ? ` <button type="button" onclick="jumpToProgramDate('${m.dateStr}')" class="ml-1 px-2 py-0.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-md text-[10px] font-black">+ 추가이용 등록</button>`
          : '';
        return `<span class="inline-flex items-center mr-3">• ${m.shortDate}(${m.dayLabel}) 기록지 ${fmtShortHours(m.sheetH)}h ≠ 바우처 ${fmtShortHours(m.voucherH)}h${extraBtn}</span>`;
      }).join('');
      verifyBar.innerHTML = `
        <div class="font-black text-rose-700"><i class="fa-solid fa-triangle-exclamation mr-1"></i> 시간 불일치 ${data.mismatchDays.length}건 — 집계 기준(${data.maxUploadedDate.slice(5)}까지): 기록지 ${fmtShortHours(data.verifiedSheetTotal)}h ≠ 바우처 ${fmtShortHours(data.verifiedVoucherTotal)}h</div>
        <div class="text-[11px] font-bold flex flex-wrap gap-y-1 mt-0.5">${detail}</div>
      `;
    }
  }

  if (!data.hasLockedPlan) {
    container.innerHTML = `
      <div class="bg-white rounded-3xl p-12 sm:p-16 border border-amber-200 max-w-xl mx-auto my-8 text-center space-y-3 shadow-sm">
        <div class="w-14 h-14 bg-amber-50 text-amber-500 rounded-2xl mx-auto flex items-center justify-center text-2xl">
          <i class="fa-solid fa-lock-open"></i>
        </div>
        <h3 class="text-lg sm:text-xl font-black text-slate-900">이달의 계획이 확정되지 않았습니다.</h3>
        <p class="text-xs sm:text-sm font-bold text-slate-500">
          프로그램 탭에서 <strong class="text-indigo-700">[계획 확정]</strong> 버튼을 눌러 ${data.year}년 ${data.month}월 계획을 먼저 확정해 주세요.
        </p>
      </div>
    `;
    return;
  }

  if (rptView === 'plan') {
    container.innerHTML = renderMonthlyPlanPrintHTML(data);
  } else if (rptView === 'obs') {
    container.innerHTML = renderObservationLogPrintHTML(data);
  } else {
    container.innerHTML = renderActivityRecordSheetHTML(data);
  }
}

// 📌 협력기관 프로그램명 '(협)' 자동 표기 헬퍼 (중복 방지)
function formatReportProgName(item) {
  if (!item || !item.name) return '';
  if (item.locType === '협력' && !item.name.includes('(협)')) {
    return `${item.name}(협)`;
  }
  return item.name;
}

// 📌 [양식 1] 주간활동서비스 활동계획서 및 활동기록지 (서식)
function renderActivityRecordSheetHTML(data) {
  const fmtN = (n) => (Math.round(n * 100) / 100);
  const subText = data.subStaffList.length > 0 ? data.subStaffList.join(', ') : '-';
  const check132 = data.limit === 132 ? '☑' : '☐';
  const check176 = data.limit === 176 ? '☑' : '☐';

  let bodyRowsHtml = '';
  data.days.forEach(d => {
    const rowList = d.rows.length > 0 ? d.rows : [{ plan: null, actual: null }];
    const rowSpan = rowList.length;
    const rowBg = d.isWeekend ? 'bg-slate-100/70' : (d.isOff ? 'bg-rose-50/40' : '');

    rowList.forEach((item, idx) => {
      const p = item.plan;
      const a = item.actual;
      const pTime = p ? `${p.start} ~ ${p.end}` : '';
      const aTime = a ? `${a.start} ~ ${a.end}` : '';

      // 같은 날짜 내부 행 사이 가로선 투명 + 활동계획/활동기록 내부 세로선(시간|프로그램명|구분) 투명 처리
      const topBorderCls = idx === 0 ? 'border-t border-t-slate-600' : 'border-t-0';
      const bottomBorderCls = idx === rowSpan - 1 ? 'border-b border-b-slate-600' : 'border-b-0';
      const grpLeftBorder = `border-l border-l-slate-600 border-r-0 ${topBorderCls} ${bottomBorderCls}`;
      const grpMidBorder = `border-x-0 ${topBorderCls} ${bottomBorderCls}`;
      const grpRightBorder = `border-l-0 border-r border-r-slate-600 ${topBorderCls} ${bottomBorderCls}`;

      bodyRowsHtml += `<tr class="${rowBg}">`;
      if (idx === 0) {
        bodyRowsHtml += `
          <td rowspan="${rowSpan}" class="border border-slate-600 px-0.5 py-0.5 text-center font-bold whitespace-nowrap">${d.shortDate}</td>
          <td rowspan="${rowSpan}" class="border border-slate-600 px-0.5 py-0.5 text-center whitespace-nowrap ${d.dayLabel === '일' ? 'text-rose-600' : (d.dayLabel === '토' ? 'text-blue-600' : '')}">${d.dayLabel}</td>
          <td rowspan="${rowSpan}" class="border border-slate-600 px-0.5 py-0.5 text-center whitespace-nowrap">${d.providerDisplay}</td>
        `;
      }

      bodyRowsHtml += `
        <td class="${grpLeftBorder} px-1 py-0.5 text-center whitespace-nowrap text-[9.5px] text-slate-700">${pTime}</td>
        <td class="${grpMidBorder} px-1 py-0.5 text-left whitespace-nowrap overflow-hidden text-ellipsis">${formatReportProgName(p)}</td>
        <td class="${grpRightBorder} px-1 py-0.5 text-center whitespace-nowrap text-[9.5px] text-slate-600">${p?.name ? p.locType : ''}</td>
        <td class="${grpLeftBorder} px-1 py-0.5 text-center whitespace-nowrap text-[9.5px] text-slate-700">${aTime}</td>
        <td class="${grpMidBorder} px-1 py-0.5 text-left whitespace-nowrap overflow-hidden text-ellipsis">${formatReportProgName(a)}</td>
        <td class="${grpRightBorder} px-1 py-0.5 text-center whitespace-nowrap text-[9.5px] text-slate-600">${a?.name ? a.locType : ''}</td>
      `;

      if (idx === 0) {
        const blankTimeCol = d.isWeekend || d.isOff || !d.showActualForDay;
        bodyRowsHtml += `
          <td rowspan="${rowSpan}" class="border border-slate-600 px-1 py-0.5 text-left text-[9.5px] leading-tight break-words">${d.noteText || ''}</td>
          <td rowspan="${rowSpan}" class="border border-slate-600 px-0.5 py-0.5 text-center">${blankTimeCol ? '' : fmtN(d.dayInternal)}</td>
          <td rowspan="${rowSpan}" class="border border-slate-600 px-0.5 py-0.5 text-center">${blankTimeCol ? '' : fmtN(d.dayExternal)}</td>
          <td rowspan="${rowSpan}" class="border border-slate-600 px-0.5 py-0.5 text-center">${blankTimeCol ? '' : fmtN(d.dayCoop)}</td>
          <td rowspan="${rowSpan}" class="border border-slate-600 px-0.5 py-0.5 text-center">${blankTimeCol ? '' : fmtN(d.dayTransport)}</td>
          <td rowspan="${rowSpan}" class="border border-slate-600 px-0.5 py-0.5 text-center font-bold">${blankTimeCol ? '' : fmtN(d.dayTotal)}</td>
        `;
      }
      bodyRowsHtml += `</tr>`;
    });
  });

  return `
    <div class="report-sheet box-border bg-white text-slate-900 mx-auto max-w-[1040px] p-4 sm:p-5">
      <h2 class="text-center text-lg sm:text-xl font-black tracking-tight mb-3">
        주간활동서비스 (${data.year}년 ${data.month}월) 활동계획서 및 활동기록지
      </h2>

      <!-- 상단 메타 요약 표 (기존 서식 원형 유지) -->
      <table class="w-full table-fixed border-collapse border border-slate-700 text-[11px] mb-3">
        <tbody>
          <tr>
            <th class="border border-slate-500 bg-slate-100 px-2 py-1 w-[12%]">작성자</th>
            <td class="border border-slate-500 px-2 py-1 w-[38%]">${data.assignedStaffName || '-'}</td>
            <th class="border border-slate-500 bg-slate-100 px-2 py-1 w-[20%]">작성일자</th>
            <td colspan="2" class="border border-slate-500 px-2 py-1 text-center">${data.firstUseDateStr}</td>
          </tr>
          <tr>
            <th class="border border-slate-500 bg-slate-100 px-2 py-1">수급자(성명)</th>
            <td class="border border-slate-500 px-2 py-1 font-bold">${data.uName}</td>
            <th class="border border-slate-500 bg-emerald-100/80 px-2 py-1">프로그램 구분</th>
            <td class="border border-slate-500 bg-emerald-100/80 px-2 py-1 text-center">이용시간(계)</td>
            <td class="border border-slate-500 bg-emerald-100/80 px-2 py-1 text-center font-bold">${data.vType}</td>
          </tr>
          <tr>
            <th class="border border-slate-500 bg-slate-100 px-2 py-1">서비스 제공자</th>
            <td class="border border-slate-500 px-2 py-1">(제공인력) ${data.assignedStaffName || '-'} &nbsp;&nbsp; (대체인력) ${subText}</td>
            <th class="border border-slate-500 bg-slate-100 px-2 py-1">자체내부 프로그램</th>
            <td class="border border-slate-500 px-2 py-1 text-center">월 ( ${fmtN(data.totalInternal)} ) 시간</td>
            <td class="border border-slate-500 px-2 py-1 text-center">${data.pctInternal}%</td>
          </tr>
          <tr>
            <th class="border border-slate-500 bg-slate-100 px-2 py-1">수급시간</th>
            <td class="border border-slate-500 px-2 py-1">${check132} 월 132 시간 &nbsp;&nbsp;&nbsp; ${check176} 월 176 시간</td>
            <th class="border border-slate-500 bg-emerald-50 px-2 py-1">자체외부 프로그램</th>
            <td class="border border-slate-500 bg-emerald-50 px-2 py-1 text-center">월 ( ${fmtN(data.totalExternal)} ) 시간</td>
            <td class="border border-slate-500 bg-emerald-50 px-2 py-1 text-center">${data.pctExternal}%</td>
          </tr>
          <tr>
            <th class="border border-slate-500 bg-slate-100 px-2 py-1">총 계획시간</th>
            <td class="border border-slate-500 px-2 py-1 font-bold">월 ( ${fmtN(data.totalPlanHours)} ) 시간</td>
            <th class="border border-slate-500 bg-emerald-50 px-2 py-1">협력기관 프로그램</th>
            <td class="border border-slate-500 bg-emerald-50 px-2 py-1 text-center">월 ( ${fmtN(data.totalCoop)} ) 시간</td>
            <td class="border border-slate-500 bg-emerald-50 px-2 py-1 text-center">${data.pctCoop}%</td>
          </tr>
          <tr>
            <th rowspan="2" class="border border-slate-500 bg-slate-100 px-2 py-1">계획시간<br>축소사유</th>
            <td rowspan="2" class="border border-slate-500 px-2 py-1 align-middle">${data.reductionReason || ''}</td>
            <th class="border border-slate-500 bg-slate-100 px-2 py-1">송영서비스 (최대 22시간)</th>
            <td class="border border-slate-500 px-2 py-1 text-center">월 ( ${fmtN(data.totalTransport)} ) 시간</td>
            <td class="border border-slate-500 px-2 py-1 text-center">${data.pctTransport}%</td>
          </tr>
          <tr>
            <th class="border border-slate-500 bg-slate-200/80 px-2 py-1 font-bold">합계</th>
            <td class="border border-slate-500 bg-slate-200/80 px-2 py-1 text-center font-bold">월 ( ${fmtN(data.grandTotal)} ) 시간</td>
            <td class="border border-slate-500 bg-slate-200/80 px-2 py-1 text-center font-bold">${data.pctGrand}%</td>
          </tr>
        </tbody>
      </table>

      <!-- 일자별 활동계획 및 활동기록 표 -->
      <table class="w-full table-fixed border-collapse border border-slate-700 text-[10px]">
        <colgroup>
          <col style="width: 4.5%;">
          <col style="width: 3%;">
          <col style="width: 6%;">
          <col style="width: 8.5%;">
          <col style="width: 16%;">
          <col style="width: 5%;">
          <col style="width: 8.5%;">
          <col style="width: 16%;">
          <col style="width: 5%;">
          <col style="width: 12.5%;">
          <col style="width: 3%;">
          <col style="width: 3%;">
          <col style="width: 3%;">
          <col style="width: 3%;">
          <col style="width: 3%;">
        </colgroup>
        <thead class="bg-slate-200/80 font-bold">
          <tr>
            <th rowspan="2" class="border border-slate-600 px-0.5 py-1 whitespace-nowrap">날짜</th>
            <th rowspan="2" class="border border-slate-600 px-0.5 py-1 whitespace-nowrap">요일</th>
            <th rowspan="2" class="border border-slate-600 px-0.5 py-1">서비스<br>제공자</th>
            <th colspan="3" class="border border-slate-600 px-1 py-1">활동계획</th>
            <th colspan="3" class="border border-slate-600 px-1 py-1">활동기록</th>
            <th rowspan="2" class="border border-slate-600 px-1 py-1">특이사항</th>
            <th colspan="5" class="border border-slate-600 px-0.5 py-1">활동시간</th>
          </tr>
          <tr>
            <th class="border-t border-b border-l border-slate-600 border-r-0 px-0.5 py-0.5">시간</th>
            <th class="border-t border-b border-x-0 border-slate-600 px-0.5 py-0.5">프로그램명</th>
            <th class="border-t border-b border-r border-slate-600 border-l-0 px-0.5 py-0.5">구분</th>
            <th class="border-t border-b border-l border-slate-600 border-r-0 px-0.5 py-0.5">시간</th>
            <th class="border-t border-b border-x-0 border-slate-600 px-0.5 py-0.5">프로그램명</th>
            <th class="border-t border-b border-r border-slate-600 border-l-0 px-0.5 py-0.5">구분</th>
            <th class="border border-slate-600 px-0.5 py-0.5">내부</th>
            <th class="border border-slate-600 px-0.5 py-0.5">외부</th>
            <th class="border border-slate-600 px-0.5 py-0.5">협력</th>
            <th class="border border-slate-600 px-0.5 py-0.5">송영</th>
            <th class="border border-slate-600 px-0.5 py-0.5">합계</th>
          </tr>
        </thead>
        <tbody>
          ${bodyRowsHtml}
        </tbody>
        <tfoot class="bg-slate-200/80 font-black">
          <tr>
            <td colspan="10" class="border border-slate-600 px-2 py-1 text-center">합계</td>
            <td class="border border-slate-600 px-0.5 py-1 text-center">${fmtN(data.totalInternal)}</td>
            <td class="border border-slate-600 px-0.5 py-1 text-center">${fmtN(data.totalExternal)}</td>
            <td class="border border-slate-600 px-0.5 py-1 text-center">${fmtN(data.totalCoop)}</td>
            <td class="border border-slate-600 px-0.5 py-1 text-center">${fmtN(data.totalTransport)}</td>
            <td class="border border-slate-600 px-0.5 py-1 text-center">${fmtN(data.grandTotal)}</td>
          </tr>
        </tfoot>
      </table>

      <!-- 하단 안내 문구 및 서명란 -->
      <div class="mt-3 text-[10.5px] leading-relaxed text-slate-800 space-y-0.5">
        <p>※ 협력기관 이용 프로그램은 구분이 가능하도록 프로그램 옆에 (협) 표시를 해야합니다.</p>
        <p>※ 활동계획 변경 시 특이사항 란에 기재해야 합니다. (이용자 불참, 제공인력 변경, 프로그램 변경 등)</p>
        <p>※ 외부활동 계산: (자체 외부프로그램 + 협력기관 ) / 총 수급시간 &nbsp;&nbsp; * 계획시간 축소와 관계 없이 총 수급시간의 30% 이상 외부활동 실시</p>
      </div>

      <div class="mt-5 text-center text-sm font-bold">${data.year}년 ${data.month}월 ${data.lastDay}일</div>
      <div class="mt-4 flex flex-col items-end gap-3 text-sm font-bold pr-6">
        <div class="relative flex items-center">
          <span>제공기관명 : &nbsp; 안성시 발달장애인 활동센터 &nbsp;&nbsp; </span>
          <span class="relative inline-block">
            (인)
            <img src="stamp.png" alt="기관직인" class="pointer-events-none select-none" style="position:absolute; top:50%; left:50%; transform:translate(-50%,-50%); width:56px; height:56px; max-width:none; object-fit:contain; mix-blend-mode:multiply; opacity:0.92;">
          </span>
        </div>
        <div>이용자(혹은 보호자)명 : &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; (인)</div>
      </div>
    </div>
  `;
}

// 📌 [양식 2] 주간활동서비스 월간 활동계획서 (달력형 — 무조건 A4 1장 고정)
function renderMonthlyPlanPrintHTML(data) {
  const ym = data.ym;
  const firstDay = new Date(data.year, data.month - 1, 1);
  const lastDay = data.lastDay;
  const firstDow = firstDay.getDay();
  let emptyCells = 0;
  if (firstDow >= 2 && firstDow <= 5) emptyCells = firstDow - 1;

  const planObj = activityPlans?.[ym] || null;
  const hasLockedPlan = !!(planObj && planObj.dates);

  const weekdayList = [];
  for (let d = 1; d <= lastDay; d++) {
    const dt = new Date(data.year, data.month - 1, d);
    const dow = dt.getDay();
    if (dow === 0 || dow === 6) continue;
    weekdayList.push({ d, dow });
  }

  const totalCells = emptyCells + weekdayList.length;
  const totalWeeks = Math.max(1, Math.ceil(totalCells / 5));
  const trailingCells = totalWeeks * 5 - totalCells;

  let cellsHtml = '';
  for (let i = 0; i < emptyCells; i++) {
    cellsHtml += `<div class="border border-slate-300 bg-slate-50/70"></div>`;
  }

  weekdayList.forEach(({ d, dow }) => {
    const dateStr = `${ym}-${String(d).padStart(2, '0')}`;
    const dayName = DAY_NAMES[dow - 1];
    const actualDay = getActualDayDataByDate(dateStr);
    const planDay = hasLockedPlan ? (planObj.dates[dateStr] || null) : null;
    const isOff = !!(planDay?.isOffDay || actualDay?.isOffDay);
    const offNote = planDay?.offNote || actualDay?.offNote || '';

    const slots = !isOff ? getUserSlotsFromDayData(planDay, dateStr, dayName, data.uName, ym) : [];

    let bodyHtml = '';
    if (isOff) {
      bodyHtml = `<div class="h-full flex items-center justify-center text-rose-600 font-bold text-[11px]">${offNote || '휴무'}</div>`;
    } else {
      bodyHtml = TIME_SLOTS.map((slot, sIdx) => {
        const p = slots[sIdx];
        if (!p || !p.name) return '';
        return `
          <div class="border-b border-slate-200/70 last:border-b-0 py-[1.5px] leading-tight">
            <div class="text-[8.5px] font-bold text-slate-500 whitespace-nowrap">${p.start}~${p.end} (${p.hours})</div>
            <div class="text-[9.5px] font-bold text-slate-900 truncate">${formatReportProgName(p)}</div>
          </div>
        `;
      }).join('');
    }

    cellsHtml += `
      <div class="border border-slate-400 px-1.5 py-1 flex flex-col bg-white overflow-hidden">
        <div class="text-[10px] font-black text-slate-800 border-b border-slate-300 pb-0.5 mb-0.5 shrink-0">${data.month}/${d}</div>
        <div class="flex-1 overflow-hidden">${bodyHtml}</div>
      </div>
    `;
  });

  for (let i = 0; i < trailingCells; i++) {
    cellsHtml += `<div class="border border-slate-300 bg-slate-50/70"></div>`;
  }

  return `
    <div class="report-sheet box-border bg-white text-slate-900 mx-auto max-w-[1040px] p-3 sm:p-4 flex flex-col" style="height:275mm; max-height:275mm; page-break-inside:avoid; break-inside:avoid;">
      <h2 class="text-center text-lg sm:text-xl font-black tracking-tight mb-2 shrink-0">
        주간활동서비스 (${data.year}년 ${data.month}월) 활동계획서
      </h2>

      <!-- 상단 1줄 6칸 정보 표 -->
      <table class="w-full table-fixed border-collapse border border-slate-600 text-xs mb-2 shrink-0">
        <tr>
          <th class="border border-slate-600 bg-slate-200/80 px-2 py-1 w-[12%]">대상자</th>
          <td class="border border-slate-600 px-2 py-1 w-[21%] text-center font-black">${data.uName}</td>
          <th class="border border-slate-600 bg-slate-200/80 px-2 py-1 w-[12%]">제공인력</th>
          <td class="border border-slate-600 px-2 py-1 w-[21%] text-center font-bold">${data.assignedStaffName || '-'}</td>
          <th class="border border-slate-600 bg-slate-200/80 px-2 py-1 w-[10%]">구분</th>
          <td class="border border-slate-600 px-2 py-1 w-[24%] text-center font-bold">${data.vType}(${data.limit}시간)</td>
        </tr>
      </table>

      <div class="grid grid-cols-5 border-t border-l border-r border-slate-600 bg-sky-100/80 font-black text-xs text-center shrink-0">
        <div class="py-1 border-r border-slate-400">월</div>
        <div class="py-1 border-r border-slate-400">화</div>
        <div class="py-1 border-r border-slate-400">수</div>
        <div class="py-1 border-r border-slate-400">목</div>
        <div class="py-1">금</div>
      </div>
      <div class="flex-1 border-l border-b border-r border-slate-600" style="display:grid; grid-template-columns:repeat(5, minmax(0, 1fr)); grid-template-rows:repeat(${totalWeeks}, minmax(0, 1fr)); overflow:hidden;">
        ${cellsHtml}
      </div>
      <div class="pt-2 text-center text-sm font-black tracking-wide text-slate-900 shrink-0">
        안성시 발달장애인 활동센터
      </div>
    </div>
  `;
}

// 📌 [양식 3] 주간활동서비스 월별 관찰/상담일지 (상담일지 시트 원형)
function renderObservationLogPrintHTML(data) {
  let bodyRowsHtml = '';
  data.days.forEach(d => {
    const log = (typeof observationLogs !== 'undefined' && observationLogs?.[`${d.dateStr}__${data.uName}`]) || {};
    // 활동기록지와 동일하게 실제 참여한 프로그램(d.actual)만 표시 (결석·지각/조퇴로 빠진 시간 및 미업로드 일자 제외)
    const validActs = (d.isAbsentDay || !d.showActualForDay)
      ? []
      : (d.rows || []).map(r => r.actual).filter(x => x && x.name);
    const rowList = validActs.length > 0 ? validActs : [null];
    const rowSpan = rowList.length;
    const rowBg = d.isWeekend ? 'bg-slate-100/70' : (d.isOff ? 'bg-rose-50/40' : '');

    rowList.forEach((act, idx) => {
      const topBorderCls = idx === 0 ? 'border-t border-t-slate-600' : 'border-t-0';
      const bottomBorderCls = idx === rowSpan - 1 ? 'border-b border-b-slate-600' : 'border-b-0';
      const actTime = act ? `${act.start} ~ ${act.end}` : '';
      const actName = act ? formatReportProgName(act) : '';

      bodyRowsHtml += `<tr class="${rowBg}">`;
      if (idx === 0) {
        bodyRowsHtml += `
          <td rowspan="${rowSpan}" class="border border-slate-600 px-1 py-1 text-center font-bold whitespace-nowrap">${d.shortDate}</td>
          <td rowspan="${rowSpan}" class="border border-slate-600 px-1 py-1 text-center whitespace-nowrap ${d.dayLabel === '일' ? 'text-rose-600' : (d.dayLabel === '토' ? 'text-blue-600' : '')}">${d.dayLabel}</td>
        `;
      }
      bodyRowsHtml += `
        <td class="border-l border-l-slate-600 border-r-0 ${topBorderCls} ${bottomBorderCls} px-1 py-0.5 text-center whitespace-nowrap text-[9.5px] text-slate-700">${actTime}</td>
        <td class="border-l-0 border-r border-r-slate-600 ${topBorderCls} ${bottomBorderCls} px-1 py-0.5 text-left whitespace-nowrap overflow-hidden text-ellipsis">${actName}</td>
      `;
      if (idx === 0) {
        const autoObs = d.isAbsentDay ? '이용인 결석' : (d.providerOnVac ? '제공인력 휴가' : '');
        const obsDisplay = autoObs || (log.obs || '');
        const counselDisplay = autoObs ? '' : (log.counsel || '');
        const supportDisplay = autoObs ? '' : (log.support || '');
        bodyRowsHtml += `
          <td rowspan="${rowSpan}" class="border border-slate-600 px-1.5 py-1 text-left align-top whitespace-pre-wrap break-words leading-snug">${obsDisplay.replace(/</g, '&lt;')}</td>
          <td rowspan="${rowSpan}" class="border border-slate-600 px-1.5 py-1 text-left align-top whitespace-pre-wrap break-words leading-snug">${counselDisplay.replace(/</g, '&lt;')}</td>
          <td rowspan="${rowSpan}" class="border border-slate-600 px-1.5 py-1 text-left align-top whitespace-pre-wrap break-words leading-snug">${supportDisplay.replace(/</g, '&lt;')}</td>
        `;
      }
      bodyRowsHtml += `</tr>`;
    });
  });

  return `
    <div class="report-sheet box-border bg-white text-slate-900 mx-auto max-w-[1040px] p-4 sm:p-5">
      <h2 class="text-center text-lg sm:text-xl font-black tracking-tight mb-3">
        주간활동서비스 월별 관찰/상담일지 (${data.year}년 ${data.month}월)
      </h2>

      <table class="w-full table-fixed border-collapse border border-slate-700 text-xs mb-3">
        <tr>
          <th class="border border-slate-600 bg-slate-200/80 px-2 py-1.5 w-[14%]">수급자(성명)</th>
          <td class="border border-slate-600 px-2.5 py-1.5 w-[46%] font-black">${data.uName} <span class="font-bold text-slate-600">(${data.vType}, ${data.limit}시간)</span></td>
          <th class="border border-slate-600 bg-slate-200/80 px-2 py-1.5 w-[16%]">서비스 제공자</th>
          <td class="border border-slate-600 px-2.5 py-1.5 w-[24%] font-bold text-center">${data.assignedStaffName || '-'}</td>
        </tr>
      </table>

      <table class="w-full table-fixed border-collapse border border-slate-700 text-[10px]">
        <colgroup>
          <col style="width: 5%;">
          <col style="width: 3.5%;">
          <col style="width: 8.5%;">
          <col style="width: 14%;">
          <col style="width: 28%;">
          <col style="width: 20%;">
          <col style="width: 21%;">
        </colgroup>
        <thead class="bg-slate-200/80 font-bold">
          <tr>
            <th class="border border-slate-600 px-1 py-1.5 whitespace-nowrap">날짜</th>
            <th class="border border-slate-600 px-1 py-1.5 whitespace-nowrap">요일</th>
            <th colspan="2" class="border border-slate-600 px-1 py-1.5">활동내용</th>
            <th class="border border-slate-600 px-1 py-1.5">관찰내용</th>
            <th class="border border-slate-600 px-1 py-1.5">상담내용</th>
            <th class="border border-slate-600 px-1 py-1.5">지원해야 할 내용</th>
          </tr>
        </thead>
        <tbody>
          ${bodyRowsHtml}
        </tbody>
      </table>
    </div>
  `;
}

// 📌 [양식 4] 주간 프로그램 일정표 (오전 / 오후1 / 오후2 · 그룹 A~C + 사용 시 D · A4 가로 출력)
function renderWeeklySchedulePrintHTML(weekOffset) {
  if (typeof initScheduleForWeek === 'function') initScheduleForWeek(weekOffset);
  const weekInfo = getWeekInfo(weekOffset);
  const weekData = weeklySchedules[weekOffset] || [];

  const mainSlots = [];
  TIME_SLOTS.forEach((slot, sIdx) => {
    if (!slot.isSub) mainSlots.push({ slot, sIdx });
  });

  // 그룹별 참석자/제공인력 HTML 생성 (프로그램 탭 카드와 동일한 매칭·분리·개별배정 로직)
  const buildGroupAttendeesHtml = (group, dayName, slotKey, dateStr, ym) => {
    if (!group) return '';
    const lines = [];
    const displayedUsers = new Set();

    (group.matchedStaffNames || []).forEach(sName => {
      const isSeparated = (group.separatedStaffNames || []).includes(sName);
      const st = (staff || []).find(x => x.name === sName);
      const rawUsers = st && typeof getStaffMatchedUsersForMonth === 'function'
        ? getStaffMatchedUsersForMonth(st, ym)
        : [];
      const attending = rawUsers.filter(uName => {
        const uObj = (users || []).find(x => x.name === uName);
        if (!uObj || typeof isUserAttendingSlot !== 'function' || !isUserAttendingSlot(uObj, dayName, slotKey, dateStr)) return false;
        if (isSeparated) return (group.customUserNames || []).includes(uName);
        return true;
      });
      attending.forEach(uName => displayedUsers.add(uName));
      const isVac = typeof isStaffOnVacationOnDate === 'function' && isStaffOnVacationOnDate(sName, dateStr);
      const uText = attending.length > 0 ? attending.join(', ') : '없음';
      const sText = isVac ? `<span class="text-rose-600 line-through">${sName}</span><span class="text-rose-600 font-black">(휴)</span>` : sName;
      lines.push(`${uText} <span class="text-slate-500">/ ${sText}</span>`);
    });

    const standalone = (group.customUserNames || []).filter(uName => {
      if (displayedUsers.has(uName)) return false;
      const uObj = (users || []).find(x => x.name === uName);
      return uObj && uObj.status !== '종료';
    });
    if (standalone.length > 0) {
      lines.push(`${standalone.join(', ')} <span class="text-slate-400">(개별)</span>`);
    }

    return lines.join('<br>');
  };

  let bodyRowsHtml = '';
  mainSlots.forEach(({ slot, sIdx }) => {
    // 기본 3개 그룹(A/B/C) 출력, 그룹D에 프로그램명이나 인원이 있으면 4행으로 자동 확장
    const hasGroupD = DAY_NAMES.some((_, dIdx) => {
      const day = weekData[dIdx];
      if (!day || day.isOffDay) return false;
      const gD = day.slots?.[sIdx]?.groups?.[3];
      return gD && ((gD.name || '').trim() || (gD.matchedStaffNames || []).length > 0 || (gD.customUserNames || []).length > 0);
    });
    const rowCount = hasGroupD ? 4 : 3;

    for (let gIdx = 0; gIdx < rowCount; gIdx++) {
      bodyRowsHtml += `<tr>`;
      if (gIdx === 0) {
        bodyRowsHtml += `
          <td rowspan="${rowCount}" class="border border-slate-700 bg-slate-100 text-center font-black text-[11px] align-middle px-0.5 py-1.5 leading-tight">
            <div>${slot.key}</div>
            <div class="text-[9px] font-bold text-slate-500 mt-0.5 whitespace-nowrap">${slot.shortName}</div>
          </td>
        `;
      }

      DAY_NAMES.forEach((dayName, dIdx) => {
        const day = weekData[dIdx];
        const dateStr = weekInfo.dayFullDates[dIdx];
        const ym = dateStr.substring(0, 7);

        if (day?.isOffDay) {
          if (gIdx === 0) {
            bodyRowsHtml += `
              <td rowspan="${rowCount}" class="border border-slate-700 bg-rose-50/70 text-center text-rose-700 font-black text-xs align-middle px-1.5 py-2">
                ${(day.offNote || '휴무').replace(/</g, '&lt;')}
              </td>
            `;
          }
          return;
        }

        const group = day?.slots?.[sIdx]?.groups?.[gIdx] || null;
        const gLabel = group?.id || ['A', 'B', 'C', 'D'][gIdx];
        const rawProgName = (group?.name || '').trim();
        const cleanProgName = (group?.locType === '협력')
          ? rawProgName.replace(/\s*\(협\)\s*/g, '').trim()
          : rawProgName;
        const locBadge = (cleanProgName && group?.locType && group.locType !== '내부')
          ? `<span class="text-[9.5px] font-bold ml-0.5 ${group.locType === '외부' ? 'text-emerald-700' : 'text-rose-700'}">[${group.locType}]</span>`
          : '';
        const attendeesHtml = buildGroupAttendeesHtml(group, dayName, slot.key, dateStr, ym);
        const hasContent = !!(cleanProgName || attendeesHtml);

        bodyRowsHtml += `
          <td class="border border-slate-700 px-1.5 py-1.5 align-top text-left leading-[1.3]">
            ${hasContent ? `
              <div class="text-[11px] font-black text-slate-900 mb-0.5 leading-tight">
                <span class="text-blue-800 mr-0.5">그룹${gLabel}</span>${cleanProgName.replace(/</g, '&lt;')}${locBadge}
              </div>
              <div class="text-[10px] font-semibold text-slate-700 break-words leading-[1.3]">${attendeesHtml || '<span class="text-slate-300">-</span>'}</div>
            ` : `<div class="text-[10px] text-slate-300 h-7">&nbsp;</div>`}
          </td>
        `;
      });

      bodyRowsHtml += `</tr>`;
    }
  });

  return `
    <div class="report-sheet box-border bg-white text-slate-900 mx-auto max-w-[1000px] p-2.5 sm:p-3 flex flex-col" style="page-break-inside:avoid; break-inside:avoid;">
      <div class="text-center mb-2 shrink-0">
        <h2 class="text-lg sm:text-xl font-black tracking-tight">
          ${weekInfo.year}년 ${weekInfo.month}월 ${weekInfo.weekOfMonth}주차 주간 프로그램
          <span class="text-sm font-bold text-slate-500 ml-1">${weekInfo.sub}</span>
        </h2>
      </div>

      <table class="w-full table-fixed border-collapse border-2 border-slate-800">
        <colgroup>
          <col style="width: 5.5%;">
          <col style="width: 18.9%;">
          <col style="width: 18.9%;">
          <col style="width: 18.9%;">
          <col style="width: 18.9%;">
          <col style="width: 18.9%;">
        </colgroup>
        <thead class="bg-slate-200/80 text-xs font-black">
          <tr>
            <th class="border border-slate-700 px-0.5 py-1.5 whitespace-nowrap">구분</th>
            ${DAY_NAMES.map((dName, i) => `
              <th class="border border-slate-700 px-1 py-1.5">
                <span>${dName}</span>
                <span class="text-[10.5px] font-bold text-slate-600 ml-0.5">(${weekInfo.dayDates[i]})</span>
              </th>
            `).join('')}
          </tr>
        </thead>
        <tbody>
          ${bodyRowsHtml}
        </tbody>
      </table>

      <div class="mt-1.5 text-right text-[10px] font-bold text-slate-500 shrink-0">
        안성시 발달장애인 활동센터
      </div>
    </div>
  `;
}
