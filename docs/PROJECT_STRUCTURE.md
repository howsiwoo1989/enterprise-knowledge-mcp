# 프로젝트 구조 제안

4단계까지 문서·합성 데이터·정답 fixture·TypeScript MCP Server·자동 테스트 및 공개 전 점검을 정리했다. 외부 서비스 및 LLM 연결은 없다.

```text
enterprise-knowledge-mcp/
├─ docs/
│  ├─ PROJECT_STRUCTURE.md
│  ├─ PRD.md
│  ├─ ONTOLOGY.md
│  ├─ MCP_TOOLS.md
│  ├─ DEMO.md                    # 실제 MCP 호출 시연 4개
│  ├─ DECISIONS.md               # 설계 결정과 트레이드오프
│  └─ PUBLIC_REVIEW.md           # 공개 전 점검·스테이징 후보
├─ src/
│  ├─ server.ts                  # MCP 서버 조립, transport 설정
│  ├─ tools/                     # Tool 등록, 입출력 검증
│  ├─ application/               # 검색·영향·커버리지·추적 서비스
│  ├─ domain/                    # 노드/관계 타입과 그래프 규칙
│  ├─ ports/
│  │  └─ knowledge-store.ts       # KnowledgeStore 읽기 전용 계약
│  └─ adapters/
│     └─ mock-json/              # JSON 로딩·정규화·검증
├─ data/mock/
│  └─ knowledge.json             # GraphSnapshot 형식
├─ fixtures/
│  ├─ README.md                  # 실행 방법·회귀 비교 기준
│  ├─ edge-cases.json            # 누락·차단·순환·영향 체인 ID
│  └─ expected/                  # Tool별 입력·전체 정답 JSON
├─ scripts/
│  ├─ generate-fixtures.mjs       # 고정 데이터·수작업 정답 재생성
│  ├─ validate-fixtures.mjs       # 무의존성 Node 검증
│  ├─ demo.mjs                    # 실제 stdio 호출·요약
│  └─ audit-public.mjs            # 로컬 민감정보 패턴 점검
├─ tests/                        # 실제 stdio 회귀·오류·한계·읽기 전용 검증
├─ package.json                  # 실행·검증 명령, 고정 버전 의존성
├─ package-lock.json             # 재현 가능한 설치
└─ tsconfig.json
```

## 구조와 의존성

TypeScript 단일 프로세스 경량 MCP Server이며 transport는 로컬 stdio다. 공식 @modelcontextprotocol/sdk와 Zod를 사용하고 버전은 package.json 및 lockfile에 고정했다.

호출 흐름은 `MCP Tool → KnowledgeService → KnowledgeStore(port) → MockJsonStore`다. 도메인 규칙과 분석 서비스는 MCP transport 및 데이터 공급자에 의존하지 않는다. 시작 시 검증한 그래프를 재귀적으로 freeze해 메모리에 읽기 전용으로 유지한다.

KnowledgeStore의 계약은 `getSnapshot(): Promise<GraphSnapshot>`이다. 이전의 세분화된 Repository 메서드 제안은 요청당 일관된 스냅샷을 보장하는 단일 읽기 계약으로 단순화했다. 어댑터는 검증·정규화한 불변 스냅샷을 반환하며 필요하면 캐시·갱신을 내부에서 처리한다. 서비스는 호출당 한 번만 읽고 인덱스와 방문 집합을 요청 내부에서 구성한다. 파일 경로·SQL·임의 URL은 Tool 입력으로 받지 않는다.

향후 `adapters/jira`, `adapters/confluence`, `adapters/database`를 추가한다. 공급자별 필드를 공통 노드·관계로 정규화하고 안정적인 내부 ID와 원본 참조를 보존한다. 여러 공급자를 결합할 때는 스냅샷 생성 계층에서 ID 중복과 관계 충돌을 해결한다. Tool에는 공급자별 분기를 넣지 않는다. 실연동 시 자격증명·사용자별 인가·갱신 정책을 별도 설계한다.

## 2단계 합성 Mock 데이터 범위

- 가상 프로젝트 1개, Feature 3개(로그인·권한 관리·알림), Spec 3개, Requirement 12개, Issue 6개, TestCase 12개: 총 36개 노드.
- 관계 48개: DEFINES 14, IMPLEMENTS 10, VERIFIES 12, BLOCKS 4, IMPACTS 8.
- 활성 TC가 전혀 없는 요구사항 2개, retired TC만 있는 요구사항 1개, 활성 Spec 정의가 없는 요구사항 1개를 포함한다. 유형 간 중복 여부와 정확한 ID를 기대 결과에 명시한다.
- 정상 추적 경로, 변경 Issue의 영향 경로, 미해결/해결 BLOCKS, IMPACTS 순환, 다중 경로, 고립 노드, 다대다 검증 관계를 포함한다.
- 실제 회사명·개인정보·사내 문서·실제 Jira 키는 사용하지 않는다.
- 정답은 고정 ID·경로·관계 집합을 명시해 작성했고 별도 검증기 및 실제 MCP 클라이언트 호출로 전체 응답을 비교한다. 3단계 필수 패키지는 사용자 승인으로 설치했다. Git 커밋·푸시는 사용자 확인 후 진행한다.
