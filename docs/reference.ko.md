# Agent Deck 상세 문서

[English](reference.md) | **한국어** · [README](../README.ko.md)로 돌아가기

README에 싣지 않은 세부 내용입니다: 각 키의 정확한 동작, 창 찾는 방식, hook, Codex·agy, 디버그, 동작 원리, 문제 해결, 소스 구조.

## 키 상세

### Agent Session

- 키 위의 이름은 Claude를 시작한 폴더 이름입니다. hook을 설치했다면 세션을 시작하기 전에 `AGENT_DECK_LABEL=원하는이름`을 설정해 바꿀 수 있습니다.
- 작업 중에는 경과 시간이 표시되고, hook이 있으면 실행 중인 툴도 함께 나옵니다: `1:23 · Bash`.
- 완료된 턴은 키를 누르기 전까지(누르면 "확인함"으로 표시되고 잠듭니다), 또는 15분이 지나기 전까지 `DONE`으로 남습니다.
- 고정하지 않은 키들은 왼쪽 위부터 오른쪽, 아래 순서로 세션이 열린 순서대로 채워집니다. 세션이 끝나면 키가 비고 뒤 세션들이 당겨집니다.
- 고정: 속성 창의 **고정할 프로젝트**에 프로젝트 폴더 이름을 적습니다. 이름 일부만 일치해도 됩니다.

### Next Waiting

- 기다리는 세션이 없으면 `0` **ALL CLEAR**, 있으면 세션 수와 **WAITING**, 가장 급한 세션 이름. 승인·질문 대기가 있으면 주황색으로 깜빡이고, 확인 안 한 완료만 있으면 초록색입니다.
- 순서: 승인·질문·입력 대기 → 오류 → 확인하지 않은 완료. 같은 등급이면 오래된 것부터.
- 누르면 그 세션을 확인함으로 표시하므로, 연달아 누르면 급한 순서대로 하나씩 돌아볼 수 있습니다.

### System Monitor

CPU 사용률(막대 + 최근 36초 그래프)과 RAM 사용률(막대 + 사용/전체 GB)을 1초마다 갱신합니다. 50% 미만 초록, 80% 미만 주황, 그 이상 빨강.

### Claude App

- 실행 여부 점은 키가 보이는 동안 5초마다 확인합니다.
- Microsoft Store 버전과 설치 파일 버전(`%LOCALAPPDATA%\AnthropicClaude`)을 모두 찾습니다. 터미널에서 도는 Claude Code도 `claude.exe`인데, 설치 경로와 창 유무로 구분합니다.
- 앱이 꺼져 있거나 트레이로 숨어 있으면 실행하고 창이 뜰 때까지 최대 10초 기다립니다.

### Claude Here

- **폴더**: ① 포커스된 파일 탐색기 창의 현재 폴더(하위 폴더 하나만 선택했으면 그 폴더) ② 마우스 커서 아래의 탐색기 창 ③ 바탕화면이면 바탕화면 폴더 ④ 키 설정의 기본 폴더 ⑤ 사용자 홈 폴더. 빠른 액세스나 내 PC 같은 가상 위치는 건너뜁니다. Windows 11 탐색기 탭은 UI Automation으로 구분합니다.
- **자동 마운트**: WSL은 고정 로컬 드라이브만 자동으로 마운트합니다. WSL이 폴더 경로를 변환하지 못하면(`wslpath` 실패) 드라이브나 공유를 먼저 `drvfs`로 마운트합니다. `wsl -u root`로 실행하므로 암호를 묻지 않습니다. 드라이브 `X:\...`는 `/mnt/x`, 공유 `\\서버\공유\...`는 `/mnt/서버-공유`에 마운트하며, WSL이 종료될 때까지 유지됩니다.
- **실행 명령**: `wt.exe -w new new-tab --title "claude: <폴더>" wsl.exe --cd <리눅스 경로> -- bash -lic claude`. 기본 프로필 모양의 새 Windows Terminal 창이 열립니다. Windows Terminal이 없으면 일반 콘솔 창에서 `wsl.exe`를 실행합니다.
- **환경**: 터미널은 플러그인의 환경이 아니라 로그온 직후와 같은 깨끗한 환경(레지스트리의 시스템·사용자 변수)으로 시작합니다. 그러지 않으면 Stream Deck을 띄운 쪽의 환경변수가 새 터미널마다 따라 들어갑니다.
- **전체 화면 인터페이스**: Claude Code 설정에 `"tui": "fullscreen"`이 있으면 키가 `CLAUDE_CODE_NO_FLICKER=1`을 넣어 claude를 시작합니다. Claude Code는 시작 실패가 두 번 쌓이면 전체 화면 인터페이스를 스스로 끄는데, 그러면 프롬프트가 아래에 고정되지 않습니다. 이 변수는 Claude Code가 안내하는 우회 방법이며 세션에서 `/tui fullscreen`을 입력하는 것과 같습니다.
- **설정**: 기본 폴더, WSL 배포판(비우면 기본 배포판), 터미널 프로필(새 창의 모양용), 새 창 대신 마지막에 쓴 창의 탭으로 열기, claude가 끝나도 셸 열어 두기.
- 새 세션은 1~2초 안에 Agent Session 키에 나타납니다. Claude가 폴더 신뢰 확인을 띄워 둔 상태에서도 나타납니다.

### Codex Here / agy Here

- Claude Here와 같은 스크립트(`claude-here.ps1 -Agent codex|agy`)입니다. 폴더 고르는 순서(①~⑤), 자동 마운트, 새 Windows Terminal 창에서 WSL 실행까지 같고, WSL 안에 `codex` / `agy`가 설치돼 있어야 합니다.
- **실행 명령**: `wt.exe -w new new-tab --title "codex: <폴더>" wsl.exe --cd <리눅스 경로> -- env AGENT_DECK_AGENT=codex AGENT_DECK_TAB=<id> bash -lic "codex <추가 인자>"`. 두 변수가 터미널의 표식입니다. 프로세스 감시가 이 `wsl.exe`를 찾아 바로 키를 만들고(키의 프로세스 ID가 이 `wsl.exe`라서 누르면 그 탭을 찾고, 탭의 세션이 끝나면 키도 사라짐), WSL 안의 hook이 `AGENT_DECK_TAB`을 함께 보내 이벤트가 그 키로 들어갑니다.
- **설정**: 기본 폴더, WSL 배포판, 추가 인자(예: `--model <이름>`, `;`는 쓸 수 없음), 터미널 프로필, 탭으로 열기, 셸 유지(켜면 셸을 닫을 때까지 키가 남음).
- 키는 Codex가 연보라, agy가 하늘색입니다.

### WSL Here

- 역시 같은 스크립트(`claude-here.ps1 -Agent shell`)라 폴더 고르는 순서와 마운트가 같지만, 아무것도 실행하지 않습니다. `wt.exe -w new new-tab --title "wsl: <폴더>" wsl.exe --cd <리눅스 경로>`로 그 폴더에서 배포판의 기본 로그인 셸을 엽니다. 표식이 없으므로 세션 키는 생기지 않습니다.
- **설정**: 기본 폴더, WSL 배포판, 터미널 프로필, 탭으로 열기.
- 키는 초록색입니다.

## 창을 찾는 순서

세션 키를 누르면 다음 순서로 창을 찾습니다.

1. hook이 터미널 제목에 넣은 표식 `[cc:xxxxxxxx]`가 있는 창 또는 Windows Terminal 탭 (hook 설치 시, 가장 정확)
2. 세션 프로세스가 붙어 있는 콘솔의 제목. Claude Code가 제목을 `◐ 대화 요약` 식으로 바꿔 두므로, 같은 제목의 터미널 창이나 Windows Terminal 탭을 찾아 그 탭을 선택합니다. 탐색기나 시작 메뉴에서 띄운 터미널, 창이 여러 개인 Windows Terminal에서도 맞는 탭으로 갑니다.
3. 세션 프로세스의 부모 체인에서 창을 가진 첫 프로그램(Windows Terminal, conhost, VS Code 등). explorer.exe 같은 셸·시스템 프로세스는 건너뜁니다. 창까지만 찾고 탭은 고르지 못합니다.
4. 프로젝트 이름이 제목에 들어간 터미널 창 (프로세스 ID가 없는 세션용 최선 노력: WSL의 Codex)

창을 못 찾거나 Windows가 전환을 거부하면 키에 ⚠가 잠깐 뜹니다.

## Hook

hook 없이도 기본 기능은 다 됩니다. hook을 설치하면 승인과 질문의 구분, 툴 이름, 오류 상태가 추가되고, 터미널 제목에 `[cc:xxxxxxxx]` 표식이 들어가 제목이 같은 세션들도 구분합니다.

**Windows (PowerShell)**

```powershell
node hooks\windows\install.mjs
```

- `%USERPROFILE%\.claude\agent-deck\`에 스크립트를 복사하고 `%USERPROFILE%\.claude\settings.json`에 hook을 추가합니다. 다른 도구의 hook과 기존 설정은 그대로 두고, 바꾸기 전에 백업 파일을 만듭니다. 다시 실행해도 중복되지 않습니다.
- hook은 셸 없이 `node.exe`를 직접 실행하는 exec form이라 Git Bash가 있든 없든 동작합니다.
- `CLAUDE_CODE_DISABLE_TERMINAL_TITLE=1`도 설정합니다. Claude Code가 터미널 제목을 덮어쓰면 표식이 사라지기 때문입니다. 원래 제목을 유지하려면 `--keep-title`을 붙입니다(이 경우 탭은 콘솔 제목으로 찾습니다).
- 실행 중인 세션은 재시작해야 hook이 적용됩니다.
- 제거: `node hooks\windows\install.mjs --uninstall`

**WSL (WSL 안에 설치한 Linux용 claude)**

```bash
cd /mnt/c/<저장소 경로>/hooks/wsl
bash install.sh
```

- `~/.claude/agent-deck/`에 스크립트를 복사하고 `~/.claude/settings.json`에 hook을 추가합니다. 기존 설정은 그대로 두고 백업 파일을 만듭니다.
- 마지막에 플러그인 연결을 확인합니다. `transport: win`이 나오면 `~/.bashrc`에 `export AGENT_DECK_TRANSPORT=win`을 넣어두면 매번 한 단계를 건너뜁니다.
- WSL2 기본(NAT) 네트워킹에서는 WSL에서 Windows의 `127.0.0.1`에 닿지 않아 Windows 쪽 `curl.exe`를 interop으로 호출합니다. mirrored 네트워킹이면 WSL의 curl로 바로 보냅니다. 둘 다 자동으로 시도합니다.
- 제거: `bash install.sh --uninstall`

## Codex와 agy

Codex와 agy(Antigravity CLI) 세션도 각자 키를 받고, 마스코트는 Codex가 연보라, agy가 하늘색입니다. 세션의 터미널이 시작되면 키가 생기고 끝나면 사라지며, 무엇을 하는지는 각 에이전트의 hook으로 받습니다.

### WSL (Codex Here / agy Here)

- **키**: 표식이 붙은 `wsl.exe`로 만듭니다([Codex Here / agy Here](#codex-here--agy-here) 참고). WSL 셸에서 직접 실행한 에이전트는 표식이 없어서 첫 hook 이벤트 때 키가 생기고, 누르면 제목에 프로젝트 이름이 들어간 창을 찾으며, 12시간 동안 이벤트가 없으면 지워집니다(Codex는 `SessionEnd` 때도 지워짐).
- **hook**은 WSL 안에서 설치합니다.

```bash
bash hooks/wsl/install.sh --agents codex,agy        # Claude까지 함께: --agents all
bash hooks/wsl/install.sh --uninstall --agents codex,agy
```

- `codex-hook.sh` / `agy-hook.sh`를 `~/.claude/agent-deck/`에 복사하고 `~/.codex/hooks.json`(또는 `$CODEX_HOME`)과 agy의 `~/.gemini/config/hooks.json`에 등록합니다. 다른 hook은 그대로 두고 먼저 백업을 남기며, 다시 실행해도 중복되지 않습니다. Codex는 다음 실행 때 새 hook을 검토할지 한 번 묻습니다.
- hook은 Claude WSL hook처럼 플러그인에 보냅니다(미러 네트워킹이면 WSL의 curl, 아니면 interop로 Windows `curl.exe`, 백그라운드). 실패하면 이벤트를 플러그인의 **inbox** 폴더 `%USERPROFILE%\.claude\agent-deck\inbox`에 파일로 남기고, 플러그인이 바로 읽어 갑니다(`src/inbox.ts`, 10분이 지난 파일은 버림).
- **snap으로 설치한 agy**(`snap install antigravity-cli`): snap은 자기만의 홈(`~/snap/antigravity-cli/common`)을 쓰고, Windows 프로그램을 실행하거나 Windows의 `127.0.0.1`에 닿을 수 없습니다. 설치 스크립트가 그 홈을 찾아 agy의 hook과 스크립트 사본을 거기에 두고, inbox로만 보내도록 설정합니다. WSL 안의 agy는 처음에 로그인 화면이 뜨니 한 번 로그인하세요.
- **Codex 백그라운드 서버**는 WSL에도 있습니다. 이때 hook에는 처음 띄운 터미널의 `AGENT_DECK_TAB`이 들어 있으므로, hook이 `daemon`이라고 알리고(`/proc`을 따라 가장 가까운 `codex`를 찾아 `app-server`인지 확인) 플러그인이 Windows에서처럼 폴더로 WSL 터미널에 연결합니다.

### Windows

- **프로세스 감시(설정 불필요)**: `scripts/agent-watch.ps1`이 플러그인과 함께 돌며 2초마다 `codex.exe` / `agy.exe`(와 표식이 붙은 `wsl.exe`)를 찾습니다. 터미널 세션은 시작하자마자 실행한 폴더 이름으로 키가 생기고, 프로세스가 끝나면 사라집니다. 제외: Codex 데스크톱 앱과 VS Code 확장(`codex app-server` …), `codex exec`, `agy -p`, `agy acp`, 콘솔이 없는 프로세스, 에이전트의 하위 작업 프로세스. hook이 없으면 키가 계속 자는 상태로 보이지만, 누르면 프로세스 ID로 창을 찾아갑니다.
- **hook**:

```powershell
node hooks\windows\install.mjs --agents codex,agy        # Claude까지 함께: --agents all
node hooks\windows\install.mjs --uninstall --agents codex,agy
```

- `codex-hook.mjs` / `agy-hook.mjs`와 작은 `.cmd` 래퍼를 `%USERPROFILE%\.claude\agent-deck\`에 복사하고, `%USERPROFILE%\.codex\hooks.json`(또는 `%CODEX_HOME%`)과 `%USERPROFILE%\.gemini\config\hooks.json`에 등록합니다. 다른 hook은 그대로 두고 먼저 백업을 남기며, 다시 실행해도 중복되지 않습니다. `config.toml`과 그 안의 `notify` 줄은 건드리지 않습니다.
- **어느 키인지**: hook은 자신을 실행한 프로세스 ID를 보내고, 플러그인은 세션의 첫 이벤트 때 거기서 위로 올라가 `codex.exe` / `agy.exe` 프로세스를 찾습니다(`scripts/agent-pid.ps1`, 세션당 한 번, 약 1초). 그래서 hook 이벤트가 프로세스 감시가 만든 키로 들어갑니다. 데스크톱 앱이나 헤드리스 실행의 hook은 키를 받지 않고, 하위 에이전트는 부모 세션의 키로 보고됩니다.
- **Codex 백그라운드 서버**: Codex 터미널은 대화를, 그래서 hook도, 공용 백그라운드 서버(`codex app-server --listen`, 처음 실행한 `codex`가 띄우고 그 뒤에도 남음)에서 실행합니다. 이 프로세스 체인으로는 어느 터미널인지 알 수 없으므로, 같은 폴더에서 시작한 Codex 터미널에 연결합니다. 한 폴더에 터미널이 둘이면 시작한 순서대로입니다. Codex 터미널이 없는 세션은 키를 받지 않습니다. `--cd <다른 폴더>`로 시작한 Codex는 아직 세션이 없는 터미널이 그것 하나일 때만 연결됩니다.

### 공통

- **Codex**는 새 hook을 검토한 뒤에만 실행합니다. 다음 실행 때 검토가 필요한 hook이 있다고 알려 주니(또는 `/hooks`) Agent Deck 항목을 한 번 신뢰해 주세요.
- 쓰는 이벤트: Codex `SessionStart`, `UserPromptSubmit`, `PreToolUse`, `PermissionRequest`, `PostToolUse`, `Stop`, `Interrupt`, `SessionEnd` / agy `SessionStart`, `PreInvocation`, `PreToolUse`, `Stop`. Codex는 승인 요청을 `APPROVE?`, `request_user_input`을 `QUESTION`으로 보여 줍니다. agy에는 승인 이벤트가 없어 승인 대기 중에도 작업 중으로 보입니다. agy의 API 오류는 `ERROR`, 취소한 턴은 잠든 상태로 돌아갑니다. agy는 첫 프롬프트 전에는 아무 이벤트도 보내지 않습니다.
- 툴 이름을 받는 `PreToolUse` hook은 agy 1.5.30 이상에만 등록합니다. 그 전 버전은 hook의 빈 응답을 "거부"로 읽습니다.
- agy는 hook마다 끝나기를 기다립니다(Windows에서 한 번에 약 0.15초, WSL hook은 바로 답함).
- **예전 설정**: 기존 Codex `notify` 프로그램도 계속 동작하지만 턴 종료(`DONE`)만 알 수 있습니다: WSL의 `~/.codex/config.toml`에 `notify = ["/home/<사용자>/.claude/agent-deck/codex-notify.sh"]`. Codex는 `notify`를 한 줄만 받고 다른 도구(Codex 데스크톱 앱의 컴퓨터 사용 등)가 이미 쓰고 있을 수 있으며, 위의 hook이 그 역할을 대신합니다.

## 동작 확인과 디버그

```powershell
npm run simulate          # 가짜 세션이 작업 → 승인 대기 → 완료로 바뀜
npm run simulate -- end   # 가짜 세션 제거
```

- `http://127.0.0.1:39217/state`: 플러그인이 알고 있는 세션 목록(JSON). `pid`가 있으면 세션 레지스트리에서 찾은 세션입니다.
- 창 이동 재현: `curl -X POST http://127.0.0.1:39217/focus -d "{\"pid\":1234}"` (또는 `{"key":"claude:..."}`, `{"label":"프로젝트"}`). 키를 누른 것과 같은 경로로 창을 띄우고 `ok`, 스크립트 종료 코드 `code`(0 성공, 1 못 찾음, 2 전환 거부), 소요 시간 `ms`를 돌려줍니다.
- Claude App / Claude Here 재현: `curl -X POST http://127.0.0.1:39217/press -d "{\"action\":\"claudeapp\"}"`, `curl -X POST http://127.0.0.1:39217/press -d "{\"action\":\"claudehere\",\"settings\":{\"defaultFolder\":\"C:/work\"}}"`. Claude Here의 `detail`에는 고른 폴더, 고른 이유(`source`), WSL 경로, 마운트 여부가 들어 있습니다. Codex Here / agy Here / WSL Here는 `"action":"codexhere"` / `"agyhere"` / `"wslhere"`.
- hook이 어느 에이전트 프로세스 것인지: `powershell -File com.hbyi.agentdeck.sdPlugin\scripts\agent-pid.ps1 -ProcessId <pid> -Agent codex`가 `pid=…`, `hidden=<이유> pid=…`, `none` 중 하나를 출력합니다. 프로세스 감시만 따로: `powershell -File com.hbyi.agentdeck.sdPlugin\scripts\agent-watch.ps1`이 에이전트 프로세스가 시작·종료될 때마다 JSON 한 줄을 출력합니다.
- 스크립트를 직접 시험할 때는 `-DryRun`을 붙이면 아무것도 실행하지 않고 고른 폴더와 실행할 명령만 출력합니다: `powershell -File com.hbyi.agentdeck.sdPlugin\scripts\claude-here.ps1 -DryRun`, `… claude-here.ps1 -Agent agy -DryRun`, `… claude-here.ps1 -Agent shell -DryRun`
- 웹 페이지가 보내는 POST(`Origin` 헤더가 있는 요청)는 403으로 거부합니다. hook과 curl은 영향이 없습니다.
- 플러그인 로그: `com.hbyi.agentdeck.sdPlugin/logs/`. 창 이동은 `focused ...` / `could not focus ...`, Claude Here는 `claude started: folder=...`, Codex/agy 프로세스는 `agy started: pid ... in ...`, hook 세션은 `... runs in pid N` 또는 `... gets no key (이유)` 줄로 남습니다.

## 동작 원리

세션을 아는 경로가 두 가지이고, 둘 다 같은 세션 저장소로 합쳐집니다.

```
[Windows] claude.exe ──┬─ ~/.claude/sessions/<pid>.json ──(1초 폴링)──> Stream Deck 플러그인 (Node)
                       │    pid, cwd, status(busy/idle/waiting)         127.0.0.1:39217
                       └─ hook ──> agent-deck-hook.mjs ──POST──>              │
                            └─ 터미널 제목을 "프로젝트 [cc:세션ID]"로            ├─ 키 그리기 (마스코트)
                                                                              │
[WSL] claude ──hook──> agent-deck-hook.sh ──curl.exe(interop)──>              │
                                                                              │
codex.exe / agy.exe ── agent-watch.ps1 (프로세스 시작·종료, 2초) ────────────>│
wsl.exe (Codex Here / agy Here, AGENT_DECK_TAB 표식) ── 같은 감시 ───────────>│
[WSL] codex / agy ──hook──> codex-hook.sh / agy-hook.sh ──curl.exe 또는 inbox 파일
                   └─ hook ──> codex-hook.mjs / agy-hook.mjs ──POST /codex, /agy
                               (첫 이벤트: agent-pid.ps1이 프로세스를 찾음)    │
                       키 누름 → focus-window.ps1 → [cc:세션ID] 제목의 창/탭 → PID의 콘솔 제목과 같은 창/탭 → PID의 부모 체인에서 창
```

- **세션 레지스트리(hook 없이 동작)**: Claude Code 2.1.119 이상은 실행 중인 세션을 `~/.claude/sessions/<pid>.json`에 기록합니다(`status`: `busy` / `idle` / `waiting`). 플러그인이 이 폴더를 1초마다 읽어 세션을 찾고, 죽은 PID는 무시합니다. 키에는 터미널에서 실행한 세션(`entrypoint: cli`)만 올립니다. Claude 데스크톱 앱이 내부적으로 띄우는 Claude Code 프로세스(`entrypoint: claude-desktop`)는 화면에서 닫은 뒤에도 백그라운드에 남아 있어서 제외합니다. 바꾸려면 `src/config.ts`의 `HIDDEN_ENTRYPOINTS`를 고칩니다.
- **hook**: 툴 이름, 승인/질문 구분, 오류 상태를 추가하고 터미널 제목에 표식을 넣습니다. hook 이벤트가 레지스트리보다 새로우면 hook 쪽 상태가 우선합니다.
- **Codex / agy**: 프로세스 감시가 레지스트리 역할(실행 중인 프로세스마다 키 하나)을, 각 에이전트의 hook이 hook 역할을 합니다. [Codex와 agy](#codex와-agy) 참고.
- 마스코트는 이미지 파일 없이 `src/mascot.ts`에서 셀 단위로 합성해 SVG로 그립니다. 키 이미지는 내용이 바뀔 때만 장치로 보냅니다.

## 문제 해결

| 증상 | 확인할 것 |
| --- | --- |
| 키가 전혀 안 바뀜 | `npm run simulate`로 플러그인부터 확인. 되면 `http://127.0.0.1:39217/state`에 세션이 있는지 확인. 없으면 `~/.claude/sessions/*.json`이 생기는지(Claude Code 2.1.119 이상, Windows 버전) 확인. WSL의 Linux용 claude라면 `bash install.sh`를 다시 돌려 연결 확인 결과를 봅니다. |
| 키는 바뀌는데 눌러도 창이 안 옴 (키에 ⚠ 표시) | 플러그인 로그의 `could not focus ... exit N` 줄을 봅니다. 1 = 창을 못 찾음, 2 = 찾았지만 Windows가 전환을 거부. `POST /focus`로 같은 동작을 재현할 수 있습니다. hook을 설치했다면 창 제목에 `[cc:...]`가 보이는지, `CLAUDE_CODE_DISABLE_TERMINAL_TITLE`이 적용됐는지, 세션을 재시작했는지 확인. hook 없이 쓸 때는 `/state`의 `pid`가 실제 claude 프로세스인지 확인. |
| 눌러도 아무 일이 없고 ⚠도 안 뜸 | 0.2.0까지는 탐색기에서 띄운 터미널의 부모 체인이 explorer.exe에서 끝나 바탕화면을 "포커스"하고 성공으로 끝났습니다. 0.2.1부터는 콘솔 제목으로 찾고 셸 프로세스는 건너뜁니다. 새 빌드로 플러그인을 다시 띄웠는지 확인하세요. |
| 창은 오는데 다른 탭이 보임 | 콘솔 제목이 같은 세션이 둘 이상이면(예: 둘 다 `✳ Claude Code`) 먼저 찾은 탭으로 갑니다. hook을 설치하면 `[cc:...]` 표식으로 구분합니다. |
| 창이 앞으로 안 오고 작업표시줄만 깜빡임 | Windows의 포커스 가로채기 방지 때문입니다. 스크립트가 여러 방법을 차례로 시도하고, 그래도 안 되면 종료 코드 2로 끝나 키에 ⚠가 표시됩니다. |
| Claude Here가 엉뚱한 폴더(홈)에서 열림 | 누르는 순간 탐색기 창이 포커스돼 있지 않았거나 가상 폴더(빠른 액세스, 내 PC)였습니다. 로그의 `claude started: folder=... source=...`에서 `source`가 `focused` / `cursor` / `default` / `home` 중 무엇인지 확인하고, 탐색기 창을 한 번 클릭한 뒤 누르거나 기본 폴더를 설정하세요. |
| Claude Here에 ⚠ 표시 | 로그의 `could not start claude here` 줄에 이유가 있습니다. 대부분 마운트 실패입니다(NAS가 꺼져 있음, Google Drive 미실행). `wsl -u root -e mount -t drvfs X: /mnt/x`를 직접 실행하면 원래 오류 메시지를 볼 수 있습니다. |
| Claude Here로 열었는데 세션 키가 안 생기거나, 새 터미널이 흑백으로 나옴 | 0.3.0까지는 새 터미널이 플러그인의 환경을 그대로 물려받았습니다. Stream Deck을 Claude Code 세션 안의 셸에서 띄운 경우, 새 claude가 그 세션의 하위 세션으로 떠서 등록되지 않았고(키가 안 생김) `NO_COLOR`도 따라 들어갔습니다. 0.3.1부터는 깨끗한 로그온 환경으로 터미널을 띄웁니다. 그래도 생기면 Stream Deck을 종료하고 시작 메뉴에서 다시 실행하세요. |
| Claude App에 ⚠ 표시 | Claude 데스크톱 앱이 설치돼 있지 않거나, 실행 후 10초 안에 창이 뜨지 않았습니다. 로그의 `could not bring up the Claude app` 줄을 확인하세요. |
| 포트 충돌 | 플러그인 로그에 "already in use"가 있으면 `src/config.ts`의 포트와 hook의 `AGENT_DECK_PORT`를 같은 값으로 바꿉니다. |
| 열어 둔 적 없는 세션이 키에 뜸 | 0.2.1까지는 Claude 데스크톱 앱이 백그라운드로 유지하는 Claude Code 프로세스도 세션으로 잡혔습니다. 지금은 제외합니다. 그래도 뜨면 `http://127.0.0.1:39217/state`에서 그 세션의 `pid`를 보고, `~/.claude/sessions/<pid>.json`의 `entrypoint` 값을 확인해 `HIDDEN_ENTRYPOINTS`에 추가하세요. |
| 끝낸 세션이 키에 남아 있음 | 레지스트리나 프로세스 감시로 찾은 세션은 프로세스가 사라지면 바로 지워집니다. hook만으로 알던(WSL) 세션은 12시간 동안 아무 이벤트가 없으면 자동으로 지워지고, 플러그인 재시작으로도 비울 수 있습니다. |
| Codex / agy 세션에 키가 안 생김 | 로그에 `watching for codex / agy processes`와 `... started: pid`가 있는지 보세요. 터미널 세션만 대상이며 Codex 데스크톱 앱, `codex exec`, `agy -p`는 일부러 뺍니다. 감시가 계속 재시작되면(`agent watcher exited`) `scripts\agent-watch.ps1`을 직접 실행해 오류를 확인하세요. |
| Codex / agy 키가 일하는 중에도 계속 잠 | hook이 실행되지 않고 있습니다. Codex: hook을 한 번 신뢰해야 합니다(`/hooks` 또는 시작할 때 뜨는 검토 안내). agy: `%USERPROFILE%\.gemini\config\hooks.json`에 `agent-deck` 항목이 있는지, 설치 스크립트가 적은 `node` 경로가 맞는지 확인하세요. 로그에 `/codex`, `/agy` 처리 줄이 있는지도 보세요. |
| agy가 승인을 묻는데 키는 작업 중 | agy에는 승인용 hook이 없어 아직 구분할 수 없습니다. |
| Codex Here / agy Here로 연 터미널이 바로 닫히거나 `command not found` / `node: not found` | WSL 안에 에이전트가 설치돼 있지 않습니다. `codex`는 리눅스용이어야 합니다. `bash -lic 'command -v codex'`가 `/mnt/c/...` 경로를 보이면 Windows npm 실행 파일이라 Windows node가 필요해 실패합니다. WSL에 설치하세요(`sudo apt install nodejs npm`, `sudo npm i -g @openai/codex`). agy는 WSL에 설치하고 한 번 로그인하세요. 오류를 보려면 셸 유지를 켜 두세요. |
| WSL의 Codex / agy 키가 계속 잠 | WSL 안에서 `bash hooks/wsl/install.sh --agents codex,agy`를 실행하고 에이전트를 다시 시작하세요. Codex는 hook을 신뢰해야 합니다. 로그에 `(WSL) ->` 줄이 있는지 보고, snap agy라면 작업 중에 `%USERPROFILE%\.claude\agent-deck\inbox`에 파일이 생기는지 확인하세요. |
| 플러그인이 로드되지 않음 | Stream Deck 앱 버전(7.0 이상)과 `%ProgramFiles%\Elgato\StreamDeck\node\`에 `node20.exe`가 있는지 확인. manifest의 `Nodejs.Version`은 `"20"`입니다. `npx streamdeck restart`가 안 먹으면 Stream Deck 앱을 종료 후 다시 실행합니다. |

## 개발자 모드 없이 설치하기

`npm run link`는 Stream Deck 플러그인 폴더에 저장소를 가리키는 심볼릭 링크를 만듭니다. 개발자 모드(Windows 설정 → 시스템 → 개발자용)가 꺼져 있으면 정션으로 대신하고 Stream Deck 앱을 재시작합니다.

```powershell
New-Item -ItemType Junction -Path "$env:APPDATA\Elgato\StreamDeck\Plugins\com.hbyi.agentdeck.sdPlugin" -Target "<저장소 폴더>\com.hbyi.agentdeck.sdPlugin"
```

링크는 저장소 폴더를 직접 가리키므로 설치 후 폴더를 옮기면 안 됩니다. Stream Deck 7.0에서는 `npx streamdeck restart com.hbyi.agentdeck`가 새로 연결한 플러그인을 띄우지 않을 때가 있는데, 앱을 재시작하면 됩니다.

## 개발

```powershell
npm test          # 단위 테스트 (node:test)
npm run build     # com.hbyi.agentdeck.sdPlugin/bin/plugin.js 생성
npm run watch     # 저장할 때마다 빌드 + 플러그인 재시작 시도
npm run validate  # Stream Deck 패키지 검증
npm run pack      # 배포용 .streamDeckPlugin 파일 생성
```

```
src/
  plugin.ts            진입점: 서버 시작, 레지스트리 감시, 액션 등록
  sessions.ts          hook 이벤트 + 레지스트리 → 세션 상태 (순서 뒤바뀐 이벤트 무시, 둘의 병합 규칙)
  registry.ts          ~/.claude/sessions/*.json 읽기, PID 생존 확인, 폴링
  server.ts            127.0.0.1:39217, POST /claude·/codex·/agy, POST /focus·/press(디버그), GET /state
  agent-watch.ts       agent-watch.ps1 유지: Codex / agy 프로세스 → 키
  hook-router.ts       Codex / agy hook → 에이전트 프로세스(agent-pid.ts, agent-pid.ps1) → 세션 저장소
  agent-here.ts        Codex Here / agy Here / WSL Here 설정 → claude-here.ps1 인자, 실행
  inbox.ts             WSL 에이전트가 파일로 남긴 hook 이벤트 읽기 (%USERPROFILE%\.claude\agent-deck\inbox)
  deck.ts              키 ↔ 세션 배정, 그리기, 키 누름 처리, 500ms 애니메이션 tick
  render.ts            모든 키의 이미지(SVG)
  mascot.ts            픽셀 마스코트 장면(상태별 프레임) → SVG rect
  sysmon.ts            CPU/RAM 샘플링
  powershell.ts        scripts/*.ps1 실행 (인자 조립, 종료 코드·출력·소요 시간 수집)
  focus.ts             세션 창 찾기 호출 (Windows)
  claude-app.ts        Claude 데스크톱 앱 실행 여부 판별, 앞으로 가져오기
  claude-here.ts       Claude Here 설정 → 스크립트 인자, 실행
  actions/             Agent Session, Next Waiting, System Monitor, Claude App, Claude Here, Codex Here, agy Here, WSL Here 액션
com.hbyi.agentdeck.sdPlugin/
  manifest.json
  scripts/agent-deck-win.ps1 공용: 창 찾기·포커스(C#), 콘솔 제목, 커서 아래 창, Windows Terminal 탭 선택
  scripts/focus-window.ps1   제목 표식 / 콘솔 제목 / PID 부모 체인 / 프로젝트 이름으로 창·탭 찾아서 앞으로
  scripts/claude-app.ps1     Claude 데스크톱 앱 창 포커스, 없으면 실행
  scripts/explorer-folder.ps1 공용: 포커스된 탐색기 폴더 (탭, 선택, 커서, 바탕화면, 기본 폴더)
  scripts/claude-here.ps1    탐색기 폴더 결정 → 필요하면 WSL 마운트 → wt/wsl로 claude / codex / agy 실행 또는 셸 열기
  scripts/agent-proc.ps1     공용: 어떤 codex.exe / agy.exe가 터미널 세션인지
  scripts/agent-watch.ps1    codex / agy 프로세스(와 표식 붙은 wsl.exe) 시작·종료 보고 (JSON 줄)
  scripts/agent-pid.ps1      hook의 부모 프로세스 → 그 codex.exe / agy.exe 프로세스
  ui/session-slot.html       Agent Session 키 속성 창 (고정할 프로젝트)
  ui/claude-here.html        Claude Here 키 속성 창 (기본 폴더, 배포판, 프로필, 탭으로 열기, 셸 유지)
  ui/agent-here.html         Codex Here / agy Here 키 속성 창 (기본 폴더, 배포판, 추가 인자, 프로필, 탭으로 열기, 셸 유지)
  ui/wsl-here.html           WSL Here 키 속성 창 (기본 폴더, 배포판, 프로필, 탭으로 열기)
hooks/windows/         Windows 네이티브 Claude Code hook, Codex / agy hook, Codex notify, 설치 스크립트(--agents)
hooks/wsl/             WSL Claude Code / Codex / agy hook, Codex notify, 설치 스크립트(--agents)
tests/                 node:test 단위 테스트 (npm test)
tools/simulate.mjs     가짜 세션으로 키 확인
docs/                  이 상세 문서, README 사진, 설계 메모
```

### 다음에 해볼 만한 것

- **키로 권한 승인**: `PermissionRequest`를 HTTP hook으로 플러그인에 직접 보내고, 키 누름으로 allow/deny 응답을 돌려주면 됩니다. hook이 응답을 기다리는 동안 Claude가 멈춰 있으므로 타임아웃 처리가 핵심입니다.
- **Mac 지원**: `focus.ts`에 macOS 분기만 추가하면 됩니다. tmux를 쓴다면 hook에서 `$TMUX_PANE`을 함께 보내고 `tmux switch-client`로 전환하는 방식이 가장 깔끔합니다.
- **Stream Deck+ 다이얼**: 돌려서 세션 순환, 눌러서 이동.
