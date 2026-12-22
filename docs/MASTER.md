# SlideForge master build document

Source of truth for the autonomous build. Product scope: a local web app where a lecturer writes
Beamer/TikZ/matplotlib/Manim slides as code, builds them, and presents the built outputs.

Never: drag-and-drop canvas, WYSIWYG editing, free positioning, template marketplace.
Models: Haiku for mechanical work, Sonnet by default, Opus only for escalations.
Safety: branches and PRs only; merge only on green CI; never force push, skip tests, or commit secrets.
Milestones 0-8 are tracked in orchestration/STATE.md.
