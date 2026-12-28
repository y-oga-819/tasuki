# Document Viewer

Tasuki lets you read documentation alongside the diff — useful for checking if implementation matches the spec.

## Split Mode

In **Split** display mode, the screen is divided into two panes:

- **Left**: Diff viewer
- **Right**: **Docs**, **Terminal**, **Review**, and **Inspector** tabs

Open the **Documents** section in the sidebar and click a document to display it in the **Docs** tab.

## Viewer Mode

The **Viewer** tab in the toolbar switches to a documentation-focused layout:

- **Left**: Document
- **Right**: Terminal pane

This mode hides diff-related controls and the Changed Files section, letting you focus on reading.

## Supported Content

### Markdown

Full GitHub-Flavored Markdown rendering:

- Headings, lists, blockquotes
- Tables
- Code blocks
- Task lists
- Links and images

### HTML

`.html` files are displayed as pages.

### Mermaid Diagrams

Mermaid diagrams render as interactive SVGs:

- Hover to reveal a **zoom button**
- Click zoom to open a fullscreen modal
- Use **+/−** buttons or mouse wheel to zoom in/out
- Drag to pan
- Click the percentage display to reset zoom
- Press `Escape` or click **✕** to close

### Design Docs

Design documents from `~/.claude/designs/{repo-name}/` appear in the sidebar under **Design Docs**. These are read-only and useful for referencing architectural decisions during review.

## External Folders

In the Tauri desktop app, you can add external folders:

1. Click **Add Folder** in the sidebar
2. Select a folder containing `.md` or `.html` files
3. The folder appears as a new sidebar section
4. Click any file to preview it
5. Click **✕** to remove the folder

Multiple folders can be added independently.

## Layout

- The divider between panes is **draggable** — resize by dragging the border
- The right pane has a **max width of 900px** in both Split and Viewer modes
