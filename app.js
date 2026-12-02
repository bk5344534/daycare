// =========================================================================
// [1번 모듈] 환경 설정, 글로벌 데이터 상태 & 파이어베이스 동기화
// =========================================================================

// 1-1. Firebase 데이터베이스 접속 설정 정보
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
let isDataLoadedFromFirebase = false; // Firebase 데이터 최초 수신 여부 플래그

// 1-2. PIN 번호 및 관리자 암호 (초기 관리자 암호: 2356)
let systemPin = localStorage.getItem('center_pin_code') || '1234';
let adminPass = localStorage.getItem('center_admin_pass') || '2356';

// 1-3. 로컬 스토리지 데이터 우선 로드 (오프라인 캐시)
let users = JSON.parse(localStorage.getItem('center_users')) || [];
let staff = JSON.parse(localStorage.getItem('center_staff')) || [];
let vacationLogs = JSON.parse(localStorage.getItem('center_vacations')) || [];
let paidProgramConfigs = JSON.parse(localStorage.getItem('center_paid_configs')) || {};
let extraCosts = JSON.parse(localStorage.getItem('center_extra_costs')) || [];
let weeklySchedules = JSON.parse(localStorage.getItem('center_weekly_schedules')) || {};

// 1-4. Firebase 실시간 데이터 수신 및 새 디바이스 동기화 리스너
try {
  if (firebaseConfig.apiKey !== "YOUR_API_KEY") {
    firebase.initializeApp(firebaseConfig);
    firebaseDb = firebase.database();
    isFirebaseConnected = true;

    firebaseDb.ref('daycare_center_data').on('value', (snapshot) => {
      const data = snapshot.val();
      if (data) {
        // 서버에 데이터가 있으면 새 디바이스의 데이터 상태와 무관하게 전면 수신
        if (data.users) users = data.users;
        if (data.staff) staff = data.staff;
        if (data.vacationLogs) vacationLogs = data.vacationLogs;
        if (data.paidProgramConfigs) paidProgramConfigs = data.paidProgramConfigs;
        if (data.extraCosts) extraCosts = data.extraCosts;
        if (data.weeklySchedules) weeklySchedules = data.weeklySchedules;
        if (data.systemPin) systemPin = data.systemPin;
        if (data.adminPass) adminPass = data.adminPass;
        
        // 수신 데이터 로컬스토리지 백업 저장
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

// 1-5. PIN 입력 자동 검증
function checkPinAuto(e) { if (document.getElementById('pinInput').value.length === 4) verifyPin(); }

// 1-6. PIN 번호 검증 및 화면 잠금 해제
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

// 1-7. 앱 즉시 잠금
function lockApp() {
  document.getElementById('pinInput').value = '';
  document.getElementById('pinLockScreen').classList.remove('hidden');
  document.getElementById('appContent').classList.add('hidden');
}

// 1-8. PIN 변경 모달 열기
function openChangePinModal() {
  document.getElementById('adminPassInput').value = '';
  document.getElementById('newPinInput').value = '';
  document.getElementById('changePinModal').classList.remove('hidden');
}

// 1-9. PIN 변경 모달 닫기
function closeChangePinModal() { document.getElementById('changePinModal').classList.add('hidden'); }

// 1-10. 신규 PIN 번호 저장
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

// 1-11. 오늘 날짜 연산
const _now = new Date();
let calYear = _now.getFullYear(), calMonth = _now.getMonth() + 1;
let costYear = _now.getFullYear(), costMonth = _now.getMonth() + 1;

// 1-12. 주차 및 요일 탭 앵커 연산 (기준월요일: 2027-01-04)
const BASE_MONDAY = new Date(2027, 0, 4); 
const _todayDay = _now.getDay(); 
const _diffToMon = (_todayDay === 0 ? -6 : 1 - _todayDay);
const _thisMonday = new Date(_now.getFullYear(), _now.getMonth(), _now.getDate() + _diffToMon);
_thisMonday.setHours(0,0,0,0);
const _anchorMon = new Date(BASE_MONDAY);
_anchorMon.setHours(0,0,0,0);

let currentWeekOffset = Math.round((_thisMonday - _anchorMon) / (7 * 24 * 60 * 60 * 1000));
let currentDayIdx = (_todayDay >= 1 && _todayDay <= 5) ? (_todayDay - 1) : 0;

// 1-13. 타임슬롯 및 요일 상수 정의
const TIME_SLOTS = [
  { id: 'T1', name: '10:00 ~ 12:00 (오전 1교시)', key: '오전' },
  { id: 'T2', name: '13:00 ~ 15:00 (오후 2교시)', key: '오후1' },
  { id: 'T3', name: '15:00 ~ 17:00 (오후 3교시)', key: '오후2' }
];
const DAY_NAMES = ['월', '화', '수', '목', '금'];

// 1-14. DOM 로드 이벤트 & 전체 화면 초기 렌더링
window.addEventListener('DOMContentLoaded', () => {
  updateSyncBadgeUI();
  if (!isFirebaseConnected) {
    initScheduleForWeek(currentWeekOffset);
    renderAllScreens();
  }
});

// 1-15. 전체 화면 일괄 갱신 함수
function renderAllScreens() {
  renderUsersList();
  renderStaffList();
  renderVacationCalendar();
  renderProgramSchedule();
  renderCostSection();
  if (typeof selectDay === 'function') selectDay(currentDayIdx);
}

// 1-16. 파이어베이스 연동 상태 배지 UI 업데이트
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

// 1-17. 데이터 로컬 저장 및 파이어베이스 클라우드 동기화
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

// 1-18. 메인 네비게이션 탭 전환 (이용인 / 제공인력 / 프로그램 / 비용)
function switchMainTab(tabName) {
  document.querySelectorAll('.main-section').forEach(el => el.classList.add('hidden'));
  document.querySelectorAll('nav button').forEach(btn => btn.classList.remove('active-tab'));
  document.getElementById(`section-${tabName}`).classList.remove('hidden');
  document.getElementById(`mainTab-${tabName}`).classList.add('active-tab');
}

// =========================================================================
// [2번 모듈] 이용인 관리 (Users)
// =========================================================================

// 2-1. 이용인 담당 교사 매칭 수 기준 그룹 비율(집중, 2인그룹, 3인그룹) 자동 산출
function getUserRatioText(userName) {
  const assignedStaff = staff.find(s => (s.matchedUsers || []).includes(userName));
  if (!assignedStaff) return '미배정';
  const count = (assignedStaff.matchedUsers || []).length;
  if (count === 1) return '집중';
  if (count === 2) return '2인그룹';
  if (count === 3) return '3인그룹';
  return `${count}인그룹`;
}

// 2-2. 이용인 필터 설정 (이용중만 보기 / 전체 보기)
function setUserFilter(filter) {
  userFilter = filter;
  document.getElementById('btnFilterActive').className = filter === 'active' ? 'px-3 py-1.5 rounded-lg bg-white shadow-sm text-indigo-700 font-bold' : 'px-3 py-1.5 rounded-lg text-slate-500 hover:text-slate-800 font-bold';
  document.getElementById('btnFilterAll').className = filter === 'all' ? 'px-3 py-1.5 rounded-lg bg-white shadow-sm text-indigo-700 font-bold' : 'px-3 py-1.5 rounded-lg text-slate-500 hover:text-slate-800 font-bold';
  renderUsersList();
}

// 2-3. 이용인 목록 카드 그리드 렌더링
function renderUsersList() {
  const grid = document.getElementById('usersListGrid');
  const query = (document.getElementById('userSearchInput')?.value || '').toLowerCase();
  
  const activeList = users.filter(u => u.status === '이용중');
  document.getElementById('userTotalCount').innerText = users.length;
  document.getElementById('userActiveCount').innerText = activeList.length;

  let filtered = userFilter === 'active' ? activeList : users;
  if (query) {
    filtered = filtered.filter(u => 
      u.name.toLowerCase().includes(query) || 
      getUserRatioText(u.name).includes(query) ||
      (u.birth || '').includes(query)
    );
  }

  if (filtered.length === 0) {
    grid.innerHTML = `<div class="col-span-full p-8 text-center bg-white rounded-2xl border border-slate-200 text-slate-400 font-bold">등록된 이용인 정보가 없습니다. 우측 상단 [+ 이용인 신규 등록]을 통해 추가하세요.</div>`;
    return;
  }

  grid.innerHTML = filtered.map(u => {
    const staffAssigned = staff.find(s => (s.matchedUsers || []).includes(u.name))?.name || '미매칭';
    const autoRatio = getUserRatioText(u.name);
    let hoursDesc = u.hoursType;
    if (u.hoursType === '기타') hoursDesc = '기타(맞춤)';
    
    let badgeClass = "bg-indigo-100 text-indigo-800 font-bold";
    if (autoRatio === '집중') badgeClass = "bg-rose-100 text-rose-800 font-black";
    else if (autoRatio === '2인그룹') badgeClass = "bg-indigo-100 text-indigo-800 font-bold";
    else if (autoRatio === '3인그룹') badgeClass = "bg-amber-100 text-amber-800 font-bold";
    else if (autoRatio === '미배정') badgeClass = "bg-slate-100 text-slate-500 font-medium";

    return `
      <div class="bg-white rounded-xl p-3.5 border border-slate-200 shadow-sm space-y-1 relative">
        <div class="flex justify-between items-center">
          <h4 class="font-black text-sm text-slate-900">${u.name} <span class="text-[11px] text-slate-400 font-normal">${u.birth ? `(${u.birth})` : ''}</span></h4>
          <span class="${badgeClass} text-xs px-2 py-0.5 rounded">${autoRatio}</span>
        </div>
        <p class="text-xs text-slate-600"><i class="fa-regular fa-calendar-check text-indigo-500"></i> 시작일: <strong class="text-slate-800">${u.startDate || '미지정'}</strong> (${u.status})</p>
        <p class="text-xs text-slate-600"><i class="fa-regular fa-clock text-indigo-500"></i> 시간: ${hoursDesc}</p>
        <p class="text-xs text-slate-600"><i class="fa-solid fa-car text-indigo-500"></i> 송영: ${u.transport || '미이용'}</p>
        <p class="text-xs text-slate-600"><i class="fa-solid fa-user-shield text-indigo-500"></i> 담당교사: <strong class="text-indigo-600 font-bold">${staffAssigned}</strong></p>
        <button onclick="editUser('${u.id}')" class="absolute right-3.5 bottom-3.5 px-2.5 py-1 border border-slate-200 text-slate-600 text-xs font-bold rounded bg-slate-50 hover:bg-slate-100">수정</button>
      </div>
    `;
  }).join('');
}

let editingUserId = null;

// 2-4. 이용인 등록/수정 모달 열기
function openUserModal(id = null) {
  editingUserId = id;
  const todayStr = new Date().toISOString().split('T')[0];
  const u = users.find(x => x.id === id) || { 
    name: '', 
    birth: '', 
    startDate: todayStr, 
    status: '이용중', 
    hoursType: '09~17', 
    transport: '이용', 
    customSchedule: {} 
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
  if (id) {
    deleteBtn.classList.remove('hidden');
  } else {
    deleteBtn.classList.add('hidden');
  }

  toggleCustomScheduleUI(u.customSchedule);
  document.getElementById('userModal').classList.remove('hidden');
}

// 2-5. 이용인 등록/수정 모달 닫기
function closeUserModal() { document.getElementById('userModal').classList.add('hidden'); }

// 2-6. 이용인 맞춤(기타) 시간대 설정 UI 토글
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
            <label class="flex items-center gap-1 cursor-pointer"><input type="checkbox" class="c_slot_${d} w-4 h-4 accent-indigo-600" value="오전" ${selectedSlot.includes('오전')?'checked':''}> 오전</label>
            <label class="flex items-center gap-1 cursor-pointer"><input type="checkbox" class="c_slot_${d} w-4 h-4 accent-indigo-600" value="오후1" ${selectedSlot.includes('오후1')?'checked':''}> 오후1</label>
            <label class="flex items-center gap-1 cursor-pointer"><input type="checkbox" class="c_slot_${d} w-4 h-4 accent-indigo-600" value="오후2" ${selectedSlot.includes('오후2')?'checked':''}> 오후2</label>
          </div>
        </div>
      `;
    }).join('');
  } else {
    box.classList.add('hidden');
  }
}

// 2-7. 날짜 문자열 자동 포맷팅 (YYYY-MM-DD)
function formatDateString(str) {
  if (!str) return '';
  const cleaned = str.replace(/[^0-9]/g, '');
  if (cleaned.length === 8) {
    return `${cleaned.slice(0, 4)}-${cleaned.slice(4, 6)}-${cleaned.slice(6, 8)}`;
  }
  return str;
}

// 2-8. 이용인 정보 저장 (신규 등록 및 기존 수정)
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

// 2-9. 이용인 정보 삭제 및 연관 매칭 자동 정제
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
    });

    saveAll();
    closeUserModal();
    renderUsersList();
    renderStaffList();
    renderProgramSchedule();
  }
}

// 2-10. 이용인 수정 핸들러
function editUser(id) { openUserModal(id); }

// =========================================================================
// [3번 모듈] 제공인력 & 연차/휴가 관리 (Staff & Vacation)
// =========================================================================

// 3-1. 입사일 기준 자동 연차 생성 및 만료일 산출 (근로기준법 기반)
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

// 3-2. 제공인력 목록 카드 그리드 렌더링
function renderStaffList() {
  const grid = document.getElementById('staffListGrid');
  document.getElementById('staffTotalCount').innerText = staff.length;

  if (staff.length === 0) {
    grid.innerHTML = `<div class="col-span-full p-8 text-center bg-white rounded-2xl border border-slate-200 text-slate-400 font-bold">등록된 제공인력이 없습니다. 우측 상단 [+ 제공인력 신규 등록]을 클릭하세요.</div>`;
    return;
  }

  grid.innerHTML = staff.map(s => {
    const stats = calcLeaveStats(s.hireDate);
    const usedCount = vacationLogs.filter(v => v.staffName === s.name && v.type === '연차').length;
    const remain = stats.total - usedCount;

    return `
      <div class="bg-white rounded-xl p-3.5 border border-slate-200 shadow-sm space-y-2 relative">
        <div class="flex justify-between items-center">
          <h4 class="font-black text-sm text-slate-900">${s.name}</h4>
          <button onclick="editStaff('${s.id}')" class="px-2.5 py-1 border border-slate-200 text-slate-600 text-xs font-bold rounded hover:bg-slate-50">수정</button>
        </div>
        <p class="text-xs text-slate-600"><i class="fa-solid fa-phone text-indigo-500"></i> ${s.phone}</p>
        <p class="text-xs text-slate-600"><i class="fa-regular fa-calendar text-indigo-500"></i> 입사: ${s.hireDate || '미설정'}</p>
        <p class="text-xs text-slate-600"><i class="fa-solid fa-users text-indigo-500"></i> 담당 이용인: <span class="font-bold text-slate-800">${(s.matchedUsers||[]).join(', ') || '없음'}</span></p>
        
        <div class="p-2.5 bg-emerald-50/70 border border-emerald-100 rounded-lg text-xs">
          <div class="flex justify-between font-bold text-emerald-900">
            <span>총 ${stats.total}일 | 사용 ${usedCount}일</span>
            <span class="${remain < 0 ? 'text-rose-600 font-black' : 'text-emerald-700'}">잔여 ${remain}일</span>
          </div>
          <span class="text-[11px] text-slate-500 block mt-0.5">기한: ${stats.expire} 까지</span>
        </div>

        <div class="flex gap-1.5 pt-1">
          <button onclick="openVacationModal('${s.name}')" class="flex-1 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-lg shadow-sm">+ 휴가 등록</button>
          <button onclick="openVacationHistoryModal('${s.name}')" class="flex-1 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-lg border border-slate-200">📋 사용 내역</button>
        </div>
      </div>
    `;
  }).join('');
}

let editingStaffId = null;
let tempStaffMatchedUsers = [];

// 3-3. 제공인력 등록/수정 모달 열기
function openStaffModal(id = null) {
  editingStaffId = id;
  const s = staff.find(x => x.id === id) || { name: '', phone: '', hireDate: '2025-03-01', matchedUsers: [] };
  document.getElementById('staffModalTitle').innerText = id ? '종사자 정보 수정' : '종사자 신규 등록';
  document.getElementById('sName').value = s.name;
  document.getElementById('sPhone').value = s.phone;
  document.getElementById('sHireDate').value = s.hireDate;
  tempStaffMatchedUsers = [...(s.matchedUsers || [])];

  const deleteBtn = document.getElementById('btnDeleteStaff');
  if (id) {
    deleteBtn.classList.remove('hidden');
  } else {
    deleteBtn.classList.add('hidden');
  }

  renderStaffUserChips();
  document.getElementById('staffModal').classList.remove('hidden');
}

// 3-4. 제공인력 모달 닫기
function closeStaffModal() { document.getElementById('staffModal').classList.add('hidden'); }

// 3-5. 담당 이용인 매칭 선택 칩버튼 렌더링
function renderStaffUserChips() {
  const container = document.getElementById('staffUserMatchContainer');
  container.innerHTML = users.map(u => {
    const sel = tempStaffMatchedUsers.includes(u.name);
    return `<button onclick="toggleStaffUserMatch('${u.name}')" class="px-2.5 py-1 rounded-full text-xs font-bold border ${sel ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-slate-700 border-slate-200'}">${sel ? '✓ ' : ''}${u.name}</button>`;
  }).join('');
}

// 3-6. 담당 이용인 매칭선택 토글 (최대 3명 제약)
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

// 3-7. 제공인력 정보 저장
function saveStaffModal() {
  const name = document.getElementById('sName').value.trim();
  if (!name) return alert('이름을 입력하세요.');
  const phone = document.getElementById('sPhone').value;
  const hireDate = document.getElementById('sHireDate').value.trim();

  if (editingStaffId) {
    const target = staff.find(x => x.id === editingStaffId);
    Object.assign(target, { name, phone, hireDate, matchedUsers: tempStaffMatchedUsers });
  } else {
    staff.push({ id: `s_${Date.now()}`, name, phone, hireDate, matchedUsers: tempStaffMatchedUsers });
  }
  saveAll();
  closeStaffModal();
  renderStaffList();
  renderUsersList();
  renderProgramSchedule();
}

// 3-8. 제공인력 삭제 및 관련 기록 정제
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

// 3-9. 제공인력 수정 핸들러
function editStaff(id) { openStaffModal(id); }

let curVacStaffName = '';

// 3-10. 휴가 등록 모달 열기
function openVacationModal(sName) {
  curVacStaffName = sName;
  document.getElementById('vacTargetStaffName').innerText = `${sName} 선생님 휴가 등록`;
  document.getElementById('vacDate').value = '2027-01-15';
  document.getElementById('vacNote').value = '';
  document.getElementById('vacationRegisterModal').classList.remove('hidden');
}

// 3-11. 휴가 등록 모달 닫기
function closeVacationModal() { document.getElementById('vacationRegisterModal').classList.add('hidden'); }

// 3-12. 휴가 등록 저장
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

// 3-13. 휴가 사용 내역 모달 열기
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
      <td class="p-2"><span class="${v.type === '연차' ? 'bg-emerald-100 text-emerald-800' : 'bg-blue-100 text-blue-800'} px-1.5 py-0.5 rounded font-black text-xs">${v.type}</span></td>
      <td class="p-2 text-xs text-slate-500">${v.note || '-'}</td>
      <td class="p-2 text-center"><button onclick="cancelVacation('${v.id}')" class="text-rose-600 hover:text-rose-800 font-bold text-xs">취소</button></td>
    </tr>
  `).join('');

  document.getElementById('vacationHistoryModal').classList.remove('hidden');
}

// 3-14. 휴가 사용 내역 모달 닫기
function closeVacationHistoryModal() { document.getElementById('vacationHistoryModal').classList.add('hidden'); }

// 3-15. 휴가 내역 등록 취소
function cancelVacation(vId) {
  if (confirm('해당 휴가 등록을 취소하시겠습니까?')) {
    vacationLogs = vacationLogs.filter(v => v.id !== vId);
    saveAll();
    openVacationHistoryModal(curVacStaffName);
    renderStaffList();
    renderVacationCalendar();
  }
}

// 3-16. 월별 휴가 달력 월 이동 (-1, +1)
function changeCalMonth(dir) {
  calMonth += dir;
  if (calMonth < 1) { calMonth = 12; calYear -= 1; }
  if (calMonth > 12) { calMonth = 1; calYear += 1; }
  renderVacationCalendar();
}

// 3-17. 월별 제공인력 휴가 현황 달력 렌더링
function renderVacationCalendar() {
  document.getElementById('calMonthTitle').innerText = `${calYear}년 ${calMonth}월`;
  const container = document.getElementById('staffVacationCalendar');
  let html = ['일', '월', '화', '수', '목', '금', '토'].map(d => `<div class="font-bold text-slate-400 py-1 text-xs">${d}</div>`).join('');
  
  const daysInMonth = new Date(calYear, calMonth, 0).getDate();
  for (let day = 1; day <= daysInMonth; day++) {
    const dateStr = `${calYear}-${String(calMonth).padStart(2,'0')}-${String(day).padStart(2,'0')}`;
    const dayVacs = vacationLogs.filter(v => v.date === dateStr);
    
    html += `
      <div class="min-h-[48px] bg-white border border-slate-100 rounded-lg p-1 flex flex-col justify-between">
        <span class="font-black text-xs text-slate-400 text-left">${day}</span>
        <div class="space-y-0.5">
          ${dayVacs.map(v => `<span class="${v.type === '연차' ? 'bg-emerald-500 text-white' : 'bg-blue-500 text-white'} text-[10px] font-bold block rounded px-1 truncate">${v.staffName.slice(-2)}</span>`).join('')}
        </div>
      </div>
    `;
  }
  container.innerHTML = html;
}

// =========================================================================
// [4번 모듈] 주간 프로그램 관리 (Program Schedules)
// =========================================================================

// 4-1. 주차 및 요일별 일자 연산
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

// 4-2. 주간 일정 객체 안전 생성 (샘플 데이터 없이 빈 항목 생성)
function initScheduleForWeek(offset) {
  if (!weeklySchedules[offset]) {
    weeklySchedules[offset] = Array.from({length: 5}, (_, dayIdx) => ({
      slots: TIME_SLOTS.map((ts, slotIdx) => ({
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

// 4-3. 주차 조절 이동 (-1주, +1주)
function changeWeek(dir) {
  currentWeekOffset += dir;
  initScheduleForWeek(currentWeekOffset);
  renderProgramWeekHeader();
  renderProgramSchedule();
  renderCostSection();
}

// 4-4. 프로그램 주차 상단 헤더 텍스트 갱신
function renderProgramWeekHeader() {
  const info = getWeekInfo(currentWeekOffset);
  document.getElementById('currentWeekTitle').innerText = info.title;
  document.getElementById('currentWeekSub').innerText = info.sub;

  DAY_NAMES.forEach((dName, i) => {
    const tabBtn = document.getElementById(`dayTab-${i}`);
    if (tabBtn) {
      tabBtn.innerText = `${dName} (${info.dayDates[i]})`;
    }
  });
}

// 4-5. 요일 선택 탭 전환 (월~금)
function selectDay(idx) {
  currentDayIdx = idx;
  document.querySelectorAll('.day-tab').forEach((tab, i) => {
    tab.className = i === idx ? 'flex-1 min-w-[85px] py-2.5 text-center text-xs font-extrabold rounded-xl transition-all day-tab active-day' : 'flex-1 min-w-[85px] py-2.5 text-center text-xs font-extrabold rounded-xl transition-all day-tab';
  });
  renderProgramSchedule();
}

// 4-6. 특정 타임슬롯에 이용인의 실제 출석/참여 여부 계산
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

// 4-7. 주간 프로그램 메인 카드 렌더링 (인원수 표기, 장소 구분 배경색, 한줄 매칭 UI)
function renderProgramSchedule() {
  renderProgramWeekHeader();
  initScheduleForWeek(currentWeekOffset);
  const container = document.getElementById('programSlotsContainer');
  container.innerHTML = '';
  const dayName = DAY_NAMES[currentDayIdx];
  const weekInfo = getWeekInfo(currentWeekOffset);
  const currentDateStr = weekInfo.dayFullDates[currentDayIdx];
  const dayData = weeklySchedules[currentWeekOffset]?.[currentDayIdx];

  if (!dayData) return;

  TIME_SLOTS.forEach((slot, slotIdx) => {
    const slotData = dayData.slots[slotIdx];
    const slotEl = document.createElement('div');
    slotEl.className = "bg-white rounded-2xl p-4 border border-slate-200 shadow-sm space-y-3";

    let html = `<div class="text-sm font-black text-slate-800 flex items-center justify-between pb-2 border-b border-slate-100">
                  <span><i class="fa-regular fa-clock text-indigo-600"></i> ${slot.name}</span>
                </div>`;
    html += `<div class="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2 sm:gap-3">`;

    slotData.groups.forEach((group, gIdx) => {
      let totalUsers = 0;
      let totalStaff = (group.matchedStaffNames || []).length;
      let assignedGroupsHtml = '';

      (group.matchedStaffNames || []).forEach(sName => {
        const st = staff.find(x => x.name === sName);
        const rawUsers = st ? (st.matchedUsers || []) : [];
        const activeAttendingUsers = rawUsers.filter(uName => {
          const uObj = users.find(x => x.name === uName);
          return uObj ? isUserAttendingSlot(uObj, dayName, slot.key, currentDateStr) : false;
        });
        
        totalUsers += activeAttendingUsers.length;

        const userText = activeAttendingUsers.length > 0 ? activeAttendingUsers.join(', ') : '없음';
        assignedGroupsHtml += `
          <div class="text-xs bg-white/80 p-2 rounded-xl border border-slate-200/80 mb-1 flex items-center gap-1.5 shadow-2xs">
            <i class="fa-regular fa-square text-indigo-500 font-bold"></i>
            <div class="flex-1 truncate">
              <strong class="font-black text-slate-900">${userText}</strong> 
              <span class="text-slate-400 font-medium">/ ${sName}</span>
            </div>
          </div>
        `;
      });

      // 장소 구분 카드 배경색 (내부: 연한 회색, 외부: 연한 녹색, 협력: 연한 분홍색)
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

      const totalPeople = totalUsers + totalStaff;

      html += `
        <div class="${cardBgClass} border rounded-xl p-3 flex flex-col justify-between min-h-[190px] transition-all">
          <div>
            <div class="flex justify-between items-center mb-1.5 gap-1">
              <div class="flex items-center gap-1.5 flex-wrap">
                <span class="bg-indigo-600 text-white text-xs font-black px-1.5 py-0.5 rounded shadow-2xs">그룹 ${group.id}</span>
                <span class="text-[11px] font-black text-indigo-900 bg-indigo-100/80 px-2 py-0.5 rounded-full border border-indigo-200/50">
                  이용인 ${totalUsers} / 제공인력 ${totalStaff} (합계 ${totalPeople}명)
                </span>
              </div>
              <button onclick="openEditGroupModal(${slotIdx}, ${gIdx})" class="px-2 py-0.5 bg-white border border-slate-200 text-slate-700 text-xs font-bold rounded shadow-2xs hover:bg-slate-100 flex-shrink-0">수정</button>
            </div>

            <h4 class="font-black text-sm text-slate-900 mb-1 truncate">${group.name || '(프로그램명 미입력)'}</h4>
            <div class="flex items-center gap-1.5 mb-2.5">
              <span class="text-xs text-slate-600 font-bold truncate"><i class="fa-solid fa-location-dot text-rose-500"></i> ${group.loc || '장소미정'}</span>
              <span class="${locBadgeClass} text-[10px] font-extrabold px-1.5 py-0.2 rounded">${locType}</span>
            </div>
            
            <div>
              ${assignedGroupsHtml || '<span class="text-xs text-slate-400 font-bold block py-1">(배정 매칭그룹 없음)</span>'}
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

// 4-8. 그룹 프로그램 수정 모달 열기
function openEditGroupModal(slotIdx, gIdx) {
  editingSlotIdx = slotIdx;
  editingGroupIdx = gIdx;

  initScheduleForWeek(currentWeekOffset);
  const group = weeklySchedules[currentWeekOffset]?.[currentDayIdx]?.slots?.[slotIdx]?.groups?.[gIdx];

  if (!group) {
    alert("프로그램 정보를 찾을 수 없습니다.");
    return;
  }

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

// 4-9. 그룹 프로그램 수정 모달 닫기
function closeModal() { document.getElementById('editModal').classList.add('hidden'); }

// 4-10. 수정 모달 내 매칭그룹 목록 렌더링 (동일 타임 타 그룹 선택 건 중복 비활성화)
function renderModalMatchingGroups() {
  const container = document.getElementById('modalMatchingGroupsContainer');
  const dayName = DAY_NAMES[currentDayIdx];
  const slotKey = TIME_SLOTS[editingSlotIdx].key;
  const weekInfo = getWeekInfo(currentWeekOffset);
  const currentDateStr = weekInfo.dayFullDates[currentDayIdx];
  const currentSlotGroups = weeklySchedules[currentWeekOffset]?.[currentDayIdx]?.slots?.[editingSlotIdx]?.groups || [];

  // 동일 타임슬롯 타 그룹에서 이미 선택한 제공인력 수집
  const takenStaffByOtherGroups = new Set();
  currentSlotGroups.forEach((g, idx) => {
    if (idx !== editingGroupIdx) {
      (g.matchedStaffNames || []).forEach(sName => takenStaffByOtherGroups.add(sName));
    }
  });

  if (staff.length === 0) {
    container.innerHTML = `<div class="text-center py-4 text-xs font-bold text-slate-400">등록된 제공인력이 없습니다. [제공인력 관리] 메뉴에서 먼저 등록하세요.</div>`;
    return;
  }

  container.innerHTML = staff.map(s => {
    const isChecked = tempGroupStaffNames.includes(s.name);
    const isDisabled = takenStaffByOtherGroups.has(s.name);

    const attendingUsers = (s.matchedUsers || []).filter(uName => {
      const uObj = users.find(x => x.name === uName);
      return uObj && isUserAttendingSlot(uObj, dayName, slotKey, currentDateStr);
    });

    const usersText = attendingUsers.length > 0 ? attendingUsers.join(', ') : '없음';

    let itemBgClass = "bg-white border-slate-200 hover:border-indigo-300";
    let textStyle = "text-slate-900";
    if (isDisabled) {
      itemBgClass = "bg-slate-200/60 border-slate-300 opacity-60 cursor-not-allowed";
      textStyle = "text-slate-500 line-through";
    } else if (isChecked) {
      itemBgClass = "bg-indigo-50/70 border-indigo-300 shadow-2xs";
    }

    return `
      <label class="flex items-center gap-2.5 p-3 rounded-xl border ${itemBgClass} transition-all ${isDisabled ? '' : 'cursor-pointer'}">
        <input type="checkbox" onchange="toggleModalMatchingGroup('${s.name}')" ${isChecked ? 'checked' : ''} ${isDisabled ? 'disabled' : ''} class="w-4 h-4 accent-indigo-600">
        <div class="flex-1 flex items-center justify-between text-xs overflow-hidden">
          <div class="truncate">
            <strong class="font-black ${textStyle} text-xs sm:text-sm">${usersText}</strong>
            <span class="text-slate-500 font-bold"> / ${s.name}</span>
          </div>
          ${isDisabled ? '<span class="text-[11px] font-extrabold text-slate-500 bg-slate-300/80 px-2 py-0.5 rounded ml-2 flex-shrink-0">다른 그룹 선택됨</span>' : ''}
        </div>
      </label>
    `;
  }).join('');
}

// 4-11. 수정 모달 매칭그룹 선택 토글
function toggleModalMatchingGroup(sName) {
  tempGroupStaffNames = tempGroupStaffNames.includes(sName) ? tempGroupStaffNames.filter(n => n !== sName) : [...tempGroupStaffNames, sName];
  renderModalMatchingGroups();
}

// 4-12. 그룹 프로그램 수정 내역 안전 저장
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

// 4-13. 지난주 시간표 통째로 복사해오기
function copyPreviousWeek() {
  if (confirm('지난주 시간표를 그대로 복사해오시겠습니까?')) {
    initScheduleForWeek(currentWeekOffset - 1);
    weeklySchedules[currentWeekOffset] = JSON.parse(JSON.stringify(weeklySchedules[currentWeekOffset - 1]));
    saveAll();
    renderProgramSchedule();
    renderCostSection();
  }
}

// =========================================================================
// [5번 모듈] 비용 관리 & 기타 지출 (Cost & Expenses)
// =========================================================================

// 5-1. 지출 관리 월 이동 (-1월, +1월)
function changeCostMonth(dir) {
  costMonth += dir;
  if (costMonth < 1) { costMonth = 12; costYear -= 1; }
  if (costMonth > 12) { costMonth = 1; costYear += 1; }
  renderCostSection();
}

// 5-2. 비용 관리 전체 데이터 및 지출 예상액 렌더링
function renderCostSection() {
  document.getElementById('costMonthTitle').innerText = `${costYear}년 ${costMonth}월 지출 관리`;

  const paidProgCounts = {};
  Object.keys(weeklySchedules).forEach(wKey => {
    const week = weeklySchedules[wKey];
    week.forEach(day => {
      day.slots.forEach(slot => {
        slot.groups.forEach(g => {
          if (g.isPaid && g.name) {
            paidProgCounts[g.name] = (paidProgCounts[g.name] || 0) + 1;
          }
        });
      });
    });
  });

  const paidTbody = document.getElementById('paidProgCostTableBody');
  let paidTotalSum = 0;

  const progNames = Object.keys(paidProgCounts);
  if (progNames.length === 0) {
    paidTbody.innerHTML = `<tr><td colspan="6" class="p-4 text-center text-slate-400 font-bold">프로그램 관리에서 [☑ 비용발생] 체크된 프로그램이 없습니다.</td></tr>`;
  } else {
    paidTbody.innerHTML = progNames.map(pName => {
      const count = paidProgCounts[pName];
      const cfg = paidProgramConfigs[pName] || { type: 'type1', teacherFee: 50000, matFee: 5000, perPersonFee: 10000, attendees: 6 };
      let costTotal = 0;
      let typeDesc = '1. 강사비 정액형';
      let detailDesc = `회당 강사비 ${cfg.teacherFee.toLocaleString()}원`;

      if (cfg.type === 'type1') {
        costTotal = cfg.teacherFee * count;
      } else if (cfg.type === 'type2') {
        typeDesc = '2. 강사비+재료비형';
        detailDesc = `강사비 ${cfg.teacherFee.toLocaleString()}원 / 재료비 ${cfg.matFee.toLocaleString()}원 (${cfg.attendees}명)`;
        costTotal = (cfg.teacherFee + (cfg.matFee * cfg.attendees)) * count;
      } else if (cfg.type === 'type3') {
        typeDesc = '3. 인당 체험비형';
        detailDesc = `1인당 체험비 ${cfg.perPersonFee.toLocaleString()}원 (${cfg.attendees}명)`;
        costTotal = (cfg.perPersonFee * cfg.attendees) * count;
      }

      paidTotalSum += costTotal;

      return `
        <tr class="hover:bg-slate-50">
          <td class="p-3 font-bold text-slate-800">${pName}</td>
          <td class="p-3 font-extrabold text-indigo-600">${count} 회</td>
          <td class="p-3">${typeDesc}</td>
          <td class="p-3 text-slate-500">${detailDesc}</td>
          <td class="p-3 font-black text-rose-600">₩ ${costTotal.toLocaleString()}</td>
          <td class="p-3 text-center"><button onclick="openPaidCostModal('${pName}', ${count})" class="px-2.5 py-1 bg-amber-500 text-white font-bold rounded text-xs">설정</button></td>
        </tr>
      `;
    }).join('');
  }

  const extraTbody = document.getElementById('extraCostTableBody');
  let extraTotalSum = 0;
  extraTbody.innerHTML = extraCosts.map(c => {
    const sum = c.price * c.qty;
    extraTotalSum += sum;
    return `
      <tr class="hover:bg-slate-50">
        <td class="p-3 font-bold">${c.date}</td>
        <td class="p-3 text-slate-800">${c.item}</td>
        <td class="p-3">₩ ${c.price.toLocaleString()}</td>
        <td class="p-3">${c.qty}</td>
        <td class="p-3 font-black text-rose-600">₩ ${sum.toLocaleString()}</td>
        <td class="p-3 text-slate-500">${c.staff}</td>
        <td class="p-3 text-center"><button onclick="deleteExtraCost('${c.id}')" class="text-rose-600 font-bold">삭제</button></td>
      </tr>
    `;
  }).join('');

  document.getElementById('costTotalSum').innerText = `${(paidTotalSum + extraTotalSum).toLocaleString()} 원`;
}

let curConfigProgName = '', curConfigProgCount = 0;

// 5-3. 유료 프로그램 지출 단가 설정 모달 열기
function openPaidCostModal(pName, count) {
  curConfigProgName = pName;
  curConfigProgCount = count;
  document.getElementById('paidCostProgTitle').innerText = `${pName} 비용 설정`;
  document.getElementById('paidCostMonthCountMsg').innerText = `월 진행 횟수: ${count}회`;

  const cfg = paidProgramConfigs[pName] || { type: 'type1', teacherFee: 50000, matFee: 5000, perPersonFee: 10000, attendees: 6 };
  const radios = document.getElementsByName('costType');
  radios.forEach(r => r.checked = (r.value === cfg.type));

  renderCostInputs(cfg);
  document.getElementById('paidProgCostModal').classList.remove('hidden');
}

// 5-4. 유료 프로그램 비용 모달 닫기
function closePaidCostModal() { document.getElementById('paidProgCostModal').classList.add('hidden'); }

// 5-5. 정산 유형별 세부 단가 입력 필드 렌더링 (강사비, 재료비, 인당 체험비 등)
function renderCostInputs(cfgData = null) {
  const type = document.querySelector('input[name="costType"]:checked').value;
  const container = document.getElementById('costInputsContainer');

  const existing = cfgData || paidProgramConfigs[curConfigProgName] || { teacherFee: 50000, matFee: 5000, perPersonFee: 10000, attendees: 6 };

  if (type === 'type1') {
    container.innerHTML = `
      <div>
        <label class="block font-bold mb-1">회당 강사비 (원)</label>
        <input type="number" id="cfgTeacherFee" oninput="calcPredictedCost()" value="${existing.teacherFee || 50000}" class="w-full p-2 border rounded-xl outline-none font-bold">
      </div>
    `;
  } else if (type === 'type2') {
    container.innerHTML = `
      <div class="grid grid-cols-2 gap-2">
        <div>
          <label class="block font-bold mb-1">회당 강사비 (원)</label>
          <input type="number" id="cfgTeacherFee" oninput="calcPredictedCost()" value="${existing.teacherFee || 50000}" class="w-full p-2 border rounded-xl outline-none font-bold">
        </div>
        <div>
          <label class="block font-bold mb-1">1인당 재료비 (원)</label>
          <input type="number" id="cfgMatFee" oninput="calcPredictedCost()" value="${existing.matFee || 5000}" class="w-full p-2 border rounded-xl outline-none font-bold">
        </div>
      </div>
      <div>
        <label class="block font-bold mb-1">참석 인원 (명)</label>
        <input type="number" id="cfgAttendees" oninput="calcPredictedCost()" value="${existing.attendees || 6}" class="w-full p-2 border rounded-xl outline-none font-bold">
      </div>
    `;
  } else if (type === 'type3') {
    container.innerHTML = `
      <div class="grid grid-cols-2 gap-2">
        <div>
          <label class="block font-bold mb-1">1인당 체험비 (원)</label>
          <input type="number" id="cfgPerPersonFee" oninput="calcPredictedCost()" value="${existing.perPersonFee || 10000}" class="w-full p-2 border rounded-xl outline-none font-bold">
        </div>
        <div>
          <label class="block font-bold mb-1">참석 인원 (명)</label>
          <input type="number" id="cfgAttendees" oninput="calcPredictedCost()" value="${existing.attendees || 6}" class="w-full p-2 border rounded-xl outline-none font-bold">
        </div>
      </div>
    `;
  }
  calcPredictedCost();
}

// 5-6. 월간 예상 지출액 실시간 계산
function calcPredictedCost() {
  const type = document.querySelector('input[name="costType"]:checked').value;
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

// 5-7. 유료 프로그램 지출 설정 저장
function savePaidCostModal() {
  const type = document.querySelector('input[name="costType"]:checked').value;
  paidProgramConfigs[curConfigProgName] = {
    type,
    teacherFee: Number(document.getElementById('cfgTeacherFee')?.value || 0),
    matFee: Number(document.getElementById('cfgMatFee')?.value || 0),
    perPersonFee: Number(document.getElementById('cfgPerPersonFee')?.value || 0),
    attendees: Number(document.getElementById('cfgAttendees')?.value || 0)
  };
  saveAll();
  closePaidCostModal();
  renderCostSection();
}

// 5-8. 기타 지출 항목 신규 등록 (간식비, 세미나비 등)
function openAddExtraCostModal() {
  const item = prompt('지출 항목명을 입력하세요 (예: 간식비)');
  if (!item) return;
  const price = Number(prompt('단가를 입력하세요 (원)', '3000'));
  const qty = Number(prompt('수량/인원수를 입력하세요', '15'));
  const staffName = prompt('담당 종사자 이름을 입력하세요', staff[0]?.name || '담당자');

  extraCosts.push({ id: `c_${Date.now()}`, date: `01/15`, item, price, qty, staff: staffName });
  saveAll();
  renderCostSection();
}

// 5-9. 기타 지출 내역 삭제
function deleteExtraCost(id) {
  if (confirm('해당 지출 내역을 삭제하시겠습니까?')) {
    extraCosts = extraCosts.filter(c => c.id !== id);
    saveAll();
    renderCostSection();
  }
}

// =========================================================================
// [6번 모듈] 이용자별 개별 주간 일정 모달 (Individual User Schedule)
// =========================================================================

// 6-1. 이용자별 주간 일정 보기 모달 열기
function openUserScheduleModal() {
  const select = document.getElementById('scheduleUserSelect');
  select.innerHTML = users.map(u => `<option value="${u.name}">${u.name} (${getUserRatioText(u.name)})</option>`).join('');
  renderIndividualSchedule();
  document.getElementById('userScheduleModal').classList.remove('hidden');
}

// 6-2. 이용자별 주간 일정 모달 닫기
function closeUserScheduleModal() { document.getElementById('userScheduleModal').classList.add('hidden'); }

// 6-3. 선택된 이용자의 요일별/시간대별 참여 프로그램 및 담당 교사 렌더링
function renderIndividualSchedule() {
  const userName = document.getElementById('scheduleUserSelect').value;
  const container = document.getElementById('userWeeklyScheduleContent');
  let html = '';
  const weekInfo = getWeekInfo(currentWeekOffset);

  DAY_NAMES.forEach((dName, dayIdx) => {
    const dayData = weeklySchedules[currentWeekOffset][dayIdx];
    const currentDateStr = weekInfo.dayFullDates[dayIdx];
    html += `<div class="bg-slate-50 p-2.5 rounded-xl border border-slate-200">
      <h4 class="text-xs font-black text-indigo-600 mb-1.5">${dName}요일 (${weekInfo.dayDates[dayIdx]})</h4>`;
    dayData.slots.forEach((slot, sIdx) => {
      const group = slot.groups.find(g => {
        return (g.matchedStaffNames || []).some(sName => {
          const st = staff.find(x => x.name === sName);
          const uObj = users.find(x => x.name === userName);
          return st && st.matchedUsers.includes(userName) && uObj && isUserAttendingSlot(uObj, dName, slot.key, currentDateStr);
        });
      });

      if (group) {
        html += `<div class="flex justify-between items-center text-xs bg-white p-2 rounded-lg mb-1 border border-slate-100">
          <span><strong>${TIME_SLOTS[sIdx].name.split(' ')[0]}:</strong> ${group.name} (그룹${group.id})</span>
          <span class="text-slate-400 text-xs">${(group.matchedStaffNames||[]).join(', ')}</span>
        </div>`;
      }
    });
    html += `</div>`;
  });
  container.innerHTML = html;
}
