// =========================================================================
// [9번 모듈] 관찰/상담일지 관리 (Observation & Counseling Logs)
// =========================================================================
// 💡 모듈 역할:
// 1. 스마트폰/PC 모두 쓰기 편한 카드형 일일 관찰/상담일지 입력
// 2. 담당 제공인력 선택 시 매칭된 이용인(1~3명)의 당일 실제 참여 프로그램 자동 표시
// 3. observationLogs[`${dateStr}__${userName}`]에 Firebase 실시간 저장
// 4. [계획서/기록지 출력 -> 관찰/상담일지] 양식과 100% 연동
// =========================================================================

function getDefaultObsDateStr() {
  const d = new Date();
  const dow = d.getDay();
  if (dow === 6) d.setDate(d.getDate() - 1);
  else if (dow === 0) d.setDate(d.getDate() - 2);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

let obsDateStr = getDefaultObsDateStr();
let obsSelectedStaff = localStorage.getItem('center_obs_last_staff') || '';

function setObsDateToday() {
  obsDateStr = getDefaultObsDateStr();
  renderObservationSection();
}

function onObsDateInputChange(val) {
  if (!val) return;
  obsDateStr = val;
  renderObservationSection();
}

function changeObsDate(deltaDays) {
  const [y, m, d] = obsDateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d + deltaDays);
  // 평일 기준으로 이동
  if (deltaDays > 0) {
    while (dt.getDay() === 0 || dt.getDay() === 6) dt.setDate(dt.getDate() + 1);
  } else if (deltaDays < 0) {
    while (dt.getDay() === 0 || dt.getDay() === 6) dt.setDate(dt.getDate() - 1);
  }
  obsDateStr = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
  renderObservationSection();
}

function selectObsProvider(staffName) {
  obsSelectedStaff = staffName;
  localStorage.setItem('center_obs_last_staff', staffName);
  renderObservationSection();
}

function jumpToObsDate(dateStr) {
  if (!dateStr) return;
  obsDateStr = dateStr;
  renderObservationSection();
}

// 📌 관찰/상담일지 개별 이용인 카드 저장
function saveObservationCard(dateStr, userName, btnEl) {
  const safeId = encodeURIComponent(userName).replace(/%/g, '_');
  const obsVal = (document.getElementById(`obsText_${safeId}`)?.value || '').trim();
  const counselVal = (document.getElementById(`obsCounsel_${safeId}`)?.value || '').trim();
  const supportVal = (document.getElementById(`obsSupport_${safeId}`)?.value || '').trim();

  if (!observationLogs || typeof observationLogs !== 'object') observationLogs = {};
  const key = `${dateStr}__${userName}`;

  if (!obsVal && !counselVal && !supportVal) {
    delete observationLogs[key];
  } else {
    observationLogs[key] = {
      obs: obsVal,
      counsel: counselVal,
      support: supportVal,
      staffName: obsSelectedStaff || '',
      updatedAt: new Date().toISOString().slice(0, 10)
    };
  }

  saveAll();

  const badgeEl = document.getElementById(`obsBadge_${safeId}`);
  const hasAny = !!(obsVal || counselVal || supportVal);
  if (badgeEl) {
    badgeEl.className = hasAny
      ? 'text-xs font-black px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200'
      : 'text-xs font-bold px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-500 border border-slate-200';
    badgeEl.innerText = hasAny ? '작성완료' : '미작성';
  }

  if (btnEl) {
    const orig = btnEl.innerHTML;
    btnEl.innerHTML = '<i class="fa-solid fa-check"></i> 저장됨';
    btnEl.classList.remove('bg-blue-600', 'hover:bg-blue-700');
    btnEl.classList.add('bg-emerald-600');
    setTimeout(() => {
      btnEl.innerHTML = orig;
      btnEl.classList.add('bg-blue-600', 'hover:bg-blue-700');
      btnEl.classList.remove('bg-emerald-600');
    }, 1200);
  }

  // 미작성 날짜 배지 갱신
  renderObsMissingBar();
}

// 📌 현재 선택 월/담당인력 기준 미작성 평일(오늘 이전) 배지 렌더링
function renderObsMissingBar() {
  const bar = document.getElementById('obsMissingBar');
  if (!bar) return;

  if (!obsSelectedStaff) {
    bar.classList.add('hidden');
    return;
  }

  const ym = obsDateStr.substring(0, 7);
  const [y, m] = ym.split('-').map(Number);

  // 계획 미확정 상태면 미작성 배너 숨김
  if (!activityPlans?.[ym]?.dates) {
    bar.classList.add('hidden');
    return;
  }

  // 바우처 데이터가 존재하는 마지막 날짜까지만 미작성 검사
  const monthVouchers = (typeof attendanceRecords !== 'undefined' && Array.isArray(attendanceRecords?.[ym]))
    ? attendanceRecords[ym].filter(r => !r.isCancel)
    : [];
  let maxUploadedDate = '';
  monthVouchers.forEach(r => {
    if (r.date && r.date > maxUploadedDate) maxUploadedDate = r.date;
  });
  if (!maxUploadedDate) {
    bar.classList.add('hidden');
    return;
  }
  const limitDate = maxUploadedDate;

  const stObj = (staff || []).find(s => s.name === obsSelectedStaff);
  const matchedUsers = stObj && typeof getStaffMatchedUsersForMonth === 'function'
    ? getStaffMatchedUsersForMonth(stObj, ym)
    : [];
  if (matchedUsers.length === 0) {
    bar.classList.add('hidden');
    return;
  }

  const lastDay = new Date(y, m, 0).getDate();
  const missingDates = [];

  for (let d = 1; d <= lastDay; d++) {
    const dt = new Date(y, m - 1, d);
    const dow = dt.getDay();
    if (dow === 0 || dow === 6) continue;
    const dStr = `${ym}-${String(d).padStart(2, '0')}`;
    if (dStr > limitDate) break;

    // 휴무일 제외
    const dayData = typeof getActualDayDataByDate === 'function' ? getActualDayDataByDate(dStr) : null;
    if (dayData?.isOffDay) continue;

    // 담당 제공인력 휴가일 제외
    if (typeof isStaffOnVacationOnDate === 'function' && isStaffOnVacationOnDate(obsSelectedStaff, dStr)) continue;

    const missingUsers = matchedUsers.filter(uName => {
      const log = observationLogs?.[`${dStr}__${uName}`];
      if (log && (log.obs || log.counsel || log.support)) return false;
      // 이용인 결석일은 '이용인 결석' 자동 처리되므로 미작성에서 제외
      const dayRpt = typeof buildUserMonthlyReportData === 'function'
        ? buildUserMonthlyReportData(y, m, uName)?.days?.find(x => x.dateStr === dStr)
        : null;
      if (dayRpt?.isAbsentDay) return false;
      return true;
    });
    if (missingUsers.length > 0) {
      missingDates.push({ dStr, label: `${m}/${d}`, count: missingUsers.length });
    }
  }

  if (missingDates.length === 0) {
    bar.className = 'bg-emerald-50 border border-emerald-200 rounded-2xl px-3.5 py-2 text-xs font-black text-emerald-800';
    bar.innerHTML = `<i class="fa-solid fa-circle-check text-emerald-600 mr-1"></i> ${y}년 ${m}월 ${obsSelectedStaff} 담당 이용인의 관찰일지가 모두 작성되었습니다.`;
  } else {
    const shown = missingDates.slice(0, 14);
    bar.className = 'bg-amber-50 border border-amber-200 rounded-2xl px-3.5 py-2 text-xs font-bold text-amber-900 flex flex-wrap items-center gap-1.5';
    bar.innerHTML = `
      <span class="font-black mr-1"><i class="fa-solid fa-bell text-amber-600"></i> ${m}월 미작성 (${missingDates.length}일):</span>
      ${shown.map(item => `
        <button type="button" onclick="jumpToObsDate('${item.dStr}')" class="px-2 py-0.5 rounded-lg border text-[11px] font-black transition-all ${item.dStr === obsDateStr ? 'bg-amber-600 text-white border-amber-600' : 'bg-white text-amber-900 border-amber-300 hover:bg-amber-100'}">
          ${item.label}
        </button>
      `).join('')}
      ${missingDates.length > shown.length ? `<span class="text-[11px] text-amber-700">외 ${missingDates.length - shown.length}일</span>` : ''}
    `;
  }
}

// 📌 관찰일지 메인 탭 전체 렌더링
function renderObservationSection() {
  const pickerEl = document.getElementById('obsStaffPickerList');
  const cardsEl = document.getElementById('obsCardsContainer');
  const dateInp = document.getElementById('obsDateInput');
  const dayLabelEl = document.getElementById('obsDateDayLabel');
  if (!pickerEl || !cardsEl) return;

  const [y, m, d] = obsDateStr.split('-').map(Number);
  const ym = `${y}-${String(m).padStart(2, '0')}`;
  const dt = new Date(y, m - 1, d);
  const dow = dt.getDay();
  const dowKor = ['일', '월', '화', '수', '목', '금', '토'][dow];
  const isWeekend = (dow === 0 || dow === 6);
  const monthFirstDate = new Date(y, m - 1, 1);

  if (dateInp) dateInp.value = obsDateStr;
  if (dayLabelEl) {
    dayLabelEl.innerText = `${dowKor}요일`;
    dayLabelEl.className = `text-xs font-black px-2 py-0.5 rounded-lg ${dow === 0 ? 'bg-rose-100 text-rose-700' : (dow === 6 ? 'bg-blue-100 text-blue-700' : 'bg-slate-100 text-slate-700')}`;
  }

  // 활성 제공인력 목록 (전담인력 제외)
  const rawProviders = (staff || []).filter(s => {
    if (s.role === '전담인력') return false;
    if (!s.resignDate) return true;
    return new Date(s.resignDate) >= monthFirstDate;
  });
  const orderedProviders = typeof getOrderedProviderList === 'function'
    ? getOrderedProviderList(rawProviders)
    : [...rawProviders].sort((a, b) => (a.name || '').localeCompare(b.name || '', 'ko-KR'));

  if (orderedProviders.length === 0) {
    pickerEl.innerHTML = `<span class="text-xs font-bold text-slate-400">등록된 제공인력이 없습니다.</span>`;
    cardsEl.innerHTML = `<div class="bg-white rounded-2xl p-8 text-center text-slate-400 font-bold border border-slate-200">제공인력을 먼저 등록해 주세요.</div>`;
    renderObsMissingBar();
    return;
  }

  if (!obsSelectedStaff || !orderedProviders.some(p => p.name === obsSelectedStaff)) {
    obsSelectedStaff = orderedProviders[0].name;
  }

  pickerEl.innerHTML = orderedProviders.map(p => {
    const active = p.name === obsSelectedStaff;
    return `
      <button type="button" onclick="selectObsProvider('${p.name}')" class="px-3 py-1.5 rounded-xl text-xs sm:text-sm font-black border transition-all whitespace-nowrap ${active ? 'bg-blue-600 text-white border-blue-600 shadow-sm' : 'bg-white text-slate-700 border-slate-200 hover:border-blue-300'}">
        ${p.name}
      </button>
    `;
  }).join('');

  renderObsMissingBar();

  // 이달의 계획이 확정되지 않으면 일지 작성 차단 및 안내 문구 표시
  if (!activityPlans?.[ym]?.dates) {
    cardsEl.innerHTML = `
      <div class="bg-white rounded-3xl p-12 border border-amber-200 text-center space-y-3 shadow-sm">
        <div class="w-14 h-14 bg-amber-50 text-amber-500 rounded-2xl mx-auto flex items-center justify-center text-2xl">
          <i class="fa-solid fa-lock-open"></i>
        </div>
        <h3 class="text-lg sm:text-xl font-black text-slate-900">이달의 계획이 확정되지 않았습니다.</h3>
        <p class="text-xs sm:text-sm font-bold text-slate-500">
          프로그램 탭에서 <strong class="text-indigo-700">[계획 확정]</strong> 버튼을 눌러 ${y}년 ${m}월 계획을 먼저 확정해 주세요.
        </p>
      </div>
    `;
    return;
  }

  if (isWeekend) {
    cardsEl.innerHTML = `<div class="bg-white rounded-2xl p-10 text-center text-slate-400 font-bold border border-slate-200">${obsDateStr}(${dowKor})는 주말입니다. 평일 날짜를 선택해 주세요.</div>`;
    return;
  }

  const actualDay = typeof getActualDayDataByDate === 'function' ? getActualDayDataByDate(obsDateStr) : null;
  if (actualDay?.isOffDay) {
    cardsEl.innerHTML = `<div class="bg-rose-50 rounded-2xl p-10 text-center text-rose-700 font-black border border-rose-200">${obsDateStr}(${dowKor}) — ${actualDay.offNote || '센터 휴무일'}</div>`;
    return;
  }

  const stObj = orderedProviders.find(p => p.name === obsSelectedStaff);
  const matchedUsers = stObj && typeof getStaffMatchedUsersForMonth === 'function'
    ? getStaffMatchedUsersForMonth(stObj, ym)
    : [];

  if (matchedUsers.length === 0) {
    cardsEl.innerHTML = `<div class="bg-white rounded-2xl p-10 text-center text-slate-400 font-bold border border-slate-200">'${obsSelectedStaff}' 제공인력에게 ${m}월 매칭된 이용인이 없습니다.</div>`;
    return;
  }

  const providerOnVac = typeof isStaffOnVacationOnDate === 'function' && isStaffOnVacationOnDate(obsSelectedStaff, obsDateStr);

  cardsEl.innerHTML = matchedUsers.map(uName => {
    const uObj = (users || []).find(u => u.name === uName) || null;
    const vType = typeof getUserBaseVoucherType === 'function' ? getUserBaseVoucherType(uObj) : (uObj?.voucherType || '기본형');
    const limit = vType === '확장형' ? 176 : 132;
    const safeId = encodeURIComponent(uName).replace(/%/g, '_');

    const log = observationLogs?.[`${obsDateStr}__${uName}`] || {};
    const hasSaved = !!(log.obs || log.counsel || log.support);

    // 당일 실제 참여 프로그램 및 결석/지각·조퇴 정보 추출
    const dayReport = typeof buildUserMonthlyReportData === 'function'
      ? buildUserMonthlyReportData(y, m, uName)?.days?.find(x => x.dateStr === obsDateStr)
      : null;

    const isAbsentDay = !!dayReport?.isAbsentDay;
    const isAutoEntry = isAbsentDay || providerOnVac;
    const autoText = isAbsentDay ? '이용인 결석' : (providerOnVac ? '제공인력 휴가' : '');
    const displayObs = log.obs || (isAutoEntry ? autoText : '');
    const isDone = hasSaved || isAutoEntry;

    const progTags = [];
    if (!isAbsentDay && dayReport?.rows?.length) {
      dayReport.rows.forEach(r => {
        // 바우처 기준 실제 기록(r.actual)만 표시 — 결석/지각/조퇴로 빠진 시간대는 나오지 않도록 처리
        const slotItem = r.actual;
        if (!slotItem || !slotItem.name) return;
        const dispName = typeof formatReportProgName === 'function' ? formatReportProgName(slotItem) : slotItem.name;
        progTags.push(`
          <span class="px-2 py-1 rounded-lg text-[11px] font-bold border bg-blue-50 text-blue-900 border-blue-200">
            <span class="opacity-70 mr-1">${slotItem.start}~${slotItem.end}</span>${dispName}
          </span>
        `);
      });
    }

    const emptyProgText = isAbsentDay
      ? '<span class="text-xs font-bold text-rose-500">당일 참여 프로그램 없음 (결석)</span>'
      : (!dayReport?.showActualForDay
          ? '<span class="text-xs font-bold text-slate-400">바우처 데이터가 아직 업로드되지 않았습니다.</span>'
          : '<span class="text-xs font-bold text-slate-400">참여한 프로그램이 없습니다.</span>');

    const noteBadge = dayReport?.noteText
      ? `<span class="text-[11px] font-black px-2 py-0.5 rounded-lg bg-amber-100 text-amber-900 border border-amber-200">${dayReport.noteText}</span>`
      : '';

    return `
      <div class="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200 shadow-sm space-y-3">
        <!-- 카드 헤더 -->
        <div class="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
          <div class="flex flex-wrap items-center gap-2">
            <h3 class="text-base sm:text-lg font-black text-slate-900">${uName}</h3>
            <span class="text-[11px] font-black px-2 py-0.5 rounded-full ${vType === '확장형' ? 'bg-indigo-100 text-indigo-800' : 'bg-emerald-100 text-emerald-800'}">${vType} ${limit}h</span>
            ${providerOnVac ? `<span class="text-[11px] font-black px-2 py-0.5 rounded-full bg-rose-100 text-rose-700">담당 휴가</span>` : ''}
            ${noteBadge}
          </div>
          <div class="flex items-center gap-2">
            <span id="obsBadge_${safeId}" class="text-xs font-black px-2.5 py-0.5 rounded-full border ${isDone ? 'bg-emerald-100 text-emerald-800 border-emerald-200' : 'bg-slate-100 text-slate-500 border-slate-200'}">
              ${isAutoEntry && !hasSaved ? '자동입력' : (hasSaved ? '작성완료' : '미작성')}
            </span>
            <button type="button" onclick="openActivityRecordModal('obs', '${uName}', ${y}, ${m})" class="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-bold whitespace-nowrap">
              <i class="fa-solid fa-print"></i> 일지출력
            </button>
          </div>
        </div>

        <!-- 당일 참여 프로그램 (자동 연동) -->
        <div class="space-y-1">
          <span class="text-[11px] font-black text-slate-400">당일 참여 프로그램</span>
          <div class="flex flex-wrap gap-1.5">
            ${progTags.length > 0 ? progTags.join('') : emptyProgText}
          </div>
        </div>

        <!-- 입력 칸 3개 (모바일/PC 공용 큼직한 textarea) -->
        ${isAutoEntry ? `
          <div class="p-3.5 rounded-xl border ${isAbsentDay ? 'bg-rose-50 border-rose-200 text-rose-800' : 'bg-amber-50 border-amber-200 text-amber-900'} text-sm font-black flex items-center gap-2">
            <i class="fa-solid fa-circle-info"></i>
            <span>${autoText} — 별도로 입력하지 않아도 일지 출력 시 '${autoText}'으로 자동 표기됩니다.</span>
          </div>
        ` : `
          <div class="space-y-2.5">
            <div>
              <label class="block text-xs font-black text-slate-700 mb-1">관찰내용</label>
              <textarea id="obsText_${safeId}" rows="3" placeholder="활동 참여 태도, 반응, 특이 행동 등을 기록하세요." class="w-full p-3 border border-slate-200 rounded-xl text-sm font-medium outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 resize-y">${displayObs.replace(/</g, '&lt;')}</textarea>
            </div>
            <div class="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              <div>
                <label class="block text-xs font-black text-slate-700 mb-1">상담내용</label>
                <textarea id="obsCounsel_${safeId}" rows="2" placeholder="이용인/보호자 상담 내용" class="w-full p-3 border border-slate-200 rounded-xl text-sm font-medium outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 resize-y">${(log.counsel || '').replace(/</g, '&lt;')}</textarea>
              </div>
              <div>
                <label class="block text-xs font-black text-slate-700 mb-1">지원해야 할 내용</label>
                <textarea id="obsSupport_${safeId}" rows="2" placeholder="다음 활동 시 지원·유의 사항" class="w-full p-3 border border-slate-200 rounded-xl text-sm font-medium outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 resize-y">${(log.support || '').replace(/</g, '&lt;')}</textarea>
              </div>
            </div>
          </div>

          <!-- 저장 버튼 -->
          <div class="flex justify-end pt-1">
            <button type="button" onclick="saveObservationCard('${obsDateStr}', '${uName}', this)" class="w-full sm:w-auto px-6 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-black text-sm rounded-xl shadow-sm transition-all">
              <i class="fa-solid fa-floppy-disk mr-1"></i> 저장
            </button>
          </div>
        `}
      </div>
    `;
  }).join('');
}
