// =========================================================================
// 테스트모드 
// 자바스크립트 파일 2번~6번 , modals.html 파일은 동일한 파일이므로 원본 그대로 복사해서 사용하면됨.
// index.html 파일은 가장 아래부분만 수정

// =========================================================================






// =========================================================================
// [1번 모듈] 환경 설정, 글로벌 데이터 상태 & 파이어베이스 동기화 (Swiper.js 연동 반영) - 테스트/시뮬레이션 모드
// =========================================================================
// 💡 모듈 역할:
// 1. Firebase 데이터베이스 연동 및 데이터 실시간 저장/로드 (테스트 DB 전용)
// 2. LocalStorage 데이터 동기화 및 핀 번호/관리자 암호 보안 관리
// 3. 앱 전역 데이터 배열(users, staff, schedules 등) 초기 세팅
// 4. Swiper.js 슬라이드 연동, 화면 전환(Tab) 및 연동 배지 UI 업데이트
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

// 📌 Swiper.js 메인 전역 인스턴스
let mainSwiper = null;

// 📌 1-2. 시스템 PIN 및 관리자 암호 로컬스토리지 로드
let systemPin = localStorage.getItem('center_pin_code') || '1234';
let adminPass = localStorage.getItem('center_admin_pass') || '2356';

// 📌 1-3. 주요 핵심 전역 데이터 배열 및 객체 초기화 (paidProgramMasterList 추가)
let users = JSON.parse(localStorage.getItem('center_users')) || [];
let staff = JSON.parse(localStorage.getItem('center_staff')) || [];
let vacationLogs = JSON.parse(localStorage.getItem('center_vacations')) || [];
let paidProgramMasterList = JSON.parse(localStorage.getItem('center_paid_master')) || [];
let paidProgramConfigs = JSON.parse(localStorage.getItem('center_paid_configs')) || {};
let extraCosts = JSON.parse(localStorage.getItem('center_extra_costs')) || [];
let weeklySchedules = JSON.parse(localStorage.getItem('center_weekly_schedules')) || {};

// 📌 1-4. Firebase 실시간 데이터베이스 초기화 및 자동 리스너(on) 연결 (🧪 테스트 전용 노드로 변경)
try {
  if (firebaseConfig.apiKey !== "YOUR_API_KEY") {
    firebase.initializeApp(firebaseConfig);
    firebaseDb = firebase.database();
    isFirebaseConnected = true;

    // 💡 테스트 서버 전용 노드 "daycare_center_data_test" 로 변경
    firebaseDb.ref('daycare_center_data_test').on('value', (snapshot) => {
      const data = snapshot.val();
      if (data) {
        if (data.users) users = data.users;
        if (data.staff) staff = data.staff;
        if (data.vacationLogs) vacationLogs = data.vacationLogs;
        if (data.paidProgramMasterList) paidProgramMasterList = data.paidProgramMasterList;
        if (data.paidProgramConfigs) paidProgramConfigs = data.paidProgramConfigs;
        if (data.extraCosts) extraCosts = data.extraCosts;
        if (data.weeklySchedules) weeklySchedules = data.weeklySchedules;
        if (data.systemPin) systemPin = data.systemPin;
        if (data.adminPass) adminPass = data.adminPass;
        
        localStorage.setItem('center_users', JSON.stringify(users));
        localStorage.setItem('center_staff', JSON.stringify(staff));
        localStorage.setItem('center_vacations', JSON.stringify(vacationLogs));
        localStorage.setItem('center_paid_master', JSON.stringify(paidProgramMasterList));
        localStorage.setItem('center_paid_configs', JSON.stringify(paidProgramConfigs));
        localStorage.setItem('center_extra_costs', JSON.stringify(extraCosts));
        localStorage.setItem('center_weekly_schedules', JSON.stringify(weeklySchedules));
        localStorage.setItem('center_pin_code', systemPin);
        localStorage.setItem('center_admin_pass', adminPass);
      }

      isDataLoadedFromFirebase = true;
      updateSyncBadgeUI();
      
      // 💡 데이터 로드 완료 시 주차 계산 및 화면 렌더링
      if (typeof initScheduleForWeek === 'function') {
        initScheduleForWeek(currentWeekOffset);
      }
      renderAllScreens();

      // PIN 화면이 이미 열린 상태(해제된 상태)라면 Swiper 갱신
      const contentEl = document.getElementById('appContent');
      if (contentEl && !contentEl.classList.contains('hidden')) {
        if (mainSwiper) mainSwiper.update();
      }
    });
  }
} catch (err) {
  console.warn("Firebase Local Fallback Active", err);
}

// 📌 1-5. PIN 입력창 4자리 자동 감지 후 검증 실행
function checkPinAuto(e) { if (document.getElementById('pinInput').value.length === 4) verifyPin(); }

// 📌 1-6. 입력한 PIN 번호 일치 여부 검증 및 앱 잠금 해제 (안드로이드 생체 지문 등록 연동 추가)
function verifyPin() {
  const input = document.getElementById('pinInput').value;
  if (input === systemPin) {
    unlockWebPin();

    // 📌 전용 앱(WebView) 접속 시 1회 PIN 검증 성공 후 지문 미등록 상태면 지문 등록 팝업 트리거
    if (window.Android && typeof window.Android.registerBiometric === 'function') {
      try {
        if (typeof window.Android.isBiometricEnabled === 'function' && !window.Android.isBiometricEnabled()) {
          window.Android.registerBiometric();
        }
      } catch (err) {
        console.log("Biometric Bridge Error:", err);
      }
    }
  } else {
    document.getElementById('pinErrorMsg').classList.remove('hidden');
  }
}

// 📌 1-6-B. 외부(안드로이드 앱 지문인증 등)에서 PIN 잠금 즉시 해제 호출용 전역 함수 (수정 완료)
function unlockWebPin() {
  const lockEl = document.getElementById('pinLockScreen');
  const contentEl = document.getElementById('appContent');
  const errorEl = document.getElementById('pinErrorMsg');
  
  if (lockEl) lockEl.classList.add('hidden');
  if (contentEl) contentEl.classList.remove('hidden');
  if (errorEl) errorEl.classList.add('hidden');

  // 💡 [핵심 보정] 잠금 해제 시 화면이 드러나므로 DOM 재계산 및 화면 일괄 렌더링 강제 수행
  setTimeout(() => {
    initMainSwiper();
    if (mainSwiper) {
      mainSwiper.update();
    }
    renderAllScreens();
  }, 50);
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

// 📌 이용인 필터 상태: 'active'(이용중 기본), 'onLeave'(휴원), 'ended'(종료), 'all'(전체)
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

// 📌 Swiper 슬라이더 초기화 함수 (손가락 드래그 ↔ 상단 탭 버튼 완벽 연동)
function initMainSwiper() {
  if (typeof Swiper === 'undefined') return;

  const container = document.querySelector('.mainSwiper');
  if (!container) return;

  if (!mainSwiper) {
    mainSwiper = new Swiper('.mainSwiper', {
      initialSlide: 2, // 기본 시작 탭: 2번 슬라이드 (프로그램 탭)
      speed: 300,
      threshold: 10,
      touchAngle: 45,  // 세로 스크롤과 터치 간섭 방지
      on: {
        slideChange: function () {
          const tabNames = ['users', 'staff', 'program', 'cost'];
          const activeTabName = tabNames[this.activeIndex];
          
          const activeSlide = this.slides[this.activeIndex];
          if (activeSlide) {
            activeSlide.scrollTop = 0;
          }

          updateMainTabUIOnly(activeTabName);
        }
      }
    });
  } else {
    mainSwiper.update();
  }
}

// 📌 1-12. DOM 로드 완료 시 초기 화면 렌더링 및 Swiper 연동 호출
window.addEventListener('DOMContentLoaded', () => {
  updateSyncBadgeUI();
  if (!isFirebaseConnected) {
    if (typeof initScheduleForWeek === 'function') {
      initScheduleForWeek(currentWeekOffset);
    }
    renderAllScreens();
  }
});

// 📌 1-13. 애플리케이션 내 모든 탭 화면 일괄 렌더링
function renderAllScreens() {
  if (typeof renderUsersList === 'function') renderUsersList();
  if (typeof renderStaffList === 'function') renderStaffList();
  if (typeof renderVacationCalendar === 'function') renderVacationCalendar();
  if (typeof renderProgramSchedule === 'function') renderProgramSchedule();
  if (typeof renderCostSection === 'function') renderCostSection();
  if (typeof selectDay === 'function') selectDay(currentDayIdx);
}

// 📌 1-14. 상단 네트워크 배지 UI (🟢 연동 / 🟡 로컬) 업데이트
function updateSyncBadgeUI() {
  const badge = document.getElementById('syncBadge');
  const text = document.getElementById('syncBadgeText');
  if (!badge || !text) return;
  if (isFirebaseConnected) {
    badge.className = "bg-emerald-400 text-slate-900 text-xs font-extrabold px-2.5 py-0.5 rounded-full flex items-center gap-1 shadow-sm";
    text.innerText = "🟢 연동 (테스트)";
  } else {
    badge.className = "bg-amber-300 text-slate-900 text-xs font-extrabold px-2.5 py-0.5 rounded-full flex items-center gap-1 shadow-sm";
    text.innerText = "🟡 로컬";
  }
}

// 📌 1-15. 로컬스토리지 및 파이어베이스 데이터 전체 저장 (🧪 테스트 전용 노드로 변경)
function saveAll() {
  localStorage.setItem('center_users', JSON.stringify(users));
  localStorage.setItem('center_staff', JSON.stringify(staff));
  localStorage.setItem('center_vacations', JSON.stringify(vacationLogs));
  localStorage.setItem('center_paid_master', JSON.stringify(paidProgramMasterList));
  localStorage.setItem('center_paid_configs', JSON.stringify(paidProgramConfigs));
  localStorage.setItem('center_extra_costs', JSON.stringify(extraCosts));
  localStorage.setItem('center_weekly_schedules', JSON.stringify(weeklySchedules));
  localStorage.setItem('center_admin_pass', adminPass);

  if (firebaseDb) {
    firebaseDb.ref('daycare_center_data_test').set({
      users, 
      staff, 
      vacationLogs, 
      paidProgramMasterList,
      paidProgramConfigs, 
      extraCosts, 
      weeklySchedules, 
      systemPin, 
      adminPass,
      lastUpdated: Date.now()
    });
  }
}

// 📌 1-16. 메인 네비게이션 탭 전환 처리 (Swiper 슬라이드 및 파란 바탕/흰 글씨 동기화)
function switchMainTab(tabName) {
  const tabMap = { 'users': 0, 'staff': 1, 'program': 2, 'cost': 3 };
  const targetIndex = tabMap[tabName];

  if (mainSwiper && targetIndex !== undefined) {
    mainSwiper.slideTo(targetIndex);
    
    const targetSlide = mainSwiper.slides[targetIndex];
    if (targetSlide) {
      targetSlide.scrollTop = 0;
    }
  }

  updateMainTabUIOnly(tabName);
}

// 📌 [수정] 선택된 탭을 '파란 바탕 + 흰 글씨'로 강조하는 UI 갱신 헬퍼 함수
function updateMainTabUIOnly(tabName) {
  document.querySelectorAll('nav button').forEach(btn => {
    btn.className = "w-full md:w-auto px-1 md:px-5 py-2.5 sm:py-3 text-sm sm:text-lg font-bold rounded-xl transition-all text-slate-600 hover:text-blue-700 flex items-center justify-center gap-1.5 sm:gap-2 whitespace-nowrap";
  });

  const activeBtn = document.getElementById(`mainTab-${tabName}`);
  if (activeBtn) {
    activeBtn.className = "w-full md:w-auto px-1 md:px-5 py-2.5 sm:py-3 text-sm sm:text-lg font-black rounded-xl transition-all bg-blue-600 text-white shadow-md border border-blue-600 flex items-center justify-center gap-1.5 sm:gap-2 whitespace-nowrap";
  }
}

// 📌 1-17. 브라우저 confirm()을 대체하는 모달 헬퍼 함수
let confirmResolve = null;

function showCustomConfirm(message) {
  return new Promise((resolve) => {
    confirmResolve = resolve;
    document.getElementById('customConfirmMessage').innerText = message;
    document.getElementById('customConfirmModal').classList.remove('hidden');
  });
}

function closeCustomConfirm(result) {
  document.getElementById('customConfirmModal').classList.add('hidden');
  if (confirmResolve) {
    confirmResolve(result);
    confirmResolve = null;
  }
}

// 📌 1-18. 종사자 연차 수동 보정 설정 함수
function applyStaffLeaveAdjustments() {
  if (!staff || staff.length === 0) return;

  const adjustMap = {
    '이선희': -57, 
    '최효종': -57, 
    '박민지': -41, 
    '양은희': -26, 
    '김선희': -12, 
    '정현진': -11, 
    '문경원': -10  
  };

  staff.forEach(s => {
    if (adjustMap[s.name] !== undefined) {
      s.initialAdjustDays = adjustMap[s.name];
    }
  });
}

// 📌 이용인 모달 내 상태 변경 시 종료일 및 휴원 폼 동적 노출/숨김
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

// 초기 로드 시 1회 실행
applyStaffLeaveAdjustments();
