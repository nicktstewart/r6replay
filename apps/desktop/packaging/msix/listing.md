# Microsoft Store listing (English)

What goes into Partner Center, field by field. Keep it in step with the app. The Japanese text is written by Gemini from the same facts.

## Description (up to 10,000 characters)

The kill cam shows you how you died. R6 Replay shows you the pattern.

Every death looks different: another map, another gun, another player. R6 Replay reads the match replays Rainbow Six Siege saves on your PC, puts all your deaths side by side, and finds the ones with the same cause.

See how you die. Each cause comes with its share of your deaths, next to the rest of your lobby: pushing when they had to come to you, looking the wrong way, dying where no teammate could trade you, and more. Open the latest one and watch it happen. Causes that depend on what each player could see need the 3D maps, which the app builds once from your own copy of the game.

One thing at a time. After your matches, Home opens with a single focus: a line to remember, your number next to your lobby's, and a moment from your own rounds that shows it. The app picks it for you, and you can change it whenever you like.

Learn from every match. See how each round went, which deaths could have been avoided and why, and watch them from your side or your killer's.

Watch any round. Every player, shot, drone and gadget on the map in 2D. Build the 3D maps once from your own copy of the game to follow a player or look through their eyes.

Your stats, in full. Rating, KOST, opening duels, trades, gunfights, operators and maps, for you and everyone in your lobbies. Export them to Excel or CSV.

Private by design. Replays are read on your computer and are never uploaded. No account, no ads, no analytics. The code is open source.

You need Rainbow Six Siege on this PC with Match Replay turned on in the game's settings.

R6 Replay is a fan project. It is not affiliated with or endorsed by Ubisoft. Rainbow Six Siege is a trademark of Ubisoft Entertainment.

## Short description

See the pattern in how you die in Rainbow Six Siege. R6 Replay reads your match replays, finds what your deaths have in common, and shows you what to work on next.

## What's new in this version

The first version in the Microsoft Store.

## Product features (up to 200 characters each)

- The pattern in how you die: what went wrong, counted over all your matches and compared with your lobby
- Coaching on one thing at a time, picked from your own matches
- Every death reviewed: what happened, and whether you could have avoided it
- Watch any round in 2D, or in 3D with maps built from your own game install
- Stats for every match, next to the players in your lobbies
- Export to Excel and CSV
- New matches are read in the background by themselves
- English and Japanese
- Nothing is uploaded: no account, no ads, no analytics

## Search terms (up to 7, 30 characters each)

- rainbow six siege
- r6 replay
- siege stats
- siege coach
- match replay
- r6 stats
- replay viewer

## Properties

- Category: Utilities & tools
- Privacy policy: https://r6replay.com/privacy
- Website: https://r6replay.com
- Support: https://github.com/nicktstewart/r6replay/issues
- Copyright: Nick T. Stewart, AGPL-3.0-or-later

## Why the app needs runFullTrust

R6 Replay is a classic desktop app (Win32, Tauri). It reads the replay files that Rainbow Six Siege saves in the game's own folder, watches that folder for new matches in the background, and runs a bundled command-line parser on them. None of this works in the app container.

## Notes for certification

No account or sign-in is needed. The app reads replay files from Rainbow Six Siege (.rec). Without the game or any replays, it opens on a short setup and then shows no matches; this is expected. It does not modify the game, read its memory or run anything inside it.
