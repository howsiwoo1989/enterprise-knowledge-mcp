# enterprise-knowledge-mcp

문서 바로가기: [PRD](docs/PRD.md) · [Ontology](docs/ONTOLOGY.md) · [MCP Tools](docs/MCP_TOOLS.md) · [Decisions](docs/DECISIONS.md) · [Demo Guide](docs/DEMO.md) · [Structure](docs/PROJECT_STRUCTURE.md) · [Public Review](docs/PUBLIC_REVIEW.md)

## Live Demo (터미널 없이 브라우저 체험)

**https://ax-workhub-tau.vercel.app/knowledge-mcp**

`AX WorkHub`에 포함된 동일 합성 스냅샷(`synthetic-v2.0`, 36노드·48관계) 기반의 읽기 전용 미리보기다. 설치 없이 브라우저에서 검색·영향 범위 분석·누락/차단 탐지·근거 추적을 눌러 볼 수 있고, 사전 생성된 응답만 표시하므로 프로세스 실행·외부 LLM 호출·수정/삭제는 없다.

### 핵심 화면 미리보기

검색 (`search_knowledge`) — `로그인` 키워드로 Feature·Spec 연결 조회

![검색 결과 미리보기](docs/images/knowledge-mcp-search.png)

영향 범위 분석 (`analyze_impact`) — `SPEC-001`에서 연결된 노드 12개 조회

![영향 범위 분석 미리보기](docs/images/knowledge-mcp-impact.png)

누락·차단 탐지 (`find_coverage_gaps`) — 연결이 빠진 요구사항 3개와 차단 항목 3개

![누락·차단 탐지 미리보기](docs/images/knowledge-mcp-gaps.png)

---

IT 프로젝트 관리·QA 지식을 조회하는 TypeScript MCP Server 기술 PoC다. 완전 합성 노드 36개·관계 48개를 사용하며 기획서·요구사항·이슈·TC를 연결한다. 외부 LLM·Jira·Confluence·DB 연결 및 수정/삭제 Tool은 없다.

라이선스: [MIT](LICENSE).

## 설치와 실행

Node.js 22 이상이 필요하다. 의존성 버전은 package-lock.json에 고정되어 있다.

```powershell
npm ci
npm run build
npm start
```

서버는 stdio JSON-RPC 입력을 기다린다. 일반 HTTP 서버나 대화형 CLI가 아니며 정상 시작 메시지를 stdout에 출력하지 않는다. MCP 클라이언트 설정 예시는 다음과 같다. 경로는 자신의 체크아웃 위치로 바꾼다.

```json
{
  "mcpServers": {
    "enterprise-knowledge": {
      "command": "node",
      "args": ["C:/projects/enterprise-knowledge-mcp/dist/server.js"]
    }
  }
}
```

데이터 경로는 실행 파일 기준으로 고정되어 작업 디렉터리에 의존하지 않는다. Tool 입력으로 경로·URL·자격증명을 받을 수 없다.

## Tool 호출

| Tool | 입력 예시 | 결과 |
| --- | --- | --- |
| search_knowledge | `{"query":"잠금","types":["Requirement"]}` | 정규화된 부분 일치 검색·페이지 |
| analyze_impact | `{"nodeId":"SPEC-001","maxDepth":3}` | 다단계 영향 후보·최단 근거 경로·활성 차단 |
| find_coverage_gaps | `{"includeBlocked":true}` | Spec/Issue/TC 링크 누락, 활성 차단 항목·사유 |
| get_traceability | `{"nodeId":"TC-001","maxDepth":2,"includeEvidence":true}` | 양방향 근거 체인, 연결 Spec/Requirement 및 검증 포인트 |

차단 목록과 TC 작성용 추가 근거는 각각 includeBlocked/includeEvidence 옵션으로 활성화한다. 생략하면 2단계 정답 응답을 유지한다. 검증 포인트는 Requirement와 active TC의 description을 그대로 인용하며, TC 초안을 새로 생성하거나 테스트 실행 결과를 추정하지 않는다. 링크 자체의 부재와 조회 제한으로 생략된 근거도 구분한다.

## 자동 검증

```powershell
npm run check
```

위 명령은 `tsc --noEmit`, 오프라인 fixture 검증, 빌드, Node 테스트를 실행한다. 개별 실행은 `npm run typecheck`, `npm run validate:fixtures`, `npm test`, `npm run build`다. 4단계 로컬 재실행 결과는 다음과 같다.

| 항목 | 확인 결과 |
| --- | --- |
| 타입 검사 / 빌드 | 모두 통과 |
| 데이터 | 36노드·48관계, JSON 6개 검증 통과 |
| 기존 정답 회귀 | 실제 MCP stdio 호출 17/17 일치 |
| 전체 테스트 | 47개 통과, 실패·취소·건너뜀 0개 |
| 누락 판정 정확도 | 세 사유별 합성 정답 precision/recall 100% |

전체 테스트 47개에는 정답 회귀 17개와 구조화 오류 19개가 포함된다. 데이터 검증기의 손상 데이터 거부 검사 13개는 Node 테스트 47개와 별도다. 정확도는 이 합성 fixture에 한정하며 실제 프로젝트 정확도나 처리 속도 측정치는 주장하지 않는다.

- 실제 SDK Client→stdio Server 호출로 기존 정답 17개 전체를 깊은 동등 비교한다.
- 없는 ID, 잘못된 타입·depth·필터·페이지 크기·추가 속성을 구조화 오류로 검증한다.
- 순환 종료, 깊이 제한, 100노드 제한, 1MiB 응답 상한, 차단과 근거 확장을 검사한다.
- 메모리 어댑터 교체, 불변 스냅샷, 입력 데이터 무변경, 내부 예외 비노출을 검사한다.
- 실제 stdio 서버 테스트 프로세스에서 fetch 및 HTTP/TCP/TLS 연결 시도를 차단한다.

## 구조와 제한

`KnowledgeStore` 인터페이스는 정규화·검증된 불변 스냅샷 하나를 반환한다. 현재 구현은 `MockJsonStore`이며 향후 공급자별 어댑터를 주입할 수 있다. 실제 연동에는 인증·호출자별 인가·권한 필터·갱신 정책을 추가해야 한다.

스냅샷은 최대 1,000노드·5,000관계·파일 16MiB, 탐색은 깊이 1~6·최대 100노드, 페이지는 최대 50개다. 직렬화한 Tool 결과 전체는 1MiB 상한을 적용하고 초과하면 RESPONSE_TOO_LARGE를 반환한다. 이 바이트 상한은 JSON-RPC envelope와 Tool 목록에는 적용하지 않는다. 로컬 stdio 클라이언트가 시작하는 프로세스이며 공개 원격 서버용 인증 경계는 제공하지 않는다.

읽기 전용 annotation 외에도 실제 코드 경로에서 파일 읽기만 수행하고 스냅샷을 freeze한다. 공식 SDK의 저수준 Server API를 사용해 Zod 검증 실패도 동일한 structuredContent/isError 계약으로 반환한다. Tool 목록에 입출력 JSON Schema를 공개하고 서버가 응답도 검증한다. SDK API 참조: [공식 TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk/tree/v1.x).

## 리뷰어용 시연

```powershell
npm run demo
```

빌드 후 실제 SDK 클라이언트가 stdio 서버를 시작해 영향 분석·누락 탐지·차단 조회·TC 근거 추적을 차례로 호출하고 입력과 출력 요약을 표시한다. 외부 LLM이나 API 자격증명은 필요 없다. 초기 npm 설치만 패키지 레지스트리를 사용한다.

문서: [시연 가이드](docs/DEMO.md), [설계 결정](docs/DECISIONS.md), [공개 전 점검](docs/PUBLIC_REVIEW.md), [PRD](docs/PRD.md), [온톨로지](docs/ONTOLOGY.md), [Tool 계약](docs/MCP_TOOLS.md), [프로젝트 구조](docs/PROJECT_STRUCTURE.md), [fixture 기준](fixtures/README.md).
