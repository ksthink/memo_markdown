# 인증 메일 양식

Supabase 대시보드의 **Authentication → Emails → Templates**에 붙여 넣는 HTML입니다. 배포에는 포함되지 않습니다.

| 파일 | 템플릿 | 추천 제목 |
|---|---|---|
| `confirm-signup.html` | Confirm signup | `[memyo] 이메일 인증을 완료해 주세요` |
| `reset-password.html` | Reset Password | `[memyo] 비밀번호 재설정 안내` |

`{{ .ConfirmationURL }}`은 Supabase가 채워 넣는 값이라 그대로 둡니다.

닉네임(`{{ .Data.nickname }}`)은 넣지 않습니다. 남의 이메일로 가입하면서 닉네임에 피싱 문구를 적으면 그 문구가 정식 메일로 발송되기 때문입니다.
