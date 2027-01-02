# Access control

Who may do what in RemoteRPG: server roles for people with accounts (RBAC), and roles within each campaign (ACL).
All five phases below are built.

## Identities

- **Guest:** joins a campaign with its invitation code and a display name, and comes back with the rejoin key. A guest
  exists only inside that one campaign and has no server-wide rights.
- **User:** signs in with Google, Discord or Telegram. A new user starts as *pending* until an admin approves them
  (the admins who sign in with Telegram are told so there, by the sign-in bot, which also tells them when the server
  cannot use its database, unless they turn that off on the Users page);
  an admin can also *block* them. One person can have several ways to sign in and stays one user: a new way to sign
  in becomes theirs when its email is one a provider verified for them (Google and Discord verify emails; Telegram
  gives none), or when they add it while signed in ("Ways to sign in..." in the menu with their name on the home
  page; one that is somebody else's already is refused, and the browser stays signed in as it was). Any other new way
  to sign in is an account of its own, even on a browser where somebody else is signed in, so on a shared computer
  the next person never becomes the previous one. A block removes every way to sign in but the user's first, and sets
  their email back to the one the first gave (none, unless a provider verified it), so a way added by whoever held a
  sign-in of theirs is gone too: once let back in, they add the others again (a Google or Discord account with the
  first one's verified email is theirs again by itself). **Sign out** (in the same menu) ends the browser's sign-in and
  every campaign login on it. Every sign-in moves the browser to a new session, also when somebody was signed in there
  already, and ends the one before, so a copy of its cookie from before holds no sign-in of the next person (not even
  through a request of it still under way); a browser's first campaign login, on a session without a login or
  sign-in, does the same. The session the browser is moved to is always a new one, made by that request, whatever
  cookies the request has. At a sign-in the browser's open board connections open again with it. A browser keeps its
  twenty latest campaign logins: one more ends the oldest. A login that ends (as the oldest, by logging out or by
  signing out) closes the board connections this browser opened with it, once the session is saved without it, and a
  connection opening at that moment is refused; the same person's other devices stay connected. A block, a deleted
  account or a removed way to sign in does the same on every browser signed in with it, also on the others when one of
  them could not be signed out (the database failing). A logout or a sign-out at the very moment somebody signs in on the
  browser either ends what it was to end, or is refused (409), as the sign-in took it along (not with
  `rrpg.sessions.in-memory=false`, where either may be lost). A campaign login asked for on the session from before a
  sign-in is refused too (409), rather than taking the browser away from who has signed in. A board connection whose
  login is gone from its session without anybody ending it (the session ran out) is closed within some two minutes
  (`LoginsEnded`), or as somebody next logs in to a campaign or signs in with that session's cookie. The
  database keeps a session as JSON of the few kinds it holds (`SessionAttributeJson`: the sign-in without the provider's
  signed token, a sign-in under way, the campaign logins, one-time values), never as Java serialization, so a row
  written some other way cannot make the server build objects it names; one that is not such JSON reads as none, and
  its browser is signed out. A sign-in with Telegram counts only on the browser
  tab that started it from the home page, so a link carrying somebody else's Telegram sign-in cannot add their Telegram
  account to whoever opens it.

  **Removing a way to sign in** (`SignInWays`): a user removes one of their own under three rules: at least one always
  stays; it takes a browser signed in with that one or with an older one; and the one the browser is signed in with
  goes only within 10 minutes of signing in with it (every sign-in makes a new session, whose age that is), and only
  when an older one stays, or one that has been there for a week. So somebody who got at a signed-in browser and added
  a way of their own cannot remove the owner's with it. Where the owner's account at the provider is signed in too,
  they can sign in with that again, but one that was there before theirs always stays for the week: the owner is told,
  and has that long to remove the one added. An admin removes any but the last for a user who can no longer use one
  (never a superadmin's or their own, an admin's only as a superadmin); that it is that user who asks is for the admin
  to know. The one a superadmin's role comes from stays; while no way of theirs has that email verified, all do, until
  they sign in with it again. Removing one signs out the browsers signed in with it at once, of their campaigns too,
  and tells them why. Each campaign login is kept with the way to sign in it was made with (or its browser has signed
  in with as the same user since), and works only while the user still has it: so it ends too where somebody else has
  signed in on the browser since. The account's email stays only while one that is left has it verified; else it
  becomes that of the oldest one left with a verified email, or none. The address of the user's calendar goes on: a
  new one ends it. Signing in with a removed one makes a new account, unless its verified email is that of one that is
  left. A block after that keeps the oldest one left.

  **Being told of a change** (`SignInNotices`): when a way to sign in is added to a user who had one, or removed, the
  user is told by the sign-in bot on Telegram and by email (when a mail server is set up, see docs/configuration.md), at
  every account that could sign in before the change (the five oldest at most; an email only when its provider verified
  it). The message names the provider, never the name or email of the one added, and links to the list (`#/ways`). Where
  the one removed is read, only a neutral line comes, as it may be a stranger's, and nothing of what changes later.
  Changes soon after each other are told together; those waiting when the server restarts are forgotten, and a message
  that cannot be sent is tried again for a day, unless the user's account is deleted meanwhile. Each says when it was
  so. A user has at most five ways at a time (`Users.MOST_WAYS`; who had more before keeps them), so that no more than
  that many that were there for a day can be removed within one, each with an email of its own to whoever had it: one
  more is refused, also one that has the user's verified email, which can be no account of its own either (the page
  says to sign in with another, or to ask an admin to make room). At most five are added to a user in a day, and the
  same one (one account at Google, Discord or Telegram) five times to whichever users, so that nobody has the server
  send messages without end, not by deleting their account over and over either. Emails have limits of their own
  within a day (`MailLimit`): 10 to one address, and 200 to everybody together (`RRPG_MAIL_MOST_A_DAY`); half of these
  are about approved users, half about the others. In the first half of each at most 10 about one user go to the
  address of the oldest way, 6 to later ones, and 5 more tell whoever had a way for more than a day that it is gone,
  so that three or four users can use it up; the second half is kept for users who signed up more than a week ago,
  with at most 3 more about each, one of them only for an email that tells of a way that was added. The address of the
  oldest way that has a verified one is told first. That makes them hard to use up, not impossible: who has many
  accounts can. Those past a limit wait as one that cannot be sent, and are given up as it is. A block, which removes
  all but the first, is not told of. The home page tells of one added in the last 30 days too, on every browser of the
  user's (also one signed in with it) until "It was me" is pressed there; somebody at that browser can press it.

  A superadmin is someone whose verified email is in `RRPG_SUPERADMINS`, whichever way
  they then sign in.

### Names

- A user has a **display name**: 1-50 characters, without leading or trailing spaces, one space for each run of blanks,
  composed (NFC), without invisible characters except where they take part in what is shown (a joiner between letters of
  a script whose letters join), and without emoji (`DisplayNames.holdsEmoji`: pictographs, skin tones, regional
  indicators, the keycap and other enclosing marks, the emoji selector, and check marks and shields drawn as text), for
  admins too. It is unique by what it shows: no two users have names that differ only in case, in invisible characters,
  in full-width or other compatibility forms of the same letters, or in their spaces (`DisplayNames.key`, unique in the
  database). The key is worked out with the JDK's Unicode data: at startup the server checks that every stored key is
  still what the user's name makes, and logs a warning with the count and the user ids when some are not (a JDK with
  another Unicode version), and a test pins the keys of letters that differ between Unicode versions to the JDK that
  production runs (`DisplayNameKeysTests`). A new user is given the name their sign-in gave, without its emoji (numbered " 2", " 3"... when taken).
  They change it themselves on the home page. On the Users page an admin changes their own and those of users who are
  no admins, and a superadmin also admins'; a superadmin's is changed by nobody but themselves. A change waits 2
  seconds at most for each other one of the same user, and for each thing being saved as theirs, and is then refused;
  so is a user's own when they were blocked meanwhile, and one sent while another of their own waits. Their name in
  every campaign they are in follows it, also in one they come into at the same moment (who comes into one waits as
  long at most for a change under way). Of two users who take one name at once the later is told that it is taken, and
  a new user is given the next number.
- A signed-in user is never asked for a name when creating or joining a campaign: their display name is used.
- A guest types a name when they join; it is tidied the same way, and need not be unique.
- Names that look like an admin's (admin, administrator, superadmin, moderator, staff, root, system, also disguised
  with accents, lookalike digits, signs and letters, invisible characters, or spaces) are only for admins and
  superadmins, users and guests alike.
- What players trust is the shield the board draws after the name of an admin or superadmin (the People box, their
  lines in the dice log, the GM's notice when they join), from their account, sent with each participant and kept
  with each dice log line when it is written; making, unmaking, approving or blocking an admin reaches open boards at
  once. No name holds an emoji, a check mark or a shield drawn as text, nor does a roll typed in the dice field, and a
  dice log line leaves them out of its roll's label, of what was rolled, of what came of it (but for the four suits of
  playing cards, kept wherever they stand there, as a card drawn for the initiative shows one), of what it says when
  it is no roll and of the token's name on a roll from a sheet, so nothing beside the shield passes for it (the name
  row holds none of what came of a roll); the name rule above is the second line, for players who never look at it.

## Server roles (RBAC)

| Role          | Who                                                                                                   | Can                                                                                                     |
|---------------|-------------------------------------------------------------------------------------------------------|---------------------------------------------------------------------------------------------------------|
| superadmin    | Emails in configuration (`RRPG_SUPERADMINS`), never stored in the database, so nobody can lock themselves out | Everything an admin can, and make or unmake admins, rename them and delete their accounts; switch to and download any campaign; choose where the database backups go and back up now (Users page); change the server's limits, such as how many tokens a map holds (each within what the app allows; the log says who changed what) |
| admin         | Users a superadmin made admin                                                                         | Approve, block, unblock, rename and delete users who are no admins (approving or unblocking from a list that is out of date is refused); put up the notices on the home page (everybody reads them, signed in or not); see the server's limits and what each can be set to; see every campaign; rename campaigns; transfer a campaign's ownership; delete campaigns; download those without an owner |
| approved user | Users an admin approved                                                                               | Create campaigns (becoming their owner); play in campaigns; own random-table projects; see which version the server runs (home page's account menu and the feedback page; no secret, as the app's files and source are public) |
| pending user  | Signed in, not yet approved                                                                           | Play in campaigns they are invited to or join by code; run one as a GM its owner made them; run the campaigns they own from before an admin set them back to pending, with [less rights](#an-owner-who-waits-for-approval) |
| blocked user  | Blocked by an admin                                                                                   | Nothing: every sign-in and campaign login of theirs ends at once, on every browser, for good            |

### Deleting an account

- **Who:** every user their own (**Delete account...** on the home page), an admin any user's but an admin's, a
  superadmin an admin's too (on the Users page, where nobody deletes their own). Nobody deletes a superadmin's, as they
  are named in the configuration (the home page and the Users page show Delete gray and say why, on a narrow window the
  Users page leaves it out and says why, and the server refuses it). A blocked user, signed out for good, is deleted by
  an admin.
- **Blocked meanwhile:** the first step blocks the user, so nobody signs in to the account, or creates or joins a
  campaign with it, while the rest is deleted; what a request let in before that still made is deleted too. No campaign
  is handed over to them either. When a user's own deletion fails, they get the status they had back, to try again,
  unless an admin blocked them or changed it meanwhile: a block stands, and keeps the user from being deleted (what the
  deletion took before is gone). One an admin was deleting stays blocked, as does anybody when the server or its
  database stops in the middle, until an admin deletes the rest or lets them in (with the ways to sign in, and the admin
  role, they had, which only a block by an admin takes away).
- **What goes** (`AccountDeletion`): every browser's sign-in to it (the HTTP sessions of its ways to sign in), the
  campaigns it owns with everybody in them cut off (for good, not to the trash, and those in the trash too), but for
  those left to the group (below), its place
  in the other campaigns (removed as a GM removes a player: its tokens become the GMs'), its table projects, and last
  the user with its ways to sign in; no campaign login of a user who is gone works. Each campaign is changed in its own
  turn and transaction, so a deletion that fails half way leaves each campaign whole, and deleting again finishes it.
  The dialog says first what goes, and asks for the display name to be typed.
- **Campaigns others are in:** whoever deletes the account, the user or an admin, chooses one of two for all of them:
  they are deleted, or left to the group. Nothing is chosen beforehand. The server refuses the deletion (409) when
  others are in one and no choice came with it: before the user is blocked, once they are and nothing is deleted yet,
  and again in each campaign's turn, as somebody may have joined since the dialog was opened (one who joins that late
  finds the user's campaigns before it deleted already). One in the trash goes whatever was chosen. One left to the
  group loses its owner and the owner's place in one transaction, with the day it happened, and an offer of it ends.
- **A campaign without an owner** (`GameSession.leaveWithoutOwner`) is played as before, and what is its owner's to do
  is the admins': none of its GMs, nor a superadmin on a visit in a GM's place, deletes or downloads it, offers it, or
  makes or removes GMs. Its GMs get the rejoin key of a guest who is a player, so that nobody is locked out, but not of
  a guest who is a GM. Any admin may download it, to look at it before giving it to somebody or deleting it; to switch
  to it they take it over first (a superadmin need not while it has a GM: without one only its owner can, who is made
  one). Its last GM may leave, which calls off its planned sessions, as does an owner who leaves it with no other GM.
  The admins with Telegram get one message for each deletion that leaves any, with how many there are, unless an admin
  made it; the number is told to admins only. Such campaigns share one place in the queues for the server's calculating
  threads, as if one user owned them all (`FogThreads`).
- **Afterwards** signing in with the same Google, Discord or Telegram account makes a new user, pending approval. The
  database backups keep the deleted data until they run out, and so does a file of what could not be written when the
  server stopped (`UnwrittenFiles`), for 60 days.

## Campaign roles (ACL, per campaign)

| Role   | Who                                                     | Can                                                                                                          |
|--------|---------------------------------------------------------|--------------------------------------------------------------------------------------------------------------|
| owner  | One user: the creator, until another GM accepts it      | Everything a GM can, and: delete the campaign and download it (home page; the download is on the Campaign page too), offer it to another GM, make GMs, remove GMs, get a guest's rejoin key; each only while signed in as themselves on that browser |
| GM     | Users the owner made GMs (the owner is always a GM)     | Run the game: everything in the campaign except the owner's rights; add and remove players; regenerate the invitation code |
| player | Users or guests who joined or were added                | Play: what the campaign's rules allow (move and edit their own tokens, roll, ping, draw if allowed and the campaign has Draw...)        |

### An owner who waits for approval

An admin can set an approved user back to pending. The campaigns they own stay theirs and are played as before, but
until they are approved again they do not delete one (nor for good, from the trash), add anybody by email, make a new
invitation code, make anybody a GM or get the rejoin key of a guest who is one (a GM could invite people for them),
offer the campaign, or switch to it from the All campaigns page: the server refuses it and says why, and the pages show
it gray. The invitation code there is still works, and the GM an offer was made to before can still accept it. They may
download and rename the campaign, restore it from the trash, take back an offer, make a GM a player, remove GMs, get the
rejoin key of a guest who is a player, and delete their account, with their campaigns or leaving those to the group. The
GMs there are already are not held to it: they invite people as before. Checked in `Users.requireApprovedOwner` and
`Authorization`, from the user as they are when the change is made. Somebody else signed in on a browser that holds the
owner's campaign login is refused adding people, a new code, making GMs and offering whether the owner waits or not, so
the answer does not tell which.

### Rules

- **Entering:** a user enters any campaign they belong to, from any device: signing in lists them all. A GM may enter
  **as a player**: the server then grants only player rights for that session. (The Player view, which only changes
  what the GM sees, remains as well.)
- **Joining:** the invitation code adds the joiner as a player: a signed-in user becomes a member they can come back to;
  a guest gets a rejoin key. The GM can also add an existing user directly (by email); the owner does so, and makes a
  new code, only while signed in as themselves. At most 10 emails that nobody here has are tried in an hour, for each
  campaign and for each user: the one signed in, or with nobody signed in the one whose place it is (all guests in one
  owner's campaigns count as one). An invitation code stays valid until a GM regenerates it, which stops new joins with
  the old one. Before joining, anybody with the code
  may ask for the campaign's name (the page an invite link opens shows it), and nothing else; a wrong code counts
  against guessing just as a wrong join does. The code goes in the request's body or as its `code` parameter, never in
  its path, so the server's access log leaves it out. Wrong codes are limited per browser, per address and for the whole
  server (`JoinThrottle`); a signed-in user meets only their own limit, so nobody can stop their joins by filling the
  server's.
- **Rejoin keys:** everyone may get their own (but not a superadmin's switch to somebody's place: that key is the
  person's own); only the owner, signed in as themselves, may get a guest's,
  player or game master (in a campaign without an owner any GM may get a player's; without the sign-in gate any GM, both), to send them a rejoin link: a co-GM may not, as the key lets whoever holds it in as the guest
  until the guest signs in. Nobody gets the key of someone with an account (they come back by signing in), and such a
  key only ever lets that account back in: a co-GM cannot become the owner, or anyone else, with it. Once a guest's
  place is an account's (the guest joined again while signed in), the logins of it made before, on other browsers, and
  their connections, work no more. Only a hash of each key is stored, so a key is shown when it is made and never again:
  getting a key makes a new one, and the earlier one stops working. **Forget me on this computer...**, for a guest on
  the board, logs the browser out of the campaign (also when it is in the trash, as it may be restored) and forgets its
  key; **Back to home** does neither.
- **Renaming, deleting, downloading, archiving and leaving from the home page**
  (`/api/me/logins/{participantId}/campaign`): the row names the caller's place, as the home page is in no campaign, so
  it must be one the browser is logged in to or the signed-in user's (404 for any other). Any of its GMs may rename it,
  as on the board, but not a superadmin on a visit in a GM's place. Only the owner, signed in as themselves, may delete
  or download it, or without the sign-in gate any of its GMs. All of that also after entering as a player, as that only
  narrows what they do on the board.
  The All campaigns page asks the same of an owner who is no admin: the login to their place is not enough. It answers
  a campaign there is none of as it answers an existing one (403) to somebody who may not switch to, download or delete
  it, so that nobody tells which ids are campaigns.
  Deleting checks it again in the campaign's turn, so an owner who has just handed it over is refused. Everybody in the
  campaign is cut off at once. Anybody archives a campaign, which changes only their own list: a guest, or a user who is
  signed in. Each change takes the campaign's turn and is checked again in it, as the changes made on the board are, so
  one whose sender was blocked meanwhile is refused. The dialog that asks to confirm a deletion names who is in the
  campaign and who of them is on the board, and its next session; an admin gets that for every campaign (All campaigns
  page).
- **The trash** (`CampaignTrash`): a deleted campaign waits there for 30 days (unless the server is set otherwise), then it is deleted for good. All of it
  stays as it was, its members' logins and keys too, but nothing reaches it: the repositories of the campaigns and of
  the participants leave it out of all they find, except where they are asked for the trash, so no login of it lets
  anybody in, nobody joins or rejoins it, and its calendar feeds show it no more. Its owner restores it, downloads it
  from there or, while they are approved, deletes it for good (without the sign-in gate, any GM of one nobody owns); one
  that an admin deleted (and does not own, whichever place in it they had switched to), only an admin restores or
  deletes for good. Admins see every campaign in the trash. The routes for it are open to a browser without a login that
  works, as the login of a guest whose only campaign is there does not: they ask for the login to that campaign.
- **Switching to a campaign** from the All campaigns page (its owner while they are approved, or a superadmin) logs the
  browser in as a game master on the server; it does not join with a key, so it renames and links nothing. The owner
  always comes in as their own participant (one is made for them if they have none); only a superadmin comes in as the
  campaign's game master, such as the guest who ran a campaign from before user accounts. That login is marked as a
  visit: it runs the campaign as that person, but does nothing that is theirs alone, from the home page or otherwise:
  archiving the campaign on their list, leaving it, deleting it as its owner, getting its rejoin key or its calendar
  address. It counts only while a superadmin is signed in on that browser, checked on every request, and ends when
  anybody signs in there: also for a request or a connection that read the browser's session just before. Its open
  connection is checked on each of its messages against the role of the account the superadmin was signed in with as it
  opened, and against a sign-in on the browser since; it is not ended when the browser's session runs out unused. An
  open board uses that session once an hour, and when it is shown again, so the sign-in and the logins in it last while
  a board is open, and the board closes when its login is gone: a connection outlives a session that ran out by an hour
  at most, as long as the page asks. The server does not end it by itself then. A switch made before switches were
  marked as such counts as one, in a guest game master's place, while a superadmin is signed in on the browser.
- **Offering a campaign to another GM** (its owner, signed in as themselves): it changes owner only when that GM accepts,
  since an owner answers for what is in it and it counts as theirs. One offer waits at a time, to a user who is a GM of
  the campaign; the owner takes it back until it is answered. A superadmin who switched to the owner's place can do
  neither: an admin changes the owner instead (below). Five offers may be made at once, then one each half minute,
  counted for the user who offers across all their campaigns. Only that user answers, in a browser signed in as them and
  through their own place in the campaign (a superadmin who switched to it can't), and only an approved user (or
  superadmin) can accept; anybody can say no. Accepting checks all of it again in the campaign's turn. An offer ends
  when it is answered or taken back, when the GM is made a player, is removed, leaves or deletes their account, when an
  admin changes the owner, and when the campaign goes to the trash; it does not come back. Only the two of them are told
  of it (so the preview of a deletion tells whom it is offered to only to the owner, not to an admin), where they are
  signed in as themselves and run the campaign as a GM (on the home page also when they entered it as a player). The
  owner is not told whether the account it is offered to waits for approval or is blocked.
- **Giving a campaign to another owner** (an admin, on the All campaigns page, at once: the new owner is not asked)
  makes the new owner one of its game masters: a player of it becomes a GM, and somebody not in it joins it as one,
  under their display name. The admin picks them from the approved users (and superadmins), whom the dialog shows with
  their email or, without one, how and when they first signed in (again where the admin confirms, as anybody may choose
  a name like another's), and their place in the campaign; an owner who is in it stays as a game master.
- **Renaming any campaign** (an admin, on the All campaigns page), without entering it: everybody in it sees the new
  name at once, as when a GM renames it.
- **Without the sign-in gate** (open hosting) nobody signs in, so there are no admins or superadmins, and anyone may
  create a campaign. A campaign's game masters manage that campaign alone (its images, the download and the import on the
  Campaign page; downloading and deleting it on the home page); its players, and the game masters of other campaigns,
  manage nothing of it.
- **Leaving and removal:** a GM removes a player, the owner (signed in as themselves) removes a GM, and anybody but the owner leaves by
  themselves, from the home page (at most 20 an hour from one campaign of places made within the hour, 429 after that
  to one who has just joined too, so that joining and leaving in a row does not go on without end, while a member of
  longer always leaves: `LeaveThrottle`); it takes effect at once (sessions, connections, and their tokens go
  back to the GMs). A user's place is given up only by a browser signed in as them. An owner is always a GM
  of the campaign; the owner can leave only once another GM has accepted the campaign, and without the sign-in gate, where nobody owns a campaign, its only GM can't.

## Resources

- **Tokens:** owned by one player of the campaign, or by the GMs when it has no owner. One owner keeps the interface
  simple; several owners per token (e.g. a shared companion) may come later. The owner moves and edits their tokens,
  and sees and edits their characters' sheets; the GMs can do anything with any token. Players never remove other
  players' tokens, and remove their own only while the campaign lets players add tokens. While the GM has paused the
  players (the rule **No PCs**), players cannot move, turn, resize, light or raise a PC, add or remove one, or move an
  object, nor put tokens back with Undo; their sheets still work. The server refuses it
  (`BoardAccess.requireNotFrozen`), whatever the client shows.
- **Objects, walls, fog, notes, maps:** the GMs'. Players see what is revealed to them; objects marked as movable by
  players can be moved by them, except while they are paused, and never stairs (an object with a tag).
- **Stairs:** only the GMs make them, tag them and move them. A player takes a PC they may move up or down stairs they
  see, unless paused; where walls stop the players' tokens the PC needs a way to them past no wall, and a wall, a
  window or a closed door (a secret one not found yet too) over where the stairs are walked shuts them at either end,
  which a player who tries is told. Players are told which ways of the stairs they see work, never the tags, where
  stairs lead, whether they arrive on hidden ones, or that a tag has no match. Only the one who took them undoes it, a
  player only while the stairs at both ends are where they were and still open to them.
- **Travel maps:** only the GMs make and paint them, mark hexes as explored or not, make, change and delete sites, add,
  name, place and delete parties, say whose PCs are in which, how far each is behind the in-game time and whether the
  players know of one of NPCs, add PCs and NPCs to them, move them and take them out (`PartyPeople`, `TravelParties`),
  send a party on a journey, halt it and take it back, and choose how far is explored and how long hexes
  take. The party travels only on a map the players see; hidden while it travels, the time it took waits until the map
  is shown. Only the GMs roll for what the party meets on the way, on tables of projects the campaign links to, and only
  they are told: in the answer to who asked and in a Dice log line the players are not sent; nor are the players sent
  what may be met, or how likely. Players are sent the hexes explored, and of the others only how many there are, the
  rivers and roads they share with an explored one (`TravelKnowledge`) and which one a party of theirs is in: no land, height or
  site. A party of NPCs they are sent only while it is not hidden and in a hex they have explored, and one they are not
  sent is answered as one that is gone. Of any party they are told which players have a PC in it, never the characters'
  ids, and not how far it is behind the time. Those kept in the parties are tokens of the travel map: the players see the
  PCs, and an NPC in a party of the players' once a GM shows it (a move hides it again), and are told which party each is
  in (`PartyPlayers`). Nobody in a party of NPCs is ever shown, nor that there is somebody: only NPCs are taken there, and
  hidden. A player changes the look of their own PC there, as on any map, and nothing else. A roll for all PCs there is
  for the players' PCs on every map and those kept there, and a rest for the NPCs in the party too: the Dice log names
  an NPC only when the players see it, and a rest with nobody to name is a line for the GMs alone. A PC that stands only on maps hidden from the players is called by its player in the Dice log (`PartyNames`), as is
  such a PC on any map, also in a roll from its sheet and a change of a resource everybody sees. They are never
  sent a hidden site, the GMs' notes on a site, that a site has a map of its own, or how far around the party is
  explored. Nor are they sent the picture a GM paints the map over, not even its id, or which hexes are painted (who
  knows the id is refused it unless something they may see shows the picture too: `ImageReferences.hiddenFrom`, where
  a PC does not show them the background of a hidden map); nor may they give their token that or any other picture not
  stored for tokens or lying under a map, whatever shows it (`ImageReferences.isForTokens`), but for the one it
  has; a road along a hex's sides they are sent with that hex. A
  site put back is hidden when the server does not know any more whether it was.
  They are told how long hexes take, and each may suggest one way for one of the players' parties on a map they see,
  drawn for everybody there, and take it away; a GM takes away anybody's. A way
  over land the players do not know is never refused for what is there, as that would tell them.
- **Campaign images:** per campaign. GMs manage them; players can upload a picture for their own token (for anything
  else they are refused), within limits,
  and get one of their own rather than the campaign's same one, unless they got that before, lately, or a PC on a shown
  map has it. A background they see nowhere they are refused, used or not. In a campaign as full as players may make it they are refused every picture but
  a sample, also one it has already.
  A GM makes one of them the campaign's picture. The home page lists the campaigns with their pictures, which it is
  in none of, so each comes from `GET /api/me/logins/{participantId}/picture`: only for one of the browser's own
  campaign logins or a membership of the user signed in (404 for anybody else), and whatever map uses it, as the GM
  chose it to be seen by everybody in the campaign.
- **Archive downloads** (a campaign, a map, a table project): whoever may download one gets one at a time for each
  user (without a sign-in, for each address, an IPv6 one's /48 as a whole, and for each browser at an address that
  stands for many people, those browsers together holding at most half the places, all of them when only one may go
  at once), a few in all on the server, each archive no larger than its share of a set size on the server's disk
  (512 MB as it is set), and each ended past an hour, below a set pace, or once its sign-in or campaign login no
  longer counts as it was let in (a block, a sign-out, a lower role: the sign-in's on the server or a campaign
  login's game master role; a game master's place taken away).
- **Imports** (a campaign, a map, objects or pictures from a file): an approved user has one under way at a time,
  however many browsers they use, whichever campaign it is into. The game masters who are none (guests, and those
  waiting for approval) of all of one owner's campaigns have one together, beside the owner's own, and so have those of
  all campaigns without an owner; without the sign-in gate, each browser has one. There are four in all on the server.
  One more waits up to ten seconds, without holding up the campaign, and is then refused, as is a ninth of the same
  user, or of the same guest's login, at once (`ImportPlaces`). What a file's JSON holds is counted before anything is
  made of it, and one that holds far more than the app writes is refused (`JsonSize`), as are the table files of one
  upload together (which is also refused as soon as its tables are more than a project may hold), and one table that
  holds far more than its rows may, saved or uploaded; the pictures of an archive are read one at a time.
- **Large answers of table projects** (a table, a project's search texts, the projects a campaign links to, what
  is rolled): what
  those being made and sent may take of the server's memory is bounded, in all and for each user, counted as rolls and
  uploads are, with some kept for those who have none under way; one past it is refused. An answer under 1 MB is not
  counted, and one that goes slower than a set pace is cut off (`LargeAnswers`).
- **Bodies of requests** other than uploads and the changes of a campaign (which have room of their own): those being
  read and handled may take a set part of the memory together, and one caller's a quarter of it, a signed-in user's or
  that of one campaign's guests, with the last quarter kept for those who have little under way; one past it is
  refused, and so is one that comes slower than a set pace. The first 16 KB of each are not counted
  (`ArrivingBodies`). Only the routes for tables, forms and creatures take more than 512 KB, and they refuse who is no
  game master before their body is read.
- **What a request's body holds** is checked before its route asks who sends it, so each list is checked as one, its length
  first (`ShortList`): a list of many wrong elements costs no more than one.
- **Image library:** server-wide pictures with labels. Anyone signed in (with an account or a campaign login) browses
  it, and downloads its pictures one at a time; an approved user (anyone without the sign-in gate) also several at once
  as one archive (at most 50; one such download at a time for each user, a number in all, each ended past 20 minutes or
  below a set pace, and each stopped once the login that started it no longer counts as it did; without the gate nobody
  has a user, so each browser counts on its own and one person with several can hold every place). Admins upload, rename
  and delete pictures and add, rename and delete labels, several pictures at once too; without the sign-in gate, any GM
  may. Those of them who may download several pictures at once also download the whole library, as such archives one
  after the other. An archive tells its pictures' names and labels, which whoever browses the library sees anyway; an
  upload puts on labels only as its uploader may, and one of a picture the library has already adds none and only puts
  the labels on it. A deleted picture waits in the trash for 7 days (unless the server is set otherwise), where only those who may change the library see it,
  get it served and restore it or delete it for good; then it is deleted. Using a picture in a campaign copies it among
  the campaign's images (reused when used again; for a player only when they got it before, lately, or a PC on a shown
  map has it, and it lies under no map, else they get one of their own, as for an upload, so that the room left does
  not tell them that the campaign had it; `ImageService.saveFor`): a GM for objects, tokens and backgrounds, a player
  for their token, within the player limits; a picture in the trash cannot be used. Deleting a library picture leaves
  the copies. The
  sample pictures that come with the app are shown with it to the same people, labeled by those who may label its
  pictures, downloaded and copied by the same rules, and never renamed or deleted; except that a player takes only the
  token samples, and a player's copy of one is never refused for lack of room (the samples are few and small, and each is
  stored once; so the room left may tell that the campaign had one).
- **Random-table projects:** owned by an approved user; private or public (read-only for every other approved user).
  A campaign that uses a project can roll on it regardless. Linking one to a campaign takes a GM who can read it, and
  then gives every GM of the campaign the use of it, whoever owns it: they list its tables and forms and fill in its
  forms (`/api/sessions/{id}/table-projects`, from which a form is copied into the campaign's creatures), the campaign
  creatures' forms roll on its tables, and the derived values roll on its tables for everybody.
- **Campaign creatures:** the GMs' (any GM of the campaign); players neither see nor roll them. Each creature is a form
  text, with a description, the look of its tokens and the project form it was copied from (shown only, no link), read
  and changed with `GET`/`PUT /api/sessions/{id}/creatures`. `POST /api/sessions/{id}/creatures/roll` fills in form
  texts the GM sends on the tables of the campaign's linked projects, whoever owns them, within the request's time and
  size limits; it reads no other table project, so a GM cannot roll a project they could not link.
- **Planned sessions:** the GMs plan, move and cancel them; everybody in the campaign sees them, and each player may
  say that they can't make one (a GM cannot say it for them). They are asked for as one of the home page's campaigns,
  `/api/me/logins/{participantId}/schedule…`, by the same rule as its pictures: only one of the browser's own campaign
  logins or a membership of the user signed in (404 for anybody else), with the role as the campaign stores it, not
  as the login remembers it. `GET /api/me/schedules` lists them for all of those at once (empty without any).
- **Calendar feeds:** each person's own: a signed-in user's has the planned sessions of every campaign they belong to,
  and is given only to a browser signed in as them; a guest's, and that of a user's place in a campaign reached with a
  campaign login only (without being signed in as them), those of their one campaign. Calendars fetch `GET
  /api/calendar.ics?key=…` without a login, so the key, 32 random bytes, is the only check; it goes in `key`, which the
  server's access log leaves out. The address is shown only to its owner (`…/calendar-feed`, or `/api/me/calendar-feed`
  for a signed-in user; not to a superadmin's switch to their place), who may get a new one at any time, up to five a day (the first one counts too; 429 after that):
  the old one then shows an empty calendar, after 30 days answers 410 Gone, and is forgotten (404) 90 days after it was
  replaced. A guest removed from the campaign, or whose campaign is deleted for good, loses their addresses with the
  place (404, as an address never made); while the campaign is in the trash the calendar is empty. A feed has no names
  of players in it, only each campaign's name, the session's time and the GM's note.

## Enforcement

- Every check is made by the server, on every request and WebSocket message. The frontend only hides what you cannot
  do.
- A user's server role and status are checked on every request, so blocking, unapproving or demoting takes effect
  immediately, not when the sign-in expires. A request is checked as it arrives and again once its body has arrived
  or it has waited for its caller's other requests (`LetIn`, `BodyArrivedCheck`), which may be long after: one whose
  sign-in is no longer the same user's with at least the same role, or whose campaign login is no longer the same
  place (a game master's still one) or was logged out meanwhile (not seen with `rrpg.sessions.in-memory=false`, nor is
  a sign-out after a sign-in moved the browser), is refused as not logged in. A role gained meanwhile changes nothing,
  as the request has the roles it was let in with. A change of a campaign is checked again in the campaign's turn: the
  turn is taken as the request's body is read (`TurnTaking`), and for a change from the home page's row, whose path
  does not name the campaign, by its handler (`OwnCampaignController.inTurn`). "On every request" means HTTP requests
  and WebSocket messages: an open connection is checked on each message it sends (`ConnectionCheck`), and closed when
  something about its participant changes. A command is checked again once it has its campaign's turn, so one that was
  waiting for it when its sender was blocked, removed or made a player is dropped. The check goes by the users as the database holds them: the server keeps
  them read in memory (`UserDirectory`), asks the database while a change of a user is under way, and reads that user
  again when it has ended (a minute later when it did not end committed, as the database may have it all the same), so
  a block acts on the same request as if every check asked the database. The users are changed only through the app
  while it runs: one changed straight in the database is not seen until that user is next changed through the app, or
  a restart, so whoever does that restarts the app.
- A browser's HTTP session (its sign-in and its campaign logins) is in the database (Spring Session), and, once it
  holds a sign-in or a campaign login, kept read in memory too (`KeptSessionRepository`), so that a request in play
  reads none. What a session holds is in the database before it counts: a sign-in, a login, a logout and the end of a
  session are written as their request ends, which fails when they cannot be, and the session is read again by the
  next request (by every request for a minute, when such a write failed). So while the database is away nobody new
  gets in, and a browser that tried to log out is refused until it is back. A session that a sign-out, a block or a
  deleted account ends has ended in memory before the database is asked: when that fails the browser is out all the
  same, and the row is deleted once it can be (unless the server restarts first, which would find the session again). Only when a session was last used waits to
  be written (`rrpg.store.flush-delay`): after a crash one may run out that much earlier, never later. A session
  without a login or sign-in, which anybody can make, is never kept, and the sessions of a sign-in (to end them all)
  are always asked of the database.
- Who may do what is decided in one place, `security/Authorization`: the server roles (admin, superadmin, approved
  users who may host, who may change the image library) and, in a campaign, its members, game masters and owner.
  Services and controllers ask it, giving who is asking. The URL rules in `SecurityConfig` only say who must be signed
  in for a path; the board's rules about maps and tokens (`BoardAccess`) build on the campaign checks.
- The WebSocket opens only for a campaign login (a sign-in alone opens none), and a WebSocket command for a campaign
  (`/app/session/{id}/...`) is refused unless the connection's campaign login is in that campaign, before any handler
  sees it. A change over HTTP waits for its campaign's turn only when its campaign login is in that campaign or the
  browser is signed in by an approved user; anybody else (also a sign-in waiting for approval) does not wait
  for it, and so cannot hold up the campaign.
- What a WebSocket connection sends is read at 2 MB a second at most, once it has sent 2 MB, counted as unpacked and
  with 1 KB for each piece, pings included (`ReadingPace`). The work it makes counts for its participant, over all
  their connections and when they connect again (`ReadingWork`): a little is theirs whatever anybody else sends, ten
  times as much as long as their campaign has not used up its part of it, and what they take past that comes out of half
  of the server's processors, which all participants share, a quarter of one processor each at most. A client that sends
  more is slowed down, and one that goes far past its own has none of the campaign's part until it has sent little for
  a few seconds, which leaves it to those who play. Who takes little, as somebody who drags a token does, does not wait
  for the others, as long as no more than about a full campaign does so (on fewer than four processors, less); what is
  kept for that is shared by all campaigns. Once a connection is closed, little more of
  what it sent is read.
- A participant has two boards loaded at a time, a GM's looks from a spot among them (`BoardLoads`); the others they ask
  for wait, so that the rest of the campaign do not wait behind all of them. What works out the fog keeps the
  campaign's turn, which its commands wait for, a second at most while it waits for a thread (`FogThreads`).
- A WebSocket command may come in 32 messages at most and be 128 KB (`ClientFrames`), and the connection that sends more
  of one is closed. What has come of it is read only when it may be whole. The app sends each command in one message.

## Existing campaigns

Campaigns from before accounts have no owner, and nobody gets them by signing in: an admin gives each to somebody on the
All campaigns page (see [Deleting an account](#deleting-an-account)). Until 2026-12 the first superadmin got them all
when they signed in. Their participants stay guests, with their rejoin keys; a player can link themselves to an account by joining again
while signed in.

## Implementation phases

1. **Users** (done): a user table (Google `sub`, email, name, status pending/approved/blocked, admin flag).
   Superadmins come from `RRPG_SUPERADMINS`; the hosts of the older `RRPG_GM_ALLOWLIST` were moved there. Everyone
   can sign in; status is checked per request. Until the admin page of phase 3, only superadmins can host.
2. **Membership** (done): participants linked to users (guests have none), campaigns to their owner. Signing in lists
   the user's campaigns, on any device. Existing campaigns went to the first superadmin when they signed in (no more).
3. **Admin** (done): a **Users** page (`#/admin/users`, in the home page's account menu for admins) to approve, block and
   unblock users, and for superadmins to make admins (whoever opens it without being signed in as an admin is asked to
   sign in, or told that only admins can open it); the **All campaigns** page shows each campaign's owner and lets
   an admin rename it and give it to another approved user. Admins use both pages without being in any campaign.
4. **Campaign roles** (done): owner versus GM; GMs add and remove players, add users by email and make new join
   codes; the owner makes and removes GMs and offers the campaign to another GM; entering as a player gives player rights.
   A login's role is read from the database on every request. Without the sign-in gate nobody
   owns a campaign, and every GM does what the owner does, but offers it to nobody.
5. **Immediate effect** (done): blocked users and removed GMs are cut off at once, as removed players are: their
   campaign logins stop working on the next request, and their open connections are closed. A block ends every
   sign-in, campaign login and connection the user made before it, on every browser (also one signed in as somebody
   else since, and a connection opening at that moment), the requests of theirs whose bodies have yet to arrive, the
   address of their calendar and every way to sign in but their first; letting them back in brings none of them back:
   they sign in, enter their campaigns, ask for a calendar address and add their other ways to sign in again. A guest login
   the same person made without signing in is not theirs as a user, and is not affected.
