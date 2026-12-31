// =========================================================================
// [7번 모듈] 바우처 관리 및 피벗 집계 (Voucher Management & Pivot Analytics)
// =========================================================================
// 💡 모듈 역할:
// 1. 바우처 시스템 다운로드 파일('결제승인~~.xlsx/.xls/.csv') 브라우저 파싱 및 월별 Firebase 동기화
//    - 시작시간 기준 실제 이용일 매핑 (1월 승인된 12월 소급결제 등 연도 경계 자동 보정)
//    - 승인취소 / 매입취소 자동 제외, 승인번호(no) 기준 중복 업로드 방지 및 상태 갱신
//    - 서비스유형 분류: 주간활동서비스 → 정상, 송영서비스 → 송영, 인정결제 → 인정
//    - 총시간('00530' 등) → 소수점 시간(5.5) 자동 변환
// 2. 월 단위(YYYY-MM) 기준시간 관리 (공통 기본형/확장형 시간 + 개별 이용인 요일별 예외 시간)
//    - 바우처 구분(기본형 132h / 확장형 176h)은 이용인 카드 설정값을 읽기전용으로 연동
// 3. 한 화면 4종 뷰 전환:
//    - [이용인별 일자표] / [이용인×제공인력] / [제공인력별 보기] / [월간이용율 (80% 인정결제 예측)]
//    - 주말(토·일) 상시 표시 및 연한 회색 행 구분
// =========================================================================

let attPivotView = 'user';      // 'user' | 'user_staff' | 'by_staff' | 'summary'
let attStatusFilter = 'all';    // 'all' | 'short' | 'absent' | 'sub' | 'retro'
let attSelectedStaff = '';      // '제공인력별 보기'에서 현재 선택된 제공인력명

// 📌 소수점 시간 깔끔 포맷 헬퍼 (예: 8 -> "8", 5.5 -> "5.5", 0 -> "0")
function fmtHours(val, zeroAsDash = false) {
  const num = Number(val || 0);
  if (Math.abs(num) < 0.001) return zeroAsDash ? '-' : '0';
  const rounded = Math.round(num * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : String(rounded);
}


// =========================================================================
// [SECTION 0] 월별(YYYY-MM) 기준시간 조회 & 상속 헬퍼
// =========================================================================

// 📌 초기 기본 예외 프리셋 (아직 어떤 달에도 저장된 적 없을 때 기본 적용)
function getDefaultUserOverridesSeed() {
  const seed = {
    '김희성': { enabled: true, days: { '월': 5.5, '화': 5.5, '수': 5.5, '목': 5.5, '금': 5.5 } },
    '최애리': { enabled: true, days: { '월': 5.5, '화': 5.5, '수': 5.5, '목': 5.5, '금': 5.5 } },
    '오명준': { enabled: true, days: { '월': 4, '화': 8, '수': 4, '목': 8, '금': 4 } }
  };
  // 이전에 이용인 객체에 저장해 둔 예외값이 있으면 함께 보존
  (users || []).forEach(u => {
    if (u.hasCustomStdHours && u.dailyStdHours && !seed[u.name]) {
      seed[u.name] = { enabled: true, days: { ...u.dailyStdHours } };
    }
  });
  return seed;
}

// 📌 특정 연월(YYYY-MM)의 기준시간 설정 객체 조회 (해당 월 미저장 시 직전 설정의 개별 예외 자동 상속)
function getMonthlyStdConfigForYM(ym) {
  const targetYM = ym || `${attYear}-${String(attMonth).padStart(2, '0')}`;
  if (typeof monthlyStdHoursConfigs === 'undefined' || !monthlyStdHoursConfigs) {
    monthlyStdHoursConfigs = {};
  }

  if (monthlyStdHoursConfigs[targetYM]) {
    const saved = monthlyStdHoursConfigs[targetYM];
    return {
      defaultBasic: Number(saved.defaultBasic ?? 6),
      defaultExt: Number(saved.defaultExt ?? 8),
      overrides: saved.overrides || {}
    };
  }

  // 해당 월 설정이 없으면 과거 가장 최근 월의 개별 예외만 상속 (월 공통 기본시간은 6h / 8h 기본값 유지)
  const pastKeys = Object.keys(monthlyStdHoursConfigs).filter(k => k < targetYM).sort();
  if (pastKeys.length > 0) {
    const prev = monthlyStdHoursConfigs[pastKeys[pastKeys.length - 1]];
    return {
      defaultBasic: 6,
      defaultExt: 8,
      overrides: JSON.parse(JSON.stringify(prev.overrides || {}))
    };
  }

  return {
    defaultBasic: 6,
    defaultExt: 8,
    overrides: getDefaultUserOverridesSeed()
  };
}

// 📌 특정 연월(YYYY-MM) 기준 특정 이용인의 바우처 한도 및 요일별 기준시간 조회
function getUserMonthlyStdHoursInfo(u, ym = null) {
  const targetYM = ym || `${attYear}-${String(attMonth).padStart(2, '0')}`;
  const vType = typeof getUserBaseVoucherType === 'function'
    ? getUserBaseVoucherType(u)
    : (u?.voucherType || '기본형');
  const monthlyLimit = vType === '확장형' ? 176 : 132;
  const mCfg = getMonthlyStdConfigForYM(targetYM);
  const baseDaily = vType === '확장형' ? mCfg.defaultExt : mCfg.defaultBasic;

  const uName = u?.name || '';
  const ov = uName ? mCfg.overrides?.[uName] : null;
  const hasCustom = !!(ov && ov.enabled);
  const dailyMap = { '월': baseDaily, '화': baseDaily, '수': baseDaily, '목': baseDaily, '금': baseDaily };

  if (hasCustom && ov.days) {
    DAY_NAMES.forEach(d => {
      const val = Number(ov.days[d]);
      dailyMap[d] = !isNaN(val) ? val : baseDaily;
    });
  }

  const uniqueVals = [...new Set(DAY_NAMES.map(d => dailyMap[d]))];
  let stdDesc = `일 ${fmtHours(baseDaily)}h`;
  if (hasCustom) {
    stdDesc = uniqueVals.length === 1
      ? `예외 일 ${fmtHours(uniqueVals[0])}h`
      : `예외(${DAY_NAMES.map(d => `${d}${fmtHours(dailyMap[d])}`).join('·')})`;
  }

  return { voucherType: vType, monthlyLimit, baseDaily, hasCustomStdHours: hasCustom, dailyMap, stdDesc };
}


// =========================================================================
// [SECTION 1] 상단 컨트롤러 (월 이동 / 보기 축 / 제공인력 선택 / 필터)
// =========================================================================

function changeAttMonth(delta) {
  attMonth += delta;
  if (attMonth < 1) { attMonth = 12; attYear -= 1; }
  if (attMonth > 12) { attMonth = 1; attYear += 1; }
  renderAttendanceSection();
  if (typeof syncMainSwiperHeight === 'function') syncMainSwiperHeight(50);
}

function getOrderedProviderList(activeProviders) {
  const order = (typeof voucherSettings !== 'undefined' && Array.isArray(voucherSettings?.providerOrder))
    ? voucherSettings.providerOrder
    : [];
  return [...(activeProviders || [])].sort((a, b) => {
    const ia = order.indexOf(a.name);
    const ib = order.indexOf(b.name);
    if (ia !== -1 && ib !== -1) return ia - ib;
    if (ia !== -1) return -1;
    if (ib !== -1) return 1;
    return (a.name || '').localeCompare(b.name || '', 'ko-KR');
  });
}

function moveAttProviderOrder(staffName, dir) {
  if (!lastAttendanceModel) return;
  const currentNames = getOrderedProviderList(lastAttendanceModel.activeProviders).map(p => p.name);
  const idx = currentNames.indexOf(staffName);
  if (idx === -1) return;
  const nextIdx = idx + dir;
  if (nextIdx < 0 || nextIdx >= currentNames.length) return;

  const tmp = currentNames[idx];
  currentNames[idx] = currentNames[nextIdx];
  currentNames[nextIdx] = tmp;

  if (typeof voucherSettings === 'undefined' || !voucherSettings) {
    voucherSettings = { baseUnitPrice: 17270, providerOrder: [] };
  }
  voucherSettings.providerOrder = currentNames;
  saveAll();
  renderAttendanceSection();
}

// 📌 연도별 기본 바우처 단가 조회 (2026: 17,270 / 2027: 17,960 기본 시드)
function getVoucherBaseUnitPriceForYear(year) {
  const yKey = String(year || attYear);
  const byYear = voucherSettings?.baseUnitPriceByYear;
  if (byYear && byYear[yKey]) return Number(byYear[yKey]);
  if (yKey === '2026') return 17270;
  if (yKey === '2027') return 17960;
  return Number(voucherSettings?.baseUnitPrice || 17270);
}

function updateVoucherBaseUnitPrice(val) {
  const parsed = parseInt(String(val || '').replace(/[^0-9]/g, ''), 10);
  if (!parsed || parsed < 1000) return alert('올바른 바우처 기본 단가를 입력해 주세요.');
  if (typeof voucherSettings === 'undefined' || !voucherSettings) {
    voucherSettings = { baseUnitPrice: 17270, baseUnitPriceByYear: {}, providerOrder: [] };
  }
  if (!voucherSettings.baseUnitPriceByYear || typeof voucherSettings.baseUnitPriceByYear !== 'object') {
    voucherSettings.baseUnitPriceByYear = { '2026': 17270, '2027': 17960 };
  }
  voucherSettings.baseUnitPriceByYear[String(attYear)] = parsed;
  saveAll();
  renderAttendanceSection();
}

function setAttPivotView(view) {
  attPivotView = view;
  ['user', 'by_staff', 'summary', 'settlement'].forEach(v => {
    const btn = document.getElementById(`attViewBtn-${v}`);
    if (!btn) return;
    btn.className = v === view
      ? "flex-1 sm:flex-none px-3.5 py-2 rounded-lg text-xs sm:text-sm font-black bg-blue-600 text-white shadow-xs whitespace-nowrap"
      : "flex-1 sm:flex-none px-3.5 py-2 rounded-lg text-xs sm:text-sm font-bold text-slate-600 hover:text-blue-700 whitespace-nowrap";
  });

  const metricBox = document.getElementById('attMetricToggles');
  if (metricBox) {
    if (view === 'summary' || view === 'settlement') metricBox.classList.add('opacity-50', 'pointer-events-none');
    else metricBox.classList.remove('opacity-50', 'pointer-events-none');
  }

  const pickerBox = document.getElementById('attStaffPickerBox');
  if (pickerBox) {
    if (view === 'by_staff') pickerBox.classList.remove('hidden');
    else pickerBox.classList.add('hidden');
  }

  renderAttendanceSection();
  if (typeof syncMainSwiperHeight === 'function') syncMainSwiperHeight(50);
}

function selectAttProvider(staffName) {
  attSelectedStaff = staffName;
  renderAttendanceSection();
  if (typeof syncMainSwiperHeight === 'function') syncMainSwiperHeight(50);
}

function setAttStatusFilter(filter) {
  attStatusFilter = filter;
  const styles = {
    all:   { on: "px-3 py-1.5 rounded-lg bg-slate-800 text-white font-black", off: "px-3 py-1.5 rounded-lg bg-slate-100 text-slate-600 hover:bg-slate-200 font-bold" },
    issue: { on: "px-3 py-1.5 rounded-lg bg-rose-600 text-white font-black shadow-xs", off: "px-3 py-1.5 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100 font-bold" },
    sub:   { on: "px-3 py-1.5 rounded-lg bg-purple-600 text-white font-black shadow-xs", off: "px-3 py-1.5 rounded-lg bg-purple-50 text-purple-800 border border-purple-200 hover:bg-purple-100 font-bold" },
    retro: { on: "px-3 py-1.5 rounded-lg bg-sky-600 text-white font-black shadow-xs", off: "px-3 py-1.5 rounded-lg bg-sky-50 text-sky-800 border border-sky-200 hover:bg-sky-100 font-bold" }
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
// [SECTION 2] 바우처 엑셀('결제승인~~') 파싱 & Firebase 저장
// =========================================================================

function parseVoucherHours(raw) {
  if (raw === null || raw === undefined || raw === '') return 0;
  const str = String(raw).trim();

  const korMatch = str.match(/(\d+)\s*시간\s*(\d+)\s*분/);
  if (korMatch) {
    return parseInt(korMatch[1], 10) + (parseInt(korMatch[2], 10) / 60);
  }

  const digits = str.replace(/[^0-9]/g, '');
  if (!digits) return 0;

  const padded = digits.padStart(5, '0');
  const hh = parseInt(padded.slice(0, padded.length - 2), 10) || 0;
  const mm = parseInt(padded.slice(-2), 10) || 0;
  return Math.round((hh + mm / 60) * 100) / 100;
}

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

function parseVoucherSheetRows(rows) {
  if (!rows || rows.length === 0) return [];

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
      touchedMonths.forEach(ym => {
        attendanceRecords[ym].sort((a, b) => (a.date + a.startTime + a.no).localeCompare(b.date + b.startTime + b.no));
      });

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

async function clearCurrentMonthAttendance() {
  const ym = `${attYear}-${String(attMonth).padStart(2, '0')}`;
  const list = attendanceRecords?.[ym] || [];
  if (list.length === 0) {
    return alert(`${attYear}년 ${attMonth}월에 저장된 바우처 데이터가 없습니다.`);
  }

  const ok = await showCustomConfirm(`${attYear}년 ${attMonth}월 바우처 데이터(${list.length}건)를 모두 초기화하시겠습니까?`);
  if (!ok) return;

  delete attendanceRecords[ym];
  saveAll();
  renderAttendanceSection();
}


// =========================================================================
// [SECTION 3] 월간 데이터 가공, 출결·대체 판정 및 80% 예상 이용률 계산 엔진
// =========================================================================

function getExpectedHoursForUserOnDate(uObj, vInfo, dateStr, dayOfWeek, isCenterHoliday) {
  if (dayOfWeek === 0 || dayOfWeek === 6) return { active: false, expected: 0, reason: '주말' };
  if (isCenterHoliday) return { active: false, expected: 0, reason: '휴무' };
  if (!uObj) return { active: true, expected: vInfo?.baseDaily ?? 6, reason: '' };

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

  const dayName = DAY_NAMES[dayOfWeek - 1];
  if (uObj.hoursType === '기타' && uObj.customSchedule && Array.isArray(uObj.customSchedule[dayName])) {
    if (uObj.customSchedule[dayName].length === 0) {
      return { active: false, expected: 0, reason: '미이용요일' };
    }
  }

  const expected = Number(vInfo?.dailyMap?.[dayName] ?? vInfo?.baseDaily ?? 6);
  if (expected <= 0) return { active: false, expected: 0, reason: '미이용요일' };

  return { active: true, expected, reason: '' };
}

function buildMonthlyAttendanceModel(year, month) {
  const ym = `${year}-${String(month).padStart(2, '0')}`;
  const rawList = Array.isArray(attendanceRecords?.[ym]) ? attendanceRecords[ym] : [];
  const validList = rawList.filter(r => !r.isCancel);
  const cancelList = rawList.filter(r => r.isCancel);

  const monthFirstDate = new Date(year, month - 1, 1);
  const monthLastDate = new Date(year, month, 0);
  const totalDays = monthLastDate.getDate();

  let maxUploadedDate = '';
  validList.forEach(r => {
    if (r.date > maxUploadedDate) maxUploadedDate = r.date;
  });

  // 1) 1일 ~ 말일 전체 날짜 배열 (주말 상시 포함)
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

  // 2) 해당 월 담당 제공인력 및 제공인력별 매칭 이용인 목록
  const assignedStaffByUser = {};
  const matchedUsersByStaff = {};
  const activeProviders = (staff || []).filter(s => {
    if (s.role === '전담인력') return false;
    if (!s.resignDate) return true;
    return new Date(s.resignDate) >= monthFirstDate;
  });

  activeProviders.forEach(s => {
    const matched = typeof getStaffMatchedUsersForMonth === 'function'
      ? getStaffMatchedUsersForMonth(s, ym)
      : [];
    matchedUsersByStaff[s.name] = matched;
    matched.forEach(uName => {
      assignedStaffByUser[uName] = s.name;
    });
  });

  // 3) 대상 이용인 목록 (해당 월 실제 이용 중인 이용인만 포함 — 전체 휴원·종료·미시작 제외)
  const monthFirstStr = `${ym}-01`;
  const monthLastStr = `${ym}-${String(totalDays).padStart(2, '0')}`;
  const userNameSet = new Set();
  (users || []).forEach(u => {
    if (u.startDate && u.startDate > monthLastStr) return;
    if (u.endDate && u.endDate < monthFirstStr) return;
    if (u.status === '종료' && !u.endDate) return;

    const lStart = u.leaveInfo?.start || u.leaveStart || '';
    const lEnd = u.leaveInfo?.end || u.leaveEnd || '';
    if (lStart && lEnd) {
      if (lStart <= monthFirstStr && lEnd >= monthLastStr) return;
    } else if (u.status === '휴원') {
      return;
    }

    userNameSet.add(u.name);
  });
  validList.forEach(r => userNameSet.add(r.userName));

  // 제공인력 정렬 순서 (사용자 지정 순서 우선 -> 미지정 시 가나다순)
  const orderedProviders = getOrderedProviderList(activeProviders);
  const providerRank = {};
  orderedProviders.forEach((p, idx) => { providerRank[p.name] = idx; });

  const userNames = Array.from(userNameSet).sort((a, b) => {
    const sa = assignedStaffByUser[a] || '';
    const sb = assignedStaffByUser[b] || '';
    const ra = sa && providerRank[sa] !== undefined ? providerRank[sa] : 9999;
    const rb = sb && providerRank[sb] !== undefined ? providerRank[sb] : 9999;
    if (ra !== rb) return ra - rb;
    if (sa !== sb) return sa.localeCompare(sb, 'ko-KR');
    // 같은 제공인력 안에서는 이용인 가나다순
    return a.localeCompare(b, 'ko-KR');
  });

  // 4) 승인 레코드 인덱싱
  const cellMap = {};
  const pairCellMap = {};
  const staffCellMap = {};
  const pairSet = new Map();

  validList.forEach(rec => {
    const assigned = assignedStaffByUser[rec.userName] || '';
    const staffObj = (staff || []).find(s => s.name === rec.staffName);
    const isDedicatedOrExternal = !staffObj || staffObj.role === '전담인력';
    const isSub = (assigned && rec.staffName && assigned !== rec.staffName) || (!assigned && isDedicatedOrExternal);
    const assignedOnLeave = (isSub && assigned && typeof isStaffOnVacationOnDate === 'function')
      ? isStaffOnVacationOnDate(assigned, rec.date)
      : false;

    const enriched = { ...rec, assignedStaff: assigned, isSub, assignedOnLeave };

    const uKey = `${rec.date}__${rec.userName}`;
    if (!cellMap[uKey]) {
      cellMap[uKey] = {
        normal: 0, transport: 0, recognized: 0, total: 0, amount: 0,
        hasSub: false, subStaffs: new Set(),
        subStaffsByCat: { '정상': new Set(), '송영': new Set(), '인정': new Set() },
        retroByCat: { '정상': false, '송영': false, '인정': false },
        hasRetro: false, records: []
      };
    }
    const uc = cellMap[uKey];
    if (rec.cat === '정상') uc.normal += rec.hours;
    else if (rec.cat === '송영') uc.transport += rec.hours;
    else if (rec.cat === '인정') uc.recognized += rec.hours;
    uc.total += rec.hours;
    uc.amount += rec.amount;
    if (isSub) {
      uc.hasSub = true;
      uc.subStaffs.add(rec.staffName);
      if (uc.subStaffsByCat[rec.cat]) uc.subStaffsByCat[rec.cat].add(rec.staffName);
    }
    if (rec.isRetro) {
      uc.hasRetro = true;
      if (uc.retroByCat[rec.cat] !== undefined) uc.retroByCat[rec.cat] = true;
    }
    uc.records.push(enriched);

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

    if (rec.staffName) {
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

  // 5) 이용인별 출결 판정 및 80% 인정결제 기준 월말 예상 이용률·결석가능시간 산출
  const userSummaries = {};
  let totalShortCount = 0;
  let totalAbsentCount = 0;
  let totalSubCount = 0;
  let totalRetroCount = 0;

  userNames.forEach(uName => {
    const uObj = (users || []).find(x => x.name === uName) || null;
    const vInfo = getUserMonthlyStdHoursInfo(uObj, ym);

    const sum = {
      userName: uName,
      uObj,
      vInfo,
      assignedStaff: assignedStaffByUser[uName] || '미매칭',
      normal: 0,
      transport: 0,
      recognized: 0,
      total: 0,
      actualHours: 0,      // 실제 이용시간 (정상 + 송영)
      amount: 0,
      attendDays: 0,
      shortCount: 0,
      absentCount: 0,
      subCount: 0,
      retroCount: 0,
      remWorkDays: 0,      // 남은 근무일수 (최종집계일 이후)
      remExpectedHours: 0  // 남은 기간 정상 이용 시 예정 시간
    };

    days.forEach(d => {
      const uKey = `${d.dateStr}__${uName}`;
      const cell = cellMap[uKey] || { normal: 0, transport: 0, recognized: 0, total: 0, amount: 0, hasSub: false, subStaffs: new Set(), hasRetro: false, records: [] };
      const expInfo = getExpectedHoursForUserOnDate(uObj, vInfo, d.dateStr, d.dow, d.isHoliday);

      cell.expected = expInfo.expected;
      cell.inactiveReason = expInfo.reason;
      cell.status = 'none';
      cell.diffHours = 0;

      const actualPay = Math.round((cell.normal + cell.transport) * 100) / 100;

      if (cell.total > 0) {
        sum.normal += cell.normal;
        sum.transport += cell.transport;
        sum.recognized += cell.recognized;
        sum.total += cell.total;
        sum.actualHours += (cell.normal + cell.transport);
        sum.amount += cell.amount;
        if (cell.hasSub) { sum.subCount++; totalSubCount++; }
        if (cell.hasRetro) { sum.retroCount++; totalRetroCount++; }
      }

      if (actualPay > 0) {
        sum.attendDays++;
        if (expInfo.active && actualPay + 0.001 < expInfo.expected) {
          cell.status = 'short';
          cell.diffHours = Math.round((actualPay - expInfo.expected) * 100) / 100;
          sum.shortCount++;
          totalShortCount++;
        } else if (expInfo.active && actualPay > expInfo.expected + 0.001) {
          cell.status = 'over';
          cell.diffHours = Math.round((actualPay - expInfo.expected) * 100) / 100;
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
          // 아직 집계 전인 남은 평일 -> 정상 이용 예정 시간에 합산
          cell.status = 'untracked';
          sum.remWorkDays++;
          sum.remExpectedHours = Math.round((sum.remExpectedHours + expInfo.expected) * 100) / 100;
        }
      }

      cellMap[uKey] = cell;
    });

    const limit = vInfo.monthlyLimit;
    const target80 = Math.ceil(limit * 0.8); // 올림 적용: 기본형 106h / 확장형 141h

    // 현재 이용률 (실제 이용시간 = 정상 + 송영 기준)
    sum.currentRate = limit > 0 ? Math.round((sum.actualHours / limit) * 1000) / 10 : 0;
    sum.remainHours = Math.round((limit - sum.total) * 100) / 100;
    sum.usageRate = limit > 0 ? Math.round((sum.total / limit) * 1000) / 10 : 0;

    // 남은 기간 결석·조퇴 없이 정상 이용 시 월말 예상 이용시간 & 이용률
    const projectedRaw = Math.round((sum.actualHours + sum.remExpectedHours) * 100) / 100;
    const projectedCapped = Math.min(limit, projectedRaw);
    sum.projectedHours = projectedCapped;
    sum.projectedRawHours = projectedRaw;
    sum.projectedRate = limit > 0 ? Math.round((projectedCapped / limit) * 1000) / 10 : 0;
    sum.target80Hours = target80;

    // 앞으로 몇 시간까지 결석해도 80% 이상 유지되는지 계산
    // (잠재 총시간 projectedRaw - 80% 기준시간 target80, 단 남은 예정시간 remExpectedHours 범위 내)
    const rawMargin = Math.round((projectedRaw - target80) * 100) / 100;
    sum.canReach80 = rawMargin >= -0.001;
    sum.alreadyReached80 = sum.actualHours + 0.001 >= target80;
    sum.shortfallTo80 = rawMargin < 0 ? Math.round(Math.abs(rawMargin) * 100) / 100 : 0;
    sum.allowableAbsentHours = rawMargin >= 0
      ? Math.round(Math.min(sum.remExpectedHours, rawMargin) * 100) / 100
      : 0;

    // 바우처 정산 (1차 1~10일 / 2차 11~20일 / 3차 21~말일 + 인정결제) — 연도별 기본 단가 적용
    const baseUnitPrice = getVoucherBaseUnitPriceForYear(year);
    const assignedMatchedCount = assignedStaffByUser[uName]
      ? (matchedUsersByStaff[assignedStaffByUser[uName]]?.length || 2)
      : 2;
    const hasConcentratedRec = validList.some(r => r.userName === uName && r.userRatio && r.userRatio.includes('집중'));
    const hasGroup3Rec = validList.some(r => r.userName === uName && r.userRatio && r.userRatio.includes('3인'));
    let ratioPct = 100;
    if (hasConcentratedRec || assignedMatchedCount === 1) ratioPct = 150;
    else if (hasGroup3Rec || assignedMatchedCount >= 3) ratioPct = 80;
    const unitPrice = ratioPct === 150
      ? Math.round((baseUnitPrice * 1.5) / 10) * 10
      : (ratioPct === 80 ? Math.round((baseUnitPrice * 0.8) / 10) * 10 : baseUnitPrice);

    let p1Hours = 0, p2Hours = 0, p3ActualHours = 0;
    let p1Amount = 0, p2Amount = 0, p3ActualAmount = 0, recognizedAmount = 0;
    days.forEach(d => {
      const c = cellMap[`${d.dateStr}__${uName}`];
      if (!c) return;
      const dayActual = c.normal + c.transport;
      let dayActualAmt = 0;
      (c.records || []).forEach(r => {
        if (r.cat === '인정') recognizedAmount += Number(r.amount || 0);
        else dayActualAmt += Number(r.amount || 0);
      });
      if (d.day <= 10) {
        p1Hours += dayActual;
        p1Amount += dayActualAmt;
      } else if (d.day <= 20) {
        p2Hours += dayActual;
        p2Amount += dayActualAmt;
      } else {
        p3ActualHours += dayActual;
        p3ActualAmount += dayActualAmt;
      }
    });
    const p3Hours = Math.round((p3ActualHours + sum.recognized) * 100) / 100;
    p1Hours = Math.round(p1Hours * 100) / 100;
    p2Hours = Math.round(p2Hours * 100) / 100;

    // 실제 집계 금액은 업로드된 기초데이터 승인금액 합계 사용 (수식 계산 X)
    const p3Amount = p3ActualAmount + recognizedAmount;
    const settleTotalHours = Math.round((p1Hours + p2Hours + p3Hours) * 100) / 100;
    const settleTotalAmount = p1Amount + p2Amount + p3Amount;

    // 바우처생성금액(만액) 및 예상금액(80% 가능 시 바우처생성금액, 미달 시 실제예상시간×단가)·차이
    const fullMaxAmount = unitPrice * limit;
    const under80Amount = Math.floor((Math.min(limit, projectedRaw) * unitPrice) / 10) * 10;
    const expectedAmount = sum.canReach80 ? fullMaxAmount : under80Amount;
    const expectedDiffAmount = fullMaxAmount - expectedAmount;

    sum.settlement = {
      ratioPct,
      unitPrice,
      p1Hours, p1Amount,
      p2Hours, p2Amount,
      p3Hours, p3ActualHours, p3Amount,
      settleTotalHours, settleTotalAmount,
      fullMaxAmount,
      expectedAmount,
      expectedDiffAmount
    };

    userSummaries[uName] = sum;
  });

  // 6) (이용인×제공인력) 정렬
  const sortedPairs = Array.from(pairSet.values()).sort((a, b) => {
    const ua = userNames.indexOf(a.userName);
    const ub = userNames.indexOf(b.userName);
    if (ua !== ub) return ua - ub;
    if (a.isSub !== b.isSub) return a.isSub ? 1 : -1;
    return a.staffName.localeCompare(b.staffName, 'ko-KR');
  });

  const totalNormal = validList.filter(r => r.cat === '정상').reduce((acc, r) => acc + r.hours, 0);
  const totalTransport = validList.filter(r => r.cat === '송영').reduce((acc, r) => acc + r.hours, 0);
  const totalRecognized = validList.filter(r => r.cat === '인정').reduce((acc, r) => acc + r.hours, 0);
  const totalHours = totalNormal + totalTransport + totalRecognized;
  const totalAmount = validList.reduce((acc, r) => acc + r.amount, 0);

  return {
    year,
    month,
    ym,
    rawCount: rawList.length,
    validCount: validList.length,
    cancelCount: cancelList.length,
    workingDaysCount,
    maxUploadedDate,
    days,
    userNames,
    userSummaries,
    activeProviders,
    matchedUsersByStaff,
    sortedPairs,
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
// [SECTION 4] 메인 화면 & 4종 피벗 테이블 렌더링
// =========================================================================

let lastAttendanceModel = null;

function renderAttendanceSection() {
  const titleEl = document.getElementById('attMonthTitle');
  if (titleEl) titleEl.innerText = `${attYear}년 ${attMonth}월 바우처관리`;

  const wrapper = document.getElementById('attPivotTableWrapper');
  if (!wrapper) return;

  const model = buildMonthlyAttendanceModel(attYear, attMonth);
  lastAttendanceModel = model;

  const workBadge = document.getElementById('attWorkingDaysBadge');
  if (workBadge) {
    workBadge.innerText = `근무일 ${model.workingDaysCount}일${model.maxUploadedDate ? ` · 최종집계 ${model.maxUploadedDate.slice(5)}` : ''}`;
  }

  // 제공인력별 보기용 제공인력 선택 버튼 바 렌더링
  renderAttStaffPickerUI(model);

  const opts = {
    showNormal: document.getElementById('attChkNormal')?.checked ?? true,
    showTransport: document.getElementById('attChkTransport')?.checked ?? true,
    showRecognized: document.getElementById('attChkRecognized')?.checked ?? true,
    showBadges: document.getElementById('attChkBadges')?.checked ?? true,
    query: (document.getElementById('attSearchInput')?.value || '').trim().toLowerCase(),
    filter: attStatusFilter
  };

  // 월간이용율·바우처정산 뷰는 엑셀 업로드 전에도 월초 시뮬레이션을 위해 표시 허용
  if (attPivotView === 'summary') {
    wrapper.innerHTML = renderMonthlyUsageRateTableHTML(model, opts);
    return;
  }
  if (attPivotView === 'settlement') {
    wrapper.innerHTML = renderVoucherSettlementTableHTML(model, opts);
    return;
  }

  if (model.validCount === 0) {
    wrapper.innerHTML = `
      <div class="p-10 text-center space-y-3">
        <div class="w-14 h-14 bg-blue-50 text-blue-600 rounded-2xl mx-auto flex items-center justify-center text-2xl">
          <i class="fa-solid fa-file-excel"></i>
        </div>
        <h3 class="text-base sm:text-lg font-black text-slate-800">${attYear}년 ${attMonth}월에 업로드된 바우처 승인 데이터가 없습니다.</h3>
        <p class="text-xs sm:text-sm font-bold text-slate-400">상단의 <strong class="text-blue-600">[바우처 엑셀 불러오기]</strong> 버튼을 눌러 <code class="bg-slate-100 px-1.5 py-0.5 rounded text-slate-700">결제승인~~.xlsx</code> 파일을 선택해 주세요. (업로드 전에도 <strong>[월간이용율]</strong> 탭에서 이 달의 80% 예상 시뮬레이션을 확인할 수 있습니다.)</p>
      </div>
    `;
    return;
  }

  if (attPivotView === 'user') {
    wrapper.innerHTML = renderUserDateMatrixHTML(model, opts);
  } else if (attPivotView === 'user_staff') {
    wrapper.innerHTML = renderUserStaffDateMatrixHTML(model, opts);
  } else if (attPivotView === 'by_staff') {
    wrapper.innerHTML = renderByProviderUsersMatrixHTML(model, opts);
  }
}

// 📌 '제공인력별 보기' 제공인력 선택 & 정렬 순서 변경 리스트 렌더링
function renderAttStaffPickerUI(model) {
  const listEl = document.getElementById('attStaffPickerList');
  if (!listEl) return;

  const providers = getOrderedProviderList(model.activeProviders);
  if (providers.length === 0) {
    listEl.innerHTML = `<span class="text-xs font-bold text-slate-400">해당 월에 근무 중인 제공인력이 없습니다.</span>`;
    return;
  }

  if (!attSelectedStaff || !providers.some(p => p.name === attSelectedStaff)) {
    attSelectedStaff = providers[0].name;
  }

  listEl.innerHTML = providers.map((p, idx) => {
    const matched = model.matchedUsersByStaff[p.name] || [];
    const isActive = p.name === attSelectedStaff;
    const canLeft = idx > 0;
    const canRight = idx < providers.length - 1;
    return `
      <div class="flex items-center rounded-xl border transition-all ${
        isActive ? 'bg-blue-600 text-white border-blue-600 shadow-sm' : 'bg-white text-slate-700 border-slate-200'
      }">
        <button onclick="moveAttProviderOrder('${p.name}', -1)" ${canLeft ? '' : 'disabled'} title="왼쪽으로 이동"
                class="px-1.5 py-1.5 text-[10px] ${canLeft ? 'hover:opacity-75 cursor-pointer' : 'opacity-25 cursor-not-allowed'}">◀</button>
        <button onclick="selectAttProvider('${p.name}')"
                class="px-1.5 py-1.5 text-xs font-black flex items-center gap-1 whitespace-nowrap">
          <span>${p.name}</span>
          <span class="text-[10px] px-1.5 py-0.2 rounded-full ${isActive ? 'bg-blue-500 text-white' : 'bg-slate-100 text-slate-500'}">${matched.length}</span>
        </button>
        <button onclick="moveAttProviderOrder('${p.name}', 1)" ${canRight ? '' : 'disabled'} title="오른쪽으로 이동"
                class="px-1.5 py-1.5 text-[10px] ${canRight ? 'hover:opacity-75 cursor-pointer' : 'opacity-25 cursor-not-allowed'}">▶</button>
      </div>
    `;
  }).join('');
}

function getActiveMetricCols(opts) {
  const cols = [];
  if (opts.showNormal) cols.push({ key: 'normal', label: '정상' });
  if (opts.showTransport) cols.push({ key: 'transport', label: '송영' });
  if (opts.showRecognized) cols.push({ key: 'recognized', label: '인정' });
  if (cols.length === 0) cols.push({ key: 'total', label: '합계' });
  return cols;
}

function cellMatchesFilter(cell, filter) {
  if (!cell || filter === 'all') return true;
  if (filter === 'issue') return cell.status === 'short' || cell.status === 'absent';
  if (filter === 'short') return cell.status === 'short';
  if (filter === 'absent') return cell.status === 'absent';
  if (filter === 'sub') return !!cell.hasSub || !!cell.isSub;
  if (filter === 'retro') return !!cell.hasRetro;
  return true;
}

// 📌 공통 행/날짜 배경 클래스 (주말 토·일은 항상 연한 회색으로 확실히 구분!)
function getDayRowStyleClasses(d) {
  if (d.isWeekend) {
    return {
      rowBg: 'bg-slate-200/70 text-slate-500',
      stickyBg: 'bg-slate-200',
      dayColor: d.dow === 0 ? 'text-rose-500 font-black' : 'text-blue-600 font-black'
    };
  }
  if (d.isHoliday) {
    return {
      rowBg: 'bg-rose-50/70',
      stickyBg: 'bg-rose-50',
      dayColor: 'text-rose-600 font-black'
    };
  }
  return {
    rowBg: 'bg-white hover:bg-blue-50/25',
    stickyBg: 'bg-white',
    dayColor: 'text-slate-700 font-bold'
  };
}

// 📌 [VIEW 1] 이용인별 일자표 (주말 항상 표시 + 연한 회색 구분)
function renderUserDateMatrixHTML(model, opts) {
  const mCols = getActiveMetricCols(opts);
  const span = mCols.length;

  const targetUsers = model.userNames.filter(uName => {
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

  // 같은 제공인력끼리 그룹 헤더 묶음 생성 (결제ID 함께 표시)
  const providerGroups = [];
  targetUsers.forEach(uName => {
    const pName = model.userSummaries[uName]?.assignedStaff || '미매칭';
    const lastGrp = providerGroups[providerGroups.length - 1];
    if (lastGrp && lastGrp.staffName === pName) {
      lastGrp.users.push(uName);
    } else {
      const sObj = (staff || []).find(s => s.name === pName);
      providerGroups.push({
        staffName: pName,
        paymentId: sObj?.paymentId || '',
        users: [uName]
      });
    }
  });

  let html = `
    <div class="overflow-auto max-h-[72vh]">
      <table class="w-full text-xs border-collapse text-center whitespace-nowrap">
        <thead class="sticky top-0 z-30 bg-slate-100 text-slate-800 shadow-2xs">
          <tr>
            <th rowspan="3" class="sticky left-0 z-40 bg-slate-100 p-2.5 border-b border-r border-slate-300 font-black min-w-[62px]">날짜</th>
            <th rowspan="3" class="sticky left-[62px] z-40 bg-slate-100 p-2 border-b border-r-2 border-slate-300 font-black min-w-[38px]">요일</th>
            ${providerGroups.map(g => `
              <th colspan="${g.users.length * span}" class="px-2 py-1.5 border-b border-r-2 border-slate-300 bg-blue-50/90 text-blue-900">
                <div class="font-black text-xs sm:text-sm">${g.staffName}</div>
                ${g.paymentId ? `<div class="text-[10px] font-bold text-blue-600">${g.paymentId}</div>` : `<div class="text-[10px] font-bold text-slate-400">ID 미등록</div>`}
              </th>
            `).join('')}
          </tr>
          <tr>
            ${targetUsers.map(uName => {
              const sum = model.userSummaries[uName];
              const vBadge = sum.vInfo.voucherType === '확장형' ? 'text-indigo-700' : 'text-emerald-700';
              return `
                <th colspan="${span}" class="px-2 py-1.5 border-b border-r-2 border-slate-300 bg-slate-50">
                  <div class="font-black text-slate-900 text-xs sm:text-sm">${uName}</div>
                  <div class="text-[10px] font-bold ${vBadge}">${sum.vInfo.voucherType} ${sum.vInfo.monthlyLimit}h</div>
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

  model.days.forEach(d => {
    const st = getDayRowStyleClasses(d);

    html += `<tr class="${st.rowBg}">`;
    html += `<td class="sticky left-0 z-20 ${st.stickyBg} px-2 py-1.5 border-r border-slate-300/70 font-black ${d.isWeekend ? 'text-slate-500' : 'text-slate-800'}">${d.dateStr.slice(5)}</td>`;
    html += `<td class="sticky left-[62px] z-20 ${st.stickyBg} px-1.5 py-1.5 border-r-2 border-slate-300 ${st.dayColor}" title="${d.holidayNote || ''}">${d.isHoliday ? '휴무' : d.dayLabel}</td>`;

    targetUsers.forEach(uName => {
      const cell = model.cellMap[`${d.dateStr}__${uName}`];
      const isMatch = cellMatchesFilter(cell, opts.filter);
      const dimClass = (!isMatch && opts.filter !== 'all' && !d.isWeekend) ? 'opacity-25' : '';

      if (d.isWeekend && cell.total === 0) {
        mCols.forEach((_, idx) => {
          const isLast = idx === span - 1;
          html += `<td class="bg-slate-200/70 px-1.5 py-1.5 ${isLast ? 'border-r-2 border-slate-300' : 'border-r border-slate-300/50'} text-slate-400">-</td>`;
        });
        return;
      }

      let cellBg = '';
      if (cell.status === 'absent') cellBg = 'bg-rose-50/90';
      else if (cell.status === 'short') cellBg = 'bg-amber-50/90';
      else if (cell.hasSub) cellBg = 'bg-purple-50/60';

      if (cell.status === 'absent' && cell.total === 0 && opts.showBadges) {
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

        // 카테고리별 대체인력 이름 표시 (정상 / 송영 / 인정 각각 개별 표시!)
        const catLabel = mc.label; // '정상' | '송영' | '인정' | '합계'
        const catSubStaffs = catLabel === '합계'
          ? (cell.subStaffs ? Array.from(cell.subStaffs) : [])
          : (cell.subStaffsByCat?.[catLabel] ? Array.from(cell.subStaffsByCat[catLabel]) : []);
        const catHasRetro = catLabel === '합계' ? cell.hasRetro : !!cell.retroByCat?.[catLabel];

        if (opts.showBadges) {
          if (idx === 0 && cell.status === 'absent') {
            badges += `<span class="ml-0.5 text-[9px] font-black text-rose-700 bg-rose-100 px-1 rounded">결석</span>`;
          } else if (idx === 0 && cell.status === 'short') {
            badges += `<span class="ml-0.5 text-[9px] font-black text-amber-800 bg-amber-200/80 px-1 rounded" title="기준 ${cell.expected}h 대비 ${cell.diffHours}h">${cell.diffHours}h</span>`;
          } else if (idx === 0 && cell.status === 'over') {
            badges += `<span class="ml-0.5 text-[9px] font-black text-white bg-teal-600 px-1 rounded" title="기준 ${cell.expected}h 대비 +${cell.diffHours}h 추가결제">+${cell.diffHours}h</span>`;
          }
          if (catSubStaffs.length > 0) {
            badges += catSubStaffs.map(sn => `<span class="ml-0.5 text-[9px] font-black text-purple-800 bg-purple-200/80 px-1 rounded" title="대체근무: ${sn}">${sn}</span>`).join('');
          }
          if (catHasRetro) {
            badges += `<span class="ml-0.5 text-[9px] font-black text-sky-800 bg-sky-200/80 px-1 rounded">소급</span>`;
          }
        }

        const tdBg = catSubStaffs.length > 0 ? 'bg-purple-50/70' : (cell.status === 'over' ? 'bg-teal-50/80' : cellBg);

        html += `
          <td onclick="openAttendanceDetailModal('${d.dateStr}', '${uName}', '')"
              class="${tdBg} ${dimClass} px-1.5 py-1.5 ${isLast ? 'border-r-2 border-slate-300' : 'border-r border-slate-100'} cursor-pointer hover:bg-blue-100/50 ${val > 0 ? 'font-black text-slate-900' : 'text-slate-300'}">
            ${fmtHours(val)}${badges}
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
              return `<td colspan="${span}" class="p-2 border-r-2 border-slate-300 text-sm font-black text-blue-700">
                <div>${fmtHours(sum.actualHours)}h</div>
                ${sum.recognized > 0 ? `<div class="text-[10px] font-bold text-slate-400">(인정 ${fmtHours(sum.recognized)}h 제외)</div>` : ''}
              </td>`;
            }).join('')}
          </tr>
          <tr class="bg-indigo-50/60 border-t border-slate-200">
            <td colspan="2" class="sticky left-0 z-20 bg-indigo-50 p-2 border-r-2 border-slate-300 text-indigo-900">월간이용율</td>
            ${targetUsers.map(uName => {
              const sum = model.userSummaries[uName];
              const remActual = Math.round((sum.vInfo.monthlyLimit - sum.actualHours) * 100) / 100;
              const over = sum.actualHours > sum.vInfo.monthlyLimit;
              return `
                <td colspan="${span}" class="p-2 border-r-2 border-slate-300 text-xs ${over ? 'text-rose-700 bg-rose-100/60' : 'text-indigo-800'}">
                  <div class="font-black">${sum.currentRate}%</div>
                  <div class="text-[10px] font-bold text-slate-500">(잔여 ${fmtHours(remActual)}h)</div>
                </td>
              `;
            }).join('')}
          </tr>
          <tr class="bg-emerald-50/60 border-t border-slate-200">
            <td colspan="2" class="sticky left-0 z-20 bg-emerald-50 p-2 border-r-2 border-slate-300 text-emerald-900">예상이용율</td>
            ${targetUsers.map(uName => {
              const sum = model.userSummaries[uName];
              return `
                <td colspan="${span}" class="p-2 border-r-2 border-slate-300 text-xs ${sum.canReach80 ? 'text-emerald-800' : 'text-rose-700 bg-rose-100/50'}">
                  <div class="font-black">${sum.projectedRate}%</div>
                  <div class="text-[10px] font-bold ${sum.canReach80 ? 'text-emerald-700' : 'text-rose-600'}">
                    ${sum.canReach80 ? `(결석가능 ${fmtHours(sum.allowableAbsentHours)}시간)` : `(80% 미달 ${fmtHours(sum.shortfallTo80)}시간 부족)`}
                  </div>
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

// 📌 [VIEW 2] 이용인 × 제공인력 일자표 (주말 연한 회색 상시 표시)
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

  const subStaffList = Array.from(new Set(model.sortedPairs.filter(p => p.isSub).map(p => p.staffName)));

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

  model.days.forEach(d => {
    const st = getDayRowStyleClasses(d);

    html += `<tr class="${st.rowBg}">`;
    html += `<td class="sticky left-0 z-20 ${st.stickyBg} px-2 py-1.5 border-r border-slate-300/70 font-black ${d.isWeekend ? 'text-slate-500' : 'text-slate-800'}">${d.dateStr.slice(5)}</td>`;
    html += `<td class="sticky left-[62px] z-20 ${st.stickyBg} px-1.5 py-1.5 border-r-2 border-slate-300 ${st.dayColor}">${d.isHoliday ? '휴무' : d.dayLabel}</td>`;

    targetPairs.forEach(p => {
      const pc = model.pairCellMap[`${d.dateStr}__${p.userName}__${p.staffName}`] || { normal: 0, transport: 0, recognized: 0, total: 0 };

      if (d.isWeekend && pc.total === 0) {
        mCols.forEach((_, idx) => {
          const isLast = idx === span - 1;
          html += `<td class="bg-slate-200/70 px-1.5 py-1.5 ${isLast ? 'border-r-2 border-slate-300' : 'border-r border-slate-300/50'} text-slate-400">-</td>`;
        });
        return;
      }

      const cellBg = (p.isSub && pc.total > 0) ? 'bg-purple-50/70' : '';
      mCols.forEach((mc, idx) => {
        const val = pc[mc.key] || 0;
        const isLast = idx === span - 1;
        const retroTag = (opts.showBadges && idx === 0 && pc.hasRetro) ? `<span class="ml-0.5 text-[9px] font-black text-sky-800 bg-sky-200/80 px-1 rounded">소급</span>` : '';
        html += `
          <td onclick="openAttendanceDetailModal('${d.dateStr}', '${p.userName}', '${p.staffName}')"
              class="${cellBg} px-1.5 py-1.5 ${isLast ? 'border-r-2 border-slate-300' : 'border-r border-slate-100'} cursor-pointer hover:bg-blue-100/50 ${val > 0 ? 'font-black text-slate-900' : 'text-slate-300'}">
            ${fmtHours(val)}${retroTag}
          </td>
        `;
      });
    });

    subStaffList.forEach(sName => {
      if (d.isWeekend) {
        html += `<td class="bg-slate-200/70 px-2 py-1.5 border-r border-slate-300/50 text-slate-400">-</td>`;
        return;
      }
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

// 📌 [VIEW 3] 제공인력별 보기 (선택한 제공인력에 매칭된 이용인들의 일자표 + 결석/휴가 시 대체인력 열 함께 표시)
function renderByProviderUsersMatrixHTML(model, opts) {
  if (!attSelectedStaff) {
    return `<div class="p-8 text-center text-slate-400 font-bold">상단 목록에서 조회할 제공인력을 선택해 주세요.</div>`;
  }

  const matchedUsers = (model.matchedUsersByStaff[attSelectedStaff] || []).filter(uName => {
    if (opts.query && !uName.toLowerCase().includes(opts.query)) return false;
    return true;
  });

  if (matchedUsers.length === 0) {
    return `<div class="p-8 text-center text-slate-400 font-bold">'${attSelectedStaff}' 제공인력에게 이번 달 매칭된 이용인이 없습니다.</div>`;
  }

  const mCols = getActiveMetricCols(opts);
  const span = mCols.length;

  // 각 매칭 이용인별로: [담당 제공인력 열] + [해당 이용인을 결제한 대체인력 열들] 구성
  const userGroups = matchedUsers.map(uName => {
    const subPairs = model.sortedPairs.filter(p => p.userName === uName && p.staffName !== attSelectedStaff);
    const cols = [
      { userName: uName, staffName: attSelectedStaff, isSub: false },
      ...subPairs.map(p => ({ userName: uName, staffName: p.staffName, isSub: true }))
    ];
    return { userName: uName, cols };
  });

  const flatCols = userGroups.flatMap(g => g.cols);

  // 휴가 <-> 바우처 결제 불일치 사전 점검
  const vacWarnings = [];
  const rowWarnMap = {};
  model.days.forEach(d => {
    if (d.isWeekend) return;
    const providerOnVac = typeof isStaffOnVacationOnDate === 'function' && isStaffOnVacationOnDate(attSelectedStaff, d.dateStr);

    let hasPrimaryPay = false;
    let hasSubPay = false;
    const subNames = new Set();

    flatCols.forEach(c => {
      const pc = model.pairCellMap[`${d.dateStr}__${c.userName}__${c.staffName}`];
      const actualPay = (pc?.normal || 0) + (pc?.transport || 0);
      if (actualPay > 0) {
        if (c.isSub) {
          hasSubPay = true;
          subNames.add(c.staffName);
        } else {
          hasPrimaryPay = true;
        }
      }
    });

    if (providerOnVac && hasPrimaryPay) {
      const msg = `${d.dateStr.slice(5)}(${d.dayLabel}): 휴가로 등록되어 있으나 담당인력(${attSelectedStaff}) 바우처 결제가 있습니다.`;
      vacWarnings.push({ type: 'vac_paid', msg });
      rowWarnMap[d.dateStr] = { type: 'vac_paid', msg };
    } else if (!providerOnVac && hasSubPay) {
      const msg = `${d.dateStr.slice(5)}(${d.dayLabel}): 대체인력(${Array.from(subNames).join(', ')}) 결제가 있으나 휴가가 등록되지 않았습니다.`;
      vacWarnings.push({ type: 'sub_no_vac', msg });
      rowWarnMap[d.dateStr] = { type: 'sub_no_vac', msg };
    }

    // 결석 / 지각·조퇴(사유 미입력) 및 추가결제(실제 프로그램 미등록 불일치) 경고 추가
    matchedUsers.forEach(uName => {
      const uCell = model.cellMap[`${d.dateStr}__${uName}`];
      if (!uCell) return;
      if (uCell.status === 'absent' || uCell.status === 'short') {
        const savedNote = (typeof attendanceNotes !== 'undefined' && attendanceNotes?.[`${d.dateStr}__${uName}`]?.reason) || '';
        if (!String(savedNote).trim()) {
          const statusLabel = uCell.status === 'absent' ? '결석' : `지각/조퇴(${uCell.diffHours}h)`;
          vacWarnings.push({
            type: 'no_note',
            msg: `${d.dateStr.slice(5)}(${d.dayLabel}) ${uName}: ${statusLabel} 사유 미입력`
          });
        }
      } else if (uCell.status === 'over') {
        // 프로그램 실제 일정 시간과 바우처 결제시간이 이미 일치하면 경고 자동 해제
        let isMatchedWithProgram = false;
        if (typeof buildUserMonthlyReportData === 'function') {
          const [ry, rm] = d.dateStr.split('-').map(Number);
          const dayRpt = buildUserMonthlyReportData(ry, rm, uName)?.days?.find(x => x.dateStr === d.dateStr);
          if (dayRpt && Math.abs(dayRpt.dayTotal - dayRpt.voucherActualTotal) <= 0.01) {
            isMatchedWithProgram = true;
          }
        }
        if (!isMatchedWithProgram) {
          vacWarnings.push({
            type: 'over_pay',
            msg: `${d.dateStr.slice(5)}(${d.dayLabel}) ${uName}: 추가결제(+${fmtHours(uCell.diffHours)}h) — 프로그램 추가이용 등록 필요`
          });
        }
      }
    });
  });

  const warningBannerHtml = vacWarnings.length > 0 ? `
    <div class="px-4 py-2.5 bg-rose-50 border-b border-rose-200 text-xs sm:text-sm font-bold text-rose-800 space-y-1">
      <div class="font-black text-rose-700 flex items-center gap-1.5">
        <i class="fa-solid fa-triangle-exclamation"></i>
        확인 필요 경고 — 휴가·대체 불일치 / 사유 미입력 / 추가결제 (${vacWarnings.length}건)
      </div>
      <div class="flex flex-wrap gap-x-4 gap-y-0.5 text-xs font-bold">
        ${vacWarnings.map(w => `<span class="${w.type === 'no_note' ? 'text-amber-800' : (w.type === 'over_pay' ? 'text-teal-700' : 'text-rose-700')}">• ${w.msg}</span>`).join('')}
      </div>
    </div>
  ` : '';

  let html = `
    <div class="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs font-bold">
      <div class="text-slate-700">
        <i class="fa-solid fa-user-tie text-blue-600"></i> 담당 제공인력: <strong class="text-blue-700 font-black text-sm">${attSelectedStaff}</strong>
        <span class="text-slate-400 mx-1.5">|</span>
        매칭 이용인: <strong class="text-slate-900">${matchedUsers.join(', ')}</strong>
      </div>
      <div class="text-[11px] text-purple-700"><i class="fa-solid fa-circle-info"></i> 담당 제공인력 휴가·결석 시 투입된 대체인력 열이 보라색으로 함께 표시됩니다.</div>
    </div>
    ${warningBannerHtml}
    <div class="overflow-auto max-h-[70vh]">
      <table class="w-auto text-sm border-collapse text-center whitespace-nowrap border-r-2 border-slate-300">
        <thead class="sticky top-0 z-30 bg-slate-100 text-slate-800 shadow-2xs">
          <tr>
            <th rowspan="3" class="sticky left-0 z-40 bg-slate-100 px-2.5 py-2.5 border-b border-r border-slate-300 font-black w-[76px] min-w-[76px]">날짜</th>
            <th rowspan="3" class="sticky left-[76px] z-40 bg-slate-100 px-2 py-2 border-b border-r border-slate-300 font-black w-[52px] min-w-[52px]">요일</th>
            <th rowspan="3" class="sticky left-[128px] z-40 bg-slate-100 px-2 py-2 border-b border-r-2 border-slate-300 font-black w-[72px] min-w-[72px]">휴가</th>
            ${userGroups.map(g => {
              const sum = model.userSummaries[g.userName];
              return `
                <th colspan="${g.cols.length * span}" class="p-2 border-b border-r-2 border-slate-300 bg-slate-50">
                  <span class="font-black text-slate-900 text-sm sm:text-base">${g.userName}</span>
                  <span class="text-xs font-bold text-slate-500 ml-1">(${sum?.vInfo?.voucherType || ''} ${sum?.vInfo?.monthlyLimit || ''}h)</span>
                </th>
              `;
            }).join('')}
          </tr>
          <tr>
            ${flatCols.map(c => `
              <th colspan="${span}" class="px-2 py-1.5 border-b border-r-2 border-slate-300 ${c.isSub ? 'bg-purple-100/80 text-purple-900' : 'bg-white text-blue-700'} font-extrabold text-xs sm:text-sm">
                ${c.staffName}${c.isSub ? ' (대체)' : ' (담당)'}
              </th>
            `).join('')}
          </tr>
          <tr>
            ${flatCols.map(() => mCols.map((mc, idx) => `
              <th class="px-2 py-1.5 bg-slate-100 border-b ${idx === span - 1 ? 'border-r-2 border-slate-300' : 'border-r border-slate-200'} text-xs font-bold text-slate-600 w-[86px] min-w-[86px]">${mc.label}</th>
            `).join('')).join('')}
          </tr>
        </thead>
        <tbody class="divide-y divide-slate-200">
  `;

  model.days.forEach(d => {
    const st = getDayRowStyleClasses(d);
    const providerOnVac = !d.isWeekend && typeof isStaffOnVacationOnDate === 'function' && isStaffOnVacationOnDate(attSelectedStaff, d.dateStr);
    const rowWarn = rowWarnMap[d.dateStr] || null;

    let vacCellHtml = '';
    let vacCellBg = st.stickyBg;
    if (d.isWeekend) {
      vacCellHtml = '<span class="text-slate-300">-</span>';
    } else if (rowWarn?.type === 'vac_paid') {
      vacCellBg = 'bg-rose-100';
      vacCellHtml = `<span class="text-xs font-black text-rose-700" title="${rowWarn.msg}"><i class="fa-solid fa-triangle-exclamation"></i> 휴가</span>`;
    } else if (rowWarn?.type === 'sub_no_vac') {
      vacCellBg = 'bg-amber-100';
      vacCellHtml = `<span class="text-xs font-black text-amber-800" title="${rowWarn.msg}"><i class="fa-solid fa-triangle-exclamation"></i> 미등록</span>`;
    } else if (providerOnVac) {
      vacCellBg = 'bg-emerald-50';
      vacCellHtml = `<span class="text-xs font-black text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded">휴가</span>`;
    }

    html += `<tr class="${st.rowBg}">`;
    html += `<td class="sticky left-0 z-20 ${st.stickyBg} px-2.5 py-2 border-r border-slate-300/70 font-black w-[76px] min-w-[76px] ${d.isWeekend ? 'text-slate-500' : 'text-slate-800'}">${d.dateStr.slice(5)}</td>`;
    html += `<td class="sticky left-[76px] z-20 ${st.stickyBg} px-2 py-2 border-r border-slate-300/70 w-[52px] min-w-[52px] ${st.dayColor}">${d.isHoliday ? '휴무' : d.dayLabel}</td>`;
    html += `<td class="sticky left-[128px] z-20 ${vacCellBg} px-1.5 py-2 border-r-2 border-slate-300 w-[72px] min-w-[72px]">${vacCellHtml}</td>`;

    flatCols.forEach(c => {
      const uCell = model.cellMap[`${d.dateStr}__${c.userName}`];
      const pc = model.pairCellMap[`${d.dateStr}__${c.userName}__${c.staffName}`] || { normal: 0, transport: 0, recognized: 0, total: 0 };

      if (d.isWeekend && pc.total === 0) {
        mCols.forEach((_, idx) => {
          const isLast = idx === span - 1;
          html += `<td class="bg-slate-200/70 px-2 py-2 ${isLast ? 'border-r-2 border-slate-300' : 'border-r border-slate-300/50'} text-slate-400">-</td>`;
        });
        return;
      }

      // 이용인 전체가 결석인 평일은 담당 열에 '결석' 표시 (+ 사유 등록 여부 아이콘)
      const noteObj = (typeof attendanceNotes !== 'undefined' && attendanceNotes) ? attendanceNotes[`${d.dateStr}__${c.userName}`] : null;
      const noteIcon = noteObj?.reason ? ` <i class="fa-solid fa-comment-dots text-amber-600 text-xs" title="${String(noteObj.reason).replace(/"/g, '&quot;')}"></i>` : '';

      if (!c.isSub && uCell?.status === 'absent' && (uCell?.total || 0) === 0 && opts.showBadges) {
        html += `<td colspan="${span}" onclick="openAttendanceDetailModal('${d.dateStr}', '${c.userName}', '')" class="bg-rose-50/90 px-2 py-2 border-r-2 border-slate-300 cursor-pointer"><span class="text-xs font-black text-rose-600 bg-rose-100 px-2.5 py-0.5 rounded-full">결석</span>${noteIcon}</td>`;
        return;
      }

      let cellBg = '';
      if (c.isSub && pc.total > 0) cellBg = 'bg-purple-50/80';
      else if (!c.isSub && pc.total > 0 && uCell?.status === 'short') cellBg = 'bg-amber-50/90';
      else if (!c.isSub && pc.total > 0 && uCell?.status === 'over') cellBg = 'bg-teal-50/90';

      mCols.forEach((mc, idx) => {
        const val = pc[mc.key] || 0;
        const isLast = idx === span - 1;
        let badges = '';
        if (opts.showBadges && idx === 0) {
          if (!c.isSub && uCell?.status === 'absent') badges += `<span class="ml-1 text-[11px] font-black text-rose-700 bg-rose-100 px-1.5 py-0.5 rounded">결석</span>`;
          else if (pc.total > 0 && uCell?.status === 'short') badges += `<span class="ml-1 text-[11px] font-black text-amber-800 bg-amber-200/80 px-1.5 py-0.5 rounded">${uCell.diffHours}h</span>`;
          else if (pc.total > 0 && uCell?.status === 'over') badges += `<span class="ml-1 text-[11px] font-black text-white bg-teal-600 px-1.5 py-0.5 rounded">+${uCell.diffHours}h</span>`;
          if (pc.total > 0 && pc.hasRetro) badges += `<span class="ml-1 text-[11px] font-black text-sky-800 bg-sky-200/80 px-1.5 py-0.5 rounded">소급</span>`;
          if (!c.isSub && noteIcon) badges += noteIcon;
        }

        html += `
          <td onclick="openAttendanceDetailModal('${d.dateStr}', '${c.userName}', '${c.staffName}')"
              class="${cellBg} px-2 py-2 ${isLast ? 'border-r-2 border-slate-300' : 'border-r border-slate-100'} cursor-pointer hover:bg-blue-100/50 ${val > 0 ? 'font-black text-slate-900' : 'text-slate-300'}">
            ${fmtHours(val)}${badges}
          </td>
        `;
      });
    });

    html += `</tr>`;
  });

  // 하단 인력별 합계 및 이용인 총합 푸터
  html += `
        </tbody>
        <tfoot class="bg-slate-100 border-t-2 border-slate-300 font-black text-slate-900">
          <tr>
            <td colspan="3" class="sticky left-0 z-20 bg-slate-100 p-2 border-r-2 border-slate-300">인력별 합계</td>
            ${flatCols.map(c => {
              const totals = { normal: 0, transport: 0, recognized: 0, total: 0 };
              model.days.forEach(d => {
                const pc = model.pairCellMap[`${d.dateStr}__${c.userName}__${c.staffName}`];
                if (pc) {
                  totals.normal += pc.normal;
                  totals.transport += pc.transport;
                  totals.recognized += pc.recognized;
                  totals.total += pc.total;
                }
              });
              return mCols.map((mc, idx) => `
                <td class="p-2 ${idx === span - 1 ? 'border-r-2 border-slate-300' : 'border-r border-slate-200'} ${c.isSub ? 'bg-purple-50 text-purple-800' : 'text-blue-800'}">${fmtHours(totals[mc.key])}</td>
              `).join('');
            }).join('')}
          </tr>
          <tr class="bg-blue-50/70 border-t border-slate-200">
            <td colspan="3" class="sticky left-0 z-20 bg-blue-50 p-2 border-r-2 border-slate-300 text-blue-900">이용인 총합</td>
            ${userGroups.map(g => {
              const sum = model.userSummaries[g.userName];
              return `<td colspan="${g.cols.length * span}" class="p-2 border-r-2 border-slate-300 text-blue-800">${fmtHours(sum.total)}h / ${sum.vInfo.monthlyLimit}h (${sum.usageRate}%)</td>`;
            }).join('')}
          </tr>
        </tfoot>
      </table>
    </div>
  `;

  return html;
}

// 📌 [VIEW 5] 바우처정산 (1차 1~10일 / 2차 11~20일 / 3차 21~말일+인정 / 합계 / 80% 예상금액 비교)
function renderVoucherSettlementTableHTML(model, opts) {
  const rows = model.userNames
    .map(n => model.userSummaries[n])
    .filter(s => {
      if (opts.query) {
        if (!s.userName.toLowerCase().includes(opts.query) && !(s.assignedStaff || '').toLowerCase().includes(opts.query)) return false;
      }
      return true;
    });

  if (rows.length === 0) {
    return `<div class="p-8 text-center text-slate-400 font-bold">조건에 해당하는 이용인이 없습니다.</div>`;
  }

  const basePrice = getVoucherBaseUnitPriceForYear(model.year || attYear);
  const tot = {
    p1Hours: 0, p1Amount: 0,
    p2Hours: 0, p2Amount: 0,
    p3Hours: 0, p3Amount: 0,
    settleTotalHours: 0, settleTotalAmount: 0,
    fullMaxAmount: 0, expectedAmount: 0, expectedDiffAmount: 0
  };
  rows.forEach(s => {
    const st = s.settlement;
    tot.p1Hours += st.p1Hours; tot.p1Amount += st.p1Amount;
    tot.p2Hours += st.p2Hours; tot.p2Amount += st.p2Amount;
    tot.p3Hours += st.p3Hours; tot.p3Amount += st.p3Amount;
    tot.settleTotalHours += st.settleTotalHours; tot.settleTotalAmount += st.settleTotalAmount;
    tot.fullMaxAmount += st.fullMaxAmount; tot.expectedAmount += st.expectedAmount; tot.expectedDiffAmount += st.expectedDiffAmount;
  });

  return `
    <div class="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs font-bold">
      <div class="flex flex-wrap items-center gap-3 text-slate-700">
        <span class="flex items-center gap-1.5">
          <i class="fa-solid fa-won-sign text-blue-600"></i> ${model.year || attYear}년 기본 바우처 단가:
          <input type="number" id="voucherBasePriceInput" value="${basePrice}" step="10"
                 onchange="updateVoucherBaseUnitPrice(this.value)"
                 class="w-24 px-2 py-1 border border-blue-300 rounded-lg bg-white text-center font-black text-blue-800 outline-none"> 원
        </span>
        <span class="text-slate-400">|</span>
        <span class="text-[11px] text-slate-600">집중(150%): <strong class="text-indigo-700">${(Math.round((basePrice * 1.5) / 10) * 10).toLocaleString()}원</strong> · 2인그룹(100%): <strong class="text-slate-800">${basePrice.toLocaleString()}원</strong> · 3인그룹(80%): <strong class="text-emerald-700">${(Math.round((basePrice * 0.8) / 10) * 10).toLocaleString()}원</strong></span>
      </div>
      <div class="text-[11px] text-slate-500">실제 정산 금액: 업로드된 바우처 승인금액 합계 기준 · 예상 금액만 단가 수식 계산</div>
    </div>

    <div class="overflow-x-auto">
      <table class="w-full text-xs border-collapse text-center whitespace-nowrap">
        <thead class="bg-slate-100 text-slate-700 font-black border-b-2 border-slate-300">
          <tr>
            <th rowspan="2" class="sticky left-0 z-20 bg-slate-100 p-2.5 text-left border-r border-slate-300 min-w-[74px]">이용인</th>
            <th rowspan="2" class="p-2 border-r border-slate-200">담당교사</th>
            <th rowspan="2" class="p-2 border-r border-slate-200">구분</th>
            <th rowspan="2" class="p-2 border-r border-slate-200">비율</th>
            <th rowspan="2" class="p-2 border-r-2 border-slate-300">단가</th>
            <th colspan="2" class="p-1.5 border-b border-r-2 border-slate-300 bg-blue-50 text-blue-900">1차 (1~10일)</th>
            <th colspan="2" class="p-1.5 border-b border-r-2 border-slate-300 bg-sky-50 text-sky-900">2차 (11~20일)</th>
            <th colspan="2" class="p-1.5 border-b border-r-2 border-slate-300 bg-indigo-50 text-indigo-900">3차 (21~말일+인정)</th>
            <th colspan="2" class="p-1.5 border-b border-r-2 border-slate-300 bg-emerald-50 text-emerald-900">현재 정산 합계</th>
            <th rowspan="2" class="p-2 border-r border-slate-200 bg-amber-50 text-amber-900">바우처<br>생성금액</th>
            <th rowspan="2" class="p-2 border-r border-slate-200 bg-indigo-50 text-indigo-900">예상금액</th>
            <th rowspan="2" class="p-2 bg-slate-50 text-slate-700">차이</th>
          </tr>
          <tr>
            <th class="p-1.5 border-r border-slate-200 bg-blue-50/70">시간</th>
            <th class="p-1.5 border-r-2 border-slate-300 bg-blue-50/70">금액</th>
            <th class="p-1.5 border-r border-slate-200 bg-sky-50/70">시간</th>
            <th class="p-1.5 border-r-2 border-slate-300 bg-sky-50/70">금액</th>
            <th class="p-1.5 border-r border-slate-200 bg-indigo-50/70">시간</th>
            <th class="p-1.5 border-r-2 border-slate-300 bg-indigo-50/70">금액</th>
            <th class="p-1.5 border-r border-slate-200 bg-emerald-50/70">시간</th>
            <th class="p-1.5 border-r-2 border-slate-300 bg-emerald-50/70">금액</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-slate-200 font-bold">
          ${rows.map(s => {
            const st = s.settlement;
            return `
              <tr class="hover:bg-slate-50">
                <td class="sticky left-0 z-10 bg-white p-2.5 text-left font-black text-slate-900 border-r border-slate-300">${s.userName}</td>
                <td class="p-2 text-slate-700 border-r border-slate-200">${s.assignedStaff}</td>
                <td class="p-2 border-r border-slate-200">
                  <span class="px-2 py-0.5 rounded-full text-[11px] font-black ${s.vInfo.voucherType === '확장형' ? 'bg-indigo-100 text-indigo-800' : 'bg-emerald-100 text-emerald-800'}">${s.vInfo.monthlyLimit}h</span>
                </td>
                <td class="p-2 border-r border-slate-200 ${st.ratioPct === 150 ? 'text-rose-700 font-black' : (st.ratioPct === 80 ? 'text-emerald-700 font-black' : 'text-slate-600')}">${st.ratioPct}%</td>
                <td class="p-2 text-right border-r-2 border-slate-300 text-slate-600">${st.unitPrice.toLocaleString()}</td>
                <td class="p-2 border-r border-slate-100">${fmtHours(st.p1Hours)}</td>
                <td class="p-2 text-right border-r-2 border-slate-300">${st.p1Amount.toLocaleString()}</td>
                <td class="p-2 border-r border-slate-100">${fmtHours(st.p2Hours)}</td>
                <td class="p-2 text-right border-r-2 border-slate-300">${st.p2Amount.toLocaleString()}</td>
                <td class="p-2 border-r border-slate-100">
                  ${fmtHours(st.p3Hours)}
                  ${s.recognized > 0 ? `<span class="block text-[9px] text-amber-700">(인정 ${fmtHours(s.recognized)})</span>` : ''}
                </td>
                <td class="p-2 text-right border-r-2 border-slate-300">${st.p3Amount.toLocaleString()}</td>
                <td class="p-2 border-r border-slate-100 bg-emerald-50/30 font-black text-emerald-900">${fmtHours(st.settleTotalHours)}h</td>
                <td class="p-2 text-right border-r-2 border-slate-300 bg-emerald-50/30 font-black text-emerald-800">${st.settleTotalAmount.toLocaleString()}</td>
                <td class="p-2 text-right border-r border-slate-200 bg-amber-50/30 font-black text-amber-900">${st.fullMaxAmount.toLocaleString()}</td>
                <td class="p-2 text-right border-r border-slate-200 bg-indigo-50/25 font-black ${s.canReach80 ? 'text-emerald-700' : 'text-rose-700'}">${st.expectedAmount.toLocaleString()}</td>
                <td class="p-2 text-right font-black ${st.expectedDiffAmount > 0 ? 'text-rose-600' : 'text-slate-400'}">${st.expectedDiffAmount.toLocaleString()}</td>
              </tr>
            `;
          }).join('')}
        </tbody>
        <tfoot class="bg-slate-100 border-t-2 border-slate-300 font-black text-slate-900">
          <tr>
            <td colspan="5" class="sticky left-0 z-10 bg-slate-100 p-2.5 text-center border-r-2 border-slate-300">전체 합계 (${rows.length}명)</td>
            <td class="p-2 border-r border-slate-200">${fmtHours(tot.p1Hours)}</td>
            <td class="p-2 text-right border-r-2 border-slate-300 text-blue-800">${tot.p1Amount.toLocaleString()}</td>
            <td class="p-2 border-r border-slate-200">${fmtHours(tot.p2Hours)}</td>
            <td class="p-2 text-right border-r-2 border-slate-300 text-sky-800">${tot.p2Amount.toLocaleString()}</td>
            <td class="p-2 border-r border-slate-200">${fmtHours(tot.p3Hours)}</td>
            <td class="p-2 text-right border-r-2 border-slate-300 text-indigo-800">${tot.p3Amount.toLocaleString()}</td>
            <td class="p-2 border-r border-slate-200 bg-emerald-100/60 text-emerald-900">${fmtHours(tot.settleTotalHours)}h</td>
            <td class="p-2 text-right border-r-2 border-slate-300 bg-emerald-100/60 text-emerald-900">${tot.settleTotalAmount.toLocaleString()}</td>
            <td class="p-2 text-right border-r border-slate-200 bg-amber-100/60 text-amber-900">${tot.fullMaxAmount.toLocaleString()}</td>
            <td class="p-2 text-right border-r border-slate-200 bg-indigo-100/50 text-indigo-900">${tot.expectedAmount.toLocaleString()}</td>
            <td class="p-2 text-right text-rose-700">${tot.expectedDiffAmount.toLocaleString()}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  `;
}

// 📌 기준시간 기준 결석 가능 시간 -> 'N일 M시간' 변환 헬퍼 (미설정/요일별 상이 시 'X시간' 유지)
function formatAllowableAbsentDuration(hours, vInfo) {
  const num = Math.max(0, Number(hours || 0));
  const vals = DAY_NAMES.map(d => Number(vInfo?.dailyMap?.[d] ?? vInfo?.baseDaily ?? 0));
  const uniqueVals = [...new Set(vals)];
  if (uniqueVals.length !== 1 || !uniqueVals[0] || uniqueVals[0] <= 0) {
    return `${fmtHours(num)}시간`;
  }
  const daily = uniqueVals[0];
  const days = Math.floor((num + 0.001) / daily);
  const rem = Math.round((num - days * daily) * 100) / 100;
  if (days <= 0) return `${fmtHours(num)}시간`;
  if (rem < 0.01) return `${days}일`;
  return `${days}일 ${fmtHours(rem)}시간`;
}

// 📌 월간이용율 정렬 상태 및 토글
let attSummarySortKey = '';
let attSummarySortDir = 'asc'; // 'asc' | 'desc'

function toggleAttSummarySort(key) {
  if (attSummarySortKey === key) {
    attSummarySortDir = attSummarySortDir === 'asc' ? 'desc' : 'asc';
  } else {
    attSummarySortKey = key;
    attSummarySortDir = 'asc';
  }
  renderAttendanceSection();
}

function getAttSummarySortValue(s, key) {
  switch (key) {
    case 'userName': return s.userName || '';
    case 'voucher': return Number(s.vInfo?.monthlyLimit || 0);
    case 'stdDaily': return Number(s.vInfo?.baseDaily || 0);
    case 'assignedStaff': return s.assignedStaff || '';
    case 'attendDays': return Number(s.attendDays || 0);
    case 'normal': return Number(s.normal || 0);
    case 'transport': return Number(s.transport || 0);
    case 'actualHours': return Number(s.actualHours || 0);
    case 'remExpectedHours': return Number(s.remExpectedHours || 0);
    case 'projectedRate': return Number(s.projectedRate || 0);
    case 'allowableAbsentHours': return s.canReach80 ? Number(s.allowableAbsentHours || 0) : -Number(s.shortfallTo80 || 0);
    default: return '';
  }
}

function attSummarySortIcon(key) {
  if (attSummarySortKey !== key) return '<span class="ml-0.5 text-[10px] text-slate-300">↕</span>';
  return attSummarySortDir === 'asc'
    ? '<span class="ml-0.5 text-[10px] text-blue-600">▲</span>'
    : '<span class="ml-0.5 text-[10px] text-blue-600">▼</span>';
}

// 📌 [VIEW 4] 월간이용율 (80% 인정결제 충족 예측 & 앞으로 결석 가능 시간 확인표)
function renderMonthlyUsageRateTableHTML(model, opts) {
  const rows = model.userNames
    .map(n => model.userSummaries[n])
    .filter(s => {
      if (opts.query) {
        if (!s.userName.toLowerCase().includes(opts.query) && !(s.assignedStaff || '').toLowerCase().includes(opts.query)) return false;
      }
      if (opts.filter === 'issue') return s.shortCount > 0 || s.absentCount > 0;
      if (opts.filter === 'short') return s.shortCount > 0;
      if (opts.filter === 'absent') return s.absentCount > 0;
      if (opts.filter === 'sub') return s.subCount > 0;
      if (opts.filter === 'retro') return s.retroCount > 0;
      return true;
    });

  if (attSummarySortKey) {
    const dir = attSummarySortDir === 'asc' ? 1 : -1;
    rows.sort((a, b) => {
      const va = getAttSummarySortValue(a, attSummarySortKey);
      const vb = getAttSummarySortValue(b, attSummarySortKey);
      if (typeof va === 'number' && typeof vb === 'number') {
        if (va !== vb) return (va - vb) * dir;
      } else {
        const cmp = String(va).localeCompare(String(vb), 'ko-KR');
        if (cmp !== 0) return cmp * dir;
      }
      return (a.userName || '').localeCompare(b.userName || '', 'ko-KR');
    });
  }

  if (rows.length === 0) {
    return `<div class="p-8 text-center text-slate-400 font-bold">조건에 해당하는 이용인이 없습니다.</div>`;
  }

  return `
    <div class="px-4 py-3 bg-indigo-50/60 border-b border-indigo-100 flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-indigo-900">
      <div>
        <i class="fa-solid fa-circle-check text-indigo-600"></i>
        <strong>80% 인정결제 기준 안내:</strong> 기본형(132h)은 <strong>106시간</strong> 이상, 확장형(176h)은 <strong>141시간</strong> 이상 실제 이용(정상+송영) 시 잔여시간 인정결제 가능
      </div>
      <div class="text-[11px] text-indigo-700">
        ${model.maxUploadedDate ? `집계 기준일: ${model.maxUploadedDate} 이후 남은 근무일 정상 출석 가정` : `업로드 전 시뮬레이션: 이달 전체 근무일(${model.workingDaysCount}일) 정상 출석 가정`}
      </div>
    </div>
    <div class="overflow-x-auto">
      <table class="w-full text-xs sm:text-sm border-collapse text-center whitespace-nowrap">
        <thead class="bg-slate-50 text-slate-700 font-black border-b border-slate-200 select-none">
          <tr>
            <th onclick="toggleAttSummarySort('userName')" class="p-3 text-left cursor-pointer hover:bg-slate-100">이용인${attSummarySortIcon('userName')}</th>
            <th onclick="toggleAttSummarySort('voucher')" class="p-3 cursor-pointer hover:bg-slate-100">바우처 구분 (80%기준)${attSummarySortIcon('voucher')}</th>
            <th onclick="toggleAttSummarySort('stdDaily')" class="p-3 cursor-pointer hover:bg-slate-100">이달 기준시간${attSummarySortIcon('stdDaily')}</th>
            <th onclick="toggleAttSummarySort('assignedStaff')" class="p-3 cursor-pointer hover:bg-slate-100">담당교사${attSummarySortIcon('assignedStaff')}</th>
            <th onclick="toggleAttSummarySort('attendDays')" class="p-3 cursor-pointer hover:bg-slate-100">출석 / 조퇴·지각 / 결석${attSummarySortIcon('attendDays')}</th>
            <th onclick="toggleAttSummarySort('normal')" class="p-3 cursor-pointer hover:bg-slate-100">정상${attSummarySortIcon('normal')}</th>
            <th onclick="toggleAttSummarySort('transport')" class="p-3 cursor-pointer hover:bg-slate-100">송영${attSummarySortIcon('transport')}</th>
            <th onclick="toggleAttSummarySort('actualHours')" class="p-3 text-blue-700 cursor-pointer hover:bg-slate-100">현재 이용 (이용률)${attSummarySortIcon('actualHours')}</th>
            <th onclick="toggleAttSummarySort('remExpectedHours')" class="p-3 cursor-pointer hover:bg-slate-100">남은 예정시간${attSummarySortIcon('remExpectedHours')}</th>
            <th onclick="toggleAttSummarySort('projectedRate')" class="p-3 min-w-[190px] bg-indigo-50/60 text-indigo-900 cursor-pointer hover:bg-indigo-100/70">정상 이용 시 예상 이용률${attSummarySortIcon('projectedRate')}</th>
            <th onclick="toggleAttSummarySort('allowableAbsentHours')" class="p-3 bg-emerald-50/60 text-emerald-900 cursor-pointer hover:bg-emerald-100/70">앞으로 결석 가능 시간${attSummarySortIcon('allowableAbsentHours')}</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-slate-100 font-bold">
          ${rows.map(s => {
            const barWidth = Math.min(100, Math.max(0, s.projectedRate));
            const barColor = s.canReach80 ? 'bg-emerald-600' : 'bg-rose-600';

            const absentLabel = formatAllowableAbsentDuration(s.allowableAbsentHours, s.vInfo);
            let absentAllowBadge = '';
            if (!s.canReach80) {
              absentAllowBadge = `<span class="px-2.5 py-1 rounded-xl bg-rose-100 text-rose-700 font-black text-xs">불가 (${fmtHours(s.shortfallTo80)}h 부족)</span>`;
            } else if (s.alreadyReached80) {
              absentAllowBadge = `<span class="px-2.5 py-1 rounded-xl bg-emerald-100 text-emerald-800 font-black text-xs">${absentLabel} <span class="text-[10px]">(80% 달성)</span></span>`;
            } else {
              const warnLow = s.allowableAbsentHours < s.vInfo.baseDaily;
              absentAllowBadge = `<span class="px-2.5 py-1 rounded-xl ${warnLow ? 'bg-amber-100 text-amber-900' : 'bg-blue-100 text-blue-800'} font-black text-xs">최대 ${absentLabel}</span>`;
            }

            return `
              <tr class="hover:bg-slate-50/80">
                <td class="p-3 text-left font-black text-slate-900">${s.userName}</td>
                <td class="p-3">
                  <span class="px-2.5 py-0.5 rounded-full text-xs font-black ${s.vInfo.voucherType === '확장형' ? 'bg-indigo-100 text-indigo-800' : 'bg-emerald-100 text-emerald-800'}">
                    ${s.vInfo.voucherType} (${s.vInfo.monthlyLimit}h)
                  </span>
                  <span class="block text-[10px] text-slate-400 mt-0.5">80%: ${fmtHours(s.target80Hours)}h</span>
                </td>
                <td class="p-3 text-xs ${s.vInfo.hasCustomStdHours ? 'text-indigo-700 font-black' : 'text-slate-600'}">${s.vInfo.stdDesc}</td>
                <td class="p-3 text-slate-700">${s.assignedStaff}</td>
                <td class="p-3 text-xs">
                  <span class="text-slate-800 font-black">${s.attendDays}일</span>
                  <span class="text-slate-300 mx-1">/</span>
                  <span class="${s.shortCount ? 'text-amber-700 font-black' : 'text-slate-400'}">${s.shortCount}</span>
                  <span class="text-slate-300 mx-1">/</span>
                  <span class="${s.absentCount ? 'text-rose-600 font-black' : 'text-slate-400'}">${s.absentCount}</span>
                </td>
                <td class="p-3">${fmtHours(s.normal)}h</td>
                <td class="p-3">${fmtHours(s.transport)}h</td>
                <td class="p-3 font-black text-blue-700">
                  ${fmtHours(s.actualHours)}h
                  <span class="text-xs text-slate-500 font-bold">(${s.currentRate}%)</span>
                </td>
                <td class="p-3 text-slate-600">
                  ${fmtHours(s.remExpectedHours)}h
                  <span class="block text-[10px] text-slate-400">(남은 ${s.remWorkDays}일)</span>
                </td>
                <td class="p-3 bg-indigo-50/25">
                  <div class="flex items-center gap-2">
                    <div class="relative flex-1 h-3 bg-slate-200 rounded-full overflow-hidden">
                      <div class="h-full ${barColor} rounded-full" style="width:${barWidth}%"></div>
                      <div class="absolute top-0 bottom-0 border-l-2 border-slate-900/60" style="left:80%" title="80% 기준선"></div>
                    </div>
                    <span class="text-xs font-black ${s.canReach80 ? 'text-indigo-900' : 'text-rose-600'} w-12 text-right">${s.projectedRate}%</span>
                  </div>
                  <div class="text-[10px] font-bold ${s.canReach80 ? 'text-emerald-700' : 'text-rose-600'} mt-0.5 text-left">
                    예상 ${fmtHours(s.projectedHours)}h / ${s.vInfo.monthlyLimit}h ${s.canReach80 ? '· 인정결제 가능' : '· 80% 미달'}
                  </div>
                </td>
                <td class="p-3 bg-emerald-50/20">${absentAllowBadge}</td>
              </tr>
            `;
          }).join('')}
        </tbody>
      </table>
    </div>
  `;
}


// =========================================================================
// [SECTION 5] 셀 클릭 상세 팝업 & 월별 기준시간 설정 모달 & 엑셀 내보내기
// =========================================================================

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
    titleEl.innerText = `${dateStr} · ${userName} 바우처 승인 상세`;
  } else if (staffName) {
    cell = lastAttendanceModel.staffCellMap[`${dateStr}__${staffName}`];
    records = cell?.records || [];
    titleEl.innerText = `${dateStr} · ${staffName} 제공인력 결제 상세`;
  }

  const assigned = userName ? (lastAttendanceModel.assignedStaffByUser[userName] || '미매칭') : '';
  subEl.innerText = userName
    ? `담당교사: ${assigned} | 일 기준시간: ${cell?.expected ?? '-'}시간 | 실제 결제합계: ${fmtHours(cell?.total || 0)}시간`
    : `총 결제시간: ${fmtHours(cell?.total || 0)}시간 (${records.length}건)`;

  // 결석/조퇴/지각 사유(특이사항) 편집 영역 — 정상 결제일은 숨김, 미달·결석일만 노출
  // 추가결제(over)일은 사유 입력란 대신 기준시간 -> 실제결제시간 안내 배너 + 추가이용 등록 버튼 표시
  const userDayCell = userName ? lastAttendanceModel.cellMap[`${dateStr}__${userName}`] : null;
  const isIssueDay = userDayCell && (userDayCell.status === 'absent' || userDayCell.status === 'short');
  const isOverDay = userDayCell && userDayCell.status === 'over';

  let noteEditorHtml = '';
  if (userName && isOverDay) {
    const actualPay = Math.round(((userDayCell.normal || 0) + (userDayCell.transport || 0)) * 100) / 100;
    noteEditorHtml = `
      <div class="p-3.5 bg-teal-50 border border-teal-300 rounded-2xl flex flex-wrap items-center justify-between gap-2 mb-3">
        <div class="text-xs sm:text-sm font-black text-teal-900">
          <i class="fa-solid fa-clock-rotate-left text-teal-600 mr-1"></i>
          추가결제(추가이용) — 기준시간 <strong>${fmtHours(userDayCell.expected)}시간</strong> → 실제결제 <strong>${fmtHours(actualPay)}시간</strong> <span class="bg-teal-600 text-white text-[11px] px-1.5 py-0.5 rounded ml-1">+${fmtHours(userDayCell.diffHours)}h</span>
        </div>
        <button type="button" onclick="closeAttendanceDetailModal(); if (typeof jumpToProgramDate === 'function') jumpToProgramDate('${dateStr}');" class="px-3 py-1.5 bg-teal-600 hover:bg-teal-700 text-white font-black text-xs rounded-xl shrink-0">
          <i class="fa-solid fa-plus mr-1"></i> 추가이용 등록
        </button>
      </div>
    `;
  } else if (userName && isIssueDay) {
    const noteKey = `${dateStr}__${userName}`;
    const savedNoteObj = (typeof attendanceNotes !== 'undefined' && attendanceNotes?.[noteKey]) || null;
    const savedReason = savedNoteObj?.reason || '';
    const isShort = userDayCell.status === 'short';
    const hasManualType = savedNoteObj?.type === 'late' || savedNoteObj?.type === 'early';
    const uObjForGuess = (users || []).find(u => u.name === userName);
    const guessedType = (isShort && !hasManualType && typeof guessLateOrEarlyFromVouchers === 'function')
      ? guessLateOrEarlyFromVouchers(null, null, userDayCell.records || [], uObjForGuess?.hoursType || '', userDayCell.expected)
      : 'early';
    const effectiveType = hasManualType ? savedNoteObj.type : guessedType;
    const safeReason = String(savedReason).replace(/"/g, '&quot;');
    const issueLabel = isShort ? `지각·조퇴 사유 (${fmtHours(userDayCell.diffHours)}h)` : '결석 사유';
    const presets = ['개인 사정', '병원 진료', '컨디션 난조', '가정 행사', '교통 사정', '학교/기관 일정'];
    const typeRadioHtml = isShort ? `
      <div class="flex items-center gap-2 bg-white px-2.5 py-1 rounded-lg border border-amber-300 text-xs font-black">
        <label class="flex items-center gap-1 cursor-pointer text-amber-900">
          <input type="radio" name="attDetailNoteType" value="late" ${effectiveType === 'late' ? 'checked' : ''} class="w-3.5 h-3.5 accent-amber-600"> 지각
        </label>
        <label class="flex items-center gap-1 cursor-pointer text-amber-900">
          <input type="radio" name="attDetailNoteType" value="early" ${effectiveType !== 'late' ? 'checked' : ''} class="w-3.5 h-3.5 accent-amber-600"> 조퇴
        </label>
        ${!hasManualType ? `<span class="text-[10px] font-bold text-slate-400">(자동)</span>` : ''}
      </div>
    ` : '';
    noteEditorHtml = `
      <div class="p-3.5 bg-amber-50/70 border border-amber-200 rounded-2xl space-y-2 mb-3">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex flex-wrap items-center gap-2">
            <span class="text-xs font-black text-amber-900"><i class="fa-solid fa-pen-to-square text-amber-600"></i> 특이사항 / ${issueLabel}</span>
            ${typeRadioHtml}
          </div>
          ${savedReason ? `<span class="text-[10px] font-bold text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded-full">저장됨</span>` : ''}
        </div>
        <div class="flex flex-wrap gap-1.5">
          ${presets.map(p => `<button type="button" onclick="applyAttNotePreset('${p}')" class="px-2 py-1 bg-white hover:bg-amber-100 border border-amber-200 rounded-lg text-[11px] font-bold text-amber-900">${p}</button>`).join('')}
        </div>
        <div class="flex gap-2">
          <input type="text" id="attDetailNoteInput" value="${safeReason}" placeholder="${isShort ? '예: 병원 진료로 조퇴, 늦은 등원 등' : '예: 병원 진료, 개인 사정 등'}" class="flex-1 px-3 py-2 bg-white border border-amber-300 rounded-xl text-xs font-bold outline-none focus:border-amber-500">
          <button type="button" onclick="saveAttDetailNote('${dateStr}', '${userName}')" class="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white font-black text-xs rounded-xl shrink-0">사유 저장</button>
        </div>
      </div>
    `;
  }

  let recordsHtml = '';
  if (records.length === 0) {
    recordsHtml = cell?.status === 'absent'
      ? `<div class="p-4 bg-rose-50 border border-rose-200 rounded-2xl text-rose-800 font-bold">해당 평일에 승인된 바우처 결제 내역이 없어 <strong>결석</strong>으로 판정되었습니다. (일 기준시간: ${cell.expected}시간)</div>`
      : `<div class="p-4 bg-slate-50 border border-slate-200 rounded-2xl text-slate-500 font-bold">승인 내역이 없습니다. ${cell?.inactiveReason ? `(사유: ${cell.inactiveReason})` : ''}</div>`;
  } else {
    recordsHtml = records.map(r => `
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
  bodyEl.innerHTML = noteEditorHtml + recordsHtml;

  modal.classList.remove('hidden');
}

function applyAttNotePreset(text) {
  const inp = document.getElementById('attDetailNoteInput');
  if (!inp) return;
  inp.value = text;
  inp.focus();
}

function saveAttDetailNote(dateStr, userName) {
  const inp = document.getElementById('attDetailNoteInput');
  if (!inp) return;
  const reason = inp.value.trim();
  const typeRadio = document.querySelector('input[name="attDetailNoteType"]:checked');
  const noteType = typeRadio ? typeRadio.value : null;
  const key = `${dateStr}__${userName}`;
  if (typeof attendanceNotes === 'undefined' || !attendanceNotes) attendanceNotes = {};

  if (!reason && !noteType) {
    delete attendanceNotes[key];
  } else {
    attendanceNotes[key] = {
      reason,
      ...(noteType ? { type: noteType } : {}),
      updatedAt: new Date().toISOString().slice(0, 10)
    };
  }
  saveAll();
  renderAttendanceSection();
  alert((reason || noteType) ? '특이사항/구분이 저장되었습니다.' : '특이사항/사유가 삭제되었습니다.');
  closeAttendanceDetailModal();
}

function closeAttendanceDetailModal() {
  document.getElementById('attendanceDetailModal')?.classList.add('hidden');
}

// 📌 기준시간 설정 모달 전용 현재 조회 연·월
let stdModalYear = attYear;
let stdModalMonth = attMonth;

// 📌 월별 기준시간 설정 모달 열기 (바우처 구분은 읽기전용 표시)
function openAttendanceStdHoursModal() {
  stdModalYear = attYear;
  stdModalMonth = attMonth;
  const ym = `${stdModalYear}-${String(stdModalMonth).padStart(2, '0')}`;
  const mCfg = getMonthlyStdConfigForYM(ym);
  renderStdHoursModalWithConfig(ym, mCfg);
  document.getElementById('attendanceStdHoursModal')?.classList.remove('hidden');
}

// 📌 기준시간 설정 모달 내 이전달/다음달 이동
function changeStdModalMonth(delta) {
  stdModalMonth += delta;
  if (stdModalMonth < 1) { stdModalMonth = 12; stdModalYear -= 1; }
  if (stdModalMonth > 12) { stdModalMonth = 1; stdModalYear += 1; }
  const ym = `${stdModalYear}-${String(stdModalMonth).padStart(2, '0')}`;
  const mCfg = getMonthlyStdConfigForYM(ym);
  renderStdHoursModalWithConfig(ym, mCfg);
}

function renderStdHoursModalWithConfig(ym, mCfg) {
  const titleEl = document.getElementById('stdModalMonthTitle');
  if (titleEl) titleEl.innerText = `${stdModalYear}년 ${stdModalMonth}월 기준시간 설정`;

  const basicInp = document.getElementById('stdMonthDefaultBasic');
  const extInp = document.getElementById('stdMonthDefaultExt');
  if (basicInp) basicInp.value = mCfg.defaultBasic;
  if (extInp) extInp.value = mCfg.defaultExt;

  const tbody = document.getElementById('attStdHoursTableBody');
  if (!tbody) return;

  const [y, m] = ym.split('-').map(Number);
  const monthFirstDate = new Date(y, m - 1, 1);
  const monthLastDate = new Date(y, m, 0, 23, 59, 59);

  const activeUsers = (users || []).filter(u => {
    if (u.status === '종료' && !u.endDate) return false;
    if (u.startDate && new Date(u.startDate) > monthLastDate) return false;
    if (u.endDate && new Date(u.endDate) < monthFirstDate) return false;
    return true;
  });

  tbody.innerHTML = activeUsers.map(u => {
    const vType = typeof getUserBaseVoucherType === 'function' ? getUserBaseVoucherType(u) : (u.voucherType || '기본형');
    const limit = vType === '확장형' ? 176 : 132;
    const baseDaily = vType === '확장형' ? mCfg.defaultExt : mCfg.defaultBasic;
    const ov = mCfg.overrides?.[u.name];
    const isCustom = !!(ov && ov.enabled);

    const disAttr = isCustom ? '' : 'disabled';
    const inpClass = isCustom
      ? 'bg-white border-indigo-300 text-indigo-900'
      : 'bg-slate-100 border-slate-200 text-slate-400';

    return `
      <tr data-uname="${u.name}" data-vtype="${vType}" class="hover:bg-slate-50">
        <td class="p-2.5 font-black text-slate-900">${u.name}</td>
        <td class="p-2 text-center">
          <span class="inline-block px-2.5 py-1 rounded-full text-xs font-black ${vType === '확장형' ? 'bg-indigo-100 text-indigo-800' : 'bg-emerald-100 text-emerald-800'}">
            ${vType} (${limit}h)
          </span>
        </td>
        <td class="p-2 text-center">
          <input type="checkbox" id="bulkCustom_${u.id}" data-uid="${u.id}" ${isCustom ? 'checked' : ''} onchange="onBulkStdCustomToggle('${u.id}', '${vType}')" class="w-4 h-4 accent-indigo-600 cursor-pointer">
        </td>
        ${DAY_NAMES.map(d => {
          const val = (isCustom && ov?.days?.[d] !== undefined) ? ov.days[d] : baseDaily;
          return `
            <td class="p-1.5 text-center">
              <input type="number" step="0.5" min="0" max="12" id="bulkStd_${u.id}_${d}" value="${val}" ${disAttr}
                     class="w-12 p-1.5 text-center border rounded-lg font-black text-xs outline-none ${inpClass}">
            </td>
          `;
        }).join('')}
      </tr>
    `;
  }).join('');
}

// 📌 이 달의 공통 일 기준시간(기본형/확장형) 변경 시 예외 미체크 이용인 입력칸 즉시 갱신
function onMonthDefaultHoursChange() {
  const defBasic = parseFloat(document.getElementById('stdMonthDefaultBasic')?.value) || 6;
  const defExt = parseFloat(document.getElementById('stdMonthDefaultExt')?.value) || 8;

  document.querySelectorAll('#attStdHoursTableBody tr[data-uname]').forEach(tr => {
    const vType = tr.getAttribute('data-vtype');
    const chk = tr.querySelector('input[type="checkbox"]');
    if (!chk || chk.checked) return;
    const uid = chk.getAttribute('data-uid');
    const base = vType === '확장형' ? defExt : defBasic;
    DAY_NAMES.forEach(d => {
      const inp = document.getElementById(`bulkStd_${uid}_${d}`);
      if (inp) inp.value = base;
    });
  });
}

function onBulkStdCustomToggle(uid, vType) {
  const isCustom = document.getElementById(`bulkCustom_${uid}`)?.checked;
  const defBasic = parseFloat(document.getElementById('stdMonthDefaultBasic')?.value) || 6;
  const defExt = parseFloat(document.getElementById('stdMonthDefaultExt')?.value) || 8;
  const base = vType === '확장형' ? defExt : defBasic;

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

// 📌 전월 기준시간 설정(공통 기본시간 + 개별 예외) 불러오기
function copyPrevMonthStdHours() {
  let py = stdModalYear, pm = stdModalMonth - 1;
  if (pm < 1) { pm = 12; py -= 1; }
  const prevYM = `${py}-${String(pm).padStart(2, '0')}`;
  const prevCfg = getMonthlyStdConfigForYM(prevYM);
  const curYM = `${stdModalYear}-${String(stdModalMonth).padStart(2, '0')}`;
  renderStdHoursModalWithConfig(curYM, JSON.parse(JSON.stringify(prevCfg)));
}

function closeAttendanceStdHoursModal() {
  document.getElementById('attendanceStdHoursModal')?.classList.add('hidden');
}

function saveAttendanceStdHoursModal() {
  const ym = `${stdModalYear}-${String(stdModalMonth).padStart(2, '0')}`;
  const defaultBasic = parseFloat(document.getElementById('stdMonthDefaultBasic')?.value) || 6;
  const defaultExt = parseFloat(document.getElementById('stdMonthDefaultExt')?.value) || 8;
  const overrides = {};

  document.querySelectorAll('#attStdHoursTableBody tr[data-uname]').forEach(tr => {
    const uName = tr.getAttribute('data-uname');
    const vType = tr.getAttribute('data-vtype');
    const chk = tr.querySelector('input[type="checkbox"]');
    if (!uName || !chk) return;
    const uid = chk.getAttribute('data-uid');

    if (chk.checked) {
      const base = vType === '확장형' ? defaultExt : defaultBasic;
      const days = {};
      DAY_NAMES.forEach(d => {
        const val = parseFloat(document.getElementById(`bulkStd_${uid}_${d}`)?.value);
        days[d] = (!isNaN(val) && val >= 0) ? val : base;
      });
      overrides[uName] = { enabled: true, days };
    }
  });

  if (typeof monthlyStdHoursConfigs === 'undefined' || !monthlyStdHoursConfigs) {
    monthlyStdHoursConfigs = {};
  }
  monthlyStdHoursConfigs[ym] = { defaultBasic, defaultExt, overrides };

  saveAll();
  closeAttendanceStdHoursModal();
  renderAttendanceSection();
  if (typeof renderProgramSchedule === 'function') renderProgramSchedule();
}

// 📌 현재 화면의 피벗 테이블 엑셀(.xlsx) 내보내기
function exportCurrentAttendanceExcel() {
  const table = document.querySelector('#attPivotTableWrapper table');
  if (!table) return alert('내보낼 집계 표가 없습니다.');
  if (typeof XLSX === 'undefined') return alert('엑셀 라이브러리가 아직 로드되지 않았습니다.');

  const viewLabel = { user: '이용인별보기', by_staff: `제공인력_${attSelectedStaff}`, summary: '월간이용율', settlement: '바우처정산' }[attPivotView] || '집계';
  const wb = XLSX.utils.table_to_book(table, { sheet: `${attYear}년${attMonth}월` });
  XLSX.writeFile(wb, `바우처관리_${attYear}-${String(attMonth).padStart(2, '0')}_${viewLabel}.xlsx`);
}
