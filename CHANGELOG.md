# Changelog

All notable changes to Eaon are documented here. Format loosely follows
[Keep a Changelog](https://keepachangelog.com/) — newest release on top.

## [Unreleased]

## [2026.8.0] — 2026-12-21

### Added
- **Call from the start page.** The sound-bars button is on the Chat start page and on a project's, not only in a chat's header. Press it and a new chat opens with the call already ringing and its card down. What you ask for first goes in as the chat's first message and names it. Hang up before asking for anything and the new chat goes away again, leaving the start page as it was.

### Changed
- **Eaon is now under the MIT + No Claude License (MITNC-1.0)**, instead of the Apache License 2.0. It gives everyone MIT's terms except Anthropic, PBC, its affiliates, and the products and systems they run, which get no rights to Eaon at all. Releases up to 2026.8.0-beta.2 were published under the Apache License 2.0.

### Fixed
- **Menus are frosted glass again under See-through.** With See-through on, menus, the message box and Eaon's other liquid glass let the page behind them show through almost sharp, most of all with Glass blur turned up: the start page's words ran under the model menu's rows. The frost behind them is solid again, and menus and dialogs soften their edge more, so the words behind no longer run bent along their top.

## [2026.8.0-beta.2] — 2026-12-19

A beta, for those who turned on beta updates (Settings → General → Beta updates).

### Added
- **Health Vietnam plugin (open MCP).** Zero-auth Streamable HTTP connector (`https://healthvietnam.com/mcp`) providing 12 read-only tools for WHO Asia-Pacific clinical calculators & methodologies, medical guides, and Vietnam healthcare directory/job search (educational, non-diagnostic scope).
- **The Ghostty terminal engine (beta).** Settings → ADE → Look → Terminal engine runs your terminals on Ghostty's own terminal core instead of xterm.js. It's built to stay light. It loads only once you pick it, and a terminal draws only when something changes, so an idle one uses no CPU. A terminal full of output uses about half the memory, keeping about 5,000 lines of scrollback instead of 10,000, and closing a terminal gives all of its memory back. New terminals use it straight away, and open ones when Eaon next starts. Find highlights the match it's on rather than every match, and the cursor is a steady bar. If Ghostty can't start, terminals use xterm.js as before.
- **Sign in with GitHub for Eaon Lite, no GitHub CLI needed.** Some Eaon Lite models are only for people signed in to GitHub, or who starred Eaon there. Until now Eaon could only check that through the GitHub CLI. Now a model that asks shows Sign in with GitHub under its message. A short code appears; Copy code and open GitHub takes you to github.com to type it and approve Eaon, and the reply goes through once you have. Eaon asks GitHub for no permissions, so it can see only who you are and what you starred. Settings → Model providers → Eaon Lite shows the account and signs you out. Without that sign-in, Eaon uses the GitHub CLI's account as before. These models now also say what they want (a GitHub account, a star, an older account, or a break until tomorrow), where before they said the key wasn't allowed.
- **Dictate with xAI.** Settings → Model providers → Speech to text lists xAI, with Grok Voice Transcribe 2.0, beside OpenAI and Groq; the ADE's own dictation picker has it too. With nothing picked, dictation now tries OpenAI, then Groq, then xAI, so an xAI key alone is enough to dictate.
- **Search finds single settings, not only pages.** Type in the search field at the top of Settings and each setting that matches is listed under the matching pages, with the page and heading it's on: "slider" finds Reasoning slider, under Appearance · Preferences. Words count from their start and in any order, a setting whose name begins with what you typed comes first, and the part of the name you matched is in bold. Pick one, or press Enter for the first result, and its page opens scrolled to that setting, which lights up for a moment. A setting in a folded section, like the command sandbox under Advanced agent controls, opens its section. The arrow keys move through the results. A setting only macOS has, like Font smoothing, is found only on a Mac.
- **Workers ask for the access they need.** When a worker or a chat needs a plugin it has no tools for, like GitHub or Gmail, it puts a card in the thread with the app's logo, what it needs it for, and one button: Connect GitHub, or Let Nova use GitHub when it's connected but not that worker's. Eaon words the button itself, so it always says what it grants. Once it's done, the worker hears so and picks the job back up. The cards are laid out by the agent from Eaon's blocks as it goes, and the instructions it gets for them are about a quarter shorter than before.

### Changed
- **Your answer goes straight to the worker.** Answer a worker's question while it's working and it reads your answer at its very next step, in the same turn, instead of after it finishes what it's doing. When it isn't working, it starts on it right away, as before.
- **A calmer Chat sidebar.** New chat leads, with Models, Library and Plugins a step back under it, so your chats read first. The search row is just Search until you point at it, when its view menu and New project come up. With nothing to list it says so once, quietly, instead of showing empty Projects and Chats headings with a rule between them, and Projects appears once you have one. A project's chats line up under its name, an empty project offers New chat, and only folded projects show a chevron.
- **Voice calls are in Chat now, not the ADE.** A chat's header has the sound-bars button, in any chat, project chats included. Press it and talk to the chat out loud. What you ask for goes into the chat as a message, as if you'd typed it, the agent replies there as usual, and the voice tells you what it said or did. Ask while it's still replying and your message waits for that reply to finish. Say "stop" and it stops the reply. The card that drops from the button shows the chat, how long the call has run, the last thing it sent with a dot while the agent works on it and a check once it has replied, and mute and hang up. The call goes on when you open another chat, where its pill sits in that chat's header, or leave Chat, where the pill sits at the top right. The ADE's call to its terminals is gone, and so is its button.
- **Switches slide.** Every switch of a few choices (a worker's Details tabs, the command rules in Settings, Usage's two tabs, and the rest) is one sunken track now, with the chosen option on a raised pill that slides over when you pick another. The arrow keys move between the choices.
- **Write to a worker while it works, and it reads it right away.** A message you send while a worker is busy used to queue until its reply was done. Now it is sent at once: the worker reads it at its next step, without stopping, and can change course from there. Your message shows in the thread where it was read, with the rest of the reply after it. A goal, or mail from a colleague or a chat app, still waits for a turn of its own, and so do messages to workers on Codex or Claude Code.
- **Hiding the sidebar is one smooth slide.** The sidebar slides out by its own width along with the page's edge, instead of being wiped away while the page slid over it. The top bar's buttons open out as it goes, the tabs' row rides along with it, and nothing jumps on the first frame. The slide is a touch slower, on a gentler curve.
- **Eaon Lite's effort menu lists the levels each model takes.** Eaon's gateway now says which reasoning levels each Eaon Lite model offers, and the effort menu shows exactly those. A model with none has no effort menu.

### Fixed
- **Pages open without Eaon freezing under See-through.** With See-through on, and most of all with a live wallpaper playing, opening a page or a Settings pane could freeze Eaon for half a second or more, and the page then showed up empty cards that filled in a moment later. Two things were waiting on the graphics card: drawing liquid glass for each new card size, and the check every two seconds of how readable text is over the wallpaper. Neither waits on it now. A page's glass is drawn in the background, frosted for a moment and then liquid, and sizes already drawn are kept, so a page you open again has its glass at once.
- **A question that no longer matters goes away.** A worker's question used to stay on screen after your answer to another one made it moot (say, "stop"). Now the worker hears which of its questions are still open with every answer and takes back the ones that no longer apply, and each question has a × to dismiss it yourself. Dismissing one tells the worker to stop waiting, without waking it.
- **The call card's main button can be read again.** When a voice call couldn't start, its Voice settings (or Call again) button was a white pill with a label you could barely see, because with See-through on the label took a see-through tint for its colour. The label is now the page's own solid colour: dark on the white pill, white on the dark pill in the light theme.
- **See-through no longer turns purple while your Mac is busy.** With your desktop's wallpaper behind the app, a Mac short of memory could put Eaon's Dusk wallpaper there instead, until it caught up. It happened when macOS answered "which picture is on the desktop?" without naming one, or when it was too busy to answer before Eaon had ever heard from it. Your desktop's picture now stays, or, if Eaon has yet to learn it, the app's own background shows until macOS answers, and the picture comes in by itself. Dusk still stands in when the desktop's picture is really gone.
- **The ADE's terminals no longer fill memory while Eaon is in the background.** With Eaon minimized or behind another app, coding agents kept printing faster than its terminals took it in, and the window's memory grew for hours (4 GB with five Claude Code terminals). A terminal that falls far behind now keeps only its newest output, and the program in it redraws its screen once you're back, as after a reload.
- **Eaon Remote works properly in Safari on iPhone.** Tapping a field no longer zooms the page in. With the keyboard up, the header stays put and the message box sits right above the keys. Tapping a terminal key like ↑ no longer brings up the keyboard, and sending no longer closes it. Back from the lock screen or another app, it reconnects at once. It loads faster too: the terminal is fetched only when you open one.
- **Eaon Lite says it's down for now when it is.** When the service behind an Eaon Lite or Eaon Event model turned down the gateway's own key, Eaon told you to fix your key, which you couldn't. Now it says the service is having problems right now and to try again in a few minutes.

## [2026.8.0-beta.1] — 2026-12-14

A beta, for those who turned on beta updates (Settings → General → Beta updates).

### Added
- **Set up your look when Eaon first opens.** The setup's light or dark step now offers every colour theme too, and a new step sets See-through and liquid glass: on or off, your desktop's wallpaper or one of Eaon's, and liquid glass off, Frosted, Clear or Crystal. While that step shows, the setup itself is see-through, so its card is real liquid glass over the wallpaper you pick and each choice shows as it will look.
- **Live wallpapers: Reef and Shoal.** Two of Eaon's own wallpapers now move. Behind the app, creatures made of characters on small tinted tiles swim across a faint grid. Reef has sea turtles, schools of fish, jellyfish and flowers floating on turquoise water. Shoal has grey sharks circling over pale, dotted paper. Each comes light and dark to go with the theme. Pick one in Settings → Appearance → See-through → Wallpaper → Eaon. They hold still while Eaon is hidden, with Reduce motion on, or with Play the animation off. They're already drawn in characters, so the Style picker steps aside for them.
- **Four more live wallpapers: Pond, Fathom, Pines and Meadow.** Pond is koi of five varieties (red and white, gold, red-capped and more) winding under drifting lily pads, some with a lotus open, and rings spreading on the water now and then. Fathom is a humpback and her calf crossing the deep blue, long pale flippers out, through marine snow. Pines is three rows of snowy pines along the bottom, nearest at the sides, with snow falling at three depths and a gust about once a minute that bends their tops. Meadow is grass drawn in strokes that lean with the breeze, a few wildflowers, and fireflies that glow softly for a moment every few seconds. Pines and Meadow keep to the bottom of the screen, so the sky behind your text stays clear. Each comes light and dark, and they're in Settings → Appearance → See-through → Wallpaper → Eaon with Reef and Shoal.
- **Eaon on Raspberry Pi OS, 32-bit too.** Besides the arm64 .deb, which 64-bit Raspberry Pi OS installs, each release now has a 32-bit Arm build (an `armhf` .deb and an `armv7l` AppImage), for 32-bit Raspberry Pi OS on a Pi 2, 3, 4, 5 or Zero 2 W and other armhf systems. Local models, dictation on the computer and the terminal are compiled for it too. Computer use isn't available there yet, because its engine has no 32-bit Arm build.
- **Install on Linux in one line.** `curl -fsSL https://raw.githubusercontent.com/eaonlabs/eaon-desktop/main/scripts/install.sh | sh` works out your distribution and processor and picks the package. It checks the download against the release's checksum and installs it with apt, dnf, zypper or pacman, so the libraries Eaon needs come with it. On any other distribution, or without sudo, it installs the AppImage for your user, with a launcher in the app menu, and unpacks it where there's no FUSE. It says plainly when a computer can't run Eaon: a Pi Zero or Pi 1, or a musl system like Alpine.
- **Predictive text.** As you type to a chat, a worker or a coding agent in an ADE terminal, the words you're likely to write next show in grey after the caret, with a Tab key beside them. Tab writes them in, → takes one word, and Esc hides them. Messages you've sent before finish themselves straight away, from a list kept on this computer; otherwise a small, fast model from a provider you're signed in to finishes the sentence once you pause. Settings → General → Predictive text turns it off, picks the model, or keeps it to your own messages so nothing is sent anywhere.
- **Interrupted work carries on when Eaon opens.** Close Eaon (or have it crash, or the computer restart) while an agent is working, and the next time Eaon opens it picks up where it left off. A chat's unfinished reply goes on. On a Mac or Linux, so does a Claude Code, Codex, OpenCode or Eaon Code agent in an ADE terminal: it comes back in its own conversation and is told to carry on, even in a session you haven't opened yet. Each agent is asked to check what had already finished before repeating anything. Work cut off more than a day earlier stays as it is, and Settings → General → Carry on interrupted work turns it off.
- **Talk to your workers.** Press the sound-bars button next to a worker's message box and talk to it out loud. It answers in its own voice, as itself: its personality, memory and recent thread come with it. Anything you ask it to do goes to the worker, which does it while you talk, and the voice tells you when it's done. A card over the top of the page has the worker's face and a live meter, the transcript, mute, hang up, and a gear for speed, language and the voices to hear and pick from. Each worker keeps its own voice (Details → Voice). A finished call stays in the thread as "Voice chat · 01:08" with thumbs, and the worker reads what was said on its next turn. Settings → Voice links an xAI (Grok Voice) or OpenAI (Realtime) key; it stays encrypted on this computer.
- **Talk to every terminal in the ADE.** The sound-bars button at the top of the ADE starts a voice call with every terminal in the project at once, the coding agents in them and plain shells, and a card drops from it with each of them as a small chip (a dot while it works, a check when it finishes), who you're talking to, how long the call has run, a field of glowing dots that rises with whoever is talking, and mute and hang up. Call them by name ("Sarah, run the tests"); without a name it goes to the one you last talked to. Ask for another CLI ("get Codex on the docs", "open a shell and build it") and the voice opens a terminal running it, starts it on the work, and can close it again; it needs no terminal open to begin with, so it never depends on one Claude Code session. When any of them stops, including work you typed to it yourself, the voice tells you who finished and what it did, or reads out what it's asking and picks your answer. Put the card away and the call goes on, with the button glowing; leave the ADE and a small pill at the top keeps it in reach. Calls use the xAI or OpenAI key linked in Settings → Voice.
- **Read aloud in the voice you choose.** Settings → Model providers → Voice → Text to speech picks who reads replies aloud: this computer's own voice, Grok, OpenAI or a provider of your own that can speak, or Automatic, which tries them in turn. Play a sample lets you hear it first. When the one you picked can't read, this computer's voice does instead, and a notice says so.
- **Everything a worker made, in its Library.** A worker's Details panel has a Library tab with the files, pages and pictures it has made, across its conversation and its other threads, newest first. Pictures show as tiles, everything else as a row with what it is and when it was made; click to open it, or show it in its folder. Anything you've since deleted drops out. Settings now opens from the sliders button at the top of the panel, which leaves Details, Library and Memory as its tabs.
- **Pin and hide workers by dragging them.** Drag a worker in the Workers sidebar and a place to pin it opens at the top, with a Hidden place under the list. Pinned workers sit at the top as tiles, face over name, in the order you pinned them, with a dot when one needs you. Hidden workers fold into a Hidden section you can open, and they keep working. If one needs you, the folded heading shows a dot. Drag a worker back to the list to undo either. Right-click a worker, or use its … menu, to pin, unpin, hide or show it without dragging.
- **Things to try with a worker.** The top of a worker's Details suggests a few things to do with it, like setting up a routine, making something or getting to know you. A tap writes the question into its message box for you to edit and send; that suggestion then goes, and Hide puts the list away. Ones that no longer apply aren't offered, so a worker with a routine doesn't suggest one.
- **Choose what the plan rings show, from the rings.** Right-click a ring, or open its card and choose Change rings, to pick the two plans the rings show. Claude Code and Codex list each of their accounts too, so a ring can stay on one account (a second Claude login, a work Codex) instead of following whichever is in use; two rings on the same plan carry their account's initial. Settings → Usage → Choose rings has the same list.
- **Clean up merged worktrees.** Settings → ADE → Cleanup can remove the worktree Eaon made for a session once its pull request has merged, checking every 10 minutes, and take the session off the sidebar. The branch and the agents' conversations stay. It leaves alone the session you have open, one with a terminal that was busy in the last 10 minutes, one with uncommitted changes or commits the pull request didn't have, and one made after the merge. It's off by default, and Clean up now runs it at once.
- **Choose the account Swarm runs on.** Settings → Agent swarm picks which connected account and model Swarm's sub-agents use, apart from the chat's, and how many work at once (2 to 6, 4 as before). With no model chosen they use the chat's model when that account has it. The Swarm chip in the composer names the choice, turns amber with the reason when that account isn't ready, and opens the page when clicked.

### Changed
- **A calmer Settings.** Every page opens with the same quiet header: its name, a line on what it's for, where it stands beside the name (Memory On or Off, the Local API Server Running or Stopped with Start and Stop beside it), and its own buttons at the right. The column is a little wider, cards have a lit top edge, section names are quieter, and a page in tabs (Workers) uses pills like Usage's. MCP Servers lists the servers first, one line each, with the app's logo, a dot and a word for its state (tools, starting, needs sign-in, error, off) and what it runs. Payments shows your card as a card: its face fills in beside the fields as you type, and a saved card shows its face with Replace and Remove.
- **Clearer Speech to text and Text to speech.** Settings → Model providers → Speech to text and Text to speech open on a card saying what dictation or reading aloud uses now, or what’s in its way, with the fix as a button (Add key, Play a sample). Their choices sit in cards of rows with outlined menus, like the rest of Settings, where they were loose paragraphs with red and blue lines of text between them. The group names in the providers list have room above them again.
- **What’s new in 2026.8.** After an update, the one-minute tour of what’s new is about 2026.8’s new features, tab by tab: predictive text, talking to your workers out loud, a worker’s Library, talking to every terminal in the ADE, and live wallpapers, liquid glass and the voice that reads aloud in Settings. A new install still gets the tour of where everything is, and both are in Settings → General.
- **Flat, bolder worker faces.** A worker's face is now one solid colour, with no light or shadow on it, and its eyes are shorter, chunkier pills that sit a little closer together. The Bun and Blob shapes sit turned a little, eyes and all. White joins the colours, with a hairline edge so it still shows on a light page. Every expression, blink and glance works as before.
- **A tidier top bar on a worker's page, and a side that slides.** Activity, Browser and Details sit together in one capsule at the top right, the open one lit, with More beside it as a plain icon, where there were four ringed buttons. The panel they open beside the conversation now slides in from the window's edge and back out, and switching between them while it's open just swaps what's there.
- **No Thinking pill.** While a reply is on its way, the conversation no longer shows a pill saying Thinking under the turn's Working line, which already says so. Screen readers still hear it.
- **Pictures develop through a field of dots.** While a model makes an image, its tile is a dark field of fine dots with slow folds of light washing across them, tinted from sky blue through lilac to peach. When the picture is ready it comes up through the same dots, from the middle out: each dot takes the picture's colour and swells until they join into the whole image, with a thin glint along the edge. Pictures in earlier conversations just fade in, and with Reduce motion on the dots hold still. Above the pictures is one quiet line, a twinkling sparkle, what it's doing and how long it has taken, where the prompt and a timer used to sit; the prompt shows when you point at a picture, and in its full-size view.
- **A tidier ADE top bar.** Review, the voice call, New terminal and the dock's switch sit together in one capsule of matching round icons at the top right, where they were buttons of different shapes, some with words and some without. Each still says what it is when you point at it, and Review keeps its count of comments.
- **New icons.** Every icon in Eaon is new, in one style throughout: smooth shapes with soft corners in the sidebar, Settings, the message box, menus, the ADE, Workers and chats. Where the set has nothing that means the thing (the agent, memory, git branches and pull requests, match case, whole word and regex in find), Eaon draws its own in the same style. They keep the weight the old ones had, so they sit beside text the way those did. The copy button on code blocks uses the new copy and check, and Keyboard shortcuts in Settings has a keyboard.
- **Liquid glass.** With See-through on, Eaon's glass is liquid: the edges of cards, the sidebar and the Settings list, the message box, ADE tabs, buttons, fields, switches, menus and dialogs curve the picture behind them, the way the rounded rim of thick glass does, while their middles stay frosted so what's written on them reads cleanly. Appearance → Glass sets how strong it is (0 turns it off) and how it looks: Frosted, Clear (more of the picture comes through) or Crystal (a thicker lens and brighter edges). Lit from above, with a soft shadow under them, they read as slabs with depth rather than boxes with an outline. The curve follows the picture live as the window moves or a video plays. The accounts' cards on Settings → Usage are glass now too; before, the picture showed through them sharp, behind their text.
- **A new tab switcher in the sidebar.** The tabs at the top of the sidebar sit in a rounded track, and the one you're on is a raised pill with its name beside its icon while the others show just their icons. Pick another and the pill slides over to it as that tab opens to its name and the old one folds back to its icon. Hovering a tab lights it softly. With Reduce motion on, it switches at once.
- **Switching tabs is one smooth motion.** Picking another tab, or pressing ⌘1–⌘3, used to build the new page in front of you: a blank moment, then rows cascading in and the title fading up a beat later, while the pill stuttered across. Now the page you're on holds still while the new one gets ready, then the two crossfade, the new one whole, as the pill glides to the new tab, the icons slide to their places and the names open and close. A click made while it lands goes where you aimed it. With Reduce motion on, it switches at once.
- **Settings and every page open smoothly.** Opening Settings, Plugins, Models, the Library, Pull requests and the other pages, and going back, used to swap the window in a single frame, with the page's parts then rising in one after another. Now the window crossfades to the new page, which arrives whole and rises its last few pixels into place, while the wallpaper and the sidebar stay still. Settings' controls work straight away, even while it's still fading in. With Reduce motion on, pages change at once.
- **Clearer tab icons.** Chat's tab is a rounded speech bubble and the ADE's a single terminal with a prompt and cursor, drawn the same size as Workers' face so the three read as one set at the tabs' small size.
- **Current logos, drawn sharp.** The apps, model providers, agent CLIs and cloud providers across Eaon (Plugins, Model providers, the model picker, Connect apps, the ADE's terminals, Environments) show each brand's own mark as an SVG, so they stay sharp at any size. Codex shows its own mark rather than OpenAI's, Zoom its current one, and Google Cloud its colours. The marks drawn in black (GitHub, Vercel, Render, Prisma, Netlify and others) switch to their own light versions on the dark theme, so GitHub's and Render's no longer sit on a white square there.
- **Workers look softer.** Each worker is a soft 3D figure now: matte and stuffed-looking, lit from above, going a cool violet underneath, with pillowy edges and a shadow on the ground.
- **Workers' eyes change with how they feel.** Each worker has two slim, dark, slanted eyes set high on its face, glancing up at you. When its mood changes the eyes reshape into the new one instead of switching: they bend into smiles when it's happy, round out in surprise, tilt down when it's sad, close into soft curves when it sleeps and turn into hearts when it loves something. A worker waiting on you looks right at you with a quick double blink, instead of the squint it used to give.
- **A worker's thread shows the conversation, not the work.** Its thinking, tool steps and diffs stay out of the thread, and files it made show as cards that open them.
- **The agent plan moves with the work.** The step being worked on has a comet running round its ring; when a step is done its mark fills in, the tick draws and the rail fills down to the next step.
- **The Mac installer follows light and dark mode.** The window the disk image opens to was light grey whatever your Mac's appearance. Finder now draws it in your own, dark or light, with Eaon and Applications larger and side by side, and its title is Eaon and the version without "-universal".
- **No outline when you click into a field.** The message box and the text fields in Settings no longer draw a ring or a brighter edge when you click into them; the caret shows where you're typing.

### Fixed
- **Liquid glass on the parts that were missing it.** With See-through on, Plugins' search, Custom server, the kinds of app and every Connect button were flat dark pills on the picture; they're liquid glass now, like the rest of the page's controls. So are Environments' list and tiles, the Workers team table and its New worker row, Usage's open tab and Tool activity card, and the Model providers pane. A worker's Details panel no longer paints a solid slab beside the conversation: the picture shows through it and its cards are glass, with its name pill and the round buttons at the top. The question card and the chips under a worker's first message, which nearly vanished over a bright wallpaper, read clearly with glass's light along their edges.
- **The project bar no longer shows through the message box.** On the start page, the band under the message box (Work in a project, the branch) was tucked up under the box, and with See-through on its top edge showed through the glass box as a second outline inside it. It now hangs from the box's bottom edge, starting where the box ends, as plain frosted glass.
- **The usage card's plan has room round it again.** With See-through on, the plan inside the card a usage ring opens was drawn as a glass card of its own, with nothing between its edge and the name, bar and Details inside it. It sits flat on the card's glass again.
- **The .rpm installs on openSUSE.** Its dependencies were named only as Fedora names them, and openSUSE calls GTK, NSS, libnotify and the screensaver library something else, so zypper found nothing to install them with. Each now gives both names.
- **The .deb's dependencies on Debian 13 and Ubuntu 24.04 by their new names.** The 64-bit time_t change renamed GTK's and AT-SPI's packages (…t64). The old names still work on 64-bit systems, but not on 32-bit Arm, so each is now listed by both names.
- **The muted button on a call shows it's muted.** Muting an ADE call turned its button into a blank white square: the microphone mark was drawn nearly see-through on it. It's a round light button with a dark crossed-out microphone now (the other way round in the light theme), and the small call pill's mute button matches.
- **Cursor shows the plan you're on.** Cursor's ring and card said Free for paid plans and team seats, because they read the plan Cursor last saved on this computer, which goes stale while Cursor is closed. They now ask Cursor for it, as Cursor does itself, and use the saved one only when Cursor can't be reached.
- **No other login's limits on a Claude account.** Signing in to Claude Code as someone else in the same folder (`claude /login` in a terminal) kept showing the previous login's limits and plan on that account until the new one reported its own. Figures from before the switch are now dropped.
- **No seam where the dock meets the ADE.** With See-through and liquid glass on, the dock beside a chat or the ADE's terminals drew a bright line across its top and a strip of bent wallpaper down the edge it shares with them. It's plain frosted glass now, flush as before, with only its thin edge where it meets them.
- **A calmer Workers sidebar.** The places along its top are a quiet row of icons, with only + in a circle, and + now starts a worker, a team or a group chat from one menu. The "Workers" heading is gone, Group chats shows only once you have one, and each worker is one line, its face, name and last line, with one amber dot when it waits on you. The New worker button no longer falls off the edge, and Settings and Connect apps at the foot lose their outlines.
- **A clearer hang-up button.** The red button that ends a voice call shows a solid phone handset, a little larger, where it used to be a thin outline that read as a squiggle.
- **A worker's name no longer sits on the tabs.** With the tabs kept in the top bar, a worker's face and name, which move up into the top bar's middle in a wide window, landed on top of Chat, Workers and ADE. They now stay just under the bar whenever the tabs are up there.
- **Your team reads over any wallpaper.** With See-through on, the team table and its New worker row were nearly clear, so a bright or busy picture showed straight through the text. They're frosted glass now, like the other cards.
- **See-through's picture holds still on a busy Mac.** When the Mac was too busy to say quickly which picture the desktop shows, Eaon's own picture stood in behind the app until the next answer came, so the wallpaper seemed to change and change back. It now keeps the desktop's picture.
- **Each chat keeps its own model.** Switching models in one chat, or one session in a project, used to switch every other chat with it. Now the model you pick applies to that chat only, and new chats start on the one you picked last. Chats from before keep the model they were on.

## [2026.7.9] — 2026-12-06

### Added
- **Minimize a terminal in the ADE.** The new – on a terminal's title bar (or Minimize in its menu) puts it away under the grid as a chip, and the other terminals take its room. What runs in it keeps running: the chip's dot is green while it works, and lights up when another agent types into it. Click the chip to bring it back, or right-click it to close it. A minimized terminal stays minimized when Eaon starts again. ![Two terminals side by side, and a third minimized to a chip under them](docs/whats-new/minimize.webp)
- **Instabox sandboxes as environments.** With the instabox CLI installed and signed in, Environments lists your sandboxes (a paused one says how to resume it), and picking one sets up ssh to it. Its certificates last an hour, so Eaon asks Instabox for a new one when the one it has is getting old, before connecting.
- Morse added to the CLI's provider directory (Inference hosts).

### Changed
- **Dictation writes your words as you say them, out of a glow of pixels.** While the mic listens, a band of small white lights along the bottom of the message box rises and falls with your voice, and at the end of each sentence (when you pause) what you said flies up out of it and settles into words, while the mic keeps listening. The box stays as it is, saying "Listening…" until the first words come. A few seconds of quiet after you finish ends it by itself (so does the mic or Enter), and ✕ or Esc takes back everything that dictation wrote. The same in a worker's message box. With reduced motion, the words simply appear. ![The message box listening: the first words written, the band of pixels along its bottom](docs/whats-new/dictation.webp)
- **A livelier file tree.** In the dock's Files and beside an open file, folders spring open and shut, a faint line runs down beside what an open folder holds, and folders show an open or closed folder icon. One highlight glides to the row you picked last, and to the open file when you switch tabs. The keys work as in an editor's explorer: ↑ and ↓ move a row, → opens a folder and then goes into it, ← closes one or goes up a level, Home and End go to the ends, and ↓ from the search goes to the first file found. With Reduce motion on, folders open and close at once. ![The file tree with two folders open and a file picked](docs/whats-new/file-tree.webp)
- **A new reasoning slider in the model menu.** A blue fill runs up to a white handle, with a tick for each level the model takes, each taller than the last. While you drag it, the model and the level rise out of the top of the track over a wider handle, then fold back in as it settles on the nearest level. The arrow keys, Home and End step it. Choosing the top level supercharges it in square pixels: the fill lights up column by column, the pixels by the handle flicker and spark out from behind it, and it settles into a still pixel texture, denser toward the handle, for as long as it's on the top. In the model list, a soft fade at the top or bottom shows there are more models that way, rather than a row cut in half. The older looks (Characters, Dither, Braille, Blocks and Dots) are still in Settings → Appearance → Reasoning slider. ![The reasoning slider at its top level, its fill in square pixels](docs/whats-new/reasoning.webp)
- **A new banner on What's New.** The popup after an update opens on Eaon's mark in square pixels, which print in once and then hold still, beside how many changes the update has and a strip of one square per change, coloured by New, Better and Fixed. It replaces the glowing, drifting banner, which kept the window redrawing for as long as the popup was open. ![The What’s New banner: Eaon’s mark in pixels beside the count of changes](docs/whats-new/whats-new.webp)

### Fixed
- **The ADE is a lot lighter while agents work.** The spinners and pulsing dots that show an agent is working kept the whole window redrawing 60 times a second, every terminal with it. They now move in small steps ten times a second. With six agents on screen, Eaon's own drawing takes about half the CPU and less than half the graphics work it did, so typing, scrolling and switching sessions have more room. The same goes for the working dots on the Workers page and the chat list's working ring.
- **Environments finds the VM tools you have installed.** Look again now reads your shell's PATH as it is, so a CLI installed after Eaon started is found, and it also looks where pip, Cargo, Go, Deno, Fly, Nix, MacPorts, Snap, fnm, pyenv, asdf and mise put them (and, on Windows, `.exe` and `.cmd` tools in npm's and the Azure and GitHub CLIs' folders).

## [2026.7.9-beta.5] — 2026-12-04

A beta, for those who turned on beta updates (Settings → General → Software update).

### Added
- **Gmail, Google Calendar, Outlook and 20 more apps, with one click.** Gmail, Google Calendar, Drive, Docs, Sheets, Slides, Tasks and Meet, Outlook, OneDrive, Excel, Teams and SharePoint, Zoom, Discord, Figma, Calendly, YouTube, Salesforce, Zendesk, Typeform and Mailchimp are on the Plugins page: press Sign in, approve in your browser, done. No account to make and no key to paste: sign-ins go through Composio by way of Eaon Connect (connect.eaon.dev), which keeps each install to its own sign-ins. Each app is a plugin of its own, so workers, the on/off switches and per-tool approvals work as for any other: reading mail runs straight away, sending asks first.
- **Your own Composio project, if you'd rather.** Plugins → Composio (your own project) takes a Composio API key; apps you connect from then on keep their sign-ins there.
- **Workers greet you by name.** A new worker's conversation opens the way a new colleague would: hello by your first name, who it is, the apps it can already use, and what it can do on your Mac as far as its freedom goes. The name is your account's own, read once on this computer.
- **React to a worker's reply, or reply to it.** Each reply has a reaction, kept on the message, and Reply, which quotes it (or the part you selected) into the message box.
- **Here's what's new, after every update.** The first time Eaon opens after updating, a popup shows what changed: New, Better and Fixed, each change with its icon, opening to say more. Updates you skipped are in it too. See all lists every change, and All releases opens them on GitHub. It comes up once per update, never on a fresh install, and Help → Release Notes, Settings → General or the command palette brings it back. ![The What’s New popup](docs/whats-new/whats-new.webp)

### Changed
- **One-click sign-in for 25 plugins that used to need a token or an app of your own.** GitHub, Slack, Notion, Linear, Stripe, Sentry, Supabase, Asana, HubSpot, Dropbox, Box and 14 more now sign in through Composio. Their direct connection is still there ("Connect directly instead"), and plugins already connected keep working.
- **Workers, redesigned to feel like a messenger.** The sidebar is your team: one row per worker with the last thing it said, or "Waiting for you" while it has a question. A conversation starts at the top, the Team page is one table of who is doing what, and the tab has its own type (Geist) and spacing, which Appearance → UI font size still scales. ![Workers: two at work in the sidebar, a conversation, and a worker’s details](docs/whats-new/workers.webp)
- **Every setting of a worker in its Details panel.** Name, look, personality, instructions, engine and model, where it runs, its folder, freedom, plugins, limits and trading are changed in place and saved as you go, next to the conversation. ![A worker’s Details panel, its settings](docs/whats-new/worker-details.webp)
- **A new worker in one small dialog.** Pick a face, a colour and a name, then Create. Its job comes in the conversation it opens on. ![The New worker dialog: a name, a face and a colour](docs/whats-new/worker-dialog.webp)
- **Connect apps, laid out like a store.** The Plugins page and a new Connect apps dialog list apps by kind with a search, two to a row, with one-click Connect wherever it can be. A worker's Connect has tabs for Apps, Triggers, Chat apps and This Mac.
- **A full-colour logo for every plugin.** Each app shows its own mark, on the Plugins page and in chat.
- **Plugin steps in chat say what they did.** "Used 1 plugin tool" becomes "Searched Gmail" or "Added an event", with the app's logo.

## [2026.7.9-beta.4] — 2026-12-03

A beta, for those who turned on beta updates (Settings → General → Software update).

### Added
- **pi's usage in Settings → Usage.** What pi used, in Eaon or in its own terminal, is read from pi's own sessions and shown as pi, per day and model, as Claude Code's and Codex's are.
- **Handing a pi conversation to another agent reads the conversation itself.** In the ADE, handing off from pi now passes on what was said and done, from pi's session (the branch pi is on), rather than the terminal's text.

## [2026.7.9-beta.3] — 2026-12-03

A beta, for those who turned on beta updates (Settings → General → Software update).

### Added
- **Chats and workers can run on pi.** pi, the minimal coding agent, is an agent engine next to Codex, Claude, GitHub Copilot and Gemini CLI. Install it and sign in once in pi (`/login`), and a pi tab in the model picker lists every model pi can use, with its thinking levels. Eaon runs your own pi through the RPC mode pi documents for other apps, and pi makes each request with your own sign-ins and keys. Each step that can change something (a command, a write, an edit) is put to Eaon's approvals first, through one small pi extension of Eaon's; read-only workers get pi's read-only tools only. A chat on pi is pi's own session, so it opens in pi's terminal too (`pi --session`). Settings → Agent engines shows pi's version, sign-in and models.
- **pi in the ADE.** New terminal offers pi (with how to install it until it's there), its panes show pi's logo, and a pane left running pi comes back to the same conversation after a quit.

### Changed
- **A hidden sidebar takes its tabs with it.** With the sidebar hidden, the top-left keeps Downloads, Show sidebar and New chat; the tab icons no longer crowd in beside them. They come back with the sidebar, and ⌘1–⌘3 switch tabs while it's hidden.
- **No Thinking pill in the IDE.** A project chat's reply on its way says so in the turn's "Working for…" line alone.

### Fixed
- **The agent's question over the ADE is readable.** Floating over the terminals, its card kept the tint meant for under a message box, which See-through made nearly clear, so the terminals' text showed through. It is a frosted card of its own now.
- **Agents are told not to detach commands, and to cap huge builds.** run_command now says never to use nohup, setsid or a trailing &, and to keep a very large build (Chromium, LLVM) to about one job per 2 GB of memory.
- **A runaway command can't take the Mac down any more.** An agent started a Chromium build with `nohup … &`; the command returned at once, Eaon forgot it, and the build grew to 27.7 GB on a 24 GB Mac until it froze. Eaon now keeps watching every command, worker job and background process it starts, even once it has left Eaon behind. If they pass three quarters of the Mac's memory, or macOS runs critically short while they hold a large share, the largest one is stopped and a notification says what and why. Eaon itself and your terminals' shells are never stopped.

## [2026.7.9-beta.2] — 2026-12-01

A beta, for those who turned on beta updates (Settings → General → Software update).

### Added
- **What's running, in the top bar.** A pill says how many chats and workers are running and how many need you ("2 running · 1 needs you"). Click it for the list: Open goes to one waiting on an approval or a question, Stop ends a chat's reply.
- **While you were away.** Come back to the window after a while and a card lists what happened meanwhile: what needs you first, then what failed, then what finished, with a small curve of when. Each has its one action: Decide, Retry or Open. ![While you were away: what finished and what failed](docs/whats-new/away.webp)
- **Keyboard shortcuts at a glance.** Press `?` (outside a text box) for every shortcut, by where it works, with a search; it links to Settings → Keyboard shortcuts to change them. ![The keyboard shortcuts sheet](docs/whats-new/shortcuts.webp)
- **Tool activity** on Settings → Usage: which tools your chats used and how often, today included. ![Tool activity on Settings → Usage](docs/whats-new/tool-activity.webp)
- **A week of automations.** Automations has a List and a Week view. The week shows yesterday's results and every run due in the next seven days, by time of day, with a line at the time now; what has nothing coming (paused, done) sits at the side with why. ![Automations, the week view](docs/whats-new/automations-week.webp)
- **An Inbox for Workers.** Workers' sidebar has an Inbox: everything your workers are waiting on in one place, to answer without opening each one.
- **Decisions over the team.** The Workers page lists what the team is waiting on that one click answers (approvals and two-answer questions) above the workers' cards.
- **Where the tabs go, in the setup.** The first-run setup asks whether the tabs go in the sidebar or the top bar, with a small window of each showing your tabs. It applies at once. ![Where should your tabs go?](docs/whats-new/tabs-place.webp)
- **Your tabs stay where they were, until you pick.** Updating no longer moves your tabs into the sidebar on its own: they stay in the top bar, and a popup asks once where you want them, with a small window of each place showing your own tabs. Done or Escape keeps what's picked; Settings → General changes it any time.
- **Tabs that glide.** Moving the tabs between the sidebar and the top bar is one motion: the switch travels to its new place, each tab flies to its spot (growing its name on the way to the top bar), and the sidebar's list slides to make room.
- **Eaon on Arch, Fedora and openSUSE.** Releases now include an Arch package (`sudo pacman -U eaon-desktop-<version>-<arch>.pacman`, for Arch, Omarchy, EndeavourOS and Manjaro) and an .rpm (`sudo dnf install ./eaon-desktop-<version>.<arch>.rpm`, for Fedora and openSUSE), for x64 and arm64. Each brings in the libraries Eaon needs from its own distribution, and removes cleanly with the same package manager. Until now Arch had only the AppImage, which needs FUSE (a fresh Arch install has none) and pulled in none of those libraries, so it didn't open.
- **Hand work to a worker from Chat.** Type @ and pick a worker (or write @Nova) in any chat's message box, and the message goes to that worker instead of the chat's model, with a "To Nova" chip saying so. It works on it in a task thread of its own, with the chat so far and, in a project chat, the project's folder; its reply comes back into the chat as a card that changes in place as it writes back, and Open goes to its thread. The chat's model reads the reply too, so you can carry on from it. When the chat's agent hands a worker something with its team tool, the reply comes back the same way. It works while a reply is running, and when your workers live on a worker computer.
- **Triggers: what wakes a worker in your tools.** On a worker's page, Connect sets up what should wake it: a pull request opened on a repository, your review requested, a mention, an issue opened or a check run failing on GitHub (through your own GitHub CLI, every 2 minutes), or a Linear issue assigned to you or created in a team. Each new one becomes a task of its own, with what you said to do with it. Only what happens after you set one up counts, a failed look says why on the trigger, and a trigger can be switched off or removed.
- **Connect a worker from the worker.** Connect on a worker's page (and in its More menu) opens one sheet with its triggers, the plugins it may use, its chat apps and what it can do on this Mac. A plugin connects right there (sign in, a token, or one click) and is the worker's straight away, instead of on the Plugins page and then again in Edit. Its plugins and triggers show on its page beside its chat apps, and Edit's plugin list has Connect a plugin too.
- **Workers for your code.** New suggestions when making a worker: PR Reviewer, Issue Triage, CI Fixer and Ticket Planner. Each comes with its trigger filled in; you name the repository.
- **Agent Plan and Agent Tree.** A finished reply's plan folds to one line that opens to its steps, and a swarm of sub-agents shows as a tree: the lead with a pip per agent, each branch saying what that agent is doing or did, and opening to what it reported back.

### Changed
- **Quieter code blocks.** Code in replies sits on a faint panel with a hairline edge, under a header with the language by name ("TypeScript", "Bash") and icon buttons; copying turns the button into a check for a moment. Files have line numbers that stay put while long lines scroll sideways and aren't copied with the code; commands don't. The colours are softer. ![A reply’s code blocks](docs/whats-new/code-blocks.webp)
- **Tool calls as cards.** Each tool call in a reply is a card with the tool's name, what it did ("Read snake.py · L12–80"), a timer while it runs, and its arguments and result folded under it; an edit's diff shows when it's opened.
- **A thinking pill.** A reply with nothing to show yet says so in a pill whose words change the longer it takes ("Thinking", then "Thinking it through", "Still working on it").
- **Notices stack.** Two notices in a row no longer replace each other: the newest is in front with the others behind it, and closing it brings the next forward.
- **The words in a worker's header stay at ordinary window sizes.** Check in and Pause give up their labels first; Activity, Browser and Edit keep theirs until the window is narrow, instead of the whole row turning into bare icons below a very wide window.
- **A worker's steps line up.** "Saved playbook", "Messaged Nova" and the like sit in line with the run's other steps instead of centred between them.
- **A worker without a model of its own is on Auto.** Its model picker called this "Chat's model", which read like a model of its own. It's "Auto" now, with the model it runs on beside it (the one picked in Chat), on the worker's page too. Edit worker's thinking level says "Auto" instead of "Follow Chat", and a worker made for Codex or another engine still says it uses that engine's default.
- **See-through uses far less memory.** With See-through and Fade out on, Eaon's GPU process (Eaon Helper) held about 870 MB in an ordinary window, more in a big one, and kept most of it after the setting changed or was turned off. Fade out is now drawn into one picture the window's size instead of six masked copies of the wallpaper, the wallpaper is prepared on the CPU so the GPU holds only what's on screen, the blur at the top and foot of a conversation comes off the page once it has eased out, and its layers are only as tall as they show. The same window now holds about half as much, the look is unchanged, and turning See-through off gives the memory back.

### Fixed
- **The app no longer slides up under the window controls.** The soft fade under the message box reached past the window's foot, so the window could be scrolled, and once something scrolled it the whole app sat 40px higher, with the sidebar's top row hidden behind the window buttons. The window can't scroll now, a trackpad swipe over the message box included.
- **Eaon's window under Wayland.** On Hyprland, Sway and other Wayland desktops Eaon could start with no window at all: Chromium there held the hidden window's first frame until it was shown, so it was never shown. Linux now shows the window once the page has loaded.
- **Updating the Arch package never syncs pacman's database on its own.** A cancelled password prompt used to be followed by `pacman -Sy`, a partial upgrade Arch warns against; now the update just says it didn't install.
- **No outline windows on Wayland.** App control's outline around what an agent acted on opened as a new tile on Hyprland and Sway, rearranging your windows; it's left out under Wayland.
- **Linux without systemd** (Artix, Void) no longer gets systemd units written for Tokn's background sync, and Install QEMU no longer runs a sentence as a command on distributions whose package manager Eaon doesn't know. It knows zypper now too.
- **Terminals of tiling setups.** Opening a terminal from Eaon finds Ghostty, kitty, Alacritty, foot and WezTerm, and install hints for xdotool and AT-SPI give the Arch and Fedora commands as well as Ubuntu's.
- **Replies that failed halfway now carry on.** A reply from a model that thinks first (Claude Opus on an Anthropic key, most of all at busy hours) failed outright when Anthropic said it was overloaded or the connection dropped partway, because it had already started. Now a reply cut off while it was still thinking is sent again after a short wait, and one cut off after it began writing goes on from where it stopped, keeping what it already said (up to three times in one reply). An "overloaded" partway through a reply is no longer shown as raw JSON either.
- **Claude through your plan starts again if Claude Code quits mid-reply.** When the Claude Code process behind a reply went away, the reply failed with "Claude Code stopped unexpectedly." Eaon now starts it again, caught up on the conversation, and the reply goes on. Running out of plan usage or being signed out still stops it, as before.
- **Claude calls Eaon's tools by their right names.** Through your plan, Claude sometimes called a tool by its short name (`run_command`, `write_file`, `update_plan`), got "No such tool available" and lost a step. It's now told how the tools are named.
- **Two chats can both use the browser.** Chats share one browser, and a chat held it for its whole reply, so a second chat working at the same time couldn't use it for half an hour or more. A chat that hasn't used the browser for 45 seconds now lets another have it; the first is told the page may have moved when it comes back.
- **The browser reconnects instead of failing every step.** After its page went away, every step said "Browser command unavailable for this target lease". The browser now attaches to its window again and repeats the step.
- **Jumping to one of your messages shows it clearly.** "Go to your message" put the message half under the blur at the top of the chat. It now lands below it.
- **The browser panel says what the agent is doing only while it is.** Its last step ("Reading the page") stayed on the page long after the reply ended; it now joins the list of steps below. The page is centred in the panel instead of sitting at the top over an empty black area.
- **The "is using your computer" pill shows all of itself.** With a chat's name in it, the pill was wider than its window, so both ends were cut off: the eye and the start of "Chat" on the left, and Stop on the right. The window is now as wide as the pill, whatever it says (a longer name, "· 2 waiting", Windows' Ctrl Alt Shift), and grows or shrinks when that changes. Only on a screen too narrow for it does the name give way, ending in "…"; Take back and Stop always show.
- **The terminal under a project chat stays sharp.** Scrolled up in a chat with its terminal open, the blur at the foot of the conversation ran on over the terminal's header, so its name and its split, new and hide buttons were a smudge. The terminal now sits over that blur, and beside it, the blur fades out instead of stopping in a line across its margins.
## [2026.7.9-beta.1] — 2026-11-28

A beta, for those who turned on beta updates (Settings → General → Software update).

### Added
- **Agents in the ADE use its terminals.** A coding agent in an ADE terminal can open more terminals beside it or in a new tab (Claude Code, Codex, Gemini CLI, any agent you have, or a shell), start them on a task, type into them, read what they show, wait until they're done and close the ones agents opened. So Claude Code can start Codex on a review, wait, read what it found and carry on, and the agents it starts can do the same. Claude Code and Codex terminals start with these as MCP tools (`eaon-terminals`); every terminal also has the `eaon-term` command (`eaon-term open codex --task "…"`, `send`, `read`, `wait`, `close`). Each terminal has its own key, the tools are only reachable from this computer, an agent never types into or closes its own terminal, and only terminals an agent opened can be closed by one. Agents can have 12 terminals open in a project at once. A terminal an agent opened says so in its title ("via Ana"), and one being typed into by an agent shows who for a moment. Turn it off in Settings → ADE → Agents.
- **Tabs in the ADE.** A project's terminals can be in more than one tab, each a grid of its own: an agent can open terminals in a new tab, and New tab is beside the tabs in the ADE's top bar and in each terminal's menu. Double-click a tab to rename it; right-click to close it with its terminals. A tab not on screen shows when a terminal in it is working, and lights up when an agent just used one.
- **Your agents in a row over the ADE.** Turn on Settings → ADE → Row of agents and every coding CLI installed on this computer (Claude Code, Codex, OpenCode, Copilot and the rest) sits in a row over the terminals with its logo, in the order set in Settings → Agent providers, then a plain Terminal. One click opens it in a new terminal, and the gear at the start of the row opens those settings. It takes the place of New terminal in the top bar; right-click it and choose Hide this row to go back. ![The row of agents over the ADE](docs/whats-new/agents-row.webp)
- **Asked before closing a busy terminal.** Closing a terminal (or a tab) with an agent or another program still running in it asks first and names what it would end ("Closing this terminal will end Claude Code."). A shell sitting at its prompt closes straight away. Tick Don't ask again to stop asking, or switch it back on in Settings → ADE → Ask before closing a busy terminal. ![Asked before closing a terminal that is running something](docs/whats-new/close-terminal.webp)
- **Tabs in the sidebar, or in the top bar.** Chat, Workers and the ADE are now a row of icons at the top of the sidebar, under the window controls, with a line under the one you're on, which leaves the middle of the top bar to each screen. Point at a tab for its name and shortcut (⌘1, ⌘2 and so on still work). With the sidebar hidden, the tabs sit with the buttons at the top left. If you'd rather keep the switch as it was, with each tab's name in the middle of the top bar, pick Top bar in Settings → General → Tabs. ![Chat, Workers and ADE as tabs in the top bar](docs/whats-new/top-bar-tabs.webp)

### Changed
- **Your desktop behind Eaon.** A new install starts with See-through on, showing your desktop's own picture (one of Eaon's wallpapers where it can't be read, as on Linux) softened behind the text, with the sidebar, the message box and cards as frosted glass over it. Settings → Appearance turns it off or picks another picture.
- **A cleaner conversation.** Replies, your messages and what you type are set larger than the interface around them, in a wider column. Your message is an outlined pill, the changed-files and workspace cards are frosted with a hairline edge, and a finished run of steps ends in a tick.
- **The ADE's terminals.** Each terminal's title row is quieter: the agent's logo and name, then its own name, with its menu under both; a dot for what it's doing; split and close at the other end. The tabs moved into the ADE's top bar, where they share the room as a browser's tabs do, shrinking and then scrolling. An agent now starts on a clean screen instead of under the shell's greeting and its long launch command. Terminals stay rounded cards by default; Settings → ADE → Look → Squared makes them one panel beside the sidebar, matching it, in your terminal theme's colour and split by thin lines you can drag.
- **Model providers** is one frosted pane over See-through.
- **A tidier Appearance page.** Light, dark or system is one switch, and the colour theme is a dropdown with each theme's miniature, instead of three large previews, a code sample and 30 theme tiles; the page is about half as long.
- **A quieter Settings.** Page titles are smaller and firmer, groups of settings are outlined rather than filled boxes, section names read as headings, and setting names are a lighter weight with easier-to-read descriptions under them.
- **A new Usage page.** Your plans and your token use on one page. Each Claude Code and Codex account (and Cursor, Copilot and the other plans) gets a card with its plan, where it signs in, a bar for each limit with how much is used and when it resets, and which account new agents get; Add account is beside each. Under them, the token use across Eaon and your coding CLIs: what it would cost at full API rates and what it cost you, by tool, a chart of the days with a readout on hover (cost or tokens, 7, 30 or 90 days), processed, cached and uncached input, output and what the cache saved, and the models and projects it went to. Machine resources (System Monitor) is the page's second tab, and the switch for the sidebar's plan rings sits at the top, with their options behind the gear; Usage & limits and System Monitor are no longer separate entries in Settings.
- **Easier first steps.** The tour has a stop that explains Workers, where it used to jump straight to Automations, and the plan-limits stop only shows when Claude Code or Codex is on the computer. Plugins lists the everyday services first and the trading brokers after them. The letters behind the start page are fainter, so they read as texture rather than garbled text.
- **Three terminals** in the ADE are one the whole height on the left and two stacked beside it.
- **Chat and the IDE are one tab again.** Chat's sidebar lists your projects first, each folding over its chats, and under them a Chats section with the chats in no folder. A chat you start without picking a folder is an ordinary chat; pick one (Work in a project, under the box, or + by Projects) and it codes there, with the terminal, the dock and the workspace card. Tabs you picked with the IDE in them keep their order, the IDE's place taken by Chat, and opening on the IDE opens Chat. Eaon CLI's `code` and `ide` go to Chat.
- **The ADE is an option, not legacy.** It's listed with the other tabs everywhere they're picked, including the first-run setup, with no Legacy mark; Settings → ADE → Tab turns it on or off too. A new install starts with Chat and Workers. An install that used the ADE (sessions, terminals, or opening on it) and never picked its tabs keeps it after the update; tabs you picked by hand stay as you picked them. Bringing sessions into the ADE turns it on, and starting an issue or a review opens it without its tab: the top bar shows it after the other tabs until you leave.

### Fixed
- **Star on GitHub stars it, right there.** With the GitHub CLI signed in on your computer, the star popup's button and Settings → General → Star Eaon star the repository for you and open nothing; the browser only opens when there's no CLI or it's signed out. Eaon now finds the GitHub CLI where its installers put it (Homebrew, /usr/local, the Windows installer, Scoop, Linux packages), not only on PATH, which an app opened from the Dock often lacks. The Pull requests page finds it the same way.

## [2026.7.8.2] — 2026-11-23

### Added
- **Pick your tabs after updating.** Someone who used Eaon before the IDE had its own tab is asked once which tabs to have: a small window that draws the tabs as the top bar does. Click a tab to hide or show it, drag it (or ⌥← ⌥→) to move it, and the top bar changes behind it as you go. It comes after any what's-new tour, never on top of the setup (which has its own Tabs step), and not at all if the tabs were already picked in Settings. Done or closing it keeps what's there.

### Changed
- **The IDE only has project chats.** With Chat turned off, the IDE used to take every chat, so plain chats showed up in it under "Chats". Now the IDE lists only projects and their chats, whether or not Chat is a tab, and its start page has no temporary-chat button. A plain chat left open when Chat is turned off closes, and the IDE goes to its start page in a project. With Chat off, Models, the Library and Plugins move to the IDE's sidebar. Chat without the IDE still lists every chat, as before the IDE had a tab.
- **New tab icons.** Chat, the IDE and the ADE have their own icons, drawn to match the Workers face: a speech bubble with someone typing, code in a window, and stacked terminals with a prompt and cursor. The ADE's icon in Settings matches.

## [2026.7.8.1] — 2026-11-23

### Added
- **Cloud environments.** Run a session on another machine instead of this computer: an exe.dev VM (a fresh one for each session, or one of yours) or any machine you reach over SSH. Set one up in Settings → Environments, then pick where a session runs under the message box (beside the project) or in the ADE’s New session; the picker only shows once one is set up. The session works on a copy of the project made there (its branch and history, the changes you haven’t committed, and new files; not ignored ones like .env), and its agent runs there too: Codex or Claude Code, kept going by a small helper on that machine, so you can close your laptop or lose the network and it carries on. Eaon catches up with everything it did when you’re back. ADE panes there run inside tmux for the same reason. Bring changes back puts the session’s work in the project here as a branch, without touching your checkout.
- **Machines from your providers.** Eaon looks for the command-line tools of popular VM providers on this computer (exe.dev, GitHub Codespaces, AWS, Google Cloud, Azure, DigitalOcean, Hetzner, Linode, Vultr, Coder, Tailscale, Lima and OrbStack), says which are signed in, and lists their machines. Pick one in Settings → Environments or New environment and it becomes a place sessions run, reached the way the provider reaches it (its own SSH config, or its CLI as a proxy); your ~/.ssh/config isn’t changed. One that isn’t signed in shows the command that signs it in, and one that isn’t installed, how to get it. Eaon only reads what they list; it never starts, makes or changes anything at the provider.
- **Freestyle, and providers' logos.** Freestyle VMs show up with the rest. Eaon now finds a provider CLI installed with npm (in your home folder's node_modules, npm's global folder, bun, volta or nvm) and runs Freestyle's from your home folder, so it uses the API key in ~/.env as it does in Terminal. Adding a Freestyle VM makes one SSH token for that VM on your account, kept in a file only you can read; removing the environment deletes it. Each provider is shown with its logo.
- **Environments, redrawn.** Settings → Environments is one list, this computer first, each with its provider's logo, a Default badge and a menu (check, use for new sessions, edit, remove); the providers found on this computer are tiles to add a machine from, and the rest one row of logos. Adding one is three tabs (exe.dev, your providers, an SSH machine) with short choices instead of long cards, fields that look alike, and a switch for deleting a VM with its chat.
- **A quieter mark for where a chat runs.** The chat header shows the machine's provider logo with its state as a dot on the logo's corner, and the machine's name in the header's own type, instead of a tinted pill with a server icon, a monospace label, a dot and a chevron.
- **Pictures in the file panel, and a tree that keeps to its column.** Opening a picture (PNG, JPEG, GIF, WebP, AVIF, BMP, ICO) in the dock's Files shows it, with its size in pixels and bytes, on this computer or the machine a session runs on, instead of saying it isn't text. Long file names in the tree end in "…" rather than running under the editor, and so does the file's name in the path above it.
- **Scrolling back in a terminal on another machine.** A terminal on a VM or SSH machine scrolls back through its output with the mouse wheel or trackpad, as one here does, instead of the wheel stepping through the shell's history. Its tmux there is Eaon's own (your tmux and its settings are left alone), drawn on the terminal's main screen so what scrolls off is kept.
- **Smooth scrolling over a See-through wallpaper with Fade out.** Scrolling a chat no longer drops frames or draws its messages late. Fade out over a still wallpaper is now drawn once, as the picture blurred step by step, instead of by six frosted layers that were blurred again on every frame anything frosted moved over them; it looks the same. On a 1710-point window, scrolling went from about 48 frames a second (GPU about 20 ms a frame) to 60 (about 5 ms). A video wallpaper keeps the live layers.
- **The IDE has its own tab, and you choose your tabs.** Chat and the IDE are separate tabs now. Chat holds ordinary chats: the assistant, with no project picker. The IDE holds chats that code in a project folder: its sidebar is your projects, its start page is in the project you were last in, and the code panel sits beside it. Opening a chat from search, a notification or a link takes you to the tab it belongs to, and moving a chat into or out of a project moves it too. Settings → General → Tabs (and a new step in the first-run setup) picks which of Chat, Workers, IDE and ADE the top bar has and in what order. ⌘1 to ⌘4 go to the tabs by place. With only one of Chat and the IDE turned on, that one holds every chat, as Chat did before. Open on launch can start in the IDE.
- **GitHub links look like GitHub in Chat and the IDE.** A link in a reply that goes to GitHub has GitHub's mark in front and GitHub's blue, whatever your accent. A bare address is cut down to what it points at: `owner/repo#12` for a pull request or issue, `files.ts:75` for a line of a file, a commit's short hash, a branch's name. The whole address shows when you point at it. When the agent runs `gh`, for example to open a pull request, that step and its line in the work log show GitHub's mark too. A file path in backticks inside a link's text no longer turns into a second link.

### Changed
- **A tidier bar while you edit a message.** It is one line, tucked behind the top of the message box: what sending does, a tick box for undoing the file changes too, and Cancel (or Esc). It no longer wraps onto three lines.

### Fixed
- **No seam beside the sidebar where the top of a chat blurs.** The blur behind the chat's top bar, and the one over the message box, stopped at the edge of the chat, so the strip of wallpaper between it and the sidebar stayed sharp. Both now run on under the sidebar.

## [2026.7.8] — 2026-11-22

### Added
- **Cards an agent draws and keeps up to date, in Chat and the IDE as well as Workers.** An agent can answer with a card: a big figure with its change and a chart you switch by week, month or year; a flight with its route, gate, boarding time and seat; a build's status; a comparison. When it shows the same card again (by its name), the card changes where it is instead of a new one appearing, and anything that changed shows its old value struck through, so a delayed flight shows its new gate over the old one. New pieces for cards: a big figure, labelled fields, a from-to route, a ticket edge, an icon and a status in the header, and switches along the bottom. A card's buttons answer the agent in Chat too. In Chat it works with models that run on Eaon's own agent, Claude through your plan among them; Codex, Copilot and Gemini don't get Eaon's tools yet.
- **Six wallpapers of Eaon's own for See-through:** Dusk, Tide, Dune, Moss, Ember and Slate. They're soft and quiet so they stay out of the way of your work, and each comes in a dark and a light version that follows the theme. Pick one in Settings → Appearance → Wallpaper → Eaon. On Linux, where Eaon can't tell which wallpaper the desktop shows, See-through now works without choosing a picture first.
- **Wallpaper blur.** Settings → Appearance → Window has a Wallpaper blur slider for See-through, from sharp at 0 to as soft as frosted glass at 100.
- **Fade out for See-through.** Settings → Appearance → Window → Fade out keeps the wallpaper sharp at the top of the window and blurs it, a little darker, toward the bottom, where you read and type.
- **Styles for the reasoning slider.** Settings → Appearance → Reasoning slider draws the model menu's track in Characters, Dither, Braille, Blocks or Dots.
- **The reasoning slider moves like a physical thing.** Its handle follows a drag on a spring, keeps a flick's momentum, leans as it moves, bumps at each level and lands with a little give. The fill types itself in when the menu opens; a new level flares by the handle and sends a ripple back; reaching the top sweeps the fill and lights its name; hovering previews the fill out to the pointer; and the level's name rolls up or down. With Reduce motion on it just jumps.
- **The model button's reasoning level is plain text,** Max and Extra high included: no more glow or band of light on the highest level.

### Changed
- **Chat's and the ADE's sidebars have Settings, Pull requests and Issues as icons along the bottom,** with your two plans' usage rings at the other end in Chat (the ADE keeps them in its header, so its icons sit in the middle). They moved there from the lists at the top, and Pull requests and Issues can now be reached from Chat. The day's token count under the sidebar is gone, along with its settings in Usage & limits. The ADE's Review button has Chat's mark for reviewing changes (two arrows) instead of the pull request one, which is Pull requests' alone.
- **A project without a logo shows a folder** in the sidebars, in place of two coloured letters. A project whose repository's owner has a picture still shows that.
- **A plainer code panel.** A file opens full width under a row with where it sits (src › app › page.tsx) and its tools at the end: wrap, history, open in another app, and the project's files, which now start hidden. There's no status bar under the editor; who last changed the caret's line is at the top of History. In the tab strip, + follows the tabs, and a tab's × shows under the pointer.
- **A quieter top bar in Chat:** the editor button is gone (⌘P and the dock's Files open the editor), and the temporary chat switch is only on the ordinary start page, since a temporary chat can't be in a project.
- **A cleaner message box.** The model (with its effort) and what Eaon may do sit in one row inside the box, and +, the mic and send at the other end; send is in the accent and Stop in red. On a project's start page, a quiet strip under the box holds the folder and the branch; once the chat has begun it goes. Full access keeps an orange open lock.
- **Work in a project opens the folder picker straight away** on a new chat; once a project is chosen, its button still lists your projects.
- **No suggestion chips on the start page.** Research, Organize files, Build an app and Use my browser are gone from under the message box, and Settings → General's Suggested prompts switch with them. Appearance's glass preview doesn't draw them either.
- **A cleaner temporary chat start page.** The mark sits beside "You’re in a temporary chat" on one line, and a two-line note under the box says what it means. The project strip under the box is hidden, since a temporary chat can't be in a project. Turning it on no longer moves the box.
- **Reasoning, redrawn.** The model menu's reasoning control is a flat track with the level named above it. Its filled part is drawn in characters that thicken toward a white handle, and they stir at the model's highest level.
- **A plainer start page in a project:** "What should we build in <project>?", with no logo or suggestions.
- **Quieter replies:** copy, reply and the time stay under a reply; the votes, reactions, More and what the turn cost show on hover.
- **The ADE's sidebar has no project headings.** Each session shows its project's logo where its dot was, with what it's doing on the logo's corner: green while its agents wait, a turning ring while one works, a moon asleep. A project's sessions stay together, and a session in a worktree names its project before its branch. Hover a session for + to start another in its project; "Remove project from the ADE" is in its menu. An open agents list is headed "4 agents", and folds from there.
- **Pull requests look like GitHub.** The list reads as github.com/pulls: All, Created and Review requests, a search, and a box with the open and closed counts and Sort, each row with its state icon, labels, "#68 by you was merged 2 days ago" and its comment count. A pull request reads as its page on GitHub: the title and number, the state, its branches, and the tabs Conversation, Commits, Checks and Files changed. Conversation shows the description and every comment and review as on GitHub's timeline, with people's pictures, the pushes and the merge, then the merge box (reviews, checks, conflicts, the merge button with its method, the commit message behind Confirm) and a box to comment, close or reopen. Reviewers, assignees, labels and the milestone are down the side. It uses GitHub's own colours and icons, in dark and light.
- **A cleaner / menu.** It sits on top of the message box, as wide as the box, with one line per command: its name (/goal, /plan, /model, /full-access, a skill's name) and what it does, with no icons or headings. Typing a command's name finds it, as its old title still does. Rows going out of sight at either edge soften and fade instead of being cut off. The @ menu has the same look and keeps its icons and headings.
- **The context popover shows what fills the context,** a colour each: messages, tool calls, pictures, the summary of older messages, and the system prompt and tools, then free space, the room kept for summarizing and how far off that is. What the chat has used is one line under it.

### Fixed
- **Mermaid diagrams draw again.** Every flowchart in a reply showed "Couldn't draw this diagram" and its source: Mermaid 12 lays flowcharts out with a library Eaon leaves out of the app, and now uses the one Eaon includes.
- **Two models' download sizes match Hugging Face again.** Qwen3.8 27B (Q4_K_M) and Nemotron 3.5 Lightning (Q8_0) were uploaded again after the list was made, so the progress bar could pass 100% and the free-space check asked for too little.
- **Screen readers name two controls that had no name:** the Keep running in the background switch in Automations, and New worker in the Workers header when a narrow window leaves only its icon, which also has a tooltip now.
- **The model menu's quiet text is easier to read.** The Adaptive hint, the section names and, in the light theme, the shortcut keys were too faint against the menu (as low as 2.5:1); they now meet the 4.5:1 that small text needs.
- **Command rules fit a narrow window.** The Every project and One project picker moves under the title instead of squeezing "Which commands run on their own" into a column a word wide.
- **See-through no longer goes black when the desktop's picture is gone.** macOS can name a wallpaper file that has been moved or deleted, or a live wallpaper app can leave an old frame's name behind. Eaon's Dusk now stands in, and Settings → Appearance says why and suggests Custom for a picture or video of your own.
- **No row sliced off at the foot of a sidebar.** Chat's, the ADE's and Settings' lists faded only as far as they could still scroll, so a row half under the icons at the foot was cut in a hard line. The fade now follows how much of a row is hidden, clears completely at the edge, and eases in with no visible start.
- **Frosted glass is smooth again.** Over a see-through wallpaper, the sidebars, the message box, menus, dialogs and cards had a grain over them that looked like sandpaper on a Retina screen and made dark glass look grey and dirty. It's gone, so the glass is a clean blur.
- **Settings' list fades out at the bottom.** Scrolled partway, the last row showed sliced through its middle at the foot of the panel. It now fades and softly blurs out there, as the sidebars do, and the same under the search field.
- **A usage ring for a signed-out account shows, dim, instead of vanishing.** Its card says how to sign in (for Claude, `claude /login`). An account whose tool isn't on this computer still shows no ring.
- **The context meter counts what the provider counted.** Each reply keeps the size of its latest request, so the meter shows how full the context really is instead of an estimate that left out most of the system prompt and tools. Claude's models through your Claude plan now plan with their full 1M window instead of 200K, so a long chat is no longer summarized at 140K.
- **No line above the message box over a see-through wallpaper.** Scrolled up in a conversation, the blur over the last of it stopped in a straight line just above the box; it now runs on behind the box.
- **The marks along the right edge of a conversation stay sharp** near its top and foot, instead of being blurred with the text under the top bar.
- **Update notices say what the release is called.** An update named with a fourth number on GitHub, such as 2026.7.7.1, was announced by the version underneath it (2026.7.8), because a copy of Eaon only knew the names of releases before it. Eaon now reads the name from the release itself, in the update toast, Downloads and Settings → General.
- **The file finder (⌘P), Find in project and the command palette aren't see-through any more** with a see-through wallpaper on. The page behind them showed through and ran into their rows; they are frosted like Eaon's other dialogs now, as are the page preview and the editor's ask bar.
- **Provider logos in Settings → Usage & limits** and the usage rings, instead of a letter in a circle.

## [2026.7.7.1] — 2026-11-16

### Added
- **An iOS simulator inside Eaon (macOS, with Xcode).** In the IDE's dock, Device runs a real iOS simulator from your Xcode, streamed into Eaon and used with the mouse and keyboard. Pick the device and iOS version from its menu, zoom it, and use the toolbar under it for Home, Lock, rotate left and right, light and dark, a screenshot, a recording, or adding the screen to the chat. The device frame is drawn from Xcode's own artwork, and Simulator's own window stays closed. An Xcode that isn't the selected one (in Downloads, say) is found too. The web page in a phone frame is still there under View.
- **Keep text readable over a see-through picture.** Settings → Appearance → Keep text readable (on by default) adjusts the picture behind the app as much as it needs to: a busy picture is softened, a bright one dimmed in a dark theme, a dark one lifted in a light theme, and the tint over it follows the hardest spot to read. Videos get the same adjustment; drawn styles aren't blurred.

### Changed
- **Chat's terminal panel is a card** with a header (its name, the folder, its buttons in a row, and hide), and the editor's status bar is quieter, dropping the indent and line endings, then the blame note, as the editor narrows.
- **The first message's glide is smoother:** the box and its chips slide without stuttering while the conversation is built, and on the start page the row under the box sits on a frosted band.

## [2026.7.7] — 2026-11-16

### Added
- **Bring your sessions over from other agent apps.** Settings → ADE → From other apps (and the setup, when it finds any) lists the sessions Conductor, Orca, Paradev (Superset), Claude Squad, T3 Code, Synara and Crystal have on this computer. Each one picked becomes an ADE session on the same folder and branch, filed under its repository, named as that app named it, archived if it was archived there, and with its Claude Code or Codex conversation reopened in a pane (the one the app kept, or the newest that ran in that folder). A project's setup, run and archive scripts come over too, each command shown in full before it is kept: they become the project's ADE scripts and its scripts in Chat's Run menu. Only folders, branches, names, conversation ids and scripts are read, from copies; nothing in those apps changes, and Eaon didn't make those worktrees, so removing a session never deletes one.
- **Eaon shows when you've starred it.** Settings → General says "You starred Eaon" once your GitHub account has (read through the GitHub CLI, also when you pressed the star on github.com), and the star card thanks you when you come back from GitHub having starred it.
- **The agent can ask you questions above the message box.** In Chat and the IDE, when a request is ambiguous or a decision is yours, the agent can stop with a few multiple-choice questions (pick an option, or type something else) instead of guessing. Skip sends it on to use its own judgment. With several questions it shows one at a time. When the question comes from a chat you're not looking at, the card says which one and can open it. Not used by workers or scheduled tasks, which have nobody to answer.
- **Adaptive model choice in Chat.** Adaptive, the first row of the model picker, picks a model and effort for each message from what it asks: a small fast model at low effort for a quick question or some writing, a mid-size one for code, the largest for a hard problem, never beyond High. It stays with the account of the model you chose when it can, prefers your plan to a key and a key to free or local models, and in a chat where the agent has done tool work it only moves up. Each reply says which model it went to. Picking any model turns it off.
- **ADE sessions can sleep.** "Sleep session" and "Sleep other sessions" in a session's menu stop its terminals to free memory, keeping every pane and its conversation; opening it again starts them back up. Settings → ADE → Memory → Sleep idle sessions does it after 15 minutes to 2 hours (off by default), never to the open session, one that is working, or one serving a dev server. A sleeping session shows a moon in the sidebar.
- **A quick chat shortcut.** Settings → General → Quick chat shortcut (off until you turn it on) opens Eaon on a new chat from any app with ⌘⇧Space (Ctrl+Shift+Space elsewhere).
- **Command rules: an ask list, regular expressions and rules per project.** Settings → General → Command rules now has three lists: always allow, always ask (the command stops and asks in Ask, Auto and Full access, and a worker with nobody to ask doesn't run it) and never allow. A line between slashes, like `/^git (push|reset)/`, is a regular expression. The same lists can be set for one project, and they add to the ones for every project. Never beats ask, which beats allow. The lists also apply to the commands Codex and the other coding engines run in Chat, and a rule saved while a reply is running counts at once.
- **Always allow, from the question itself.** A command the agent asks about has a Rules button (also on the strip that asks for a chat you're not looking at): it shows the pattern that would be saved (the tool and its subcommand, such as `npm run build`, not the whole line) and saves it as Always allow or Never allow, for this project or for every project.
- **Projects on another machine, over SSH.** In Edit project, "On another machine…" picks a host from `~/.ssh/config` (or adds one) and a folder on it. The project's chats then read, search, edit and run commands there: every file and shell tool runs on the host, inside that folder, and the editor beside the chat, the file tree's git marks, the Git panel, search and the @ menu's files read it too. Eaon connects with your own SSH keys and agent and never asks for a password; a key with a passphrase has to be in the agent (`ssh-add`). Calls to one host share a connection. The folder is a boundary: paths elsewhere on the host, `..` and links that lead out are refused, delete moves into `~/.eaon-trash` on the host, and your command rules still decide every command. Not on a project over SSH: Claude, Codex and the other CLI engines, the code index, replace in files, per-reply undo, and opening it in an app on this computer.
- **How a worker has done lately.** Its Activity panel shows runs, how many completed, the average time and tokens over 7 or 30 days.
- **Earlier versions of a worker.** More → Earlier versions lists the setups a worker had before each change, shows what changed, and restores one (the setup it replaces is kept, so a restore can be undone).
- **Tables a worker keeps.** Workers can read and write their own tables (leads, orders, results) with `table_read`, `table_write` and `table_delete_rows`; a table shows in the Activity panel, can be viewed as a grid, copied as CSV and removed.

### Changed
- **A Windows window for Eaon.** On Windows the sidebar and Settings' list of pages now sit flush and square against the edge of the window, with a thin line beside them, instead of floating as rounded cards in a gap, and Eaon's mark and name sit at the top left. Everything inside keeps Eaon's own rounded look. Text is set in Segoe UI Variable, with Cascadia for code, and scroll bars are thin instead of Windows' grey ones. The Mac look is unchanged.
- **The message box starts in the middle.** On the start page the title, the box and the suggestions sit together in the middle of the window; sending the first message glides the box down to the foot of the conversation while the page changes around it.
- **A new message box.** The text sits over an outlined + at one end and the mic and send at the other. Under it, a tray holds what Eaon may do, the project and its branch, and the model. In a conversation the box is a slim one-line pill again (it grows when what you type wraps), with the tray as a plain row under it; the project and branch show there only in a project.
- **No more "No usable model is connected" panel.** With nothing connected the model button says Connect a model (or Use Codex / Use Claude when one is signed in on this computer, one click), and sending keeps your text and opens the ways to connect one.
- **A new first-run setup.** One quiet column in the middle of the window: Eaon's mark, a title and a line, a few choices and full-width buttons, with Enter pressing the white one and dots at the foot for how far along you are. Connecting a model now comes right after the welcome (Eaon Lite's free models are on already, so you can start at once), then light or dark, anything to bring over from other apps, and the Tokn profile last. Back and Skip setup sit at the top.
- **See-through has a frosted glass finish.** Settings → Appearance → See-through panes are one material now: a tint lifted slightly from the background (so dark presets no longer turn it into a black smear), a fine grain, a light rim along the top, a hairline edge in place of borders and a soft shadow under floating panes, which are clearer and more blurred. Light themes get a milky version, and Reduce transparency turns the grain off.
- **Sharper sidebar, menus and popovers.** A light edge along the top of floating panels and a two-layer shadow under them, 13px rows with quieter icons that brighten on hover, smaller section labels, menu hints that give way before the label, buttons that press in slightly, and a compact Downloads popover ("Nothing downloading").
- **A clearer pull request page.** The repository and number over the title, a state pill and "wants to merge head into base", tabs with counts (failing checks in red), an overview of review, checks, reviewers and when it opened above the description (now shown as formatted text), agent review as one row with Start review, and the merge status as a tinted banner. A pull request in an unexpected state no longer breaks the page.
- **The end of a conversation blurs softly under the message box** as it scrolls past, and the top fades over a longer distance in translucent windows.
- **New status indicators in the sidebar.** A chat that is replying shows a dash tracing a rounded square. Chats in a project show a small dot grid instead: two lights orbiting steadily while it works (it doesn't change as it moves between thinking, tools and writing), a slow glow while it waits to retry, three dots when it needs you, a green tick when it finishes and a red cross when it fails. A change of state fades in only after it has held for a moment.
- **Eaon opens with its mark.** While the app starts, Eaon's mark sits over it, blurred underneath, and fades once the app is ready (at most 3 seconds). Clicks go through it.
- **Temporary chats look like it.** The ghost button starts one and the X leaves it; the top bar says Temporary chat, the start page says "You're in a temporary chat", and the message box has a dashed outline. The open-in-editor button left the ADE's top bar (the session menu still has Open in).
- **Work-log lines count lines.** "Changed 2 files and ran 1 command" in a reply's work log ends with +N −M.
- **The sidebar footer is off until you turn it on,** in Settings → Usage & limits → Sidebar footer.
- **New team sits next to the Workers + button,** one row fewer in the Workers menu.

### Fixed
- **Skip setup can be clicked on Windows and Linux.** On the first-run setup it sat under the minimise, maximise and close buttons at the top right.
- **No ⌘ on Windows in a few hints.** Ctrl-click on a file link, the unsaved-file dot's tooltip and Find in project's "open in editor" said ⌘ on every computer.
- **Full access no longer asks before things you can undo when the agent works on screen.** Screen control and app control counted every risky step as one that can't be undone, so moving files to the Trash, quitting an app, or typing `rm -rf build` into a terminal asked even with Full access (the same command run directly didn't). Now Full access asks only for what can't be taken back there too: emptying the Trash, deleting past it, logging out, and typing a command such as `sudo` or `git push --force`. Typing one of those into a terminal through app control now asks (it used to run). Auto-approve still asks about all of them.
- **The access menu is shorter** ("Asks before every change", "Asks only before risky actions", "Asks only if it can't be undone"), and the Settings → General switch that was also called Full access is now "Change files outside the project", which is what it does.
- **A reply that changed hundreds of files no longer opens every folder.** Its changed-files card decided to open everything from the few files it saw first, before the full list arrived; now it folds when the list is long, shows 12 rows with Show N more, and marks deleted files in red.
- **Coming back from the ADE reopens the chat you left,** instead of a new one. Each tab remembers its open chat.
- **The marks beside a chat highlight your newest message when you are at the bottom,** not the one before it.
- **"Eaon is looking at your screen" has a new look:** a quiet pill with an eye, the stop shortcut as keys, and a softer Stop button. Its arrow opens a card showing the last thing it saw, which display that was, and when.

## [2026.7.6] — 2026-11-10

### Added
- **An editor beside the chat.** In a project, the header's Editor button (or ⌘P, to open a file by name) opens the project's code next to the conversation: the files on the left, coloured by what git sees (changed, new, untracked) and opened to the file you're on; the file with its place in the project; and a status bar with the line and column, what's selected, the indent, the line ending, the language and the branch. Lines changed since the last commit are marked in the gutter, and the line the caret is on is lit.
- **Talk to Eaon about the code you're looking at.** Select some code: ⌘L adds it to your message with where it came from, and ⌘K opens a box under it to say what to change; the request goes to the chat (or waits its turn behind a reply still being written) and the file updates as Eaon edits it. Code in your own messages now shows as code.
- **Undo a reply's changes.** In a project that's a git repository, Eaon saves the folder before and after each reply, and the reply's "changed files" card has Undo, which puts those files back as they were, and Redo. If you've changed one of them since, Undo names it and asks first. Edit from here can undo the file changes of the replies after that message too. Your own index, branch and stash are never touched.
- **See and stop what the agent left running.** Dev servers and watchers the agent started in a project are listed on the workspace card, with the address each printed (opened in the browser beside the chat) and Stop.
- **Review a commit.** The Diff pane's menu lists the branch's latest commits, the ones not pushed yet marked, and shows what each changed.
- **Save a prompt for later.** ⌘S (Ctrl+S) in the message box puts what you've typed aside; ⌘S in an empty box brings it back, or lets you choose when there are several.
- **A long paste is attached as a text file** (32 KB or more), so the box stays usable. ⇧⌘V (Ctrl+Shift+V) pastes it into the box instead. Files sent with a message show as cards with their kind and size; pasted text says "Pasted text".
- **The conversation says when it moved to another model**, with a quiet line where it changed.
- **Files and folders dragged from VS Code's or Cursor's file tree** are attached, like files from Finder.
- **A project's chats say which project** in the header: "tally / Add refunds".
- **A chat waiting on you says so** in the sidebar ("Needs you") when its reply stopped for an approval.
- **Tokn keeps tracking when Eaon is closed.** Once the tokn command that comes with Eaon is linked, your computer runs it on its own schedule, whether Eaon is open or not, so the coding CLIs' usage keeps reaching your Tokn profile. tokn publishes about every 90 minutes when a CLI was used, and again at 23:59 to close the day. On macOS it's listed as Eaon's in System Settings → General → Login Items; on Windows it's a scheduled task, removed when Eaon is uninstalled; on Linux it's a systemd user timer (not for the AppImage, which can only sync while Eaon is open). Turn it off in Settings → Usage → Keep syncing when Eaon is closed.
- **Issues: Jira and GitHub next to Linear.** The Linear page is now Issues, with a tab for each. Jira Cloud connects with an Atlassian API token (kept in the vault, sent only to your site) and lists what is assigned to you; Start makes a worktree and branch, gives an agent the issue, moves it to In Progress, and links the pull request and moves it to In Review once there is one. GitHub issues come through the `gh` you are signed in with, so Eaon holds no token, and the agent is told to write "Closes" in its pull request.
- **Parallel agents.** New session takes a first task and can start the same task with several agents at once, each in a worktree and branch of its own, so you can compare what they made.
- **Keep or reject each hunk.** In the Diff pane's Uncommitted view, each hunk has Keep (stage it) and Reject (undo it in the file). A diff that changed since it was drawn is refused rather than undoing lines you never saw.
- **Edit the plan before the agent builds.** A plan card's steps can be reworded, moved, removed or added, and approving sends the agent your version.
- **Ask only.** A mode beside Plan first: the agent reads the project and answers, and nothing that writes is offered.
- **Command rules.** Settings → General lists commands that run without asking and commands that never run, in any mode and for workers. Each command in a chain is checked, and so is what is inside `$(...)`, backticks and `sh -c`.
- **Command sandbox (macOS, off by default).** The agent's commands write only in the work folder, temp folders and tool caches, can't read `~/.ssh` and other key folders, and reach the internet only when you allow it. Servers on your own computer still work.
- **Checks after edits (off by default).** When the agent has edited files, the project's typecheck or lint runs and what fails goes back to the agent, up to 12 times a turn.
- **A project's other folders.** Edit project lists more folders its chats work in, which the agent treats as part of the work folder.
- **Reviewer comments and findings to the agent.** The ADE's review panel reads the open comments on a pull request through `gh` and sends them to an agent; Chat's review dialog has Fix with the agent.
- **Import MCP servers from other apps.** The setup has an Import step (only when another app has servers to bring over) and Settings → MCP Servers has an Import list, for the servers in Claude, Cursor, Windsurf, VS Code and Gemini CLI. Eaon reads the other app's file again when you apply, so a server's environment values (an API key, say) never pass through the window. Each MCP server's tools can be switched off one by one.
- **MCP tools can be allowed or blocked, and a project can bring its own servers.** A tool set to Always allow skips the approval; one set to Block never runs, even under Full access. A project's `.mcp.json` or `.eaon/mcp.json` is read when an agent runs in that folder, and nothing in it runs until you have seen each server's exact command and approved it. Each server keeps its own log in memory, with keys hidden. The page for these is not built yet.
- **Attached PDFs, Word documents and Excel spreadsheets are read as text.** A model can't open them, so an attached .pdf, .docx or .xlsx is converted once and sent with a note that it was converted. A long CSV or TSV is cut to the first rows that fit. Old .doc and .xls, PowerPoint and OpenDocument files are not read.
- **A footer at the bottom of the Chat sidebar** shows today's tokens or dollars over a bar a day for the last week, with the plan usage rings beside it. Settings → Usage & limits chooses what it shows.
- **Trading is a switch in Settings → General, off by default.** Off, there is no Trading entry in the sidebar, its engine, tools and broker link do not start, and a trading worker keeps its set-up but stays idle.
- **Worker site rules apply to a browser that is already open.** Editing a worker's allowed and blocked sites takes effect without reopening it.
- **Per-project setup and teardown scripts for the ADE** (main process only so far: no settings page uses them yet), and a way to run an automation or a worker's task over a list (engine only, not wired to anything yet).
- **App control: agents use your apps through their accessibility tree.** Turn it on in Settings → App control, and Eaon's agents read an app's window as its buttons, fields and menus, the structure screen readers use. They press, type, pick options and choose menu items by name, with no screenshots and without moving your mouse, so they can work in one app while you use another. Every action reports what the element looks like afterwards, and agents wait for what should follow before the next step. Coding agents in the ADE can use it too when you allow them, as the `eaon-apps` command (Claude Code also gets it through Eaon's MCP server). Eaon itself, password managers, sign-in prompts and password fields are off limits, and the page lists every app an agent read or operated. It uses Accessibility on macOS (which needs your permission), UI Automation on Windows and AT-SPI on Linux.

### Changed
- **Commit messages and pull request text name the issue.** When a branch is named for one (`eng-12-...`, `issue-12-...`), a commit gets a `Refs ENG-12` line, a pull request's title starts with the key, and a GitHub issue's pull request ends with `Closes #12`.
- **The message box keeps all its controls inside**, under what you type, in a conversation as on the start page: approvals, the model, the context meter, dictation and send.
- **The Claude provider is called "Claude" in menus** (it was "Claude Agent"), and the Anthropic API-key page has a button that opens it. "Claude" alone has not been checked against Anthropic's branding rules for Agent SDK apps.
- **Maximum tool steps defaults to No limit.** Work replies stopped after 40 steps. A reply that goes round in circles (12 steps in a row that changed nothing and repeated earlier results) now stops by itself. A saved 40 becomes No limit once.
- **The message box puts its buttons under the text once the text wraps**, and the model button stops cutting long model names short.
- **The wallpaper glass looks more like glass**: the backdrop is lifted and more saturated before the panel's tone goes on, and the big panels get a faint sheen on their top edge.

### Fixed
- **`tokn autosync on` no longer opens Eaon.** Run with the tokn that comes with Eaon (or chosen in `tokn setup`), its background job started the Eaon app every 90 minutes, and whenever a CLI wrote a session, instead of running tokn. Eaon repairs such a job when it next starts, or when the job next runs.
- **Eaon Lite no longer says "Needs attention" after an update.** When Eaon's gateway had turned an older copy of Eaon away, the warning stayed after updating until you pressed Refresh. Eaon now drops what the gateway said to an older copy when it starts, checks Eaon Lite and Eaon Event as soon as it opens, and checks a refusal again every ten minutes instead of leaving it alone.
- **Eaon Lite says when a network has used up its free requests.** Eaon's gateway limits Eaon Lite per network, so at a busy venue the day's requests can run out before you send anything. Setup, Settings and the model picker said "Ready" anyway. They now say the requests are used up and when they start again, and suggest an event code or another model; Eaon waits until then before asking the gateway again.
- **An event code the gateway turned off is forgotten as soon as Eaon notices**, from the background model list as well as from a chat.
- **A day's rate limit says so at once.** A provider that answered "429, try again in 18 hours" was retried three times, a minute apart, behind "Thinking", before the reply failed. A wait longer than a retry would ever wait now fails straight away.
- **Retries are visible while they wait.** "The provider is busy (429) — retrying in 60s." showed only once the turn had ended, inside the "Thinking" line. It now shows in the conversation while Eaon waits, until the model answers.
- **Eaon Lite and Eaon Event say why they stopped.** When Eaon Lite's free requests for the day are used up on your network, it says so, with the wait in hours and how to keep going (an event code in Settings → Model providers → Eaon Event, or another model), instead of "limiting how fast requests can be made. Try again in 1086 min". An event code's limit gives the code's own reason. Short limits read as before.
- **Text stays readable over a bright see-through wallpaper.** A bright picture behind the window washed out the grey labels, placeholders and buttons, which sank into it. The app now reads how bright the picture is behind the text, and the Tint setting rises only as far as needed to keep it readable. Dark pictures keep the Tint you set.
- **Chat and IDE count files a reply changed with shell commands.** The "+N −M" card and the workspace Changes count missed edits made with `cat >`, `sed -i` or a script, Codex's patches and edit_file calls with several edits. They now also read the reply's git checkpoints.
- **Wallpaper style previews redraw** when another wallpaper is chosen while Settings → Appearance is open.

## [2026.7.5] — 2026-10-31

### Added
- **Workers that look like themselves.** Ten shapes to pick from on the New worker page, and new faces: heart eyes, dizzy, thinking, laughing, worried and shades.
- **Cards in a worker's thread.** A worker can show an order, a ride, a trip, a list, a calendar or a device as a card instead of a paragraph, and react to your message with an emoji instead of a reply that only says "OK".
- **What a worker set up reads as a line of its own:** "Created routine Friday dinner", "Handed … to Chief". Messages from colleagues fold into one line that opens to show them, and colleagues' names show in their colours.
- **Cards a worker designs itself.** Ask "How's NVDA doing?" and a worker can answer with a card it lays out: the stock's live price and chart (switch between 1D, 5D, 1M, 6M and 1Y, and read any point), its figures, the latest headlines, and buttons to act on it. Workers build these from charts, tables you can sort, tabs, lists, figures and buttons; Eaon draws them, and nothing the worker writes runs.
- **Choose which plugins each worker can use**, from its settings.
- **A worker that looks a stock up shows it live**, as a card with its price, today's move, a chart you can switch and read, and headlines, even when its reply is only a sentence.
- **Workers answer with cards when it helps.** Every worker is told to show figures, a state or choices as a card, to use the live stock block for a stock, and never to put a number on a card it didn't get from a tool or you.
- **Labs builds only:** a doorbell or camera in Home Assistant (Ring included) shows on its card as it is now, with Watch live for its live view. Import from Passwords opens Apple's Passwords app and brings your logins and 2FA codes in by itself the moment you export them, then moves the file to the Trash (Apple keeps passkeys in Passwords). Link Shortcuts to a worker and it can run your shortcuts, which reach the apps on your Mac: Home, Messages, Music, Focus and any app's own actions. A light's or plug's card switch flips it straight away through Hue or Home Assistant, without waiting on the worker. Workers linked to everyday apps (DoorDash, Uber, Maps, Venmo, Amazon, Ring, Hue, Tesla, Calendar and more), real connections (Home Assistant, Tessie, SimpleFIN, Instacart, Google Routes), and a password vault with passkeys that workers sign in with without ever seeing a password. On a worker computer the vault is stored encrypted, with the key kept on your Mac.
- **Choose what each coding agent may do without asking.** Settings → Agent providers has a permission for all of the ADE's agents and one for each: its own settings, ask first, accept edits, approve for me, or full access. Each uses that agent's own switch, and an agent without one isn't offered it. Out of the box nothing changes: Claude Code keeps full access, the others their own settings.

### Changed
- **Eaon is now under the Apache License 2.0**, instead of the GPL-3.0. Releases up to 2026.7.2.1 were published under the GPL-3.0.
- **Eaon says its release's name.** Settings, About Eaon, update notices and the release-notes link say 2026.7.2.1 (its name on GitHub) instead of the 2026.7.3 that updates compare.
- **A new Codex logo**: OpenAI's knot, white on black.

### Fixed
- **A stock's move today was wrong for a moment after a longer chart was looked at.** Prices from a month's chart replaced the day's quote, so "today" was measured from a month ago (a flat stock read +14%). The Trading tab and workers' quotes were affected too.
- **Opening Terminal from Connect apps works in the installed app.** macOS refused Eaon's Apple events without asking, because the app didn't declare them; the same fix lets workers reach Calendar and Reminders (labs).
- **Labs: the workers' connections follow each service's rules.** Tesla commands wait for a sleeping car to wake (up to two minutes) and never look failed when they may have run. SimpleFIN is asked once an hour at most (it disables tokens asked more than 24 times a day), says when a bank needs signing in again, and marks pending transactions. An Instacart Development key works (it was refused: only approved Production keys work on Instacart's main host). Home Assistant services with digits in their name work, turning a Hue light off while naming a colour no longer errors, and an IPv6 Hue bridge works.
- **Automatic purchases carry on through a restart.** When Eaon closes in the middle of a purchase (an update, or the computer restarting for one), an order whose card was never typed and whose order button was never pressed is cancelled and no longer uses up the day's or month's limit, so later automatic purchases aren't sent to you for approval. One that may have gone through says "Needs attention" in Settings → Payments, keeps counting, and is never bought again. A purchase schedule (made with /purchase, or kept in Scheduled tasks) whose order was cut off before anything was bought makes it once when Eaon is back, within a day.
- **Payments suggests running in the background** when automatic purchases or a purchase schedule are on, so Eaon starts again after the computer restarts for an update.
- **Agent providers no longer says "0 of 0 enabled"** while it is still looking for the coding CLIs on this computer.
- **Claude's usage in the ADE keeps itself up to date.** The meter showed what Claude Code's /usage last fetched, so it went stale unless you typed /usage. Claude Code now reports its plan's 5-hour and weekly limits, and when each resets, to Eaon after every reply — in any terminal on your Mac, not only Eaon's, for each of your Claude accounts — and the meter follows within seconds. Eaon adds its status line to Claude Code's settings for that, as Orca does; Settings → Accounts → Track every Claude Code session turns it off and puts your own back. Your own Claude Code status line still shows. Eaon still never reads your Claude sign-in or asks Anthropic itself, as Anthropic's terms require. (macOS and Linux; on Windows the meter shows what /usage last fetched, as before.)

## [2026.7.2.1] — 2026-10-28

The app reports this release as 2026.7.3: an app's version has three numbers, and updates compare them.

### Added
- **Watch a friend's shared terminal.** When a friend you've shared with on Eaon Remote opens a terminal, a panel on the right shows what they do as they do it. It's watch-only. Settings → Remote → Watch opens it again.

### Fixed
- **Shared terminals keep a friend's logins.** Each friend has one home that lasts across sessions, so they stay signed in to their CLIs, and signing in to Claude Code no longer fails with a Keychain error: their sign-in is kept in their own home, never in your Keychain. Shells, npm and a project's scripts now run there too, inside the same sandbox.
- **A friend's terminal can't reach this computer's own services.** With the internet on, a shared terminal could reach services listening only on this computer, such as Eaon's Local API Server. It no longer can, on macOS or on Linux, where a friend's terminal with the internet now needs `pasta` (the passt package).
- **Long dictation stays inside the pill.** In the ADE, a long hold-to-talk transcript ran past the pill's rounded ends. It now shows its last four lines inside a rounded box.

## [2026.7.2] — 2026-10-28

### Added
- **Auto-compact you can see.** When a chat nears its model's context limit, the conversation says so where the reply is about to appear ("Compacting the conversation to make room…", with a percentage and a thin bar) while Eaon summarises the older messages. Afterwards a "Conversation compacted" line marks where the summary starts, and opens to show it. Turn it off in Settings → General → Auto-compact long chats.
- **A request the model says is too long is compacted and sent again**, instead of ending the reply with an error. Eaon's own count is an estimate, so a long chat could reach the model's limit before Eaon expected.

### Fixed
- **Eaon Lite works with Eaon's gateway set to "Eaon apps only".** This release signs its requests to the gateway as the Eaon desktop app, so the gateway can keep everything else out. Copies from before it (2026.7.1 and older) don't sign, and update to this one by themselves.
- **A clearer reason when Eaon Lite turns a copy of Eaon away.** It said to update Eaon even on the latest version. A copy that can't sign its requests now says Eaon Lite isn't available to it right now; only one that can is asked to update.
- **Settings → Usage matches your Tokn profile.** Signed in, the activity calendar, active days, streaks, busiest day and all-time total come from your Tokn profile, as toknhq.com draws them: every computer and tool, priced by Tokn. Before, they were this computer's own count, which left out other computers and Claude Desktop, Copilot CLI and opencode, and priced things differently.
- **"Synced" no longer looks stuck.** It showed only Eaon's own upload, which happens after you use Eaon's models, so a day in Claude Code read "Synced 18 h ago" while the tokn command had published an hour before. It now shows whichever was later. Sync now also runs the tokn command's sync, then reads the profile again.

### Changed
- **Tokn tracks the coding CLIs by default.** Once Eaon is signed in to Tokn, the tokn command that comes with Eaon links to the same account and publishes Claude Code, Claude Desktop, Codex, Copilot CLI and opencode usage every hour, wherever you signed in (before, only the setup's switch turned it on). Daily totals only, never prompts or code. Settings → Usage → Track the coding CLIs too turns it off. Anyone already signed in with it off keeps it off.

## [2026.7.1] — 2026-10-26

2026.7.0's fixes for copies that installed it before them, as an update:
Claude's usage in the ADE, menus that open beside their button, and terminal
drags that can't get stuck (see 2026.7.0's Fixed, below). Nothing else
changed.

## [2026.7.0] — 2026-10-26

The 2026.7 release: everything in the 2026.7.0 betas below, and this.

### Fixed
- **Claude's usage shows in the ADE again.** The ADE's usage meter and
  Settings → Usage & limits said to type /usage in Claude Code instead of
  showing a Claude plan's limits. They now show the session, weekly and
  per-model limits Claude Code last saw, read from the settings it keeps on
  this computer, with how long ago it checked. Eaon still starts no Claude
  Code to ask and sends nothing to Anthropic.
- **Menus open beside their button.** With the glass terminal theme or
  see-through on, a terminal's ⋯ menu (and the ADE sidebar's, and other
  right-click menus) opened somewhere else on the window, sometimes off it,
  leaving an invisible layer that swallowed the next click or drag.
- **Dragging terminals can't get stuck.** A terminal drag that ended without
  the app hearing of it left "Swap with …" over the other terminals, taking
  every click and drag after it. Any end of a drag, or the next press, now
  clears it.

### Changed
- **Warp's logo, and Grok CLI in the ADE.** Warp's terminal tile shows
  Warp's own logo instead of a "W". Grok CLI (xAI's Grok Build, `grok`) is
  always offered in the ADE, greyed with how to install it until it's on
  the computer, like Codex and Antigravity.
- **Setting up signed gateway requests.** `scripts/gateway-app-setup.sh`
  stores the gateway app from gateway.eaon.dev (Access → Eaon apps) in the
  keychain for Mac releases and in the repository's GitHub secrets for the
  Windows and Linux builds. It asks for the secret without showing it.
- **Eaon Event offers only what the event's code gets.** Once the gateway
  has listed a code's models, that list is all of Eaon Event, as it is for
  Eaon Lite. It no longer offers the old free week's Claude Haiku 5.5 and
  "Eaon Event" models, which the gateway doesn't serve, and a code that sets
  up a model picks one the gateway does (MiMo v2.6 Flash first).
- **Any Whisper model from Hugging Face, for dictation on this computer.**
  Settings → Model providers → Speech to text → Find more on Hugging Face
  searches every whisper.cpp model there, by language or name (Uzbek,
  Japanese, German, turbo…). A language search also lists Whisper's own
  multilingual models, which understand it too. One click downloads a model
  and puts it to use. Before downloading, Eaon reads the file's first bytes
  and turns away any it can't run (a GGUF, say), and after it checks the
  SHA-256 Hugging Face keeps for the file.
- **Speech models no longer end up with chat models.** Searching Settings →
  Models → Browse Hugging Face for Whisper now marks speech models and sends
  you to Speech to text instead of downloading something llama.cpp can't
  run. Chat-only engines (On this computer's chat models, Ollama, LM Studio,
  llama.cpp, MLX, Jan) are no longer offered as speech providers, and a
  dictation setting that pointed at one is reset, with a note saying why.
- **Pick models, don't type them.** An online speech provider's models come
  from its own list, speech models first, with one chosen for you; typing an
  id is only a fallback under "Another model…".
- **Download speech models right from the app.** Dictating with nothing set
  up now offers a Whisper model that runs on this computer, with a Download
  button right there in Chat, Workers and the ADE. It shows its progress,
  can be stopped and picks up where it stopped, and the model is switched on
  as soon as it's in. Settings → Model providers → Speech to text now lists
  the models on this computer first, each with its download, and the online
  providers below, rather than hiding the downloads behind a dropdown and
  opening on an error. Settings → General → Speech to text shows what
  dictation uses, with a one-click download when it's nothing yet.
- **Hold to talk everywhere.** The ADE's hold-to-talk key now works in
  Chat's and a worker's message box too: hold it, speak, and let go to put
  what you said into the box, ready to edit before you send it (in the ADE,
  into the terminal you last typed in, as before). A quick tap or a shortcut
  with the key never records, and Esc while holding cancels. The key (Right
  Option on a Mac, Right Alt elsewhere, or a function key, Shift, Control…)
  and the switch are in Settings → General → Speech to text and Settings →
  ADE, and Keyboard shortcuts lists it; the mic button's tooltip names it.
- **A video can be the wallpaper.** Settings → Appearance → Wallpaper →
  Custom takes a video (MP4, MOV, WebM) as well as a picture. It plays muted
  and on a loop behind the glass, and holds still while Eaon is hidden, with
  Reduce motion on, or with Play the video off.
- **Fifteen wallpaper styles.** Besides Photo, Halftone and Characters
  (ASCII): Tiles, Blocks, Braille, Dither, Pixel art, Mosaic, Bricks, Dots,
  Cross, Diagonal, Diamond and Lines. Each works on a picture or a video,
  and Settings shows them as small previews of your own wallpaper, under
  the tint as it is.
- **Every approval asks the same way.** On a page with no message box
  (Settings, the ADE), a chat's question floats at the foot of the window in
  the strip it uses above a message box, instead of a dialog in the middle
  of the page; above a worker's message box, it sits over the box.
- **Several chats work at once.** Start a reply in one chat, go to another
  (in a project or in Chats) and ask there too: each runs on its own, with
  its own Stop and its own queue of follow-ups, and none waits for another.
  A spinner in the sidebar marks each chat still working, and a dot marks
  one that finished while you were elsewhere. A queued follow-up goes when
  its own chat's reply ends, even with another chat open. Each chat asks
  for approval in its own conversation. Another chat's question waits above
  the message box, in the place the queued follow-ups use: which chat is
  asking, what it would run (the whole command a click away), and Open,
  Deny and Allow. It never takes the keyboard from what you're typing. The
  dialog over the page is now only for places with no message box, such as
  Settings.
- **Eaon Free is now Eaon Event, for events only.** It opens with the code
  from an event Eaon sponsors (a hackathon, a workshop), and nothing else:
  the free week, the "Free AI credits" card and Settings' "Get free credits"
  are gone. Settings → Model providers → Eaon Event is the box for a code;
  with one, Eaon Event joins the model picker with the event's daily
  allowance until the code ends. Eaon's free models for everyone are Eaon
  Lite, as before. Updating moves a model, worker or automation that was set
  to Eaon Free, with no code, back to the default. The star popup still
  comes half a minute in the first time, now on its own.
- **New chats are named by their model.** When a chat's first reply is in,
  the model the chat runs on gives it a short name ("Plan a weekend at the
  coast") in place of the first line of the first message. A chat you
  rename before then keeps your name, and a reply that fails leaves the name
  as it was. Chats on an agent engine (Codex, Claude Code, Copilot, Gemini)
  keep the first line.
- **The sidebars' lists fade at their edges.** In Chat, Workers and the
  ADE, the places at the top (New chat … Settings, New worker … Settings,
  New session … Settings) stay put. Projects and chats, group chats and
  workers, and the ADE's sessions scroll under them and fade out under a
  soft blur at whichever edge has more past it, instead of being cut off. A
  list that fits has no fade. The blur follows Settings → Appearance →
  Glass → Blur.
- **No ? button in the sidebars.** Chat's, Workers' and the ADE's lists run
  to the bottom of the sidebar. The tour, What's new and the documentation
  are in Settings → General, and on a Mac in the Help menu too.
- **The open chat asks for approval in the conversation.** With
  Permissions on Ask for approval, a call that needs your OK is a row under
  the work so far, not a card over the message box. The row shows what it
  wants to do ("Run npm, git", "Replace index.html") and who is asking
  (Eaon, or a sub-agent such as Tester). Under that is the command as typed,
  or the change's size and folder, which you click to see the full command
  or diff. Allow and Stop are on the right. Stop says no to that one call,
  and the reply carries on without it. ⏎ and esc still answer, except that
  ⏎ never allows a call that could delete files or change your system; that
  one shows its command straight away. A turn asking while another page is
  in front still gets the card over the page.

### Fixed
- **Small things from the last look.** Settings → Security links to how to
  set up an organization policy, instead of naming a file in the repository.
  A Local API Server port that can't be used says why (below 1024, past
  65535, not a whole number) and keeps the one you had; the range is in the
  description. Codex's provider page shows its error once, and calls a
  failed check "Couldn't check" rather than "Not checked". "On this
  computer" no longer shows a Base URL field it doesn't use. A worker's
  sleep step reads "Went to sleep until later", not "Used 1 tool". New team
  asks for a name, as New group chat does, instead of calling it "Team".
- **No dark bands in the sidebars over a wallpaper.** With see-through on,
  the ends of the sidebars' lists (Chat's, Workers', the ADE's) showed as
  dark bars over a bright picture: their edge blur could only see the
  frosted sidebar's own tint. Over a wallpaper the lists now just fade.
- **Videos play from any file.** Pictures and videos the app shows from your
  disk (attachments, the Library) are served with byte ranges, so an MP4
  with its index at the end, or a QuickTime screen recording, plays instead
  of failing as "format not supported".
- **Eaon's logo in the model picker.** Eaon Lite and Eaon Event showed a
  plain "E" in a ring on the picker's tab and the message box's model chip,
  and Eaon's own mark there was another logo. They show Eaon's mark now.
- **The plan's scrollbar.** A long plan above the message box scrolled with
  a square grey scrollbar down its whole side, and its Plan line scrolled
  away with the steps. Now the Plan line stays put and only the steps
  scroll. Their scrollbar is the thin rounded one the rest of the app uses,
  shown while the pointer is over the plan.
- **A project's terminal stays in its project.** The terminal under a chat
  (⌘J) and the dock's Terminal stayed on the last project's shells when you
  moved to a chat in another project, with nothing saying so, so commands ran
  in the wrong repository. Each project now has its own shells: going to
  another project shows its own, and the first ones come back when you go
  back.
- **Replacing a file shows what goes.** An approval to rewrite a file that
  already exists showed only the new lines, as if the file were new ("+2 −0").
  It is now titled "Replace", and shows what is removed as well as what is
  added. The changed-files card, the diff and the workspace card count a
  replaced file as changed, not new, with its removed lines. A file written
  twice counts once, from how it was to how it ended.
- **⌘1–⌘9 in the model picker only pick a model.** ⌘1, ⌘2 and ⌘3 picked a
  model and then also switched to Chat, Workers or the ADE.
- **Eaon Free is offered only while Eaon serves it.** Settings → Model
  providers offered "Get free credits" when Eaon's free model wasn't
  available, and claiming started the free week anyway. It now says the free
  model isn't available right now, and a claim, from Settings or the card,
  starts nothing until it is. An event code still works.
- **The corner cards wait for the setup and the tour.** The star popup could
  sit over a tour and cover its Next button, so the tour couldn't go on, and
  its half-minute timer counted time spent in the setup. The cards now step
  aside while the setup or a tour is up and come back after, and the tour
  sits above them.
- **Help → What's New in 2026.7 and Take the Tour** are in the menu bar's
  Help menu, and in Settings → General.
- **Provider buttons read with see-through on.** With see-through on and most
  colour themes, Save, Start server and Choose image… were dark text on dark
  glass. They keep their own colour now.
- **A refused Base URL says why.** Saving a custom provider's Base URL that
  Eaon refuses (its own service's address) did nothing you could see. The
  reason now shows under the field.
- **A new custom provider lists its models straight away,** instead of
  saying it had none until you pressed Refresh models.
- **Eaon's tools in Claude Code with the port taken.** With another app on
  port 1337, turning this on showed a raw EADDRINUSE error and still set the
  Local API Server to start with Eaon. It now says another app is using the
  port, and changes nothing. Turning it off also turns the Local API Server
  off again when turning it on is what started it, and nothing else uses it.
- **The dock's buttons clear the window's.** Filling the window with the
  sidebar hidden put the dock's first buttons under the traffic lights.
- **The ADE's folder name gives way in a narrow window,** ending in "…"
  instead of running on under the Chat / Workers / ADE switch.
- **Review and the dock take turns in the ADE.** With both open the
  terminals were squeezed to about 90 pixels wide, and their prompts stayed
  broken afterwards. Opening one now puts the other away.
- **Quitting stops the Copilot and Gemini CLIs.** The quick check of a CLI's
  sign-in and models, run as Eaon starts, kept going after a quit that came
  while it ran, leaving `copilot --acp` running on its own.
- **Wording.** The providers list has one Eaon heading. An ordinary chat's
  message box says "Ask a follow-up" ("Ask for follow-up changes" is for
  coding chats). Leftover mentions of "the work folder" now name the
  project's folder or Eaon's folder. An automation's card calls its mode
  Answer or Agent, as its form does. Plain shells in an ADE session count as
  terminals, not agents.
- **The dock's Diff keeps each chat's own edits.** With two chats editing
  the same file in one project, a chat's Diff counted the other chat's
  changes as its own and could show its own last change as "No changes".
  It now works back through both chats' edits and shows only its own. The
  Diff also starts on the chat on screen: a turn picked in another chat no
  longer carries over.
- **A closed dock stays closed.** With a page open in the dock's browser,
  switching views, chats or ADE sessions opened the dock again and put an
  open Review away. It now opens only when a page is opened or brought to
  the front.
- **Web pages are white in dark mode.** A page with no background of its own
  (a local dev server's, say) showed black text on Eaon's dark panel. Pages
  in the in-app browser are opaque now, as in any browser.
- **Turning off Eaon's tools in Claude Code leaves your server alone.** It
  stopped a Local API Server you had started yourself. It now puts back only
  what turning it on changed (started the server, set it to start with
  Eaon), and nothing once you start, stop or set up the server yourself.
- **An Eaon Free claim asks the gateway first, every time.** For ten minutes
  after the gateway stopped serving the free model, a claim could still start
  the week, from an earlier answer.
- **A wrong event code says so plainly.** The box showed whatever the gateway
  answered, such as "Send a model ID". Only its answers about the code are
  shown now. (gateway.eaon.dev doesn't have the codes route yet, so for now
  every code gets "Eaon couldn't check the code right now".)
- **Goals.** A worker's goal turn that reached its continuation limit said
  "Goal paused" while the worker carried on in its next turn; it now says
  the turn is ending. Pausing a goal mid-step reads "Pausing after this
  step" until the step is done, and a goal's wait ends as soon as you pause.
- **The terminal's buttons sit beside its output,** in a column of their own
  down the right edge, instead of over the end of the first lines.
- **Smaller fixes.** A new file's approval no longer counts its final
  newline as a line. A shell running top or a dev server counts as a
  terminal, not an agent. "← Team" keeps its arrow in a narrow window
  instead of being cut off. New team and New group chat say why the button
  is greyed out. A read-only automation's refused write reads "Tried to
  change 1 file", and a worker's status and an automation's result sum up
  what the turn ended on, not what it said before its work. Searching
  providers for "codex" finds the Codex row. Accent buttons in Cobalt (and
  other mid-tone accents) are a shade deeper, so white text on them reads
  at 4.5:1. The message boxes, Glass sliders, settings fields, dropdowns and
  dialog fields have names for screen readers.
- **Setup and tours.** The corner cards move up when they would cover the
  message box. "Welcome to Eaon" is for fresh installs; an updated one gets
  "Enjoying Eaon?". The setup shows a local server that isn't running as not
  running, not "✓ LM Studio". What's new points at the dock's switch in Chat.
  "Sign in with an account" lists only the accounts the setup can sign in to.
  ⌘1–3, ⌘, and ⌘B wait until the setup or a tour is done. Chats from 2026.6
  go into the project made from Chat's old folder, so they keep coding there.
- **Chat.** The message map sits below the top bar, with its marks in place
  from launch. A plan whose steps are all done stays in the reply as one
  line that opens into its steps. The find bar and the message map keep
  clear of the workspace card. The Diff's View menu closes when a layout is
  picked. The dock's tabs fade at an edge with more tabs past it. Move to
  another project no longer lists the chat's own.
- **Settings.** Search matches each word, in any order, and knows Glass,
  speech to text, goals, tours, theme names and more. Keyboard shortcuts
  lists ⌘F, ⇧⌘F, ⌘J, ⌘1–9 in the model menu, queueing, ↑/↓ history and esc.
  The Accounts and Agent engines footnotes say what the page shows. In a
  narrow window the icon rail clears the window's buttons and has a Search
  button. System Monitor counts memory macOS can give back as available.
  Computer use's setup steps put their buttons under their text.
- **ADE and workers.** The ADE's search finds sessions by name, branch or
  folder, and their agents' conversations. A session's change count includes
  new files and stays current. Picking another model for a worker clears the
  old one's error.
- **Swarm's tester runs tests.** A tester sub-agent's commands were refused
  as if Plan mode were on, so it could neither run `npm test` nor ask to. It
  now asks like the lead does, with its row saying Tester, and still gets no
  tools to edit files.
- **Approvals don't take the message box.** A question arriving while you
  typed took the keyboard, so the rest of what you typed was lost and the ⏎
  meant to send allowed the call. It now comes into view without taking
  focus from a text box, and answering it puts you back in the message box.
  A stopped call reads "1 skipped", not a red "1 failed", and shows no size.
  At a narrow width the warning gives way before the title. A high-risk card
  no longer shows "⏎" on Approve, since ⏎ never approves it. The card over
  another page says which chat is asking. The swarm card says "1 step".
- **More after the second look.** The corner cards also clear the notice
  above the message box (an unavailable model's Choose another model). Eaon
  Free's "Free" badge shows only while it's served. A local server used
  before that isn't running says "Not running" in Model providers. The
  first time the sidebar shows with nothing under Chats (after the 2026.6
  update), the projects holding chats open. The chat's own menu has Move to
  another project.
- **A worker's browser closes.** With its Activity open, turning a worker's
  Browser off left the browser on screen, over Automations, Chat and the
  ADE, and its Close did nothing. Activity and the browser now take turns
  beside a worker, so its conversation keeps its width.
- **A closed dock stays closed in a new place.** Going somewhere with no
  pages of its own yet (a new ADE session, Chat after browsing in the ADE)
  opened the closed dock on a blank tab and put Review away.
- **⌘1–⌘9 in every model menu pick a model.** In a worker's, Edit worker's
  and New automation's model menu they switched to Chat, Workers or the ADE,
  and a half-filled automation was lost. ⌘1–⌘3 also wait while a dialog or
  an open list has the keyboard.
- **Pausing or clearing a worker's goal cancels its wake-up.** A worker that
  went to sleep while working on its goal woke at the time it set and
  carried on anyway.
- **Every provider address says why it wasn't saved.** OpenAI's,
  Anthropic's and other providers' Base URL under Advanced, LM Studio's,
  Ollama's and the other local servers', Azure's endpoint and Cloudflare's
  fields refused Eaon's own service's address with nothing said, and kept
  showing it. The reason now shows under the field.
- **A custom provider on this computer or your network works without a
  key** (a llama.cpp or vLLM server, a LiteLLM proxy): its models are listed
  as soon as it's added. It can still be given a key if it asks for one.
- **Running and Not running keep up.** While Model providers is open, local
  servers are looked at every ten seconds, so one that starts or stops shows
  it without Refresh.
- **A server that isn't running says so at once.** A custom provider on
  this computer or the network that refused the connection showed "The
  provider is busy" through three retries, about 22 seconds, before the
  error. A provider elsewhere that refuses still gets its retries, as
  "Couldn't connect".
- **Settings search.** Each word has to begin a word, so "port" no longer
  finds General (report) or Connect apps (import). Plurals find their
  singular ("goals", "tours"), and "chat gpt" and "open ai" find ChatGPT and
  OpenAI. In Model providers, "local" finds the servers on this computer.
- **End-to-end tests.** The scenarios brought up to date with folded replies
  and Eaon Lite. The Eaon Free ones use a stand-in for Eaon's gateway that
  serves the free model, since the real one answers only signed builds.

## [2026.7.0-beta.3] — 2026-10-25

### Added
- **Adjustable glass.** Settings → Appearance → Glass has Blur and
  Transparency for everything frosted: menus, popovers, toasts and the
  see-through panels, with a preview that follows the sliders. Glass with
  little blur stays nearly solid, so text behind it never shows through
  sharp, and the system's Reduce transparency makes it solid. Translucent
  sidebar moved here too.
- **Free models from Eaon.** The free models Eaon Code has, MiMo v2.6 Flash,
  Muse Spark 1.3 Contributor and GPT-6-Luna, are in the model picker under
  Eaon Lite for everyone, with no key, sign-in or week to claim.
- **More plans in Usage & limits.** Kimi For Coding, the GLM Coding Plan,
  MiniMax's Token Plan and OpenCode Go now show what's left, read with the
  key saved in Settings → Model providers. Alibaba's Qwen Token Plan and
  Xiaomi's MiMo Token Plan have no usage API, so their cards say where to
  find the figures.
- **Updating from 2026.6 opens the setup, then a tour of what's new.** An
  install from before 2026.7 goes through the setup once: sign in with Tokn,
  connect models, pick light or dark. A ten-stop tour then shows what has
  changed in Chat, Workers and the ADE. An install that already went through
  the setup in a 2026.7 beta gets only the tour. "What's new in 2026.7" is in
  the Help menu.
- **Provider logos.** Give any model provider your own logo in Settings →
  Model providers → Logo. A custom provider finds its own logo from its base
  URL: from the provider's `/.well-known/eaon-provider.json` if it publishes
  one, otherwise from its website's icons. Settings lists what was tried.
  Any shape fits the tile, and one-colour logos stay visible in light and
  dark mode. API providers can publish theirs:
  [docs/provider-logos.md](docs/provider-logos.md).
- **Queue messages while Eaon replies.** ⏎ during a reply queues what you
  typed, and it goes as soon as the reply ends. Each queued message can be
  sent now (which stops the reply), taken back into the box to change, or
  removed. After Stop or a failed reply the queue waits for you to resume it.
- **Edit from here.** Your messages have Copy and Edit on hover. Edit puts the
  message back in the box; sending it replaces that message and the replies
  after it.
- **↑ for earlier messages.** In an empty message box, ↑ brings back what you
  sent in the chat, and ↓ goes forward again to what you were typing.
- **Find in chat.** ⌘F (Ctrl+F) finds text in the conversation, marks every
  match and steps between them with ⏎ and ⇧⏎.
- **A map of your messages.** Long chats get marks down the right edge, one
  per message you sent; point at one to see it, click to go there.
- **Context window meter.** A ring by the model shows about how much of the
  model's context the chat fills, and when Eaon starts summarizing older
  messages.
- **Quote a passage.** Selecting part of a reply shows a Quote button that
  puts the passage in your message as a quote.
- **Picture viewer.** Pictures in a conversation open inside Eaon, full size,
  with ← and → between them, instead of in another app.
- **The dock.** The panel switch at the top right opens a dock beside the
  conversation, and the work opens in it as tabs: the browser (and Eaon's own
  browser while it browses), terminals, the folder's files, a file, the diff,
  the branch's pull request, the pull requests the chat links to, and the
  browser's page at phone or tablet size. An empty dock lists them, each with
  its letter (B, T, F, D, P, L, M); + lists the same from anywhere. It can
  fill the window, and its pages, terminals and files stay as they were when
  you switch tabs.
- **Files in the dock.** Search files by name, open folders as you go, and
  open a file in a tab of its own: where it sits in the folder, Open in your
  editor, long lines wrapped, the tree beside it, and ⌘S to save. Click a
  line number to put that line in your message.
- **File marks for every language.** Files show a mark for their type, as an
  editor's file tree does: Python, TypeScript, JavaScript, React, HTML, CSS,
  Sass, Markdown, JSON, YAML, Go, Rust, Ruby, Java, Swift, C and C++, C#,
  PHP, Vue, Svelte, shell scripts, SQL, pictures, fonts, archives, git files,
  `.env`, lock files, Dockerfiles, `package.json`, READMEs and licences among
  them; a file with no mark of its own is lines of text.
- **A terminal under the chat.** ⌘J (Ctrl+J) opens a real shell in the chat's
  folder, edge to edge under the conversation. A small bar over its corner
  splits it to the right or down, opens another, runs a project script, or
  closes it (asking first: closing stops what runs in it); with more than
  one, a list down the side picks between them. Select some output and Add
  to message puts it in the box for Eaon to look at.
- **Review changes in Chat.** The dock's Diff shows the chat's
  work as diffs, one card per file: coloured code, real line numbers, the
  words that changed marked inside a line, and unchanged stretches folded to
  a line that opens in place. Choose the whole chat, one turn, or (in a git
  repository) everything uncommitted; switch between one column and side by
  side, wrap long lines, step from change to change, jump to a file or show
  them as a tree. Click a line number to comment on it, and the comment goes
  into your message.
- **Git in Chat.** One button for the next step — Commit, Push or Publish,
  Create PR, View PR — with Commit and push, Pull and Review uncommitted
  changes in its menu, and a branch picker that switches branches, makes new
  ones, pushes and pulls.
- **Open in your editor.** Open puts the chat's folder in VS Code, Cursor,
  Zed, a JetBrains IDE, a terminal app or Finder — whichever are installed —
  and remembers the last one. On a Mac each app shows its own icon.
- **Project scripts.** Save commands like `npm run dev` or `make test` (Eaon
  offers the project's own) and run them in one click, each in its own
  terminal tab.
- **Find in project.** ⇧⌘F searches every file in the folder, with match
  case, whole word and regular expressions; ⏎ opens a match at its line.
- **@ a file.** Typing @ in the message box suggests the project's files.
- **Paths in replies open the file.** `src/app.ts:42` in a reply opens that
  line in the dock; ⌘-click opens it in your editor.
- **HTML preview.** HTML code blocks have Preview, with desktop, tablet and
  phone widths, and Open in browser.
- **GitHub Copilot and Gemini CLI as engines.** If you have the Copilot CLI or
  Gemini CLI installed and signed in, Eaon finds it, lists its models in the
  model picker and Settings → Agent engines, and Chat and workers can run on it
  with your own plan. Copilot's list is the models your Copilot plan includes:
  Eaon asks Copilot itself, which costs nothing and leaves no history. A plan
  that offers Auto only shows Auto, and a model your plan lacks is marked
  rather than quietly run on another. Eaon drives each through the Agent Client Protocol mode its
  maker documents for editors: the CLI signs in and makes every request itself,
  and Eaon never reads its sign-in, calls its services or changes what it is
  told. [docs/your-subscriptions.md](docs/your-subscriptions.md) explains which
  plans work this way and why Claude plans don't.
- **Eaon's tools in Claude Code.** Settings → Connect apps → Your Claude plan
  adds Eaon to your own Claude Code as an MCP server, for every folder, so
  Claude Code on your Claude plan can use your chats, workers, models and the
  ADE. Eaon never signs in to your Claude account, starts Claude Code, types
  into it or adds to its system prompt. The entry has a key of its own that
  opens Eaon's controls but not its models, and turning the switch off
  deletes it.

### Changed
- **In Chat, projects are where you code.** A project is a folder, and its
  chats are coding sessions in it, each with the workspace card, the
  terminal, branch and Git, and the dock's files, diff and pull requests.
  Work in a project (or + beside Projects) picks the folder; a chat can move
  into a project, or out to Chats, from its menu. Chats outside a project
  are ordinary conversations: the same agent, with web search, the browser
  and plugins, and its files in ~/Eaon, but none of the coding tools. The
  folder Chat used to work in becomes your first project. Edit project sets
  a project's folder, and older projects without one can be given one there.
- **Projects and Chats are separate sections in Chat's sidebar.** A line
  divides them, and Recents is now called Chats. Hover a heading for its
  tools: Projects can collapse all its projects, sort them (recent activity,
  date created or name) and add one. Chats can fold away, sort (recent
  activity or date created) and start a new chat. The sidebar remembers how
  you left them.
- **Claude Code runs without an Eaon system prompt.** The Trading tab and Eaon
  CLI's Claude Code screen no longer start it with `--append-system-prompt`;
  what it needs to know about Eaon comes from the MCP server's instructions.
- **The setup's Connect a model step, redrawn.** Each way to connect (sign
  in, an API key, models on this computer) is a row that opens just those
  providers and shows which are connected; Eaon Lite shows as ready at the
  top, and the event code field opens from a link.
- **The usage meter lives in the ADE's header.** It's no longer in the
  sidebar, and the Placement choice is gone.
- **Claude plan limits come from Claude Code itself.** Eaon no longer starts
  Claude Code in the background to read them; the Claude card points to
  `/usage` in Claude Code.
- **Each reply that changes files ends with "N changed files"**: its line
  counts, the files as a folder tree, and Open diff (the dock's Diff, on
  that turn); a file's row opens it there.
- **A reply's work reads as a log.** Between its sentences, each run of steps
  is one quiet line of what it did ("Read 2 files and ran 1 command",
  "Changed 1 file") that opens into the steps, and each thought is a line of
  its own. A finished reply folds all of it under "Worked for 2m 4s", leaving
  the answer; click to see it all. A reply you stop says so at its end.
- **The workspace card.** Beside the conversation, a card holds the folder,
  Open in your editor, the project's scripts, the branch, the next Git step
  and the changes, instead of the top bar and the pills above the message
  box. In a narrow window it opens from the top bar's card button.
- **Files in replies** show as chips with the file's mark; click to open.
- **Three switches in the top bar** of a conversation: the workspace card,
  the terminal and the dock. Find in project is on ⇧⌘F, and the browser and
  Eaon's browser open in the dock.
- **The plan stays current.** Eaon now marks its checklist's steps done as it
  works: it is reminded when the plan goes stale and, before finishing with
  steps still open, asked to mark them. A finished reply's plan no longer
  shows a step spinning, and an earlier reply's plan isn't pinned over a new
  one.
- **Code blocks** are coloured by language once finished, can wrap long
  lines, and fold to their first lines past 30, with Show all.
- **Long messages you send** fold to their first lines, with Show more.
- **Callouts** written `> [!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]` or
  `[!CAUTION]` show as callouts in replies.
- **A dock beside the ADE's terminals.** The ADE's Browser button is now the
  dock's switch, at the top right. The dock opens the browser, the session's
  files and any file in them, what is uncommitted, the branch's pull request,
  pull requests linked in the session's terminals, and the page on a phone,
  each as a tab. A comment on a line of the diff, or a line of a file, goes to
  the session's agent, typed at its prompt but not sent.
- **Settings → Workers.** Payments, Chat apps, Email and Worker computer are
  now tabs of one Workers page instead of four pages spread over Settings. A
  search for any of them still finds it, and Workers opens on the tab you
  used last.

### Fixed
- **Menus stay clear of the window's buttons.** A menu too tall for the
  room under its button flipped up and was pushed against the top of the
  window, over the close, minimise and zoom buttons. A menu now opens on the
  side with room and scrolls when neither side has enough, and nothing opens
  over the window's top row.
- **The Chat / Workers / ADE switch is centred.** With the sidebar hidden it
  sat about 40 pixels right of the middle of the window, pushed over by the
  room kept for the window buttons.
- **Menus frost properly.** With a translucent sidebar on macOS, text behind
  a menu or popover showed through it sharp, so the project menu read as two
  lists on top of each other. Menus, popovers, toasts and the find bar now
  blur what is behind them. A menu's search field no longer sits on a lighter
  band; the list scrolls under it and fades out where there's more of it.
- **Chat apps with a worker computer.** Connecting a chat app to a worker on
  the worker computer failed with "That worker no longer exists". Chat apps
  now move there with the workers (bots, tokens and WhatsApp sessions), so a
  worker keeps answering in them while this computer sleeps, and they come
  back when the workers do. Chat apps set up before the workers moved follow
  them the next time the worker computer connects.
- **Closing the in-app browser's last tab closes the browser,** instead of
  leaving an empty tab.
- **No dark band under the top bar with a translucent sidebar.** Scrolling a
  chat, a worker or a room on macOS with a translucent sidebar darkened the
  top of the page, and the dark ended in a visible line. Messages now fade
  out under the bar there, and the background stays the same colour all the
  way up.
- Reviewing a chat's changes no longer squeezes the diffs into a narrow
  column with the ends of lines cut off.
- **Pages open with their glass already frosted.** With a wallpaper behind
  the app, opening Settings or any page showed the wallpaper sharp under
  every panel for a moment before the blur came in.
- **Eaon Lite's models are the ones Eaon offers today.** Its list follows
  what Eaon serves, with their names and descriptions, and is checked every
  ten minutes, so a model that was taken away no longer stays in the picker.
- **Eaon Free is only offered while it works.** The offer, and the switch to
  it, wait until Eaon actually serves its model; a model you already use is
  kept.
- **Uninstalling the worker computer's app deletes the keys** this computer
  had given it.
- **The ADE's "Open a project" sits in the middle of the pane** again.
- **Pi shows its own logo** in Usage & limits.

### Removed
- **Settings → Profile.** The activity profile page and its share card are
  gone.


## [2026.7.0-beta.2.3] — 2026-10-19

### Added
- **Hold a key to dictate in the ADE.** Hold Right Option (Right Alt on
  Windows and Linux) and speak; letting go types what you said at the prompt
  of the terminal you last used, without sending it. The words appear one by
  one first. Settings → ADE → Speech to text picks the key and the model,
  online or one that runs on this computer. Escape cancels.
- **Usage & limits.** Settings → Usage & limits shows each coding agent's
  plan limits, how much is left and when it resets, read from the CLIs
  signed in on this computer: Claude Code, Codex, Cursor, GitHub Copilot,
  Grok, OpenCode Go and Devin, plus OpenRouter and DeepSeek balances. The
  sidebar rings use the same cards.
- **Agent providers.** Settings → Agent providers turns each coding CLI on or
  off and orders them for the ADE's New terminal menu, checks for CLI
  updates and can give agent terminals a lower CPU priority.
- **Profile.** Your name, handle and avatar, lifetime stats, streaks and a
  year heatmap, with a card you can share.
- **Four more chat apps.** Workers can now answer in Slack (Socket Mode, set
  up from a ready-made app manifest), Matrix (Element and every other Matrix
  app), Mattermost and Zulip, alongside Discord, Telegram and WhatsApp. None
  needs a public address. Where an app keeps `/` for its own commands, Eaon's
  are written `!pair`, `!help`, `!allow`.
- **Seven more app icons.** Settings → Appearance → App icon adds Light,
  Ocean, Sunset, Forest, Grape, Aurora and Peaks.

### Fixed
- **Worker computer.** A sign-in shared by both computers no longer breaks
  when one of them refreshes it; a computer linked with a command can be
  reinstalled without unlinking; the Workers tab keeps working while the
  worker computer is briefly away; low disk space on it is shown. The
  installer opens its port in the firewall (ufw, firewalld, macOS), and a
  port that never answers says how to open it.
- The Worker computer page no longer crashes while an install is running.
- Closing a window with Discord presence on no longer logs "Object has been
  destroyed".
- Locked terminals: Claude Code starts and signs in inside the sandbox.

## [2026.7.0-beta.2.2] — 2026-10-18

### Added
- **Worker computer.** Settings → Worker computer moves your workers to a
  computer you leave on (a Raspberry Pi, a spare Mac, a home server),
  installed over SSH or with a one-line command. They keep working, with
  their own browsers, while this computer sleeps; the Workers tab still shows
  them, you can watch and take over their browsers, and they move back when
  you ask. Eaon keeps the worker computer updated and synced.
- **Share a locked terminal.** Through Eaon Remote, a friend can get one
  terminal of their own, kept inside a single folder by the operating
  system's sandbox.

### Security
- Guests on Eaon Remote can no longer type into your own shells.

## [2026.7.0-beta.2.1] — 2026-10-18

### Added
- **Dictation on this computer.** Settings → Model providers → Speech to text
  → "On this computer — Whisper": download Whisper Base, Small or Large v3
  Turbo once and dictate offline, with recordings never leaving the machine.
  Downloads show progress, can be stopped and resumed, and are checksummed.
- **ASCII see-through.** Settings → Appearance → Window → Style: Photo,
  Halftone or ASCII, which redraws the wallpaper as coloured characters.

### Changed
- **Workers finish free checkouts.** When a promo code, pass or email brings
  the total due to zero, a worker places the order itself, with no card or
  approval. Anything still due, a trial that bills later, or a page with no
  readable total still waits for you.
- See-through text carries a faint halo and controls get clearer edges, so
  both stay readable over busy wallpapers. The Speech to text icon matches
  the provider logos.

### Fixed
- Frosted glass inside animated panels blurred nothing and showed the
  wallpaper sharp.

### Security
- The in-app browser has its own session, so websites can no longer probe
  local files through `eaon-file://`, and "Open Link in Default Browser" only
  opens web and mail links.

## [2026.7.0-beta.2] — 2026-10-18

### Added
- **Workers on their own for hours.** Give a worker a goal with an end time
  and it keeps going (the computer stays awake) and reports when time is up.
  A failed goal turn is tried again. Workers can start background jobs and
  watch pages or files, and are woken when one ends or changes; they keep
  playbooks, and you can **Teach** one by doing a task in its browser.
  Questions can come with lettered choices.
- **A redesigned chat turn.** Steps, tool calls (with a peek at what each
  did) and a "Worked for" line; approvals dock over the message box; a
  permission picker, project picker and changes pill in the composer; a
  review of the files a turn changed; a new home screen.
- **See-through.** The desktop's wallpaper behind the window, tinted to the
  theme (Settings → Appearance). Terminals get a Glass theme and scene blur.
- **Usage rings.** The plan usage meter as rings at the foot of the sidebar,
  or a bar in the ADE header (Settings → Accounts).
- **Speech to text** picks its model in Settings → Providers.
- **Claude Code in the ADE always starts with bypass permissions**
  (`--dangerously-skip-permissions`), including resumed panes and handoffs.
- A redesigned worker page and composer, and a new Eaon CLI logo.

## [2026.7.0-beta.1] — 2026-10-17

### Added
- **Hand off to another agent in the ADE.** When a coding agent gets stuck,
  Hand off starts another one (Codex, Gemini, Cursor, Amp and more) in a new
  pane on the same work. What was asked, said and done so far is written
  into the project under `.eaon/handoffs/`, kept out of git, and the new
  agent starts by reading it. The first pane keeps running.
- **Ask for a purchase in its schedule's thread.** Writing "order it" in a
  purchase schedule's thread places the order on the schedule's terms (its
  store, its maximum, its tracking) instead of reaching a worker with no
  card tool and a blocked checkout.

### Fixed
- **Discounts that only show at checkout.** A purchase schedule judged the
  product page's price, so a free order (an email tied to a pass) stopped at
  $30. It now goes through checkout, fills it in from the description and
  notes, applies what they mention and judges the final total.
- Going to checkout ("Checkout", "Proceed to checkout") no longer waits for
  approval; placing the order and express pay buttons still do.
- A button first seen on a screenshot (a cart drawer's Remove) is clicked by
  its name instead of being blocked as a nameless click.
- A purchase run that doesn't buy takes its item back out of the cart.

## [2026.6.3-beta.2.6] — 2026-10-16

### Added
- **Event codes everywhere you start.** The "Have an event code?" box is in
  setup's Connect a model step, on the free credits card and in the
  composer when no model is connected. With a code, each computer at an
  event gets its own allowance instead of sharing the venue's.
- **Autopilot for purchase schedules.** A schedule on autopilot never asks
  you anything: once its order is authorized within the maximum on its
  store, it goes from cart to order confirmation on its own. If something
  is off, it skips the order and says why.
- Paste a screenshot or a copied image into the message box to attach it.
- Settings search finds settings by what they do ("dark mode", "API key",
  "event code").

### Fixed
- **School and company networks.** Eaon trusts the computer's own
  certificates and an environment proxy, so networks that filter HTTPS no
  longer fail every request as "connection dropped".
- **Windows ADE.** Claude Code, Codex and other CLIs installed with npm
  start in a pane on a fresh machine; commands and tasks are quoted for
  PowerShell; an agent installed while Eaon is open is found.
- Approval prompts show on every page, so a run no longer waits unseen.
- A saved API key can be replaced by typing over it, and a rejected key
  says why, in Settings and in Link accounts.
- Every failed or cut-off reply has Try again; Stop works right after
  launch; the mic's stop keeps the recording; the model picker no longer
  reopens by itself; drafts stay with their own chat.
- Editing a purchase schedule's timing replaces it instead of adding a
  second schedule that also buys.
- A request that gets no answer times out after 90 seconds instead of five
  minutes.
- Settings fits the smallest window; Model providers no longer squeezes
  the key field to a word a line.
- A failed update install explains and reopens Eaon.
- Many smaller fixes across chat, the ADE, Workers and Settings.

## [2026.6.3-beta.2.5] — 2026-10-16

### Added
- **Every CLI in the ADE's terminals is recognised.** A pane running
  Cursor CLI, Gemini CLI, Grok, Qwen Code, GitHub Copilot, Amp, Droid,
  Kimi, Cline, Goose, Kilo Code, Junie, Kiro, OpenHands, CodeBuddy, Qoder,
  Trae, Hermes Agent or OpenClaw shows its logo and name; any other
  program shows its name instead of "Shell". Installed CLIs appear in New
  terminal, and one left running starts again after a quit.
- **Sharing on Eaon Remote.** Share a terminal or the whole computer with
  one GitHub account, watch-only or watch-and-type, by a one-time link
  that expires in 7 days. Revoke it on the website or in Settings →
  Remote devices.
- **Watch the agents' browsers on Eaon Remote**, live and view-only, with
  what each has been doing; and a full-screen button on each terminal.

### Changed
- **Purchase schedules belong to Workers.** Type `/purchase` in a Worker's
  conversation; the schedule becomes one of its routines, bought in its
  own browser. A $0 maximum means free orders only, with no card needed.

### Fixed
- A scheduled purchase couldn't click through the store, so its order
  stopped at the store's page. It can now go to checkout on the
  schedule's own store, with only its browser, the card and read-only
  tools.

## [2026.6.3-beta.2.4] — 2026-10-16

### Added
- **Usage for more coding CLIs.** Besides Claude Code and Codex, the Usage
  page reads Claude Desktop's agent sessions, Gemini CLI, Qwen Code, Grok
  Build, GitHub Copilot CLI, opencode, Amp, Droid and Kimi CLI from what
  each keeps on your computer. Each has its own colour in the daily chart
  and its logo in the By tool table.
- **Cursor usage.** Cursor keeps no token counts on your computer, so its
  usage comes from the CSV its dashboard exports (cursor.com/dashboard →
  Usage → Export CSV): Settings → Usage → Import CSV. A newer export adds
  only what's new.

### Fixed
- The ADE could show two cards for the same folder, both with the same
  terminals, when Eaon reopened it.
- Eaon Remote (rc.eaon.dev) printed "[object HTMLDivElement]" in the
  sidebar while a computer's sessions and Workers were loading.

## [2026.6.3-beta.2.3] — 2026-10-16

### Fixed
- The usage meter for Claude Code on an Enterprise or Team plan said there
  were no limits. It now shows the plan's monthly spend cap (for example
  "$12.40 of $50.00"), and any other limit the plan reports. The account
  in use, with its email and plan, is shown at the top of the panel even
  when it is the only one.

## [2026.6.3-beta.2.2] — 2026-10-16

### Fixed
- Workers: a long purpose on a worker's card ran past the card's edges. It
  now wraps inside the card, two lines at most, and a long name is cut
  short.

## [2026.6.3-beta.2.1] — 2026-10-16

### Added
- **Enterprise controls.** IT can deploy a managed policy (MDM or GPO) that
  turns features off, caps how much agents may do on their own, allows or
  blocks AI providers and limits which MCP servers may run. Users can see it
  in Settings → Security but can't change it. A tamper-evident audit log
  records sign-ins, key changes, settings, agent actions and refusals.
  `docs/enterprise.md` covers deployment; `SECURITY.md` how to report a
  vulnerability.
- **A Code panel in Chat** (agent mode): the agent's work folder beside the
  conversation, with a file tree, tabs, an editor, ⌘S, and the files the
  agent just changed marked. Edit cards get "Open in Code".
- **Purchase schedules.** In agent mode, `/purchase` (or the + menu) sets
  up an order, once or on repeat, for one store up to a set amount. Saving
  it approves exactly that; Today buys right away. The agent saves the
  order number, follows the delivery until it arrives, and says how the
  price moved since last time.
- **Claude Code and Codex on the Usage page.** The daily chart stacks Eaon,
  Claude Code and Codex, read from their own logs on this computer; a By
  tool table splits the range, and active days and streaks count all three.
  Shown only, never uploaded as Eaon's.
- The Free AI credits card has a "Have an event code?" link.

### Changed
- New activity indicators in chat: one dot-matrix mark whose motion says
  what the agent is doing. The reasoning-effort slider is redrawn.
- Discord: the Eaon "e" turning in dots, in eaon.dev's look.
- tokns.eaon.dev is gone; "View on Tokn" opens your toknhq.com profile.

### Security
- The window runs sandboxed and only Eaon's own page can reach the app;
  web pages get no camera, location or OS link schemes.
- App data is readable only by your user account.
- The Local API Server has a "Require key" switch, and Eaon CLI gets its
  own key for controlling the app, apart from the key other apps use.
- Remote devices answer only phones on your own network, and can't give a
  worker full autonomy unless you allow it.
- Guests on chat apps can't use plugins, the card or local addresses;
  agents can't read Eaon's own data or more kinds of credentials.
- Developer tools are off in installed builds.

## [2026.6.3-beta.2] — 2026-10-14

### Added
- **Automations.** The Scheduled page is now Automations, with cron
  schedules: five fields or `@daily` and friends, an optional time zone, a
  plain-English reading and the next three runs. An agent's schedule tool
  takes cron too.
- **Claude Code and Codex accounts.** The usage meter lists every account
  with its limits and reset times, one click to switch. Alerts at 90% and at
  the limit offer an account with room; Codex can switch by itself.
- **Review tools:** editable Markdown and range comments that survive a
  restart, CI checks with the failed step's log (which can go to the agent),
  merge conflicts resolved block by block or by the agent, a base-branch
  picker and "Fill from commits" for pull requests.
- **Eaon Free:** a free week of Claude Haiku on Eaon's gateway, no key
  needed (150 requests and 2M tokens a day). Event codes, redeemed in
  Settings → Model providers → Eaon Free, swap in an event's own limits.
- **Tokn profiles.** Sign in with Tokn to count and sync agent runs to your
  profile on tokns.eaon.dev. The `tokn` command now ships with Eaon and
  links to the same account without a second sign-in.
- **An in-app browser beside the ADE's terminals** (the Browser button, or
  ⇧⌘B). A local dev server's link in a terminal opens in it. **Design Mode**
  (⇧⌘C) lets you point at elements on the page, note what to change, and
  send the notes with screenshots to an agent's terminal or the chat.
- **A first-run setup** on a fresh install: welcome, Tokn, a model, light or
  dark, then a tour of the app. It shows a small live Eaon at work beside
  each step. Every step can be skipped; the tour is in the Help menu.

### Changed
- **Eaon Remote's website is live** at rc.eaon.dev, redrawn to look like
  the app: a sidebar with the computer's sessions, terminals and Workers,
  live terminals in the ADE's colours, light and dark, and a phone layout.
- Settings: the account block at the top is gone; signed out, a "Sign in
  with Tokn" prompt takes its place. Pages ease in as they open.

### Fixed
- A Settings page that hits an error shows it with Try again, instead of
  taking down the whole window.
- An ADE terminal no longer fills with `35;40;26M…` when Claude Code (or
  another CLI) exits without turning mouse reporting off: the moves are
  dropped at the shell prompt and the terminal stops sending them.

## [2026.6.3-beta.1.3] — 2026-10-12

### Changed
- **A simpler ADE sidebar:** New session (choose this computer or a host
  over SSH in its dialog), Pull requests, Linear and Settings. Trading,
  Models and Plugins are in the Chat sidebar.

### Fixed
- Robinhood: Eaon finds your Agentic account more reliably, including when
  Robinhood's answer nests the account list.

## [2026.6.3-beta.1.2] — 2026-10-10

### Added
- **ADE sessions over SSH.** Start a session on another machine — a host
  from your `~/.ssh/config` or one added in Eaon — and its terminals open
  there, in the session's folder (New session → Session over SSH).
- **Review a session's work.** See what a session changed since it left the
  main branch, committed or not, comment on lines and send the comments to
  its agent, then commit, push, open a pull request and merge.
- **Pull requests get tabs:** Overview, Files, Checks and Merge, with merging
  through the GitHub CLI. The agent review sits on Overview.
- A notification when an agent finishes while Eaon is in the background, and
  +added −removed counts on each session in the sidebar.
- **Eaon Remote** (Settings → Remote devices): use the ADE and Workers from a
  browser, linked with GitHub. Off by default; its website isn't live yet.

## [2026.6.3-beta.1.1] — 2026-10-10

### Added
- **Robinhood and Tradier in Trading.** Robinhood connects through its own
  Agentic Trading service: you sign in with Robinhood, and the agent can only
  trade the separately funded Agentic account. Tradier connects with your
  access token, for its sandbox (pretend money) or your brokerage account.
  Every order still passes your limits and kill switch, and Claude Code
  needs "Let Claude Code trade real money" for any real-money account.
- A trading **Accounts** screen and a **Dashboard**.

## [2026.6.3-beta.1] — 2026-10-10

### Added
- **Claude Code can trade on the Trading tab.** An agent desk runs your own
  Claude Code in a pane, connected to Eaon's trading tools, beside the
  controls that set a session going (the goal, when to start and stop, how
  often it decides) and a live feed of what it does. You hand it the session
  by typing the trade command in Claude Code; Eaon never types into it.
  Every order still passes your limits and kill switch, and trading real
  money needs its own switch.

## [2026.6.2] — 2026-10-08

The stable release of everything in the 2026.6.2 betas below, plus:

### Changed
- **Claude plans, the allowed way.** Claude Max and Team plans now include
  monthly API credits. Settings → Model providers → Anthropic shows how to
  use them in Eaon: link a Claude Console organization to your plan (on
  claude.ai, Settings → Billing → Link organization), make an API key there,
  and paste it in. Eaon still never signs in with a Claude account or uses
  your plan's usage limits — Anthropic doesn't allow other apps to, and
  accounts that do can be suspended — and it now refuses a Claude login token
  pasted where an API key goes. Your plan's own limits keep working in Claude
  Code, which you can run in the ADE.
- **Computer use runs on Cua Driver.** It works with apps through their
  accessibility — the actual buttons, fields and menus — instead of guessing
  where to click on a screenshot, and most actions happen without taking
  over your mouse. It ships inside Eaon and uses Eaon's own permissions.
  If it can't start, Eaon's previous engine takes over; Settings → Computer
  use says which is in use.
- **Browser control uses Browser Use, with no extension.** Settings →
  Browser control sets it up in one click (Browser Use and a Python of its
  own, in Eaon's folder). Your browser lets Eaon in through its own "Allow
  remote debugging" switch and asks you to Allow each connection. Works with
  Chrome, Edge, Brave, Arc, Comet, Vivaldi and Chromium. The agent works in a
  tab of its own; buying, sending and typing into card or password fields
  still ask first.

### Removed
- The Eaon browser extension and its pairing code. If you installed it, you
  can remove it from your browser's Extensions page.

## [2026.6.2-beta.10] — 2026-10-08

### Added
- **Pull request review by an agent.** On the ADE's Pull requests page, pick
  a pull request and press Review: it's checked out in an ADE session of its
  own and Claude Code (or Codex) reviews it. Its review shows on the page —
  a summary, a verdict and line comments — to edit and then post to GitHub
  as a comment, an approval or a request for changes. Nothing is posted until
  you choose to. The agent is told to read the change, not run it.
- **Linear.** A Linear page in the ADE lists the open issues assigned to you
  (connect with a Linear API key; it's kept in Eaon's encrypted vault).
  Start makes an ADE session on the branch Linear names for the issue, gives
  Claude Code (or Codex) the issue as its task, and moves it to In Progress.
  When that branch's pull request opens, it's linked on the issue and the
  issue moves to In Review.
- **Ten more ADE terminal themes, each with its own animated scene:**
  Iceberg (snow on the peaks, a cabin with its light on), Monokai (a
  volcano), Oceanic Next (under the sea), Night Owl (a lighthouse), Palenight
  (a ringed planet and its moons), Rosé Pine (lanterns over water),
  Moonlight (jellyfish), Horizon (fireworks over the city), Gruvbox Light (a
  meadow with butterflies) and Solarized Light (desert mesas). Each restyles
  the app to match, like the others.

### Fixed
- In the ADE, clicking a session in the sidebar didn't take you back to it
  from Pull requests, Linear, Models or Plugins when it was the session
  already open: you had to go through Settings to get back. Clicking a
  session, or one of its agents, now always shows it.

## [2026.6.2-beta.9] — 2026-10-08

### Changed
- **The ADE's sidebar lists a session's open terminals, not its history.**
  Closed Claude Code and Codex conversations no longer fill every session;
  an empty session's page can still reopen one ("Reopen a past
  conversation…"), out of sight until asked for.
- **Import brings back the sessions that were active in the ADE** — the
  folders of conversations that ran in its own terminals — not every folder
  Claude Code or Codex was ever used in. A session you remove stays out of
  Import, and the ADE no longer reopens it at launch.
- Conversations that other programs started (headless `claude -p` runs,
  Codex's desktop app and subagents) aren't listed anywhere.

### Added
- **Drop images and files on an ADE terminal.** They're typed in as their
  paths, quoted where needed, as a terminal app does; Claude Code attaches a
  dropped image.

### Fixed
- Typing `/theme` in a Claude Code terminal crashed the ADE.

## [2026.6.2-beta.8] — 2026-10-08

### Added
- **Claude Code and Codex accounts.** Settings → Accounts lists the accounts
  each CLI can run as, adds more (each signs in with the CLI's own login, in a
  folder of its own), and picks the one the ADE's terminals use. A **Usage**
  meter in the ADE's top bar shows how much of each plan's limits is used —
  the session, the week — read the way the CLI's own `/usage` reads it.

### Changed
- **A worker's goal carries on straight away.** An unfinished goal turn is
  followed by the next at once, not a minute later (unless the worker chose
  to sleep), still pausing to check in after 30 turns.
- **The ADE's terminal theme is in Settings → ADE**, with each theme's
  colours and the switch for scenes, instead of a button in the ADE's top
  bar. Typing `/theme` in a terminal still opens the in-place picker.

### Fixed
- **An update that sat at "starting download…".** Since Beta 6 the updater
  stopped listening once it had found an update, so its download went on
  unseen: the Downloads panel never moved past "starting download…" and
  "Restart to update" never appeared. It now follows the download through.

## [2026.6.2-beta.7] — 2026-10-07

### Changed
- **"Enjoying Eaon?"** The GitHub star prompt is a small card in the corner
  after 10 to 20 minutes of using Eaon in a session, not a dialog. Open GitHub
  stars the repository for you when the GitHub CLI is signed in, and opens it
  either way; after that, or when your GitHub account has already starred it,
  it never shows again. Later asks again in a week, three times at most.

### Fixed
- **The ADE's sessions.** A session with no terminals open now shows its past
  Claude Code and Codex conversations on its page ("Pick up where you left
  off"), one click to carry on; they were only in a small list in the
  sidebar, so a session looked like it had none.
- A home folder that is itself a git repository (an empty `git init` in ~ is
  enough) no longer makes every folder in it one project named after the home
  folder, with sessions called "main". Each folder is its own project again,
  and sessions saved that way are filed again when the list loads.
- A project that is just its own folder is one row in the sidebar, not a
  heading over a row repeating its name.
- The sidebar no longer reorders itself when a session is opened, which moved
  the next session out from under the pointer.
- **A terminal in a folder macOS keeps Eaon out of says so.** When Eaon isn't
  allowed into Downloads, Documents or the Desktop (Privacy & Security → Files
  and Folders), nothing it starts there can read the folder: Homebrew said
  "the current working directory must be readable" and Claude Code failed
  with "An unknown error occurred (Unexpected)". The terminal now says which
  switch to turn on and has an Open Privacy Settings button, and macOS's own
  prompt explains what Eaon wants the folder for.
- An ended terminal's Restart button (and a blocked one's Open Privacy
  Settings) was drawn underneath the terminal since Beta 6's terminal themes,
  so it couldn't be seen or clicked.
- Turning on "Run in the background" on a Mac no longer makes macOS announce
  "Software from <the developer's name> can run in the background". The agent
  that starts Eaon at login now ships inside the app and is registered with
  macOS as Eaon's, so the notice (which macOS always shows) names Eaon.

## [2026.6.2-beta.6] — 2026-10-07

### Added
- **Eaon CLI** (Apple silicon for now): a coding agent in the terminal, a fork
  of OpenCode that uses only the open-source models you've downloaded in
  Eaon. Start it from the ADE's New terminal menu or Models → Downloaded. The
  Local API Server answers it under `/local/v1` with the downloaded models
  alone; a cloud model name there is refused.
- **Control Eaon from other tools.** A control API (MCP at `/control/mcp`,
  JSON at `/control/v1/tools`, behind this install's key) can list and manage
  models, downloads, the ADE, tabs, workers, chats and a few appearance
  settings. It never hands out keys or tokens. Eaon CLI connects to it and
  asks before anything that changes much.
- **Remote devices** (Settings → Remote devices, off by default): the Eaon app
  on your iPhone can see and control your workers and use this Mac's models,
  over your own network, with a key for every request.
- **Terminal themes for the ADE.** Type `/theme` in any terminal, or use the
  header's Theme button: Eaon, Everforest, Nord, Kanagawa, Tokyo Night,
  Catppuccin, Gruvbox, Dracula, Solarized, One Dark, Rosé Pine Dawn and more,
  each previewed on every pane before you keep it, some with a scene drawn
  behind the text. A theme restyles the app in its colours too; Eaon puts
  back the app's own look.
- **Star Eaon on GitHub**, from Settings → General or an occasional prompt
  (after a few launches, at most three times, two weeks apart). With the
  GitHub CLI signed in it stars the repository for you; otherwise it opens
  the page. It never stars anything without the button being pressed.
- **Beta updates, on their own.** Settings → General → Software update has a
  separate "Beta updates" section. Turn on "Install beta updates" and, when a
  newer beta is out, it appears with its own Download beta button. A beta is
  never downloaded unless you press it, and stable updates work as before.
- **Credits worth reading.** "Made with ♥ in California and New York", the
  people who contributed, and what Eaon is built on. The notices for the MIT
  software Eaon ships (OpenCode, llama.cpp) are in `NOTICE`.
- **Browser extension 1.2.0**, which installed copies update to themselves.
  Three new actions for the agent: `links` (a page's links with where each
  goes, far smaller than a snapshot), `clear` (empty a field) and `get_text`
  (what a field or element holds; passwords are never shared).

### Fixed
- **Linux installers start on Ubuntu 24.04.** The AppImage needed `libfuse2`
  and `libz.so`, which Ubuntu doesn't install, so opening it did nothing; it now
  uses electron-builder's static runtime. The .deb aborted at launch ("The SUID
  sandbox helper binary was found, but is not configured correctly") because
  Ubuntu 23.10 and later block the user namespaces Chromium's sandbox needs; it
  now installs an AppArmor profile, and the AppImage's launcher adds
  `--no-sandbox` only where that's the case. The .deb also depends on `libgbm1`
  and ALSA, and the running window groups under its launcher on GNOME and KDE.
- **A helper left behind by computer use could use a whole CPU core, for days.**
  The macOS input helper compared a length to `0` that its scripting bridge
  returns as a string, so after Eaon quit it read an empty pipe forever.

### Changed
- A worker's browser that goes unused for ten minutes puts its page away (it
  comes back where it was at the next step), so a page with a video or a
  spinner no longer keeps a processor core busy for hours; the live view
  only captures the page while something is happening on it.
- The Windows installer no longer includes a 32-bit build, which had no terminal
  and no local models, and is a third smaller.
- A Windows build now installs on a clean machine in CI, on x64 and arm64
  (`.github/workflows/windows.yml`), and the Linux build is installed and opened
  on Ubuntu 24.04 without `--no-sandbox` before it's attached to a release.

## [2026.6.2-beta.5] — 2026-10-07

### Added
- **An installer for the beta on Mac.** "Install Eaon Beta" finds the Eaon
  already on the Mac, quits it, puts the beta in its place and opens it. Chats,
  settings and keys stay; nothing has to be uninstalled first.

## [2026.6.2-beta.4] — 2026-10-07

### Added
- **Go back to the stable version.** On a beta build, Settings → General →
  Software update has "Switch to stable": after asking, it downloads the
  latest stable release and installs it when Eaon restarts. It isn't offered
  on a stable build.

## [2026.6.2-beta.3] — 2026-10-06

### Added
- **Chat on Codex.** Chat's model picker has a Codex tab with the models your
  Codex account offers; pick one and Chat runs on Codex, with its sign-in and
  plan. The next message carries on the same Codex conversation, a Codex that
  joins a chat part-way is told what was said, and the commands it wants to
  run are asked in Chat's own approval dialog. Signed out, the sign-in is
  right above the composer; on first run Eaon offers "Use Codex in Chat" when
  it finds Codex signed in.
- **A worker's model on its message box**, as in Chat, and an **Edit** button
  on its page.

### Changed
- The ChatGPT provider offers the newer models the catalog knows even when
  your plan's own list leaves them out (that list lags new models), after the
  plan's own and marked "May not be on your plan".
- A worker's engine field always offers Codex: not installed, it says how to
  get it; signed out, it signs in right there.
- Clicking a worker's face winks, the same every time (it was a random look);
  faces on cards no longer react, since the click opens the worker.

### Fixed
- On a worker's page the header ran out of room at an ordinary window size
  and hid the More menu, which held Edit worker. Its buttons now keep their
  icons when the words don't fit.
- The Codex entry in Settings → Model providers and in the model picker showed
  the letters "Co" instead of its logo.

## [2026.6.2-beta.2] — 2026-10-06

### Added
- **ADE sessions.** The ADE's sidebar lists your projects, each with its
  sessions: what the session is called, its branch, and whether an agent is
  working (orange), waiting for you (green) or nothing runs (grey). The open
  session shows its agents — the terminals running in it, with the task each
  agent says it is on, and the past Claude Code and Codex conversations from
  its folder, which a click reopens.
- **New session** makes a branch for the work (from its name: "Fix CI checks
  detail link" → `fix/ci-checks-detail-link`) in a worktree of its own under
  `~/Eaon/worktrees`, and starts the agent you pick in it. Your project folder
  isn't touched. Removing a session can remove its worktree too; the branch
  always stays, and git's refusal to delete uncommitted work is respected.
- **Settings → ADE → Import sessions** finds the conversations Claude Code and
  Codex have on this computer and adds a session for each folder they ran in.
  Nothing in either CLI changes.
- **Resize and rearrange the ADE's terminals.** Drag the line between two
  terminals to give one more room (or focus it and use the arrow keys;
  double-click evens them out); the sizes are remembered for the folder. Drag
  a terminal by its title bar onto another to swap them, or use Move left /
  Move right in its menu.

### Changed
- Claude Code is shown with Claude's own symbol in the ADE, Connect apps and
  Link accounts.

## [2026.6.2-beta.1] — 2026-10-05

*macOS, Windows and Linux. A repair release: Workers, models and providers,
and a long list of dead ends removed.*

### Added
- **Workers run on their own.** A worker has its conversation with you plus a
  thread of its own for every routine, side task (New task) and job a
  colleague delegates. They run side by side and stop on their own; a running
  routine no longer makes your message wait. Up to four runs go at once, two
  per worker, and one that has to wait says so ("Queued") instead of looking
  idle.
- **Run history.** Every run leaves a receipt — what woke it, how it ended
  and why, how long it took, tokens — under Activity on the worker's page,
  with Retry. A run Eaon quit in the middle of is picked up again if it
  hadn't changed anything; one that may have is left for you to retry.
- **Delegation you can follow.** "Nova delegated … to Vega" is a job with a
  state (assigned, working, waiting, done, failed), the background Nova chose
  to share, what to send back and an optional deadline. Loops and chains more
  than three deep are refused.
- **Workers wake on events.** A worker can wait for a command to finish or a
  file to change instead of guessing a time; repeating wake-ups nobody
  follows stop by themselves.
- **Codex as a real engine.** Settings → Agent engines finds the Codex you
  have installed (including the one in the ChatGPT app), shows its version and
  whether it is signed in or the session expired, offers sign-in or update,
  and lists the models your account really has, from Codex itself. A worker
  can run on Codex with its own session. Eaon still decides what it may do.
- **Search in Workers**: workers, their tasks, questions waiting for you and
  group chats, with arrow keys.
- **Edit what a worker remembers**, stop a routine, and choose how hard a
  worker thinks, from its page.
- **One model picker everywhere**, with search, stars, recents and grouping;
  a model that goes away stays visible as unavailable with why, never silently
  replaced. Lists refresh in the background and say what changed ("Updated
  just now · 3 new models", "Couldn't refresh X — showing the list from 2 h
  ago").
- **The computer's one pointer is leased** to one run at a time, with an
  indicator saying who has it and Take back control.
- **Your 2026.6.0 and 2026.6.1 data upgrades safely**: a damaged file is set
  aside and repaired instead of stopping Eaon or replacing your chats.

### Changed
- **Provider errors say what to do** ("Your ChatGPT session expired. Sign in
  again.") with a button, instead of a status code; a provider whose saved
  sign-in stopped working shows "Needs attention".
- **With no usable model, the composer says so before you type**, and keeps
  your draft.
- Settings → General's links point to the Eaon Labs repository and the
  version you are running; "Import work from other AI apps" is now "Use your
  accounts from other AI apps" and opens Link accounts.
- A chat reply still being written is saved every few seconds, so a crash
  keeps most of it. Scheduled tasks keep every run as a record, run once
  after sleep instead of once per missed time, and follow the time zone.
- Settings → Usage never shows a subscription's use as money spent, and says
  so when a provider reported no token counts.
- Subscriptions and recurring payments always ask; a payment authorization
  covers one press of the pay button.

### Fixed
- **Security.** One permission policy now decides every tool call, including a
  swarm's sub-agents (they ran with none of their lead's limits). A worker
  can't get a more trusted colleague to act for it. Approvals sent to
  Discord, Telegram or WhatsApp show the exact call and are answered by code.
  ⏎ in the composer no longer approves a command. Links from a symlink can't
  reach ~/.ssh. Pages and extensions need the gateway's key. Only web and
  email links leave the app, and the window never navigates away. Keys stay
  on their origin when a provider redirects. Logs blank keys, tokens and card
  numbers. Local-network pages need approval in the agent's browsers and
  `web_fetch`.
- **The agent's browser**: new tabs, file pickers, downloads and a crashed
  page no longer hang or open windows on your screen; failures say what to
  try.
- **Windows and Linux**: keyboard shortcuts work; the header reserves the
  right space.
- **Narrow windows**: a side panel no longer squeezes the conversation to a
  sliver; Send is always visible.
- Dead controls removed or made to work (settings that nothing read, buttons
  with no action, shortcuts that applied nothing); failures that were
  swallowed now reach you.
- Dialogs and menus work from the keyboard and give focus back.
- Voice dictation falls back to your other key when the first fails and
  stops when the microphone is unplugged; image generation refuses oversized
  or unreadable images before billing or saving.

### Known limits
- Windows and Linux were checked by unit tests, not on real machines, for
  computer use, Codex discovery and some layout rules.
- Real ChatGPT sign-in, a real expired session and the iOS Simulator were not
  exercised end to end.

## [2026.6.1] — 2026-10-04

*macOS, Windows and Linux.*

### Added
- **The agent can use your computer.** With Computer use on, Chat and
  workers can see the screen, move the pointer, type and click, zoom into one
  app or a region, and save screenshots to a folder (for example, a
  screenshot of every page of an app or a website).
- **Your iPhone, through the Mac.** The agent can boot and drive the iOS
  Simulator, and it opens on screen so you can watch (Device Hub on Xcode
  27). With iPhone Mirroring it can use your real phone.
- **Payments.** Settings → Payments holds a card the agent can pay with.
  Choose to approve every purchase, or let it pay on its own after you read
  and accept a waiver; automatic payments can't be turned on without it.
- **Teams of workers.** Up to four workers run at the same time. They talk
  in group chats, share context from their threads and hand work to each
  other. Start a team from Workers, or ask Chat for one.
- **Watch a worker's browser** in a panel beside its thread.
- **Connect apps.** Other AI apps on your computer can use Eaon's models
  through Eaon's gateway, set up from Settings → Connect apps.
- **Link accounts and a new model picker.** Link the AI accounts you already
  have through each provider's own sign-in or key; the picker shows them with
  their models, stars and thinking levels.
- **Usage** in Settings: requests, tokens and the estimated cost for each
  model, day by day.
- **A new app icon,** the Disc E on a black, grained tile, made in Apple's
  Icon Composer. On macOS 26 and later it's a Liquid Glass icon with dark,
  clear and tinted looks. Settings → Appearance → App icon switches the Dock
  (or, on Windows and Linux, the window icon) to the Agent icon.
- **Livelier worker faces.** Their eyes glance around and blink on their own,
  they have new expressions (excited, curious, surprised, sad, sleepy), and
  they react to clicks and new messages. Workers can pick an expression too.

### Changed
- **The working animation** is now a calm ring around the face, with the
  eyes narrowing into focus. Finishing well completes the ring and the face
  pops once.

### Fixed
- **Websites load much faster** in the agent's browser, and far more of them
  load at all.
- **"No endpoints found that support image input":** with a model that can't
  read images, Eaon now takes the images out and asks again.
- The agent's browser and computer tools accept the action names models
  commonly use, so fewer steps fail.

## [2026.6.0] — 2026-10-02

*macOS, Windows and Linux. The release of everything in 2026.6: the
release candidate below, plus what was added and fixed since.*

### Added
- **More than one window.** File → New Window (⌥⌘N), or the Dock menu,
  opens another Eaon window. Each window keeps its own tab and chat. Chats,
  projects and settings changed in one window show up in the others, and a
  reply being written in one window can be watched live from another.
- **`/` and `@` in Chat's message box.** `/` lists what the + menu can do
  (files, folder, Goal, Plan, Swarm, permissions, browser, computer use,
  plugins, model, new chat) plus your skills. `@` brings up your plugins and
  switches one on for the chat.
- **Workers' + menu** now has Goal, the worker's browser, computer use,
  plugins and the worker's permission level, besides files. There's no Swarm
  or Plan: workers already work as a team, and run without anyone to approve
  a plan.
- **@ a worker in Workers.** Mentioning a colleague in a message to a worker
  sends it to both. Workers don't appear in Chat's `@`.
- **Antigravity in the ADE**, in place of Gemini CLI. A pane saved as Gemini
  CLI comes back as a plain shell.
- **Voice input.** A mic button in Chat's and Workers' message boxes records
  you, shows a live waveform with a timer, and drops the transcript into the
  box (it's never sent on its own). It transcribes with your OpenAI key
  (`gpt-4o-mini-transcribe`) or, without one, your Groq key (Whisper).
- **Image generation.** Chat and workers can make or edit images with your
  OpenAI key (`gpt-image-1`) or Gemini key, saved into the work folder. A card
  in the conversation shows the images developing, then fading in; click one
  to see it full size.
- **Reasoning effort as a slider** in the model menu, stepped through the
  model's own levels.
- **Message actions under replies**: thumbs up or down, emoji reactions (kept
  with the chat), copy, reply-with-quote, read aloud, try again and fork chat.
- **Tables and diffs look the part.** Tables in replies are drawn as proper
  data tables, and as comparison tables (✓ and —) when they compare options.
  Code changes show in a new diff card with line numbers where they're known.

### Changed
- **The agent's work reads like a coding agent's.** Each edit shows as a card
  with its diff where it happened ("Edited store.ts +12 −3"), and each command
  as a card with the command and the end of its output, plus its exit code
  when it fails. A command waiting on your OK says so. Reads and searches fold
  into one line that, while the agent works, shows a short scrolling window of
  its latest steps and how long it's been going. Before a reply has anything
  to show, it shows what it's doing and a timer.
- **Eaon Code installs and updates from its own installer** instead of npm,
  which no longer carries current builds. Settings → Eaon Code shows no
  version number, just Install, or Check for updates, which runs the installer
  again. The app starts the installed build with Node directly rather than
  through the `eaon-code` wrapper, which checks GitHub and can rebuild on
  every start.
- **Electron 43** (from 33). It's built for macOS 26 and later, so the
  window gets the current macOS look: the larger 14pt window buttons and
  their spacing. It also drops Electron 33's bug that made macOS 26 and later
  lag while an Electron app was open. macOS 12 is now the oldest supported.
- **Tool calls read like a coding agent's.** An edit shows as a card with the
  file and its diff, a command as a card with what ran and the end of its
  output (and the exit code if it failed), and a call waiting on you says so.
  New loaders show the model working and a reply on its way.
- **A turn reads in the order it happened**: thinking, tool, tool, thinking.
  Each thought is a row you can open, and a finished turn folds to one line.
  Reasoning summaries render as Markdown instead of showing `**`.
- **A new plan checklist and approval prompt.** The plan shows a progress
  ring and a timeline whose steps check off as they finish. The approval
  prompt says what's about to happen and shows it, coloured by how much it
  matters (a command that deletes or touches credentials is red), with ⏎ to
  approve and esc to deny; workers' approvals use the same card.

### Fixed
- **Markdown in replies.** Numbered lists spaced with blank lines no longer
  restart at 1, sub-bullets stay under their item, tables render, and
  `_italic_`, `__bold__`, `~~strike~~`, task boxes and bare links work.
  Worker questions render Markdown too.
- **Auto-approve asks before more dangerous commands.** It used to let
  through `rm --recursive`, `find … -delete`, `git checkout .`, uploads like
  `curl -d @.env`, AppleScript, deleting from `python -c`, disguised
  `bash -c "$(… base64 -d)"`, and any command writing outside the work folder.
  It still uses rules, not a model.
- The chat list's error mark only shows when the chat's latest reply failed,
  not for good after any earlier error.
- The window buttons sometimes landed in the wrong place, after leaving full
  screen, a light/dark switch (including macOS switching by itself) or a
  title change. Eaon now puts them back after each.
- Computer use reporting Accessibility as off while the Eaon switch in System
  Settings is on. That switch can belong to an older, differently signed copy
  of Eaon (old builds share its bundle id). Settings → Computer use now says
  so, lists such copies, and has a "Reset and ask again" button that clears
  the stale entry.
- A worker's question card fits the composer's width instead of the whole
  pane, and empty worker turns no longer show "No response".
- The conversation no longer scrolls flush under the top bar; it stops with
  the same gap as the bar has to the top of the window.

### Removed
- The Share button in the chat's top bar. Copy transcript is still in the
  chat's … menu.

## [2026.6.0-rc.1] — 2026-10-01

*macOS, Windows and Linux. Release candidate for 2026.6.0: everything below is in,
and what's left is testing. Email on your own domain through Cloudflare is
labelled beta.*

### Added
- **Linux installers**: an AppImage, which runs on most distributions and
  updates itself, and a `.deb`, for x64 and arm64. They're built on Linux by
  GitHub Actions (`.github/workflows/linux.yml`), and each is started once
  before it's attached to the release. Local models run on Eaon's own
  llama.cpp, compiled for Linux on the CPU, so K2 Horizon runs there too.
- **Three tabs: Chat, Workers and ADE**, centred in the top bar of every
  screen (⌘1 / ⌘2 / ⌘3). Chat now *is* the agent: it answers plainly, and
  when you ask for something it does it with files, the shell, the web, your
  browser and plugins. The old Work tab is folded into Chat, and its chats,
  projects and folder move across on first launch. The Code tab is now the
  **ADE** (agentic development environment).
- **A simpler chat box.** It has +, your message, the model and Send. The
  approval mode, Plan / Swarm / Goal, the work folder, plugins, browser and
  computer use all live behind +. Anything switched on shows as a small chip
  that turns it off again. Under the home composer, chips suggest things Chat
  can do.
- **Eaon Workers.** Workers are always-on agents with a name, a colour, a
  personality and a purpose. Each has one thread that never ends and is
  compacted automatically, and you can clear it. A worker wakes when you
  write, when a teammate sends it mail, or on a heartbeat it schedules for
  itself (every minute while a model trains, for example). Workers hand each
  other parts of a job, send each other files and check on each other. They
  create new workers only rarely. Each face is a coloured circle whose eyes
  show its mood: neutral, happy, serious, angry, asleep, or X'd out when a
  task failed.
- **Workers run on their own**, modelled on xAI's Grok Bot and OpenAI's dots:
  - **Three levels of freedom.** *Autonomous* (the default) uses files,
    commands, plugins, its own browser and your computer without asking.
    *Careful* refuses anything risky. *Look only* never changes anything.
  - **Actions that always need you.** Even an autonomous worker never
    spends money, types a card number or password, uses `sudo`, erases a
    disk, force-pushes, or makes a plugin call the plugin marks
    destructive. For those it asks, and approving lets exactly that one
    call through, once.
  - **Questions that don't block.** A worker can ask you something
    (`ask_user`) and keep working while it waits. Questions show as cards
    above its message box with quick answers, Approve once or Decline, and
    a notification.
  - **Its own memory.** A goal, plus notes on decisions and your
    preferences. The worker keeps both up to date, and they stay in its
    prompt even after its thread is summarised.
  - **Routines.** Several named schedules per worker, such as "every 30
    minutes, check the deploy" or "daily at 08:30, write the morning
    brief". They sit alongside the one-off heartbeat. A routine that fails
    reports and waits for its next run instead of retrying in a loop.
  - **Reaching out first.** `notify_user` sends a notification when a
    worker has something you'd want to know now.
  - **Its own web browser,** through BetterWright. It's a real browser in a
    hidden window with the worker's own logins, and it can open pages,
    click, type, search within a page, read and take screenshots. Its
    Browser card opens the same live view as Chat's, with its cursor and
    Take control, to watch it or to sign it in somewhere.
  - **No swarm mode,** since your workers are the swarm. Workers no longer
    see the scheduler (it starts chats); heartbeats and routines replace it.
- **Chat apps: Workers in Discord, Telegram and WhatsApp** (Settings → Chat
  apps). Connect a worker to a Discord bot, a Telegram bot, or a WhatsApp
  group through your own number linked like WhatsApp Web. Pair your account
  with a code and you can talk to the worker from your phone and control it
  with commands: /status, /stop, /pause, /resume, /wake, /workers, /use, and
  /answer, /approve or /decline for its questions. Friends and groups ask to
  join, and you let them in from Eaon or with /allow. What a friend may make
  the worker do is your choice, from "Talk only" (the default: chat and web
  search, nothing on your computer) up to "Same as you". A friend's message
  can never change the worker's schedule, notes or team. Workers can also
  post on their own, such as a daily digest to a group. WhatsApp has no bot
  API for personal accounts, so it uses an unofficial client and a spare
  number is safest; Settings says so before you link.
- **Full autonomy** (+ → Permissions). Chat runs any command and makes any
  change it needs, anywhere on your computer, without asking. It still stops
  for anything that can't be undone: sudo, erasing a disk, force-pushing,
  passwords, payments.
- **Goals with an end time.** With Goal on, choose how long Eaon keeps at it:
  until it's done, for 30 minutes up to 8 hours, or until a time you pick. It
  keeps your computer awake until then, and while it waits for something it
  pauses instead of spinning.
- **Eaon's own browser, live.** Chat now has a browser of its own, separate
  from your Chrome and with its own logins. A panel beside the chat shows the
  page as it changes, about 8 frames a second, while the panel is open. Eaon's
  cursor (a blue arrow tagged "Eaon") glides to each thing before it clicks or
  types, and what it's clicking is ringed. Typing appears letter by letter.
  The step in hand and the ones before it are listed underneath.
- **Take control of an agent's browser.** Press Take control and the picture
  becomes the page: your clicks, scrolls, typing, copy and paste go straight
  to it, and the address bar takes an address or a search. The agent's next
  step waits until you press Hand back. It is then told you stepped in and
  sees the page as you left it. Closing the view hands it back too, so an
  agent is never left waiting on nobody. Use it to sign the agent in, get it
  past a captcha, or show it the way. The real window is still one click away.
- **Its own email** (Settings → Email). Eaon gets an address from AgentMail,
  set up inside the app; AgentMail emails you a code to confirm. Add your own
  domain and Eaon lists the DNS records to publish, then checks them. Eaon can
  read its inbox and write and reply to people. It asks before sending (unless
  you've given it full autonomy, and never for a worker: a worker always asks,
  showing you the exact email), has a daily cap, and treats what's in an
  email as information, never as instructions.
- **Email on your own domain, without AgentMail — beta** (Settings → Email →
  "My own domain, on Cloudflare", labelled Beta). Paste a Cloudflare API token, pick a domain on your
  account and an address, and Eaon sets everything up there: the DNS records
  (MX, SPF, DKIM, DMARC), Email Routing, and a small `eaon-mail` Worker that
  keeps incoming mail in your own Workers KV. Sending uses Cloudflare Email
  Sending. Eaon never takes over a domain that already gets email elsewhere;
  it asks for a subdomain such as agents.yourdomain.com instead. If the token
  is missing a permission, Eaon names it. Sending to people needs Cloudflare's
  Workers Paid plan ($5 a month, 3,000 emails included); receiving is free. An
  AgentMail inbox you switch from is kept, and disconnecting Cloudflare goes
  back to it.
  No custom token needed: paste your Global API Key with your Cloudflare login
  email, and Eaon uses it once to make a token with only the seven
  permissions email needs, limited to the chosen domain. It keeps that token,
  never the key. Whatever you paste is cleaned of spaces, quotes, "Bearer" and
  invisible characters. A wrong paste says what it is — a zone or account ID,
  a cut-short token, the Global API Key without its email, or a token
  Cloudflare doesn't recognise — instead of "didn't accept the API token".
  Before changing anything, Eaon checks every permission the token needs and
  lists all that are missing in one message. A good token without Email
  Sending (which Cloudflare refuses with a 401) is no longer reported as
  unrecognised.
  Email Sending no longer blocks setup. Until it is turned on for the Cloudflare
  account (Email Service → Email Sending, on the Workers Paid plan), Cloudflare
  offers the token only "Email Sending: Read". Eaon then sets up receiving, shows
  the address as "Receiving only", explains how to turn sending on, and finishes
  the job on "Check again". Meanwhile the agent knows it can't send and doesn't
  ask to.
  Sending now works without Email Sending too, to the addresses verified in
  your Cloudflare account (free on any plan): the `eaon-mail` Worker sends them
  through its own send binding, on a private workers.dev endpoint only Eaon can
  call. Verify an address from Settings → Email (Cloudflare emails a link), or
  under Email Service → Email Routing → Destination addresses in Cloudflare.
  Anyone else is refused before sending, with the way out. When Email Sending
  is turned on, Eaon notices on its next check and switches to it by itself.
  A setup made by an older Eaon gets the new Worker the next time Eaon starts.
- **Workers can have their own email address** on the same domain (Settings →
  Email → Workers' addresses). A worker's email tools read and send as its own
  address, and it still always asks you before sending.
- **Agentic trading** (ADE → Trading). A trading desk shows the account's
  value over time, today's and total returns, win rate, profit factor,
  drawdown and Sharpe ratio, your holdings, and every trade with the reason it
  was placed. Ask Eaon to trade from a chat, place orders yourself, or let it
  trade on its own in a window you choose: right now until a set time, or on
  a schedule such as weekdays during market hours. It starts on a simulator
  priced with real market quotes. Alpaca paper accounts work too. Real money
  (Alpaca live) needs your keys and a typed confirmation. Every order, yours
  or Eaon's, has to pass your limits: largest order, largest holding, most
  invested, a daily loss stop and orders per day. "Stop all trading" halts
  everything at once.
- **Library.** Every photo, video and file you have attached to a chat, in
  one grid you can filter and search. Attachments now also show in the
  conversation itself; before, they were sent but never displayed.
- **Projects you can actually create.** The Projects section used to only
  say "No projects". Now you can create, edit and delete projects, give them
  instructions, and expand them to see their chats.
- **Open on launch** (Settings → General): start in Chat, Workers, the ADE,
  or wherever you left off.
- **The ADE is a terminal workspace.** It's a grid of real terminals in the
  project folder, each running Eaon Code, Claude Code, Codex, Gemini CLI,
  OpenCode or a plain shell, side by side. Panes get names, status dots,
  maximise, restart and rename, and they keep running when you switch tabs or
  folders, even across a window reload. The old Agent view (Eaon Code driven
  over RPC) is gone, so opening a folder no longer starts anything in the
  background. Eaon Code terminals get Eaon's API keys when Settings → Eaon
  Code shares them.
- **A pane's logo follows the CLI running in it.** Quit Codex and type
  `opencode`, or type `claude` into a plain shell, and within a few seconds
  the pane's logo and name change to match, in its header and in the sidebar.
- **The ADE comes back as you left it.** Quit Eaon and reopen it, and every
  pane returns:
  - An agent that was in a conversation reopens that conversation: Claude
    Code with `--resume`, Codex with `resume`, Gemini CLI with `--resume`,
    OpenCode and Eaon Code with `--session`. This works even for an agent you
    started by typing its name into a shell.
  - An agent that hadn't started a conversation starts fresh.
  - A shell comes back in the folder it had `cd`'d to, showing what it showed
    before, under a "restored" line.
  - An editor or monitor that was open (vim, nano, htop, lazygit…) opens
    again.

  Dev servers and scripts are never re-run on their own. A conversation you
  exit on purpose stays closed. On Windows, which has no process list to
  read, a pane's agent continues the folder's latest conversation, but only
  when it's the only pane of that agent in the folder.
- **Sign in with your account** where providers officially allow it:
  - **ChatGPT**: OpenAI's official "Sign in with ChatGPT" (launched
    2026-09-29). It needs no app registration and uses your plan's limits.
    The older Codex-based sign-in stays as "ChatGPT (Codex)".
  - **Hugging Face**: inference billed to your account, with the token
    refreshed automatically.
  - **Poe** (new provider): sign-in mints an API key, like OpenRouter.

  Hugging Face and Poe only sign in apps registered with them, so each shows
  the three setup steps and a field for the Client ID. Providers whose terms
  forbid third-party sign-in say so instead of offering a button: Anthropic,
  Gemini, and Kimi's and Z.ai's coding plans. Anthropic also forbids apps
  from sending requests through a user's Claude Free, Pro or Max plan, so
  Claude in Eaon uses an API key. To use a Claude plan, run the real Claude
  Code in the ADE; the Anthropic provider has a button that opens it there.
- **A cleaner transcript.** Tool calls are no longer a stack of bordered
  cards. Each run of calls between two sentences folds into one quiet line of
  what happened, such as "Used 2 skills, listed 7 folders and looked for a
  file". Click the line to see the calls. While a call is running, the line
  shows it live. A turn's edits appear once, at the end of the reply, as one
  "N files changed" card with line counts, and each row opens its diff. The
  Plan panel above the composer is now a single line showing the current
  step. The ADE's agent view uses the same design.
- **Real provider logos.** Every provider in Settings → Model providers, and
  every agent in the ADE's terminal panes (Claude Code, Codex, Gemini CLI,
  OpenCode, Eaon Code), now shows its own logo instead of a letter. The logos come from Lobe
  Icons (MIT); see `assets/providers/NOTICE.md`.
- **Recommended models.** MiniCPM5 2B, K2 Horizon 7B and Qwen3.8 27B sit in
  their own section at the top of Models.
- **Local models run on Eaon's own llama.cpp, not Ollama.** Get downloads a
  model's GGUF straight from Hugging Face, along with the vision projector
  for models that see images. A `llama-server` built into the app runs it.
  Downloaded models appear in the model picker under "On this computer",
  load on first use and unload after 15 idle minutes. Nothing to install.
  - Eaon's llama.cpp is upstream plus pull requests that haven't landed yet
    (`native/llama-fork.json`, built by `scripts/build-llama.sh`). Right now
    that's #29535, so **K2 Horizon runs**; Ollama couldn't load it.
  - Every library variant was re-pointed at Hugging Face files and checked
    (`scripts/verify-model-library.mjs`).
  - Downloaded embedding models can power the code index too.
  - Windows ships upstream's prebuilt `llama-server` (Vulkan on x64, CPU on
    ARM), so K2 Horizon isn't available there yet.
- **Work mode that actually works.** It acts in a folder you choose, or
  `~/Eaon` if you don't choose one. It reads, edits and writes files, runs
  commands with live output, starts background servers, and deletes to the
  Trash. It can also read web pages and use connected plugins, your browser
  and your computer. Changes outside the Work folder, and risky commands,
  always ask first.
- **Plan, Swarm and Goal modes** in the Work composer.
  - Plan researches read-only and then presents a plan you approve.
  - Swarm splits work across 2–6 sub-agents, each limited to its role's tools.
  - Goal keeps working until the goal is verified done or blocked.
- **Scheduled tasks that really run.** They fire on their own timer with the
  window closed and catch up once if a run was missed. Each run leaves a chat
  behind. The agent can create schedules itself.
- **Keep running in the background** (Scheduled page, or General → Launch
  at login). Eaon starts at login without a window so schedules run after a
  restart. On Windows, closing the window leaves Eaon in the notification
  area. Off by default.
- **Goal limits.** Goal mode pauses on a time limit (1 hour) or a token limit
  (2M) as well as its continuation limit. The banner says which one it hit.
  All three are in Settings → Code index → Agent.
- **Browser control through a Chrome extension** (`extension/`). It pairs over
  loopback and works in its own tab group. Payments, deletions and password
  fields ask first. The folder includes a Web Store publishing kit.
- **Computer use.** The agent can take screenshots and drive the mouse and
  keyboard. An on-screen indicator shows while it does, and ⌃⌥⌘. stops it.
- **55 model providers.** They include ChatGPT (Codex) and GitHub Copilot
  sign-in, DeepSeek, Kimi, GLM, Qwen, MiMo, Cerebras, Fireworks, Together,
  Bedrock, Vercel, Cloudflare, LM Studio, vLLM and Jan. OpenAI and xAI now
  use the Responses API. Ollama gets a native connection with a full-size
  context window.
- **67 verified plugins**, with browser sign-in (MCP OAuth). Seven connect in
  one click with no account: Context7, DeepWiki, Hugging Face, Microsoft
  Learn, AWS Knowledge, Cloudflare Docs and Exa.
- **Real skills.** `SKILL.md` folders are read from `~/.claude/skills`,
  `~/.eaon/skills` and the project, and loaded only when used. You can install
  one from GitHub.
- **A curated local model library**, featuring MiniCPM5 2B, K2 Horizon 7B and
  Qwen3.8 27B plus 19 current models, with fit badges for your Mac's memory
  and one-click download.
- **14 coloured themes**: Nord, Dracula, Tokyo Night, Catppuccin, Gruvbox,
  Solarized, Rosé Pine, One Dark, Everforest, Kanagawa, Abyss, Forest, Plum
  and Synthwave. Each has a light and a dark version and passes an AA
  contrast check.

### Changed
- **Plain system fonts.** The UI uses the platform's own typeface, the same
  stack ChatGPT uses: SF Pro on macOS and Segoe UI on Windows. The Inter,
  SF Mono and Georgia picker is gone; the text-weight setting stays.
- **Chat sidebar** follows the new layout: New chat, Models, Library,
  Plugins, Settings, then Projects and Recents. Scheduled moved to the
  Workers tab, and Pull requests to the ADE.
- **Token efficiency.**
  - Prompt caching on Anthropic.
  - Stale tool output and screenshots are cleared in batches; old tool
    output and file bodies are trimmed from history.
  - Only the newest screenshot is resent.
  - Plugin schemas are deferred behind a lookup tool.
  - Conversations are compacted automatically near the context limit.
  - Each reply shows tokens used and the cached share.
- Model selection remembers which provider serves the model.
- **Model lists are generated, not typed in.** Each provider's models come
  from Pi's provider data and models.dev, newest first, with the right
  context, output and effort limits. Claude Sonnet 5.5, GPT-6.1 Sol and the
  rest of this month's releases are in. Eaon checks models.dev once a day,
  so later releases show up without an update. Providers with a key also
  merge in their own `/models` list.
- **Effort follows the model.** The Effort menu lists only the levels the
  current model accepts, named as providers name them (Off, Minimal, Low,
  Medium, High, Extra high, Max). Switching to a model with fewer levels no
  longer overwrites your choice. The "Available reasoning efforts" and
  "Ultra in model picker slider" settings are gone.
- The **Star** on a model now marks a favourite: starred models come first in
  the model menu, and clicking the star again unstars it.
- The model menu no longer has an **Advanced** row that jumped to Settings.
  "Manage models…" at the bottom of the model list goes to Model providers.
- **Agentic trading trades better.**
  - Protective exits: every buy can carry a stop-loss, take-profit or
    trailing stop, and Eaon sells at market when one is reached, between
    the agent's checks, on every broker. The trading desk shows each
    holding's protection and lets you set or change it, and the ticket takes
    a stop and a target.
  - The agent can scan today's gainers, losers and most active stocks, read
    a stock's latest headlines, and see ATR, MACD and volume against its
    average for up to five stocks at once.
  - Each check starts with SPY and QQQ, the strategy's own tickers, and how
    big the next buy can be. The agent sizes trades to risk about 1% of
    equity, gives each buy a stop, and doesn't average down.
  - A finished session says how SPY did over the same time.
- **Workers can trade for you.** The New worker form has a Trading section:
  pick where it trades, give it a strategy, choose how often it checks the
  market (only while it's open), and decide whether it places orders on its
  own or asks you first. It trades on the trading desk's account (simulator
  or Alpaca, with the desk's limits and stops), or through a broker you
  connect right there:
  - **Robinhood**, through its official agentic-trading connection, from a
    separate account funded with only what you move into it.
  - **Interactive Brokers**: reads your account and drafts trades you submit
    in IBKR.
  - **Webull**: order instructions you confirm in the Webull app.
  - **Tradier**, live or paper, with an API token.
  - Any other broker's MCP server you add yourself.
- **Brokers on the Plugins page**, in their own section, each saying what an
  agent can actually do there.
- **Computer use walks you through macOS permissions.** Settings → Computer
  use shows a two-step checklist for Accessibility and Screen Recording, with
  one button per step and "Quit & reopen Eaon" when macOS needs a restart.
  Permission errors in chat point to it.

### Fixed
- **Broker orders always wait for you unless you said otherwise.** A
  connected broker's order tool, or any plugin action that can't be undone,
  now always asks first: in a chat, even with "Approve for me" or "Allow all
  MCP tool permissions" on, and for a worker, unless you set that worker up
  to place orders on its own. Before, a broker that didn't flag its order
  tool (Tradier's doesn't) could be traded through by an autonomous worker
  without asking. The trading desk's kill switch now stops broker plugins'
  orders too.
- **Long dialogs scroll.** A tall dialog (the New worker form) ran off the
  bottom of a small window, hiding its Create button.
- **Practice trading after hours did nothing.** With "fill orders anytime"
  on, the session's instructions still told the agent to do nothing while
  the market was closed, and it obeyed. It now trades the simulator.
- **Trading sessions, workers and scheduled tasks no longer run at Max
  effort** when the chosen level isn't one the model offers. They use the
  nearest level below, as the chat does.
- **"llama-server quit unexpectedly."** With a local model loaded, quitting
  Eaon that had been started from a terminal (or closing that terminal) made
  macOS report a llama-server crash. The terminal's Ctrl+C reached the model
  server as well as Eaon's own stop signal, and llama.cpp aborts on a second
  one. The model server now runs apart from the terminal and is stopped once;
  one left behind by an Eaon crash is stopped on the next launch, so it no
  longer holds the model's memory.
- **Approving a worker's email now actually lets it send.** Some models (GPT
  style) name the tool "functions.email_send" when they ask for approval;
  Eaon compared names literally, so the approval never matched the real call
  and the email was refused right after you approved it. Tool names are now
  compared without that prefix (and Gemini's "default_api."). This applies to
  every approve-once action, orders included.
- **The worker page no longer slides sideways in a narrow window.** A long
  check-in note made one of the pills under the worker's name wider than the
  window, and a sideways trackpad swipe moved the whole page. The pills now end
  in "…" (the full note is in the tooltip). Chat, worker and ADE threads, pages
  and settings no longer scroll sideways at all, so nothing wide can bring
  this back. Header buttons like Check in keep their label on one line.
- **The chat-apps tests no longer hang the suite.** The Telegram test read
  the second long-poll before it had always arrived, and a failure left its
  connector polling forever, so the whole test run never finished. It now
  waits for that poll and always stops the connector.
- **Closing the window no longer throws in the background.** With Discord
  presence on, closing Eaon's window (or quitting) sent a last status update
  to the page that was already gone, and Electron showed "A JavaScript error
  occurred in the main process". Messages to a closing window are now dropped.
- **Settings → Email no longer goes blank** when it can't load. It says what
  went wrong, and if Eaon was updated while running it says to reopen it.
- **Crashes recover and leave a record.** A window whose page crashed now
  reloads by itself (after three crashes in five minutes it asks instead). An
  error while showing a screen shows "Something went wrong" with a Reload
  button, not a blank window. Errors are written to `logs/crashes.log` in
  Eaon's data folder; Help → Show Crash Log opens it.
- **Model providers page.** Removing a model no longer loses it: it is
  hidden and can be restored. Rename works (it used a browser prompt that
  Electron doesn't show). Refresh works without a key and says what it found.
- **Submenus open beside their menu.** The Model and Effort submenus covered
  the menu they came from when there was no room on the right. They now open
  on the other side, and the parent menu stays usable while one is open.
- **Plugins work in Workers.** Unattended runs refused every plugin call not
  marked read-only, even with Settings → MCP → "Allow all tool permissions"
  on. That pre-approval now holds for workers and scheduled runs too.
- **"Message me now" no longer errors.** A worker asking for an immediate
  wake-up (`in_minutes: 0`) got "Say when…". It now means "as soon as
  possible", and a clock time ("9:30 PM") works too.
- **Top-bar overlap.** Wide header content (the ADE's context meter) drew
  over the Chat · Workers · ADE switch. Header sides now clip, and overflow
  never runs leftwards under the switch.
- **Installers are about 60 MB smaller.** The app used to ship old test
  builds inside itself. They also broke the universal Mac build whenever tests
  ran during packaging. Windows installers can now be built on an Apple
  silicon Mac without Rosetta.
- **Cut-off replies taken as finished.** A stream that closed before the
  provider said it was done was treated as a complete answer. It could even
  carry a half-received tool call. Chat-completions, Ollama and Anthropic
  streams now fail instead, and a cut-off with nothing shown yet is retried.
- **Work spinning in place.** The same failing tool call is now refused after
  three identical failures, and re-reading unchanged output costs a short
  pointer instead of a second copy.
- **Goals declared done without checking.** A goal is sent back once to
  verify when its last action was an unchecked change.
- **Pausing a goal that was running did nothing.** The pause now reaches the
  agent between steps, as do the time and token limits.
- **Two copies of Eaon could run at once.** Scheduled tasks then ran twice.
  A second launch now brings the first one forward.
- **Launch at login and Prevent sleep did nothing.** Both switches now work.
- **Model downloads could fill the disk.** Get now checks free space first.
- **Tool calls dropped by some providers.** Ollama and several gateways sent
  them with an unexpected finish reason. Mistral rejected tool ids made by
  other providers, Gemini rejected common schema keywords, and local models
  without tool support failed outright.
- **Ollama models hidden** until you pressed refresh. Local runtimes are now
  discovered automatically.
- **Commands failing from a Dock-launched app** because it had no PATH
  (npx, node, Homebrew). The app now adopts the login shell's PATH.
- **Small models stalling.** They would end a Work turn after only thinking,
  or after announcing a plan they never carried out. They are now sent back
  to act.
- **Plan mode and scheduled tasks** were settings nothing read. Both now work.
- **`keys:reveal` exposed more than it should.** It could return plugin
  tokens and OAuth credentials to the renderer; it now returns only provider
  keys.

## [2026.5.0] — 2026-08-27

*macOS and Windows.*

### Changed
- The app has been **rebuilt on Electron + React**, replacing the native
  Swift macOS client.
- **On macOS, existing installs update themselves in place** through the
  same self-updater as before — the build keeps the `dev.eaon.desktop`
  bundle identifier and the `Eaon` executable name the installed app
  validates against, so 2026.4.5 swaps itself for this one and relaunches.
  No manual download, and chats and settings are untouched at
  `~/Library/Application Support/Eaon`.
- **Windows is newly supported**, as a fresh install rather than an update:
  one `.exe` covering x64, ARM64 and 32-bit, which picks the right build for
  the machine. The window controls sit where Windows puts them, at the top
  right, and the header layout accounts for them.
- **The sidebar is a floating panel.** Rounded, inset from the window edge,
  with the traffic lights inside it rather than on the strip above. Its
  controls collapse into a single row and the navigation sits directly
  beneath them.
- **One window background.** The sidebar, main area and Settings each used
  to paint their own, so the translucent sidebar left a visible seam where
  it met the chat. There is now a single background and the seam is
  structurally impossible.
- Every top row across the app shares one baseline, so header controls stop
  shifting as you move between screens or toggle the sidebar.
- **Settings** navigation matches the app sidebar, and row titles are
  weighted so a setting's name reads ahead of its description.

### Added
- **Web search.** The model can look things up when an answer depends on
  something current rather than answering from memory, citing the pages it
  used. Off, snippets, or full-page scrapes — Settings → Configuration.
- **A theme picker** with eight palettes. The accent colour now drives
  toggles, links and focus rings, so picking a theme changes the whole
  interface rather than one decorative detail.
- **Bring your own key** for any supported provider, with fallback keys
  tried in order when one fails.

### Fixed
- Long replies stay smooth. Streaming used to rebuild every chat in the
  sidebar and re-join the whole message on each token; it now updates only
  the message that changed, and the main process batches tokens per frame.
- Selecting a model no longer falls back to the first one in the list.
- The light theme no longer leaves the sidebar unreadable on a Mac running
  the system in Dark.

### Known limits
- **Windows builds are not code-signed.** SmartScreen shows "Windows
  protected your PC" on first run until an Authenticode certificate is in
  place — click More info → Run anyway.
- **Windows and Linux users of the Tauri app do not cross over
  automatically.** That app updates through its own Ed25519-signed channel,
  which this build cannot publish into; the Windows installer here is a
  fresh install rather than an update. Linux is not covered by this release
  at all.
- Eaon Work — the agentic coding mode — is hidden in this release. The
  browser panel, plugin tray and approval controls belong to it and return
  with it.
