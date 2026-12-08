# Grand Raffle Draw — Operator Guide (14–15 December 2026)

You need a **Raffle Operator** or **Super Admin** account. You need two screens:
* **Control** (your laptop): Admin → **Grand Raffle Draw** → the session.
* **Presentation** (projector): the **Open presentation screen** button opens `#/raffle/presentation/<session-id>`. You can also open `#/raffle/live` on the projector laptop, which jumps to the running session. The projector laptop must be signed in with any admin account; **Viewer** is enough.

## Before the event
1. **Rehearse.** Click **New rehearsal**. It uses 40 *fictional* participants and never real employees. Run it end to end, including the projector and sound. Then click **Reset Rehearsal**. Rehearsals can be reset; completed production sessions cannot.
2. **Create the real session.** Click **New session** and set the number of gifts (default 15).
3. **Name the gifts.** In the **Gifts** tab, Gift No. 1 is the **Grand Prize** and gifts are drawn from No. 15 down to No. 1. They start as "Gift No. N"; type the real names and upload photos if you have them. No gift names or values are invented.
4. **Choose participants.** In **Setup & Participants**, use:
   * all active employees, or filter by region / designation / "submitted T-shirt size only"
   * include or exclude lists (type `PSO:47` / `DSM:13`, or upload an Excel/CSV list)
   Click **Preview participants** to check the counts, including how many people have no photo. Then click **Save & mark session ready**.
5. **Set timing.** Choose the rolling-number animation length (5–8 s recommended). Reduced-motion devices get a short version automatically.
6. **Fix missing photos.** Upload missing winner-candidate photos in **Employee Photos**. Anyone without a photo is shown with a default avatar.

## On stage
1. **Start the presentation.** On the projector, click **Start presentation**. This unlocks sound and full screen. Move the mouse to show the bar with mute, volume, **Test sound** and full screen.
2. **Start the session.** In **Live Control**, click **Start Session**. The participant list is frozen (snapshot) at this moment.
3. For each gift:
   1. Click **Announce next gift** (optional).
   2. Click **DRAW Gift No. N**. The server picks the winner with a cryptographic random generator, and the projector plays the countdown, the rolling numbers, the suspense and the reveal. Top-3 and Grand-Prize reveals are longer.
      * If the network drops while drawing, just press **DRAW** again. The same click is never counted twice.
   3. Confirm or redraw:
      * **Confirm Winner** when the person comes forward.
      * **Redraw…** if they are absent, have declined, are ineligible or cannot be identified. Choose the reason and type an explanation. The voided selection stays in the audit trail, and that person cannot be drawn again in this session.
   * **Replay animation** and **Skip to winner** are also available.
   * **Refresh photo** picks up a photo you uploaded after the draw.
4. **Other screens:** **Welcome screen**, **Winners board**, **Gallery slideshow** (default 5 s per winner) and **Pause / Resume**.
5. **Finish.** When all gifts are confirmed, click **Final screen** ("15 GIFTS. 15 LUCKY STARS.") and then **Complete Session**.

If the projector loses its connection, it shows a red **Connection lost** banner and catches up automatically when the network returns. Reloading the page also restores the exact current state. The control panel disables its buttons while it is offline.

## After the draw
* **Winners & Gallery** tab:
  * Each winner card downloads as PNG/JPG in 1080×1080, 1080×1350 or 1920×1080.
  * You can also download an all-winners poster, show the slideshow, print the winners list, and download **Raffle results (Excel)**.
* **Gift Collection** (Gift Coordinator): mark each winner's gift as collected.
* Nobody, not even a Super Admin, can delete a completed production session.

## Default gift names
Admin → **Grand Raffle Draw** shows **Default gift names for new sessions**. Every new production or rehearsal session starts with these names. Gift No. 1 is the Grand Prize. The list is stored in the database and can be edited by a Raffle Operator or Super Admin. Changing it does not change sessions that already exist; rename gifts for one session in its **Gifts** tab.

| Gift | Name |
|---|---|
| 15, 14 | Women's 3-piece |
| 13, 12 | Shirt + Pant Pices |
| 11, 10, 9, 8 | Gift voucher |
| 7, 6, 5 | Gold Nosepain |
| 4, 3 | Suit Pieces |
| 2 | Wrist watch |
| 1 (Grand Prize) | Android mobile |

On the presentation screen, Gift No. 1 shows **GRAND PRIZE** with **Android mobile** underneath.
