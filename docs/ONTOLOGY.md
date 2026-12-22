# 온톨로지와 JSON 스키마

## 노드 5종

ID는 스냅샷 전체에서 유일하다. `FEAT-`, `SPEC-`, `REQ-`, `ISS-`, `TC-`는 합성 데이터의 명명 관례다.

| type | 의미 | 예시 |
| --- | --- | --- |
| Feature | 사용자 가치 단위의 기능 범위 | 로그인 |
| Spec | 기능 의도와 정책을 기술한 기획서 | 로그인 정책서 |
| Requirement | 구현·검증 가능한 개별 요구사항 | 연속 실패 시 계정 잠금 |
| Issue | 변경·개발·결함 작업 | 잠금 정책 구현 |
| TestCase | 요구사항을 검증하는 테스트 정의 | 잠금 임계값 확인 |

공통 status는 `draft / active / resolved / retired`다. Issue의 미해결 상태는 draft/active, 해결 상태는 resolved/retired다. Issue 외 타입에는 resolved를 허용하지 않는다. 커버리지 집계 대상 Requirement 및 유효한 Spec/TC는 active만 인정한다. TC의 active는 사용 가능한 테스트 정의라는 뜻이며 테스트 실행 성공을 의미하지 않는다.

## 관계 방향과 의미

| type | 허용 source → target | 의미 |
| --- | --- | --- |
| DEFINES | Feature → Spec, Spec → Requirement | 기능의 기획서, 기획서가 정의하는 요구사항 |
| IMPLEMENTS | Issue → Requirement | 작업이 구현·수정하는 요구사항; 완료 증거는 아님 |
| VERIFIES | TestCase → Requirement | TC가 해당 요구사항을 검증하도록 설계됨 |
| BLOCKS | Issue → Feature/Issue/Requirement/TestCase | source Issue가 target의 진행을 차단 |
| IMPACTS | Issue → Feature/Spec/Requirement/Issue/TestCase, Requirement → Requirement/Issue | 명시적으로 등록한 변경 영향 |

모든 관계의 자기 참조는 금지한다. BLOCKS는 source Issue가 draft/active일 때 활성 차단이다. 해결된 관계는 이력으로 유지하되 영향 탐색에서 제외한다. IMPLEMENTS와 VERIFIES는 다대다를 허용한다. 같은 `(type, source, target)` 중복 관계를 금지한다. DEFINES는 타입 순서에 의해 순환하지 않으며, IMPACTS/BLOCKS는 순환 가능하므로 방문 집합으로 탐색을 종료한다.

Feature 범위는 `Feature —DEFINES→ Spec —DEFINES→ Requirement`로 도달하는 요구사항의 합집합이다. 범위 계산은 노드 상태와 무관하고, 커버리지 집계에서 active Requirement만 선택한다. 정의 경로가 전혀 없는 고립 Requirement는 전역 조회로만 발견할 수 있다. Feature 범위 조회에는 이 한계를 경고로 반환한다.

## GraphSnapshot JSON Schema

다음 스키마는 저장 파일 구조를 정의한다. ID 유일성·참조 무결성·허용 관계 타입 조합·중복 관계·타입별 status 제약은 로더의 추가 그래프 검증으로 검사한다. 오류가 있으면 스냅샷 전체를 거부한다. 알 수 없는 필드도 거부한다.

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "title": "GraphSnapshot",
  "type": "object",
  "additionalProperties": false,
  "required": ["schemaVersion", "datasetVersion", "projectId", "nodes", "edges"],
  "properties": {
    "schemaVersion": { "const": "1.0" },
    "datasetVersion": { "type": "string", "minLength": 1 },
    "projectId": { "type": "string", "minLength": 1 },
    "nodes": { "type": "array", "items": { "$ref": "#/$defs/Node" } },
    "edges": { "type": "array", "items": { "$ref": "#/$defs/Edge" } }
  },
  "$defs": {
    "Node": {
      "type": "object",
      "additionalProperties": false,
      "required": ["id", "type", "title", "description", "status", "tags", "source"],
      "properties": {
        "id": { "type": "string", "minLength": 1 },
        "type": { "enum": ["Feature", "Spec", "Requirement", "Issue", "TestCase"] },
        "title": { "type": "string", "minLength": 1 },
        "description": { "type": "string" },
        "status": { "enum": ["draft", "active", "resolved", "retired"] },
        "tags": { "type": "array", "uniqueItems": true, "items": { "type": "string" } },
        "source": {
          "type": "object",
          "additionalProperties": false,
          "required": ["provider", "externalId"],
          "properties": {
            "provider": { "enum": ["mock", "jira", "confluence", "database"] },
            "externalId": { "type": "string", "minLength": 1 }
          }
        }
      }
    },
    "Edge": {
      "type": "object",
      "additionalProperties": false,
      "required": ["id", "type", "source", "target", "rationale"],
      "properties": {
        "id": { "type": "string", "minLength": 1 },
        "type": { "enum": ["DEFINES", "IMPLEMENTS", "VERIFIES", "BLOCKS", "IMPACTS"] },
        "source": { "type": "string", "minLength": 1 },
        "target": { "type": "string", "minLength": 1 },
        "rationale": { "type": "string", "minLength": 1 }
      }
    }
  }
}
```
MVP의 모든 노드는 `source.provider=mock`이다. 향후용 provider enum은 실제 연결 구현을 의미하지 않는다. projectId는 스냅샷 전체에 적용하며 프로젝트 간 관계는 다루지 않는다.

## 최소 샘플

아래 5노드는 형식 설명용이다. 다음 단계에서 별도의 36노드 fixture를 생성한다.

```json
{
  "schemaVersion": "1.0", "datasetVersion": "mock-v1", "projectId": "DEMO-QA",
  "nodes": [
    { "id": "FEAT-001", "type": "Feature", "title": "로그인", "description": "사용자 인증", "status": "active", "tags": [], "source": { "provider": "mock", "externalId": "FEAT-001" } },
    { "id": "SPEC-001", "type": "Spec", "title": "로그인 정책", "description": "실패 시 잠금 정책", "status": "active", "tags": [], "source": { "provider": "mock", "externalId": "SPEC-001" } },
    { "id": "REQ-001", "type": "Requirement", "title": "5회 실패 시 잠금", "description": "인증에 연속 5회 실패한 계정을 잠근다", "status": "active", "tags": ["auth"], "source": { "provider": "mock", "externalId": "REQ-001" } },
    { "id": "ISS-001", "type": "Issue", "title": "잠금 처리 구현", "description": "임계값 판정을 구현한다", "status": "active", "tags": [], "source": { "provider": "mock", "externalId": "ISS-001" } },
    { "id": "TC-001", "type": "TestCase", "title": "5번째 실패 시 잠금", "description": "4회째 미잠금, 5회째 잠금 확인", "status": "active", "tags": [], "source": { "provider": "mock", "externalId": "TC-001" } }
  ],
  "edges": [
    { "id": "EDGE-001", "type": "DEFINES", "source": "FEAT-001", "target": "SPEC-001", "rationale": "로그인 명세" },
    { "id": "EDGE-002", "type": "DEFINES", "source": "SPEC-001", "target": "REQ-001", "rationale": "잠금 조건 정의" },
    { "id": "EDGE-003", "type": "IMPLEMENTS", "source": "ISS-001", "target": "REQ-001", "rationale": "잠금 조건 구현" },
    { "id": "EDGE-004", "type": "VERIFIES", "source": "TC-001", "target": "REQ-001", "rationale": "잠금 임계값 검증" },
    { "id": "EDGE-005", "type": "BLOCKS", "source": "ISS-001", "target": "TC-001", "rationale": "구현 완료까지 검증 보류" },
    { "id": "EDGE-006", "type": "IMPACTS", "source": "ISS-001", "target": "SPEC-001", "rationale": "구현 변경에 따른 명세 확인" }
  ]
}
```
