# Global Career Map (외국인 유학생 취업·진로 안내 웹)

**AMC 커리어맵**(`C:\dev\AMC_career_platform`)에서 실전 검증된 핵심 자산(7개국어 UI 구조, 라이트/다크 테마, 다중 필터·찜하기, 4대 포털 사원수·급여·URL 정제 파서, 무인자 자동화 래퍼, 피크 회피 GitHub Actions 스케줄, 주간 패치노트 체계)을 추출해 만든 **타전공 포함 외국인 유학생 전용 초기 프로젝트 뼈대**입니다.

## 주요 특징

- **타전공 포함 10대 직무군**: 제조·생산, 기계·자동차·설비, IT·SW, 무역·해외영업·통번역, 관광·호텔·외식, 물류·유통, 품질·검사, 설계·CAD, 사무·마케팅, 돌봄·서비스
- **유학생 특화 태그 자동 추출**: 비자(`E-7`, `E-7-4`, `F-2-R`, `D-10`, `F-2/4/5/6`, `비자 지원`, `외국인 가능`), 한국어(`TOPIK 3/4/5급↑`, `한국어 가능`), 정주 복리후생(`기숙사`, `통근버스`, `식사 제공`, `주5일`, `정규직`)
- **7개국어 지원**: 한국어 · English · Tiếng Việt · 中文 · 日本語 · Oʻzbekcha · Монгол (외부 쿠키·번역기 없음, 기기 내 저장)
- **무비용 정적 PWA**: 프레임워크 없는 바닐라 JS + `Firebase Hosting` + `GitHub Actions`
- **개인정보 미수집**: 모든 진단·찜하기 정보는 브라우저 `localStorage`(`gc-*`)에만 저장 + JSON 백업/복원 지원

## 디렉토리 구조

```text
global-career-map/
├─ .github/workflows/
│  ├─ collect-intl-jobs.yml         # 월·목 05:17 KST 공고 수집 (피크 지연 회피)
│  ├─ healthcheck-and-prune.yml     # 매일 05:23 KST 마감 공고 정리·점검
│  └─ firebase-hosting-deploy.yml   # main 푸시 시 배포 (프로젝트 설정 후 활성)
├─ app/
│  ├─ index.html                    # 4개 탭 단일 정적 웹앱 뼈대
│  ├─ manifest.webmanifest          # PWA 매니페스트
│  ├─ sw.js                         # JSON network-first 서비스워커
│  ├─ data.json                     # 정식 공고 스키마 (초기 items: [])
│  ├─ ops/runs.json                 # 자동 실행 이력
│  └─ data/
│     ├─ i18n.json                  # 7개국어 핵심 UI 사전
│     ├─ job_categories.json        # 타전공 포함 10대 직무군 정의
│     ├─ visa_routes.json           # D-2 → D-10 → E-7 / F-2-R / E-7-4 노선도
│     ├─ prep_guide.json            # 취업 준비 체크리스트 & 외국인 채용 사이트
│     └─ changelog.json             # 주간 패치노트
├─ scripts/
│  ├─ common.mjs                    # AMC 검증 파서 + 유학생 비자/TOPIK/직무 분류기
│  ├─ collect-intl-jobs.mjs         # 4대 포털 외국인·유학생 공고 수집기
│  ├─ healthcheck-and-prune.mjs     # 마감 공고 정리 + 기업규모 전파 + 라이브 점검
│  ├─ auto-sync-all.mjs             # 무인자 통합 자동화 래퍼
│  ├─ collect-weekly-changes.mjs    # 주간 패치노트 커밋 수집기
│  ├─ sync-changelog.mjs            # 주간 패치노트 검증·배포 래퍼
│  └─ notify-windows.mjs            # Windows 토스트 알림 유틸
├─ docs/
│  └─ 00_프로젝트_설계_및_AMC_재사용_정리.md
├─ AGENTS.md
├─ firebase.json
└─ package.json
```

## 빠른 시작

```powershell
# 1. 로컬 미리보기 (http://localhost:4173)
npm run dev

# 2. JSON 무결성 확인
npm run verify

# 3. 수집기 드라이런 (파일 수정 없이 4대 포털 파싱 확인)
npm run collect:dry

# 4. 실제 수집 (app/data.json, app/ops/runs.json 갱신)
npm run collect
```

## Firebase Hosting 연결 방법 (추후 배포 시)

1. Firebase 콘솔에서 새 프로젝트(예: `global-career-map`)를 생성합니다.
2. 루트에 `.firebaserc`를 생성하고 프로젝트 ID를 지정합니다.
3. GitHub 저장소 `Settings → Secrets and variables → Actions`에 `FIREBASE_SERVICE_ACCOUNT_GLOBAL_CAREER` 시크릿을 등록합니다.
4. `.github/workflows/firebase-hosting-deploy.yml`의 `projectId`를 실제 프로젝트 ID로 바꿉니다.
5. `app/data/visa_routes.json`의 인구감소지역(`F-2-R`) 및 지자체 추천 기준을 최신 공식 공고로 보강합니다.
