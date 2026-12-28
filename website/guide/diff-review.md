# Diff Review

Tasuki's diff viewer is built on `@pierre/diffs`, which renders diffs inside Shadow DOM for complete style isolation.

## View Modes

### Split View

Side-by-side comparison showing the old file on the left and the new file on the right. This is the default and most intuitive way to review changes.

### Unified View

Single-column view with deletions and additions shown inline. Useful for smaller changes or when screen width is limited.

Toggle between views using the **Split / Unified** buttons in the toolbar.

## Toolbar Controls

| Control | Description |
|---------|-------------|
| **Split / Unified** | Switch diff layout |
| **Scroll / Wrap** | Toggle long line handling |
| **Expand / Collapse** | Show/hide unchanged context lines |
| **Stats** | Shows files changed, additions, deletions |

## File Navigation

The sidebar lists all changed files with status indicators:

| Icon | Status |
|------|--------|
| **M** (yellow) | Modified |
| **A** (green) | Added |
| **D** (red) | Deleted |
| **R** (blue) | Renamed |

Click a file name to scroll directly to its diff. Click a file header (the bar showing the file name) to collapse/expand that file's diff.

Use **All / Staged / Unstaged** above the file list to switch between all changes, staged changes, and unstaged changes.

## Generated Files

Generated files like `package-lock.json` are labeled “Generated” in the file header.

## Search

Press `Cmd/Ctrl+F` to open the search bar. It searches the diffs loaded on screen. Collapsed files and files far from where you have scrolled may not appear in the results.
