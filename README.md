# 🐱 memyo

> 브라우저에서 바로 쓰는 마크다운 메모장
> **제작자: 송죽동길냥이 (@ksthink)**

쓰는 대로 모양이 보이는 마크다운 편집기에, 저장·동기화·휴지통·충돌 해결까지 갖춘 개인 메모 앱입니다.
프레임워크와 앱 빌드 단계 없이 정적 파일만으로 동작하고, 저장과 로그인은 Supabase가 맡습니다.

- **정적 파일** — `index.html` + `styles.css` + 역할별 ES 모듈. 브라우저가 모듈을 직접 불러옴
- **서버 없음** — Supabase REST API(노트), Auth(로그인), Storage(이미지)
- **본인 노트만** — DB와 저장소의 권한 정책(RLS)이 사용자별로 막음
- **글을 잃지 않게** — 기기에 먼저 보관하고, 연결되면 저장하고, 겹치면 물어봄

---

## 목차

1. [기능](#기능)
2. [단축키](#단축키)
3. [저장과 동기화](#저장과-동기화)
4. [보안](#보안)
5. [프로젝트 구조](#프로젝트-구조)
6. [설치와 배포](#설치와-배포)
7. [편집기 번들 다시 만들기](#편집기-번들-다시-만들기)
8. [테스트](#테스트)
9. [브라우저 지원](#브라우저-지원)

---

## 기능

### 글쓰기

| 기능 | 설명 |
|---|---|
| 마크다운 편집 | 제목 1~6, 목록, 할 일 목록, 인용문, 코드 블록, 표, 이미지, 링크, 수식(KaTeX). 쓰는 대로 모양이 보임 |
| 슬래시 메뉴 | `/`를 치면 한글 메뉴로 블록 넣기. 한글을 조합하는 중에도 메뉴가 걸러짐 |
| 입력하면 바뀌는 문법 | `# `, `- `, `1. `, `[ ] `, `> `, ` ``` `, `**굵게**`, `*기울임*`, `~~취소선~~`, `---`, `[글자](https://주소)` |
| 이모지 | `:smile:` → 😄 (그림이 아닌 글자라 내보내도 그대로) |
| 링크 | 링크 위에 올리면 나오는 버튼으로 주소 복사·수정 |
| 번호 목록 모양 | 단계마다 `1.` → `가.` → `①`. 저장되는 마크다운은 그대로 `1.` |
| 이미지 | 붙여 넣기·끌어 놓기·올리기 (10MB까지). 크기 조절 손잡이 |
| 해시태그 | `#태그`를 강조하고, 사이드바 `#`에서 태그별로 모아 보기 |
| 목차 | 오른쪽에 제목으로 만든 목차. 누르면 그 위치로 이동 |
| 체크한 할 일 | 취소선과 흐린 색으로 표시 |
| 제목·인용문 Backspace | 맨 앞에서 누르면 바로 본문으로 바뀜 |
| 굵은 커서 | 잘 보이도록 4px 커서를 글과 함께 움직이게 표시 |

### 노트

| 기능 | 설명 |
|---|---|
| 자동 저장 | 입력을 멈추고 1초 뒤 저장. 상태바에 저장 상태 표시 |
| 검색·정렬 | 제목·내용 검색. 생성일순 / 제목순 (오름·내림) |
| 버전 기록 | 하단바 ↺ 버튼 → 기록을 누르면 편집기에 그때 내용이 보이고, 복구로 되돌림. 저장할 때 10분마다 남고 노트마다 최근 30개 |
| 휴지통 | 지운 노트는 휴지통으로. 되돌리기, 30일 뒤 자동 영구 삭제 |
| 내보내기 | 노트를 오른쪽 클릭 → `.md` 받기. 이미지가 있으면 이미지까지 담은 `.zip` |
| 시간 표시 | 한국 시간 기준, "방금 전 / N분 전" 같은 상대 시간 |

### 계정

| 기능 | 설명 |
|---|---|
| 가입·로그인 | 이메일 + 닉네임 + 비밀번호. 인증 메일의 링크를 누르고 계정을 확인하면 로그인 |
| 비밀번호 찾기 | 로그인 화면의 `비밀번호를 잊으셨나요?`에서 이메일을 입력하면 재설정 메일을 보냄. 재설정 메일의 링크로 새 비밀번호 설정 |
| 비밀번호 변경 | 현재 비밀번호를 확인한 뒤 변경하고, 다른 기기는 모두 로그아웃 |
| 자동 로그아웃 | 30분 동안 쓰지 않으면 로그아웃 (다른 탭에서 쓰는 중이면 유지). 앱을 닫아 둔 시간도 포함 |
| 다른 기기에서 끊김 | 앱으로 돌아오는 순간 로그인 화면으로. 쓰던 내용은 보관했다가 다시 로그인하면 저장 |

### 화면

| 기능 | 설명 |
|---|---|
| 다크 / 라이트 | 오른쪽 위 `D` / `W` 버튼. 선택은 기기마다 따로 기억 |
| 색상 | 라이트: 기본, Neobones, Iceberg, Dayfox, Kanagawa Lotus, Seoul256 / 다크: 기본, Everforest, Nightfox, Rosé Pine, Noctis Bordo, Miasma. 모드마다 하나씩 계정에 저장. 모든 테마를 WCAG 2.1 대비 기준(본문 AAA, 나머지 글자 AA)에 맞춤 |
| 설정 | 사이드바 아래 톱니바퀴를 누르면 노트 목록 자리에 설정 패널이 밀려 나옴. 메뉴: 폰트, 색상, 계정(비밀번호 변경) |
| 글꼴 | 모나스(기본), 물마루, 이야기, 다젤DS15, 나눔 스퀘어, 코퍼스 바탕, 리디바탕, 을유1945, 강원교육모두. 노트 제목과 본문에만 적용하고 메뉴·목록 등은 늘 모나스. 종류는 계정에 저장하고, 크기(기본 / 크게)는 기기마다 따로 기억 |
| 집중 모드 | 사이드바·제목·상태바를 숨기고 글자를 키움. `Esc`로 해제 |
| 도움말 | 상태바 `?` — 마크다운 문법과 단축키 (Windows / Mac 표기 선택) |
| 모바일 | 768px 이하에서 목록과 편집기를 바꿔 가며 보기 |

---

## 단축키

도움말(`?`)에서 Windows / Mac 표기를 골라 볼 수 있습니다. 처음에는 쓰는 기기에 맞춰 보여 줍니다.

| Windows | Mac | 동작 |
|---|---|---|
| `Ctrl+S` | `⌘S` | 바로 저장 |
| `Ctrl+B` / `Ctrl+I` / `Ctrl+E` | `⌘B` / `⌘I` / `⌘E` | 굵게 / 기울임 / 인라인 코드 |
| `Ctrl+Alt+X` | `⌘⌥X` | 취소선 |
| `Ctrl+Alt+0` | `⌘⌥0` | 본문 |
| `Ctrl+Alt+1` ~ `6` | `⌘⌥1` ~ `6` | 제목 1 ~ 6 |
| `Ctrl+Alt+7` / `8` | `⌘⌥7` / `8` | 번호 목록 / 글머리 기호 |
| `Ctrl+Shift+B` | `⌘⇧B` | 인용문 |
| `Ctrl+Alt+C` | `⌘⌥C` | 코드 블록 |
| `Tab` / `Shift+Tab` | `Tab` / `⇧Tab` | 목록 들여쓰기·내어쓰기, 표 다음·이전 칸 |
| `Ctrl+Z` / `Ctrl+Shift+Z` | `⌘Z` / `⌘⇧Z` | 되돌리기 / 다시 하기 |
| `Shift+Enter` | `⇧Enter` | 줄바꿈 |
| `Esc` | `Esc` | 집중 모드 해제 |

`Ctrl+N`(새 노트)도 동작하지만, 브라우저가 먼저 가로채는 경우가 많아 도움말에는 넣지 않았습니다.

---

## 저장과 동기화

### 저장 흐름

1. 입력하면 0.3초 안에 그 노트를 **기기에 보관**합니다 (localStorage `md_pending:<노트 id>`).
2. 입력을 멈추고 1초 뒤 **서버에 저장**합니다. 저장되면 기기 보관본을 지웁니다.
3. 저장에 실패하면(인터넷 끊김 등) 보관본을 남겨 두고 상태바에 "기기에 보관 중 · 연결되면 저장"을 표시합니다.
4. 다음 때에 **자동으로 다시 저장**합니다: 인터넷이 연결될 때 / 앱 화면으로 돌아올 때 / 실패 뒤 15초마다 / 다음에 앱을 열 때.
5. 탭을 닫거나 다른 앱으로 넘어갈 때도 바로 저장을 보냅니다.

노트를 여러 개 옮겨 다니며 고쳐도, 브라우저가 갑자기 꺼져도 보관본은 남습니다. 저장 못 한 노트가 있으면 로그아웃 전에 확인합니다.

### 충돌 처리

저장할 때 "내가 마지막으로 본 서버 수정 시각"을 함께 보내서, 그사이 다른 기기가 먼저 고쳤으면 덮어쓰지 않고 선택 창을 띄웁니다.

| 다른 기기에서 | 고를 수 있는 것 |
|---|---|
| 내용을 고쳤을 때 | 이 기기 것 / 다른 기기 것 / 둘 다 남기기(사본) |
| 휴지통으로 옮겼을 때 | 이 기기 것(꺼내서 저장) / 휴지통에 두기 / 둘 다 남기기 |
| 완전히 지웠을 때 | 이 기기 것(새 노트로) / 지운 채로 두기 |

`둘 다 남기기`는 다른 기기 것을 그대로 두고 이 기기 내용을 사본 노트로 저장합니다. 두 내용을 한 노트로 합치려면 사본을 보며 직접 옮기면 됩니다.

`이 기기 것`이나 `다른 기기 것`을 고르면 버린 쪽 내용을 [버전 기록](#버전-기록)에 남겨 두므로, 잘못 골라도 나중에 되살릴 수 있습니다.

### 버전 기록

하단바 오른쪽 `?` 옆의 ↺ 버튼을 누르면 오른쪽에 기록 목록이 열립니다 (모바일은 아래쪽 시트). 기록을 누르면 가운데 편집기에 그때 내용이 서식 그대로, 읽기 전용으로 보입니다. `이 버전으로 복구`를 누르면 그대로 되돌리고, 목록 맨 위 `지금 내용`(또는 Esc, 창 닫기)을 누르면 원래대로 돌아옵니다. 미리 보는 동안에도 저장은 지금 내용 기준으로 이어집니다.

| 언제 남나 | 설명 |
|---|---|
| 저장할 때 | 서버(`note_versions` 트리거)가 바뀌기 전 내용을 남김. 계속 고치는 중에는 10분에 한 번 |
| 충돌 창에서 고를 때 | 버린 쪽 내용 |
| 복구할 때 | 복구 직전 내용 (그래서 복구도 다시 되돌릴 수 있음) |

- 바뀐 게 없으면 남기지 않습니다 (제목·본문이 그대로이거나 바로 앞 기록과 같을 때, 빈 새 노트).
- 노트마다 최근 30개만 보관하고, 노트를 완전히 지우면 기록도 함께 지워집니다.
- 기록은 본인만 읽고 남길 수 있고 고치거나 지울 수 없습니다 (RLS).
- 기록에 남은 본문이 쓰는 이미지는 정리할 때 지우지 않습니다.

### 이미지

- 비공개 저장소 `note-images`의 `<사용자 id>/` 폴더에 올립니다.
- 본문에는 `note-image://경로`로 저장하고, 화면에 보일 때만 1시간짜리 서명 주소로 바꿉니다.
- 노트에서 지운 이미지는 일주일에 한 번 정리합니다 (올린 지 3일이 안 된 파일은 남김).

---

## 보안

- **Supabase Auth + RLS** — 비밀번호 확인은 Supabase가 하고, 앱은 비밀번호를 보관하지 않습니다. `notes` 테이블과 `note-images` 저장소 모두 본인 것만 읽고 쓸 수 있습니다.
- **공개 키만 사용** — `config.js`의 anon 키는 브라우저에 공개되는 키입니다. RLS를 건너뛰는 `service_role` 키는 클라이언트 파일에 절대 넣지 않습니다.
- **보안 헤더** — `vercel.json`에서 CSP, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`를 설정합니다.
- **세션** — 토큰은 localStorage `md_session`에 보관하고 만료 1분 전에 갱신합니다. 갱신이 거부되면(다른 기기에서 끊김) 로그아웃합니다.
- **메일 링크 로그인** — 링크의 토큰으로 바로 로그인하지 않고, 서버에서 확인한 이메일을 보여 주고 확인받습니다. 이미 로그인돼 있으면 링크의 계정으로 바꾸지 않습니다.
- **글꼴·색상 설정** — 계정의 사용자 정보(`user_metadata`의 `pref_font`, `pref_scheme_light`, `pref_scheme_dark`)에 저장합니다. 앱을 열 때와 돌아올 때 받아서 맞추고, 저장에 실패하면 기기에 남겨 두었다가 다시 보냅니다.
- **기기 보관본** — 서버에 아직 못 올린 글은 이 브라우저 저장소에 그대로 남습니다. 다른 계정이 로그인하면 남은 보관본은 열지 않고 지웁니다.

---

## 프로젝트 구조

```
├── index.html                 화면 마크업 (로그인, 사이드바, 편집기, 도움말, 충돌 창)
├── styles.css                 앱 스타일 (다크/라이트, 반응형)
├── color-schemes.css         색상 테마 10개 (terminalcolors.com에서 고른 색)
├── app.js                     화면 동작: 노트 목록, 편집기, 자동 저장·기기 보관, 충돌 처리,
│                              휴지통, 내보내기, 목차, 해시태그, 설정, 단축키
├── auth.js                    로그인·가입·로그아웃, 토큰 갱신, 비밀번호 변경·재설정
├── prefs.js                   글꼴·색상을 계정에 저장하고 기기끼리 맞춤
├── db.js                      노트 불러오기·만들기·저장·지우기, 저장 충돌 감지, 버전 기록
├── storage.js                 이미지 올리기, 서명 주소, 안 쓰는 이미지 정리, 내보내기용 수집
├── history.js                 버전 기록 창 (목록, 편집기 미리 보기, 복구)
├── conflict.js                충돌 창 문구 (기기 이름, 사본 제목, 차이 미리보기)
├── zip.js                     내보내기용 zip 만들기
├── list-marker.js             번호 목록 단계별 표시
├── login-anim.js              로그인 화면 문구·고양이 애니메이션
├── config.js                  Supabase 주소와 공개(anon) 키
├── milkdown-crepe.bundle.js   편집기 번들 (압축본)
├── milkdown-common.css        편집기 공통 테마 (Crepe 7.25 기본 테마에서 AI 기능 제외)
├── milkdown-frame-dark.css    편집기 색상 (다크/라이트)
├── fonts/                     KaTeX 수식 글꼴, 코퍼스 바탕 글꼴 CSS
├── 1.png 2.png 3.png          로그인 화면 고양이
├── setting.svg                설정 아이콘
├── metaphr.svg                로그인 화면 로고 (metaphr.dev에서 받음)
│
├── build-entry.js             편집기 번들 진입점 (배포 제외)
├── vendor/
│   ├── apply-ime-patch.mjs    npm 원본 번들에 패치 적용
│   └── milkdown-crepe.patched.js  패치된 번들 원본
├── schema.sql                 새 프로젝트용 DB 스키마 + RLS
├── storage-note-images.sql    이미지 저장소와 권한
├── note-versions.sql          버전 기록 테이블, 자동 기록 트리거, 권한
├── notes-trash.sql            기존 DB에 휴지통 칸 추가
├── migrate-to-supabase-auth.sql  예전 DB를 Supabase Auth 방식으로 옮기기
├── email-templates/           인증·재설정 메일 양식
├── tests/modules.test.mjs     단위 테스트
├── vercel.json                보안 헤더, main 자동 배포 끄기
├── .vercelignore              배포에서 뺄 파일
└── .github/workflows/deploy.yml  테스트 통과 시 Vercel 배포
```

### DB: `notes` 테이블

| 칸 | 형식 | 설명 |
|---|---|---|
| `id` | uuid | 기본 키 |
| `user_id` | uuid | 주인 (`auth.users`), 기본값 `auth.uid()` |
| `user_email` | text | 주인 이메일 (참고용) |
| `title` | text | 제목 |
| `content` | text | 마크다운 본문 (이미지는 `note-image://`) |
| `updated_at` | timestamptz | 마지막 수정 시각 (충돌 감지 기준) |
| `created_at` | timestamptz | 만든 시각 |
| `deleted_at` | timestamptz | 휴지통에 넣은 시각 (비어 있으면 일반 노트) |

### DB: `note_versions` 테이블

| 칸 | 형식 | 설명 |
|---|---|---|
| `id` | uuid | 기본 키 |
| `note_id` | uuid | 어느 노트의 기록인지 (노트를 지우면 함께 지워짐) |
| `user_id` | uuid | 주인, 기본값 `auth.uid()` |
| `title` | text | 그때 제목 |
| `content` | text | 그때 본문 |
| `created_at` | timestamptz | 남긴 시각 |

---

## 설치와 배포

### 1. Supabase 준비

1. Supabase 프로젝트를 만듭니다.
2. SQL Editor에서 `schema.sql`, `storage-note-images.sql`, `note-versions.sql`을 차례로 실행합니다.
   (예전 DB를 옮기는 경우에는 `migrate-to-supabase-auth.sql`, 휴지통 칸이 없으면 `notes-trash.sql`)
3. **Authentication → URL Configuration**에 배포 주소를 Site URL·Redirect URL로 넣습니다.
4. **Authentication → Emails → Templates**에 `email-templates/`의 양식을 붙여 넣습니다. 실제로 쓸 때는 커스텀 SMTP를 권장합니다.
   비밀번호 최소 길이(Minimum password length)는 8로 맞춥니다 (`auth.js`의 `MIN_PASSWORD`와 같게).
5. `config.js`에 프로젝트 주소와 anon 키를 넣고, `vercel.json` CSP의 `connect-src`도 같은 주소로 바꿉니다.

### 2. 로컬에서 실행

정적 파일이라 아무 웹 서버로 열면 됩니다 (ES 모듈이라 `file://`로는 열리지 않습니다).

```bash
python3 -m http.server 8765
```

브라우저에서 `http://localhost:8765`를 엽니다.

### 3. 배포

`main`에 올라오면 GitHub Actions(`deploy.yml`)가 테스트를 돌리고, 통과했을 때만 Vercel 프로덕션에 배포합니다.
Vercel의 main 자동 배포는 `vercel.json`에서 꺼 두었습니다. 저장소 Secret `VERCEL_TOKEN`이 필요합니다.

---

## 편집기 번들 다시 만들기

편집기는 [Milkdown Crepe](https://milkdown.dev/) 7.25(ProseMirror 기반)를 esbuild로 묶은 `milkdown-crepe.bundle.js`를 씁니다.
번들은 저장소에 들어 있으므로, 편집기를 바꾸지 않았다면 이 단계는 필요 없습니다.

```bash
npm install
```

Milkdown을 올렸거나 `build-entry.js`를 고쳤다면 원본을 새로 만들고 패치를 적용합니다:

```bash
npm run bundle:upstream
```

그다음 압축합니다:

```bash
npm run bundle
```

`vendor/apply-ime-patch.mjs`는 한글 조합 중에도 슬래시 메뉴를 걸러 보여 주고, 결과가 잠깐 0개여도 닫지 않게 고칩니다 (패치 3곳).

패치는 원본에서 기준 문자열을 정확히 한 번 찾아 바꾸고, 못 찾으면 실패합니다. Milkdown을 올린 뒤 실패하면 스크립트의 기준 문자열을 새 버전에 맞게 고칩니다.

`milkdown-common.css`는 `@milkdown/crepe/lib/theme/common/style.css`를 esbuild로 묶은 것입니다 (AI 기능 CSS 제외).

---

## 테스트

```bash
npm test
```

`auth.js`, `db.js`, `prefs.js`, `storage.js`, `conflict.js`, `zip.js`, `list-marker.js`와 편집기 번들 내보내기를 가짜 서버로 검사합니다. 네트워크에 접속하지 않습니다.
`main`에 올리면 배포 전에 자동으로 실행됩니다.

---

## 브라우저 지원

| 브라우저 | 최소 버전 |
|---|---|
| Chrome / Edge | 105+ |
| Firefox | 119+ |
| Safari | 17.2+ |

ES 모듈, CSS Custom Highlight API(해시태그 강조), `<dialog>`를 씁니다.

---

## 라이선스

저작권은 **송죽동길냥이 (ksthink@ksthink.com)** 에게 있습니다.

색상 테마는 [terminalcolors.com](https://terminalcolors.com/)에서 고른 터미널 테마의 색을 바탕으로 했습니다.
원작: [Neobones](https://github.com/zenbones-theme/zenbones.nvim)(zenbones-theme, MIT), [Iceberg](https://github.com/cocopon/iceberg.vim)(cocopon, MIT), [Dayfox / Nightfox](https://github.com/EdenEast/nightfox.nvim)(EdenEast, MIT), [Kanagawa Lotus](https://github.com/rebelot/kanagawa.nvim)(rebelot, MIT), [Seoul256](https://github.com/junegunn/seoul256.vim)(junegunn, MIT), [Everforest](https://github.com/sainnhe/everforest)(sainnhe, MIT), [Rosé Pine](https://github.com/rose-pine/neovim)(Rosé Pine, MIT), [Noctis Bordo](https://github.com/liviuschera/noctis)(Liviu Schera, MIT), [Miasma](https://github.com/xero/miasma.nvim)(xero, CC0).
