---
layout: home

hero:
  name: Tasuki
  text: Code review assistant
  tagline: Relay the baton between Claude Code and human reviewers
  actions:
    - theme: brand
      text: Get Started
      link: /guide/what-is-tasuki
    - theme: alt
      text: Try the Demo
      link: /demo
    - theme: alt
      text: GitHub
      link: https://github.com/y-oga-819/tasuki

features:
  - icon: 🔍
    title: Rich Diff Viewer
    details: Split or unified view with syntax highlighting. Supports multi-language diffs including TypeScript, Rust, CSS, and Markdown.
  - icon: 💬
    title: Inline Comments
    details: Add review comments with the + button next to any line number. Drag it to cover multiple lines. Copy individual comments or all at once.
  - icon: 📄
    title: Document Pane
    details: Read design docs alongside the diff. Mermaid diagrams render as interactive SVGs with zoom support.
  - icon: 🔒
    title: Commit Gate
    details: Approve or reject changes. A Claude Code hook stops it from committing changes you haven't approved.
  - icon: 🖥️
    title: Embedded Terminal
    details: Run commands without leaving the review. Built-in terminal powered by xterm.js and portable-pty.
  - icon: ⚡
    title: Lightweight & Fast
    details: Built with Tauri v2. It runs on the OS WebView instead of bundling Electron.
---
