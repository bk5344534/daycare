# 로컬 메인(루트) 파일들을 test/ 폴더로 복사하고 테스트 모드 설정을 자동 적용합니다.
# 사용법: .\sync_test.ps1

$ErrorActionPreference = "Stop"

$files = @(
  "1_config.js",
  "2_users.js",
  "3_staff.js",
  "4_program.js",
  "5_cost.js",
  "6_modals.js",
  "7_attendance.js",
  "8_reports.js",
  "9_observation.js",
  "index.html",
  "modals.html",
  "stamp.png"
)

if (-not (Test-Path "test")) {
  New-Item -ItemType Directory -Path "test" | Out-Null
}

foreach ($f in $files) {
  Copy-Item -Path $f -Destination (Join-Path "test" $f) -Force
}

$utf8NoBom = New-Object System.Text.UTF8Encoding($false)

# 1. test/1_config.js 테스트 전용 설정 적용
$configPath = Join-Path (Get-Location) "test\1_config.js"
$configText = [System.IO.File]::ReadAllText($configPath, $utf8NoBom)

$configReplacements = @(
  @{
    From = "firebaseDb.ref('daycare_center_data').on('value'"
    To   = "firebaseDb.ref('daycare_center_data_test').on('value'"
  },
  @{
    From = 'text.innerText = "🟢 연동";'
    To   = 'text.innerText = "🟢 연동 (테스트)";'
  },
  @{
    From = "firebaseDb.ref('daycare_center_data').set({"
    To   = "firebaseDb.ref('daycare_center_data_test').set({"
  }
)

foreach ($r in $configReplacements) {
  if (-not $configText.Contains($r.From)) {
    throw "test/1_config.js 에서 치환할 문자열을 찾지 못했습니다: $($r.From)"
  }
  $configText = $configText.Replace($r.From, $r.To)
}
[System.IO.File]::WriteAllText($configPath, $configText, $utf8NoBom)

# 2. test/index.html 테스트 전용 설정 적용
$indexPath = Join-Path (Get-Location) "test\index.html"
$indexText = [System.IO.File]::ReadAllText($indexPath, $utf8NoBom)

$titleFrom = "<title>주간활동운영시스템</title>"
$titleTo   = "<title>주간활동운영시스템(테스트)</title>"
if (-not $indexText.Contains($titleFrom)) {
  throw "test/index.html 에서 치환할 title을 찾지 못했습니다."
}
$indexText = $indexText.Replace($titleFrom, $titleTo)

$themeFrom = '<meta name="theme-color" content="#34d399">'
$themeTo   = '<meta name="theme-color" content="#d97706">'
if ($indexText.Contains($themeFrom)) {
  $indexText = $indexText.Replace($themeFrom, $themeTo)
}

$badgePattern = '<span id="syncBadge"[^>]*>\s*<span id="syncBadgeText">.*?</span>\s*</span>'
$badgeReplace = '<span class="bg-amber-400 text-slate-900 text-[10px] sm:text-xs font-extrabold px-2 py-0.5 rounded-full flex items-center gap-1">' + "`r`n" +
                '                  <span>🧪 시뮬레이션 모드</span>' + "`r`n" +
                '                </span>'
if (-not [System.Text.RegularExpressions.Regex]::IsMatch($indexText, $badgePattern)) {
  throw "test/index.html 에서 치환할 syncBadge를 찾지 못했습니다."
}
$indexText = [System.Text.RegularExpressions.Regex]::Replace($indexText, $badgePattern, $badgeReplace, 1)

[System.IO.File]::WriteAllText($indexPath, $indexText, $utf8NoBom)

Write-Host "✅ test/ 동기화 및 테스트 모드 설정 적용 완료!" -ForegroundColor Green
