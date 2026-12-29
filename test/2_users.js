// =========================================================================
// [2번 모듈] 이용인 관리 (Users)
// =========================================================================
// 💡 모듈 역할:
// 1. 센터 이용인 목록 조회, 신규 등록, 수정 및 삭제 (CRUD)
// 2. 이용인별 그룹 배정 비율(집중/2인/3인) 및 담당 교사 자동 매핑 계산
// 3. 이용인 상태 관리 (이용중 / 휴원 / 종료일 설정 및 상태별 필터링)
// 4. 이용인 검색 필터 및 시간 구분(기타 커스텀 요일/시간) 설정
// =========================================================================

// 📌 2-0. 이용인 바우처 구분(기본형 132h / 확장형 176h) 및 요일별 일 기준시간 단일 조회 헬퍼
function getUserVoucherInfo(u) {
  if (!u) {
    return {
      voucherType: '기본형',
      monthlyLimit: 132,
      baseDaily: 6,
      hasCustomStdHours: false,
      dailyMap: { '월': 6, '화': 6, '수': 6, '목': 6, '금': 6 }
    };
  }

  let vType = u.voucherType;
  if (!vType) {
    if (['김희성', '최애리', '오명준', '박상훈', '김재경', '최동주'].includes(u.name)) {
      vType = '기본형';
    } else if (u.hoursType === '09~17') {
      vType = '확장형';
    } else {
      vType = '기본형';
    }
  }

  const monthlyLimit = vType === '확장형' ? 176 : 132;
  const baseDaily = vType === '확장형' ? 8 : 6;
  let hasCustom = !!u.hasCustomStdHours;
  let dailyMap = { '월': baseDaily, '화': baseDaily, '수': baseDaily, '목': baseDaily, '금': baseDaily };

  if (u.hasCustomStdHours && u.dailyStdHours) {
    DAY_NAMES.forEach(d => {
      const val = Number(u.dailyStdHours[d]);
      dailyMap[d] = !isNaN(val) ? val : baseDaily;
    });
  } else if (u.hasCustomStdHours === undefined) {
    if (u.name === '김희성' || u.name === '최애리') {
      hasCustom = true;
      dailyMap = { '월': 5.5, '화': 5.5, '수': 5.5, '목': 5.5, '금': 5.5 };
    } else if (u.name === '오명준') {
      hasCustom = true;
      dailyMap = { '월': 4, '화': 8, '수': 4, '목': 8, '금': 4 };
    }
  }

  const uniqueVals = [...new Set(DAY_NAMES.map(d => dailyMap[d]))];
  let stdDesc = `일 ${baseDaily}h`;
  if (hasCustom) {
    stdDesc = uniqueVals.length === 1
      ? `예외 일 ${uniqueVals[0]}h`
      : `예외(${DAY_NAMES.map(d => `${d}${dailyMap[d]}`).join('·')})`;
  }

  return { voucherType: vType, monthlyLimit, baseDaily, hasCustomStdHours: hasCustom, dailyMap, stdDesc };
}

// 📌 2-1. 특정 월(yearMonth) 기준 이용인의 담당 교사 배정 수 기반 비율 텍스트(집중, 2인그룹 등) 반환
function getUserRatioText(userName, yearMonth = null) {
  const ym = yearMonth || `${_now.getFullYear()}-${String(_now.getMonth() + 1).padStart(2, '0')}`;
  
  // 이용인이 특정 월 기준으로 종료 또는 휴원 중인지 확인
  const uObj = users.find(x => x.name === userName);
  if (uObj) {
    const [y, m] = ym.split('-').map(Number);
    const monthFirstDate = new Date(y, m - 1, 1);
    
    // 종료일 초과 여부 확인
    if (uObj.endDate && new Date(uObj.endDate) < monthFirstDate) {
      return '종료';
    }
  }

  const assignedStaff = staff.find(s => getStaffMatchedUsersForMonth(s, ym).includes(userName));
  if (!assignedStaff) return '미배정';
  const count = getStaffMatchedUsersForMonth(assignedStaff, ym).length;
  if (count === 1) return '집중';
  if (count === 2) return '2인그룹';
  if (count === 3) return '3인그룹';
  return `${count}인그룹`;
}

// 📌 2-2. 이용인 필터(이용중 / 휴원 / 종료 / 전체) 설정
function setUserFilter(filter) {
  userFilter = filter;
  const btnActive = document.getElementById('btnFilterActive');
  const btnOnLeave = document.getElementById('btnFilterOnLeave');
  const btnEnded = document.getElementById('btnFilterEnded');
  const btnAll = document.getElementById('btnFilterAll');

  if (btnActive) btnActive.className = filter === 'active' ? 'px-4 py-2 rounded-lg bg-white shadow-2xs text-blue-700 font-black whitespace-nowrap' : 'px-4 py-2 rounded-lg text-slate-500 hover:text-slate-800 font-bold whitespace-nowrap';
  if (btnOnLeave) btnOnLeave.className = filter === 'onLeave' ? 'px-4 py-2 rounded-lg bg-white shadow-2xs text-amber-700 font-black whitespace-nowrap' : 'px-4 py-2 rounded-lg text-slate-500 hover:text-slate-800 font-bold whitespace-nowrap';
  if (btnEnded) btnEnded.className = filter === 'ended' ? 'px-4 py-2 rounded-lg bg-white shadow-2xs text-rose-700 font-black whitespace-nowrap' : 'px-4 py-2 rounded-lg text-slate-500 hover:text-slate-800 font-bold whitespace-nowrap';
  if (btnAll) btnAll.className = filter === 'all' ? 'px-4 py-2 rounded-lg bg-white shadow-2xs text-blue-700 font-black whitespace-nowrap' : 'px-4 py-2 rounded-lg text-slate-500 hover:text-slate-800 font-bold whitespace-nowrap';

  renderUsersList();
}

// 📌 2-3. 이용인 목록 카드 그리드 UI 렌더링 (휴원 및 종료일 상태 반영)
function renderUsersList() {
  const grid = document.getElementById('usersListGrid');
  if (!grid) return;
  const query = (document.getElementById('userSearchInput')?.value || '').toLowerCase();
  const currentYM = `${_now.getFullYear()}-${String(_now.getMonth() + 1).padStart(2, '0')}`;
  const todayDate = new Date();
  const todayStr = `${todayDate.getFullYear()}-${String(todayDate.getMonth() + 1).padStart(2, '0')}-${String(todayDate.getDate()).padStart(2, '0')}`;
  
  // 상태별 인원 카운트 계산 (시작일이 미래인 이용 예정자 제외)
  const activeList = users.filter(u =>
    u.status === '이용중' &&
    (!u.startDate || u.startDate <= todayStr) &&
    (!u.endDate || u.endDate > todayStr)
  );
  const countTotalEl = document.getElementById('userTotalCount');
  const countActiveEl = document.getElementById('userActiveCount');
  if (countTotalEl) countTotalEl.innerText = users.length;
  if (countActiveEl) countActiveEl.innerText = activeList.length;

  // 필터링 적용 (이용중 / 휴원 / 종료 / 전체)
  let filtered = users;
  if (userFilter === 'active') {
    filtered = users.filter(u => u.status === '이용중' && (!u.endDate || u.endDate > todayStr));
  } else if (userFilter === 'onLeave') {
    filtered = users.filter(u => u.status === '휴원');
  } else if (userFilter === 'ended') {
    filtered = users.filter(u => u.status === '종료' || (u.endDate && u.endDate <= todayStr));
  }

  if (query) {
    filtered = filtered.filter(u => 
      u.name.toLowerCase().includes(query) || 
      getUserRatioText(u.name, currentYM).includes(query) ||
      (u.birth || '').includes(query)
    );
  }

  if (filtered.length === 0) {
    grid.innerHTML = `<div class="col-span-full p-8 text-center bg-white rounded-2xl border border-slate-200 text-slate-400 font-bold text-base sm:text-lg">등록된 이용인 정보가 없습니다.</div>`;
    return;
  }

  grid.innerHTML = filtered.map(u => {
    const isEnded = u.status === '종료' || (u.endDate && u.endDate <= todayStr);
    const isOnLeave = u.status === '휴원';
    const isUpcoming = !isEnded && !isOnLeave && u.startDate && u.startDate > todayStr;

    const staffAssigned = staff.find(s => getStaffMatchedUsersForMonth(s, currentYM).includes(u.name))?.name || '미매칭';
    const autoRatio = getUserRatioText(u.name, currentYM);
    const vInfo = getUserVoucherInfo(u);
    let hoursDesc = u.hoursType === '12~17' ? '12~18' : u.hoursType;
    if (u.hoursType === '기타') hoursDesc = '기타(맞춤)';
    
    // 배지 스타일 및 상단 배지 텍스트
    let badgeClass = "bg-blue-100 text-blue-800 font-bold";
    let badgeText = autoRatio;

    if (isEnded) {
      badgeClass = "bg-rose-100 text-rose-700 font-black";
      badgeText = `종료 (${u.endDate || '날짜미지정'})`;
    } else if (isOnLeave) {
      badgeClass = "bg-amber-100 text-amber-800 font-black";
      const lStart = u.leaveInfo?.start || '';
      const lEnd = u.leaveInfo?.end || '';
      badgeText = `휴원 (${lStart} ~ ${lEnd})`;
    } else if (isUpcoming) {
      badgeClass = "bg-indigo-100 text-indigo-800 font-black border border-indigo-200";
      badgeText = `이용 예정 (${u.startDate})`;
    } else {
      if (autoRatio === '집중') badgeClass = "bg-rose-100 text-rose-800 font-black";
      else if (autoRatio === '2인그룹') badgeClass = "bg-blue-100 text-blue-800 font-bold";
      else if (autoRatio === '3인그룹') badgeClass = "bg-amber-100 text-amber-800 font-bold";
      else if (autoRatio === '미배정') badgeClass = "bg-slate-100 text-slate-500 font-medium";
    }

    return `
      <div class="bg-white rounded-2xl p-5 border ${isEnded ? 'border-rose-200 bg-rose-50/20' : (isOnLeave ? 'border-amber-200 bg-amber-50/20' : 'border-slate-200')} shadow-sm space-y-2 relative">
        <div class="flex justify-between items-center mb-1">
          <!-- 📌 1. 이용인 이름 및 생년월일 -->
          <h4 class="font-black text-lg sm:text-xl text-slate-900">${u.name} <span class="text-sm sm:text-base text-slate-400 font-bold">${u.birth ? `(${u.birth})` : ''}</span></h4>
          <!-- 📌 2. 상태/그룹 비율 배지 -->
          <span class="${badgeClass} text-xs sm:text-sm px-3 py-1 rounded-full shrink-0">${badgeText}</span>
        </div>
        <!-- 📌 3. 이용 기간 및 상태 -->
        <p class="text-sm sm:text-base text-slate-600">
          <i class="fa-regular fa-calendar-check text-blue-500"></i> 기간: <strong class="text-slate-800">${u.startDate || '미지정'}</strong> ~ <strong class="text-slate-800">${u.endDate || '이용중'}</strong> (${u.status})
        </p>
        <!-- 📌 휴원 정보 안내 (휴원 상태 시 노출) -->
        ${isOnLeave && u.leaveInfo?.reason ? `<p class="text-xs sm:text-sm font-bold text-amber-800 bg-amber-100/60 p-2 rounded-xl"><i class="fa-solid fa-circle-info text-amber-600"></i> 휴원 사유: ${u.leaveInfo.reason}</p>` : ''}
        <!-- 📌 4. 바우처 구분 및 이용 시간 유형 -->
        <p class="text-sm sm:text-base text-slate-600">
          <i class="fa-solid fa-ticket text-blue-500"></i> 구분: <strong class="${vInfo.voucherType === '확장형' ? 'text-indigo-700' : 'text-emerald-700'} font-black">${vInfo.voucherType}(${vInfo.monthlyLimit}h)</strong>
          <span class="text-xs font-bold ${vInfo.hasCustomStdHours ? 'text-indigo-600 bg-indigo-50 px-1.5 py-0.5 rounded-md border border-indigo-100' : 'text-slate-400'} ml-1">${vInfo.stdDesc}</span>
        </p>
        <p class="text-sm sm:text-base text-slate-600"><i class="fa-regular fa-clock text-blue-500"></i> 시간: ${hoursDesc}</p>
        <!-- 📌 5. 송영 서비스 이용 여부 -->
        <p class="text-sm sm:text-base text-slate-600"><i class="fa-solid fa-car text-blue-500"></i> 송영: ${u.transport || '미이용'}</p>
        <!-- 📌 6. 담당 교사명 -->
        <p class="text-sm sm:text-base text-slate-600 pb-1"><i class="fa-solid fa-user-shield text-blue-500"></i> 담당교사: <strong class="text-blue-600 font-black">${isEnded ? '종료(제외)' : (isOnLeave ? '휴원(제외)' : staffAssigned)}</strong></p>
        <!-- 📌 7. 수정 버튼 -->
        <button onclick="editUser('${u.id}')" class="absolute right-5 bottom-5 px-3.5 py-1.5 border border-slate-200 text-slate-700 text-xs sm:text-sm font-bold rounded-xl bg-slate-50 hover:bg-slate-100 shadow-2xs">수정</button>
      </div>
    `;
  }).join('');
}

let editingUserId = null;

// 📌 2-4. 이용인 등록 및 수정 모달창 열기 (종료일 및 휴원 폼 데이터 연동)
function openUserModal(id = null) {
  editingUserId = id;
  const todayStr = new Date().toISOString().split('T')[0];
  const u = users.find(x => x.id === id) || { 
    name: '', birth: '', startDate: todayStr, endDate: '', status: '이용중', voucherType: '확장형', hasCustomStdHours: false, dailyStdHours: null, hoursType: '09~17', transport: '이용', customSchedule: {}, leaveInfo: { start: '', end: '', reason: '' }
  };
  const vInfo = id ? getUserVoucherInfo(u) : { voucherType: '확장형', baseDaily: 8, hasCustomStdHours: false, dailyMap: { '월': 8, '화': 8, '수': 8, '목': 8, '금': 8 } };
  
  const titleEl = document.getElementById('userModalTitle');
  if (titleEl) titleEl.innerText = id ? '이용인 정보 수정' : '이용인 신규 등록';
  
  document.getElementById('uName').value = u.name;
  document.getElementById('uBirth').value = u.birth || '';
  document.getElementById('uStartDate').value = u.startDate || todayStr;
  document.getElementById('uEndDate').value = u.endDate || '';
  document.getElementById('uStatus').value = u.status || '이용중';

  const vTypeEl = document.getElementById('uVoucherType');
  if (vTypeEl) vTypeEl.value = vInfo.voucherType;
  const savedHoursType = (u.hoursType === '12~17' ? '12~18' : u.hoursType) || (vInfo.voucherType === '확장형' ? '09~17' : '09~15');
  syncHoursTypeOptionsByVoucherType(savedHoursType);

  const customStdChk = document.getElementById('uHasCustomStdHours');
  if (customStdChk) customStdChk.checked = vInfo.hasCustomStdHours;
  DAY_NAMES.forEach(d => {
    const inp = document.getElementById(`uStd_${d}`);
    if (inp) inp.value = vInfo.dailyMap[d];
  });
  toggleUserCustomStdHoursUI();
  
  // 휴원 폼 세팅
  const lInfo = u.leaveInfo || {};
  const lStartInput = document.getElementById('uLeaveStart');
  const lEndInput = document.getElementById('uLeaveEnd');
  const lReasonInput = document.getElementById('uLeaveReason');
  if (lStartInput) lStartInput.value = lInfo.start || '';
  if (lEndInput) lEndInput.value = lInfo.end || '';
  if (lReasonInput) lReasonInput.value = lInfo.reason || '';

  const radios = document.getElementsByName('uTransport');
  radios.forEach(r => r.checked = (r.value === (u.transport || '이용')));

  // 수정 시에만 삭제 버튼 노출
  const deleteBtn = document.getElementById('btnDeleteUser');
  if (deleteBtn) {
    if (id) deleteBtn.classList.remove('hidden');
    else deleteBtn.classList.add('hidden');
  }

  toggleUserModalStatusUI();
  toggleCustomScheduleUI(u.customSchedule);
  document.getElementById('userModal').classList.remove('hidden');
}

// 📌 2-4-B. 이용인 모달 내 상태(uStatus) 변경 시 휴원 상자 동적 표시/숨김
function toggleUserModalStatusUI() {
  const status = document.getElementById('uStatus')?.value;
  const leaveBox = document.getElementById('uLeaveBox');
  if (leaveBox) {
    if (status === '휴원') {
      leaveBox.classList.remove('hidden');
    } else {
      leaveBox.classList.add('hidden');
    }
  }
}

// 📌 2-5. 이용인 등록 및 수정 모달창 닫기
function closeUserModal() { document.getElementById('userModal').classList.add('hidden'); }

// 📌 2-5-A. 바우처 구분에 맞춰 이용 시간 유형(uHoursType) 선택지 동적 제한
function syncHoursTypeOptionsByVoucherType(preferredValue = null) {
  const vType = document.getElementById('uVoucherType')?.value || '확장형';
  const selectEl = document.getElementById('uHoursType');
  if (!selectEl) return;

  const currentVal = preferredValue !== null ? preferredValue : selectEl.value;
  const options = vType === '확장형'
    ? [
        { value: '09~17', label: '09:00 ~ 17:00 (전일)' },
        { value: '기타', label: '기타 (요일별 선택)' }
      ]
    : [
        { value: '09~15', label: '09:00 ~ 15:00 (오전~오후1)' },
        { value: '12~18', label: '12:00 ~ 18:00 (오후1~오후2)' },
        { value: '기타', label: '기타 (요일별 선택)' }
      ];

  selectEl.innerHTML = options.map(o => `<option value="${o.value}">${o.label}</option>`).join('');
  const validValues = options.map(o => o.value);
  selectEl.value = validValues.includes(currentVal) ? currentVal : options[0].value;
}

// 📌 2-5-B. 바우처 구분(기본형/확장형) 변경 시 이용 시간 유형 연동 + 예외 미체크 시 일 시간(6/8) 동기화
function onUserVoucherTypeChange() {
  const vType = document.getElementById('uVoucherType')?.value || '기본형';
  syncHoursTypeOptionsByVoucherType();
  toggleCustomScheduleUI();

  const base = vType === '확장형' ? 8 : 6;
  const isCustom = document.getElementById('uHasCustomStdHours')?.checked;
  if (!isCustom) {
    DAY_NAMES.forEach(d => {
      const inp = document.getElementById(`uStd_${d}`);
      if (inp) inp.value = base;
    });
  }
}

// 📌 2-5-C. 요일별 기준시간 예외 설정 체크박스 토글 UI
function toggleUserCustomStdHoursUI() {
  const isCustom = document.getElementById('uHasCustomStdHours')?.checked;
  const box = document.getElementById('uCustomStdHoursBox');
  if (!box) return;
  if (isCustom) {
    box.classList.remove('hidden');
  } else {
    box.classList.add('hidden');
  }
}

// 📌 2-6. 시간 구분이 '기타'인 경우 요일별 커스텀 체크박스 UI 표시/숨김
function toggleCustomScheduleUI(savedSchedule = null) {
  const type = document.getElementById('uHoursType').value;
  const box = document.getElementById('customScheduleBox');
  if (type === '기타') {
    box.classList.remove('hidden');
    const container = document.getElementById('customDaysContainer');
    container.innerHTML = DAY_NAMES.map(d => {
      const selectedSlot = savedSchedule ? (savedSchedule[d] || []) : ['오전', '오후1', '오후2'];
      return `
        <div class="flex items-center justify-between text-xs bg-white p-2 rounded-lg border border-amber-200">
          <span class="font-bold text-amber-900 w-10">${d}요일</span>
          <div class="flex gap-2.5 text-xs">
            <label class="flex items-center gap-1 cursor-pointer"><input type="checkbox" class="c_slot_${d} w-4 h-4 accent-blue-600" value="오전" ${selectedSlot.includes('오전')?'checked':''}> 오전</label>
            <label class="flex items-center gap-1 cursor-pointer"><input type="checkbox" class="c_slot_${d} w-4 h-4 accent-blue-600" value="오후1" ${selectedSlot.includes('오후1')?'checked':''}> 오후1</label>
            <label class="flex items-center gap-1 cursor-pointer"><input type="checkbox" class="c_slot_${d} w-4 h-4 accent-blue-600" value="오후2" ${selectedSlot.includes('오후2')?'checked':''}> 오후2</label>
          </div>
        </div>
      `;
    }).join('');
  } else {
    box.classList.add('hidden');
  }
}

// 📌 2-7. 날짜 입력 스트링을 YYYY-MM-DD 포맷으로 변환
function formatDateString(str) {
  if (!str) return '';
  const cleaned = str.replace(/[^0-9]/g, '');
  if (cleaned.length === 8) {
    return `${cleaned.slice(0, 4)}-${cleaned.slice(4, 6)}-${cleaned.slice(6, 8)}`;
  }
  return str;
}

// 📌 2-8. 이용인 신규 등록 및 수정 정보 저장 (종료일 및 휴원 정보 저장 추가)
function saveUserModal() {
  const name = document.getElementById('uName').value.trim();
  if (!name) return alert('이름을 입력하세요.');
  const birth = formatDateString(document.getElementById('uBirth').value.trim());
  const startDate = formatDateString(document.getElementById('uStartDate').value.trim());
  const endDate = formatDateString(document.getElementById('uEndDate').value.trim());
  const status = document.getElementById('uStatus').value;
  const voucherType = document.getElementById('uVoucherType')?.value || '기본형';
  const hasCustomStdHours = !!document.getElementById('uHasCustomStdHours')?.checked;
  const baseDaily = voucherType === '확장형' ? 8 : 6;
  let dailyStdHours = {};
  if (hasCustomStdHours) {
    DAY_NAMES.forEach(d => {
      const v = parseFloat(document.getElementById(`uStd_${d}`)?.value);
      dailyStdHours[d] = !isNaN(v) && v >= 0 ? v : baseDaily;
    });
  }
  const hoursType = document.getElementById('uHoursType').value;
  const transport = document.querySelector('input[name="uTransport"]:checked')?.value || '이용';

  // 휴원 정보 수집
  let leaveInfo = {};
  if (status === '휴원') {
    leaveInfo = {
      start: formatDateString(document.getElementById('uLeaveStart')?.value.trim() || ''),
      end: formatDateString(document.getElementById('uLeaveEnd')?.value.trim() || ''),
      reason: document.getElementById('uLeaveReason')?.value.trim() || ''
    };
  }

  let customSchedule = {};
  if (hoursType === '기타') {
    DAY_NAMES.forEach(d => {
      const checked = Array.from(document.querySelectorAll(`.c_slot_${d}:checked`)).map(c => c.value);
      customSchedule[d] = checked;
    });
  }

  if (editingUserId) {
    const target = users.find(x => x.id === editingUserId);
    Object.assign(target, { name, birth, startDate, endDate, status, voucherType, hasCustomStdHours, dailyStdHours, hoursType, transport, customSchedule, leaveInfo });
  } else {
    users.push({ id: `u_${Date.now()}`, name, birth, startDate, endDate, status, voucherType, hasCustomStdHours, dailyStdHours, hoursType, transport, customSchedule, leaveInfo });
  }
  saveAll();
  closeUserModal();
  renderUsersList();
  renderProgramSchedule();
  if (typeof renderAttendanceSection === 'function') renderAttendanceSection();
}

// 📌 2-9. 이용인 삭제 및 종사자 월별 매칭 연결 정보 해제 (showCustomConfirm 비동기 팝업 연동)
async function deleteUserModal() {
  if (!editingUserId) return;
  const targetUser = users.find(x => x.id === editingUserId);
  if (!targetUser) return;

  const confirmMsg = `'${targetUser.name}' 이용인 정보를 정말 삭제하시겠습니까?\n(과거 이력을 보존하려면 삭제 대신 '종료일' 또는 '휴원' 상태를 설정하세요.)`;
  const isOk = await showCustomConfirm(confirmMsg);

  if (isOk) {
    const targetName = targetUser.name;
    users = users.filter(x => x.id !== editingUserId);

    staff.forEach(s => {
      if (Array.isArray(s.matchedUsers)) {
        s.matchedUsers = s.matchedUsers.filter(uName => uName !== targetName);
      }
      if (s.monthlyMatches) {
        Object.keys(s.monthlyMatches).forEach(ym => {
          s.monthlyMatches[ym] = s.monthlyMatches[ym].filter(uName => uName !== targetName);
        });
      }
    });

    saveAll();
    closeUserModal();
    renderUsersList();
    renderStaffList();
    renderProgramSchedule();
  }
}

// 📌 2-10. 이용인 수정 편의를 위한 래퍼 함수 (openUserModal 호출)
function editUser(id) { 
  openUserModal(id); 
}

