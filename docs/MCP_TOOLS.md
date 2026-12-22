# MCP Tool 명세

## 공통 입출력 스키마

아래 TypeScript 표기는 구현 시 JSON Schema로 옮길 계약 정의이며 실행 코드는 아니다. 모든 object는 추가 필드를 금지한다. 문자열은 기본 최대 4,000자, ID는 1~100자다. 별도 지정이 없는 배열은 최대 100개다. `?`는 선택 필드이며 기본값은 서버가 적용한다. Node/Edge는 [ONTOLOGY.md](ONTOLOGY.md)의 `$defs`를 참조한다.

```ts
type NodeType = 'Feature' | 'Spec' | 'Requirement' | 'Issue' | 'TestCase';
type EdgeType = 'DEFINES' | 'IMPLEMENTS' | 'VERIFIES' | 'BLOCKS' | 'IMPACTS';
type Status = 'draft' | 'active' | 'resolved' | 'retired';
type Path = {
  nodeIds: string[]; // 시작→도착 순서, 1~7개
  steps: { edgeId: string; direction: 'forward' | 'reverse' }[]; // 0~6개
};
type Meta = {
  schemaVersion: '1.0'; datasetVersion: string;
  truncated: boolean;
  warnings: ('DEPTH_LIMIT' | 'NODE_LIMIT' | 'FEATURE_SCOPE_EXCLUDES_ORPHANS')[];
};
type Response<T> =
  | { ok: true; data: T; meta: Meta }
  | { ok: false; error: {
      code: 'INVALID_ARGUMENT' | 'NOT_FOUND' | 'DATA_UNAVAILABLE' | 'INTERNAL_ERROR' | 'RESPONSE_TOO_LARGE';
      message: string;
    } };
```

스냅샷 최대 크기는 노드 1,000개·관계 5,000개·파일 16MiB이며 초과하면 시작 시 로딩을 거부한다. Node/Edge 배열은 이 상한을 기본 배열 제한보다 우선 적용한다. 탐색 결과 노드는 시작점을 포함해 최대 100개다. 반환 관계의 양 끝은 반드시 반환 노드에 포함한다. Path의 steps 수는 nodeIds 수보다 1 작고, 각 step은 대응하는 인접 노드와 일치해야 한다. direction은 저장 방향 대비 이동 방향이다. 경로가 참조하는 노드·관계 실체를 같은 응답에 포함한다.

3단계 구현에서는 직렬화한 MCP Tool 결과 전체(content 텍스트·structuredContent 중복 포함)를 최대 1MiB로 제한한다. 초과하면 부분 근거를 조용히 삭제하지 않고 `RESPONSE_TOO_LARGE` 오류를 반환한다. 사용자는 페이지 크기·깊이·관계 범위를 줄여 재조회한다.

성공 응답은 MCP 구조화 결과로 반환한다. 호환용 텍스트가 필요하면 동일 JSON을 제공한다. Tool 실행 실패는 `ok:false`와 MCP `isError:true`에 대응시킨다. 프로토콜 자체의 잘못된 메시지는 MCP 표준 오류 처리에 맡긴다. 검색 결과 없음은 정상 빈 배열, 지정 ID 없음은 NOT_FOUND, 범위 ID의 타입 불일치는 INVALID_ARGUMENT다. 메시지에 내부 예외·파일 경로를 노출하지 않는다.

## search_knowledge

title·description·tags의 리터럴 검색이다. 정규식·질의 언어·의미 검색은 제공하지 않는다.

```ts
type Input = {
  query: string;        // trim 후 1~200자
  types?: NodeType[];  // 1~5개, 중복 금지, 기본 전체
  statuses?: Status[]; // 1~4개, 중복 금지, 기본 전체
  limit?: number;      // 정수 1~50, 기본 20
  offset?: number;     // 정수 0~1000, 기본 0
};
type Output = Response<{
  items: { node: Node; matchedFields: ('title' | 'description' | 'tags')[] }[];
  total: number;
  nextOffset: number | null;
}>;
```

검색어와 대상 필드를 NFKC 정규화·소문자화한 뒤 검색어 전체의 부분 일치를 검사한다. tags는 요소별로 검사한다. 서로 다른 필터는 AND, 같은 배열 안의 값은 OR다. ID 코드포인트 오름차순으로 정렬한다. total은 필터 후 전체 개수이며 후속 페이지가 있을 때 nextOffset을 반환한다. 페이지 조회 자체는 탐색 잘림이 아니므로 truncated=false다. 점수는 반환하지 않는다.

matchedFields는 중복 없이 title·description·tags 순서로 반환한다. 모든 Tool의 warnings는 중복 없이 DEPTH_LIMIT·NODE_LIMIT·FEATURE_SCOPE_EXCLUDES_ORPHANS 순서로 반환한다.

예시 입력: `{"query":"잠금","types":["Requirement"],"limit":20}`.

## analyze_impact

지정 노드의 변경 영향 후보를 고정된 관계 규칙으로 탐색한다.

```ts
type Input = {
  nodeId: string;
  maxDepth?: number; // 정수 1~6, 기본 3
};
type Output = Response<{
  rootId: string;
  nodes: Node[];
  edges: Edge[];
  impacts: { nodeId: string; distance: number; path: Path }[];
  activeBlockerEdgeIds: string[];
}>;
```

너비 우선 탐색으로 다음 방향만 따른다.

- DEFINES: 정방향, Feature→Spec→Requirement.
- IMPLEMENTS: 정방향, Issue→Requirement.
- VERIFIES: 역방향, Requirement→TestCase.
- IMPACTS: 정방향.
- BLOCKS: source Issue가 미해결일 때만 정방향.

TC에서 요구사항을 찾는 용도는 get_traceability로 처리한다. impacts는 시작 노드를 제외하고 거리·ID 순으로 정렬한다. 거리 1은 직접 영향, 2 이상은 전이 영향이다. 대상마다 최단 경로 1개를 반환한다. 동일 거리에서는 이동 대상 ID·관계 ID 순서로 인접 후보를 방문해 경로를 결정한다. 방문한 노드를 재탐색하지 않아 순환을 종료한다.

nodes/edges는 ID 순서다. edges는 반환 노드 사이에 존재하는 영향 탐색에 유효한 관계 전체이며, 관계의 저장 방향을 유지한다. activeBlockerEdgeIds는 이 중 활성 BLOCKS의 ID다. 반환 범위 밖의 차단 요인을 모두 찾았다는 의미는 아니다.

깊이 경계에서 아직 방문하지 않은 도달 가능 노드가 남으면 DEPTH_LIMIT, 100노드 제한으로 후보를 버리면 NODE_LIMIT를 반환하고 truncated=true로 표시한다. 연결이 없으면 시작 노드만 반환하고 impacts/edges는 빈 배열이다. 영향 후보는 작업 지시나 변경 확정을 의미하지 않는다.

예시 입력: `{"nodeId":"ISS-001","maxDepth":3}`.

## find_coverage_gaps

등록된 active Requirement의 구조적 정의·구현·검증 링크 누락을 찾는다. 2단계에서 구현 Issue 누락 판정을 추가했다.

```ts
type Input = {
  featureId?: string; // Feature 타입만 허용, 기본 전체
  limit?: number;     // 정수 1~50, 기본 20
  offset?: number;    // 정수 0~1000, 기본 0
  includeBlocked?: boolean; // 기본 false, 활성 차단 목록 추가
};
type Output = Response<{
  scope: { featureId: string | null };
  summary: {
    requirements: number; withActiveSpec: number; withActiveTest: number;
    withImplementingIssue: number;
    missingSpec: number; missingTest: number; missingImplementation: number;
    requirementsWithGaps: number;
  };
  gaps: {
    requirement: Node;
    reasons: ('NO_ACTIVE_SPEC' | 'NO_ACTIVE_TEST' | 'NO_IMPLEMENTING_ISSUE')[];
    evidence: {
      checkedRules: ('SPEC_DEFINES_REQUIREMENT' | 'TEST_VERIFIES_REQUIREMENT' | 'ISSUE_IMPLEMENTS_REQUIREMENT')[];
      linkedSpecIds: string[]; activeSpecIds: string[];
      linkedTestCaseIds: string[]; activeTestCaseIds: string[];
      linkedIssueIds: string[]; implementingIssueIds: string[];
    };
  }[];
  total: number;
  nextOffset: number | null;
  blocked?: Blocked; // includeBlocked=true일 때만
}>;
```

Feature 범위 결정은 ONTOLOGY 정의를 따른다. 각 대상 요구사항으로 들어오는 DEFINES/VERIFIES/IMPLEMENTS를 스냅샷 전체에서 검사한다. active Spec이 0개면 NO_ACTIVE_SPEC, active TestCase가 0개면 NO_ACTIVE_TEST, retired가 아닌 Issue가 0개면 NO_IMPLEMENTING_ISSUE다. resolved Issue도 구현 이력으로 인정하며 완료 여부를 보증하지 않는다. evidence의 ID 배열은 최대 1,000개이며 중복 없이 ID 순으로 반환한다. linked는 전체 상태, active/implementing은 유효한 부분 집합이다. checkedRules는 정의·검증·구현 순으로 세 규칙을 모두 포함한다. reasons도 위 사유 순서를 따른다. 부재 근거는 빈 배열과 검사 규칙으로 표현한다.

summary는 페이지 적용 전 전체 대상에서 계산한다. missingSpec/missingTest/missingImplementation에는 중복이 가능하고 requirementsWithGaps는 합집합 크기다. total은 requirementsWithGaps와 같다. gaps는 Requirement ID 순으로 페이지 처리하며 nextOffset은 다음 페이지가 없으면 null이다. 요구사항이 없으면 모든 집계는 0이고 비율은 제공하지 않는다.

Feature 지정 시 FEATURE_SCOPE_EXCLUDES_ORPHANS를 항상 경고한다. 고립 요구사항을 범위에 포함하지 못하는 한계이며 탐색 중단은 아니므로 truncated=false다. 결과는 링크 커버리지이며 테스트 실행률이나 의미적 완전성을 나타내지 않는다.

예시 입력: `{}` 또는 `{"featureId":"FEAT-001"}`.

### 차단 탐지 확장 (3단계)

`includeBlocked=true`면 기존 gaps와 별도로 다음 blocked 필드를 data에 추가한다. false 또는 생략하면 해당 필드를 반환하지 않아 2단계 정답 응답을 유지한다.

```ts
type Blocked = {
  items: {
    node: Node;
    reason: 'BLOCKED_BY_UNRESOLVED_ISSUE';
    blockerIssues: Node[]; // 최대 1,000개, ID 순
    edges: Edge[];        // 최대 5,000개, ID 순
  }[]; // 최대 50개, 차단 대상 ID 순
  total: number;
  nextOffset: number | null;
};
```

차단은 source Issue가 draft/active인 BLOCKS만 포함한다. 같은 대상은 하나로 합치고 blockerIssues는 중복 제거한다. 전역은 모든 대상 상태를 검사하며 resolved 대상도 활성 후속 차단이 있으면 포함한다. Feature 범위는 Feature 자신·DEFINES로 연결된 Spec/Requirement·해당 Requirement를 구현/검증하는 Issue/TC다. 범위 소속은 상태와 무관하다. 차단 Issue가 범위 밖이어도 대상이 범위 안이면 근거로 제공한다. blocked는 gaps와 독립적으로 같은 limit/offset을 적용하며 기존 summary 및 gap 누락 사유를 변경하지 않는다. 해결된 차단은 get_traceability에서 이력으로 조회할 수 있다.

## get_traceability

임의 노드에서 관련 지식을 양방향으로 탐색해 TC 초안 등에 사용할 근거를 제공한다.

```ts
type Input = {
  nodeId: string;
  maxDepth?: number;       // 정수 1~6, 기본 3
  edgeTypes?: EdgeType[]; // 1~5개, 중복 금지, 기본 전체
  includeEvidence?: boolean; // 기본 false, TC 작성용 구조화 근거 추가
};
type Output = Response<{
  rootId: string;
  nodes: Node[];
  edges: Edge[];
  paths: { targetId: string; path: Path }[];
  evidenceStatus: 'CONNECTED' | 'NO_LINKS' | 'PARTIAL';
  evidence?: TraceEvidence; // includeEvidence=true일 때만
}>;
```

지정 관계를 양방향으로 탐색하며 이력 조회를 위해 해결된 BLOCKS도 포함한다. 너비 우선·100노드 상한·최단 경로 선택·잘림 판정은 analyze_impact와 동일하다. edges에는 반환 노드 사이의 지정 관계 전체를 저장 방향으로 담는다. nodes/edges는 ID 순, paths는 시작 노드를 제외한 대상마다 1개씩 targetId 순이다.

truncated면 PARTIAL, 잘리지 않았고 paths가 비었으면 NO_LINKS, 그 외에는 CONNECTED다. CONNECTED는 조회 범위 안에서 연결됨을 뜻하며 업무상 근거가 충분하다는 보장은 아니다. 고립된 시작 노드도 nodes에 포함한다.

예시 입력: `{"nodeId":"REQ-001","edgeTypes":["DEFINES","IMPLEMENTS","VERIFIES"]}`.

### TC 작성용 근거 확장 (3단계)

`includeEvidence=true`면 다음 evidence 필드를 data에 추가한다. 기본 호출은 2단계 응답과 동일하다.

```ts
type TraceEvidence = {
  basis: 'RETURNED_SUBGRAPH';
  requirements: {
    requirementId: string;
    specIds: string[]; issueIds: string[]; testCaseIds: string[];
    verificationPoints: {
      sourceNodeId: string; field: 'description'; text: string;
    }[];
    missingReasons: ('NO_ACTIVE_SPEC' | 'NO_ACTIVE_TEST' | 'NO_IMPLEMENTING_ISSUE')[];
    omittedLinkedNodeIds: string[];
  }[];
};
```

requirements는 반환된 Requirement만 ID 순으로 최대 100개다. specIds/issueIds/testCaseIds는 반환된 관계 안의 직접 링크만 ID 순으로 제공한다. 각 ID 배열은 최대 1,000개다. verificationPoints는 해당 Requirement의 description, 이어서 연결된 active TC의 description을 TC ID 순으로 제공하며 빈 description은 제외한다(최대 101개, 각 최대 4,000자). 문구는 원문 그대로이며 실행 단계·예상 결과를 새로 추론하지 않는다. Spec·Requirement의 본문은 기존 nodes와 paths로 인용할 수 있다.

missingReasons는 동일 스냅샷 전체에서 세 누락 규칙을 검사한 결과다(정의·검증·구현 순). omittedLinkedNodeIds는 실제 직접 링크가 있으나 깊이·관계 필터·노드 상한 때문에 반환된 근거에 포함되지 않은 노드 ID다. 따라서 데이터 자체의 링크 부재와 제한된 조회의 근거 생략을 구분할 수 있다. 범위 밖 본문은 추가 반환하지 않는다. 전체 데이터에 대한 권한 처리는 향후 어댑터의 사전 필터링 책임이다.

## 읽기 전용 보안 원칙

- Tool은 조회·분석만 제공하며 파일 변경, 외부 API 갱신, 명령 실행 기능을 제공하지 않는다. MCP 힌트는 readOnlyHint=true, destructiveHint=false, idempotentHint=true, openWorldHint=false로 선언한다. 힌트에만 의존하지 않고 실제 의존성도 읽기 전용으로 제한한다.
- 관리자가 고정한 로컬 fixture만 시작 시 읽는다. 입력으로 경로·URL·접속 대상·자격증명을 받지 않으며 동적 파일 읽기를 제공하지 않는다.
- 입출력 검증과 크기·개수·깊이 제한을 적용한다. 모든 탐색은 방문 집합과 결정적 종료 조건을 갖는다.
- title/description/rationale은 신뢰하지 않는 데이터로 취급한다. 문서 안의 지시를 실행하거나 프롬프트·Tool 권한으로 해석하지 않는다. 호출 클라이언트도 이 경계를 유지해야 한다.
- 합성 데이터만 포함한다. 로그에는 Tool명·처리 시간·결과 개수·오류 코드만 기본 기록하고 본문·비밀정보는 남기지 않는다. stdio 표준출력에 진단 로그를 섞지 않는다.
- 실제 데이터 연동 전에는 호출자별 인가, 조회 전 접근 제어, 근거 링크의 권한 관리를 별도 설계한다. 현재 로컬 MVP는 사내 공개용 서버로 배포하지 않는다.
