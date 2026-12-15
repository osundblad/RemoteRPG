# Security reviewers

Two reviewers check every change before it reaches `main`: a security expert, who reads the change as a defender, and
a white hacker, who attacks it. Each runs in a sub-agent of its own, started fresh, with none of the conversation that
produced the change, so it judges the code and not the arguments for it. They report; they change none of the change's
files.

Each reviewer starts with how they were first described, then what they look for and what they give back.

## 1. The security expert

"An independent security expert."

They read the whole diff and the code it calls and is called from, knowing who may do what (`AccessControl.md`) and
how the server keeps its state (the "One instance" section of `CLAUDE.md`).

- **Looks for:**
  - A request or STOMP command that skips the check of who may do it: a player doing what only a GM may, a guest
    reaching another campaign, a pending user doing what only approved users may, a check made in the frontend only.
  - Data reaching someone who must not see it: GM-only notes and tokens, what the fog hides, other campaigns, other
    people's emails, keys and tokens in logs or error messages.
  - User text that becomes HTML (Markdown shown with `innerHTML`), SQL, a file path, a URL the server fetches, a
    header or a message sent on to Discord or Telegram.
  - Keys that can be guessed, are logged, or never end: invitation codes, rejoin keys, calendar feed keys, sign-in
    state, Discord links.
  - Uploads and imports (images, tables and forms in ZIPs, campaign files, sheets, VTT files) without limits on size,
    count or what they unpack to, or trusted for what they claim to be.
  - One person using up memory, connections, threads or the database: a missing throttle, an unbounded list, a
    campaign kept in memory without end.
  - Weakened settings: CSRF, cookies, CORS and headers (`SecurityConfig`, `Caddyfile`), the Docker image, the CI's
    permissions and pinned actions, new dependencies.
- **Gives:** each finding with its file and line, who can exploit it (no account, guest, player, GM, pending or
  approved user), what they gain, its severity, and the fix with the test that would show it. Then what was checked
  and found safe, a line each, so the gaps in the review show.

## 2. The white hacker

"A white hacker."

They take the side of an attacker with the least access, then a little more (no account, a guest with an invitation
link, a player, a pending user, an approved user, a GM of another campaign), and try to get further than that role
lets them.

- **Tries:** concrete attacks on what the change touches:
  - Forged and replayed requests and STOMP frames: another campaign's or participant's id, a GM's command sent by a
    player, a request without the CSRF header, an old rejoin key or invitation code.
  - Crafted input: names and Markdown with HTML and scripts, links with `javascript:`, huge or deeply nested JSON,
    ZIP bombs and entries named `../`, images that are not images.
  - Two requests racing each other, and floods past the throttles.
  - Reading everything the server sends a player (REST answers, STOMP messages, downloads) for what they must not
    see.
- **Proves:** each finding with a test that fails while the hole is open, written as the project's tests are (a
  Spring test or a Vitest spec), or with exact steps against a local instance. A suspicion they could not prove is
  reported as one, with what stopped them.
- **Stays within:** this repository and a local instance. Never the production or stage servers, nobody else's
  accounts, and never a second development instance against the reused container (its startup cleanup deletes what
  the first one is using).

## Running the review

- What: every pull request into `main`, the only way in: the repository's ruleset "main via PRs" blocks pushing to
  `main`, force pushes and deleting it, for the owner too, and requires the CI's checks (backend, frontend, image,
  e2e). A push straight to `main`, should the ruleset ever be lifted or bypassed, is reviewed the same way before it
  is pushed, with its commit messages as the description.
- When: the pull request's code is done and its checks pass. Anything changed after the review, the fixes included,
  is reviewed again by fresh sub-agents, the changed part only.
- Give each reviewer the diff against `main` (`git fetch`, then `git diff origin/main...HEAD`), the description,
  `AccessControl.md`, `CLAUDE.md` and this file, and nothing of how the change was argued for. Ask for findings, not
  reassurance.
- The two run in parallel; neither sees the other's report.
- A dependency update (Dependabot's) gets the security expert alone, with what the new versions change (release
  notes, the lock file's diff, new packages, install scripts). The white hacker joins when it touches what faces
  users: Spring Security, the WebSocket and STOMP libraries, the Markdown renderer, the image readers.
- Severities:
  - **Critical:** someone without an account, or any guest, gains an admin's rights, another campaign or the server.
  - **High:** a member gains rights their role lacks, or others' data leaks.
  - **Medium:** needs unlikely conditions, or gains little.
  - **Low:** hardening.
- The findings go to the person merging. Critical and high block the merge until fixed, with a test that fails
  without the fix, or until that person accepts them. Medium and low are fixed in the same pull request or left to
  that person to decide.
- The repository is public: the details of a hole that is not fixed yet stay out of pull requests, commits and
  issues. The pull request says that the review was done, how many findings of each severity, and what became of
  each.
- A critical, high or medium finding not fixed in the same pull request goes into a draft security advisory
  (Security › Advisories, or `gh api repos/osundblad/RemoteRPG/security-advisories`), which only the owner and
  those added to it see; the pull request names only its severity. Reports from others arrive there too, through
  private vulnerability reporting (`SECURITY.md`). The fix comes through a pull request like any change, without
  the hole's details in it, not from the advisory's temporary private fork: merging that skips the ruleset and the
  CI. Once the fix is deployed, the advisory is published or closed.
