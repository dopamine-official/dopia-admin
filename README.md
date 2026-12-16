# dopia-admin

dopia 운영자용 관리자 화면. 서비스(`dopia-core`)와 따로 배포하며, `main`에 올라간 커밋이 곧 배포본임.

| 메뉴                                                | 데이터                                                                               |
| --------------------------------------------------- | ------------------------------------------------------------------------------------ |
| 성과, 비용, 장애 지표, 유저 트레이싱, 화면별 이탈률 | PostHog prod 프로젝트 질의 (`src/lib/metrics.ts`), GCP 비용은 BigQuery 결제 내보내기 |
| 유저 피드백                                         | PostHog 질의, 설정은 feature flag `exit_feedback`                                    |
| 모델 관리                                           | `dopia-core` 백엔드의 `/api/v1/admin/chat-models`                                    |

## 실행

```bash
npm install
npm run dev     # http://localhost:3000, 로그인 없이 열림
npm run check   # 린트, 포맷, 타입, 테스트
```

`npm run dev`는 로그인을 건너뛰고, 키가 없는 데이터는 `src/lib/preview.ts`의 예시 값으로 채움. 실제 값을 보려면 `.env.example`을 `.env.local`로 복사해 채움.

## 배포

Vercel 프로젝트의 환경 변수에 `.env.example`의 값을 모두 넣음. 구글 OAuth 클라이언트의 리디렉션 URI에 `<배포 주소>/api/auth/callback`을 등록함.

로그인은 `ADMIN_EMAILS`의 구글 계정만 통과하고 2시간 유지됨. 로그인하지 않은 요청에는 모든 API가 404로 응답함.
