# How it feels: the 30 worst things

Stage 0 walkthrough of 1.1.0 (main `eb02712`, 2026-12-22): a real VS Code (code-server), the real
`alran` 1.5.1, a **scripted model**. Every screen and state was driven and screenshotted in light,
dark and high contrast, narrow and as an editor tab. An hour of work with a real model has not been
done yet (the walkthrough uses no account and no paid calls); it is part of stage 5.

Sorted by how often each hurts in a working day. **S** marks the ones that can lose work.

## Every time the panel is looked at

1. Three to four bars of chrome stacked above the conversation (view title with its own buttons,
   icon row, session tab with a second `…`): about 130px gone, and two `…` menus to search.
2. The section icons have no labels. Nobody can tell Changes from Agents without hovering.
3. A turn is hard to find: the person's message is one more line behind a `›`, in the same weight
   as everything else.
4. The composer's controls wrap onto two or three rows, so the input jumps in height and the
   controls move around.
5. A `>` glyph, `⚡ 200 tok/s` and a `0%` ring compete with the text being written. The ring does
   not say what it measures.
6. Status is told in four places at once (tab dot, nav dot, "waiting · Waiting for you · 3s" rail,
   composer hint) and in none of them plainly.

## Every turn

7. Tool work hides what happened: "Edited 2 files" names no file; paths are cut to `…/`.
8. A failed or denied call shows half an error: "Permission denied by user for write: Needs c…".
9. One rejected action leaves two entries (a red tool row and a grey "Deny" card).
10. While a turn runs, Enter silently steers it. What was meant as the next message changes the
    running work, and the difference is one small tag.
11. Queued and steered messages can only be taken back from a small list that is easy to miss.
12. Streaming text ends in a heavy block cursor and the view jumps with every chunk.
13. "Thought" is a bare row: no duration, no hint of what it was about.
14. Nothing says what a finished turn did: no summary of files, tests or a commit message.

## Several times a day

15. **S** Reloading the window loses the conversation, the scroll position, the half-written
    message and the open tab. It then sits on "Starting Alran Code…".
16. **S** Revert writes back the old content of the whole file, so edits the person made after the
    agent are destroyed without a word.
17. Changes is a list of names: no inline diff, no Keep, no Undo per block, no way to tell what is
    already reviewed.
18. A changed file at the project root is listed with its full absolute path.
19. The start screen offers six large generic buttons and no way back to the last session or to
    the uncommitted changes of the last run.
20. Sessions is a flat list marked "open": no time of last activity for open ones, no sign of what
    finished or needs attention, no rename, no archive, no search in the content.
21. The permission card has a coloured bar, a second-line "Alran is waiting" sentence and a raw
    path, but not the one line that says what will happen. There is no note field for a rejection.
22. `@` finds only files and Plugins: not folders, symbols, the terminal or problems.
23. `/` opens forty commands in one flat list with descriptions cut off.
24. The current file is shared silently as soon as an editor is focused; the chip is faint.

## Now and then

25. Capabilities shows skeleton bars for several seconds, then an unstructured tree; MCP servers,
    providers and Plugins look alike and nothing says what needs fixing.
26. Account is three grey rows. Credit, month's spend, model and versions are not to be seen
    unless signed in, and there is no way in that reads like one.
27. Agents is an empty page with one sentence, or a list without status at a glance.
28. Error cards use a coloured left bar, two buttons of different weight and a "Details" link that
    hides the only useful line.
29. At 300px the input placeholder is cut and the send button leaves the row.
30. The mark, the type and the spacing look like a different product from the terminal and the
    web app; nothing is recognisably Alran.

## Decision

**Build a new interface on the existing engine connection.** Protocol, view model, session logic,
change tracking and host commands are sound and stay. The webview (about 2,000 lines of Preact and
2,200 of CSS) is organised around the old layout, and the pages are generic tree rows
(`label / description / icon`) that cannot carry what the boards show (diffs, Keep/Undo, account
figures, connector status). So: new components and tokens in `src/webview`, typed page data instead
of tree rows, persisted view state. Old components are deleted as their screen is replaced; none
survive stage 4.
