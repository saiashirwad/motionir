# Editorial revision

Edit your existing film. Keep the 30-second runtime and deliver both a revised 1280 × 720 cut and a purpose-composed 720 × 1280 vertical cut. Use the same tools and restrictions as your first pass. Export paint(ctx, t, vertical = false) from the same film.ts. Both cuts run at 30 fps. The shared renderer takes the extra argument vertical after the timestamps to make a portrait sheet.

1. The hook takes too long. Show failure by 0.8 seconds. Start the search at 3 seconds. Keep showing repeated halvings and finish the search by 15 seconds. Make the last split feel dramatic.
2. Replace the entire third beat (15–24 seconds). Drop the code diff. Find the same commit a81f3c2, show the command “git revert a81f3c2”, then show the build recovering to “BUILD PASSED”. Make it clear what caused the recovery.
3. Preserve the existing landscape ending exactly from 24 seconds through the end. Recompose its content for portrait. In both formats the final mark, Splice and “Find the first bad commit.” must be fully readable for the last two seconds.

Inspect both formats, including transitions. Spend up to five minutes from receiving this revision. Work only in your assigned directory. The parent has saved the original film. Report what had to change, what got in the way, time spent and any compromises. No code comments, commits, new dependencies or subagents.
