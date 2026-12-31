# Chat Deck

[![Checks](https://github.com/Domavatar/chat-deck/actions/workflows/verificacao.yml/badge.svg?branch=main)](https://github.com/Domavatar/chat-deck/actions/workflows/verificacao.yml)
![Version](https://img.shields.io/github/package-json/v/Domavatar/chat-deck?label=version)
![Platforms: Windows and macOS](https://img.shields.io/badge/platforms-Windows%20%7C%20macOS-555)
[![License: PolyForm Noncommercial 1.0.0](https://img.shields.io/badge/license-PolyForm%20Noncommercial-555)](LICENSE)

![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![React](https://img.shields.io/badge/React-20232A?logo=react&logoColor=61DAFB)
![Electron](https://img.shields.io/badge/Electron-47848F?logo=electron&logoColor=white)
![SQLite](https://img.shields.io/badge/SQLite-003B57?logo=sqlite&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-646CFF?logo=vite&logoColor=white)

A Windows and Mac app that brings your [Claude Code](https://code.claude.com/docs) chats together in three columns: projects, chats and terminal. Chats can be linked to each other and exchange messages. If the app closes or the computer goes down, the chats come back on their own, with their conversations and links.

This is an independent personal project. It is not made, endorsed or supported by Anthropic, and it needs your own Claude Code account.

![A project with its chats on the left and an open terminal](docs/imagens/tela.png)

## Contents

- [Features](#features)
- [Languages and technologies](#languages-and-technologies)
- [Requirements](#requirements)
- [Installation](#installation)
- [Usage](#usage)
- [Development](#development)
- [Architecture](#architecture)
- [Data and security](#data-and-security)
- [Limitations](#limitations)
- [Contributing](#contributing)
- [License](#license)

## Features

- **Chats by project.** Each folder becomes a project that you can rename, close and drag to another position. **All** shows the chats of every open project, with the ones that need you at the top.
- **Old ones set aside.** A chat that is asleep or paused moves to **Old chats**, and a closed project to **Old projects**. From there you can reopen or delete them.
- **Linked chats.** A chat can read another one's progress and send it requests. The message waits if the other chat is busy or asleep.
- **Teams of chats.** With your permission, given chat by chat, a chat can create, link and close others in the same folder.
- **Recovery.** Chats, links and messages are saved. When it opens, the app resumes the conversations that were open where they stopped; the ones that were asleep stay asleep.
- **Memory savings.** An idle chat goes to sleep after 30 minutes and wakes up with a click or a message. The time is configurable.
- **Status at a glance.** You can see who is working, who has finished, who needs you and how much of your Claude plan is used.
- **Help for beginners.** A setup guide, project preparation, starting points for new chats, tips and good habits for Claude. Each one can be turned off in **Settings**.
- **Import chats.** Brings in the Claude Code conversations already on the computer, from the terminal, an editor or another app.
- **Six color palettes.**
- **Up to four terminals side by side.**

## Languages and technologies

| Language | Where it is used |
| :-- | :-- |
| TypeScript | The whole app: main process, bridge, interface and tests |
| CSS | The look of the interface and its six color palettes |
| SQL | Database tables, migrations and queries |
| JavaScript | Support scripts: the update delivery, the Mac check and the simulated Claude used in tests |
| HTML | The page that loads the interface |

| Part | Technology |
| :-- | :-- |
| Desktop app | Electron |
| Interface | React and xterm.js |
| Terminals | node-pty |
| Database | SQLite (`node:sqlite`) |
| Validation | Zod |
| Build | Vite, electron-vite and electron-builder |
| Tests | Vitest, Testing Library and Playwright |

The interface and this README are in English. The code, its comments and the other documents are in Brazilian Portuguese.

## Requirements

- Windows 10 or 11, 64-bit, or a Mac with an Apple chip.
- [Claude Code](https://code.claude.com/docs/en/setup), installed with its native installer and signed in to your account.
- Only to build the installer or develop: [Node.js](https://nodejs.org) 24 or later and [Git](https://git-scm.com).

## Installation

Download the installer from the [latest release](https://github.com/Domavatar/chat-deck/releases/latest). It is not signed with a paid certificate, so the system asks you to confirm the first opening.

- **Windows:** run the `.exe`. In the SmartScreen notice, choose **More info**, **Run anyway**.
- **Mac:** open the `.dmg` and drag the app to **Applications**. macOS blocks the first opening: go to **System Settings**, **Privacy & Security**, and choose **Open Anyway**.

### Updating

Quit the app with **Quit and close chats**, download the new version and install it over the old one. The chats come back when it opens.

### Building your own

```powershell
git clone https://github.com/Domavatar/chat-deck.git
cd chat-deck
npm ci
npm run instalador
```

The installer goes to `dist`. If the app is already installed on the same Windows machine and the version in `package.json` went up, it also shows an update button within 30 seconds. On a Mac, use `npm run instalador:mac`.

## Usage

| To | Do this |
| :-- | :-- |
| Create a chat | **New chat**, or **New project** to start from a new folder |
| Open the terminal | Click the chat; Ctrl+click opens it beside the ones already on screen |
| Bring chats you already have | **Settings**, **Import chats...** |
| Link two chats | Drag one chat onto the other, or use **Link to...** |
| Have chats talk to each other | Ask in the terminal, for example: "ask Backend if the route is ready" |
| Let a chat open others | **More**, **Can create, link and close chats** |
| Reorder projects | Drag the project, or press Ctrl+Shift+arrow while it is focused |
| Shrink project names to initials | Ctrl+B outside the terminal, or the button at the top of the column |
| Go from the terminal back to the list | F6 |
| Delete a chat | **More**, **Delete**. Tick the option to delete the conversation too |
| Delete a project | **...** next to its name, **Delete project**. The project folder is not changed |
| Delete several old ones | **Clean up...**, in **Old chats** or **Old projects** |

On a Mac, use Cmd in place of Ctrl.

Closing the window keeps the chats running in the Windows tray or the Mac menu bar. To shut everything down, use **Quit and close chats** on the tray icon.

## Development

```powershell
npm ci
npx install-electron
npm run dev
```

On a Mac, run `npm run prepara:mac` after `npm ci`. Without it, the terminals do not open.

Without the `CENTRAL_TESTE` variable, the development app uses the same data as the installed one. To keep them apart:

```powershell
$env:CENTRAL_TESTE = "$env:TEMP\central-dev"
npm run dev
```

| Command | What it does |
| :-- | :-- |
| `npm run dev` | Opens the app in development mode |
| `npm run check` | Lint, types and unit tests |
| `npm run e2e` | Builds the app and tests it end to end with a simulated Claude. Opens windows on screen |
| `npm run instalador` | Builds the Windows installer and hands it to the app on this machine |
| `npm run instalador:mac` | Builds the Mac installer. Runs only on a Mac |

### Structure

```
src/
  nucleo/      contracts and pure rules, with no Node or Electron
  dados/       SQLite and migrations
  claude/      terminals, hooks and MCP tools
  principal/   Electron main process and orchestration
  preload/     bridge between the window and the main process
  janela/      React interface
e2e/           end-to-end tests
docs/planos/   architecture decisions and measurements
```

## Architecture

The main process owns everything: database, terminals and message delivery. The window can be closed and recreated without affecting the chats.

```mermaid
flowchart LR
  J[Window: React and xterm.js] <-->|validated IPC| P[Main process]
  P <--> B[(SQLite)]
  P <-->|node-pty| C1[Claude Code: chat A]
  P <-->|node-pty| C2[Claude Code: chat B]
  C1 <-->|hooks and MCP on 127.0.0.1| P
  C2 <-->|hooks and MCP on 127.0.0.1| P
```

- The Claude processes end together with the app. Every start is a recovery, from SQLite and `claude --resume`.
- Links point to the chat's card in the app, not to the Claude session, so they survive a `/clear`.
- A message is saved before it is delivered, and only counts as delivered once Claude confirms it.

The reasons behind each choice are in [`docs/planos/app-de-chats.md`](docs/planos/app-de-chats.md), and the performance measurements in [`docs/planos/desempenho.md`](docs/planos/desempenho.md), both in Portuguese.

## Data and security

- The app's data is stored in `%APPDATA%\central-de-chats`, or `~/Library/Application Support/central-de-chats` on a Mac, a folder named after the app's former name. Conversations stay in Claude Code's own files.
- The app has no telemetry and makes no network calls of its own. Claude Code is what reaches the internet.
- The channel between the chats and the app only listens on `127.0.0.1`, with one token per chat, renewed every time the app opens.
- The window runs isolated from Node, and every request it makes is validated against a schema.
- The app does not answer permission requests for you. New chats start in Claude's auto mode, which acts without asking in most cases; you can change the mode of each chat.
- A message from another chat is identified as such, with a notice that it does not count as your authorization.

## Limitations

- Windows and Macs with an Apple chip only. The Mac version is new and is updated by hand.
- Chat status and the usage meter read Claude Code formats that are undocumented and may change in a new version.
- Uninstalling the app does not delete its data folder.

## Contributing

Bugs and ideas go in the [issues](https://github.com/Domavatar/chat-deck/issues). To send code, read [`CONTRIBUTING.md`](CONTRIBUTING.md) first. For a vulnerability, follow [`SECURITY.md`](SECURITY.md).

## License

[PolyForm Noncommercial 1.0.0](LICENSE). You may use, study, change and share the app for noncommercial purposes, keeping the license and the copyright notice. Selling it or any other commercial use, including use inside a company, needs the author's permission. The code is public, but this is not an open source license.
