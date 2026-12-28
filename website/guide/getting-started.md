# Getting Started

## Installation

Prebuilt files are not available yet. Build Tasuki from source.

```bash
git clone https://github.com/y-oga-819/tasuki.git
cd tasuki
npm install
npm run tauri build
```

The `tasuki` executable is created in `src-tauri/target/release/`. Put it in a folder on your `PATH` to run `tasuki` from anywhere.

::: tip Prerequisites
Building from source requires [Node.js 24+](https://nodejs.org/), [Rust](https://rustup.rs/), and platform-specific dependencies for Tauri. See the [Tauri prerequisites guide](https://v2.tauri.app/start/prerequisites/).
:::

## Quick Start

### 1. Open a Review

```bash
cd your-project

tasuki
```

This shows all uncommitted changes. To see only staged changes, switch to **Staged** under **Changed Files** in the sidebar.

### 2. Navigate the Diff

- The **sidebar** lists all changed files with status icons
- Click a file name to scroll to its diff
- Use the **toolbar** to switch between Split and Unified views

### 3. Add Comments

1. Hover over a line — a `+` button appears next to its number
2. Click `+` to open the comment form
3. Type your comment
4. Press `Cmd/Ctrl+Enter` or click **Add Comment**

For multi-line comments, drag from the `+` button.

### 4. Copy and Share

Comments are listed in the **Review** tab on the right.

- **Single comment**: Click its clipboard icon
- **All comments**: Click **Copy All**

The copied format includes file paths, line numbers, and code context — ready to paste into Claude Code.

### 5. Verdict

| Action | Condition | Effect |
|--------|-----------|--------|
| **Approve** | All comments resolved | Approves the files on screen. You can commit once every change is approved |
| **Reject** | Any time | Blocks commit, writes comments to a file |

When started from the [cmux](https://github.com/manaflow-ai/cmux) pane where Claude Code is running, the result is sent to Claude Code and Tasuki closes.

Blocking commits requires a Claude Code hook. See the [README](https://github.com/y-oga-819/tasuki#コミットゲート) (Japanese) for setup.

## Keyboard Shortcuts

| Key | Action |
|-----|--------|
| `Cmd/Ctrl+F` | Search in diff |
| `j` / `k` | Select next / previous file |
| `c` | Open the comment form on the selected lines |
| `Cmd/Ctrl+Enter` | Submit comment |
| `Escape` | Close form / modal |

## Browser Development Mode

You can preview the frontend without building the Tauri app:

```bash
npm run dev
# Open http://localhost:1420
```

Mock data is automatically provided when running outside of Tauri, so you can develop and test UI changes without a git repository.
