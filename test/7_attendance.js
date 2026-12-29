// =========================================================================
// [7번 모듈] 출결 및 바우처 집계 관리 (Attendance & Voucher Pivot Analytics)
// =========================================================================
// 💡 모듈 역할:
// 1. 바우처 시스템 다운로드 파일('결제승인~~.xlsx/.xls/.csv') 브라우저 파싱 및 월별 Firebase 동기화
//    - 시작시간 기준 실제 이용일 매핑 (1월 승인된 12월 소급결제 등 연도 경계 자동 보정)
//    - 승인취소 / 매입취소 자동 제외, 승인번호(no) 기준 중복 업로드 방지 및 상태 갱신
//    - 서비스유형 분류: 주간활동서비스 → 정상, 송영서비스 → 송영, 인정결제 → 인정
//    - 총시간('00530' 등) → 소수점 시간(5.5) 자동 변환
// 2. 이용인 바우처 구분(기본형 132h / 확장형 176h) 및 요일별 예외 기준시간 대비 지각·조퇴 / 결석 자동 판정
// 3. 월별 매칭(monthlyMatches) 및 휴가(vacationLogs) 연동 대체인력 투입 자동 감지
// 4. 한 화면 피벗 전환: [이용인별 일자표] / [이용인×제공인력] / [제공인력별 일자표] / [월간 소진율 요약]
// =========================================================================

let attPivotView = 'user';      // 'user' | 'user_staff' | 'staff' | 'summary'
let attStatusFilter = 'all';    // 'all' | 'short' | 'absent' | 'sub' | 'retro'

// 📌 소수점 시간 깔끔 포맷 헬퍼 (예: 8 -> "8", 5.5 -> "5.5", 0 -> "0")
function fmtHours(val, zeroAsDash = false) {
  const num = Number(val || 0);
  if (Math.abs(num) < 0.001) return zeroAsDash ? '-' : '0';
  const rounded = Math.round(num * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : String(rounded);
}

// 📌 월 변경 컨트롤러
function changeAttMonth(delta) {
  attMonth += delta;
  if (attMonth < 1) { attMonth = 12; attYear -= 1; }
  if (attMonth > 12) { attMonth = 1; attYear += 1; }
  renderAttendanceSection();
  if (typeof syncMainSwiperHeight === 'function') syncMainSwiperHeight(50);
}

// 📌 피벗 보기 축 변경
function setAttPivotView(view) {
  attPivotView = view;
  ['user', 'user_staff', 'staff', 'summary'].forEach(v => {
    const btn = document.getElementById(`attViewBtn-${v}`);
    if (!btn) return;
    btn.className = v === view
      ? "flex-1 sm:flex-none px-3.5 py-2 rounded-lg text-xs sm:text-sm font-black bg-blue-600 text-white shadow-xs whitespace-nowrap"
      : "flex-1 sm:flex-none px-3.5 py-2 rounded-lg text-xs sm:text-sm font-bold text-slate-600 hover:text-blue-700 whitespace-nowrap";
  });

  const metricBox = document.getElementById('attMetricToggles');
  if (metricBox) {
    if (view === 'summary') metricBox.classList.add('opacity-50', 'pointer-events-none');
    else metricBox.classList.remove('opacity-50', 'pointer-events-none');
  }

  renderAttendanceSection();
  if (typeof syncMainSwiperHeight === 'function') syncMainSwiperHeight(50);
}

// 📌 이상 상태 필터 변경
function setAttStatusFilter(filter) {
  attStatusFilter = filter;
  const styles = {
    all:    { on: "px-3 py-1.5 rounded-lg bg-slate-800 text-white font-black", off: "px-3 py-1.5 rounded-lg bg-slate-100 text-slate-600 hover:bg-slate-200 font-bold" },
    short:  { on: "px-3 py-1.5 rounded-lg bg-amber-600 text-white font-black shadow-xs", off: "px-3 py-1.5 rounded-lg bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100 font-bold" },
    absent: { on: "px-3 py-1.5 rounded-lg bg-rose-600 text-white font-black shadow-xs", off: "px-3 py-1.5 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100 font-bold" },
    sub:    { on: "px-3 py-1.5 rounded-lg bg-purple-600 text-white font-black shadow-xs", off: "px-3 py-1.5 rounded-lg bg-purple-50 text-purple-800 border border-purple-200 hover:bg-purple-100 font-bold" },
    retro:  { on: "px-3 py-1.5 rounded-lg bg-sky-600 text-white font-black shadow-xs", off: "px-3 py-1.5 rounded-lg bg-sky-50 text-sky-800 border border-sky-200 hover:bg-sky-100 font-bold" }
  };

  Object.keys(styles).forEach(k => {
    const btn = document.getElementById(`attFilter-${k}`);
    if (btn) btn.className = (k === filter) ? styles[k].on : styles[k].off;
  });

  renderAttendanceSection();
  if (typeof syncMainSwiperHeight === 'function') syncMainSwiperHeight(50);
}

function onAttOptionChange() {
  renderAttendanceSection();
  if (typeof syncMainSwiperHeight === 'function') syncMainSwiperHeight(50);
}


// =========================================================================
// [SECTION 1] 바우처 엑셀('결제승인~~') 파싱 & Firebase 저장
// =========================================================================

// 📌 '00530' 또는 '5시간30분' 포맷을 소수점 시간(5.5)으로 변환
function parseVoucherHours(raw) {
  if (raw === null || raw === undefined || raw === '') return 0;
  const str = String(raw).trim();

  const korMatch = str.match(/(\d+)\s*시간\s*(\d+)\s*분/);
  if (korMatch) {
    return parseInt(korMatch[1], 10) + (parseInt(korMatch[2], 10) / 60);
  }

  const digits = str.replace(/[^0-9]/g, '');
  if (!digits) return 0;

  // 3~5자리 HHMM / HHHMM 포맷 (예: '530' -> '00530' -> 5h 30m)
  const padded = digits.padStart(5, '0');
  const hh = parseInt(padded.slice(0, padded.length - 2), 10) || 0;
  const mm = parseInt(padded.slice(-2), 10) || 0;
  return Math.round((hh + mm / 60) * 100) / 100;
}

// 📌 승인일시 + 시작시간으로 실제 서비스 이용일자(YYYY-MM-DD) 및 시각(HH:MM) 추출
function extractUsageDateAndTime(approvedAtStr, startStr, endStr) {
  const apr = String(approvedAtStr || '').trim();
  const st = String(startStr || '').trim();
  const ed = String(endStr || '').trim();

  const aprMatch = apr.match(/(\d{4})[-./](\d{2})[-./](\d{2})/);
  if (!aprMatch) return null;
  const aprY = parseInt(aprMatch[1], 10);
  const aprM = parseInt(aprMatch[2], 10);

  let useY = aprY, useM = aprM, useD = parseInt(aprMatch[3], 10);
  let startTime = '', endTime = '';

  const fullStart = st.match(/(\d{4})[-./](\d{2})[-./](\d{2})\s*(\d{2}:\d{2})?/);
  const shortStart = st.match(/^(\d{2})[-./](\d{2})\s*(\d{2}:\d{2})?/);

  if (fullStart) {
    useY = parseInt(fullStart[1], 10);
    useM = parseInt(fullStart[2], 10);
    useD = parseInt(fullStart[3], 10);
    startTime = fullStart[4] || '';
  } else if (shortStart) {
    useM = parseInt(shortStart[1], 10);
    useD = parseInt(shortStart[2], 10);
    startTime = shortStart[3] || '';
    if (aprM === 1 && useM === 12) useY = aprY - 1;
    else if (aprM === 12 && useM === 1) useY = aprY + 1;
  }

  const endTimeMatch = ed.match(/(\d{2}:\d{2})\s*$/);
  if (endTimeMatch) endTime = endTimeMatch[1];

  const date = `${useY}-${String(useM).padStart(2, '0')}-${String(useD).padStart(2, '0')}`;
  const ym = `${useY}-${String(useM).padStart(2, '0')}`;
  return { date, ym, startTime, endTime };
}

// 📌 2차원 시트 행 배열에서 바우처 승인 레코드 추출
function parseVoucherSheetRows(rows) {
  if (!rows || rows.length === 0) return [];

  // 1) 헤더 행 탐색 ('승인일시' & '대상자명' 포함 행)
  let headerIdx = -1;
  let colMap = null;

  for (let i = 0; i < Math.min(15, rows.length); i++) {
    const norm = (rows[i] || []).map(c => String(c || '').replace(/\s+/g, ''));
    const aprCol = norm.findIndex(h => h.includes('승인일시'));
    const userCol = norm.findIndex(h => h.includes('대상자명'));
    if (aprCol !== -1 && userCol !== -1) {
      headerIdx = i;
      colMap = {
        approvedAt: aprCol,
        no: norm.findIndex(h => h.includes('승인번호')),
        payType: norm.findIndex(h => h.includes('결제구분')),
        svcType: norm.findIndex(h => h.includes('서비스유형')),
        userName: userCol,
        userBirth: norm.findIndex(h => h.includes('대상자생년월일')),
        userRatio: norm.findIndex(h => h.includes('대상자인원')),
        staffName: norm.findIndex(h => h.includes('제공인력명')),
        amount: norm.findIndex(h => h === '총금액' || h.includes('총금액')),
        hours: norm.findIndex(h => h === '총시간' || h.includes('총시간')),
        startTime: norm.findIndex(h => h.includes('시작시간')),
        endTime: norm.findIndex(h => h.includes('종료시간')),
        retroReason: norm.findIndex(h => h.includes('소급사유'))
      };
      break;
    }
  }

  // 헤더 없는 시트('불러오기' 형식) 폴백 감지
  if (!colMap) {
    const r0 = rows[0] || [];
    if (/^\d{4}-\d{2}-\d{2}/.test(String(r0[0] || '').trim())) {
      headerIdx = -1;
      colMap = {
        approvedAt: 0, no: 1, payType: 2, svcType: 4, userName: 5, userBirth: 6,
        userRatio: 7, staffName: 8, amount: 12, hours: 14, startTime: 16, endTime: 17, retroReason: 21
      };
    } else {
      return [];
    }
  }

  const parsed = [];
  for (let r = headerIdx + 1; r < rows.length; r++) {
    const row = rows[r];
    if (!row || row.length === 0) continue;

    const firstCell = String(row[0] || '').trim();
    if (firstCell === '합계' || firstCell === '총계') continue;

    const approvedAt = String(row[colMap.approvedAt] || '').trim();
    const no = String(row[colMap.no] || '').trim();
    const userName = String(row[colMap.userName] || '').trim();
    if (!approvedAt || !no || !userName) continue;

    const dtInfo = extractUsageDateAndTime(
      approvedAt,
      colMap.startTime !== -1 ? row[colMap.startTime] : '',
      colMap.endTime !== -1 ? row[colMap.endTime] : ''
    );
    if (!dtInfo) continue;

    const payType = String(row[colMap.payType] || '').trim() || '정상결제';
    const svcType = String(row[colMap.svcType] || '').trim() || '주간활동서비스';
    const isCancel = payType.includes('취소');
    const isRetro = payType.includes('소급');

    let cat = '정상';
    if (svcType.includes('송영')) cat = '송영';
    else if (svcType.includes('인정')) cat = '인정';

    const rawHours = parseVoucherHours(colMap.hours !== -1 ? row[colMap.hours] : 0);
    const hours = isCancel ? 0 : rawHours;
    const rawAmt = String(colMap.amount !== -1 ? (row[colMap.amount] ?? '0') : '0').replace(/[^0-9.-]/g, '');
    const amount = isCancel ? 0 : (parseInt(rawAmt, 10) || 0);

    parsed.push({
      no,
      approvedAt,
      date: dtInfo.date,
      ym: dtInfo.ym,
      payType,
      svcType,
      cat,
      isCancel,
      isRetro,
      userName,
      userRatio: colMap.userRatio !== -1 ? String(row[colMap.userRatio] || '').trim() : '',
      staffName: colMap.staffName !== -1 ? String(row[colMap.staffName] || '').trim() : '',
      amount,
      hours,
      rawHours,
      startTime: dtInfo.startTime,
      endTime: dtInfo.endTime,
      retroReason: colMap.retroReason !== -1 ? String(row[colMap.retroReason] || '').trim() : ''
    });
  }

  return parsed;
}

// 📌 파일 업로드 이벤트 핸들러 (복수 파일 지원 + 승인번호 기준 자동 병합/갱신)
async function handleVoucherFileUpload(event) {
  const files = Array.from(event.target.files || []);
  if (files.length === 0) return;

  if (typeof XLSX === 'undefined') {
    alert('엑셀 파서 라이브러리(SheetJS)가 로드되지 않았습니다. 새로고침 후 다시 시도해 주세요.');
    event.target.value = '';
    return;
  }

  let totalAdded = 0;
  let totalUpdated = 0;
  const touchedMonths = new Set();

  try {
    for (const file of files) {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array', raw: false });

      // 우선순위: '데이터' 또는 첫 번째 시트에서 승인 레코드 탐색
      let records = [];
      for (const sName of wb.SheetNames) {
        const ws = wb.Sheets[sName];
        const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
        const found = parseVoucherSheetRows(rows);
        if (found.length > records.length) {
          records = found;
        }
      }

      if (records.length === 0) {
        alert(`'${file.name}' 파일에서 바우처 승인 내역(승인일시/승인번호/대상자명)을 찾지 못했습니다.`);
        continue;
      }

      if (!attendanceRecords || typeof attendanceRecords !== 'object') {
        attendanceRecords = {};
      }

      records.forEach(rec => {
        const ym = rec.ym;
        delete rec.ym;
        touchedMonths.add(ym);

        if (!Array.isArray(attendanceRecords[ym])) {
          attendanceRecords[ym] = [];
        }

        const idx = attendanceRecords[ym].findIndex(x => x.no === rec.no);
        if (idx !== -1) {
          attendanceRecords[ym][idx] = rec;
          totalUpdated++;
        } else {
          attendanceRecords[ym].push(rec);
          totalAdded++;
        }
      });
    }

    if (touchedMonths.size > 0) {
      // 각 월 데이터 날짜·승인일시 순 정렬
      touchedMonths.forEach(ym => {
        attendanceRecords[ym].sort((a, b) => (a.date + a.startTime + a.no).localeCompare(b.date + b.startTime + b.no));
      });

      // 가장 최근 이용월로 자동 이동
      const latestYM = Array.from(touchedMonths).sort().pop();
      const [y, m] = latestYM.split('-').map(Number);
      attYear = y;
      attMonth = m;

      saveAll();
      renderAttendanceSection();
      alert(`바우처 데이터 반영 완료!\n- 대상 월: ${Array.from(touchedMonths).sort().join(', ')}\n- 신규 추가: ${totalAdded}건 / 기존 갱신: ${totalUpdated}건`);
    }
  } catch (err) {
    console.error('Voucher Excel Parse Error:', err);
    alert(`파일을 읽는 중 오류가 발생했습니다: ${err.message}`);
  } finally {
    event.target.value = '';
  }
}

// 📌 현재 선택된 월의 업로드 데이터 초기화
async function clearCurrentMonthAttendance() {
  const ym = `${attYear}-${String(attMonth).padStart(2, '0')}`;
  const list = attendanceRecords?.[ym] || [];
  if (list.length === 0) {
    return alert(`${attYear}년 ${attMonth}월에 저장된 바우처 데이터가 없습니다.`);
  }

  const ok = await showCustomConfirm(`${attYear}년 ${attMonth}월 바우처 출결 데이터(${list.length}건)를 모두 초기화하시겠습니까?`);
  if (!ok) return;

  delete attendanceRecords[ym];
  saveAll();
  renderAttendanceSection();
}


// =========================================================================
// [SECTION 2] 월간 데이터 가공, 출결(지각·조퇴/결석) 및 대체인력 판정 엔진
// =========================================================================

// 📌 특정 날짜(YYYY-MM-DD)에 특정 이용인의 기대 일 기준시간 및 대상 여부 산출
function getExpectedHoursForUserOnDate(uObj, dateStr, dayOfWeek, isCenterHoliday) {
  if (!uObj) return { active: true, expected: 6, reason: '' };
  if (dayOfWeek === 0 || dayOfWeek === 6) return { active: false, expected: 0, reason: '주말' };
  if (isCenterHoliday) return { active: false, expected: 0, reason: '휴무' };

  if (uObj.startDate && dateStr < uObj.startDate) {
    return { active: false, expected: 0, reason: '이용전' };
  }
  if (uObj.endDate && dateStr > uObj.endDate) {
    return { active: false, expected: 0, reason: '종료' };
  }
  if (uObj.status === '종료' && !uObj.endDate) {
    return { active: false, expected: 0, reason: '종료' };
  }

  const lStart = uObj.leaveInfo?.start || uObj.leaveStart || '';
  const lEnd = uObj.leaveInfo?.end || uObj.leaveEnd || '';
  if (lStart && lEnd && dateStr >= lStart && dateStr <= lEnd) {
    return { active: false, expected: 0, reason: '휴원' };
  }
  if (uObj.status === '휴원' && !lStart) {
    return { active: false, expected: 0, reason: '휴원' };
  }

  // 시간 구분이 '기타'(특정 요일만 이용)인 경우 불참 요일은 기준시간 0 처리
  const dayName = DAY_NAMES[dayOfWeek - 1];
  if (uObj.hoursType === '기타' && uObj.customSchedule && Array.isArray(uObj.customSchedule[dayName])) {
    if (uObj.customSchedule[dayName].length === 0) {
      return { active: false, expected: 0, reason: '미이용요일' };
    }
  }

  const vInfo = typeof getUserVoucherInfo === 'function'
    ? getUserVoucherInfo(uObj)
    : { dailyMap: { '월': 6, '화': 6, '수': 6, '목': 6, '금': 6 } };

  const expected = Number(vInfo.dailyMap[dayName] ?? 6);
  if (expected <= 0) return { active: false, expected: 0, reason: '미이용요일' };

  return { active: true, expected, reason: '' };
}

// 📌 선택된 연·월(attYear, attMonth)의 전체 집계 모델 생성
function buildMonthlyAttendanceModel(year, month) {
  const ym = `${year}-${String(month).padStart(2, '0')}`;
  const rawList = Array.isArray(attendanceRecords?.[ym]) ? attendanceRecords[ym] : [];
  const validList = rawList.filter(r => !r.isCancel);
  const cancelList = rawList.filter(r => r.isCancel);

  const monthFirstDate = new Date(year, month - 1, 1);
  const monthLastDate = new Date(year, month, 0);
  const totalDays = monthLastDate.getDate();

  // 업로드된 데이터의 최종 이용일자 (아직 업로드 안 된 이후 날짜를 결석으로 오판하지 않도록 보호)
  let maxUploadedDate = '';
  validList.forEach(r => {
    if (r.date > maxUploadedDate) maxUploadedDate = r.date;
  });

  // 1) 날짜 목록 구성
  const days = [];
  let workingDaysCount = 0;
  for (let d = 1; d <= totalDays; d++) {
    const dt = new Date(year, month - 1, d);
    const dow = dt.getDay();
    const isWeekend = (dow === 0 || dow === 6);
    const dateStr = `${ym}-${String(d).padStart(2, '0')}`;
    const hol = (!isWeekend && typeof getHolidayInfoOnDate === 'function')
      ? getHolidayInfoOnDate(dateStr)
      : { isOff: false, note: '' };
    if (!isWeekend && !hol.isOff) workingDaysCount++;

    days.push({
      day: d,
      dateStr,
      dow,
      dayLabel: ['일', '월', '화', '수', '목', '금', '토'][dow],
      isWeekend,
      isHoliday: hol.isOff,
      holidayNote: hol.note
    });
  }

  // 2) 해당 월 담당교사 매핑 조회
  const assignedStaffByUser = {};
  (staff || []).forEach(s => {
    if (s.role === '전담인력') return;
    const matched = typeof getStaffMatchedUsersForMonth === 'function'
      ? getStaffMatchedUsersForMonth(s, ym)
      : [];
    matched.forEach(uName => {
      assignedStaffByUser[uName] = s.name;
    });
  });

  // 3) 대상 이용인 목록 (등록된 활성 이용인 + 바우처 데이터에 등장한 이용인 합집합)
  const userNameSet = new Set();
  (users || []).forEach(u => {
    if (u.startDate && new Date(u.startDate) > new Date(year, month, 0, 23, 59, 59)) return;
    if (u.endDate && new Date(u.endDate) < monthFirstDate) return;
    if (u.status === '종료' && !u.endDate) return;
    userNameSet.add(u.name);
  });
  validList.forEach(r => userNameSet.add(r.userName));

  // 기존 등록 순서 유지 + 미등록자는 뒤에 가나다순
  const registeredOrder = (users || []).map(u => u.name);
  const userNames = Array.from(userNameSet).sort((a, b) => {
    const ia = registeredOrder.indexOf(a);
    const ib = registeredOrder.indexOf(b);
    if (ia !== -1 && ib !== -1) return ia - ib;
    if (ia !== -1) return -1;
    if (ib !== -1) return 1;
    return a.localeCompare(b, 'ko-KR');
  });

  // 4) 레코드 인덱싱 + 대체 판정
  const cellMap = {};          // `${dateStr}__${userName}` -> cell
  const pairCellMap = {};      // `${dateStr}__${userName}__${staffName}` -> cell
  const staffCellMap = {};     // `${dateStr}__${staffName}` -> cell
  const pairSet = new Map();   // `${userName}__${staffName}` -> { userName, staffName, isSub }
  const staffNameSet = new Set();

  validList.forEach(rec => {
    const assigned = assignedStaffByUser[rec.userName] || '';
    const staffObj = (staff || []).find(s => s.name === rec.staffName);
    const isDedicatedOrExternal = !staffObj || staffObj.role === '전담인력';
    const isSub = (assigned && rec.staffName && assigned !== rec.staffName) || (!assigned && isDedicatedOrExternal);
    const assignedOnLeave = (isSub && assigned && typeof isStaffOnVacationOnDate === 'function')
      ? isStaffOnVacationOnDate(assigned, rec.date)
      : false;

    const enriched = { ...rec, assignedStaff: assigned, isSub, assignedOnLeave };

    // A. 이용인×날짜 셀
    const uKey = `${rec.date}__${rec.userName}`;
    if (!cellMap[uKey]) {
      cellMap[uKey] = { normal: 0, transport: 0, recognized: 0, total: 0, amount: 0, hasSub: false, subStaffs: new Set(), hasRetro: false, records: [] };
    }
    const uc = cellMap[uKey];
    if (rec.cat === '정상') uc.normal += rec.hours;
    else if (rec.cat === '송영') uc.transport += rec.hours;
    else if (rec.cat === '인정') uc.recognized += rec.hours;
    uc.total += rec.hours;
    uc.amount += rec.amount;
    if (isSub) { uc.hasSub = true; uc.subStaffs.add(rec.staffName); }
    if (rec.isRetro) uc.hasRetro = true;
    uc.records.push(enriched);

    // B. (이용인×제공인력)×날짜 셀
    const pId = `${rec.userName}__${rec.staffName}`;
    if (!pairSet.has(pId)) {
      pairSet.set(pId, { userName: rec.userName, staffName: rec.staffName, isSub });
    }
    const pKey = `${rec.date}__${pId}`;
    if (!pairCellMap[pKey]) {
      pairCellMap[pKey] = { normal: 0, transport: 0, recognized: 0, total: 0, amount: 0, isSub, hasRetro: false, records: [] };
    }
    const pc = pairCellMap[pKey];
    if (rec.cat === '정상') pc.normal += rec.hours;
    else if (rec.cat === '송영') pc.transport += rec.hours;
    else if (rec.cat === '인정') pc.recognized += rec.hours;
    pc.total += rec.hours;
    pc.amount += rec.amount;
    if (rec.isRetro) pc.hasRetro = true;
    pc.records.push(enriched);

    // C. 제공인력×날짜 셀
    if (rec.staffName) {
      staffNameSet.add(rec.staffName);
      const sKey = `${rec.date}__${rec.staffName}`;
      if (!staffCellMap[sKey]) {
        staffCellMap[sKey] = { normal: 0, transport: 0, recognized: 0, total: 0, subHours: 0, amount: 0, hasSub: false, hasRetro: false, users: new Set(), records: [] };
      }
      const sc = staffCellMap[sKey];
      if (rec.cat === '정상') sc.normal += rec.hours;
      else if (rec.cat === '송영') sc.transport += rec.hours;
      else if (rec.cat === '인정') sc.recognized += rec.hours;
      sc.total += rec.hours;
      if (isSub) { sc.hasSub = true; sc.subHours += rec.hours; }
      if (rec.isRetro) sc.hasRetro = true;
      sc.amount += rec.amount;
      sc.users.add(rec.userName);
      sc.records.push(enriched);
    }
  });

  // 5) 이용인별 일일 출결 상태(정상/지각·조퇴/결석) 및 월간 합계 계산
  const userSummaries = {};
  let totalShortCount = 0;
  let totalAbsentCount = 0;
  let totalSubCount = 0;
  let totalRetroCount = 0;

  userNames.forEach(uName => {
    const uObj = (users || []).find(x => x.name === uName) || null;
    const vInfo = typeof getUserVoucherInfo === 'function'
      ? getUserVoucherInfo(uObj)
      : { voucherType: '기본형', monthlyLimit: 132, baseDaily: 6, stdDesc: '일 6h' };

    const sum = {
      userName: uName,
      uObj,
      vInfo,
      assignedStaff: assignedStaffByUser[uName] || '미매칭',
      normal: 0,
      transport: 0,
      recognized: 0,
      total: 0,
      amount: 0,
      attendDays: 0,
      shortCount: 0,
      absentCount: 0,
      subCount: 0,
      retroCount: 0
    };

    days.forEach(d => {
      const uKey = `${d.dateStr}__${uName}`;
      const cell = cellMap[uKey] || { normal: 0, transport: 0, recognized: 0, total: 0, amount: 0, hasSub: false, subStaffs: new Set(), hasRetro: false, records: [] };
      const expInfo = getExpectedHoursForUserOnDate(uObj, d.dateStr, d.dow, d.isHoliday);

      cell.expected = expInfo.expected;
      cell.inactiveReason = expInfo.reason;
      cell.status = 'none'; // 'ok' | 'short' | 'absent' | 'inactive' | 'untracked'
      cell.diffHours = 0;

      if (cell.total > 0) {
        sum.attendDays++;
        sum.normal += cell.normal;
        sum.transport += cell.transport;
        sum.recognized += cell.recognized;
        sum.total += cell.total;
        sum.amount += cell.amount;
        if (cell.hasSub) { sum.subCount++; totalSubCount++; }
        if (cell.hasRetro) { sum.retroCount++; totalRetroCount++; }

        if (expInfo.active && cell.total + 0.001 < expInfo.expected) {
          cell.status = 'short';
          cell.diffHours = Math.round((cell.total - expInfo.expected) * 100) / 100;
          sum.shortCount++;
          totalShortCount++;
        } else {
          cell.status = 'ok';
        }
      } else {
        if (!expInfo.active) {
          cell.status = 'inactive';
        } else if (maxUploadedDate && d.dateStr <= maxUploadedDate) {
          cell.status = 'absent';
          sum.absentCount++;
          totalAbsentCount++;
        } else {
          cell.status = 'untracked';
        }
      }

      cellMap[uKey] = cell;
    });

    sum.remainHours = Math.round((vInfo.monthlyLimit - sum.total) * 100) / 100;
    sum.usageRate = vInfo.monthlyLimit > 0 ? Math.round((sum.total / vInfo.monthlyLimit) * 1000) / 10 : 0;
    userSummaries[uName] = sum;
  });

  // 6) (이용인×제공인력) 정렬: 이용인 순 -> 담당교사 먼저, 대체인력 뒤
  const sortedPairs = Array.from(pairSet.values()).sort((a, b) => {
    const ua = userNames.indexOf(a.userName);
    const ub = userNames.indexOf(b.userName);
    if (ua !== ub) return ua - ub;
    if (a.isSub !== b.isSub) return a.isSub ? 1 : -1;
    return a.staffName.localeCompare(b.staffName, 'ko-KR');
  });

  // 7) 제공인력 정렬: 정식 제공인력 -> 전담인력 -> 외부 대체인력
  const sortedStaffNames = Array.from(staffNameSet).sort((a, b) => {
    const sa = (staff || []).find(s => s.name === a);
    const sb = (staff || []).find(s => s.name === b);
    const rank = s => (!s ? 2 : (s.role === '전담인력' ? 1 : 0));
    if (rank(sa) !== rank(sb)) return rank(sa) - rank(sb);
    return a.localeCompare(b, 'ko-KR');
  });

  const totalNormal = validList.filter(r => r.cat === '정상').reduce((acc, r) => acc + r.hours, 0);
  const totalTransport = validList.filter(r => r.cat === '송영').reduce((acc, r) => acc + r.hours, 0);
  const totalRecognized = validList.filter(r => r.cat === '인정').reduce((acc, r) => acc + r.hours, 0);
  const totalHours = totalNormal + totalTransport + totalRecognized;
  const totalAmount = validList.reduce((acc, r) => acc + r.amount, 0);

  return {
    ym,
    rawCount: rawList.length,
    validCount: validList.length,
    cancelCount: cancelList.length,
    workingDaysCount,
    maxUploadedDate,
    days,
    userNames,
    userSummaries,
    sortedPairs,
    sortedStaffNames,
    cellMap,
    pairCellMap,
    staffCellMap,
    assignedStaffByUser,
    kpi: {
      totalNormal,
      totalTransport,
      totalRecognized,
      totalHours,
      totalAmount,
      totalShortCount,
      totalAbsentCount,
      totalSubCount,
      totalRetroCount
    }
  };
}


// =========================================================================
// [SECTION 3] 메인 피벗 화면 & KPI 렌더링
// =========================================================================

let lastAttendanceModel = null;

function renderAttendanceSection() {
  const titleEl = document.getElementById('attMonthTitle');
  if (titleEl) titleEl.innerText = `${attYear}년 ${attMonth}월 출결·바우처 관리`;

  const wrapper = document.getElementById('attPivotTableWrapper');
  const kpiBox = document.getElementById('attKpiContainer');
  if (!wrapper || !kpiBox) return;

  const model = buildMonthlyAttendanceModel(attYear, attMonth);
  lastAttendanceModel = model;

  const workBadge = document.getElementById('attWorkingDaysBadge');
  if (workBadge) {
    workBadge.innerText = `근무일 ${model.workingDaysCount}일${model.maxUploadedDate ? ` · 최종집계 ${model.maxUploadedDate.slice(5)}` : ''}`;
  }

  // 평균 바우처 소진율 계산
  const activeUsersForAvg = model.userNames.map(n => model.userSummaries[n]).filter(s => s.total > 0 || s.uObj);
  const totalQuotaSum = activeUsersForAvg.reduce((a, s) => a + (s.vInfo?.monthlyLimit || 132), 0);
  const avgRate = totalQuotaSum > 0 ? Math.round((model.kpi.totalHours / totalQuotaSum) * 1000) / 10 : 0;

  // 1) KPI 카드 렌더링 (클릭 시 즉시 해당 이상 필터로 전환)
  kpiBox.innerHTML = `
    <div class="bg-white rounded-2xl p-3.5 border border-slate-200 shadow-2xs">
      <span class="text-[11px] font-bold text-slate-400 block">총 결제시간 (정상/송영/인정)</span>
      <div class="text-base sm:text-lg font-black text-blue-700 mt-0.5">${fmtHours(model.kpi.totalHours)}시간</div>
      <span class="text-[11px] font-bold text-slate-500">${fmtHours(model.kpi.totalNormal)} / ${fmtHours(model.kpi.totalTransport)} / ${fmtHours(model.kpi.totalRecognized)}</span>
    </div>
    <div class="bg-white rounded-2xl p-3.5 border border-slate-200 shadow-2xs">
      <span class="text-[11px] font-bold text-slate-400 block">승인 건수 · 총 금액</span>
      <div class="text-base sm:text-lg font-black text-slate-900 mt-0.5">${model.kpi.totalAmount.toLocaleString()}원</div>
      <span class="text-[11px] font-bold text-slate-500">유효 ${model.validCount}건${model.cancelCount ? ` (취소 ${model.cancelCount}건 제외)` : ''}</span>
    </div>
    <div onclick="setAttPivotView('summary')" class="bg-white rounded-2xl p-3.5 border border-indigo-200 bg-indigo-50/30 shadow-2xs cursor-pointer hover:bg-indigo-50 transition-all">
      <span class="text-[11px] font-bold text-indigo-600 block">전체 바우처 소진율</span>
      <div class="text-base sm:text-lg font-black text-indigo-800 mt-0.5">${avgRate}%</div>
      <span class="text-[11px] font-bold text-indigo-500">${fmtHours(model.kpi.totalHours)} / ${totalQuotaSum}h (요약보기)</span>
    </div>
    <div onclick="setAttStatusFilter(attStatusFilter === 'short' ? 'all' : 'short')" class="bg-white rounded-2xl p-3.5 border ${attStatusFilter === 'short' ? 'border-amber-500 ring-2 ring-amber-200' : 'border-amber-200'} bg-amber-50/30 shadow-2xs cursor-pointer hover:bg-amber-50 transition-all">
      <span class="text-[11px] font-bold text-amber-700 block">지각 / 조퇴 (기준미달)</span>
      <div class="text-base sm:text-lg font-black text-amber-800 mt-0.5">${model.kpi.totalShortCount}건</div>
      <span class="text-[11px] font-bold text-amber-600">클릭하여 필터</span>
    </div>
    <div onclick="setAttStatusFilter(attStatusFilter === 'absent' ? 'all' : 'absent')" class="bg-white rounded-2xl p-3.5 border ${attStatusFilter === 'absent' ? 'border-rose-500 ring-2 ring-rose-200' : 'border-rose-200'} bg-rose-50/30 shadow-2xs cursor-pointer hover:bg-rose-50 transition-all">
      <span class="text-[11px] font-bold text-rose-700 block">결석 (결제 없음)</span>
      <div class="text-base sm:text-lg font-black text-rose-700 mt-0.5">${model.kpi.totalAbsentCount}건</div>
      <span class="text-[11px] font-bold text-rose-500">클릭하여 필터</span>
    </div>
    <div onclick="setAttStatusFilter(attStatusFilter === 'sub' ? 'all' : 'sub')" class="bg-white rounded-2xl p-3.5 border ${attStatusFilter === 'sub' ? 'border-purple-500 ring-2 ring-purple-200' : 'border-purple-200'} bg-purple-50/30 shadow-2xs cursor-pointer hover:bg-purple-50 transition-all">
      <span class="text-[11px] font-bold text-purple-700 block">대체투입 · 소급결제</span>
      <div class="text-base sm:text-lg font-black text-purple-800 mt-0.5">대체 ${model.kpi.totalSubCount} · 소급 ${model.kpi.totalRetroCount}</div>
      <span class="text-[11px] font-bold text-purple-600">클릭하여 대체 필터</span>
    </div>
  `;

  // 데이터 미업로드 안내
  if (model.validCount === 0) {
    wrapper.innerHTML = `
      <div class="p-10 text-center space-y-3">
        <div class="w-14 h-14 bg-blue-50 text-blue-600 rounded-2xl mx-auto flex items-center justify-center text-2xl">
          <i class="fa-solid fa-file-excel"></i>
        </div>
        <h3 class="text-base sm:text-lg font-black text-slate-800">${attYear}년 ${attMonth}월에 업로드된 바우처 승인 데이터가 없습니다.</h3>
        <p class="text-xs sm:text-sm font-bold text-slate-400">상단의 <strong class="text-blue-600">[바우처 엑셀 불러오기]</strong> 버튼을 눌러 전자바우처 시스템에서 내려받은 <code class="bg-slate-100 px-1.5 py-0.5 rounded text-slate-700">결제승인~~.xlsx</code> 파일을 선택해 주세요.</p>
      </div>
    `;
    return;
  }

  const opts = {
    showNormal: document.getElementById('attChkNormal')?.checked ?? true,
    showTransport: document.getElementById('attChkTransport')?.checked ?? true,
    showRecognized: document.getElementById('attChkRecognized')?.checked ?? true,
    hideWeekend: document.getElementById('attChkHideWeekend')?.checked ?? true,
    showBadges: document.getElementById('attChkBadges')?.checked ?? true,
    query: (document.getElementById('attSearchInput')?.value || '').trim().toLowerCase(),
    filter: attStatusFilter
  };

  if (attPivotView === 'user') {
    wrapper.innerHTML = renderUserDateMatrixHTML(model, opts);
  } else if (attPivotView === 'user_staff') {
    wrapper.innerHTML = renderUserStaffDateMatrixHTML(model, opts);
  } else if (attPivotView === 'staff') {
    wrapper.innerHTML = renderStaffDateMatrixHTML(model, opts);
  } else {
    wrapper.innerHTML = renderMonthlySummaryTableHTML(model, opts);
  }
}

// 📌 선택된 표시열(정상/송영/인정) 목록 반환 (모두 해제 시 '합계' 1열 자동 표시)
function getActiveMetricCols(opts) {
  const cols = [];
  if (opts.showNormal) cols.push({ key: 'normal', label: '정상' });
  if (opts.showTransport) cols.push({ key: 'transport', label: '송영' });
  if (opts.showRecognized) cols.push({ key: 'recognized', label: '인정' });
  if (cols.length === 0) cols.push({ key: 'total', label: '합계' });
  return cols;
}

// 📌 셀 상태 필터 매칭 여부 확인
function cellMatchesFilter(cell, filter) {
  if (!cell || filter === 'all') return true;
  if (filter === 'short') return cell.status === 'short';
  if (filter === 'absent') return cell.status === 'absent';
  if (filter === 'sub') return !!cell.hasSub || !!cell.isSub;
  if (filter === 'retro') return !!cell.hasRetro;
  return true;
}

// 📌 [VIEW 1] 이용인별 일자표 (엑셀 '집계' 상단 표 + 지각/조퇴/결석/대체/소진율 통합)
function renderUserDateMatrixHTML(model, opts) {
  const mCols = getActiveMetricCols(opts);
  const span = mCols.length;

  let targetUsers = model.userNames.filter(uName => {
    const sum = model.userSummaries[uName];
    if (opts.query) {
      const matchName = uName.toLowerCase().includes(opts.query) || (sum.assignedStaff || '').toLowerCase().includes(opts.query);
      if (!matchName) return false;
    }
    if (opts.filter !== 'all') {
      return model.days.some(d => cellMatchesFilter(model.cellMap[`${d.dateStr}__${uName}`], opts.filter));
    }
    return true;
  });

  if (targetUsers.length === 0) {
    return `<div class="p-8 text-center text-slate-400 font-bold">조건에 해당하는 이용인이 없습니다.</div>`;
  }

  const visibleDays = model.days.filter(d => {
    if (opts.hideWeekend && d.isWeekend) return false;
    if (opts.filter !== 'all') {
      return targetUsers.some(uName => cellMatchesFilter(model.cellMap[`${d.dateStr}__${uName}`], opts.filter));
    }
    return true;
  });

  let html = `
    <div class="overflow-auto max-h-[72vh]">
      <table class="w-full text-xs border-collapse text-center whitespace-nowrap">
        <thead class="sticky top-0 z-30 bg-slate-100 text-slate-800 shadow-2xs">
          <tr>
            <th rowspan="2" class="sticky left-0 z-40 bg-slate-100 p-2.5 border-b border-r border-slate-300 font-black min-w-[62px]">날짜</th>
            <th rowspan="2" class="sticky left-[62px] z-40 bg-slate-100 p-2 border-b border-r-2 border-slate-300 font-black min-w-[38px]">요일</th>
            ${targetUsers.map(uName => {
              const sum = model.userSummaries[uName];
              const vBadge = sum.vInfo.voucherType === '확장형' ? 'text-indigo-700' : 'text-emerald-700';
              return `
                <th colspan="${span}" class="p-2 border-b border-r-2 border-slate-300 bg-slate-50">
                  <div class="font-black text-slate-900 text-xs sm:text-sm">${uName}</div>
                  <div class="text-[10px] font-bold text-slate-500">${sum.assignedStaff} · <span class="${vBadge}">${sum.vInfo.monthlyLimit}h</span></div>
                </th>
              `;
            }).join('')}
          </tr>
          <tr>
            ${targetUsers.map(() => mCols.map((mc, idx) => `
              <th class="px-2 py-1.5 bg-slate-100 border-b ${idx === span - 1 ? 'border-r-2 border-slate-300' : 'border-r border-slate-200'} text-[11px] font-extrabold text-slate-600 min-w-[40px]">${mc.label}</th>
            `).join('')).join('')}
          </tr>
        </thead>
        <tbody class="divide-y divide-slate-200">
  `;

  visibleDays.forEach(d => {
    const rowBg = d.isHoliday ? 'bg-rose-50/50' : (d.isWeekend ? 'bg-slate-50/80 text-slate-400' : 'bg-white hover:bg-blue-50/20');
    const dayColor = (d.dow === 0 || d.isHoliday) ? 'text-rose-600 font-black' : (d.dow === 6 ? 'text-blue-600 font-black' : 'text-slate-700 font-bold');

    html += `<tr class="${rowBg}">`;
    html += `<td class="sticky left-0 z-20 ${d.isHoliday ? 'bg-rose-50' : (d.isWeekend ? 'bg-slate-50' : 'bg-white')} px-2 py-1.5 border-r border-slate-200 font-black text-slate-800">${d.dateStr.slice(5)}</td>`;
    html += `<td class="sticky left-[62px] z-20 ${d.isHoliday ? 'bg-rose-50' : (d.isWeekend ? 'bg-slate-50' : 'bg-white')} px-1.5 py-1.5 border-r-2 border-slate-300 ${dayColor}" title="${d.holidayNote || ''}">${d.isHoliday ? '휴무' : d.dayLabel}</td>`;

    targetUsers.forEach(uName => {
      const cell = model.cellMap[`${d.dateStr}__${uName}`];
      const isMatch = cellMatchesFilter(cell, opts.filter);
      const dimClass = (!isMatch && opts.filter !== 'all') ? 'opacity-25' : '';

      let cellBg = '';
      if (cell.status === 'absent') cellBg = 'bg-rose-50/90';
      else if (cell.status === 'short') cellBg = 'bg-amber-50/90';
      else if (cell.hasSub) cellBg = 'bg-purple-50/60';

      // 결석이고 표시값이 모두 0일 때 한눈에 보이도록 처리
      if (cell.status === 'absent' && opts.showBadges) {
        html += `<td colspan="${span}" onclick="openAttendanceDetailModal('${d.dateStr}', '${uName}', '')" class="${cellBg} ${dimClass} px-1.5 py-1.5 border-r-2 border-slate-300 cursor-pointer hover:brightness-95"><span class="text-[11px] font-black text-rose-600 bg-rose-100 px-2 py-0.5 rounded-full">결석</span></td>`;
        return;
      }

      if (cell.status === 'inactive' && cell.total === 0 && d.isHoliday) {
        html += `<td colspan="${span}" class="px-1.5 py-1.5 border-r-2 border-slate-300 text-[10px] font-bold text-rose-400">${d.holidayNote || '휴무'}</td>`;
        return;
      }

      mCols.forEach((mc, idx) => {
        const val = cell[mc.key] || 0;
        const isLast = idx === span - 1;
        let badges = '';
        if (opts.showBadges && idx === 0) {
          if (cell.status === 'short') badges += `<span class="ml-0.5 text-[9px] font-black text-amber-800 bg-amber-200/80 px-1 rounded" title="기준 ${cell.expected}h 대비 ${cell.diffHours}h">${cell.diffHours}h</span>`;
          if (cell.hasSub) badges += `<span class="ml-0.5 text-[9px] font-black text-purple-800 bg-purple-200/80 px-1 rounded" title="대체: ${Array.from(cell.subStaffs).join(', ')}">대체</span>`;
          if (cell.hasRetro) badges += `<span class="ml-0.5 text-[9px] font-black text-sky-800 bg-sky-200/80 px-1 rounded">소급</span>`;
        }

        html += `
          <td onclick="openAttendanceDetailModal('${d.dateStr}', '${uName}', '')"
              class="${cellBg} ${dimClass} px-1.5 py-1.5 ${isLast ? 'border-r-2 border-slate-300' : 'border-r border-slate-100'} cursor-pointer hover:bg-blue-100/50 ${val > 0 ? 'font-black text-slate-900' : 'text-slate-300'}">
            ${fmtHours(val, d.isWeekend)}${badges}
          </td>
        `;
      });
    });

    html += `</tr>`;
  });

  // 하단 합계 / 총시간 / 소진율 요약 푸터
  html += `
        </tbody>
        <tfoot class="bg-slate-100 border-t-2 border-slate-300 font-black text-slate-900">
          <tr>
            <td colspan="2" class="sticky left-0 z-20 bg-slate-100 p-2 border-r-2 border-slate-300">항목 합계</td>
            ${targetUsers.map(uName => {
              const sum = model.userSummaries[uName];
              return mCols.map((mc, idx) => `
                <td class="p-2 ${idx === span - 1 ? 'border-r-2 border-slate-300' : 'border-r border-slate-200'} text-blue-800">${fmtHours(sum[mc.key])}</td>
              `).join('');
            }).join('')}
          </tr>
          <tr class="bg-blue-50/70 border-t border-slate-200">
            <td colspan="2" class="sticky left-0 z-20 bg-blue-50 p-2 border-r-2 border-slate-300 text-blue-900">총 이용시간</td>
            ${targetUsers.map(uName => {
              const sum = model.userSummaries[uName];
              return `<td colspan="${span}" class="p-2 border-r-2 border-slate-300 text-sm font-black text-blue-700">${fmtHours(sum.total)}h</td>`;
            }).join('')}
          </tr>
          <tr class="bg-indigo-50/60 border-t border-slate-200">
            <td colspan="2" class="sticky left-0 z-20 bg-indigo-50 p-2 border-r-2 border-slate-300 text-indigo-900">한도 소진율</td>
            ${targetUsers.map(uName => {
              const sum = model.userSummaries[uName];
              const over = sum.total > sum.vInfo.monthlyLimit;
              return `
                <td colspan="${span}" class="p-2 border-r-2 border-slate-300 text-xs ${over ? 'text-rose-700 bg-rose-100/60' : 'text-indigo-800'}">
                  <div>${sum.usageRate}%</div>
                  <div class="text-[10px] font-bold text-slate-500">(잔여 ${fmtHours(sum.remainHours)}h)</div>
                </td>
              `;
            }).join('')}
          </tr>
          <tr class="bg-white border-t border-slate-200 text-[11px]">
            <td colspan="2" class="sticky left-0 z-20 bg-slate-50 p-2 border-r-2 border-slate-300 text-slate-700">출결·대체</td>
            ${targetUsers.map(uName => {
              const sum = model.userSummaries[uName];
              return `
                <td colspan="${span}" class="p-1.5 border-r-2 border-slate-300 font-bold text-slate-600">
                  출석 ${sum.attendDays}일
                  ${sum.shortCount ? `<span class="text-amber-700 block">조퇴·지각 ${sum.shortCount}</span>` : ''}
                  ${sum.absentCount ? `<span class="text-rose-600 block">결석 ${sum.absentCount}</span>` : ''}
                  ${sum.subCount ? `<span class="text-purple-700 block">대체 ${sum.subCount}</span>` : ''}
                </td>
              `;
            }).join('')}
          </tr>
        </tfoot>
      </table>
    </div>
  `;

  return html;
}

// 📌 [VIEW 2] 이용인 × 제공인력 일자표 (엑셀 '집계' 하단 표 + 우측 대체인력 일자별 투입표 자동 통합)
function renderUserStaffDateMatrixHTML(model, opts) {
  const mCols = getActiveMetricCols(opts);
  const span = mCols.length;

  const targetPairs = model.sortedPairs.filter(p => {
    if (opts.query) {
      if (!p.userName.toLowerCase().includes(opts.query) && !p.staffName.toLowerCase().includes(opts.query)) return false;
    }
    if (opts.filter === 'sub' && !p.isSub) return false;
    if (opts.filter === 'retro') {
      return model.days.some(d => model.pairCellMap[`${d.dateStr}__${p.userName}__${p.staffName}`]?.hasRetro);
    }
    return true;
  });

  if (targetPairs.length === 0) {
    return `<div class="p-8 text-center text-slate-400 font-bold">조건에 해당하는 (이용인 × 제공인력) 결제 조합이 없습니다.</div>`;
  }

  // 대체 투입된 적 있는 인력 목록 추출 (엑셀 우측 DX~DZ '대체' 확인 열 자동 재현)
  const subStaffList = Array.from(new Set(model.sortedPairs.filter(p => p.isSub).map(p => p.staffName)));

  const visibleDays = model.days.filter(d => !(opts.hideWeekend && d.isWeekend));

  let html = `
    <div class="overflow-auto max-h-[72vh]">
      <table class="w-full text-xs border-collapse text-center whitespace-nowrap">
        <thead class="sticky top-0 z-30 bg-slate-100 text-slate-800 shadow-2xs">
          <tr>
            <th rowspan="3" class="sticky left-0 z-40 bg-slate-100 p-2.5 border-b border-r border-slate-300 font-black min-w-[62px]">날짜</th>
            <th rowspan="3" class="sticky left-[62px] z-40 bg-slate-100 p-2 border-b border-r-2 border-slate-300 font-black min-w-[38px]">요일</th>
            ${targetPairs.map(p => `
              <th colspan="${span}" class="px-2 py-1.5 border-b border-r-2 border-slate-300 ${p.isSub ? 'bg-purple-50 text-purple-900' : 'bg-slate-50 text-slate-900'} font-black">
                ${p.userName}
              </th>
            `).join('')}
            ${subStaffList.map(sName => `
              <th rowspan="2" class="px-2.5 py-1.5 border-b border-r border-purple-200 bg-purple-100/80 text-purple-900 font-black">${sName}</th>
            `).join('')}
          </tr>
          <tr>
            ${targetPairs.map(p => `
              <th colspan="${span}" class="px-2 py-1 border-b border-r-2 border-slate-300 ${p.isSub ? 'bg-purple-100/70 text-purple-800' : 'bg-white text-blue-700'} font-extrabold text-[11px]">
                ${p.staffName}${p.isSub ? ' (대체)' : ''}
              </th>
            `).join('')}
          </tr>
          <tr>
            ${targetPairs.map(() => mCols.map((mc, idx) => `
              <th class="px-2 py-1 bg-slate-100 border-b ${idx === span - 1 ? 'border-r-2 border-slate-300' : 'border-r border-slate-200'} text-[11px] font-bold text-slate-600 min-w-[38px]">${mc.label}</th>
            `).join('')).join('')}
            ${subStaffList.map(() => `
              <th class="px-2 py-1 bg-purple-50 border-b border-r border-purple-200 text-[10px] font-black text-purple-700">구분</th>
            `).join('')}
          </tr>
        </thead>
        <tbody class="divide-y divide-slate-200">
  `;

  visibleDays.forEach(d => {
    const rowBg = d.isHoliday ? 'bg-rose-50/50' : (d.isWeekend ? 'bg-slate-50/80 text-slate-400' : 'bg-white hover:bg-blue-50/20');
    const dayColor = (d.dow === 0 || d.isHoliday) ? 'text-rose-600 font-black' : (d.dow === 6 ? 'text-blue-600 font-black' : 'text-slate-700 font-bold');

    html += `<tr class="${rowBg}">`;
    html += `<td class="sticky left-0 z-20 ${d.isHoliday ? 'bg-rose-50' : (d.isWeekend ? 'bg-slate-50' : 'bg-white')} px-2 py-1.5 border-r border-slate-200 font-black text-slate-800">${d.dateStr.slice(5)}</td>`;
    html += `<td class="sticky left-[62px] z-20 ${d.isHoliday ? 'bg-rose-50' : (d.isWeekend ? 'bg-slate-50' : 'bg-white')} px-1.5 py-1.5 border-r-2 border-slate-300 ${dayColor}">${d.isHoliday ? '휴무' : d.dayLabel}</td>`;

    targetPairs.forEach(p => {
      const pc = model.pairCellMap[`${d.dateStr}__${p.userName}__${p.staffName}`] || { normal: 0, transport: 0, recognized: 0, total: 0 };
      const cellBg = (p.isSub && pc.total > 0) ? 'bg-purple-50/70' : '';

      mCols.forEach((mc, idx) => {
        const val = pc[mc.key] || 0;
        const isLast = idx === span - 1;
        const retroTag = (opts.showBadges && idx === 0 && pc.hasRetro) ? `<span class="ml-0.5 text-[9px] font-black text-sky-800 bg-sky-200/80 px-1 rounded">소급</span>` : '';
        html += `
          <td onclick="openAttendanceDetailModal('${d.dateStr}', '${p.userName}', '${p.staffName}')"
              class="${cellBg} px-1.5 py-1.5 ${isLast ? 'border-r-2 border-slate-300' : 'border-r border-slate-100'} cursor-pointer hover:bg-blue-100/50 ${val > 0 ? 'font-black text-slate-900' : 'text-slate-300'}">
            ${fmtHours(val, d.isWeekend)}${retroTag}
          </td>
        `;
      });
    });

    subStaffList.forEach(sName => {
      const sc = model.staffCellMap[`${d.dateStr}__${sName}`];
      const hasSubToday = sc && sc.subHours > 0;
      html += `
        <td class="px-2 py-1.5 border-r border-purple-100 ${hasSubToday ? 'bg-purple-100/80 text-purple-800 font-black' : 'text-slate-300'}">
          ${hasSubToday ? `대체(${fmtHours(sc.subHours)}h)` : ''}
        </td>
      `;
    });

    html += `</tr>`;
  });

  // 합계 푸터
  html += `
        </tbody>
        <tfoot class="bg-slate-100 border-t-2 border-slate-300 font-black text-slate-900">
          <tr>
            <td colspan="2" class="sticky left-0 z-20 bg-slate-100 p-2 border-r-2 border-slate-300">항목 합계</td>
            ${targetPairs.map(p => {
              const totals = { normal: 0, transport: 0, recognized: 0, total: 0 };
              model.days.forEach(d => {
                const pc = model.pairCellMap[`${d.dateStr}__${p.userName}__${p.staffName}`];
                if (pc) {
                  totals.normal += pc.normal;
                  totals.transport += pc.transport;
                  totals.recognized += pc.recognized;
                  totals.total += pc.total;
                }
              });
              return mCols.map((mc, idx) => `
                <td class="p-2 ${idx === span - 1 ? 'border-r-2 border-slate-300' : 'border-r border-slate-200'} ${p.isSub ? 'text-purple-800 bg-purple-50' : 'text-blue-800'}">${fmtHours(totals[mc.key])}</td>
              `).join('');
            }).join('')}
            ${subStaffList.map(sName => {
              let subSum = 0;
              model.days.forEach(d => { subSum += (model.staffCellMap[`${d.dateStr}__${sName}`]?.subHours || 0); });
              return `<td class="p-2 border-r border-purple-200 bg-purple-50 text-purple-900">${fmtHours(subSum)}h</td>`;
            }).join('')}
          </tr>
        </tfoot>
      </table>
    </div>
  `;

  return html;
}

// 📌 [VIEW 3] 제공인력별 일자표 (각 제공인력·전담인력·대체인력의 일별 결제시간 및 대체시간 집계)
function renderStaffDateMatrixHTML(model, opts) {
  const mCols = getActiveMetricCols(opts);
  const span = mCols.length;

  const targetStaffs = model.sortedStaffNames.filter(sName => {
    if (opts.query && !sName.toLowerCase().includes(opts.query)) return false;
    if (opts.filter === 'sub') {
      return model.days.some(d => (model.staffCellMap[`${d.dateStr}__${sName}`]?.subHours || 0) > 0);
    }
    if (opts.filter === 'retro') {
      return model.days.some(d => model.staffCellMap[`${d.dateStr}__${sName}`]?.hasRetro);
    }
    return true;
  });

  if (targetStaffs.length === 0) {
    return `<div class="p-8 text-center text-slate-400 font-bold">조건에 해당하는 제공인력이 없습니다.</div>`;
  }

  const visibleDays = model.days.filter(d => !(opts.hideWeekend && d.isWeekend));

  let html = `
    <div class="overflow-auto max-h-[72vh]">
      <table class="w-full text-xs border-collapse text-center whitespace-nowrap">
        <thead class="sticky top-0 z-30 bg-slate-100 text-slate-800 shadow-2xs">
          <tr>
            <th rowspan="2" class="sticky left-0 z-40 bg-slate-100 p-2.5 border-b border-r border-slate-300 font-black min-w-[62px]">날짜</th>
            <th rowspan="2" class="sticky left-[62px] z-40 bg-slate-100 p-2 border-b border-r-2 border-slate-300 font-black min-w-[38px]">요일</th>
            ${targetStaffs.map(sName => {
              const sObj = (staff || []).find(s => s.name === sName);
              const roleLabel = !sObj ? '외부대체' : (sObj.role === '전담인력' ? '전담인력' : '제공인력');
              const roleColor = !sObj ? 'text-purple-700' : (sObj.role === '전담인력' ? 'text-indigo-700' : 'text-emerald-700');
              return `
                <th colspan="${span}" class="p-2 border-b border-r-2 border-slate-300 bg-slate-50">
                  <div class="font-black text-slate-900 text-xs sm:text-sm">${sName}</div>
                  <div class="text-[10px] font-bold ${roleColor}">${roleLabel}</div>
                </th>
              `;
            }).join('')}
          </tr>
          <tr>
            ${targetStaffs.map(() => mCols.map((mc, idx) => `
              <th class="px-2 py-1.5 bg-slate-100 border-b ${idx === span - 1 ? 'border-r-2 border-slate-300' : 'border-r border-slate-200'} text-[11px] font-bold text-slate-600 min-w-[40px]">${mc.label}</th>
            `).join('')).join('')}
          </tr>
        </thead>
        <tbody class="divide-y divide-slate-200">
  `;

  visibleDays.forEach(d => {
    const rowBg = d.isHoliday ? 'bg-rose-50/50' : (d.isWeekend ? 'bg-slate-50/80 text-slate-400' : 'bg-white hover:bg-blue-50/20');
    const dayColor = (d.dow === 0 || d.isHoliday) ? 'text-rose-600 font-black' : (d.dow === 6 ? 'text-blue-600 font-black' : 'text-slate-700 font-bold');

    html += `<tr class="${rowBg}">`;
    html += `<td class="sticky left-0 z-20 ${d.isHoliday ? 'bg-rose-50' : (d.isWeekend ? 'bg-slate-50' : 'bg-white')} px-2 py-1.5 border-r border-slate-200 font-black text-slate-800">${d.dateStr.slice(5)}</td>`;
    html += `<td class="sticky left-[62px] z-20 ${d.isHoliday ? 'bg-rose-50' : (d.isWeekend ? 'bg-slate-50' : 'bg-white')} px-1.5 py-1.5 border-r-2 border-slate-300 ${dayColor}">${d.isHoliday ? '휴무' : d.dayLabel}</td>`;

    targetStaffs.forEach(sName => {
      const sc = model.staffCellMap[`${d.dateStr}__${sName}`] || { normal: 0, transport: 0, recognized: 0, total: 0, subHours: 0 };
      const onVac = typeof isStaffOnVacationOnDate === 'function' && isStaffOnVacationOnDate(sName, d.dateStr);

      if (onVac && sc.total === 0 && opts.showBadges) {
        html += `<td colspan="${span}" class="bg-emerald-50/70 px-1.5 py-1.5 border-r-2 border-slate-300 text-[11px] font-black text-emerald-700">휴가</td>`;
        return;
      }

      const cellBg = sc.subHours > 0 ? 'bg-purple-50/60' : '';
      mCols.forEach((mc, idx) => {
        const val = sc[mc.key] || 0;
        const isLast = idx === span - 1;
        const subTag = (opts.showBadges && idx === 0 && sc.subHours > 0) ? `<span class="ml-0.5 text-[9px] font-black text-purple-800 bg-purple-200/80 px-1 rounded">대체</span>` : '';
        html += `
          <td onclick="openAttendanceDetailModal('${d.dateStr}', '', '${sName}')"
              class="${cellBg} px-1.5 py-1.5 ${isLast ? 'border-r-2 border-slate-300' : 'border-r border-slate-100'} cursor-pointer hover:bg-blue-100/50 ${val > 0 ? 'font-black text-slate-900' : 'text-slate-300'}">
            ${fmtHours(val, d.isWeekend)}${subTag}
          </td>
        `;
      });
    });

    html += `</tr>`;
  });

  html += `
        </tbody>
        <tfoot class="bg-slate-100 border-t-2 border-slate-300 font-black text-slate-900">
          <tr>
            <td colspan="2" class="sticky left-0 z-20 bg-slate-100 p-2 border-r-2 border-slate-300">총 결제시간</td>
            ${targetStaffs.map(sName => {
              let tot = 0, subTot = 0;
              model.days.forEach(d => {
                const sc = model.staffCellMap[`${d.dateStr}__${sName}`];
                if (sc) { tot += sc.total; subTot += sc.subHours; }
              });
              return `
                <td colspan="${span}" class="p-2 border-r-2 border-slate-300 text-blue-800">
                  <div>${fmtHours(tot)}h</div>
                  ${subTot > 0 ? `<div class="text-[10px] font-bold text-purple-700">(대체 ${fmtHours(subTot)}h)</div>` : ''}
                </td>
              `;
            }).join('')}
          </tr>
        </tfoot>
      </table>
    </div>
  `;

  return html;
}

// 📌 [VIEW 4] 이용인별 월간 바우처 소진율 & 출결 요약 리포트
function renderMonthlySummaryTableHTML(model, opts) {
  const rows = model.userNames
    .map(n => model.userSummaries[n])
    .filter(s => {
      if (opts.query) {
        if (!s.userName.toLowerCase().includes(opts.query) && !(s.assignedStaff || '').toLowerCase().includes(opts.query)) return false;
      }
      if (opts.filter === 'short') return s.shortCount > 0;
      if (opts.filter === 'absent') return s.absentCount > 0;
      if (opts.filter === 'sub') return s.subCount > 0;
      if (opts.filter === 'retro') return s.retroCount > 0;
      return true;
    });

  if (rows.length === 0) {
    return `<div class="p-8 text-center text-slate-400 font-bold">조건에 해당하는 요약 내역이 없습니다.</div>`;
  }

  return `
    <div class="overflow-x-auto">
      <table class="w-full text-xs sm:text-sm border-collapse text-center whitespace-nowrap">
        <thead class="bg-slate-50 text-slate-700 font-black border-b border-slate-200">
          <tr>
            <th class="p-3 text-left">이용인</th>
            <th class="p-3">바우처 구분</th>
            <th class="p-3">일 기준시간</th>
            <th class="p-3">담당교사</th>
            <th class="p-3">출석일</th>
            <th class="p-3">정상</th>
            <th class="p-3">송영</th>
            <th class="p-3">인정</th>
            <th class="p-3 text-blue-700">총 이용시간</th>
            <th class="p-3">잔여시간</th>
            <th class="p-3 min-w-[150px]">월 한도 소진율</th>
            <th class="p-3">지각/조퇴</th>
            <th class="p-3">결석</th>
            <th class="p-3">대체</th>
            <th class="p-3">소급</th>
            <th class="p-3 text-right">총 결제금액</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-slate-100 font-bold">
          ${rows.map(s => {
            const barWidth = Math.min(100, Math.max(0, s.usageRate));
            const isOver = s.total > s.vInfo.monthlyLimit;
            const barColor = isOver ? 'bg-rose-600' : (s.usageRate >= 85 ? 'bg-emerald-600' : 'bg-blue-600');
            return `
              <tr class="hover:bg-slate-50/80">
                <td class="p-3 text-left font-black text-slate-900">${s.userName}</td>
                <td class="p-3">
                  <span class="px-2.5 py-0.5 rounded-full text-xs font-black ${s.vInfo.voucherType === '확장형' ? 'bg-indigo-100 text-indigo-800' : 'bg-emerald-100 text-emerald-800'}">
                    ${s.vInfo.voucherType} (${s.vInfo.monthlyLimit}h)
                  </span>
                </td>
                <td class="p-3 text-xs ${s.vInfo.hasCustomStdHours ? 'text-indigo-700 font-black' : 'text-slate-500'}">${s.vInfo.stdDesc}</td>
                <td class="p-3 text-slate-700">${s.assignedStaff}</td>
                <td class="p-3">${s.attendDays}일</td>
                <td class="p-3">${fmtHours(s.normal)}</td>
                <td class="p-3">${fmtHours(s.transport)}</td>
                <td class="p-3">${fmtHours(s.recognized)}</td>
                <td class="p-3 font-black text-blue-700 text-sm">${fmtHours(s.total)}h</td>
                <td class="p-3 ${s.remainHours < 0 ? 'text-rose-600 font-black' : 'text-slate-600'}">${fmtHours(s.remainHours)}h</td>
                <td class="p-3">
                  <div class="flex items-center gap-2">
                    <div class="flex-1 h-2.5 bg-slate-200 rounded-full overflow-hidden">
                      <div class="h-full ${barColor} rounded-full" style="width:${barWidth}%"></div>
                    </div>
                    <span class="text-xs font-black ${isOver ? 'text-rose-600' : 'text-slate-800'} w-12 text-right">${s.usageRate}%</span>
                  </div>
                </td>
                <td class="p-3 ${s.shortCount ? 'text-amber-700 font-black' : 'text-slate-300'}">${s.shortCount || '-'}</td>
                <td class="p-3 ${s.absentCount ? 'text-rose-600 font-black' : 'text-slate-300'}">${s.absentCount || '-'}</td>
                <td class="p-3 ${s.subCount ? 'text-purple-700 font-black' : 'text-slate-300'}">${s.subCount || '-'}</td>
                <td class="p-3 ${s.retroCount ? 'text-sky-700 font-black' : 'text-slate-300'}">${s.retroCount || '-'}</td>
                <td class="p-3 text-right font-black text-slate-800">${s.amount.toLocaleString()}원</td>
              </tr>
            `;
          }).join('')}
        </tbody>
      </table>
    </div>
  `;
}


// =========================================================================
// [SECTION 4] 셀 클릭 상세 팝업 & 구분·기준시간 일괄 설정 모달 & 엑셀 내보내기
// =========================================================================

// 📌 특정 날짜 × 이용인/제공인력 셀 클릭 시 원본 승인 내역 상세 모달 오픈
function openAttendanceDetailModal(dateStr, userName, staffName) {
  if (!lastAttendanceModel) return;
  const modal = document.getElementById('attendanceDetailModal');
  const titleEl = document.getElementById('attDetailTitle');
  const subEl = document.getElementById('attDetailSub');
  const bodyEl = document.getElementById('attDetailBody');
  if (!modal || !bodyEl) return;

  let cell = null;
  let records = [];
  if (userName && staffName) {
    cell = lastAttendanceModel.pairCellMap[`${dateStr}__${userName}__${staffName}`];
    records = cell?.records || [];
    titleEl.innerText = `${dateStr} · ${userName} (제공인력: ${staffName})`;
  } else if (userName) {
    cell = lastAttendanceModel.cellMap[`${dateStr}__${userName}`];
    records = cell?.records || [];
    titleEl.innerText = `${dateStr} · ${userName} 출결 상세`;
  } else if (staffName) {
    cell = lastAttendanceModel.staffCellMap[`${dateStr}__${staffName}`];
    records = cell?.records || [];
    titleEl.innerText = `${dateStr} · ${staffName} 제공인력 결제 상세`;
  }

  const assigned = userName ? (lastAttendanceModel.assignedStaffByUser[userName] || '미매칭') : '';
  subEl.innerText = userName
    ? `담당교사: ${assigned} | 일 기준시간: ${cell?.expected ?? '-'}시간 | 실제 결제합계: ${fmtHours(cell?.total || 0)}시간`
    : `총 결제시간: ${fmtHours(cell?.total || 0)}시간 (${records.length}건)`;

  if (records.length === 0) {
    const statusMsg = cell?.status === 'absent'
      ? `<div class="p-4 bg-rose-50 border border-rose-200 rounded-2xl text-rose-800 font-bold">해당 평일에 승인된 바우처 결제 내역이 없어 <strong>결석</strong>으로 판정되었습니다. (일 기준시간: ${cell.expected}시간)</div>`
      : `<div class="p-4 bg-slate-50 border border-slate-200 rounded-2xl text-slate-500 font-bold">승인 내역이 없습니다. ${cell?.inactiveReason ? `(사유: ${cell.inactiveReason})` : ''}</div>`;
    bodyEl.innerHTML = statusMsg;
  } else {
    bodyEl.innerHTML = records.map(r => `
      <div class="p-3.5 rounded-2xl border ${r.isSub ? 'border-purple-200 bg-purple-50/40' : 'border-slate-200 bg-slate-50/50'} space-y-1.5">
        <div class="flex flex-wrap justify-between items-center gap-2">
          <div class="flex items-center gap-1.5">
            <span class="px-2.5 py-0.5 rounded-full text-xs font-black ${r.cat === '정상' ? 'bg-blue-100 text-blue-800' : (r.cat === '송영' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800')}">${r.cat} (${r.svcType})</span>
            <span class="px-2 py-0.5 rounded-full text-[11px] font-black ${r.isRetro ? 'bg-sky-100 text-sky-800' : 'bg-slate-200 text-slate-700'}">${r.payType}</span>
            ${r.isSub ? `<span class="px-2 py-0.5 rounded-full text-[11px] font-black bg-purple-200 text-purple-900">대체투입${r.assignedOnLeave ? ` (${r.assignedStaff} 휴가)` : ''}</span>` : ''}
          </div>
          <span class="font-black text-blue-700 text-sm">${fmtHours(r.hours)}시간 · ${r.amount.toLocaleString()}원</span>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-1 text-xs font-bold text-slate-600 pt-1">
          <div><i class="fa-solid fa-user text-slate-400"></i> 대상자: <strong class="text-slate-900">${r.userName}</strong> (${r.userRatio || '-'})</div>
          <div><i class="fa-solid fa-id-badge text-slate-400"></i> 제공인력: <strong class="text-slate-900">${r.staffName}</strong></div>
          <div><i class="fa-regular fa-clock text-slate-400"></i> 이용시각: ${r.startTime || '-'} ~ ${r.endTime || '-'}</div>
          <div><i class="fa-solid fa-barcode text-slate-400"></i> 승인번호: ${r.no}</div>
        </div>
        ${r.retroReason ? `<div class="text-xs font-bold text-sky-800 bg-sky-100/70 px-2.5 py-1.5 rounded-xl"><i class="fa-solid fa-circle-info"></i> 소급사유: ${r.retroReason} (승인일시: ${r.approvedAt})</div>` : ''}
      </div>
    `).join('');
  }

  modal.classList.remove('hidden');
}

function closeAttendanceDetailModal() {
  document.getElementById('attendanceDetailModal')?.classList.add('hidden');
}

// 📌 이용인별 바우처 구분(132h/176h) 및 요일별 일 기준시간 일괄 설정 모달 열기
function openAttendanceStdHoursModal() {
  const tbody = document.getElementById('attStdHoursTableBody');
  const modal = document.getElementById('attendanceStdHoursModal');
  if (!tbody || !modal) return;

  const activeUsers = (users || []).filter(u => u.status !== '종료');

  tbody.innerHTML = activeUsers.map(u => {
    const vInfo = getUserVoucherInfo(u);
    const disAttr = vInfo.hasCustomStdHours ? '' : 'disabled';
    const inpClass = vInfo.hasCustomStdHours
      ? 'bg-white border-indigo-300 text-indigo-900'
      : 'bg-slate-100 border-slate-200 text-slate-400';

    return `
      <tr data-uid="${u.id}" class="hover:bg-slate-50">
        <td class="p-2.5 font-black text-slate-900">${u.name} <span class="text-[11px] font-bold text-slate-400">(${u.status})</span></td>
        <td class="p-2 text-center">
          <select onchange="onBulkStdTypeChange('${u.id}')" id="bulkVType_${u.id}" class="p-1.5 border border-slate-200 rounded-lg font-bold text-xs bg-white">
            <option value="기본형" ${vInfo.voucherType === '기본형' ? 'selected' : ''}>기본형 (132h / 6h)</option>
            <option value="확장형" ${vInfo.voucherType === '확장형' ? 'selected' : ''}>확장형 (176h / 8h)</option>
          </select>
        </td>
        <td class="p-2 text-center">
          <input type="checkbox" id="bulkCustom_${u.id}" ${vInfo.hasCustomStdHours ? 'checked' : ''} onchange="onBulkStdCustomToggle('${u.id}')" class="w-4 h-4 accent-indigo-600 cursor-pointer">
        </td>
        ${DAY_NAMES.map(d => `
          <td class="p-1.5 text-center">
            <input type="number" step="0.5" min="0" max="12" id="bulkStd_${u.id}_${d}" value="${vInfo.dailyMap[d]}" ${disAttr}
                   class="w-12 p-1.5 text-center border rounded-lg font-black text-xs outline-none ${inpClass}">
          </td>
        `).join('')}
      </tr>
    `;
  }).join('');

  modal.classList.remove('hidden');
}

function onBulkStdTypeChange(uid) {
  const vType = document.getElementById(`bulkVType_${uid}`)?.value || '기본형';
  const isCustom = document.getElementById(`bulkCustom_${uid}`)?.checked;
  if (!isCustom) {
    const base = vType === '확장형' ? 8 : 6;
    DAY_NAMES.forEach(d => {
      const inp = document.getElementById(`bulkStd_${uid}_${d}`);
      if (inp) inp.value = base;
    });
  }
}

function onBulkStdCustomToggle(uid) {
  const isCustom = document.getElementById(`bulkCustom_${uid}`)?.checked;
  const vType = document.getElementById(`bulkVType_${uid}`)?.value || '기본형';
  const base = vType === '확장형' ? 8 : 6;
  DAY_NAMES.forEach(d => {
    const inp = document.getElementById(`bulkStd_${uid}_${d}`);
    if (!inp) return;
    inp.disabled = !isCustom;
    if (!isCustom) {
      inp.value = base;
      inp.className = 'w-12 p-1.5 text-center border rounded-lg font-black text-xs outline-none bg-slate-100 border-slate-200 text-slate-400';
    } else {
      inp.className = 'w-12 p-1.5 text-center border rounded-lg font-black text-xs outline-none bg-white border-indigo-300 text-indigo-900';
    }
  });
}

function closeAttendanceStdHoursModal() {
  document.getElementById('attendanceStdHoursModal')?.classList.add('hidden');
}

function saveAttendanceStdHoursModal() {
  const rows = document.querySelectorAll('#attStdHoursTableBody tr[data-uid]');
  rows.forEach(tr => {
    const uid = tr.getAttribute('data-uid');
    const u = users.find(x => x.id === uid);
    if (!u) return;

    const voucherType = document.getElementById(`bulkVType_${uid}`)?.value || '기본형';
    const hasCustomStdHours = !!document.getElementById(`bulkCustom_${uid}`)?.checked;
    const base = voucherType === '확장형' ? 8 : 6;
    const dailyStdHours = {};
    if (hasCustomStdHours) {
      DAY_NAMES.forEach(d => {
        const val = parseFloat(document.getElementById(`bulkStd_${uid}_${d}`)?.value);
        dailyStdHours[d] = (!isNaN(val) && val >= 0) ? val : base;
      });
    }

    u.voucherType = voucherType;
    u.hasCustomStdHours = hasCustomStdHours;
    u.dailyStdHours = dailyStdHours;

    // 바우처 구분 변경 시 시간표용 이용 시간 유형도 모순 없게 자동 보정 ('기타'는 유지)
    if (u.hoursType !== '기타') {
      if (voucherType === '확장형' && u.hoursType !== '09~17') {
        u.hoursType = '09~17';
      } else if (voucherType === '기본형' && (u.hoursType === '09~17' || !u.hoursType)) {
        u.hoursType = '09~15';
      } else if (u.hoursType === '12~17') {
        u.hoursType = '12~18';
      }
    }
  });

  saveAll();
  closeAttendanceStdHoursModal();
  if (typeof renderUsersList === 'function') renderUsersList();
  renderAttendanceSection();
}

// 📌 현재 화면에 표시된 피벗 테이블을 엑셀(.xlsx) 파일로 즉시 다운로드
function exportCurrentAttendanceExcel() {
  const table = document.querySelector('#attPivotTableWrapper table');
  if (!table) return alert('내보낼 집계 표가 없습니다. 먼저 바우처 데이터를 불러와 주세요.');
  if (typeof XLSX === 'undefined') return alert('엑셀 라이브러리가 아직 로드되지 않았습니다.');

  const wb = XLSX.utils.table_to_book(table, { sheet: `${attYear}년${attMonth}월_${attPivotView}` });
  const viewLabel = { user: '이용인별', user_staff: '이용인x제공인력', staff: '제공인력별', summary: '월간소진율요약' }[attPivotView] || '집계';
  XLSX.writeFile(wb, `바우처출결집계_${attYear}-${String(attMonth).padStart(2, '0')}_${viewLabel}.xlsx`);
}
