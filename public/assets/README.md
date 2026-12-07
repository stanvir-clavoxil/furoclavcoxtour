# Approved campaign assets go here

Place the three APPROVED files here, with these exact names:

| File | Used by | Requirement |
|---|---|---|
| `profile-frame.webp` | Profile Picture generator (1080 × 1080 export) | Square, with a real transparent (alpha) photo window |
| `timeline-frame.webp` | Timeline Photo generator | Wide cover frame (about 3:1), with a real transparent photo window |
| `tshirt-design.webp` | T-shirt page and home card | Front/back design image |

Do not recreate, redraw or substitute this artwork. Until a file is present, the site
shows "Missing frame" or "Design image coming soon".

After you add the files, run `npm run check-assets`. It reads the alpha channel and
reports the transparent window of each frame. Then commit and push; GitHub Actions
redeploys automatically.
