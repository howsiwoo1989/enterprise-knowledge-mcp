# 합성 fixture와 검증

## 실행

Node.js 22 이상에서 저장소 루트 기준으로 실행한다. Node 내장 모듈만 사용하므로 패키지 설치·빌드·네트워크 연결이 필요 없다.

```powershell
node scripts/validate-fixtures.mjs
```

검증은 파일을 수정하지 않으며 실패하면 종료 코드가 0이 아니다. JSON 문법, ONTOLOGY의 실제 JSON Schema 블록, 그래프 규칙, 엣지 케이스 manifest, 모든 정답 fixture를 검사한다. 현재 스키마에 쓰인 키워드만 지원하는 검증기를 사용하며, 지원하지 않는 키워드가 추가되면 검증을 중단한다. 범용 JSON Schema 구현은 아니다.

데이터와 정답을 재생성하려면 다음을 실행한다. 고정된 버전·ID·내용을 사용해 바이트 단위로 동일하게 생성한다.

```powershell
node scripts/generate-fixtures.mjs
node scripts/validate-fixtures.mjs
```

생성기는 `data/mock/knowledge.json`, `fixtures/edge-cases.json`, `fixtures/expected/*.json`을 덮어쓴다. 직접 수정할 때는 생성기의 고정 원본도 함께 수정해야 한다. 서버 구현 결과로 정답을 자동 덮어쓰면 안 된다.

## 파일 계약

- `data/mock/knowledge.json`: 단일 스냅샷, 노드 36개·관계 48개, datasetVersion=`synthetic-v2.0`.
- `edge-cases.json`: 정확한 누락 집합, 활성/해결 차단, 순환 쌍, 고립 노드, 다단계 영향·검증 경로.
- `expected/search_knowledge.json`: 부분 일치·페이지 2개·NFKC/대소문자/태그·결과 없음, 4개 사례.
- `expected/analyze_impact.json`: Spec 변경 체인·깊이 제한·순환 종료·활성 차단·해결 차단 제외, 5개 사례.
- `expected/find_coverage_gaps.json`: 전역·페이지·Feature 범위·정상 범위, 4개 사례.
- `expected/get_traceability.json`: 근거/다중 경로·순환·고립·해결 차단 이력, 4개 사례.

관계의 from/to 개념은 ONTOLOGY에 따라 `source/target` 필드로 저장한다. 별도 from/to 필드를 중복 저장하지 않는다. 문서 스키마의 URL 식별자는 스키마 표준 참조이며 데이터의 원본 URL이 아니다. 데이터·정답에는 실제 명칭·URL·연락처가 없으며 모든 문구와 ID를 로컬 생성기에 직접 작성했다. 패턴 검사는 URL·이메일·전화번호 유사 문자열의 추가 유입을 감시하지만, 합성 출처의 보장은 작성 원본의 통제로 확보한다.

## 3단계 회귀 비교 방법

각 JSON의 `cases`를 순회해 `tool`에 `input`을 전달하고 논리 응답을 `expected`와 깊은 동등 비교한다. JSON 객체의 키 순서는 무시하고 **모든 배열 순서 및 전체 필드**는 정확히 비교한다. MCP 프로토콜 envelope·request ID 등은 비교 대상이 아니며 `structuredContent`에 담긴 논리 응답을 비교한다. 참조 ID만 비교하는 부분 일치 fixture가 아니라 Node·Edge 실체와 meta까지 포함한 전체 출력이다.

정답 경로·도달 집합·관계 집합은 생성기에 명시적으로 작성했으며, 검증기의 별도 너비 우선 탐색 및 커버리지 계산이 그 결과와 일치하는지 검사한다. 검증기는 서비스에 재사용하는 Tool 구현이 아니다. 정상 입력 정답 JSON 17개는 수정하지 않았다. 3단계 `tests/mcp.test.mjs`는 실제 SDK Client와 stdio 자식 프로세스로 17개 전부를 비교하고, 잘못된 입력·없는 ID·차단 및 근거 확장을 추가 검증한다. `tests/boundaries.test.mjs`는 별도 스냅샷과 MCP 메모리 transport로 100노드·응답 바이트 상한을 검사한다. 설치 후 `npm test`로 실행한다.

누락 정확도는 사유별 ID 집합으로 계산한다. 정답은 NO_ACTIVE_SPEC={REQ-012}, NO_ACTIVE_TEST={REQ-008, REQ-011, REQ-012}, NO_IMPLEMENTING_ISSUE={REQ-008, REQ-012}다. 페이지 사례를 중복 집계하지 않고 전역 사례를 기준으로 precision/recall을 측정한다. 3단계 테스트는 실제 MCP 호출에서 사유별 precision/recall=1을 확인한다. 이 결과는 합성 데이터에 한정하며 실제 프로젝트 정확도로 일반화하지 않는다.

## 2단계 계약 보완

요청한 사례를 표현하기 위해 BLOCKS의 대상에 Feature를, IMPACTS의 Requirement 출발 대상에 Issue를 추가했다. find_coverage_gaps에는 NO_IMPLEMENTING_ISSUE와 해당 집계·증거를 추가했다. 구현 연결은 retired가 아닌 Issue를 인정하고 resolved도 이력으로 인정한다. TC 검증 연결은 active만 인정한다. 이 차이를 통해 REQ-009의 resolved 구현과 REQ-011의 retired TC를 별도로 확인한다.

검증기의 손상 데이터 거부 검사는 추가 필드·빈 제목·잘못된 enum·중복 태그·필수 필드 누락·중복 노드 ID·노드/관계 ID 충돌·양 끝 참조 오류·관계 타입 조합 오류·중복 관계·상태 오류·자기 참조의 13개다.
