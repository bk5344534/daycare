// =========================================================================
// [1번 모듈] 환경 설정, 글로벌 데이터 상태 & 파이어베이스 동기화
// =========================================================================

// 📌 1-1. Firebase 데이터베이스 설정 정보
const firebaseConfig = {
  apiKey: "AIzaSyDa3GhpCBYBDtzg73WZHQSwzKbHFasldJk",
  authDomain: "daycare-app-fdce7.firebaseapp.com",
  databaseURL: "https://daycare-app-fdce7-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "daycare-app-fdce7",  
  storageBucket: "daycare-app-fdce7.firebasestorage.app",
  messagingSenderId: "933257027604",
  appId: "1:933257027604:web:27a91efec758e42cffc701"
};

let firebaseDb = null;
let isFirebaseConnected = false;
let isDataLoadedFromFirebase = false;

// 📌 1-2. 시스템 PIN 및 관리자 암호 로컬스토리지 로드
let systemPin = localStorage.getItem('center_pin_code') || '1234';
let adminPass = localStorage.getItem('center_admin_pass') || '2356';

// 📌 1-3. 주요 핵심 전역 데이터 배열 및 객체 초기화
let users = JSON.parse(localStorage.getItem('center_users')) || [];
let staff = JSON.parse(localStorage.getItem('center_staff')) || [];
let vacationLogs = JSON.parse(localStorage.getItem('center_vacations')) || [];
let paidProgramConfigs = JSON.parse(localStorage.getItem('center_paid_configs')) || {};
let extraCosts = JSON.parse(localStorage.getItem('center_extra_costs')) || [];
let weeklySchedules = JSON.parse(localStorage.getItem('center_weekly_schedules')) || {};

// 📌 1-4. Firebase 실시간 데이터베이스 초기화 및 자동 리스너(on) 연결
try {
  if (firebaseConfig.apiKey !== "YOUR_API_KEY") {
    firebase.initializeApp(firebaseConfig);
    firebaseDb = firebase.database();
    isFirebaseConnected = true;

    firebaseDb.ref('daycare_center_data').on('value', (snapshot) => {
      const data = snapshot.val();
      if (data) {
        if (data.users) users = data.users;
        if (data.staff) staff = data.staff;
        if (data.vacationLogs) vacationLogs = data.vacationLogs;
        if (data.paidProgramConfigs) paidProgramConfigs = data.paidProgramConfigs;
        if (data.extraCosts) extraCosts = data.extraCosts;
        if (data.weeklySchedules) weeklySchedules = data.weeklySchedules;
        if (data.systemPin) systemPin = data.systemPin;
        if (data.adminPass) adminPass = data.adminPass;
        
        localStorage.setItem('center_users', JSON.stringify(users));
        localStorage.setItem('center_staff', JSON.stringify(staff));
        localStorage.setItem('center_vacations', JSON.stringify(vacationLogs));
        localStorage.setItem('center_paid_configs', JSON.stringify(paidProgramConfigs));
        localStorage.setItem('center_extra_costs', JSON.stringify(extraCosts));
        localStorage.setItem('center_weekly_schedules', JSON.stringify(weeklySchedules));
        localStorage.setItem('center_pin_code', systemPin);
        localStorage.setItem('center_admin_pass', adminPass);
      }

      isDataLoadedFromFirebase = true;
      updateSyncBadgeUI();
      initScheduleForWeek(currentWeekOffset);
      renderAllScreens();
    });
  }
} catch (err) {
  console.warn("Firebase Local Fallback Active", err);
}

// 📌 1-5. PIN 입력창 4자리 자동 감지 후 검증 실행
function checkPinAuto(e) { if (document.getElementById('pinInput').value.length === 4) verifyPin(); }

// 📌 1-6. 입력한 PIN 번호 일치 여부 검증 및 앱 잠금 해제
function verifyPin() {
  const input = document.getElementById('pinInput').value;
  if (input === systemPin) {
    document.getElementById('pinLockScreen').classList.add('hidden');
    document.getElementById('appContent').classList.remove('hidden');
    document.getElementById('pinErrorMsg').classList.add('hidden');
  } else {
    document.getElementById('pinErrorMsg').classList.remove('hidden');
  }
}

// 📌 1-7. 앱 즉시 잠금 처리
function lockApp() {
  document.getElementById('pinInput').value = '';
  document.getElementById('pinLockScreen').classList.remove('hidden');
  document.getElementById('appContent').classList.add('hidden');
}

// 📌 1-8. PIN 번호 변경 모달 열기
function openChangePinModal() {
  document.getElementById('adminPassInput').value = '';
  document.getElementById('newPinInput').value = '';
  document.getElementById('changePinModal').classList.remove('hidden');
}

// 📌 1-9. PIN 번호 변경 모달 닫기
function closeChangePinModal() { document.getElementById('changePinModal').classList.add('hidden'); }

// 📌 1-10. 관리자 암호 확인 후 새 PIN 번호 저장
function saveNewPin() {
  const adminInput = document.getElementById('adminPassInput').value;
  const nextPin = document.getElementById('newPinInput').value;
  if (adminInput !== adminPass) { alert('관리자 비밀번호가 올바르지 않습니다.'); return; }
  if (nextPin.length !== 4 || isNaN(nextPin)) { alert('새 PIN 번호는 4자리 숫자여야 합니다.'); return; }
  systemPin = nextPin;
  localStorage.setItem('center_pin_code', nextPin);
  saveAll();
  alert(`PIN 번호가 성공적으로 변경되었습니다.`);
  closeChangePinModal();
}

let userFilter = 'active';

const _now = new Date();
let calYear = _now.getFullYear(), calMonth = _now.getMonth() + 1;
let costYear = _now.getFullYear(), costMonth = _now.getMonth() + 1;

// 📌 1-11. 주차 산정을 위한 기준월요일(BASE_MONDAY) 기준 앵커 계산
const BASE_MONDAY = new Date(2027, 0, 4); 
const _todayDay = _now.getDay(); 
const _diffToMon = (_todayDay === 0 ? -6 : 1 - _todayDay);
const _thisMonday = new Date(_now.getFullYear(), _now.getMonth(), _now.getDate() + _diffToMon);
_thisMonday.setHours(0,0,0,0);
const _anchorMon = new Date(BASE_MONDAY);
_anchorMon.setHours(0,0,0,0);

let currentWeekOffset = Math.round((_thisMonday - _anchorMon) / (7 * 24 * 60 * 60 * 1000));
let currentDayIdx = (_todayDay >= 1 && _todayDay <= 5) ? (_todayDay - 1) : 0;

const TIME_SLOTS = [
  { id: 'T1', name: '10:00 ~ 12:00 (오전)', key: '오전' },
  { id: 'T2', name: '13:00 ~ 15:00 (오후1)', key: '오후1' },
  { id: 'T3', name: '15:00 ~ 17:00 (오후2)', key: '오후2' }
];
const DAY_NAMES = ['월', '화', '수', '목', '금'];

// 📌 1-12. DOM 로드 완료 시 초기 화면 렌더링 호출
window.addEventListener('DOMContentLoaded', () => {
  updateSyncBadgeUI();
  switchMainTab('program'); // 로그인/접속 시 프로그램 탭 선택 및 파란 박스 적용
  if (!isFirebaseConnected) {
    initScheduleForWeek(currentWeekOffset);
    renderAllScreens();
  }
});

// 📌 1-13. 애플리케이션 내 모든 탭 화면 일괄 렌더링
function renderAllScreens() {
  renderUsersList();
  renderStaffList();
  renderVacationCalendar();
  renderProgramSchedule();
  renderCostSection();
  if (typeof selectDay === 'function') selectDay(currentDayIdx);
}

// 📌 1-14. 상단 네트워크 배지 UI (🟢 연동 / 🟡 로컬) 업데이트
function updateSyncBadgeUI() {
  const badge = document.getElementById('syncBadge');
  const text = document.getElementById('syncBadgeText');
  if (isFirebaseConnected) {
    badge.className = "bg-emerald-400 text-slate-900 text-xs font-extrabold px-2.5 py-0.5 rounded-full flex items-center gap-1 shadow-sm";
    text.innerText = "🟢 연동";
  } else {
    badge.className = "bg-amber-300 text-slate-900 text-xs font-extrabold px-2.5 py-0.5 rounded-full flex items-center gap-1 shadow-sm";
    text.innerText = "🟡 로컬";
  }
}

// 📌 1-15. 로컬스토리지 및 파이어베이스 데이터 전체 저장
function saveAll() {
  localStorage.setItem('center_users', JSON.stringify(users));
  localStorage.setItem('center_staff', JSON.stringify(staff));
  localStorage.setItem('center_vacations', JSON.stringify(vacationLogs));
  localStorage.setItem('center_paid_configs', JSON.stringify(paidProgramConfigs));
  localStorage.setItem('center_extra_costs', JSON.stringify(extraCosts));
  localStorage.setItem('center_weekly_schedules', JSON.stringify(weeklySchedules));
  localStorage.setItem('center_admin_pass', adminPass);

  if (firebaseDb) {
    firebaseDb.ref('daycare_center_data').set({
      users, staff, vacationLogs, paidProgramConfigs, extraCosts, weeklySchedules, systemPin, adminPass,
      lastUpdated: Date.now()
    });
  }
}

// 📌 1-16. 메인 네비게이션 탭 전환 처리 (선택 탭 파란색 박스 강조)
function switchMainTab(tabName) {
  // 1. 모든 섹션 숨김 처리
  document.querySelectorAll('.main-section').forEach(el => el.classList.add('hidden'));
  
  // 2. 모든 네비게이션 버튼 스타일 초기화 (파란 박스 제거)
  document.querySelectorAll('nav button').forEach(btn => {
    btn.classList.remove('active-tab');
    btn.classList.add('text-slate-600');
  });

  // 3. 선택한 섹션 표시
  const targetSection = document.getElementById(`section-${tabName}`);
  if (targetSection) targetSection.classList.remove('hidden');

  // 4. 선택한 버튼 파란색 박스(active-tab) 활성화
  const activeBtn = document.getElementById(`mainTab-${tabName}`);
  if (activeBtn) {
    activeBtn.classList.add('active-tab');
    activeBtn.classList.remove('text-slate-600');
  }
}

// =========================================================================
// [2번 모듈] 이용인 관리 (Users)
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
  const query = (document.getElementById('userSearchInput')?.value || '').toLowerCase();
  const currentYM = `${_now.getFullYear()}-${String(_now.getMonth() + 1).padStart(2, '0')}`;
  
  const activeList = users.filter(u => u.status === '이용중');
  document.getElementById('userTotalCount').innerText = users.length;
  document.getElementById('userActiveCount').innerText = activeList.length;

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
  
  document.getElementById('userModalTitle').innerText = id ? '이용인 정보 수정' : '이용인 신규 등록';
  document.getElementById('uName').value = u.name;
  document.getElementById('uBirth').value = u.birth || '';
  document.getElementById('uStartDate').value = u.startDate || todayStr;
  document.getElementById('uStatus').value = u.status;
  document.getElementById('uHoursType').value = u.hoursType || '09~17';
  
  const radios = document.getElementsByName('uTransport');
  radios.forEach(r => r.checked = (r.value === (u.transport || '이용')));

  const deleteBtn = document.getElementById('btnDeleteUser');
  if (id) deleteBtn.classList.remove('hidden');
  else deleteBtn.classList.add('hidden');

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

// 📌 2-9. 이용인 삭제 및 종사자 월별 매칭 연결 정보 해제
function deleteUserModal() {
  if (!editingUserId) return;
  const targetUser = users.find(x => x.id === editingUserId);
  if (!targetUser) return;

  if (confirm(`'${targetUser.name}' 이용인 정보를 정말 삭제하시겠습니까?`)) {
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

// 📌 2-10. 이용인 수정 편의를 위한 래퍼 함수
function editUser(id) { openUserModal(id); }

// =========================================================================
// [3번 모듈] 제공인력 & 휴가 관리 (Staff & Vacation)
// =========================================================================

// 📌 3-1. 입사일 기준 발생 연차 및 사용 만료일 계산
function calcLeaveStats(hireDateStr) {
  if (!hireDateStr) return { total: 15, expire: '2028-01-01' };
  const hire = new Date(hireDateStr);
  const today = new Date();
  const diffYears = today.getFullYear() - hire.getFullYear();
  let total = 15;
  if (diffYears < 1) total = 11;
  else if (diffYears < 3) total = 15;
  else if (diffYears < 5) total = 16;
  else total = Math.min(25, 16 + Math.floor((diffYears - 3) / 2));

  let expYear = today.getFullYear();
  const hireMonthDay = `${String(hire.getMonth()+1).padStart(2,'0')}-${String(hire.getDate()).padStart(2,'0')}`;
  const thisYearHireDate = new Date(`${today.getFullYear()}-${hireMonthDay}`);
  if (today >= thisYearHireDate) expYear += 1;
  
  const expDate = new Date(expYear, hire.getMonth(), hire.getDate() - 1);
  const expire = expDate.toISOString().split('T')[0];
  return { total, expire };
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

// 📌 3-11. 휴가 등록 모달창 열기
function openVacationModal(sName) {
  curVacStaffName = sName;
  document.getElementById('vacTargetStaffName').innerText = `${sName} 선생님 휴가 등록`;
  document.getElementById('vacDate').value = '2027-01-15';
  document.getElementById('vacNote').value = '';
  document.getElementById('vacationRegisterModal').classList.remove('hidden');
}

// 📌 3-12. 휴가 등록 모달창 닫기
function closeVacationModal() { document.getElementById('vacationRegisterModal').classList.add('hidden'); }

// 📌 3-13. 휴가 신규 등록 내역 저장
function saveVacationModal() {
  const date = document.getElementById('vacDate').value.trim();
  if (!date) return alert('날짜를 입력하세요.');
  const type = document.querySelector('input[name="vacType"]:checked').value;
  const note = document.getElementById('vacNote').value.trim();

  vacationLogs.push({ id: `v_${Date.now()}`, staffName: curVacStaffName, date, type, note });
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

// 📌 3-16. 휴가 내역 취소 및 삭제
function cancelVacation(vId) {
  if (confirm('해당 휴가 등록을 취소하시겠습니까?')) {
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

// =========================================================================
// [4번 모듈] 주간 프로그램 관리 (Program Schedules)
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
    targetMonday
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
      const paidBadgeText = group.isPaid ? ' <span class="text-amber-600 font-extrabold text-sm ml-1">(비용발생)</span>' : '';
      // 📌 (프로그램 미입력 시 연한 회색 text-slate-400 적용)
      const displayProgName = group.name 
        ? `<span class="text-slate-900">${group.name}</span>${paidBadgeText}` 
        : `<span class="text-slate-400 font-bold">(프로그램명 미입력)</span>${paidBadgeText}`;

      html += `
        <div class="${cardBgClass} border rounded-2xl p-4 sm:p-5 flex flex-col justify-between min-h-[210px] transition-all">
          <div>
            <!-- 그룹 헤더 및 인원 표시 간소화: 6/3 (합계 9명) -->
            <div class="flex justify-between items-center mb-2.5 gap-1.5 flex-wrap">
              <div class="flex items-center gap-1.5 flex-wrap">
                <span class="bg-blue-600 text-white text-sm font-black px-2.5 py-1 rounded-lg shadow-2xs">그룹 ${group.id}</span>
                <!-- 📌 인원수 표시 태그 글씨 크기 조절 (text-sm sm:text-base) -->
                <span class="text-sm sm:text-base font-extrabold text-slate-800 bg-white/90 border border-slate-200 px-2.5 py-0.5 rounded-md">
                  ${groupUsersCount}/${groupStaffCount} (${groupTotalSum})
                </span>
              </div>
              <!-- 📌 수정 버튼 글씨 크기 (text-xs sm:text-sm) -->
              <button onclick="openEditGroupModal(${slotIdx}, ${gIdx})" class="px-3 py-1 bg-white border border-slate-200 text-slate-700 text-xs sm:text-sm font-bold rounded-lg shadow-2xs hover:bg-slate-100 flex-shrink-0">수정</button>
            </div>

            <!-- 📌 프로그램명 글씨 크기 조절 (text-lg sm:text-xl) -->
            <h4 class="font-black text-lg sm:text-xl text-slate-900 mb-1.5 truncate">${displayProgName}</h4>
            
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

// 📌 4-14. 지난주 주간 시간표 데이터 그대로 복사해오기
function copyPreviousWeek() {
  if (confirm('지난주 시간표를 그대로 복사해오시겠습니까?')) {
    initScheduleForWeek(currentWeekOffset - 1);
    weeklySchedules[currentWeekOffset] = JSON.parse(JSON.stringify(weeklySchedules[currentWeekOffset - 1]));
    saveAll();
    renderProgramSchedule();
    renderCostSection();
  }
}

// 📌 4-15. 이용인별 월간 시간표 모달 전역 상태 변수 (선택 연도/월)
let ttYear = costYear || new Date().getFullYear();
let ttMonth = costMonth || (new Date().getMonth() + 1);

// 📌 4-16. 이용인별 월간 달력형 시간표 모달창 열기 (드롭다운 이용인명(제공인력명) 표기 적용)
function openUserTimetableModal() {
  const userSelect = document.getElementById('ttUserSelect');
  if (!userSelect) return;

  if (users.length === 0) {
    alert('등록된 이용인이 없습니다.');
    return;
  }
  
  // 현재 날짜를 기준으로 연/월 설정
  const now = new Date();
  ttYear = now.getFullYear();
  ttMonth = now.getMonth() + 1;
  
  const currentYM = `${ttYear}-${String(ttMonth).padStart(2, '0')}`;

  // 이용인 목록 생성: 이용인명(담당 제공인력명) 형태로 옵션 표시
  userSelect.innerHTML = users.map(u => {
    // 해당 월(currentYM)에 이 이용인을 매칭하고 있는 제공인력 찾기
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

// 📌 4-17. 월간 시간표 달력 연월 변경 (이전달 / 다음달 버튼 클릭 시 드롭다운 텍스트도 해당 월 매칭으로 갱신)
function changeTimetableMonth(delta) {
  ttMonth += delta;
  if (ttMonth < 1) {
    ttMonth = 12;
    ttYear--;
  } else if (ttMonth > 12) {
    ttMonth = 1;
    ttYear++;
  }

  // 월이 바뀔 때마다 드롭다운의 (제공인력명) 매칭 정보도 새 연/월 기준으로 업데이트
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

// 📌 4-18. 이용인별 월간 달력형 시간표 렌더링 (월~금 5일 기준, 토/일 제외 및 3개 타임슬롯 명칭 출력)
function renderUserTimetableCalendar() {
  const uName = document.getElementById('ttUserSelect')?.value;
  document.getElementById('ttMonthTitle').innerText = `${ttYear}년 ${ttMonth}월`;

  const gridContainer = document.getElementById('userTimetableCalendarGrid');
  if (!gridContainer || !uName) return;

  gridContainer.innerHTML = '';

  const firstDay = new Date(ttYear, ttMonth - 1, 1);
  const lastDay = new Date(ttYear, ttMonth, 0);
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

  // 1. 월 시작 전 빈 칸 생성
  for (let i = 0; i < emptyCells; i++) {
    const emptyDiv = document.createElement('div');
    emptyDiv.className = "bg-slate-50/50 border border-slate-100 rounded-xl p-2 min-h-[90px] sm:min-h-[110px]";
    gridContainer.appendChild(emptyDiv);
  }

  // 2. 1일부터 말일까지 순회 (토/일 제외)
  for (let day = 1; day <= totalDays; day++) {
    const curDate = new Date(ttYear, ttMonth - 1, day);
    const dayOfWeek = curDate.getDay();

    // 토요일(6), 일요일(0) 제외
    if (dayOfWeek === 0 || dayOfWeek === 6) continue;

    const dateStr = `${ttYear}-${String(ttMonth).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const dayName = DAY_NAMES[dayOfWeek - 1]; // 월~금에 매칭

    // 해당 날짜의 주차 번호(currentWeekOffset) 찾기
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

    // 슬롯별 프로그램명 추출 (오전, 오후1, 오후2)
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

    // 날짜 카드 HTML 생성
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

// 📌 4-19. 이용인별 월간 시간표 모달창 닫기
function closeUserTimetableModal() {
  document.getElementById('userTimetableModal').classList.add('hidden');
}

// =========================================================================
// [5번 모듈] 비용 관리 & 기타 지출 (Cost & Expenses)
// =========================================================================

// 📌 5-1-A. 특정 연월(yyyy-mm) 기준 유료 프로그램의 단가 설정 가져오기 (해당 월 설정 없으면 가장 최근 과거 월 설정 상속)
function getPaidProgramConfigForMonth(pName, year, month) {
  const currentKey = `${pName}_${year}-${String(month).padStart(2, '0')}`;
  
  // 1. 현재 선택 연월의 설정이 바로 존재하면 반환
  if (paidProgramConfigs[currentKey]) {
    return paidProgramConfigs[currentKey];
  }

  // 2. 단일 키(기존 데이터 방식 호환)가 있으면 반환
  if (paidProgramConfigs[pName]) {
    return paidProgramConfigs[pName];
  }

  // 3. 이전 달(과거) 데이터 중 가장 최근 설정 검색
  const currentTargetStr = `${year}-${String(month).padStart(2, '0')}`;
  const pastKeys = Object.keys(paidProgramConfigs)
    .filter(k => k.startsWith(`${pName}_`))
    .map(k => k.replace(`${pName}_`, ''))
    .filter(ym => ym <= currentTargetStr)
    .sort();

  if (pastKeys.length > 0) {
    const latestPastKey = `${pName}_${pastKeys[pastKeys.length - 1]}`;
    return paidProgramConfigs[latestPastKey];
  }

  // 4. 아예 설정 이력이 없으면 기본 초기값 반환
  return { payMethod: '계좌이체', type: 'type1', teacherFee: 90000, matFee: 5000, perPersonFee: 20000, attendees: 5 };
}

// 📌 5-1-B. 특정 연월(yyyy-mm) 기준 유료 프로그램의 단가 설정 저장하기
function setPaidProgramConfigForMonth(pName, year, month, configObj) {
  const key = `${pName}_${year}-${String(month).padStart(2, '0')}`;
  paidProgramConfigs[key] = configObj;
}

// 📌 5-1-C. 비용 관리 월 이동 컨트롤러 (이전달 / 다음달)
function changeCostMonth(delta) {
  costMonth += delta;
  if (costMonth < 1) {
    costMonth = 12;
    costYear--;
  } else if (costMonth > 12) {
    costMonth = 1;
    costYear++;
  }
  renderCostSection();
}

// 📌 5-2. 선택 월별 유료 프로그램 자동 집계 (계좌이체/카드 분리 및 비용방식 1->2->3 순 정렬)
function renderCostSection() {
  document.getElementById('costMonthTitle').innerText = `${costYear}년 ${costMonth}월 지출 관리`;

  const paidProgCounts = {};

  Object.keys(weeklySchedules).forEach(wKey => {
    const weekInfo = getWeekInfo(Number(wKey));
    const week = weeklySchedules[wKey];

    week.forEach((day, dayIdx) => {
      if (day.isOffDay) return;

      const dateStr = weekInfo.dayFullDates[dayIdx];
      const dObj = new Date(dateStr);
      
      if (dObj.getFullYear() === costYear && (dObj.getMonth() + 1) === costMonth) {
        day.slots.forEach(slot => {
          slot.groups.forEach(g => {
            if (g.isPaid && g.name) {
              paidProgCounts[g.name] = (paidProgCounts[g.name] || 0) + 1;
            }
          });
        });
      }
    });
  });

  const progNames = Object.keys(paidProgCounts);

  // 📌 버그 수정: 월별 단가 헬퍼 함수(getPaidProgramConfigForMonth)를 사용하여 정렬 수행
  progNames.sort((a, b) => {
    const cfgA = getPaidProgramConfigForMonth(a, costYear, costMonth);
    const cfgB = getPaidProgramConfigForMonth(b, costYear, costMonth);
    
    // 비용 방식 비교 (type1, type2, type3)
    if (cfgA.type !== cfgB.type) {
      return (cfgA.type || 'type1').localeCompare(cfgB.type || 'type1');
    }
    // 동일한 방식일 경우 프로그램명 가나다순 정렬
    return a.localeCompare(b, 'ko');
  });

  let bankHtml = '';
  let cardHtml = '';
  let bankCount = 0;
  let cardCount = 0;
  let paidTotalSum = 0;

  progNames.forEach(pName => {
    const count = paidProgCounts[pName];
    const cfg = getPaidProgramConfigForMonth(pName, costYear, costMonth);
    const payMethod = cfg.payMethod || '계좌이체';

    let costTotal = 0;
    let typeDesc = '1. 강사비 정액형';
    let detailDesc = `회당 강사비 ${(cfg.teacherFee || 0).toLocaleString()}원`;

    if (cfg.type === 'type1') {
      costTotal = (cfg.teacherFee || 0) * count;
    } else if (cfg.type === 'type2') {
      typeDesc = '2. 강사비+재료비형';
      detailDesc = `강사비 ${(cfg.teacherFee || 0).toLocaleString()}원 / 재료비 ${(cfg.matFee || 0).toLocaleString()}원 (${cfg.attendees || 0}명)`;
      costTotal = ((cfg.teacherFee || 0) + ((cfg.matFee || 0) * (cfg.attendees || 0))) * count;
    } else if (cfg.type === 'type3') {
      typeDesc = '3. 인당 체험비형';
      detailDesc = `1인당 체험비 ${(cfg.perPersonFee || 0).toLocaleString()}원 (${cfg.attendees || 0}명)`;
      costTotal = ((cfg.perPersonFee || 0) * (cfg.attendees || 0)) * count;
    }

    paidTotalSum += costTotal;

    const rowHtml = `
      <tr class="hover:bg-slate-50 transition-colors border-b border-slate-100">
        <td class="p-3.5 sm:p-4 font-black text-slate-900 text-sm sm:text-base whitespace-nowrap">${pName}</td>
        <td class="p-3.5 sm:p-4 font-black text-blue-600 text-sm sm:text-base whitespace-nowrap">${count} 회</td>
        <td class="p-3.5 sm:p-4 font-bold text-slate-700 text-xs sm:text-sm whitespace-nowrap">${typeDesc}</td>
        <td class="p-3.5 sm:p-4 text-slate-600 text-xs sm:text-sm whitespace-nowrap">${detailDesc}</td>
        <td class="p-3.5 sm:p-4 font-black text-rose-600 text-sm sm:text-base whitespace-nowrap">₩ ${costTotal.toLocaleString()}</td>
        <td class="p-3.5 sm:p-4 text-center whitespace-nowrap">
          <button onclick="openPaidCostModal('${pName}', ${count})" class="px-3 py-1.5 bg-amber-500 hover:bg-amber-600 text-white font-bold rounded-xl text-xs sm:text-sm shadow-2xs">
            설정
          </button>
        </td>
      </tr>
    `;

    if (payMethod === '카드') {
      cardHtml += rowHtml;
      cardCount++;
    } else {
      bankHtml += rowHtml;
      bankCount++;
    }
  });

  const bankTbody = document.getElementById('paidBankTableBody');
  const cardTbody = document.getElementById('paidCardTableBody');

  if (bankTbody) {
    if (bankCount === 0) {
      bankTbody.innerHTML = `<tr><td colspan="6" class="p-5 text-center text-slate-400 font-bold text-sm">${costYear}년 ${costMonth}월 [계좌이체] 유료 프로그램이 없습니다.</td></tr>`;
    } else {
      bankTbody.innerHTML = bankHtml;
    }
  }

  if (cardTbody) {
    if (cardCount === 0) {
      cardTbody.innerHTML = `<tr><td colspan="6" class="p-5 text-center text-slate-400 font-bold text-sm">${costYear}년 ${costMonth}월 [카드 지출] 유료 프로그램이 없습니다.</td></tr>`;
    } else {
      cardTbody.innerHTML = cardHtml;
    }
  }

  const currentMonthExtraCosts = extraCosts.filter(c => {
    if (!c.date) return true;
    const [y, m] = c.date.split('-').map(Number);
    return y === costYear && m === costMonth;
  });

  const extraTbody = document.getElementById('extraCostTableBody');
  let extraTotalSum = 0;

  if (extraTbody) {
    if (currentMonthExtraCosts.length === 0) {
      extraTbody.innerHTML = `<tr><td colspan="5" class="p-5 text-center text-slate-400 font-bold text-sm">${costYear}년 ${costMonth}월 기타 추가 지출 내역이 없습니다.</td></tr>`;
    } else {
      extraTbody.innerHTML = currentMonthExtraCosts.map(c => {
        const sum = (c.price || 0) * (c.qty || 0);
        extraTotalSum += sum;
        return `
          <tr class="hover:bg-slate-50 transition-colors border-b border-slate-100">
            <td class="p-3.5 sm:p-4 text-slate-900 font-black text-sm sm:text-base whitespace-nowrap">${c.item}</td>
            <td class="p-3.5 sm:p-4 font-bold text-xs sm:text-sm whitespace-nowrap">₩ ${(c.price || 0).toLocaleString()}</td>
            <td class="p-3.5 sm:p-4 font-bold text-xs sm:text-sm whitespace-nowrap">${c.qty}</td>
            <td class="p-3.5 sm:p-4 font-black text-rose-600 text-sm sm:text-base whitespace-nowrap">₩ ${sum.toLocaleString()}</td>
            <td class="p-3.5 sm:p-4 text-center whitespace-nowrap">
              <button onclick="openEditExtraCostModal('${c.id}')" class="px-3 py-1.5 bg-blue-50 border border-blue-200 text-blue-700 hover:bg-blue-100 font-bold rounded-xl text-xs sm:text-sm">
                수정
              </button>
            </td>
          </tr>
        `;
      }).join('');
    }
  }

  const totalSumEl = document.getElementById('costTotalSum');
  if (totalSumEl) {
    totalSumEl.innerText = `${(paidTotalSum + extraTotalSum).toLocaleString()} 원`;
  }
}

let curConfigProgName = '', curConfigProgCount = 0;

// 📌 5-3. 프로그램 비용 설정 모달창 열기 (선택 연월 기준 단가 불러오기)
function openPaidCostModal(pName, count) {
  curConfigProgName = pName;
  curConfigProgCount = count;
  document.getElementById('paidCostProgTitle').innerText = `${pName} 비용 설정 (${costYear}년 ${costMonth}월)`;
  document.getElementById('paidCostMonthCountMsg').innerText = `월 진행 횟수: ${count}회`;

  // 📌 현재 비용 탭에서 선택된 연/월(costYear, costMonth)의 단가 설정 가져오기
  const cfg = getPaidProgramConfigForMonth(pName, costYear, costMonth);
  
  // 지급방식 라디오 선택
  const payRadios = document.getElementsByName('payMethod');
  payRadios.forEach(r => r.checked = (r.value === (cfg.payMethod || '계좌이체')));

  // 비용 계산 방식 라디오 선택
  const typeRadios = document.getElementsByName('costType');
  typeRadios.forEach(r => r.checked = (r.value === (cfg.type || 'type1')));

  renderCostInputs(cfg);
  document.getElementById('paidProgCostModal').classList.remove('hidden');
}

// 📌 5-4. 프로그램 비용 설정 모달창 닫기
function closePaidCostModal() { document.getElementById('paidProgCostModal').classList.add('hidden'); }

// 📌 5-5. 산정 방식 타입 선택에 따른 세부 금액/인원 입력 폼 렌더링
function renderCostInputs(cfgData = null) {
  const type = document.querySelector('input[name="costType"]:checked')?.value || 'type1';
  const container = document.getElementById('costInputsContainer');

  // 📌 버그 수정: 월별 단가 데이터(cfgData 또는 헬퍼 함수 조회값)를 안전하게 사용
  const existing = cfgData || getPaidProgramConfigForMonth(curConfigProgName, costYear, costMonth);

  if (type === 'type1') {
    container.innerHTML = `
      <div>
        <label class="block font-bold mb-1">회당 강사비 (원)</label>
        <input type="number" id="cfgTeacherFee" step="5000" oninput="calcPredictedCost()" value="${existing.teacherFee ?? 50000}" class="w-full p-2.5 border rounded-xl outline-none font-bold">
      </div>
    `;
  } else if (type === 'type2') {
    container.innerHTML = `
      <div class="grid grid-cols-2 gap-2">
        <div>
          <label class="block font-bold mb-1">회당 강사비 (원)</label>
          <input type="number" id="cfgTeacherFee" step="5000" oninput="calcPredictedCost()" value="${existing.teacherFee ?? 50000}" class="w-full p-2.5 border rounded-xl outline-none font-bold">
        </div>
        <div>
          <label class="block font-bold mb-1">1인당 재료비 (원)</label>
          <input type="number" id="cfgMatFee" step="5000" oninput="calcPredictedCost()" value="${existing.matFee ?? 5000}" class="w-full p-2.5 border rounded-xl outline-none font-bold">
        </div>
      </div>
      <div>
        <label class="block font-bold mb-1">참석 인원 (명)</label>
        <input type="number" id="cfgAttendees" min="1" oninput="calcPredictedCost()" value="${existing.attendees ?? 6}" class="w-full p-2.5 border rounded-xl outline-none font-bold">
      </div>
    `;
  } else if (type === 'type3') {
    container.innerHTML = `
      <div class="grid grid-cols-2 gap-2">
        <div>
          <label class="block font-bold mb-1">1인당 체험비 (원)</label>
          <input type="number" id="cfgPerPersonFee" step="5000" oninput="calcPredictedCost()" value="${existing.perPersonFee ?? 10000}" class="w-full p-2.5 border rounded-xl outline-none font-bold">
        </div>
        <div>
          <label class="block font-bold mb-1">참석 인원 (명)</label>
          <input type="number" id="cfgAttendees" min="1" oninput="calcPredictedCost()" value="${existing.attendees ?? 6}" class="w-full p-2.5 border rounded-xl outline-none font-bold">
        </div>
      </div>
    `;
  }
  calcPredictedCost();
}

// 📌 5-6. 모달 내부 예측 월 합계 금액 실시간 계산
function calcPredictedCost() {
  const type = document.querySelector('input[name="costType"]:checked')?.value || 'type1';
  let total = 0;
  if (type === 'type1') {
    const fee = Number(document.getElementById('cfgTeacherFee')?.value || 0);
    total = fee * curConfigProgCount;
  } else if (type === 'type2') {
    const tFee = Number(document.getElementById('cfgTeacherFee')?.value || 0);
    const mFee = Number(document.getElementById('cfgMatFee')?.value || 0);
    const att = Number(document.getElementById('cfgAttendees')?.value || 0);
    total = (tFee + (mFee * att)) * curConfigProgCount;
  } else if (type === 'type3') {
    const pFee = Number(document.getElementById('cfgPerPersonFee')?.value || 0);
    const att = Number(document.getElementById('cfgAttendees')?.value || 0);
    total = (pFee * att) * curConfigProgCount;
  }
  document.getElementById('predictedMonthlyCost').innerText = `${total.toLocaleString()} 원`;
}

// 📌 5-7. 프로그램 지출 단가 및 지급방식 설정 저장 (선택 연월 키로 독립 저장)
function savePaidCostModal() {
  const payMethod = document.querySelector('input[name="payMethod"]:checked')?.value || '계좌이체';
  const type = document.querySelector('input[name="costType"]:checked')?.value || 'type1';

  const newConfig = {
    payMethod,
    type,
    teacherFee: Number(document.getElementById('cfgTeacherFee')?.value || 0),
    matFee: Number(document.getElementById('cfgMatFee')?.value || 0),
    perPersonFee: Number(document.getElementById('cfgPerPersonFee')?.value || 0),
    attendees: Number(document.getElementById('cfgAttendees')?.value || 0)
  };
  
  // 📌 현재 연/월(costYear, costMonth) 전용 키로 단가 데이터 저장
  setPaidProgramConfigForMonth(curConfigProgName, costYear, costMonth, newConfig);
  
  saveAll();
  closePaidCostModal();
  renderCostSection();
}

// 📌 5-8. 기타 지출 신규 등록 팝업 실행 (현재 비용관리 선택월 1일 날짜 자동 매핑)
function openAddExtraCostModal() {
  const item = prompt('지출 항목명을 입력하세요');
  if (!item) return;
  const price = Number(prompt('단가를 입력하세요', '20000'));
  if (!price) return;
  const qty = Number(prompt('수량을 입력하세요', '1')) || 1;

  const dateStr = `${costYear}-${String(costMonth).padStart(2, '0')}-01`;

  extraCosts.push({ 
    id: `c_${Date.now()}`, 
    date: dateStr, 
    item, 
    price, 
    qty 
  });
  
  saveAll();
  renderCostSection();
}

let editingExtraCostId = null;

// 📌 5-9. 기타 지출 항목 수정 모달창 열기
function openEditExtraCostModal(id) {
  editingExtraCostId = id;
  const c = extraCosts.find(x => x.id === id);
  if (!c) return;

  document.getElementById('editExtraItem').value = c.item || '';
  document.getElementById('editExtraPrice').value = c.price || 0;
  document.getElementById('editExtraQty').value = c.qty || 1;

  document.getElementById('editExtraCostModal').classList.remove('hidden');
}

// 📌 5-10. 기타 지출 수정 모달창 닫기
function closeEditExtraCostModal() {
  document.getElementById('editExtraCostModal').classList.add('hidden');
}

// 📌 5-11. 수정된 기타 지출 항목 정보 저장
function saveEditExtraCostModal() {
  if (!editingExtraCostId) return;
  const c = extraCosts.find(x => x.id === editingExtraCostId);
  if (!c) return;

  const item = document.getElementById('editExtraItem').value.trim();
  const price = Number(document.getElementById('editExtraPrice').value || 0);
  const qty = Number(document.getElementById('editExtraQty').value || 1);

  if (!item) return alert('항목명을 입력하세요.');

  c.item = item;
  c.price = price;
  c.qty = qty;
  
  if (!c.date) {
    c.date = `${costYear}-${String(costMonth).padStart(2, '0')}-01`;
  }

  saveAll();
  closeEditExtraCostModal();
  renderCostSection();
}

// 📌 5-12. 기타 지출 항목 삭제 처리
function deleteExtraCostFromModal() {
  if (!editingExtraCostId) return;
  if (confirm('해당 지출 내역을 삭제하시겠습니까?')) {
    extraCosts = extraCosts.filter(c => c.id !== editingExtraCostId);
    saveAll();
    closeEditExtraCostModal();
    renderCostSection();
  }
}

// =========================================================================
// [6번 모듈] 이용자별 개별 주간 일정 모달 (Individual User Schedule)
// =========================================================================

// 📌 6-1. 특정 이용자별 개별 주간 일정 조회 모달창 열기
function openUserScheduleModal() {
  const weekInfo = getWeekInfo(currentWeekOffset);
  const currentYM = weekInfo.dayFullDates[currentDayIdx].substring(0, 7);
  const select = document.getElementById('scheduleUserSelect');
  select.innerHTML = users.map(u => `<option value="${u.name}">${u.name} (${getUserRatioText(u.name, currentYM)})</option>`).join('');
  renderIndividualSchedule();
  document.getElementById('userScheduleModal').classList.remove('hidden');
}

// 📌 6-2. 이용자별 개별 일정 조회 모달창 닫기
function closeUserScheduleModal() { document.getElementById('userScheduleModal').classList.add('hidden'); }

// 📌 6-3. 선택된 이용자의 주간(월~금) 프로그램 참여 일정 추출 및 렌더링 (주차 연월 매칭 적용)
function renderIndividualSchedule() {
  const userName = document.getElementById('scheduleUserSelect').value;
  const container = document.getElementById('userWeeklyScheduleContent');
  let html = '';
  const weekInfo = getWeekInfo(currentWeekOffset);

  DAY_NAMES.forEach((dName, dayIdx) => {
    const dayData = weeklySchedules[currentWeekOffset][dayIdx];
    const currentDateStr = weekInfo.dayFullDates[dayIdx];
    const currentYM = currentDateStr.substring(0, 7);
    
    if (dayData.isOffDay) {
      html += `
        <div class="bg-rose-50 p-3 rounded-xl border border-rose-200">
          <h4 class="text-xs sm:text-sm font-black text-rose-600">${dName}요일 (${weekInfo.dayDates[dayIdx]}) - [센터 휴무일]</h4>
        </div>
      `;
      return;
    }

    html += `<div class="bg-slate-50 p-3 rounded-xl border border-slate-200">
      <h4 class="text-xs sm:text-sm font-black text-blue-600 mb-1.5">${dName}요일 (${weekInfo.dayDates[dayIdx]})</h4>`;
    dayData.slots.forEach((slot, sIdx) => {
      const group = slot.groups.find(g => {
        return (g.matchedStaffNames || []).some(sName => {
          const st = staff.find(x => x.name === sName);
          const uObj = users.find(x => x.name === userName);
          const matched = st ? getStaffMatchedUsersForMonth(st, currentYM) : [];
          return st && matched.includes(userName) && uObj && isUserAttendingSlot(uObj, dName, slot.key, currentDateStr);
        });
      });

      if (group) {
        html += `<div class="flex justify-between items-center text-xs sm:text-sm bg-white p-2.5 rounded-lg mb-1 border border-slate-100">
          <span><strong>${TIME_SLOTS[sIdx].name}:</strong> ${group.name} (그룹${group.id})</span>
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

// 📌 7-5. 이전 달의 매칭 정보를 현재 선택된 달로 복사
function copyPreviousMonthMatches() {
  let prevY = matchYear;
  let prevM = matchMonth - 1;
  if (prevM < 1) { prevM = 12; prevY -= 1; }
  const prevYMKey = `${prevY}-${String(prevM).padStart(2, '0')}`;
  const currentYMKey = `${matchYear}-${String(matchMonth).padStart(2, '0')}`;

  if (confirm(`'${prevYMKey}'의 매칭 정보를 '${currentYMKey}'으로 복사해 오시겠습니까?`)) {
    staff.forEach(s => {
      const prevMatches = getStaffMatchedUsersForMonth(s, prevYMKey);
      tempMonthlyMatchState[s.id] = [...prevMatches];
    });
    renderMonthlyMatchUI();
  }
}

// 📌 7-6. 월별 매칭 모달 UI 렌더링 (각 종사자별 이용인 칩 매칭)
function renderMonthlyMatchUI() {
  const currentYMKey = `${matchYear}-${String(matchMonth).padStart(2, '0')}`;
  document.getElementById('matchMonthTitle').innerText = `${matchYear}년 ${matchMonth}월 매칭`;
  const container = document.getElementById('monthlyMatchStaffContainer');

  if (staff.length === 0) {
    container.innerHTML = `<div class="p-6 text-center text-slate-400 font-bold">등록된 종사자가 없습니다.</div>`;
    return;
  }

  container.innerHTML = staff.map(s => {
    const assignedUsers = tempMonthlyMatchState[s.id] || [];
    const count = assignedUsers.length;

    let badgeClass = "bg-blue-100 text-blue-800";
    if (count === 1) badgeClass = "bg-rose-100 text-rose-800 font-black";
    else if (count === 2) badgeClass = "bg-blue-100 text-blue-800 font-bold";
    else if (count === 3) badgeClass = "bg-amber-100 text-amber-800 font-bold";
    else if (count === 0) badgeClass = "bg-slate-100 text-slate-500 font-medium";

    const userChipsHtml = users.map(u => {
      const isSel = assignedUsers.includes(u.name);
      return `
        <button onclick="toggleMonthlyMatchUser('${s.id}', '${u.name}')" class="px-2.5 py-1 rounded-full text-xs font-bold border transition-all ${isSel ? 'bg-blue-600 text-white border-blue-600 shadow-2xs' : 'bg-white text-slate-700 border-slate-200 hover:border-blue-300'}">
          ${isSel ? '✓ ' : ''}${u.name}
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
