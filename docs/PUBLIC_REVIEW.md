# Public 공개 전 로컬 점검 기록

이 문서는 4단계 점검 결과와 첫 커밋 대상을 기록한다. 사용자 승인에 따라 로컬 main 저장소를 초기화하고 아래 파일만 첫 커밋 대상으로 지정한다. 기존 후보 34개에 새 MIT LICENSE 1개를 더한 총 35개다. GitHub 원격 생성·푸시·Public 공개는 별도 확인 전까지 수행하지 않는다. npm 패키지 배포도 하지 않으며 package.json의 private=true는 유지한다. 이는 향후 GitHub Public 저장소 사용을 막는 설정이 아니다.

## 데이터·민감정보 점검

공개 후보 전체를 대상으로 기획·데이터·코드·테스트·문서·lockfile을 검토했다. 자체 작성한 노드와 문구는 가상 로그인·권한 관리·알림 도메인으로 한정하며 실제 사내 명칭·이슈·개인 식별자를 가져온 부분이 없다. README의 로컬 체크아웃 경로는 일반 예시 경로로 바꿨다.

로컬 텍스트 패턴 검사는 다음과 같이 재현한다. 외부 업로드나 네트워크 접근을 하지 않는다.

```powershell
npm run audit:public
```

검사는 공개 후보뿐 아니라 설치된 node_modules와 생성된 dist의 텍스트도 읽는다. 숨김 파일을 포함하며 바이너리와 심볼릭 링크는 별도 집계한다. .git 이력이 생긴 후의 과거 커밋 검사 도구는 아니다. 공개 후보에는 바이너리가 없다.

확인 결과:

- 공개 후보의 실제 사내 명칭·Jira 접속 URL·이메일·전화번호·웹훅·실제 자격증명 노출: 확인된 건 0건.
- 공개 후보의 토큰·비밀키·JWT·인증정보 포함 URL·비밀정보 대입 등 패턴 미해결 탐지: 0건.
- 데이터·정답 JSON의 URL·이메일·전화번호 유사 문자열: 0건. 기존 fixture 검증에서도 검사한다.
- 로컬 .env 계열 파일: 없음. .gitignore에는 node_modules/, dist/, .env*가 모두 포함된다.
- 공개 후보 URL은 SDK·스키마 문서, npm 레지스트리·후원 메타데이터, 거부 테스트용 가상 도메인뿐이다. URL 문자열 전체가 0건이라는 주장은 하지 않는다.

의존성 텍스트에서 탐지된 9개 파일은 직접 확인한 공개 문서/테스트 예제 및 파서 문자열이었다. 예를 들어 비밀번호 예시 문구, 예제 URL의 사용자 정보, 테스트용 JWT, 키 형식 검사 헤더다. 실제 비밀정보로 분류하지 않았으며 전부 node_modules 안에 있어 공개 후보에서 제외한다. 검사기는 해당 파일의 전체 SHA-256이 검토 당시와 같을 때만 예외로 인정한다. 의존성 내용이 바뀌면 재검토가 필요하다. 설치 의존성의 공개 저자 정보·라이선스까지 프로젝트 개인정보로 간주해 삭제하지 않는다.

패턴 검사만으로 임의의 비밀정보나 모든 개인정보의 부재를 증명할 수는 없다. 위 0건은 합성 데이터의 작성 출처 확인·공개 후보 검토·명시한 패턴 검사의 범위에서 확인한 결과다. 새 파일·데이터·의존성이 추가되면 다시 점검한다.

## 재현 확인

최종 로컬 `npm run check` 1회 실행 기준:

| 항목 | 결과 |
| --- | --- |
| tsc --noEmit | 통과 |
| fixture 검증 | JSON 6개, 36노드·48관계 통과 |
| 독립 검증기의 손상 데이터 거부 | 13개 통과 |
| 실제 MCP 정답 회귀 | 17/17 일치 |
| 전체 Node 테스트 | 47개 통과, 실패·취소·건너뜀 0개 |
| TypeScript 빌드 | 통과 |

`node scripts/demo.mjs`로 시연 4개의 실제 응답을 확인했고 그 요약을 DEMO.md에 반영했다. TC 시연의 PARTIAL/DEPTH_LIMIT도 그대로 기록했다. 응답 시간·메모리·실제 사내 프로젝트 정확도 수치는 측정·기재하지 않았다.

## 첫 커밋 대상 (기존 34개 + LICENSE = 35개)

```text
.gitignore
LICENSE
README.md
package.json
package-lock.json
tsconfig.json
docs/PRD.md
docs/ONTOLOGY.md
docs/MCP_TOOLS.md
docs/PROJECT_STRUCTURE.md
docs/DEMO.md
docs/DECISIONS.md
docs/PUBLIC_REVIEW.md
data/mock/knowledge.json
fixtures/README.md
fixtures/edge-cases.json
fixtures/expected/search_knowledge.json
fixtures/expected/analyze_impact.json
fixtures/expected/find_coverage_gaps.json
fixtures/expected/get_traceability.json
scripts/generate-fixtures.mjs
scripts/validate-fixtures.mjs
scripts/demo.mjs
scripts/audit-public.mjs
src/server.ts
src/ports/knowledge-store.ts
src/adapters/mock-json/mock-json-store.ts
src/application/knowledge-service.ts
src/domain/graph.ts
src/domain/errors.ts
src/tools/schemas.ts
src/tools/mcp-server.ts
tests/mcp.test.mjs
tests/boundaries.test.mjs
tests/no-network.mjs
```

제외 대상은 node_modules/, dist/, coverage/, *.log, .env*다. npm lockfile은 설치 재현을 위해 포함한다. 커밋 전에 실제 Git ignore 판정과 staged diff 및 위 35개와의 일치를 확인한다. 회사 이메일을 공개 이력에 의도치 않게 넣지 않도록 커밋 작성자 이메일도 확인한다.

## 커밋 메시지 초안

```text
feat: add read-only enterprise knowledge MCP portfolio MVP

- Implement four stdio tools with a replaceable KnowledgeStore adapter
- Add a synthetic graph with 36 nodes, 48 edges, and 17 golden cases
- Verify 47 tests, structured errors, bounded traversal, and read-only behavior
- Document four demos, design decisions, and public-release hygiene
```

사용자는 로컬 첫 커밋을 승인했다. 원격 생성·푸시·Public 공개는 아직 승인하지 않았으므로 수행하지 않는다.
