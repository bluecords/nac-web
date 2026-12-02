# Scope rule - loads only when working in a NAC repo

*Canonical copy in claude-repo. Copied into each NAC repo's `.claude/rules/`. `RULED BY BUNJIE`, 2026-10-01.*

Before calling any build or fix done, answer all three without being asked:

1. **The WHOLE unit.** A post is text + images + video + audio + reactions + replies, not just
   its text. Move/copy/sync/export code must handle every part, and you must read what the
   backend does with that data first. (Autumn files attach to ONE message, so a move must
   re-upload them.)
2. **The WHOLE class.** Fixed one card/screen/route? Grep for its siblings and fix or list them
   all. Then run the real path once with the messy case (an image, not just text), against the
   live system, not only the code.
3. **The PERSON on the phone.** `RULED BY BUNJIE` 2026-12-01: *"When we fix something it's more
   than just technical. It needs to be functional as well."* Walk the real flow as a member
   would, on a phone-sized screen, and check: does it look and behave the SAME on every device
   for the same person (no "your app has to have seen them first")? Does anything appear, move or
   grow under a finger mid-tap (a late item can turn a tap into Kick/Ban)? Does it fit on screen?
   Does a slow or failed network leave a sensible state, never a wrong one or "undefined"? Is the
   path to the action obvious, or does it need a hoop (refresh, open another list, the "right"
   menu)? He calls UX his strength and not ours - when unsure, show him a sketch first.

Misses this came from: move feature dropped attachments (404); permission sync synced nothing;
one card fixed and the rest of its class left; staff menus that differed by phone and a fix whose
menu grew off the bottom of the screen (caught in testing, 2026-12-01).
