# Changelog

What changed for the people who use DevForge or run a copy of it. There are no
numbered releases: every change goes live from `main`, so entries are grouped by
date. Smaller changes are in the
[merged pull requests](https://github.com/harshdeepsingh888-ps/Devforge/pulls?q=is%3Apr+is%3Amerged).

## 2 January 2027

### Added

- **Other assistants than Claude.** The Claude page now asks which assistant you use, and has the steps
  for Codex and Gemini CLI as well. Any other one gets the address, or a key if it cannot sign in. They
  all read and write the same status, so one can go on where another stopped, and everybody sees whose
  assistant did what. The steps for Codex and Gemini CLI follow their source code and were not tried
  with the programs themselves yet.
  ([#146](https://github.com/harshdeepsingh888-ps/Devforge/pull/146))

### Fixed

What a test of every feature, on a computer and a phone, turned up.

- **A question opens where it is asked.** From the Overview it opened the item at its top, with the
  question out of sight further down. A comment found by searching opens in its place too.
- **The Status page leads to the List and the Ideas**, not only to the Board.
- The box for the reason is ready to type in when you decide against an item. Before, a reason typed
  straight away was lost.
- Search results show what was written without the signs for boxes, headings and bold text.
- Browser tabs are named after the decision, the sign-in or the list of workspaces that is open in them.
- On a phone, Decisions and GitHub no longer say their name twice.
- Registering twice at the same moment with one email says that the account exists, instead of failing
  with an error.
  ([#145](https://github.com/harshdeepsingh888-ps/Devforge/pull/145))

## 1 January 2027

### Changed

- **Questions for you no longer stay hidden in a note.** When Claude leaves a note in which something
  waits for your answer or decision, DevForge asks it to put that as a question on the item, so that it
  stands on your Overview.
  ([#144](https://github.com/harshdeepsingh888-ps/Devforge/pull/144))

### Security

- **Nobody is put into a workspace without their consent.** An owner or admin could add an account by its
  id over the API, which no screen did. That route (`POST /api/workspaces/:workspaceId/members`) is
  gone: people join by accepting an invitation.
  ([#142](https://github.com/harshdeepsingh888-ps/Devforge/pull/142))
- Requests with a deleted access key no longer count for the person who had it.
  ([#143](https://github.com/harshdeepsingh888-ps/Devforge/pull/143))

## 31 December 2026

### Added

- **Releases.** The Status page says what is finished and not released yet. Give it a version
  name, and it is written down what went out with it, to look up later or to copy as release
  notes. An item opened again and finished once more goes into the next release too. The
  Delivery page lists the releases of all projects, and Claude can write one down with
  `release_version`.
  ([#131](https://github.com/harshdeepsingh888-ps/Devforge/pull/131),
  [#132](https://github.com/harshdeepsingh888-ps/Devforge/pull/132))
- **Two people taking the same item.** Whoever is later is told that somebody else has it now, and can
  choose again. Until now the later one won without a word. Claude says whose an item was.
  Giving several items from the list to somebody checks each of them.
  ([#138](https://github.com/harshdeepsingh888-ps/Devforge/pull/138),
  [#140](https://github.com/harshdeepsingh888-ps/Devforge/pull/140))
- **An epic with nothing left to do in it says so.** Its card and its line in the list read "All in it
  done", and one click in the epic finishes it. Claude is told too, and asks. Nothing moves by itself.
  ([#137](https://github.com/harshdeepsingh888-ps/Devforge/pull/137))
- **Items of nobody.** The people above the board and the list include "Nobody", to see what still
  needs somebody. Claude can search for them too.
  ([#136](https://github.com/harshdeepsingh888-ps/Devforge/pull/136))
- **Hand over the work of somebody who goes.** Before a member is removed, DevForge says how many
  open items they have and asks who gets them. Each item says so in its history. What they
  finished stays in their name; until now it went to nobody too.
  ([#135](https://github.com/harshdeepsingh888-ps/Devforge/pull/135))
- **Move an item to another project.** From the item's menu. It gets a key of the other project
  and keeps its comments, history, commits and pull requests. The key it had still leads to it, in
  addresses, texts, commit messages and pull requests. An item that belongs to another one, has
  items in it, waits for one or is part of a release stays, and the message says what to do first.
  Claude can do it with `move_to_project`.
  ([#133](https://github.com/harshdeepsingh888-ps/Devforge/pull/133),
  [#134](https://github.com/harshdeepsingh888-ps/Devforge/pull/134))
- **Overview: every project at a glance.** One page says how far each project is, how it was
  left and what was worked on last, the project touched last first. Claude is told the same
  when it looks at the workspace.
  ([#116](https://github.com/harshdeepsingh888-ps/Devforge/pull/116))
- **Several items at once.** In the list, select items, with Shift a whole range, or everything in
  a state, and change their state, priority, assignee or due date in one go, or decide against
  them with one reason. What cannot be changed is named, and the rest is done anyway. Claude can
  do the same with `change_items`, and brings an item from Backlog to Done in one call.
  ([#129](https://github.com/harshdeepsingh888-ps/Devforge/pull/129),
  [#130](https://github.com/harshdeepsingh888-ps/Devforge/pull/130))
- **Pull requests on items.** An item shows the pull requests that name it in their title,
  branch or description, and whether they are open, a draft, merged or closed. Claude reads
  them too. A repository connected before needs one more tick: "Pull requests" in its webhook
  on GitHub. Those missed while the server slept are fetched when it starts, or with "Get what
  was missed" on the GitHub page.
  ([#127](https://github.com/harshdeepsingh888-ps/Devforge/pull/127),
  [#128](https://github.com/harshdeepsingh888-ps/Devforge/pull/128))
- **New item from anywhere.** The C key, or "New item" in the sidebar on a phone, opens the form
  on every page. Choose the project it goes to, or say that it is only an idea, and stay where
  you are. ([#126](https://github.com/harshdeepsingh888-ps/Devforge/pull/126))
- **About this project.** The Status page has a place for what a project is, how it is started
  and where it runs. It is written right there, or by Claude with `describe_project`.
  ([#125](https://github.com/harshdeepsingh888-ps/Devforge/pull/125))
- **Do next.** Choose what comes next in an item's menu. It then stands before the more urgent
  work on the board, the Status page and My work, until somebody begins it. Claude offers it
  first too. ([#124](https://github.com/harshdeepsingh888-ps/Devforge/pull/124))
- **Commits that name no item.** Choose once, on the GitHub page, which project a repository
  belongs to. The Status page then lists the commits nobody linked to an item, from after the
  last note, and Claude reads them too.
  ([#123](https://github.com/harshdeepsingh888-ps/Devforge/pull/123))
- **What got finished.** The Status page lists what was finished in the last 7 or 30 days, and
  copies it as text for somebody without an account. Claude reads the same list.
  ([#122](https://github.com/harshdeepsingh888-ps/Devforge/pull/122))
- **Won't do.** Work nobody will do any more no longer has to be deleted or called done. It
  leaves the board, counts on neither side, keeps the reason and can be taken up again. Claude
  can do it too. ([#121](https://github.com/harshdeepsingh888-ps/Devforge/pull/121))
- **Questions that need an answer.** A comment can ask for one. It then waits on the Overview
  of whoever it is meant for until a person comments or it is marked as answered. Claude uses
  this when it cannot go on without you.
  ([#120](https://github.com/harshdeepsingh888-ps/Devforge/pull/120))
- **Waiting for you.** The Overview begins with what stands still until you act: work in
  review, dates that are near or past, and proposed decisions, from every project. The number
  is in the sidebar, and Claude is told the same.
  ([#119](https://github.com/harshdeepsingh888-ps/Devforge/pull/119))
- An item shows its latest state as soon as it is opened, projects keep their order, and of
  equally urgent work the one due first leads.
  ([#119](https://github.com/harshdeepsingh888-ps/Devforge/pull/119))
- **Screens catch up when you come back to them.** What a colleague or Claude changed
  meanwhile is there without a reload: on the board, in an open item, on Status, Overview and
  My work. What you are writing stays.
  ([#118](https://github.com/harshdeepsingh888-ps/Devforge/pull/118))
- Browser tabs are named after the project or item in them. Claude sees the commits and
  decisions behind an item. ([#118](https://github.com/harshdeepsingh888-ps/Devforge/pull/118))
- **A project can be renamed** from its menu in the sidebar. Its key stays, so CR-42 is still
  CR-42 in commits and links.
  ([#117](https://github.com/harshdeepsingh888-ps/Devforge/pull/117))

### Changed

- **The landing page can be reached from every sign-in page.** Whoever opened a link into
  the app without being signed in saw only the sign-in form, with no way to the page that
  shows what DevForge is.
  ([#113](https://github.com/harshdeepsingh888-ps/Devforge/pull/113))
- **The bare address always opens the landing page**, also for somebody who is signed in.
  "Open your workspaces" leads on from there; the list of workspaces moved to
  `/workspaces`.
  ([#114](https://github.com/harshdeepsingh888-ps/Devforge/pull/114))
- On a phone the name on the landing page stands on one line, as on a computer.
  ([#115](https://github.com/harshdeepsingh888-ps/Devforge/pull/115))

### Fixed

- People who share an internet connection no longer use up each other's requests. Each signed-in person
  has 300 a minute, and Claude 300 more for each person; it was 100 for all of them together.
  ([#139](https://github.com/harshdeepsingh888-ps/Devforge/pull/139),
  [#141](https://github.com/harshdeepsingh888-ps/Devforge/pull/141))
- Work can no longer be assigned to a viewer, who could neither begin nor finish it. What a viewer
  has already stays theirs until somebody changes it.
  ([#136](https://github.com/harshdeepsingh888-ps/Devforge/pull/136))
- An archived project takes no new items until it is restored. A link to an item that was
  deleted says so. On a phone, Escape closes the navigation.
  ([#117](https://github.com/harshdeepsingh888-ps/Devforge/pull/117))

### Security

- Only an owner or admin can connect a repository. The screen said so already, the server
  let a developer do it.
  ([#117](https://github.com/harshdeepsingh888-ps/Devforge/pull/117))
- **Guessing passwords is stopped early.** After 10 wrong passwords for an account from one
  address, signing in there has to wait up to 15 minutes. Guessing from many addresses is
  limited too. ([#110](https://github.com/harshdeepsingh888-ps/Devforge/pull/110))
- **Every documented route is attacked in the tests**, by somebody signed out, a stranger
  and a viewer. This closed a few small gaps: a workflow could name another workspace's
  project, a commit could have an address that is not a web page, and a build could be
  recorded in somebody else's name. Two requests that ended in a server error now get a
  clear answer. ([#111](https://github.com/harshdeepsingh888-ps/Devforge/pull/111),
  [#112](https://github.com/harshdeepsingh888-ps/Devforge/pull/112))

## 30 December 2026

### Changed

- "Done" counts tasks, bugs and features. An item that only groups others is no longer
  counted as work of its own.
  ([#86](https://github.com/harshdeepsingh888-ps/Devforge/pull/86))
- **An item's history says what changed**, such as "changed the priority from Medium to
  Urgent" instead of "updated the details". A replaced description can be read again. What
  was done through Claude is marked. Changes made before today keep their short line.
  ([#85](https://github.com/harshdeepsingh888-ps/Devforge/pull/85))

### Fixed

- **The board shows every item.** Projects with more than 20 items showed only the newest
  20, on the board, in the list and in the count.
  ([#89](https://github.com/harshdeepsingh888-ps/Devforge/pull/89))
- **A reload keeps the view, the search and the filters.** They are in the address, so a link
  shows someone else the same.
  ([#91](https://github.com/harshdeepsingh888-ps/Devforge/pull/91))
- **A text that is too long is no longer cut.** It stays whole in the field, which says how
  much is too much.
  ([#91](https://github.com/harshdeepsingh888-ps/Devforge/pull/91))
- **An arrow key no longer changes an item or a member's role by itself.** On Windows it
  saved the next entry of a closed list at once. Now it opens the list.
  ([#93](https://github.com/harshdeepsingh888-ps/Devforge/pull/93))
- A comment you began to write is still there when you come back to the item.
  ([#95](https://github.com/harshdeepsingh888-ps/Devforge/pull/95))
- A refusal says which field is wrong and what the limit is, and the keyboard is back where
  it was after a dialog closes.
  ([#91](https://github.com/harshdeepsingh888-ps/Devforge/pull/91))
- Story points stop at 1,000, where a huge number used to end in an error. A stray "e" or
  "-" no longer erases them.
  ([#85](https://github.com/harshdeepsingh888-ps/Devforge/pull/85))

- **Nobody's text is overwritten unseen.** When two people edit the same title or
  description, the later save no longer wipes the earlier one. You see the newer text, yours
  stays in the field, and you choose. Text you leave unsaved is still there when you come
  back. Claude has to read a description before it can replace it.
  ([#84](https://github.com/harshdeepsingh888-ps/Devforge/pull/84))

### Added

- **A decision says when an assistant proposed it**, and which one.
  ([#109](https://github.com/harshdeepsingh888-ps/Devforge/pull/109))
- **Changes to items, comments and notes say whose assistant made them and which one**,
  such as "Ada through Claude Code", when it signed in through the browser.
  ([#108](https://github.com/harshdeepsingh888-ps/Devforge/pull/108))
- **Claude can sign in through the browser.** Give Claude only the address of DevForge: it
  opens a page where you choose a workspace and press Allow. No key to copy. It ends when
  you remove it, change your password or leave the workspace.
  ([#107](https://github.com/harshdeepsingh888-ps/Devforge/pull/107))
- **Connect Claude has a page of its own**, in the sidebar: three steps, and it says by itself
  when Claude is connected. Account settings hold only your name, email and password.
  ([#106](https://github.com/harshdeepsingh888-ps/Devforge/pull/106))
- **Start from code that exists.** An empty project says how to connect Claude Code and has a
  sentence to give it in the repository's folder. What is built already is added as done and what is half built as in
  progress, instead of moving each item there one by one.
  ([#104](https://github.com/harshdeepsingh888-ps/Devforge/pull/104))
- **Blocked by.** Say which items one has to wait for. The board, the list, My work and Status
  show what it still waits for, until that is done. Claude can record it, and tells you what
  a blocked item waits for.
  ([#103](https://github.com/harshdeepsingh888-ps/Devforge/pull/103))
- **Due dates.** An item can have a day it is due. Open work says so on the board, in the
  list, on My work and on Status, and says when it is late. Claude can set one when you
  name it. Nobody gets a reminder yet.
  ([#102](https://github.com/harshdeepsingh888-ps/Devforge/pull/102))
- An optional In Review column, for work that is written but not checked yet. An owner or
  admin adds it from the menu of In Progress on the board.
  ([#101](https://github.com/harshdeepsingh888-ps/Devforge/pull/101))
- Descriptions show formatting too, and the boxes of a checklist can be ticked.
  ([#100](https://github.com/harshdeepsingh888-ps/Devforge/pull/100))
- Comments, notes on projects and decisions show bold, code, headings, lists and
  checklists. ([#99](https://github.com/harshdeepsingh888-ps/Devforge/pull/99))
- Web addresses and item keys such as CR-42 are links, in comments, descriptions, notes
  and decisions. ([#98](https://github.com/harshdeepsingh888-ps/Devforge/pull/98))
- **What changed since you were here.** The Status page lists moves, edits, new items,
  comments, commits and decisions, with a line where you were last time. Claude can ask
  for everything since a day.
  ([#97](https://github.com/harshdeepsingh888-ps/Devforge/pull/97))
- A comment that Claude wrote for you says so, on the item, on Status and in the search.
  Comments from before today cannot be told apart.
  ([#96](https://github.com/harshdeepsingh888-ps/Devforge/pull/96))
- **Search everything that was written.** One field for items, comments, notes, commits and
  decisions of every project, on Ctrl+K. Claude can search the same way.
  ([#95](https://github.com/harshdeepsingh888-ps/Devforge/pull/95))
- **My work.** One page with everything you still have to do, from every project of the
  workspace, what you have started first.
  ([#94](https://github.com/harshdeepsingh888-ps/Devforge/pull/94))
- **An item's type can be changed**, by you and by Claude. A task that turns out to be a bug
  no longer has to be written again; it keeps its key, comments and history.
  ([#93](https://github.com/harshdeepsingh888-ps/Devforge/pull/93))
- **A new item can have a description and an assignee from the start.** What you began to
  write is still there after the form was closed by accident or the page was reloaded.
  ([#92](https://github.com/harshdeepsingh888-ps/Devforge/pull/92))
- **A place for ideas.** Write down what could be worth doing without filling the board. An
  idea counts nowhere until you make it real work, and work nobody has begun can go back to
  the ideas. The Status page lists them, and Claude can write them down too.
  ([#90](https://github.com/harshdeepsingh888-ps/Devforge/pull/90))
- **Commits move their items.** On the GitHub screen an admin can switch it on per
  repository: the first commit that names an item starts it, and "closes CR-42" on the default
  branch finishes it. The history names the commit. Off until you switch it on.
  ([#88](https://github.com/harshdeepsingh888-ps/Devforge/pull/88))
- **See where a project stopped.** Each project has a **Status** page: the item worked on
  last with its last note and commit, what comes next, what happened last, and the
  decisions. Work in progress that nobody left a note or commit on is listed apart. Claude
  gives the same answer.
  ([#86](https://github.com/harshdeepsingh888-ps/Devforge/pull/86))
- **Leave a note when you stop.** Write on the Status page what works and what comes next.
  Whoever opens the project later, or Claude, reads it first. Claude leaves such a note when
  a working session ends. Notes cannot be changed; a newer one takes over.
  ([#87](https://github.com/harshdeepsingh888-ps/Devforge/pull/87))
- **Missed commits come back.** GitHub does not send a push again when the free server was
  asleep. DevForge now asks GitHub for them whenever it starts, and the GitHub screen has a
  **Get missed commits** button. For public repositories.
  ([#83](https://github.com/harshdeepsingh888-ps/Devforge/pull/83))
- **Connect Claude.** Tell Claude Code what you need in a sentence, or ask it to look at
  a repository, and it adds and updates projects, items, comments and proposed decisions.
  It can also tell you where a project stands, so work can continue where it stopped.
  Create a key under Account settings.
  ([#81](https://github.com/harshdeepsingh888-ps/Devforge/pull/81),
  [#82](https://github.com/harshdeepsingh888-ps/Devforge/pull/82))
- **Account settings**, in the menu under your name: change your name or your password.
  A new password signs you out everywhere else.
  ([#80](https://github.com/harshdeepsingh888-ps/Devforge/pull/80))

## 29 December 2026

### Added

- Work items have a short key, such as `CR-42`, that you can say, search for and put
  in a commit message. ([#50](https://github.com/harshdeepsingh888-ps/Devforge/pull/50))
- A GitHub screen, where an admin or owner connects a repository. Pushed commits are
  linked to the items their messages name.
  ([#52](https://github.com/harshdeepsingh888-ps/Devforge/pull/52),
  [#78](https://github.com/harshdeepsingh888-ps/Devforge/pull/78))

## 27 December 2026

### Added

- **Decisions screen.** Write a decision, have an admin or owner accept or reject
  it, and link it to the work it explains.
  ([#66](https://github.com/harshdeepsingh888-ps/Devforge/pull/66),
  [#68](https://github.com/harshdeepsingh888-ps/Devforge/pull/68))
- **Delivery screen.** What reached production, how often, and how long each commit
  took. ([#64](https://github.com/harshdeepsingh888-ps/Devforge/pull/64),
  [#65](https://github.com/harshdeepsingh888-ps/Devforge/pull/65))
- A work item shows the decisions, commits, builds and deployments behind it.
  ([#57](https://github.com/harshdeepsingh888-ps/Devforge/pull/57))
- Edit and delete comments.
  ([#70](https://github.com/harshdeepsingh888-ps/Devforge/pull/70))

### Changed

- New design for the landing page, sign-in and the whole app.
  ([#56](https://github.com/harshdeepsingh888-ps/Devforge/pull/56),
  [#58](https://github.com/harshdeepsingh888-ps/Devforge/pull/58),
  [#59](https://github.com/harshdeepsingh888-ps/Devforge/pull/59))
- A decision moves one way: proposed, then accepted or rejected; an accepted one can
  go out of use. **If you call the API:** other moves now answer 409.
  ([#66](https://github.com/harshdeepsingh888-ps/Devforge/pull/66))

### Fixed

- Two workspaces can have the same name, and names work in any script.
  ([#61](https://github.com/harshdeepsingh888-ps/Devforge/pull/61),
  [#62](https://github.com/harshdeepsingh888-ps/Devforge/pull/62))
- A workspace can no longer be left without an owner when creating it fails half way.
  ([#67](https://github.com/harshdeepsingh888-ps/Devforge/pull/67))

## 23 December 2026

- **Added:** a layout for phones, and delivery metrics in the API.
  ([#49](https://github.com/harshdeepsingh888-ps/Devforge/pull/49),
  [#55](https://github.com/harshdeepsingh888-ps/Devforge/pull/55))
- **Added:** a page about the [architecture](docs/ARCHITECTURE.md).
  ([#53](https://github.com/harshdeepsingh888-ps/Devforge/pull/53))
- **Fixed:** people were signed out when several tabs refreshed together, or when the
  server failed for a moment.
  ([#54](https://github.com/harshdeepsingh888-ps/Devforge/pull/54))

## 18 and 19 December 2026

- **Added:** "Try the demo", an account with a filled-in workspace that is deleted
  afterwards. It is off unless the server sets `DEMO_ENABLED=true`.
  ([#45](https://github.com/harshdeepsingh888-ps/Devforge/pull/45),
  [#46](https://github.com/harshdeepsingh888-ps/Devforge/pull/46))
- **Added:** a workflow for encrypted database backups. It does nothing until its
  secrets are set. ([#47](https://github.com/harshdeepsingh888-ps/Devforge/pull/47))

## 6 to 12 December 2026

- **Added:** every workspace, project and work item has its own address.
  ([#15](https://github.com/harshdeepsingh888-ps/Devforge/pull/15),
  [#16](https://github.com/harshdeepsingh888-ps/Devforge/pull/16),
  [#17](https://github.com/harshdeepsingh888-ps/Devforge/pull/17))
- **Added:** comments and history name the person.
  ([#18](https://github.com/harshdeepsingh888-ps/Devforge/pull/18),
  [#20](https://github.com/harshdeepsingh888-ps/Devforge/pull/20))
- **Added:** a landing page. ([#23](https://github.com/harshdeepsingh888-ps/Devforge/pull/23))
- **Fixed:** a mistake in a request is answered with its own 4xx status, not a 500.
  ([#19](https://github.com/harshdeepsingh888-ps/Devforge/pull/19))

## November 2026

- **Added:** invitations, member roles, removing members and leaving a workspace.
  ([#3](https://github.com/harshdeepsingh888-ps/Devforge/pull/3),
  [#4](https://github.com/harshdeepsingh888-ps/Devforge/pull/4))
- **Added:** the live demo, deployed from `main` after CI passes.
  ([#7](https://github.com/harshdeepsingh888-ps/Devforge/pull/7),
  [#8](https://github.com/harshdeepsingh888-ps/Devforge/pull/8),
  [#9](https://github.com/harshdeepsingh888-ps/Devforge/pull/9),
  [#10](https://github.com/harshdeepsingh888-ps/Devforge/pull/10))
