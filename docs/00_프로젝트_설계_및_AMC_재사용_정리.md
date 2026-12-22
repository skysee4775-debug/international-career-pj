# 프로젝트 설계 및 AMC 커리어맵 재사용 정리

## 1. AMC 커리어맵(`C:\dev\AMC_career_platform`)에서 추출한 자산

| 구분 | 원본 자산 | 재사용 방식 | 적용 위치 |
|---|---|---|---|
| **다국어 UI** | `app/index.html` `#hd-lang` 커스텀 드롭다운, `app/data/i18n.json` | 7개국어(`ko/en/vi/zh/ja/uz/mn`) 버튼형 드롭다운 구조 그대로 계승 (네이티브 `<select>` 깨짐 방지) | `app/index.html`, `app/data/i18n.json` |
| **테마·반응형** | 라이트/다크 CSS 토큰(`--bg --surface --ink --line --accent --t1/t2/t3`), 400px 1열, 버튼 ≥40px | 그대로 계승, `localStorage` 키 접두어만 `cm-` → `gc-`로 분리 | `app/index.html` |
| **사원수·급여·URL 정제 파서** | `scripts/amc-common.mjs` | `parsePayInfo`, `cleanSearchCompany`, `buildCleanSearchQuery`, `sanitizeSearchUrl`, 4대 포털 `emp_count` 추출·전파 함수 그대로 추출 | `scripts/common.mjs` |
| **자동화 안정화** | `scripts/auto-sync-all.mjs`, `collect-weekly-changes.mjs`, `sync-changelog.mjs` | 무인자(0-arg) 실행 패턴(권한 자동 거부 원천 차단) + `--autostash` 리베이스 + 피크 회피 cron | `scripts/*.mjs`, `.github/workflows/*.yml` |
| **배포 캐시 정책** | `firebase.json` | `data.json`, `changelog.json`, `i18n.json`, `ops/runs.json`, `sw.js` `no-cache` 헤더 그대로 계승 | `firebase.json` |
| **로컬 저장·접이식 UI** | 상태창 2단 카드, 다중 체크 필터, 접이식 실행 이력 | `localStorage` 백업/복원, 2단 진단 카드, 접이식 상세·비자 노선도 구조 계승 | `app/index.html` |

## 2. 유학생 전용으로 새로 설계·추가한 요소

1. **타전공 포함 10대 직무군 (`app/data/job_categories.json`)**
   - 자동차·기계뿐 아니라 IT·SW, 무역·해외영업·통번역, 관광·호텔·외식, 물류·유통, 제조·생산, 품질·검사, 설계·CAD, 사무·마케팅, 돌봄·서비스까지 폭넓게 수집·분류.
2. **비자·한국어·정주 복리후생 파서 (`scripts/common.mjs`)**
   - `extractVisaTags(text)`: `E-7`, `E-7-4`, `F-2-R`, `D-10`, `F-2`, `F-4`, `F-5`, `F-6`, `비자 지원`, `외국인 가능`
   - `extractKoreanReq(text)`: `TOPIK 3급↑`, `TOPIK 4급↑`, `TOPIK 5급↑`, `한국어 가능`, `외국어 우대`
   - `extractPerks(text)`: `기숙사`, `통근버스`, `식사 제공`, `주5일`, `정규직`
3. **비자·정주 노선도 (`app/data/visa_routes.json`)**
   - `D-2 → D-10 → E-7 / F-2-R / E-7-4` 경로별 개요·준비 체크리스트·공식 출처 링크(`hikorea.go.kr`, `work24.go.kr`).

## 3. 다음 단계 보강 로드맵

- **1단계 (공고 출처 확장)**: `K-WORK`(고용24 외국인 구인구직 API/페이지), 사람인·잡코리아 외국인 채용 전용관, 지자체 외국인 취업지원센터 공고 연동 검토.
- **2단계 (지도 연동)**: 카카오맵 JavaScript API 키 등록 시 기존 AMC `poOpenMap` 팝업·도로명 주소 복사·기준 좌표 거리 계산 이식.
- **3단계 (비자 요건 공식화)**: 최신 법무부 `E-7` 직종별 코드표, `F-2-R` 인구감소지역 시·군 목록 및 지자체별 추천 요건(소득·TOPIK) 공식 문서 확인 후 `visa_routes.json` 보강.
- **4단계 (다국어 번역 완비)**: `app/data/i18n.json`의 정형 직무/지역/복리후생 라벨과 `prep_guide.json`·`visa_routes.json` 본문 번역 확장(원문 공고 제목·주소는 한국어 유지).
- **5단계 (운영·알림)**: Firebase 프로젝트 생성 후 `FIREBASE_SERVICE_ACCOUNT_GLOBAL_CAREER` 등록 + Antigravity 자동화(`command(node scripts/auto-sync-all.mjs)`) 연결.
