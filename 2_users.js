// =========================================================================
// [2번 모듈] 이용인 관리 (Users)
// =========================================================================
// 💡 모듈 역할:
// 1. 센터 이용인 목록 조회, 신규 등록, 수정 및 삭제 (CRUD)
// 2. 이용인별 그룹 배정 비율(집중/2인/3인) 및 담당 교사 자동 매핑 계산
// 3. 이용인 검색 필터 및 시간 구분(기타 커스텀 요일/시간) 설정
// =========================================================================

// 📌 2-1. 특정 월(yearMonth) 기준 이용인의 담당 교사 배정 수 기반 비율 텍스트(집중, 2인그룹 등) 반환
function getUserRatioText(userName, yearMonth = null) {
  const ym = yearMonth || `${_now.getFullYear()}-${String(_now.getMonth() + 1).padStart(2, '0')}`;
  const assignedStaff = staff.find(s => getStaffMatchedUsersForMonth(s, ym).includes(userName));
  if (!assignedStaff) return '미배정';
  const count = getStaffMatchedUsersForMonth(assignedStaff, ym).length;
  if (count === 1) return '집중';
  if (count === 2) return '2인그룹';
  if (count === 3) return '3인그룹';
  return `${count}인그룹`;
}

// 📌 2-2. 이용인 필터(이용중 / 전체) 설정
function setUserFilter(filter) {
  userFilter = filter;
  document.getElementById('btnFilterActive').className = filter === 'active' ? 'px-4 py-2 rounded-lg bg-white shadow-2xs text-blue-700 font-black' : 'px-4 py-2 rounded-lg text-slate-500 hover:text-slate-800 font-bold';
  document.getElementById('btnFilterAll').className = filter === 'all' ? 'px-4 py-2 rounded-lg bg-white shadow-2xs text-blue-700 font-black' : 'px-4 py-2 rounded-lg text-slate-500 hover:text-slate-800 font-bold';
  renderUsersList();
}

// 📌 2-3. 이용인 목록 카드 그리드 UI 렌더링 (프로그램 탭 수준 글씨 크기 확대 적용)
function renderUsersList() {
  const grid = document.getElementById('usersListGrid');
  if (!grid) return;
  const query = (document.getElementById('userSearchInput')?.value || '').toLowerCase();
  const currentYM = `${_now.getFullYear()}-${String(_now.getMonth() + 1).padStart(2, '0')}`;
  
  const activeList = users.filter(u => u.status === '이용중');
  const countTotalEl = document.getElementById('userTotalCount');
  const countActiveEl = document.getElementById('userActiveCount');
  if (countTotalEl) countTotalEl.innerText = users.length;
  if (countActiveEl) countActiveEl.innerText = activeList.length;

  let filtered = userFilter === 'active' ? activeList : users;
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
    const staffAssigned = staff.find(s => getStaffMatchedUsersForMonth(s, currentYM).includes(u.name))?.name || '미매칭';
    const autoRatio = getUserRatioText(u.name, currentYM);
    let hoursDesc = u.hoursType;
    if (u.hoursType === '기타') hoursDesc = '기타(맞춤)';
    
    let badgeClass = "bg-blue-100 text-blue-800 font-bold";
    if (autoRatio === '집중') badgeClass = "bg-rose-100 text-rose-800 font-black";
    else if (autoRatio === '2인그룹') badgeClass = "bg-blue-100 text-blue-800 font-bold";
    else if (autoRatio === '3인그룹') badgeClass = "bg-amber-100 text-amber-800 font-bold";
    else if (autoRatio === '미배정') badgeClass = "bg-slate-100 text-slate-500 font-medium";

    return `
      <div class="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm space-y-2 relative">
        <div class="flex justify-between items-center mb-1">
          <!-- 📌 1. 이용인 이름 및 생년월일 글씨 크기 조절 (text-lg sm:text-xl) -->
          <h4 class="font-black text-lg sm:text-xl text-slate-900">${u.name} <span class="text-sm sm:text-base text-slate-400 font-bold">${u.birth ? `(${u.birth})` : ''}</span></h4>
          <!-- 📌 2. 배지(집중/2인그룹 등) 글씨 크기 조절 (text-xs sm:text-sm) -->
          <span class="${badgeClass} text-xs sm:text-sm px-3 py-1 rounded-full shrink-0">${autoRatio}</span>
        </div>
        <!-- 📌 3. 이용 시작일 및 상태 글씨 크기 조절 (text-sm sm:text-base) -->
        <p class="text-sm sm:text-base text-slate-600"><i class="fa-regular fa-calendar-check text-blue-500"></i> 시작일: <strong class="text-slate-800">${u.startDate || '미지정'}</strong> (${u.status})</p>
        <!-- 📌 4. 이용 시간 유형 글씨 크기 조절 (text-sm sm:text-base) -->
        <p class="text-sm sm:text-base text-slate-600"><i class="fa-regular fa-clock text-blue-500"></i> 시간: ${hoursDesc}</p>
        <!-- 📌 5. 송영 서비스 이용 여부 글씨 크기 조절 (text-sm sm:text-base) -->
        <p class="text-sm sm:text-base text-slate-600"><i class="fa-solid fa-car text-blue-500"></i> 송영: ${u.transport || '미이용'}</p>
        <!-- 📌 6. 담당 교사명 글씨 크기 조절 (text-sm sm:text-base) -->
        <p class="text-sm sm:text-base text-slate-600 pb-1"><i class="fa-solid fa-user-shield text-blue-500"></i> 담당교사: <strong class="text-blue-600 font-black">${staffAssigned}</strong></p>
        <!-- 📌 7. 수정 버튼 글씨 크기 조절 (text-xs sm:text-sm) -->
        <button onclick="editUser('${u.id}')" class="absolute right-5 bottom-5 px-3.5 py-1.5 border border-slate-200 text-slate-700 text-xs sm:text-sm font-bold rounded-xl bg-slate-50 hover:bg-slate-100 shadow-2xs">수정</button>
      </div>
    `;
  }).join('');
}

let editingUserId = null;

// 📌 2-4. 이용인 등록 및 수정 모달창 열기
function openUserModal(id = null) {
  editingUserId = id;
  const todayStr = new Date().toISOString().split('T')[0];
  const u = users.find(x => x.id === id) || { 
    name: '', birth: '', startDate: todayStr, status: '이용중', hoursType: '09~17', transport: '이용', customSchedule: {} 
  };
  
  const titleEl = document.getElementById('userModalTitle');
  if (titleEl) titleEl.innerText = id ? '이용인 정보 수정' : '이용인 신규 등록';
  
  document.getElementById('uName').value = u.name;
  document.getElementById('uBirth').value = u.birth || '';
  document.getElementById('uStartDate').value = u.startDate || todayStr;
  document.getElementById('uStatus').value = u.status;
  document.getElementById('uHoursType').value = u.hoursType || '09~17';
  
  const radios = document.getElementsByName('uTransport');
  radios.forEach(r => r.checked = (r.value === (u.transport || '이용')));

  // 📌 수정 시에만 삭제 버튼 노출
  const deleteBtn = document.getElementById('btnDeleteUser');
  if (deleteBtn) {
    if (id) deleteBtn.classList.remove('hidden');
    else deleteBtn.classList.add('hidden');
  }

  toggleCustomScheduleUI(u.customSchedule);
  document.getElementById('userModal').classList.remove('hidden');
}

// 📌 2-5. 이용인 등록 및 수정 모달창 닫기
function closeUserModal() { document.getElementById('userModal').classList.add('hidden'); }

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

// 📌 2-8. 이용인 신규 등록 및 수정 정보 저장
function saveUserModal() {
  const name = document.getElementById('uName').value.trim();
  if (!name) return alert('이름을 입력하세요.');
  const birth = formatDateString(document.getElementById('uBirth').value.trim());
  const startDate = formatDateString(document.getElementById('uStartDate').value.trim());
  const status = document.getElementById('uStatus').value;
  const hoursType = document.getElementById('uHoursType').value;
  const transport = document.querySelector('input[name="uTransport"]:checked')?.value || '이용';

  let customSchedule = {};
  if (hoursType === '기타') {
    DAY_NAMES.forEach(d => {
      const checked = Array.from(document.querySelectorAll(`.c_slot_${d}:checked`)).map(c => c.value);
      customSchedule[d] = checked;
    });
  }

  if (editingUserId) {
    const target = users.find(x => x.id === editingUserId);
    Object.assign(target, { name, birth, startDate, status, hoursType, transport, customSchedule });
  } else {
    users.push({ id: `u_${Date.now()}`, name, birth, startDate, status, hoursType, transport, customSchedule });
  }
  saveAll();
  closeUserModal();
  renderUsersList();
  renderProgramSchedule();
}

// 📌 2-9. 이용인 삭제 및 종사자 월별 매칭 연결 정보 해제 (showCustomConfirm 비동기 팝업 연동)
async function deleteUserModal() {
  if (!editingUserId) return;
  const targetUser = users.find(x => x.id === editingUserId);
  if (!targetUser) return;

  const confirmMsg = `'${targetUser.name}' 이용인 정보를 정말 삭제하시겠습니까?`;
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

// 📌 2-10. 이용인 수정 편의를 위한 래퍼 함수 (명확한 openUserModal 호출)
function editUser(id) { 
  openUserModal(id); 
}
