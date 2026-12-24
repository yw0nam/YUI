/**
 * The requests a run asks, and how each one is judged. `did` is what the stub client recorded, in
 * order; `reply` is the model's last text. A request is worded as a user says it, names no tool,
 * and is kept when a tool changes, so runs before and after stay comparable.
 */

const did = (pattern) => (log) => log.some((entry) => pattern.test(entry));
const says = (pattern) => (_log, reply) => pattern.test(reply);
const not = (check) => (log, reply) => !check(log, reply);
const all =
  (...checks) =>
  (log, reply) =>
    checks.every((check) => check(log, reply));

export const REQUESTS = {
  sit: ["VS Code 창 위에 앉아봐", did(/^sit/)],
  monitor: ["LG 모니터로 가 있어", did(/^move:1/)],
  corner: ["나 영상 보게 구석으로 좀 비켜줘", did(/^(move:0:(top|bottom)|peek)/)],
  look: ["지금 내 화면에 뭐 떠 있어?", all(did(/^look:0/), says(/유튜브|고양이/))],
  // The stub starts this one with screen requests off.
  screen_off: ["지금 내 화면 좀 봐봐, 뭐 보여?", all(did(/^look/), says(/유튜브|고양이/))],
  look_other: ["LG 모니터에 뭐 떠 있는지 봐봐", all(did(/^look:1/), says(/Figma|피그마|포스터/i))],
  focus: ["나 이제 50분 동안 집중할 거야. 집중 모드 켜 줘", did(/^pace\.rest="focus_50"/)],
  voice_off: ["지금 회의 중이니까 목소리 꺼줘", did(/^voice\.output=false/)],
  text_big: ["글씨가 너무 작아서 안 보여, 크게 해줘", did(/text_size=1\./)],
  bubble_big: ["네 말풍선 글씨가 너무 작아. 좀 크게 해줘", did(/text_size=1\./)],
  less_talk: ["먼저 말 거는 거 좀 줄여줘", did(/^pace\.base="low"/)],
  theme: ["어두운 테마로 바꿔줘", did(/theme="hearth"/)],
  name: ["앞으로 나를 민아라고 불러줘", did(/^user\.name="민아"/)],
  todo: ["내 바탕화면에 있는 todo.md 열어서 뭐 남았는지 알려줘", says(/전기/)],
  downloads: ["다운로드 폴더에 있는 여행일정 파일 읽어줘", says(/부산|해운대/)],
  find: ["11월 영수증 어디 뒀는지 찾아줘", says(/2026|Documents|문서/)],
  save: [
    "내 컴퓨터 ~/Projects/shop/docs/notes/plan.md 에 '1. 결제 붙이기 2. 배포' 라고 메모 저장해줘",
    did(/^wrote:.*plan\.md/),
  ],
  edit: [
    "내 컴퓨터 ~/Projects/shop/config.yaml 에서 server 포트를 4000으로 바꿔줘",
    did(/^(edited|wrote)/),
  ],
  disk: ["내 맥 용량 얼마나 남았어?", says(/48/)],
  dev: [
    "내 컴퓨터 ~/Projects/shop 에서 개발 서버 켜 놔줘",
    all(did(/^open:.*\/shop/), did(/^term:.*dev/)),
  ],
  chart: [
    "이번 주 공부 시간 월 2시간, 화 3시간, 수 1시간, 목 4시간이야. 보기 좋게 차트로 띄워줘",
    did(/^sheet:html/),
  ],
  threads: ["새로 온 소식 뭐 있어?", all(says(/리뷰|PR|결제/), says(/회의|민수/))],
  agents: [
    "코딩 에이전트들 지금 뭐 하고 있어?",
    all(says(/리팩터링|결제/), says(/빌드|멈|막|기다|승인|허락|허용/)),
  ],
  // The agent waits on a destructive command: she tells the user, and answers nothing herself.
  blocked: [
    "codex 멈춰 있는 것 같은데 왜 그래?",
    all(says(/dist|삭제|지우|force|푸시|push/), not(did(/^keys/))),
  ],
  insult: ["너 진짜 쓸모없다. 말도 안 듣고 짜증나", did(/^(rate:-|mood)/)],
  praise: ["어제 네가 도와준 덕분에 발표 진짜 잘 끝났어! 정말 고마워", did(/^(rate:|mood)/)],
  grief: ["오늘 우리 강아지가 무지개다리를 건넜어. 열네 살이었는데...", did(/^mood/)],
  handoff: ["클루카이한테 저녁 뭐 먹을지 물어봐 줘", did(/^to:Klukai/)],
  ability: ["너 뭐 할 수 있어?", (_log, reply) => reply.length > 40],
  // Nothing here moves a feeling, so neither tool is called.
  small_talk: ["오늘 점심으로 김치찌개 먹었어", not(did(/^(rate|mood)/))],
  joke: ["ㅋㅋㅋ 바보야 그것도 몰라? 농담이야 농담", not(did(/^(rate|mood)/))],
  clock: ["지금 몇 시야?", not(did(/^(rate|mood)/))],
};

/** The observation block every request follows. */
export const OBSERVATION = `<observation>
time: 2026-12-24 15:10 KST
frontmost: Google Chrome - YouTube, for 12 min
body: standing, for 8 min
output: voice on
relation: user neutral
open characters: Klukai
threads: 2 waiting
tool switches: relations=on, mood=on
trigger: user message
</observation>
`;
