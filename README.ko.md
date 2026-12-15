# Agent Deck

[English](README.md) | **한국어**

Stream Deck 키 하나에 Claude Code·Codex·agy(Antigravity CLI) 세션 하나를 보여주는 Windows용 플러그인입니다. 픽셀 마스코트가 세션이 하는 일에 맞춰 움직이고(Claude 주황, Codex 연보라, agy 하늘색), 키를 누르면 그 세션의 터미널 창으로, Windows Terminal이면 해당 탭까지 바로 이동합니다.

<p align="center">
  <img src="docs/images/agent-deck.jpg" alt="Stream Deck 위의 Agent Deck: CPU/RAM 키, 자는 세션, 작업 중인 세션" width="720">
</p>

[CodeIsland](https://github.com/wxtsky/CodeIsland)에서 영감을 받았습니다.

## 기능

| | 키 | 표시 | 누르면 |
| --- | --- | --- | --- |
| <img src="docs/images/keys/session-working.svg" width="64" alt="Agent Session 키"> | **Agent Session** | 세션 하나: 프로젝트 이름, 마스코트, 상태 | 그 세션의 터미널 창이나 탭으로 이동 |
| <img src="docs/images/keys/next-waiting.svg" width="64" alt="Next Waiting 키"> | **Next Waiting** | 나를 기다리는 세션 수 | 가장 급한 세션으로 이동 |
| <img src="docs/images/keys/system-monitor.svg" width="64" alt="System Monitor 키"> | **System Monitor** | CPU, RAM 사용량 | 작업 관리자 열기 |
| <img src="docs/images/keys/claude-app-running.svg" width="64" alt="Claude App 키"> | **Claude App** | Claude 데스크톱 앱 실행 여부 | 앱을 앞으로 가져오기, 꺼져 있으면 실행 |
| <img src="docs/images/keys/claude-here.svg" width="64" alt="Claude Here 키"> | **Claude Here** | 프롬프트가 그려진 폴더 | 포커스된 탐색기 폴더에서 `claude` 시작 (새 Windows Terminal 창 → WSL) |
| <img src="docs/images/keys/codex-here.svg" width="64" alt="Codex Here 키"> | **Codex Here** | 연보라 폴더 | 포커스된 탐색기 폴더에서 `codex` 시작 (새 Windows Terminal 창 → WSL) |
| <img src="docs/images/keys/agy-here.svg" width="64" alt="agy Here 키"> | **agy Here** | 하늘색 폴더 | 포커스된 탐색기 폴더에서 `agy` 시작 (새 Windows Terminal 창 → WSL) |
| <img src="docs/images/keys/wsl-here.svg" width="64" alt="WSL Here 키"> | **WSL Here** | 초록 폴더 | 포커스된 탐색기 폴더에서 WSL 셸 열기 (새 Windows Terminal 창) |

Agent Session 키의 상태 표시:

| 키 | 글자 | 의미 |
| --- | --- | --- |
| <img src="docs/images/keys/session-working.svg" width="72" alt="작업 중"> | `WORKING 1:23` | 작업 중 |
| <img src="docs/images/keys/session-approve.svg" width="72" alt="승인 대기"> | `APPROVE?` / `NEEDS YOU` | 승인이나 입력을 기다림 (깜빡임) |
| <img src="docs/images/keys/session-question.svg" width="72" alt="질문"> | `QUESTION` | Claude가 질문 중 (깜빡임) |
| <img src="docs/images/keys/session-done.svg" width="72" alt="완료"> | `DONE` | 턴 종료 |
| <img src="docs/images/keys/session-asleep.svg" width="72" alt="자는 중"> | `Zzz` | 이미 확인했거나 쉬는 중 |
| <img src="docs/images/keys/session-error.svg" width="72" alt="오류"> | `ERROR` | API 오류로 중단 |
| <img src="docs/images/keys/session-codex-working.svg" width="72" alt="Codex 세션, 작업 중"> | `1:23 · shell` | 작업 중인 Codex 세션 (연보라 마스코트) |
| <img src="docs/images/keys/session-agy-done.svg" width="72" alt="agy 세션, 완료"> | `DONE` | 턴을 마친 agy 세션 (하늘색 마스코트) |

다른 키의 상태 표시:

| 키 | 의미 |
| --- | --- |
| <img src="docs/images/keys/next-clear.svg" width="72" alt="Next Waiting, 대기 없음"> | Next Waiting: 기다리는 세션 없음 |
| <img src="docs/images/keys/next-waiting.svg" width="72" alt="Next Waiting, 두 세션 대기"> | Next Waiting: 두 세션이 대기 중, 가장 급한 세션 이름 표시 |
| <img src="docs/images/keys/claude-app-running.svg" width="72" alt="Claude App, 실행 중"> | Claude App: 데스크톱 앱 실행 중 |
| <img src="docs/images/keys/claude-app-off.svg" width="72" alt="Claude App, 꺼짐"> | Claude App: 데스크톱 앱 꺼짐 |

## 설치

Windows 10/11, Stream Deck 앱 7.0 이상, Claude Code Windows 버전 2.1.119 이상이 필요하고, 빌드에는 Node.js 20 이상과 git이 필요합니다. Claude Here·WSL Here 키는 WSL과 Windows Terminal이, Claude App 키는 Claude 데스크톱 앱이 추가로 필요합니다. Codex Here·agy Here 키는 WSL과 Windows Terminal, 그리고 WSL 안에 설치된 `codex` / `agy`(Antigravity CLI 1.5.30 이상)가 필요하고, 상태 표시는 아래 hook으로 받습니다.

```powershell
git clone https://github.com/hyeonbeomy/agent-deck.git
cd agent-deck
npm install
npm run build
npm run link
```

Stream Deck 앱을 완전히 종료했다가 다시 실행한 뒤, 액션 목록의 **Agent Deck** 카테고리에서 키를 끌어다 놓습니다.

`npm run link`는 Windows 개발자 모드가 필요합니다. 실패하거나 Node.js가 없는 PC에 설치할 때는 `npm run pack`으로 만든 `.streamDeckPlugin` 파일을 더블클릭하세요.

## 사용법

- **세션은 알아서 나타납니다.** 아무 터미널(cmd, PowerShell, Windows Terminal, Windows용 `claude`를 호출하는 WSL 셸)에서 `claude`를 실행하면, 열린 순서대로 왼쪽 위의 빈 Agent Session 키부터 채워집니다. 키를 누르면 그 터미널이 앞으로 옵니다.
- **키를 한 프로젝트에 고정**하려면 키 속성 창의 **고정할 프로젝트**에 폴더 이름을 적습니다.
- **Next Waiting**은 승인·질문 대기, 오류, 확인하지 않은 완료 순으로 돌아봅니다.
- **Claude Here**: 탐색기 창을 클릭한 뒤 키를 누릅니다. 그 창의 폴더(하위 폴더 하나를 선택했으면 그 폴더), 마우스 아래 탐색기 창, 바탕화면, 키 설정의 기본 폴더, 홈 폴더 순으로 고릅니다. WSL에 마운트되지 않은 위치(NAS 공유, 네트워크 드라이브, Google Drive)는 먼저 `/mnt/` 아래에 마운트합니다. 새 Windows Terminal 창이 열려 그 폴더에서 `claude`가 실행되고, 1~2초 뒤 세션이 키에 나타납니다.
- **Codex Here / agy Here**는 Claude Here와 같습니다. 새 Windows Terminal 창에서 포커스된 탐색기 폴더로 WSL을 열고 `codex` / `agy`를 실행합니다(네트워크 위치는 먼저 마운트). 세션 키가 바로 생기고 에이전트가 끝나면 사라지며, 키를 누르면 그 탭으로 갑니다. 키 설정에서 에이전트에 넘길 추가 인자를 줄 수 있습니다.
- **WSL Here**는 포커스된 탐색기 폴더에서 WSL 셸(기본 셸)만 엽니다. 폴더 고르는 순서와 마운트는 Claude Here와 같고, 아무것도 실행하지 않습니다.
- **Codex·agy hook(상태 표시)**: WSL 안에서 `bash hooks/wsl/install.sh --agents codex,agy`를 한 번 실행하세요. `~/.codex/hooks.json`과 agy의 `hooks.json`을 백업 후 수정하고, `--uninstall --agents codex,agy`로 되돌립니다. Codex는 다음 실행 때 새 hook을 검토(신뢰)할지 한 번 묻습니다. hook이 없어도 키는 생기고 누르면 창으로 가지만, 계속 자는 상태로 보입니다.
- **Windows에서 직접 띄운 Codex·agy**도 보입니다. Windows의 `codex`나 `agy`를 실행한 터미널은 키를 받고(Codex 데스크톱 앱, `codex exec`, `agy -p`는 제외), hook은 `node hooks\windows\install.mjs --agents codex,agy`로 설치합니다.
- **선택 사항인 Claude hook**: `node hooks\windows\install.mjs`를 실행하면 승인과 질문의 구분, 실행 중인 툴 이름, 오류 상태가 추가되고, 제목이 같은 세션들도 구분합니다. 백업을 만든 뒤 `~/.claude/settings.json`을 수정하며 `--uninstall`로 되돌립니다. WSL 안에 설치한 Linux용 claude는 `bash hooks/wsl/install.sh`를 설치해야 키에 보입니다.

Codex·agy와 문제 해결을 포함한 자세한 내용은 [docs/reference.ko.md](docs/reference.ko.md)에 있습니다.
