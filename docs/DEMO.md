# 리뷰어용 시연 가이드

## 재현 순서

Node.js 22 이상과 npm이 필요하다. 저장소 루트에서 실행한다. 데이터는 전부 합성이며 API 키·사내 계정·외부 LLM이 필요 없다.

```powershell
npm ci
npm run check
npm run demo
```

`npm ci`는 lockfile 기준으로 의존성을 설치하며 패키지 레지스트리 접근이 필요하다. 이후 check와 demo는 로컬 데이터로 동작한다. demo는 실제 공식 SDK Client→stdio Server 호출이며 하드코딩한 결과를 출력하는 프로그램이 아니다. 입력과 응답에서 선택한 필드의 요약을 JSON으로 출력한다. 수동 시연은 README의 MCP 클라이언트 설정을 사용해 같은 Tool/입력을 호출한다. 일반 터미널의 `npm start`에 Tool 인자 JSON만 붙여 넣는 방식은 지원하지 않는다.

아래 결과는 `synthetic-v2.0` 데이터에 실제 호출한 응답의 필드 발췌다. 전체 Node·Edge·경로·meta를 모두 보여 주는 원본 응답은 아니며, 요약에서 생략한 필드를 서버가 누락한 것으로 해석하지 않는다. 네 시연 모두 논리 응답은 `ok:true`다.

## 1. 기획 변경의 영향 범위 분석

Tool: `analyze_impact`

```json
{"nodeId":"SPEC-001","maxDepth":3}
```

실제 응답 요약:

```json
{
  "rootId": "SPEC-001",
  "impactCount": 11,
  "chainTarget": {
    "nodeId": "TC-006",
    "distance": 3,
    "path": {
      "nodeIds": ["SPEC-001", "REQ-001", "ISS-001", "TC-006"],
      "steps": [
        {"edgeId":"EDGE-004","direction":"forward"},
        {"edgeId":"EDGE-041","direction":"forward"},
        {"edgeId":"EDGE-042","direction":"forward"}
      ]
    }
  }
}
```

meta는 `truncated:false`, `warnings:[]`다. impactCount는 반환된 impacts 배열 길이이며 시작 노드는 제외한다. 요구사항→구현 Issue→회귀 TC의 전파 근거를 ID로 재검증할 수 있다. REQ-001↔REQ-002의 IMPACTS 순환이 있어도 visited Set으로 종료한다. 결과는 등록된 관계 기반의 검토 후보이며 변경 확정이나 실제 테스트 실패를 뜻하지 않는다.

## 2. 누락 요구사항 탐지

Tool: `find_coverage_gaps`

```json
{}
```

실제 응답 요약:

```json
{
  "summary": {
    "requirements":12,
    "withActiveSpec":11,
    "withActiveTest":9,
    "withImplementingIssue":10,
    "missingSpec":1,
    "missingTest":3,
    "missingImplementation":2,
    "requirementsWithGaps":3
  },
  "gaps": [
    {"requirementId":"REQ-008","reasons":["NO_ACTIVE_TEST","NO_IMPLEMENTING_ISSUE"]},
    {"requirementId":"REQ-011","reasons":["NO_ACTIVE_TEST"]},
    {"requirementId":"REQ-012","reasons":["NO_ACTIVE_SPEC","NO_ACTIVE_TEST","NO_IMPLEMENTING_ISSUE"]}
  ]
}
```

REQ-011은 TC가 존재하지만 retired이므로 유효한 검증 링크가 없다. REQ-012는 고립되어 있어 전역 조회에서 발견된다. Feature 범위 조회는 고립 요구사항을 포함하지 못하며 경고를 반환한다. 사유별 누락 수는 중복되므로 합계 6이 아니라 누락 요구사항의 합집합 3개로 읽는다. 아직 작성되지 않은 요구사항의 의미적 누락은 판정하지 않는다.

## 3. 차단된 Feature와 Issue 조회

Tool: `find_coverage_gaps`

```json
{"includeBlocked":true}
```

실제 응답의 blocked 부분 요약:

```json
{
  "blocked": {
    "total":3,
    "items":[
      {"nodeId":"FEAT-002","reason":"BLOCKED_BY_UNRESOLVED_ISSUE","blockerIssueIds":["ISS-003"],"edgeIds":["EDGE-038"]},
      {"nodeId":"ISS-004","reason":"BLOCKED_BY_UNRESOLVED_ISSUE","blockerIssueIds":["ISS-003"],"edgeIds":["EDGE-037"]},
      {"nodeId":"ISS-005","reason":"BLOCKED_BY_UNRESOLVED_ISSUE","blockerIssueIds":["ISS-006"],"edgeIds":["EDGE-040"]}
    ]
  }
}
```

차단 주체 Issue가 draft/active인 관계만 포함한다. 해결된 ISS-005가 주체인 EDGE-039는 제외된다. 반면 ISS-005 자체는 미해결 ISS-006의 차단 대상이므로 목록에 포함된다. 대상 상태와 차단 주체 상태를 구분한다. 기존 gaps 및 summary는 이 옵션으로 바뀌지 않는다.

## 4. TC 작성용 원문 근거 추적

Tool: `get_traceability`

```json
{
  "nodeId":"TC-001",
  "maxDepth":2,
  "edgeTypes":["DEFINES","IMPLEMENTS","VERIFIES"],
  "includeEvidence":true
}
```

실제 응답 요약:

```json
{
  "rootId":"TC-001",
  "evidenceStatus":"PARTIAL",
  "evidence": {
    "basis":"RETURNED_SUBGRAPH",
    "requirements":[{
      "requirementId":"REQ-001",
      "specIds":["SPEC-001"],
      "issueIds":["ISS-001"],
      "testCaseIds":["TC-001","TC-002"],
      "verificationPoints":[
        {"sourceNodeId":"REQ-001","field":"description","text":"연속 인증 실패 5회에 계정을 잠근다"},
        {"sourceNodeId":"TC-001","field":"description","text":"합성 테스트 정의: 임계값 경계 검증"},
        {"sourceNodeId":"TC-002","field":"description","text":"합성 테스트 정의: 인증 실패 누적 검증"}
      ],
      "missingReasons":[],
      "omittedLinkedNodeIds":[]
    }]
  }
}
```

meta는 `truncated:true`, `warnings:["DEPTH_LIMIT"]`다. 반환된 REQ-001의 직접 근거는 포함됐지만 그래프 전체가 깊이 2에서 끝난 것은 아니므로 PARTIAL이다. 빈 missingReasons를 전체 탐색 완료로 해석하지 않는다. 검증 포인트는 원문 인용이며 서버가 새 테스트 절차·예상 결과를 생성한 것이 아니다. QA는 이 근거 ID와 원문을 바탕으로 TC 초안을 작성한다.

## 자동 검증 결과를 읽는 방법

`npm run check`는 타입 검사→오프라인 데이터 검증→빌드→Node 테스트 순서다. 로컬 확인 결과는 타입 검사·빌드 통과, 데이터 36노드·48관계, 정답 회귀 17/17, 전체 테스트 47개 통과(실패·취소·건너뜀 0개)다. 정답 17개는 전체 47개에 포함된다. 데이터 검증기의 손상 입력 거부 13개는 별도다.

테스트에는 없는 ID, 잘못된 depth, 누락·차단·순환, 100노드 및 1MiB 상한, 원문 근거의 일치 여부가 포함된다. 실제 stdio 서버 테스트에서는 네트워크 호출을 차단한다. 시연 프로그램 자체는 네트워크 차단 훅을 주입하지 않으며 서버의 로컬 읽기 전용 구현을 호출한다. 응답 시간·메모리 사용량의 성능 벤치마크 수치는 측정하지 않았다.
